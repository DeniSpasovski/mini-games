import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshLambertMaterial,
  PlaneGeometry,
} from 'three';
import { Mesher } from '../items/kit';
import { TOY_COLORS } from '../map/toy/generate';
import type { MapData, ZoneInfo } from '../map/types';
import {
  applyHoleCut,
  createGroundMaterial,
  getItemMaterials,
} from './materials';
import {
  FLOOR_METRES,
  floorKindOf,
  floorTexture,
  type FloorKind,
} from './toy-floor';
import { buildEntranceSign, buildToySigns } from './toy-signs';

/** Level of the void outside the store (below the floor so the walls stand on something). */
export const VOID_Y = -0.9;

const WALL = 0xf3ead8;
const WALL_TRIM = 0xd9c9a8;
const WINDOW = 0xa9d8f2;
const BUNTING = [0xd94a3a, 0xf2c230, 0x3b82d6, 0x4fa84a, 0xe86aa6, 0xf08a2b];
const RACK = 0x6b7b8c;
const CARTONS = [0xc9a06b, 0xd8b27d, 0xb98a58, 0xe6c795, 0xa9794a];
const WALL_THICKNESS = 3;

/** Flat floor geometry: a triangle list with vertex colours (same recipe as the island ground). */
class Flat {
  private pos: number[] = [];
  private col: number[] = [];
  private c = new Color();

  quad(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y: number,
    color: number,
  ): void {
    this.c.setHex(color);
    const v: [number, number, number][] = [
      [x0, y, z0],
      [x0, y, z1],
      [x1, y, z1],
      [x0, y, z0],
      [x1, y, z1],
      [x1, y, z0],
    ];
    for (const p of v) {
      this.pos.push(...p);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }

  /** Vertical face from (x0, z0) to (x1, z1), from y = top down to y = bottom. */
  wall(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    top: number,
    bottom: number,
    color: number,
  ): void {
    this.c.setHex(color);
    const v: [number, number, number][] = [
      [x0, top, z0],
      [x1, top, z1],
      [x1, bottom, z1],
      [x0, top, z0],
      [x1, bottom, z1],
      [x0, bottom, z0],
    ];
    for (const p of v) {
      this.pos.push(...p);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }

  /** `metres`: world size of one texture tile; UVs come straight from x / z (the floor is axis aligned). */
  geometry(metres = 0): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    if (metres > 0) {
      const uv: number[] = [];
      for (let i = 0; i < this.pos.length; i += 3)
        uv.push(this.pos[i] / metres, this.pos[i + 2] / metres);
      g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    }
    g.computeVertexNormals();
    return g;
  }
}

/** A string of pennants from a to b (horizontal), hanging just off a wall facing `n`. */
function bunting(
  m: Mesher,
  a: [number, number, number],
  b: [number, number, number],
  n: [number, number, number],
  seed: number,
): void {
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const count = Math.max(1, Math.round(len / 2.2));
  const at = (t: number): [number, number, number] => {
    // each 11 m span sags in the middle
    const u = ((t * len) / 11) % 1;
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] - 4 * u * (1 - u) * 0.8,
      a[2] + (b[2] - a[2]) * t,
    ];
  };
  for (let i = 0; i < count; i++) {
    const p = at((i + 0.08) / count);
    const q = at((i + 0.92) / count);
    const tip = at((i + 0.5) / count);
    m.tri(p, q, [tip[0], tip[1] - 1.5, tip[2]], BUNTING[(i + seed) % 6], n);
    const r = at(i / count);
    const s = at((i + 1) / count);
    m.quad(
      r,
      s,
      [s[0], s[1] + 0.12, s[2]],
      [r[0], r[1] + 0.12, r[2]],
      WALL_TRIM,
      n,
    );
  }
}

/** A round post with a ball on top. */
function post(m: Mesher, x: number, z: number, h: number, color: number): void {
  m.cyl(x, 0, z, 1.25, 1.15, h, 10, WALL_TRIM);
  m.cyl(x, h * 0.3, z, 1.34, 1.34, 0.7, 10, color, { hard: true });
  m.cyl(x, h * 0.62, z, 1.3, 1.3, 0.7, 10, color, { hard: true });
  m.ball(x, h + 0.9, z, 1.1, 1.1, 1.1, color, { seg: 10, rings: 6 });
}

