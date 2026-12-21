import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Object3D,
  type Raycaster,
  SphereGeometry,
} from 'three';
import type { PanelSection } from '../../../shared/debug-panel';
import {
  clipPieces,
  collectRoadPieces,
  drawnGroundAt,
  type InspectBox,
  inspectRoad,
  ISSUE_KINDS,
  type IssueKind,
  isPaving,
  pieceEdges,
  type RoadIssue,
  type RoadPiece,
  sortIssues,
  type SurfaceAt,
  surfacesAt,
} from '../world/road-inspect';
import type { TerrainRenderer } from '../world/terrain-renderer';
import type { World } from '../world/world';

/**
 * Map viewer "Road mesh" layer (`mesh=pieces|issues`): how the drawn road is put together and where it is broken
 * (world/road-inspect.ts). Built only when the layer is on; the viewer then leaves the road unbatched, so every piece
 * keeps its own mesh and can be recoloured.
 *   Pieces: each piece in a flat colour; in the inspected box its triangle edges thin green, open edges that join
 *   nothing thick red, and a legend.
 *   Issues: the road grey, the drawn ground magenta (any gap or ground through the paving shows), a marker per issue.
 * The panel section counts the issues per kind (a checkbox each), lists the worst with a fly-to, and a click on the
 * road lists every surface under the point.
 */
export type RoadMeshMode = 'pieces' | 'issues';

/** Inspected round the camera target: a square this wide (m). */
const INSPECT_SIZE = 150;
/** Worked through in cells this wide (m), a pause between them, so the page keeps drawing. */
const CELL = 50;
/** "Whole stage": the cells within this of the stage road (m). */
const STAGE_REACH = 40;
/** The panel lists this many issues, worst first. */
const LIST_LENGTH = 30;
/** Open edges drawn as flat ribbons this wide (m): lines are 1 px in WebGL. */
const OPEN_WIDTH = 0.12;
const MARKER_COLOURS: Record<IssueKind, number> = {
  crack: 0xff2a2a,
  unjoined: 0xff9900,
  step: 0xffe600,
  overlap: 0x00d8ff,
  ground: 0x3dff5a,
  hole: 0x2f5bff,
  sliver: 0xffffff,
  flipped: 0x111111,
};
/** The legend's order: paving first. */
const LEGEND_ORDER = [
  'stage',
  'network',
  'landmark',
  'island',
  'paint',
  'other',
];
/** Issues mode: the road greyed by what it is. */
const GREY = { paving: 0x8f8f8f, cover: 0x6a6a6a, paint: 0xc4c4c4 };

export interface RoadMeshOptions {
  world: World;
  road: Object3D;
  terrain: TerrainRenderer;
  /** Where the overlays go. */
  parent: Object3D;
  section: PanelSection;
  mode: RoadMeshMode;
  /** Where the camera looks (x, z): the default box's centre. */
  target: () => { x: number; z: number };
  /** Fly the camera to a point (the issue list). */
  fly: (x: number, y: number, z: number) => void;
}

/** `window.__mapViewer.roadMesh`: plain JSON for headless scripts. */
export interface RoadMeshApi {
  pieces(): { name: string; kind: string; path: string; triangles: number }[];
  issues(box?: InspectBox): RoadIssue[];
  at(x: number, z: number): SurfaceAt[];
}

export class RoadMeshLayer {
  readonly pieces: RoadPiece[];
  private readonly meshes: Mesh[] = [];
  private readonly groundAt: (x: number, z: number) => number;
  private readonly overlay = new Group();
  private readonly magenta = new MeshBasicMaterial({ color: 0xff00ff });
  private readonly hidden = new Set<IssueKind>();
  private readonly status: (v: Record<string, string | number>) => void;
  private readonly kindsEl: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly atEl: HTMLElement;
  private readonly legendEl?: HTMLElement;
  private readonly colours = new Map<RoadPiece, Color>();
  private issues: RoadIssue[] = [];
  /** Triangles per piece name in the inspected area (the legend). */
  private inArea = new Map<string, { kind: string; triangles: number }>();
  private run = 0;

