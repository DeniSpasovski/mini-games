import { BufferAttribute, BufferGeometry, Color, type Group } from 'three';
import { Noise2D, smoothstep } from '../../../../shared/noise';
import { Rng } from '../../../../shared/rng';
import type { Landmark } from '../../world/landmarks';
import { BROOK } from '../../world/terrain-gen';
import { LOT_SET } from './lot-set';
import type { World } from '../../world/world';
import { newPathQuery } from '../../world/real-data';
import { newRoadQuery } from '../../world/road';
import { Bucket, Frame } from '../ajvatovci/start-row/build/kit';
import { tileOf } from '../ajvatovci/start-row/build/materials';
import { offLine, type P } from './ginovci/layout';

/**
 * The brook over the hill track (stage 5 430 m): half a metre of water a few cm deep (world/water-mesh.ts) on a strip of
 * wet earth and washed pebbles laid across the road, small ones in the wheel tracks, fist-sized ones at the road's edges.
 */

/** The brook's line there (data.json, its OSM way). */
const LINE: P[] = [
  [89.1, -895],
  [82.3, -863.7],
];
/** The strip reaches this far off the road's edge (m), its stones thinning out past `THICK`, and this far to a side of the brook. */
const REACH = 11;
const THICK = 3;
const SIDE = 1.5;
/** The stage road is drawn this far over its ground (m). */
const ROAD_LIFT = 0.02;
const MID: P = [86.8, -884.5];

const big = new Noise2D(0x91);
const fine = new Noise2D(0x92);

const MUD = new Color().setRGB(0.36, 0.25, 0.16);
const DAMP = new Color().setRGB(0.86, 0.6, 0.38);
/** Creek stones: greys, a few tan and rusty ones, a pale one now and then. */
const STONES = [
  '#8f8a7e',
  '#a1988a',
  '#7d766a',
  '#9b8c78',
  '#b0a088',
  '#9c8268',
  '#8b8680',
  '#b8b0a0',
].map((c) => new Color(c));

/** A smooth unit ball: 20 triangles, or 80. */
function ball(split: boolean): number[][] {
  const t = (1 + Math.sqrt(5)) / 2;
  // prettier-ignore
  const v = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(unit);
  // prettier-ignore
  const f = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
  const mid = (a: number[], b: number[]) => unit(a.map((c, i) => c + b[i]));
  return f.flatMap((k) => {
    const [a, b, c] = k.map((i) => v[i]);
    if (!split) return [a, b, c];
    const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
    return [a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca];
  });
}
function unit(p: number[]): number[] {
  const l = Math.hypot(p[0], p[1], p[2]);
  return p.map((c) => c / l);
}

