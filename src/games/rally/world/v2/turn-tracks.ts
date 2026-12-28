/**
 * The wheel tracks of cars turning between two roads (`NetworkDef.wornJunctions`): from each road that joins
 * another, both ways round the corner onto it, where the pad itself is plain junction asphalt (`junction-tracks.ts`) or
 * a mouth on the stage road or on a through road. A faint dark film like the worn wheel paths of the city streets (street-markings-mesh.ts), as
 * dark as the road tile's own tracks. It is cut from the paving's own triangles, so it lies exactly on them and ends
 * where the paving ends; the two tracks come from a small texture laid along the turn.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  type Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
} from 'three';
import { hash3 } from '../../../../shared/rng';
import { type Junction as StageJunction } from '../junctions';
import { newRoadQuery } from '../road';
import { junctionMouths } from '../road-mesh';
import { type World } from '../world';
import { cutAt, smoothstep } from './alignment';
import {
  type End,
  type Line,
  endOf,
  mainCurve,
  mainPair,
  onCurve,
} from './junction-tracks';
import { junctionTracks } from './mesh-ways';
import { type JunctionArm, type Network } from './network';

/** A turn starts on the joining road this far from the main road's edge (m): where that road's own tracks fade out. */
const START_OUT = 5.5;
/** ... at most this far from where the two roads' middles cross (m), and leaves the main road between these far from it. */
const START_MAX = 15;
/** ... and at a stage road's mouth not before this far up the road from its paving's end (m): the road's own tracks fade
 * out over the last 6 m there (road-mesh.ts `BLEND_FADE`), and the turn's come in over the same metres. */
const MOUTH_LAP = 5;
const TURN_MIN = 5;
const TURN_MAX = 11;
/** A turn sharper than SHARP is driven less, past SHARPEST not at all (rad of direction change). */
const SHARP = 2;
const SHARPEST = 2.6;
/** Samples along a turn, and along the roads it joins (m). */
const TURN_STEPS = 24;
export const LINE_STEP = 0.5;
/** Share of a turn over which its tracks come in, and over which they go out into the main road's own. */
const FADE_IN = 0.3;
const FADE_OUT = 0.5;
/** The film's opacity in the middle of a track: road_tarmac's own tracks against the asphalt between them,
 * a little less where turns cross. */
const FILM = 0.16;
/** The tile's two tracks: where they lie across the road (0 = left edge), and their spread. */
const TRACK_U = [0.28, 0.72];
const TRACK_SPREAD = 0.05;
/** ... none of it this near the road's edge (share of its width). */
const TRACK_RIM = 0.13;
/** The stage ribbon reaches this far past the road's half width (road-mesh.ts `STAGE_EDGE`): the film changes over there. */
const RIBBON_EDGE = 1.04;
/** A film over street asphalt (long triangles, unlike the road tiles') has no side longer than `FINE` (m). */
const LONG = /^net:(asphalt|stage|highway|junction)/;
const FINE = 1.5;
/** The network's paving meshes a film lies on: road tiles, and the street, junction and highway asphalt. */
const PAVING = /^net:(roadj?:|asphalt$|stage$|highway$|junction(Hw)?$)/;
/** One mesh of film per this many metres of map. */
const TILE = 256;

/** One turn: its middle line, how worn it is, its box, and where it leaves on the main road's line and which way. */
export interface Turn {
  line: Line;
  weight: number;
  box: [number, number, number, number];
  onto: { s: number; dir: number };
}

/** A line's box, its road's width round it. */
export function boxOf(line: Line): Turn['box'] {
  const hw = Math.max(...line.map((v) => v[4]));
  const xs = line.map((v) => v[0]);
  const zs = line.map((v) => v[1]);
  return [
    Math.min(...xs) - hw,
    Math.min(...zs) - hw,
    Math.max(...xs) + hw,
    Math.max(...zs) + hw,
  ];
}

/** The joining road's line, from its node outwards (`step` m apart), its tangent pointing out. */
function sideLine(end: End): Line {
  const { way, atEnd } = end.arm;
  const cut = atEnd ? way.cut1 : way.cut0;
  const off = (way.sec.paveL - way.sec.paveR) / 2;
  const to = Math.min(cut + START_MAX, way.al.length);
  const line: Line = [];
  for (let c = 0; c <= to; c += LINE_STEP) {
    const s = atEnd ? way.al.length - c : c;
    const p = cutAt(way.al, s, { x: 0, z: 0, tx: 0, tz: 0 });
    const d = atEnd ? -1 : 1;
    line.push([
      p.x + p.tz * off,
      p.z - p.tx * off,
      p.tx * d,
      p.tz * d,
      end.hw,
      c,
    ]);
  }
  return line;
}

