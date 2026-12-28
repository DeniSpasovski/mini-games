import {
  Color,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from 'three';
import { Noise2D } from '../../../shared/noise';
import { Rng } from '../../../shared/rng';
import { getItem } from '../items/catalog';
import { COLORS } from '../map/generate';
import { CANAL_Y, ROAD_Y } from '../map/spawn';
import { coastRadius, type GroundRect, type MapData } from '../map/types';
import { createGroundMaterial } from './materials';
import { Soup } from './soup';
import { WATER_Y } from './water';

/**
 * Non-edible City Island dressing, derived from the map data only (rects, blocks, placements, coast)
 * with its own seeded RNG, so it never changes item placement, points or scores:
 * the canal's deep centre stripe and foam edges plus the bridge parapets, curbs round every block,
 * roundabouts at the middle crossings, road decals (stop lines, lane arrows,
 * manholes, parking-bay ticks around the cars parked at the kerb), rocks at the waterline and a pier
 * at the harbour. Decals and curbs are stencil-cut ground (the hole opens through them) in 96 m
 * chunks, so the camera only draws the cells it sees.
 */
const CHUNK = 96;
const DECAL_Y = 0.026;

/** Ground colours as drawn (the map's rect colours are only keys for the kind of ground). */
export const LOOK = {
  grass: 0x79c264,
  lawn: 0x85ca6a,
  parkGrass: 0x6eba57,
  sand: 0xe9d7a2,
  wetSand: 0xcdb57e,
  road: 0x50545b,
  tyre: 0x484c53,
  gutter: 0x42454b,
  zebra: 0xe6e1d0,
  dash: 0xe6b63e,
  sidewalk: 0xcdc7ba,
  lotEdge: 0xaea695,
  plaza: 0xc7bda7,
  concrete: 0xaaaca7,
  joint: 0x93958f,
  path: 0xd8c497,
  pathEdge: 0xb29f76,
  playSand: 0xe6d093,
  quay: 0xa4947c,
};

/** A colour made lighter (> 1) or darker (< 1). */
export function tone(color: number, k: number): number {
  const c = (shift: number): number =>
    Math.min(255, Math.round(((color >> shift) & 255) * k)) << shift;
  return c(16) | c(8) | c(0);
}

const shade = new Color();

/** A triangle facing up with a colour per corner (soft gradients on the ground). */
export function blendTri(
  so: Soup,
  p: [number, number][],
  y: number,
  colors: number[],
): void {
  const [a, b, c] = p;
  const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0;
  const order = up ? [0, 1, 2] : [0, 2, 1];
  so.tri(
    [p[order[0]][0], y, p[order[0]][1]],
    [p[order[1]][0], y, p[order[1]][1]],
    [p[order[2]][0], y, p[order[2]][1]],
    colors[0],
  );
  const at = so.col.length - 9;
  order.forEach((k, i) => {
    shade.setHex(colors[k]);
    so.col[at + i * 3] = shade.r;
    so.col[at + i * 3 + 1] = shade.g;
    so.col[at + i * 3 + 2] = shade.b;
  });
}

/** A quad (corners in order) with a colour per corner. */
export function blendQuad(
  so: Soup,
  p: [number, number][],
  y: number,
  colors: number[],
): void {
  blendTri(so, [p[0], p[1], p[2]], y, [colors[0], colors[1], colors[2]]);
  blendTri(so, [p[0], p[2], p[3]], y, [colors[0], colors[2], colors[3]]);
}

const DECAL = {
  white: COLORS.mark,
  manhole: 0x2e3136,
  manholeRim: 0x3a3e44,
  curbTop: 0xe6e2d6,
  curbSide: 0xa9a496,
  islandRing: 0xdad5c6,
  islandGrass: 0x6bbd5a,
};

/** Cars that park at the kerb (see `sidewalkFurniture` in map/generate.ts). */
const PARKED = new Set([
  'car_sedan',
  'taxi',
  'car_compact',
  'police_car',
  'pickup',
  'van',
]);

interface Arm {
  /** Axis the road runs along. */
  axis: 'x' | 'z';
  /** Centre line across the road (x for a z road, z for an x road). */
  mid: number;
  /** Extent along the axis. */
  t0: number;
  t1: number;
}

/** `quay` = the coast the harbour was laid out on, where it is not the drawn one: the pier starts there. */
export function buildCityDecor(map: MapData, quay = map.coast): Group {
  const group = new Group();
  const rng = new Rng(map.seed * 4099 + 71);
  const groundMat = createGroundMaterial();

  // ---- chunked soups ----------------------------------------------------------------------
  const chunks = new Map<number, Soup>();
  const soupAt = (x: number, z: number): Soup => {
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    const k = (cx + 512) * 1024 + (cz + 512);
    let s = chunks.get(k);
    if (!s) chunks.set(k, (s = new Soup()));
    return s;
  };

  // ---- the map's own rects: roads, markings, sidewalks, lots, paths, water ------------------
  paveRects(map, soupAt, new Rng(map.seed * 911 + 5));

  frontPaths(map, soupAt);

  // ---- road arms + crossings from the road rects ------------------------------------------
  const roads = map.rects.filter((r) => r.color === COLORS.road);
  const arms: Arm[] = [];
  const crossings: GroundRect[] = [];
  for (const r of roads) {
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    if (Math.max(w, d) < 20) crossings.push(r);
    else if (d > w)
      arms.push({ axis: 'z', mid: (r.x0 + r.x1) / 2, t0: r.z0, t1: r.z1 });
    else arms.push({ axis: 'x', mid: (r.z0 + r.z1) / 2, t0: r.x0, t1: r.x1 });
  }
  /** World point for an arm: `t` along the road, `s` across it (+ = east for a z road, south for an x road). */
  const pt = (a: Arm, t: number, s: number): [number, number] =>
    a.axis === 'z' ? [a.mid + s, t] : [t, a.mid + s];
  /** Quad along an arm covering t in [ta, tb] and s in [sa, sb]. */
  const strip = (
    a: Arm,
    ta: number,
    tb: number,
    sa: number,
    sb: number,
    color: number,
    y = DECAL_Y,
  ) => {
    const p = [pt(a, ta, sa), pt(a, ta, sb), pt(a, tb, sb), pt(a, tb, sa)];
    soupAt((p[0][0] + p[2][0]) / 2, (p[0][1] + p[2][1]) / 2).quad(p, y, color);
  };

  // ---- curbs: a raised kerb on the road side of every sidewalk ----------------------------
  for (const r of map.rects) {
    if (r.color !== COLORS.sidewalk) continue;
    const s = soupAt((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
    const t = 0.4;
    const y0 = r.y;
    const y1 = r.y + 0.11;
    // drain gutter on the road side of the kerb (not along the canal)
    s.surf = 'asphalt';
    const g = 0.45;
    for (const [x0, z0, x1, z1] of [
      [r.x0, r.z0 - g, r.x1, r.z0],
      [r.x0, r.z1, r.x1, r.z1 + g],
      [r.x0 - g, r.z0, r.x0, r.z1],
      [r.x1, r.z0, r.x1 + g, r.z1],
    ]) {
      const x = (x0 + x1) / 2;
      const z = (z0 + z1) / 2;
      const wet = map.rects.some(
        (w) => w.y === CANAL_Y && x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1,
      );
      if (!wet) s.flat(x0, z0, x1, z1, 0.0185, LOOK.gutter);
    }
    s.surf = 'paving';
    s.box(r.x0, r.z0, r.x1, r.z0 + t, y0, y1, DECAL.curbTop, DECAL.curbSide);
    s.box(r.x0, r.z1 - t, r.x1, r.z1, y0, y1, DECAL.curbTop, DECAL.curbSide);
    s.box(
      r.x0,
      r.z0 + t,
      r.x0 + t,
      r.z1 - t,
      y0,
      y1,
      DECAL.curbTop,
      DECAL.curbSide,
    );
    s.box(
      r.x1 - t,
      r.z0 + t,
      r.x1,
      r.z1 - t,
      y0,
      y1,
      DECAL.curbTop,
      DECAL.curbSide,
    );
    s.surf = 'none';
  }

  // ---- canal: deeper centre, foam along both banks; bridge parapets where a crossing spans it -----
  const water = map.rects.filter((r) => r.y === CANAL_Y);
  for (const w of water) {
    const alongZ = Math.abs(w.x1 - w.x0 - 10) < 0.01; // 10 m wide, any length
    const s = soupAt((w.x0 + w.x1) / 2, (w.z0 + w.z1) / 2);
    const f = 0.45;
    const deep = 1.6;
    if (alongZ) {
      s.flat(
        w.x0 + deep,
        w.z0,
        w.x1 - deep,
        w.z1,
        CANAL_Y + 0.002,
        COLORS.waterDeep,
      );
      s.flat(w.x0, w.z0, w.x0 + f, w.z1, CANAL_Y + 0.003, COLORS.foam);
      s.flat(w.x1 - f, w.z0, w.x1, w.z1, CANAL_Y + 0.003, COLORS.foam);
    } else {
      s.flat(
        w.x0,
        w.z0 + deep,
        w.x1,
        w.z1 - deep,
        CANAL_Y + 0.002,
        COLORS.waterDeep,
      );
      s.flat(w.x0, w.z0, w.x1, w.z0 + f, CANAL_Y + 0.003, COLORS.foam);
      s.flat(w.x0, w.z1 - f, w.x1, w.z1, CANAL_Y + 0.003, COLORS.foam);
    }
  }
  const near = (a: number, b: number) => Math.abs(a - b) < 0.6;
  for (const cr of crossings) {
    const s = soupAt((cr.x0 + cr.x1) / 2, (cr.z0 + cr.z1) / 2);
    const t = 0.35;
    const h = ROAD_Y + 0.95;
    const rail = (x0: number, z0: number, x1: number, z1: number) =>
      s.box(x0, z0, x1, z1, ROAD_Y, h, DECAL.curbTop, DECAL.curbSide);
    for (const w of water) {
      // water arm north / south of the crossing: a parapet along that edge (and the other way round)
      if (near(w.z1, cr.z0) && near(w.x0, cr.x0))
        rail(cr.x0, cr.z0, cr.x1, cr.z0 + t);
      if (near(w.z0, cr.z1) && near(w.x0, cr.x0))
        rail(cr.x0, cr.z1 - t, cr.x1, cr.z1);
      if (near(w.x1, cr.x0) && near(w.z0, cr.z0))
        rail(cr.x0, cr.z0, cr.x0 + t, cr.z1);
      if (near(w.x0, cr.x1) && near(w.z0, cr.z0))
        rail(cr.x1 - t, cr.z0, cr.x1, cr.z1);
    }
  }

  // ---- arms: stop lines, lane arrows, manholes --------------------------------------------
  // right-hand traffic: east of a z road drives north (-z), south of an x road drives east (+x)
  const heads = (a: Arm, s: number): 1 | -1 =>
    a.axis === 'z' ? (s > 0 ? -1 : 1) : s > 0 ? 1 : -1;
  for (const a of arms) {
    wear(a);
    for (const sign of [1, -1] as const) {
      const dir = heads(a, sign);
      const end = dir > 0 ? a.t1 : a.t0;
      const back = -dir; // from the end back into the arm
      // stop line before the zebra (zebra sits 0.8..3.6 m from the end)
      strip(
        a,
        end + back * 4.2,
        end + back * 4.7,
        sign * 0.5,
        sign * 4.7,
        DECAL.white,
      );
      // straight arrow 10 m from the end, in the middle of the lane
      const ac = end + back * 10;
      const s = sign * 2.5;
      strip(
        a,
        ac + back * 1.6,
        ac - back * 0.4,
        s - 0.25,
        s + 0.25,
        DECAL.white,
      );
      // head: triangle pointing to the end
      const tip = pt(a, ac - back * 1.9, s);
      const l = pt(a, ac - back * 0.4, s - 0.85);
      const r = pt(a, ac - back * 0.4, s + 0.85);
      soupAt(tip[0], tip[1]).triN(
        [tip[0], DECAL_Y, tip[1]],
        [l[0], DECAL_Y, l[1]],
        [r[0], DECAL_Y, r[1]],
        DECAL.white,
        [0, 1, 0],
      );
    }
    // a manhole on some arms
    if (rng.chance(0.4)) {
      const t = a.t0 + (a.t1 - a.t0) * rng.range(0.3, 0.7);
      const s = rng.pick([-1, 1]) * rng.range(1.2, 3.6);
      const [x, z] = pt(a, t, s);
      const so = soupAt(x, z);
      so.disc(x, z, 0.58, DECAL_Y + 0.001, DECAL.manholeRim, 10);
      so.disc(x, z, 0.46, DECAL_Y + 0.002, DECAL.manhole, 10);
    }
  }

  /** Tyre tracks in both lanes, a repair patch here and there, oil where cars wait. */
  function wear(a: Arm): void {
    const mid = pt(a, (a.t0 + a.t1) / 2, 0);
    const so = soupAt(mid[0], mid[1]);
    so.surf = 'asphalt';
    for (const sign of [1, -1])
      for (const off of [1.65, 3.35]) {
        // fades out to the road colour at both sides
        const s = sign * off;
        for (const [sa, sb, ca, cb] of [
          [s - 0.5, s, LOOK.road, LOOK.tyre],
          [s, s + 0.5, LOOK.tyre, LOOK.road],
        ])
          blendQuad(
            so,
            [
              pt(a, a.t0, sa),
              pt(a, a.t0, sb),
              pt(a, a.t1, sb),
              pt(a, a.t1, sa),
            ],
            0.017,
            [ca, cb, cb, ca],
          );
      }
    if (rng.chance(0.55)) {
      const t = rng.range(a.t0 + 8, a.t1 - 14);
      const s = rng.pick([-1, 1]) * rng.range(0.6, 2);
      const len = rng.range(2.5, 6);
      const k = rng.pick([0.9, 1.09]);
      const p = [pt(a, t, s), pt(a, t, s + Math.sign(s) * rng.range(1.6, 2.6))];
      const far = a.axis === 'z' ? p[1][0] - a.mid : p[1][1] - a.mid;
      so.quad(
        [p[0], p[1], pt(a, t + len, far), pt(a, t + len, s)],
        0.0175,
        tone(LOOK.road, k),
      );
    }
    for (const sign of [1, -1] as const) {
      const dir = heads(a, sign);
      const end = dir > 0 ? a.t1 : a.t0;
      if (!rng.chance(0.6)) continue;
      const [x, z] = pt(a, end - dir * rng.range(6, 9), sign * 2.5);
      blob(
        so,
        x,
        z,
        rng.range(0.6, 1.1),
        0.018,
        LOOK.tyre - 0x050505,
        LOOK.road,
      );
    }
    so.surf = 'none';
  }

  // ---- parking-bay ticks around cars parked at the kerb -----------------------------------
  for (const pl of map.placements) {
    if (!PARKED.has(pl.item)) continue;
    const a = arms.find((m) => {
      const [x, z] = m.axis === 'z' ? [pl.x, pl.z] : [pl.z, pl.x];
      const across = x - m.mid;
      return Math.abs(across) < 5.2 && z > m.t0 && z < m.t1;
    });
    if (!a) continue;
    const across = (a.axis === 'z' ? pl.x : pl.z) - a.mid;
    if (Math.abs(across) < 3.2) continue; // a driving lane, not the kerb
    const [len, wid] = parkedSize(pl.item);
    const hx = Math.cos(pl.rot);
    const hz = -Math.sin(pl.rot);
    const cx = Math.sin(pl.rot);
    const cz = Math.cos(pl.rot);
    for (const e of [-1, 1]) {
      const bx = pl.x + hx * e * (len / 2 + 0.55);
      const bz = pl.z + hz * e * (len / 2 + 0.55);
      const hw = wid / 2 + 0.45;
      const th = 0.06;
      const p: [number, number][] = [
        [bx - cx * hw - hx * th, bz - cz * hw - hz * th],
        [bx + cx * hw - hx * th, bz + cz * hw - hz * th],
        [bx + cx * hw + hx * th, bz + cz * hw + hz * th],
        [bx - cx * hw + hx * th, bz - cz * hw + hz * th],
      ];
      soupAt(bx, bz).quad(p, DECAL_Y, DECAL.white);
    }
  }

  // ---- roundabouts at the crossings nearest the island centre -----------------------------
  const hasArm = (x: number, z: number) =>
    arms.some(
      (m) =>
        (m.axis === 'z'
          ? Math.abs(x - m.mid) < 1 && z > m.t0 && z < m.t1
          : Math.abs(z - m.mid) < 1 && x > m.t0 && x < m.t1) || false,
    );
  // block pitch = arm length + the 10 m crossing
  const pitch = arms.length ? arms[0].t1 - arms[0].t0 + 10 : 50;
  for (const c of crossings) {
    const x = (c.x0 + c.x1) / 2;
    const z = (c.z0 + c.z1) / 2;
    if (Math.hypot(x, z) > pitch * 1.05) continue;
    if (!(
      hasArm(x + 10, z) &&
      hasArm(x - 10, z) &&
      hasArm(x, z + 10) &&
      hasArm(x, z - 10)
    ))
      continue;
    const so = soupAt(x, z);
    so.surf = 'paving';
    so.disc(x, z, 3.7, 0.03, DECAL.islandRing, 20);
    so.surf = 'grass';
    so.disc(x, z, 2.9, 0.034, DECAL.islandGrass, 20);
    so.surf = 'none';
    // dashed lane ring
    for (let i = 0; i < 18; i++) {
      const a0 = (i / 18) * Math.PI * 2;
      const a1 = a0 + 0.22;
      const ri = 4.15;
      const ro = 4.4;
      so.quad(
        [
          [x + Math.cos(a0) * ri, z + Math.sin(a0) * ri],
          [x + Math.cos(a0) * ro, z + Math.sin(a0) * ro],
          [x + Math.cos(a1) * ro, z + Math.sin(a1) * ro],
          [x + Math.cos(a1) * ri, z + Math.sin(a1) * ri],
        ],
        DECAL_Y,
        DECAL.white,
      );
    }
  }

  for (const so of chunks.values()) {
    if (!so.triangles) continue;
    const m = new Mesh(so.geometry(), groundMat);
    m.receiveShadow = true;
    group.add(m);
  }

  // ---- rocks at the waterline -------------------------------------------------------------
  const harbourAngle = harbourAt(map);
  const rocks: {
    x: number;
    z: number;
    s: number;
    rot: number;
    tint: number;
  }[] = [];
  const n = map.coast.length;
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2 + rng.range(-0.01, 0.01);
    if (harbourAngle !== null) {
      let da = Math.abs(a - harbourAngle);
      da = Math.min(da, Math.PI * 2 - da);
      if (da < 0.6) continue; // keep the bay (quay, slipway, pier) clear
    }
    if (!rng.chance(0.62)) continue;
    const r = coastRadius(map.coast, a) + rng.range(0.6, 3.2);
    const count = rng.chance(0.3) ? 2 : 1;
    for (let k = 0; k < count; k++)
      rocks.push({
        x: Math.cos(a) * r + rng.range(-1.2, 1.2),
        z: Math.sin(a) * r + rng.range(-1.2, 1.2),
        s: rng.range(0.55, 1.7),
        rot: rng.range(0, Math.PI * 2),
        tint: rng.range(0.78, 1.12),
      });
  }
  if (rocks.length) {
    const mesh = new InstancedMesh(
      new IcosahedronGeometry(1, 0),
      new MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
      rocks.length,
    );
    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Vector3(0, 1, 0);
    const col = new Color();
    rocks.forEach((rk, i) => {
      q.setFromAxisAngle(e, rk.rot);
      m.compose(
        new Vector3(rk.x, WATER_Y + rk.s * 0.3, rk.z),
        q,
        new Vector3(rk.s * 1.2, rk.s * 0.8, rk.s),
      );
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, col.setHex(0x8d9298).multiplyScalar(rk.tint));
    });
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  // ---- pier at the harbour ----------------------------------------------------------------
  if (harbourAngle !== null)
    group.add(buildPier(map, harbourAngle, groundMat, quay));
  return group;
}

/** A soft round patch: `centre` colour fading to `rim` (the ground it lies on). */
function blob(
  so: Soup,
  x: number,
  z: number,
  r: number,
  y: number,
  centre: number,
  rim: number,
): void {
  const n = 8;
  const at = (i: number): [number, number] => [
    x + Math.cos((i / n) * Math.PI * 2) * r,
    z + Math.sin((i / n) * Math.PI * 2) * r,
  ];
  for (let i = 0; i < n; i++)
    blendTri(so, [[x, z], at(i), at(i + 1)], y, [centre, rim, rim]);
}

/** Mown grass: alternating stripes across `r`, each a little uneven along its length. */
function lawn(so: Soup, r: GroundRect, color: number, noise: Noise2D): void {
  so.surf = 'grass';
  const n = Math.max(1, Math.round((r.x1 - r.x0) / 3.4));
  const w = (r.x1 - r.x0) / n;
  const m = 4;
  const len = (r.z1 - r.z0) / m;
  for (let i = 0; i < n; i++) {
    const x0 = r.x0 + i * w;
    const base = tone(color, i % 2 ? 1.035 : 0.965);
    const at = (x: number, z: number): number =>
      tone(base, 1 + noise.noise2(x / 11, z / 11) * 0.05);
    for (let j = 0; j < m; j++) {
      const z0 = r.z0 + j * len;
      const p: [number, number][] = [
        [x0, z0],
        [x0 + w, z0],
        [x0 + w, z0 + len],
        [x0, z0 + len],
      ];
      blendQuad(
        so,
        p,
        r.y,
        p.map(([x, z]) => at(x, z)),
      );
    }
  }
}

/** Large slabs, each with its own tone, and thin joints between them when `joint` is given. */
function slabs(
  so: Soup,
  r: GroundRect,
  cell: number,
  color: number,
  vary: number,
  rng: Rng,
  joint?: number,
): void {
  const n = Math.max(1, Math.round((r.x1 - r.x0) / cell));
  const m = Math.max(1, Math.round((r.z1 - r.z0) / cell));
  const w = (r.x1 - r.x0) / n;
  const d = (r.z1 - r.z0) / m;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++)
      so.flat(
        r.x0 + i * w,
        r.z0 + j * d,
        r.x0 + (i + 1) * w,
        r.z0 + (j + 1) * d,
        r.y,
        tone(
          color,
          1 + ((i + j) % 2 ? vary : -vary) + rng.range(-0.012, 0.012),
        ),
      );
  if (joint === undefined) return;
  const y = r.y + 0.001;
  for (let i = 1; i < n; i++)
    so.flat(r.x0 + i * w - 0.06, r.z0, r.x0 + i * w + 0.06, r.z1, y, joint);
  for (let j = 1; j < m; j++)
    so.flat(
      r.x0,
      r.z0 + j * d - 0.06,
      r.x1,
      r.z0 + j * d + 0.06,
      y + 0.001,
      joint,
    );
}

/** Four strips of width `w` along the inside of a rect. */
function frame(so: Soup, r: GroundRect, w: number, y: number, color: number) {
  so.flat(r.x0, r.z0, r.x1, r.z0 + w, y, color);
  so.flat(r.x0, r.z1 - w, r.x1, r.z1, y, color);
  so.flat(r.x0, r.z0 + w, r.x0 + w, r.z1 - w, y, color);
  so.flat(r.x1 - w, r.z0 + w, r.x1, r.z1 - w, y, color);
}

/** Draws every rect of the map by its kind of ground. */
function paveRects(
  map: MapData,
  soupAt: (x: number, z: number) => Soup,
  rng: Rng,
): void {
  const noise = new Noise2D(map.seed + 31);
  for (const r of map.rects) {
    const so = soupAt((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
    const plain = (color: number) =>
      so.flat(r.x0, r.z0, r.x1, r.z1, r.y, color);
    switch (r.color) {
      case COLORS.road:
        so.surf = 'asphalt';
        plain(LOOK.road);
        break;
      case COLORS.mark:
        so.surf = 'asphalt';
        plain(LOOK.zebra);
        break;
      case COLORS.markYellow:
        so.surf = 'asphalt';
        plain(LOOK.dash);
        break;
      case COLORS.sidewalk:
        // only the 3 m ring: the lot covers the middle
        so.surf = 'paving';
        frame(so, r, 3, r.y, tone(LOOK.sidewalk, rng.range(0.975, 1.025)));
        break;
      case COLORS.lawn:
        lawn(so, r, LOOK.lawn, noise);
        so.surf = 'paving';
        frame(so, r, 0.3, r.y + 0.002, LOOK.lotEdge);
        break;
      case COLORS.parkGrass:
        lawn(so, r, LOOK.parkGrass, noise);
        so.surf = 'paving';
        frame(so, r, 0.3, r.y + 0.002, LOOK.lotEdge);
        break;
      case COLORS.plaza: {
        so.surf = 'paving';
        const inner = {
          ...r,
          x0: r.x0 + 1.6,
          z0: r.z0 + 1.6,
          x1: r.x1 - 1.6,
          z1: r.z1 - 1.6,
        };
        slabs(so, inner, 3.8, LOOK.plaza, 0.028, rng);
        frame(so, r, 1.6, r.y, LOOK.lotEdge);
        break;
      }
      case COLORS.concrete:
        so.surf = 'asphalt';
        slabs(so, r, 8.5, LOOK.concrete, 0.018, rng, LOOK.joint);
        break;
      case COLORS.path: {
        // a stone edge under the gravel: the crossing path covers it where they meet
        const along = r.x1 - r.x0 > r.z1 - r.z0;
        const e = 0.25;
        so.surf = 'paving';
        so.flat(
          along ? r.x0 : r.x0 - e,
          along ? r.z0 - e : r.z0,
          along ? r.x1 : r.x1 + e,
          along ? r.z1 + e : r.z1,
          r.y - 0.0015,
          LOOK.pathEdge,
        );
        so.surf = 'dirt';
        plain(LOOK.path);
        break;
      }
      case COLORS.playSand:
        so.surf = 'sand';
        plain(LOOK.playSand);
        so.surf = 'wood';
        frame(so, r, 0.35, r.y + 0.002, 0xa8743f);
        break;
      case COLORS.quay:
        so.surf = 'wood';
        plain(LOOK.quay);
        break;
      default:
        plain(r.color);
    }
    so.surf = 'none';
  }
}

/** Door offsets (x, m) of the house models, front = +Z (`items/build-buildings.ts`). */
const DOORS: Record<string, number[]> = {
  house_small: [-1.4],
  house: [-2.0],
  townhouse_row: [-4.8, -0.8, 3.2],
};

/** Paved front paths on the residential lawns, from each door to the gate in the front fence. */
function frontPaths(
  map: MapData,
  soupAt: (x: number, z: number) => Soup,
): void {
  const lawns = map.blocks.filter((b) => b.district === 'residential');
  for (const pl of map.placements) {
    const doors = DOORS[pl.item];
    if (!doors) continue;
    if (
      !lawns.some(
        (b) => Math.abs(pl.x - b.cx) < 17 && Math.abs(pl.z - b.cz) < 17,
      )
    )
      continue;
    // the house faces +Z (rot 0) or -Z (rot pi)
    const f = Math.cos(pl.rot) > 0 ? 1 : -1;
    const so = soupAt(pl.x, pl.z);
    so.surf = 'paving';
    const front = getItem(pl.item).d / 2 - 0.3;
    const strip = (x0: number, x1: number, a: number, b: number, y: number) =>
      so.flat(
        pl.x + Math.min(x0 * f, x1 * f),
        Math.min(pl.z + a * f, pl.z + b * f),
        pl.x + Math.max(x0 * f, x1 * f),
        Math.max(pl.z + a * f, pl.z + b * f),
        y,
        LOOK.sidewalk,
      );
    if (doors.length === 1)
      strip(doors[0] - 0.65, doors[0] + 0.65, front, 9.4, 0.036);
    else {
      // a shared walk in front of the row, and one way to the gate
      for (const x of doors) strip(x - 0.6, x + 0.6, front, 6.4, 0.036);
      strip(doors[0] - 0.6, doors[doors.length - 1] + 0.6, 5.2, 6.4, 0.037);
      strip(-0.7, 0.7, 6.4, 9.4, 0.036);
    }
    so.surf = 'none';
  }
}

/** Footprint of a parked car type (length along its heading, width); vehicles run along x. */
function parkedSize(id: string): [number, number] {
  const i = getItem(id);
  return [i.w, i.d];
}

/** Direction of the harbour: the centroid angle of the quay planks (null when the map has none). */
function harbourAt(map: MapData): number | null {
  let sx = 0;
  let sz = 0;
  let n = 0;
  for (const r of map.rects)
    if (r.color === COLORS.quay) {
      sx += (r.x0 + r.x1) / 2;
      sz += (r.z0 + r.z1) / 2;
      n++;
    }
  return n ? Math.atan2(sz / n, sx / n) : null;
}

function buildPier(
  map: MapData,
  angle: number,
  groundMat: MeshLambertMaterial,
  quay: number[],
): Group {
  const g = new Group();
  const R = coastRadius(quay, angle);
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const px = -dz;
  const pz = dx;
  const start = R - 1.2; // overlaps the quay a little
  const length = 30 + coastRadius(map.coast, angle) - R; // 30 m of it over the water
  const half = 1.7;
  const deck = new Soup();
  const planks = Math.round(length / 0.55);
  for (let i = 0; i < planks; i++) {
    const t0 = start + i * 0.55;
    const t1 = t0 + 0.5;
    const c = i % 2 ? 0xa97c50 : 0xb98c5c;
    deck.surf = 'wood';
    const p: [number, number][] = [
      [dx * t0 - px * half, dz * t0 - pz * half],
      [dx * t0 + px * half, dz * t0 + pz * half],
      [dx * t1 + px * half, dz * t1 + pz * half],
      [dx * t1 - px * half, dz * t1 - pz * half],
    ];
    deck.quad(p, 0.06, c);
  }
  // deck sides and posts as one lit mesh
  const post = new Soup();
  const side = (sgn: number) => {
    const a: [number, number, number] = [
      dx * start + px * half * sgn,
      0.06,
      dz * start + pz * half * sgn,
    ];
    const b: [number, number, number] = [
      dx * (start + length) + px * half * sgn,
      0.06,
      dz * (start + length) + pz * half * sgn,
    ];
    const a2: [number, number, number] = [a[0], -0.35, a[2]];
    const b2: [number, number, number] = [b[0], -0.35, b[2]];
    const n: [number, number, number] = [px * sgn, 0, pz * sgn];
    post.triN(a, b, b2, 0x6f5238, n);
    post.triN(a, b2, a2, 0x6f5238, n);
  };
  side(1);
  side(-1);
  for (let t = start + 2; t <= start + length; t += 4)
    for (const sgn of [-1, 1]) {
      const cx = dx * t + px * (half - 0.2) * sgn;
      const cz = dz * t + pz * (half - 0.2) * sgn;
      post.box(
        cx - 0.18,
        cz - 0.18,
        cx + 0.18,
        cz + 0.18,
        WATER_Y - 1.2,
        0.2,
        0x4e3a28,
        0x4e3a28,
      );
    }
  const deckMesh = new Mesh(deck.geometry(), groundMat);
  deckMesh.receiveShadow = true;
  g.add(deckMesh);
  g.add(
    new Mesh(post.geometry(), new MeshLambertMaterial({ vertexColors: true })),
  );
  return g;
}