  constructor(private readonly o: RoadMeshOptions) {
    this.pieces = collectRoadPieces(o.road, this.meshes);
    this.groundAt = drawnGroundAt(o.world);
    this.overlay.name = 'road mesh';
    o.parent.add(this.overlay);
    this.recolour();
    const s = o.section;
    this.status = s.info();
    s.buttons([
      ['Inspect here', () => void this.inspectAround()],
      ['Whole stage', () => void this.wholeStage()],
    ]);
    this.kindsEl = s.html('');
    this.listEl = s.html('');
    this.atEl = s.html('Click the road to list the surfaces under the point.');
    if (o.mode === 'pieces') this.legendEl = s.html('');
    this.kindsEl.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      const k = input.dataset.kind as IssueKind;
      if (input.checked) this.hidden.delete(k);
      else this.hidden.add(k);
      this.drawIssues();
      this.drawList();
    });
    this.listEl.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest('[data-i]');
      if (!row) return;
      const is = this.shown()[Number((row as HTMLElement).dataset.i)];
      if (!is) return;
      o.fly(is.x, is.y, is.z);
      this.showAt(is.x, is.z);
    });
  }

  /** Every frame: new terrain tiles come in with their own material (Issues: magenta). */
  frame(): void {
    if (this.o.mode !== 'issues') return;
    for (const c of this.o.terrain.group.children) {
      const m = c as Mesh;
      if (m.isMesh && m.material !== this.magenta) m.material = this.magenta;
    }
  }

  /** The issues and edges in the square round the camera target. */
  inspectAround(): Promise<void> {
    const t = this.o.target();
    const h = INSPECT_SIZE / 2;
    const box = {
      minX: t.x - h,
      minZ: t.z - h,
      maxX: t.x + h,
      maxZ: t.z + h,
    };
    const cells: InspectBox[] = [];
    for (let z = box.minZ; z < box.maxZ - 1e-6; z += CELL)
      for (let x = box.minX; x < box.maxX - 1e-6; x += CELL)
        cells.push({
          minX: x,
          minZ: z,
          maxX: Math.min(box.maxX, x + CELL),
          maxZ: Math.min(box.maxZ, z + CELL),
        });
    return this.inspectCells(
      cells,
      `${INSPECT_SIZE} m round ${t.x.toFixed(0)}, ${t.z.toFixed(0)}`,
    );
  }

  /** The cells the stage road (start to finish) passes within STAGE_REACH of, one at a time. */
  wholeStage(): Promise<void> {
    const w = this.o.world;
    const keys = new Set<string>();
    for (let d = w.stage.start; ; d += 10) {
      const p = w.stageRoad.at(Math.min(d, w.stage.finish));
      for (
        let j = Math.floor((p.z - STAGE_REACH) / CELL);
        j <= Math.floor((p.z + STAGE_REACH) / CELL);
        j++
      )
        for (
          let i = Math.floor((p.x - STAGE_REACH) / CELL);
          i <= Math.floor((p.x + STAGE_REACH) / CELL);
          i++
        )
          keys.add(`${i},${j}`);
      if (d >= w.stage.finish) break;
    }
    const cells = [...keys].map((k) => {
      const [i, j] = k.split(',').map(Number);
      return {
        minX: i * CELL,
        minZ: j * CELL,
        maxX: (i + 1) * CELL,
        maxZ: (j + 1) * CELL,
      };
    });
    return this.inspectCells(cells, 'whole stage');
  }

  /** One box at once, for scripts (no drawing). */
  inspectBox(box: InspectBox): RoadIssue[] {
    return inspectRoad(clipPieces(this.pieces, box), {
      groundAt: this.groundAt,
      stageRoad: this.o.world.stageRoad,
      box,
    });
  }

  /** Every surface under (x, z), top to bottom, the drawn ground among them. */
  at(x: number, z: number): SurfaceAt[] {
    const near = clipPieces(
      this.pieces,
      { minX: x, minZ: z, maxX: x, maxZ: z },
      0,
    );
    return surfacesAt(near, x, z, this.groundAt);
  }

  /** The first road piece a click ray meets (not walls, signs or buildings), or null. */
  hitRoad(ray: Raycaster): { x: number; y: number; z: number } | null {
    const targets = this.meshes.filter(
      (_, i) =>
        this.pieces[i].kind !== 'other' || this.colours.has(this.pieces[i]),
    );
    const hit = ray.intersectObjects(targets, false)[0];
    return hit ? hit.point : null;
  }

  /** The click read-out: the surfaces under the point. */
  showAt(x: number, z: number): void {
    const list = this.at(x, z);
    const rows = list
      .map(
        (s) =>
          `<tr><td>${esc(s.piece)}</td><td>${s.kind}${s.facing === 'up' ? '' : ` (${s.facing})`}</td>` +
          `<td>${s.y.toFixed(3)}</td><td>${Number.isNaN(s.gap) ? '' : `${(s.gap * 100).toFixed(1)} cm`}</td></tr>`,
      )
      .join('');
    this.atEl.innerHTML =
      `<b>Under ${x.toFixed(2)}, ${z.toFixed(2)}</b>` +
      `<table class="rm-table"><tr><th>piece</th><th>kind</th><th>height</th><th>gap below</th></tr>${rows}</table>`;
  }

  api(): RoadMeshApi {
    return {
      pieces: () =>
        this.pieces.map((p) => ({
          name: p.name,
          kind: p.kind,
          path: p.path,
          triangles: p.indices.length / 3,
        })),
      issues: (box) =>
        box ? this.inspectBox(box) : this.issues.map((i) => ({ ...i })),
      at: (x, z) => this.at(x, z).map((s) => ({ ...s })),
    };
  }

  // --- work ----------------------------------------------------------------------------------------------------------
  private async inspectCells(cells: InspectBox[], what: string): Promise<void> {
    const run = ++this.run;
    const t0 = performance.now();
    const found: RoadIssue[] = [];
    const joined: Float32Array[] = [];
    const open: Float32Array[] = [];
    this.inArea = new Map();
    this.clearOverlay();
    for (let c = 0; c < cells.length; c++) {
      this.status({
        inspected: what,
        progress: `${c} / ${cells.length} cells`,
      });
      // (a frame between cells: the page keeps drawing)
      await new Promise((r) => setTimeout(r, 0));
      if (run !== this.run) return;
      const box = cells[c];
      const clipped = clipPieces(this.pieces, box);
      found.push(
        ...inspectRoad(clipped, {
          groundAt: this.groundAt,
          stageRoad: this.o.world.stageRoad,
          box,
        }),
      );
      for (const p of clipped) this.countIn(p, box);
      if (this.o.mode === 'pieces')
        pieceEdges(clipped, box).forEach((e) => {
          if (e.joined.length) joined.push(e.joined);
          if (e.open.length) open.push(e.open);
        });
    }
    this.issues = sortIssues(found);
    if (this.o.mode === 'pieces') this.drawEdges(joined, open);
    this.drawIssues();
    this.drawCounts();
    this.drawList();
    this.drawLegend();
    let tris = 0;
    for (const v of this.inArea.values()) tris += v.triangles;
    this.status({
      inspected: what,
      pieces: this.inArea.size,
      triangles: tris.toLocaleString(),
      issues: this.issues.length,
      took: `${((performance.now() - t0) / 1000).toFixed(1)} s`,
    });
  }

  /** The legend's count: a piece's triangles with their middle in the box. */
  private countIn(p: RoadPiece, box: InspectBox): void {
    const P = p.positions;
    const I = p.indices;
    let n = 0;
    for (let t = 0; t < I.length; t += 3) {
      const x = (P[I[t] * 3] + P[I[t + 1] * 3] + P[I[t + 2] * 3]) / 3;
      const z =
        (P[I[t] * 3 + 2] + P[I[t + 1] * 3 + 2] + P[I[t + 2] * 3 + 2]) / 3;
      if (x >= box.minX && x < box.maxX && z >= box.minZ && z < box.maxZ) n++;
    }
    if (!n) return;
    const e = this.inArea.get(p.name);
    if (e) e.triangles += n;
    else this.inArea.set(p.name, { kind: p.kind, triangles: n });
  }

  // --- drawing -------------------------------------------------------------------------------------------------------
  /** Pieces: a flat colour each. Issues: grey. Walls, signs, buildings keep their look. */
  private recolour(): void {
    let n = 0;
    // (every piece's own polygon offset kept, all shifted back behind the edge lines: lines have none)
    const own = (m: Material) =>
      m.polygonOffset ? [m.polygonOffsetFactor, m.polygonOffsetUnits] : [0, 0];
    let minF = 0;
    let minU = 0;
    for (const m of this.meshes) {
      const [f, u] = own([m.material].flat()[0] as Material);
      minF = Math.min(minF, f);
      minU = Math.min(minU, u);
    }
    this.pieces.forEach((p, i) => {
      const cover =
        p.kind !== 'other' || /kerb|sidewalk|walk|gravel|lawn/i.test(p.name);
      if (!cover) return;
      const mesh = this.meshes[i];
      const old = [mesh.material].flat()[0] as Material;
      const c = new Color();
      if (this.o.mode === 'pieces')
        c.setHSL((n++ * 0.618034) % 1, 0.7, isPaving(p.kind) ? 0.55 : 0.4);
      else
        c.set(
          isPaving(p.kind)
            ? GREY.paving
            : p.kind === 'paint'
              ? GREY.paint
              : GREY.cover,
        );
      this.colours.set(p, c);
      const opts = {
        color: c,
        side: old.side,
        polygonOffset: true,
        polygonOffsetFactor: own(old)[0] - minF + 1,
        polygonOffsetUnits: own(old)[1] - minU + 2,
      };
      mesh.material =
        this.o.mode === 'pieces'
          ? new MeshBasicMaterial(opts)
          : new MeshLambertMaterial(opts);
    });
  }

  private clearOverlay(): void {
    for (const c of [...this.overlay.children]) {
      this.overlay.remove(c);
      const m = c as Mesh;
      m.geometry?.dispose();
      for (const mt of [m.material].flat())
        (mt as Material | undefined)?.dispose();
    }
  }

  private drawEdges(joined: Float32Array[], open: Float32Array[]): void {
    const lift = 0.02;
    const all = concat(joined);
    for (let i = 1; i < all.length; i += 3) all[i] += lift;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(all, 3));
    const lines = new LineSegments(
      g,
      new LineBasicMaterial({
        color: 0x1fbf4a,
        transparent: true,
        opacity: 0.45,
      }),
    );
    lines.name = 'joined edges';
    this.overlay.add(lines);
    // open edges: flat ribbons OPEN_WIDTH wide, a little higher
    const segs = concat(open);
    const pos = new Float32Array((segs.length / 6) * 18);
    for (let s = 0, o = 0; s < segs.length; s += 6, o += 18) {
      const ax = segs[s];
      const ay = segs[s + 1] + 2 * lift;
      const az = segs[s + 2];
      const bx = segs[s + 3];
      const by = segs[s + 4] + 2 * lift;
      const bz = segs[s + 5];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (-(bz - az) / l) * (OPEN_WIDTH / 2);
      const nz = ((bx - ax) / l) * (OPEN_WIDTH / 2);
      pos.set(
        [
          ax - nx,
          ay,
          az - nz,
          bx - nx,
          by,
          bz - nz,
          bx + nx,
          by,
          bz + nz,
          ax - nx,
          ay,
          az - nz,
          bx + nx,
          by,
          bz + nz,
          ax + nx,
          ay,
          az + nz,
        ],
        o,
      );
    }
    const rg = new BufferGeometry();
    rg.setAttribute('position', new BufferAttribute(pos, 3));
    const ribbons = new Mesh(
      rg,
      new MeshBasicMaterial({ color: 0xff1a1a, side: DoubleSide }),
    );
    ribbons.name = 'open edges';
    this.overlay.add(ribbons);
  }

  /** A ball per issue (seen through everything) and a 4 m pole over it, by kind. */
  private drawIssues(): void {
    for (const c of [...this.overlay.children])
      if (c.userData.issues) {
        this.overlay.remove(c);
        (c as Mesh).geometry.dispose();
        ((c as Mesh).material as Material).dispose();
      }
    const ball = new SphereGeometry(0.3, 10, 6);
    const mtx = new Matrix4();
    for (const kind of ISSUE_KINDS) {
      if (this.hidden.has(kind)) continue;
      const list = this.issues.filter((i) => i.kind === kind);
      if (!list.length) continue;
      const balls = new InstancedMesh(
        ball.clone(),
        new MeshBasicMaterial({
          color: MARKER_COLOURS[kind],
          depthTest: false,
          transparent: true,
        }),
        list.length,
      );
      const poles = new Float32Array(list.length * 6);
      list.forEach((is, n) => {
        balls.setMatrixAt(n, mtx.makeTranslation(is.x, is.y, is.z));
        poles.set([is.x, is.y, is.z, is.x, is.y + 4, is.z], n * 6);
      });
      balls.renderOrder = 20;
      balls.frustumCulled = false;
      balls.userData.issues = true;
      balls.name = `issues ${kind}`;
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(poles, 3));
      const pl = new LineSegments(
        g,
        new LineBasicMaterial({ color: MARKER_COLOURS[kind] }),
      );
      pl.userData.issues = true;
      this.overlay.add(balls, pl);
    }
    ball.dispose();
  }

  private drawCounts(): void {
    const count = new Map<IssueKind, number>();
    for (const i of this.issues)
      count.set(i.kind, (count.get(i.kind) ?? 0) + 1);
    this.kindsEl.innerHTML = ISSUE_KINDS.map(
      (k) =>
        `<label class="dp-row dp-check"><input type="checkbox" data-kind="${k}"${this.hidden.has(k) ? '' : ' checked'}>` +
        `<span><span style="color:#${MARKER_COLOURS[k].toString(16).padStart(6, '0')}">●</span> ${k} ${count.get(k) ?? 0}</span></label>`,
    ).join('');
  }

  private shown(): RoadIssue[] {
    return this.issues
      .filter((i) => !this.hidden.has(i.kind))
      .slice(0, LIST_LENGTH);
  }

  private drawList(): void {
    const rows = this.shown().map(
      (is, n) =>
        `<div data-i="${n}" class="rm-issue" title="${is.x}, ${is.y}, ${is.z}">` +
        `<b>${is.kind}</b> ${sizeText(is)} · ${Number.isNaN(is.along) ? 'off stage' : `${is.along.toFixed(0)} m`}` +
        ` · ${esc(is.pieces.join(' × '))}</div>`,
    );
    this.listEl.innerHTML = rows.length
      ? `<b>Worst ${rows.length}</b> (click to fly there)${rows.join('')}`
      : this.issues.length
        ? 'All shown kinds are clear.'
        : 'No issues found.';
  }

  private drawLegend(): void {
    if (!this.legendEl) return;
    const byName = new Map(this.pieces.map((p) => [p.name, p]));
    const rows = [...this.inArea.entries()]
      .sort(
        (a, b) =>
          LEGEND_ORDER.indexOf(a[1].kind) - LEGEND_ORDER.indexOf(b[1].kind) ||
          b[1].triangles - a[1].triangles,
      )
      .map(([name, v]) => {
        const c = this.colours.get(byName.get(name)!);
        const sw = c
          ? `<span class="rm-swatch" style="background:#${c.getHexString()}"></span>`
          : '';
        return `<tr><td>${sw}${esc(name)}</td><td>${v.kind}</td><td>${v.triangles.toLocaleString()}</td></tr>`;
      })
      .join('');
    this.legendEl.innerHTML =
      `<b>Pieces here</b> <span style="color:#1fbf4a">joined edges</span> · <span style="color:#ff1a1a">open edges</span>` +
      `<div class="rm-scroll"><table class="rm-table"><tr><th>piece</th><th>kind</th><th>triangles</th></tr>${rows}</table></div>`;
  }
}

/** The issue's size in its own unit: heights in cm, seams in m, areas in m². */
function sizeText(is: RoadIssue): string {
  switch (is.kind) {
    case 'unjoined':
      return `${is.size.toFixed(1)} m`;
    case 'overlap':
    case 'hole':
    case 'flipped':
      return `${is.size.toFixed(2)} m²`;
    default:
      return `${(is.size * 100).toFixed(1)} cm`;
  }
}

function concat(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const esc = (s: string) =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  );

/** The layer's table styles (once). */
export function addRoadMeshStyles(): void {
  const st = document.createElement('style');
  st.textContent = `
    .rm-table { width: 100%; border-collapse: collapse; font-size: 11px; }
    .rm-table td, .rm-table th { padding: 1px 4px; text-align: left; white-space: nowrap; }
    .rm-scroll { max-height: 260px; overflow: auto; }
    .rm-swatch { display: inline-block; width: 10px; height: 10px; margin-right: 4px; vertical-align: middle; }
    .rm-issue { cursor: pointer; font-size: 11px; padding: 2px 0; border-bottom: 1px solid rgb(255 255 255 / 0.08); }
    .rm-issue:hover { background: rgb(255 255 255 / 0.08); }
  `;
  document.head.append(st);
}