/** The main road's curve through the junction and on along both its ways. */
function mainLine(a: End, b: End): Line {
  const curve = mainCurve(a, b);
  const length = curve[curve.length - 1][5];
  const out = (e: End) => {
    const cut = e.arm.atEnd ? e.arm.way.cut1 : e.arm.way.cut0;
    return sideLine(e).filter((p) => p[5] > cut + 0.1);
  };
  const cutOf = (e: End) => (e.arm.atEnd ? e.arm.way.cut1 : e.arm.way.cut0);
  return [
    ...out(a)
      .reverse()
      .map((p) => [p[0], p[1], -p[2], -p[3], p[4], cutOf(a) - p[5]]),
    ...curve,
    ...out(b).map((p) => [...p.slice(0, 5), length + p[5] - cutOf(b)]),
  ];
}

/** A through road's middle either side of a mouth on it (`Junction.mouth.hostArms`). */
export function hostLine(a: JunctionArm, b: JunctionArm): Line {
  const [p, q] = [a, b].map((arm) => sideLine(endOf(arm)));
  return [
    ...p
      .slice(1)
      .reverse()
      .map((v) => [v[0], v[1], -v[2], -v[3], v[4], -v[5]]),
    ...q,
  ];
}

/** The point of a line at distance `s` along it. */
export function pointOn(line: Line, s: number): number[] {
  let k = 0;
  while (k < line.length - 2 && line[k + 1][5] < s) k++;
  const [p, q] = [line[k], line[k + 1]];
  const f = Math.min(1, Math.max(0, (s - p[5]) / (q[5] - p[5] || 1)));
  return p.map((v, i) => v + (q[i] - v) * f);
}

/** The turns from a joining road onto the main one, one each way round, starting at least `out` m along the road. */
export function turnsOnto(
  side: Line,
  main: Line,
  seed: number,
  out = 0,
): Turn[] {
  // where the two middles cross: the first place the joining road reaches the main one's, coming in
  let at = 0;
  let best = Infinity;
  for (let k = side.length - 1; k >= 0; k--) {
    const d = Math.abs(onCurve(main, side[k][0], side[k][1]).t);
    if (d < best) [best, at] = [d, k];
    if (d < LINE_STEP / 2) break;
  }
  const cross = onCurve(main, side[at][0], side[at][1]);
  let from = at;
  while (from < side.length - 1 && side[from][5] - side[at][5] < START_MAX) {
    const m = onCurve(main, side[from][0], side[from][1]);
    if (Math.abs(m.t) - m.hw >= START_OUT) break;
    from++;
  }
  const near = side[from];
  while (from < side.length - 1 && side[from][5] < out) from++;
  const p = side[from];
  const reach = Math.min(
    TURN_MAX,
    Math.max(
      TURN_MIN,
      Math.hypot(near[0] - side[at][0], near[1] - side[at][1]),
    ),
  );
  const turns: Turn[] = [];
  for (const dir of [1, -1]) {
    const q = pointOn(main, cross.s + dir * reach);
    const [ax, az] = [-p[2], -p[3]];
    const l = Math.hypot(q[2], q[3]) || 1;
    const [bx, bz] = [(q[2] / l) * dir, (q[3] / l) * dir];
    const angle = Math.acos(Math.min(1, Math.max(-1, ax * bx + az * bz)));
    const worn = 1 - smoothstep(SHARP, SHARPEST, angle);
    if (worn <= 0) continue;
    // (a circle's arc where the two ends lie even: its handles' length)
    const chord = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const h =
      angle < 0.05
        ? chord / 3
        : (chord * (2 / 3) * Math.tan(angle / 4)) / Math.sin(angle / 2);
    const line: Line = [];
    for (let k = 0; k <= TURN_STEPS; k++) {
      const t = k / TURN_STEPS;
      const r = 1 - t;
      const [c0, c1, c2, c3] = [
        r * r * r,
        3 * r * r * t,
        3 * r * t * t,
        t ** 3,
      ];
      const [d0, d1, d2] = [3 * r * r, 6 * r * t, 3 * t * t];
      const [x1, z1] = [p[0] + ax * h, p[1] + az * h];
      const [x2, z2] = [q[0] - bx * h, q[1] - bz * h];
      const x = c0 * p[0] + c1 * x1 + c2 * x2 + c3 * q[0];
      const z = c0 * p[1] + c1 * z1 + c2 * z2 + c3 * q[1];
      const tx = d0 * (x1 - p[0]) + d1 * (x2 - x1) + d2 * (q[0] - x2);
      const tz = d0 * (z1 - p[1]) + d1 * (z2 - z1) + d2 * (q[1] - z2);
      const n = Math.hypot(tx, tz) || 1;
      const last = line[k - 1];
      line.push([
        x,
        z,
        tx / n,
        tz / n,
        p[4] + (q[4] - p[4]) * smoothstep(0, 1, t),
        last ? last[5] + Math.hypot(x - last[0], z - last[1]) : 0,
      ]);
    }
    // (one way round is always the busier)
    const weight = worn * (0.7 + 0.3 * (hash3(seed, dir, 0) / 2 ** 32));
    turns.push({
      line,
      weight,
      box: boxOf(line),
      onto: { s: cross.s + dir * reach, dir },
    });
  }
  return turns;
}