/** Perimeter walls (non-edible): tall on three sides, low on the camera side with an entrance gap. */
function buildWalls(hx: number, hz: number, door = 0): Mesher {
  const m = new Mesher(1); // flat walls: no chamfers to pay for
  const T = WALL_THICKNESS;
  const H = 11;
  const LOW = 1.4;
  const gap = 14; // half width of the entrance
  // north (far) wall = the stockroom: racks of taped cartons on the inner face (3 beams, 4 per bay)
  m.box(0, 0, -hz - T / 2, 2 * hx + 2 * T, H, T, WALL);
  m.box(0, H, -hz - T / 2, 2 * hx + 2 * T + 0.8, 0.6, T + 0.8, WALL_TRIM);
  for (let i = 0, x = -hx + 12; x < hx - 12; i++, x += 20) {
    const z = -hz + 0.55;
    for (const px of [-8.2, 8.2]) m.box(x + px, 0, z, 0.5, 9.4, 0.9, RACK);
    for (const [k, y] of [1.2, 4.2, 7.2].entries()) {
      m.box(x, y, z, 17.2, 0.35, 1.0, RACK);
      for (let n = 0; n < 4; n++) {
        const h = 1.6 + ((i * 3 + k * 5 + n * 7) % 3) * 0.45;
        const cx = x - 6.45 + n * 4.3;
        const col = CARTONS[(i + k * 2 + n) % CARTONS.length];
        m.box(cx, y + 0.35, z, 3.9, h, 0.85, col);
        const face = z + 0.44;
        const flat = (
          x0: number,
          x1: number,
          y0: number,
          y1: number,
          c: number,
          dz = 0,
        ) =>
          m.quad(
            [x0, y0, face + dz],
            [x1, y0, face + dz],
            [x1, y1, face + dz],
            [x0, y1, face + dz],
            c,
            [0, 0, 1],
          );
        flat(cx - 0.35, cx + 0.35, y + 0.35, y + 0.35 + h, 0xe9d7ae);
        if ((i + n + k) % 3 === 0)
          flat(cx - 1.5, cx - 0.6, y + 0.7, y + 1.3, 0xf7f3e8, 0.02);
      }
    }
  }
  // west / east walls: wallpaper stripes, a dado, framed windows and bunting
  for (const sx of [-1, 1]) {
    const face = sx * hx;
    const n: [number, number, number] = [-sx, 0, 0];
    m.box(sx * (hx + T / 2), 0, 0, T, H, 2 * hz, WALL);
    m.box(sx * (hx + T / 2), H, 0, T + 0.8, 0.6, 2 * hz + 0.8, WALL_TRIM);
    const panel = (
      z0: number,
      z1: number,
      y0: number,
      y1: number,
      c: number,
      out: number,
    ) => {
      const x = face - sx * out;
      m.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], c, n);
    };
    for (let z = -hz + 1; z < hz - 3; z += 6)
      panel(z, z + 2.4, 2, H, 0xeadfc6, 0.04);
    panel(-hz, hz, 0, 1.8, 0xc9dbe6, 0.08);
    m.box(sx * (hx - 0.15), 1.8, 0, 0.3, 0.35, 2 * hz - 1, WALL_TRIM);
    for (let z = -hz + 8; z < hz - 12; z += 14) {
      panel(z, z + 9, 3.4, 7.6, WINDOW, 0.12);
      panel(z + 0.8, z + 2.6, 3.8, 7.2, 0xcfeaf8, 0.14);
      panel(z + 4.35, z + 4.65, 3.4, 7.6, 0xffffff, 0.16);
      panel(z, z + 9, 5.6, 5.9, 0xffffff, 0.18);
      m.box(sx * (hx - 0.3), 3.05, z + 4.5, 0.6, 0.35, 9.8, 0xffffff);
      m.box(sx * (hx - 0.2), 7.6, z + 4.5, 0.4, 0.4, 9.8, 0xffffff);
    }
    bunting(
      m,
      [face - sx * 0.5, 10.4, -hz + 1],
      [face - sx * 0.5, 10.4, hz - 1],
      n,
      2,
    );
  }
  bunting(
    m,
    [-hx + 1, 11.6, -hz + 0.1],
    [hx - 1, 11.6, -hz + 0.1],
    [0, 0, 1],
    0,
  );
  for (const sx of [-1, 1])
    post(m, sx * (hx + T / 2), -hz - T / 2, H + 0.6, BUNTING[sx < 0 ? 0 : 2]);
  // south (camera) wall: low, with a gap for the doors
  for (const sx of [-1, 1]) {
    // the wall runs from the door pillar out to the corner on each side
    const near = door + sx * gap;
    const far = sx * (hx + T);
    const mid = (near + far) / 2;
    const len = Math.abs(far - near);
    if (len > 0.5) {
      m.box(mid, 0, hz + T / 2, len, LOW, T, WALL);
      m.box(mid, LOW, hz + T / 2, len, 0.3, T + 0.5, WALL_TRIM);
    }
    post(m, near, hz + T / 2, 8.6, BUNTING[sx < 0 ? 0 : 2]);
    post(m, sx * (hx + T / 2), hz + T / 2, 2.4, BUNTING[sx < 0 ? 1 : 3]);
  }
  // header over the entrance (the sign hangs on its camera side), a glass transom and a striped awning
  m.box(door, 5.2, hz + T / 2, 2 * gap, 3.4, T + 0.6, WALL_TRIM);
  m.box(door, 4.4, hz + T / 2, 2 * gap - 1.6, 0.8, 0.5, WINDOW);
  const front = hz + T + 0.3;
  const w = (2 * gap - 2) / 13;
  for (let i = 0; i < 13; i++) {
    const x0 = door - gap + 1 + i * w;
    const c = i % 2 ? 0xfff6e6 : 0xd94a3a;
    m.quad(
      [x0, 9.6, front - 0.3],
      [x0 + w, 9.6, front - 0.3],
      [x0 + w, 8.9, front + 1.1],
      [x0, 8.9, front + 1.1],
      c,
      [0, 1, 0.5],
    );
    m.tri(
      [x0, 8.9, front + 1.1],
      [x0 + w, 8.9, front + 1.1],
      [x0 + w / 2, 8.35, front + 1.1],
      c,
      [0, 0, 1],
    );
  }
  return m;
}