function* build(world: World): Generator<void, Group | undefined> {
  const { gen } = world;
  const net = gen.channels;
  const q = net?.query(MID[0], MID[1], newPathQuery());
  if (!net || !q?.found) return undefined;
  const over = gen
    .channelCrossings(q.path)
    .find((c) => q.along >= c.from && q.along <= c.to);
  if (!over) return undefined;
  const road = newRoadQuery();
  const fromRoad = (x: number, z: number): number =>
    gen.road.query(x, z, road).found ? road.distance - road.halfWidth : 99;
  const [a0, a1] = [
    { x: 0, z: 0 },
    { x: 0, z: 0 },
  ];
  /** The point `a` m along the brook, `v` m to its side. */
  const at = (a: number, v: number): P => {
    net.pointAt(q.path, a - 0.5, a0);
    net.pointAt(q.path, a + 0.5, a1);
    const l = Math.hypot(a1.x - a0.x, a1.z - a0.z) || 1;
    return [
      (a0.x + a1.x) / 2 + ((a1.z - a0.z) / l) * v,
      (a0.z + a1.z) / 2 - ((a1.x - a0.x) / l) * v,
    ];
  };
  /** The top of the strip: the ground, its hollows (the road's ditches) filled up to the brook's bed. */
  const top = (a: number, v: number): number => {
    const [x, z] = at(a, v);
    const land = world.analytic.height(x, z);
    const bed = gen.channelWaterLevel(q.path, a) - BROOK.depth;
    return (
      land +
      Math.max(0, bed - land) * (1 - smoothstep(0.45, SIDE - 0.1, Math.abs(v)))
    );
  };
  let from = q.along;
  let to = q.along;
  while (from > over.from && fromRoad(...at(from, 0)) < REACH) from -= 0.25;
  while (to < over.to && fromRoad(...at(to, 0)) < REACH) to += 0.25;

  const bucket = new Bucket();
  const f = new Frame(bucket, 'crossing', undefined, { x: 0, z: 0 });

  // The strip: dark wet earth by the water, damp grit further out, ragged and thin at its edges.
  const [tu, tv] = tileOf('creekEarth');
  const rows = Math.round((to - from) / 0.25);
  const cols = Math.round((2 * SIDE) / 0.15);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new Color();
  for (let i = 0; i <= rows; i++)
    for (let k = 0; k <= cols; k++) {
      const a = from + ((to - from) * i) / rows;
      const v = -SIDE + (2 * SIDE * k) / cols;
      const [x, z] = at(a, v);
      pos.push(x, top(a, v) + ROAD_LIFT + 0.01, z);
      const e = 0.2;
      const s = (top(a, v + e) - top(a, v - e)) / (2 * e);
      const g = (top(a + e, v) - top(a - e, v)) / (2 * e);
      const [px, pz] = at(a, v + 1);
      const [ax, az] = [px - x, pz - z];
      const n = unit([-s * ax + g * az, 1, -s * az - g * ax]);
      nor.push(n[0], n[1], n[2]);
      uv.push(x / tu, z / tv);
      const w =
        Math.abs(v) +
        0.28 * big.noise2(x * 0.9, z * 0.9) +
        0.14 * fine.noise2(x * 3, z * 3);
      c.lerpColors(MUD, DAMP, smoothstep(0.3, 0.95, w)).multiplyScalar(
        1 + 0.15 * fine.noise2(x * 1.7 + 9, z * 1.7),
      );
      const end = smoothstep(0, 3, Math.min(a - from, to - a));
      col.push(c.r, c.g, c.b, end * (1 - smoothstep(0.85, 1.35, w)));
    }
  for (let i = 0; i < rows; i++)
    for (let k = 0; k < cols; k++) {
      const p = i * (cols + 1) + k;
      idx.push(p, p + cols + 1, p + 1, p + 1, p + cols + 1, p + cols + 2);
    }
  const g = new BufferGeometry();
  const set = (n: string, d: number[], size: number) =>
    g.setAttribute(n, new BufferAttribute(new Float32Array(d), size));
  set('position', pos, 3);
  set('normal', nor, 3);
  set('uv', uv, 2);
  set('color', col, 4);
  g.setIndex(idx);
  f.add('creekEarth', g);
  yield;

  // The stones, half sunk: thick in the water and at the road's edges, thinning out to the sides.
  const rng = new Rng(0x5430);
  const small = ball(false);
  const large = ball(true);
  const stone = (a: number, v: number, r: number): void => {
    const [x, z] = at(a, v);
    const [sx, sy, sz] = [
      r * rng.range(0.85, 1.35),
      r * rng.range(0.5, 0.8),
      r * rng.range(0.7, 1.05),
    ];
    const turn = rng.next() * Math.PI * 2;
    const [cs, sn] = [Math.cos(turn), Math.sin(turn)];
    const seed = rng.next() * 50;
    const y = top(a, v) + ROAD_LIFT + sy * rng.range(0.05, 0.45);
    // (wet stones are darker)
    const wet = 1 - 0.45 * (1 - smoothstep(0.25, 0.5, Math.abs(v)));
    c.copy(rng.pick(STONES)).multiplyScalar(wet * rng.range(1.7, 2.7));
    const [p, n, t]: number[][] = [[], [], []];
    for (const d of r > 0.064 ? large : small) {
      const k =
        1 +
        0.2 * fine.noise2(d[0] * 1.3 + seed, d[2] * 1.3 + d[1]) +
        0.1 * big.noise2(d[1] * 2 + seed, d[0] * 2);
      const [lx, ly, lz] = [d[0] * k * sx, d[1] * k * sy, d[2] * k * sz];
      p.push(x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs);
      const m = unit([d[0] / sx, d[1] / sy, d[2] / sz]);
      n.push(m[0] * cs + m[2] * sn, m[1], -m[0] * sn + m[2] * cs);
      t.push(lx + seed, lz + ly + seed);
    }
    const s = new BufferGeometry();
    s.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
    s.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3));
    s.setAttribute('uv', new BufferAttribute(new Float32Array(t), 2));
    f.add('creekStone', s, c);
  };
  const spread = (): number =>
    (rng.next() + rng.next() + rng.next() - 1.5) * 0.85;
  /** `n` stones a metre of brook, fewer away from the road; `wide` = how far they lie to its sides. */
  function* strew(
    n: number,
    wide: number,
    size: (edge: number) => number,
  ): Generator<void> {
    for (let i = 0; i < (to - from) * n; i++) {
      const a = rng.range(from + 0.3, to - 0.3);
      const v = spread() * wide;
      const edge = fromRoad(...at(a, v));
      if (rng.next() > 0.25 && edge > THICK + 2 * rng.next()) continue;
      stone(a, v, size(edge));
    }
    yield;
  }
  yield* strew(110, 1, () => 0.013 + 0.034 * rng.next() ** 2.2);
  yield* strew(180, 1.45, () => rng.range(0.028, 0.055));
  // Fist-sized and a little over off the road, lower on it.
  // (`stones` below: what a wheel feels of them)
  yield* strew(60, 1.5, (edge) =>
    edge > -0.25 ? 0.055 + 0.045 * rng.next() ** 1.6 : rng.range(0.05, 0.072),
  );
  const group = bucket.build('petralica brook crossing', LOT_SET);
  // (under the water, which lies on it)
  for (const m of group.children)
    if (m.name.endsWith('creekEarth')) m.renderOrder = -0.15;
  return group;
}

export const brookCrossingLandmark: Landmark = {
  id: 'petralica-brook-crossing',
  // (no grass in the water: scatter asks this before the road does)
  occupies: (x, z, m) =>
    Math.hypot(x - MID[0], z - MID[1]) < 12 + m &&
    offLine(LINE, x, z) < 0.7 + m,
  // (a tyre bridges the gaps between them: it rides up a third of what they stand out)
  stones: (x, z) => {
    if (Math.abs(x - MID[0]) > 8 || Math.abs(z - MID[1]) > 8) return 0;
    const near = 1 - smoothstep(0.7, 1.3, offLine(LINE, x, z));
    return near && 0.024 * near * (0.55 + 0.45 * fine.noise2(x * 3.2, z * 3.2));
  },
  replaces: () => false,
  colliders: () => [],
  instances: () => [],
  inWorker: true,
  build,
};