/** The stage road's middle either side of a mouth `along` it. */
function stageLine(world: World, along: number): Line {
  const line: Line = [];
  const to = Math.min(world.road.length, along + 2 * START_MAX);
  for (let s = Math.max(0, along - 2 * START_MAX); s <= to; s++) {
    const p = world.road.at(s);
    line.push([p.x, p.z, p.tx, p.tz, p.halfWidth, s]);
  }
  return line;
}

/** The line of a lane left on its v1 path, from the middle of the stage road out through its mouth `j`. */
function pathLine(world: World, j: StageJunction): Line {
  const { pts } = world.gen.paths!.paths[j.path];
  const n = pts.length / 2;
  const far = (k: number) => Math.hypot(pts[k * 2] - j.x, pts[k * 2 + 1] - j.z);
  const back = far(n - 1) < far(0);
  const hw = world.road.at(j.along).halfWidth;
  const knots = [[j.x - j.dx * hw, j.z - j.dz * hw]];
  for (let k = 0; k < n; k++) {
    const i = back ? n - 1 - k : k;
    const [x, z] = [pts[i * 2], pts[i * 2 + 1]];
    if ((x - j.x) * j.dx + (z - j.z) * j.dz > 0.5) knots.push([x, z]);
  }
  const line: Line = [];
  let at = 0;
  for (let k = 0; k + 1 < knots.length && at < 2 * START_MAX; k++) {
    const [x, z] = knots[k];
    const [ex, ez] = [knots[k + 1][0] - x, knots[k + 1][1] - z];
    const l = Math.hypot(ex, ez) || 1;
    const steps = Math.ceil(l / LINE_STEP);
    for (let i = 0; i < steps; i++) {
      const f = i / steps;
      line.push([
        x + ex * f,
        z + ez * f,
        ex / l,
        ez / l,
        j.width / 2,
        at + l * f,
      ]);
    }
    at += l;
  }
  return line;
}

/** Every turn of the network's junctions of side roads, and of its and the v1 lanes' mouths on the stage road. */
export function turnsOf(world: World, net: Network): Turn[] {
  const turns: Turn[] = [];
  const q = newRoadQuery();
  for (const j of net.junctions) {
    const seed = Math.round(j.minX * 7 + j.minZ * 13);
    if (j.mouth) {
      const arm = j.arms.find((a) => a.way === j.mouth!.way);
      if (!arm) continue;
      const end = endOf(arm);
      if (j.mouth.host) {
        const [a, b] = j.mouth.hostArms ?? [];
        if (b) turns.push(...turnsOnto(sideLine(end), hostLine(a, b), seed));
        continue;
      }
      world.road.query(end.x, end.z, q);
      if (!q.found) continue;
      const cut = arm.atEnd ? arm.way.cut1 : arm.way.cut0;
      turns.push(
        ...turnsOnto(
          sideLine(end),
          stageLine(world, q.along),
          seed,
          cut + MOUTH_LAP,
        ),
      );
      continue;
    }
    if (!junctionTracks(net, j)) continue;
    const ends = j.arms.map((a) => endOf(a));
    const pair = mainPair(ends);
    if (!pair) continue;
    const main = mainLine(...pair);
    ends.forEach((e, k) => {
      if (!pair.includes(e))
        turns.push(...turnsOnto(sideLine(e), main, seed + k));
    });
  }
  for (const { j } of junctionMouths(world)) {
    if (j.path < 0) continue;
    const side = pathLine(world, j);
    if (side.length > 1)
      turns.push(...turnsOnto(side, stageLine(world, j.along), j.path));
  }
  return turns;
}