/** A stitched border just inside the edge of every department mat (flat paint, one mesh). */
function matBorders(plain: Flat, zones: ZoneInfo[]): void {
  const light = new Color(0xffffff);
  for (const z of zones) {
    const tint = new Color(z.color).lerp(light, 0.5).getHex();
    const i = 2.4;
    const x0 = z.x0 + i;
    const x1 = z.x1 - i;
    const z0 = z.z0 + i;
    const z1 = z.z1 - i;
    const y = 0.024;
    const dash = 2.2;
    for (let x = x0; x + dash <= x1; x += dash * 2) {
      plain.quad(x, z0, x + dash, z0 + 0.5, y, tint);
      plain.quad(x, z1 - 0.5, x + dash, z1, y, tint);
    }
    for (let zz = z0 + dash; zz + dash <= z1 - 0.5; zz += dash * 2) {
      plain.quad(x0, zz, x0 + 0.5, zz + dash, y, tint);
      plain.quad(x1 - 0.5, zz, x1, zz + dash, y, tint);
    }
  }
}

/**
 * Floor + walls for the toy store: a pastel tiled floor with the department mats (the
 * map's flat rects), a skirt under the edge so the hole walls have something to cut
 * through, and the void outside. All floor uses the stencil-cut ground material.
 */
export function buildToyGround(map: MapData): Group {
  const group = new Group();
  const { hx, hz } = map.bounds ?? { hx: 100, hz: 100 };
  // the floor in layers: terrazzo base + checker, one textured mat per department (carpet, foam tiles,
  // waves, studs ...), and the plain painted bits (tape, door mat, guide line)
  const zones = map.zones ?? [];
  const base = new Flat();
  const plain = new Flat();
  const mats = new Map<FloorKind, Flat>();
  base.quad(-hx, -hz, hx, hz, 0, TOY_COLORS.tileA);
  for (const r of map.rects) {
    const zone =
      r.y < 0.02 && r.y > 0.01
        ? zones.find(
            (z) =>
              z.x0 === r.x0 && z.z0 === r.z0 && z.x1 === r.x1 && z.z1 === r.z1,
          )
        : undefined;
    if (zone) {
      const kind = floorKindOf(zone.name);
      let f = mats.get(kind);
      if (!f) mats.set(kind, (f = new Flat()));
      f.quad(r.x0, r.z0, r.x1, r.z1, r.y, r.color);
    } else if (r.y < 0.01) base.quad(r.x0, r.z0, r.x1, r.z1, r.y, r.color);
    else plain.quad(r.x0, r.z0, r.x1, r.z1, r.y, r.color);
  }
  matBorders(plain, zones);
  const textured = (flat: Flat, kind: FloorKind) => {
    const mat = createGroundMaterial();
    mat.map = floorTexture(kind);
    const m = new Mesh(flat.geometry(FLOOR_METRES[kind]), mat);
    m.receiveShadow = true;
    group.add(m);
  };
  textured(base, 'terrazzo');
  for (const [kind, f] of mats) textured(f, kind);
  const plainMesh = new Mesh(plain.geometry(), createGroundMaterial());
  plainMesh.receiveShadow = true;
  group.add(plainMesh);

  const skirt = new Flat();
  const d = -2.6;
  skirt.wall(-hx, -hz, hx, -hz, 0.008, d, TOY_COLORS.skirt);
  skirt.wall(hx, -hz, hx, hz, 0.008, d, TOY_COLORS.skirt);
  skirt.wall(hx, hz, -hx, hz, 0.008, d, TOY_COLORS.skirt);
  skirt.wall(-hx, hz, -hx, -hz, 0.008, d, TOY_COLORS.skirt);
  group.add(
    new Mesh(
      skirt.geometry(),
      new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
    ),
  );

  const outside = new Mesh(
    new PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2),
    applyHoleCut(new MeshLambertMaterial({ color: 0xe2d6bd })),
  );
  outside.position.y = VOID_Y;
  group.add(outside);

  const walls = new Mesh(
    buildWalls(hx, hz, map.bounds?.door ?? 0).build(),
    getItemMaterials().prop,
  );
  walls.castShadow = true;
  walls.receiveShadow = true;
  group.add(walls);
  group.add(buildToySigns(map));
  group.add(buildEntranceSign(hz, map.bounds?.door ?? 0, WALL_THICKNESS + 0.3));
  return group;
}