let film: MeshStandardMaterial | undefined;
/** Black, its opacity the two tracks across (u) times how worn the turn is there (v). */
export function turnMaterial(): MeshStandardMaterial {
  if (film) return film;
  const [w, h] = [128, 32];
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const track = TRACK_U.reduce(
        (sum, c) => sum + Math.exp(-(((u - c) / TRACK_SPREAD) ** 2) / 2),
        0,
      );
      data[(y * w + x) * 4 + 3] = Math.round((255 * track * y) / (h - 1));
    }
  const map = new DataTexture(data, w, h);
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return (film = new MeshStandardMaterial({
    map,
    transparent: true,
    opacity: FILM,
    depthWrite: false,
    roughness: 0.95,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -8,
  }));
}

/** A paving triangle's corner: position, normal, and metres inside the stage ribbon's edge (- = outside). */
type Corner = number[];

/** The part of a polygon with `Corner[6]` below 0. */
function outside(poly: Corner[]): Corner[] {
  return poly.flatMap((p, k) => {
    const q = poly[(k + 1) % poly.length];
    const kept = p[6] <= 0 ? [p] : [];
    if (p[6] <= 0 === q[6] <= 0) return kept;
    const f = p[6] / (p[6] - q[6]);
    return [...kept, p.map((v, i) => v + (q[i] - v) * f)];
  });
}

/** A triangle cut until no side is longer than `FINE`, across x / z. */
function fine([a, b, c]: Corner[], out: Corner[][]): Corner[][] {
  const side = (p: Corner, q: Corner) => Math.hypot(q[0] - p[0], q[2] - p[2]);
  const [ab, bc, ca] = [side(a, b), side(b, c), side(c, a)];
  if (Math.max(ab, bc, ca) <= FINE) out.push([a, b, c]);
  else {
    const [p, q, r] =
      ab >= bc && ab >= ca ? [a, b, c] : bc >= ca ? [b, c, a] : [c, a, b];
    const m = p.map((v, i) => (v + q[i]) / 2);
    fine([p, m, r], out);
    fine([m, q, r], out);
  }
  return out;
}

const turnsIn = new WeakMap<World, Turn[]>();

/** The tracks of turning cars over the paving drawn in `road`. */
export function turnTracksMesh(world: World, road: Group): Mesh[] {
  const net = world.gen.net;
  if (!net?.wornJunctions) return [];
  let turns = turnsIn.get(world);
  if (!turns) turnsIn.set(world, (turns = turnsOf(world, net)));
  return filmOver(world, road, turns, {
    name: 'turnTracks',
    material: turnMaterial,
    renderOrder: -0.1,
    at: ({ line, weight }, x, z) => {
      const m = onCurve(line, x, z);
      const f = m.s / line[line.length - 1][5];
      return [
        0.5 - m.t / m.hw / 2,
        weight *
          smoothstep(0, FADE_IN, f) *
          (1 - smoothstep(1 - FADE_OUT, 1, f)),
      ];
    },
    // (nothing to see there: before or after the turn, or beside its tracks)
    empty: (uv) =>
      uv.every((v) => v[1] < 0.02) ||
      uv.every((v) => v[0] < TRACK_RIM) ||
      uv.every((v) => v[0] > 1 - TRACK_RIM),
  });
}

/** What lies on the paving along some lines (`filmOver`): its texture's place at a point, and where that is empty. */
export interface Film<L> {
  name: string;
  material: () => MeshStandardMaterial;
  /** (it lies on the road: drawn before the other see-through things over it) */
  renderOrder: number;
  at: (line: L, x: number, z: number) => [number, number];
  empty: (uv: [number, number][]) => boolean;
}

/** A film over the paving drawn in `road` (the stage ribbon, the network's group `net` and the v1 lanes' `paths`). */
export function filmOver<L extends Pick<Turn, 'line' | 'box'>>(
  world: World,
  road: Group,
  lines: L[],
  film: Film<L>,
): Mesh[] {
  const parts = new Map<
    string,
    { pos: number[]; nor: number[]; uv: number[]; idx: number[] }
  >();
  const q = newRoadQuery();
  const ribbons = road.children.filter(
    (o) => o instanceof Mesh && o.name !== 'stage:wear',
  );
  const paving = [
    ...(road.getObjectByName('net')?.children ?? []).filter((o) =>
      PAVING.test(o.name),
    ),
    ...(road.getObjectByName('paths')?.children ?? []).filter((o) =>
      (o as Mesh<BufferGeometry>).geometry?.hasAttribute('jw'),
    ),
  ];
  for (const [meshes, ribbon] of [
    [ribbons, true],
    [paving, false],
  ] as const)
    for (const o of meshes) {
      const g = (o as Mesh<BufferGeometry>).geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox!;
      const here = lines.filter(
        ({ box }) =>
          box[0] < b.max.x &&
          box[2] > b.min.x &&
          box[1] < b.max.z &&
          box[3] > b.min.z,
      );
      if (!here.length || !g.index) continue;
      const pos = g.getAttribute('position');
      const nor = g.getAttribute('normal');
      const idx = g.index.array;
      const xAt = (v: number) => pos.getX(v);
      const zAt = (v: number) => pos.getZ(v);
      const long = LONG.test(o.name);
      const pieces = (tri: number[]): Corner[][] => {
        let poly: Corner[] = tri.map((v) => {
          const [x, z] = [xAt(v), zAt(v)];
          // (the paving runs on under the stage ribbon's edge: the film goes over to the ribbon there)
          let inside = -1;
          if (!ribbon && world.gen.net?.stageRibbon) {
            world.road.query(x, z, q);
            if (q.found) inside = q.halfWidth * RIBBON_EDGE - q.distance;
          }
          return [
            x,
            pos.getY(v),
            z,
            nor.getX(v),
            nor.getY(v),
            nor.getZ(v),
            inside,
          ];
        });
        if (poly.some((p) => p[6] > 0)) poly = outside(poly);
        if (poly.length < 3) return [];
        // (cut small: a line's place bends between the corners of a long triangle, smearing the texture)
        return long
          ? poly.slice(2).flatMap((c, k) => fine([poly[0], poly[k + 1], c], []))
          : [poly];
      };
      for (let i = 0; i < idx.length; i += 3) {
        const [x0, x1, x2] = [xAt(idx[i]), xAt(idx[i + 1]), xAt(idx[i + 2])];
        const [z0, z1, z2] = [zAt(idx[i]), zAt(idx[i + 1]), zAt(idx[i + 2])];
        const maxX = Math.max(x0, x1, x2);
        const minX = Math.min(x0, x1, x2);
        const maxZ = Math.max(z0, z1, z2);
        const minZ = Math.min(z0, z1, z2);
        // (the triangle's pieces, the same for every line over it)
        let cut: Corner[][] | undefined;
        for (const l of here) {
          const { line, box } = l;
          if (maxX < box[0] || minX > box[2] || maxZ < box[1] || minZ > box[3])
            continue;
          cut ??= pieces([idx[i], idx[i + 1], idx[i + 2]]);
          if (!cut.length) break;
          const key = `${Math.floor(line[0][0] / TILE)},${Math.floor(line[0][1] / TILE)}`;
          for (const corners of cut) {
            const uv = corners.map(([x, , z]) => film.at(l, x, z));
            if (film.empty(uv)) continue;
            let part = parts.get(key);
            if (!part)
              parts.set(key, (part = { pos: [], nor: [], uv: [], idx: [] }));
            const base = part.pos.length / 3;
            corners.forEach((p, k) => {
              part.pos.push(p[0], p[1], p[2]);
              part.nor.push(p[3], p[4], p[5]);
              part.uv.push(uv[k][0], uv[k][1]);
              if (k > 1) part.idx.push(base, base + k - 1, base + k);
            });
          }
        }
      }
    }
  return [...parts.values()].map((part) => {
    const g = new BufferGeometry();
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(part.pos), 3),
    );
    g.setAttribute(
      'normal',
      new BufferAttribute(new Float32Array(part.nor), 3),
    );
    g.setAttribute('uv', new BufferAttribute(new Float32Array(part.uv), 2));
    g.setIndex(part.idx);
    g.computeBoundingSphere();
    return filmMesh(film, g);
  });
}

/** A piece of a film. */
export function filmMesh(
  film: Pick<Film<unknown>, 'name' | 'material' | 'renderOrder'>,
  g: BufferGeometry,
): Mesh {
  const m = new Mesh(g, film.material());
  m.name = film.name;
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  m.renderOrder = film.renderOrder;
  return m;
}
