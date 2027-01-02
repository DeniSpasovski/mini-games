import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  Matrix4,
  ShapeUtils,
  Vector2,
} from 'three';
import { Noise2D, smoothstep } from '../../../../../shared/noise';
import type { ScatterInstance } from '../../../world/scatter';
import type { TerrainSampler } from '../../../world/heightfield';
import { newRoadQuery, type Road } from '../../../world/road';
import { landNormal } from '../../../world/surface-normals';
import { Local } from '../hilltop/build/shapes';
import { Bucket, subdivide, tileKey } from '../start-row/build/kit';
import { tileOf } from '../start-row/build/materials';
import { meshFence } from '../start-row/build/props';
import { BARN, BARN_GATE, BARN_YARD } from '../village';

/**
 * Round the roadside stock barn: the black lattice gate across its drive, the chain-link fence of its yard along the
 * road, the post-and-wire fences of the fields past it, and the walnut in the yard. The fences are only drawn: the car
 * goes through them as through the grass they stand in.
 */

const IRON = '#1d1f22';
const POST = '#6f685a';
const WIRE = '#6d6f70';

const GATE_H = 2.5;

type Triangle = [Vector2, Vector2, Vector2];

/** A bar in a gate leaf's own plane (u along it, y up), from `a` to `b`. */
function bar(
  l: Local,
  frame: Matrix4,
  a: [number, number],
  b: [number, number],
  thick: number,
): void {
  const du = b[0] - a[0];
  const dy = b[1] - a[1];
  l.add(
    'paint',
    new BoxGeometry(Math.hypot(du, dy), thick, thick * 0.7),
    IRON,
    frame
      .clone()
      .multiply(
        new Matrix4()
          .makeTranslation((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0)
          .multiply(new Matrix4().makeRotationZ(Math.atan2(dy, du))),
      ),
  );
}

/** One leaf, `w` wide: its frame and the diagonal lattice. */
function leaf(l: Local, frame: Matrix4, w: number): void {
  const [y0, y1] = [0.12, GATE_H];
  for (const u of [0.04, w - 0.04]) bar(l, frame, [u, 0.05], [u, y1], 0.08);
  for (const u of [w / 3, (2 * w) / 3]) bar(l, frame, [u, y0], [u, y1], 0.045);
  for (const y of [y0, y1]) bar(l, frame, [0, y], [w, y], 0.06);
  // Both ways at about 58 degrees, each clipped to the frame.
  const slope = 1.6;
  for (const k of [1, -1])
    for (let c = -(y1 - y0) / slope; c < w + 0.01; c += 0.42) {
      // The line u = c + (y - from) / slope, `from` = the bottom or the top rail.
      const from = k > 0 ? y0 : y1;
      const to = k > 0 ? y1 : y0;
      const lo = Math.max(0, -c * slope);
      const hi = Math.min(y1 - y0, (w - c) * slope);
      if (hi - lo < 0.15) continue;
      const point = (d: number): [number, number] => [
        c + d / slope,
        from + Math.sign(to - from) * d,
      ];
      bar(l, frame, point(lo), point(hi), 0.035);
    }
}

/** The drawn terrain's height: its 1 m grid, two triangles a cell (as `Heightfield.height`). */
function drawn(
  ground: Pick<TerrainSampler, 'height'>,
  x: number,
  z: number,
): number {
  const [x0, z0] = [Math.floor(x), Math.floor(z)];
  const [fx, fz] = [x - x0, z - z0];
  const h00 = ground.height(x0, z0);
  const h11 = ground.height(x0 + 1, z0 + 1);
  if (fz > fx) {
    const h01 = ground.height(x0, z0 + 1);
    return h00 + (h11 - h01) * fx + (h01 - h00) * fz;
  }
  const h10 = ground.height(x0 + 1, z0);
  return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
}

/** The same sampler, asked once per point. */
function remembered(ground: TerrainSampler): Pick<TerrainSampler, 'height'> {
  const known = new Map<string, number>();
  return {
    height: (x, z) => {
      const key = `${x},${z}`;
      let h = known.get(key);
      if (h === undefined) known.set(key, (h = ground.height(x, z)));
      return h;
    },
  };
}

/**
 * The yard's pale crushed stone over the land's gravel, thinning out raggedly at its edges. Each corner is worked out
 * once for all the triangles that share it, in small steps (`yield`).
 */
function* gravel(l: Local, land: TerrainSampler): Generator<void> {
  const ground = remembered(land);
  const noise = new Noise2D(9027);
  const poly: Vector2[] = [];
  for (let i = 0; i < BARN_YARD.length; i += 2)
    poly.push(new Vector2(BARN_YARD[i], BARN_YARD[i + 1]));
  const edgeDist = (p: Vector2) =>
    Math.min(
      ...poly.map((a, i) => {
        const b = poly[(i + 1) % poly.length];
        const e = b.clone().sub(a);
        const t = p.clone().sub(a).dot(e) / e.lengthSq();
        return p.distanceTo(
          e.multiplyScalar(Math.min(1, Math.max(0, t))).add(a),
        );
      }),
    );
  const [tu, tv] = tileOf('gritTint');
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const c = new Color();
  const stone = new Color('#f2efe6');
  const dust = new Color('#d9c7a4');
  /** Coarse triangles, smaller ones only where the ground bulges through (down to 0.5 m). */
  const fit = (t: Triangle, step: number): Triangle[] => {
    const [a, b, q] = t.map((p) => drawn(ground, p.x, p.y));
    const bulges = [
      [0.5, 0.5, 0],
      [0, 0.5, 0.5],
      [0.5, 0, 0.5],
      [1 / 3, 1 / 3, 1 / 3],
    ].some(([u, v, w]) => {
      const x = t[0].x * u + t[1].x * v + t[2].x * w;
      const z = t[0].y * u + t[1].y * v + t[2].y * w;
      return drawn(ground, x, z) > a * u + b * v + q * w + 0.03;
    });
    if (!bulges || step < 1) return [t];
    const longest = Math.max(
      t[0].distanceTo(t[1]),
      t[1].distanceTo(t[2]),
      t[2].distanceTo(t[0]),
    );
    // (just under the longest edge: one split)
    return subdivide(t, longest * 0.99).flatMap((s) => fit(s, step / 2));
  };
  const tris: Triangle[] = [];
  for (const [i, j, k] of ShapeUtils.triangulateShape(poly, []))
    for (const [n, t] of subdivide([poly[i], poly[j], poly[k]], 2).entries()) {
      if (n % 1000 === 999) yield;
      tris.push(...fit(t, 2));
    }
  /** A corner's height, colour and normal. */
  const corner = (p: Vector2): number[] => {
    c.copy(stone).lerp(
      dust,
      0.55 * smoothstep(-0.3, 0.3, noise.fbm(p.x / 6, p.y / 6, 3)),
    );
    const fade = smoothstep(
      0,
      2.5,
      edgeDist(p) + noise.fbm(p.x / 2, p.y / 2, 3),
    );
    const patch = smoothstep(-0.45, 0.25, noise.fbm(p.x / 4 + 7, p.y / 4, 3));
    const alpha = 0.92 * fade * (0.75 + 0.25 * patch);
    const normal = landNormal((x, z) => drawn(ground, x, z), p.x, p.y);
    return [drawn(ground, p.x, p.y) + 0.05, c.r, c.g, c.b, alpha, ...normal];
  };
  const corners = new Map<string, number[]>();
  for (const [i, t] of tris.entries()) {
    if (i % 1000 === 999) yield;
    const turn =
      (t[1].x - t[0].x) * (t[2].y - t[0].y) -
      (t[1].y - t[0].y) * (t[2].x - t[0].x);
    for (const p of turn > 0 ? [t[0], t[2], t[1]] : t) {
      const key = `${p.x},${p.y}`;
      let k = corners.get(key);
      if (!k) corners.set(key, (k = corner(p)));
      pos.push(p.x - l.site.x, k[0], p.y - l.site.z);
      nor.push(k[5], k[6], k[7]);
      uv.push(p.x / tu, p.y / tv);
      col.push(k[1], k[2], k[3], k[4]);
    }
  }
  const deck = new BufferGeometry();
  deck.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  deck.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  deck.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  deck.setAttribute('color', new BufferAttribute(new Float32Array(col), 4));
  l.frame.add('gritTint', deck);
}

export function* buildBarnYard(
  bucket: Bucket,
  road: Road,
  ground: TerrainSampler,
): Generator<void> {
  const [x0, z0] = [BARN.x, BARN.z];
  const l = new Local(bucket, tileKey(x0, z0), { x: x0, z: z0, yaw: 0 }, 0);
  const local = (x: number, z: number) => new Vector2(x - x0, z - z0);
  const lift = (x: number, z: number) => ground.height(x + x0, z + z0);
  yield* gravel(l, ground);
  yield;

  // The gate: two leaves across the drive, from the barn's south-west corner.
  const [[ax, az], [bx, bz]] = BARN_GATE;
  const length = Math.hypot(bx - ax, bz - az);
  const yaw = Math.atan2(-(bz - az), bx - ax);
  const w = length / 2;
  for (let i = 0; i < 2; i++) {
    const u = i * w;
    const x = ax + ((bx - ax) * u) / length;
    const z = az + ((bz - az) * u) / length;
    leaf(
      l,
      new Matrix4()
        .makeTranslation(x - x0, ground.height(x, z), z - z0)
        .multiply(new Matrix4().makeRotationY(yaw)),
      w - 0.04,
    );
  }

  // A point `off` m to the right of the stage road (negative: left), at `along`.
  const beside = (along: number, off: number): [number, number] => {
    const s = road.at(along);
    return [s.x - s.tz * off, s.z + s.tx * off];
  };
  const rq = newRoadQuery();
  const alongOf = (x: number, z: number) => road.query(x, z, rq).along;

  // The yard's chain-link fence: from the gate out to the road, then back along it.
  const gateAlong = alongOf(bx, bz);
  const line = [local(bx, bz)];
  for (let s = gateAlong - 3; s > gateAlong - 54; s -= 4)
    line.push(local(...beside(s, 5.2)));
  meshFence(l.frame, line, {
    lift,
    top: 1.45,
    bottom: 0.08,
    post: POST,
    postTop: 1.7,
    square: true,
    even: true,
    rails: false,
  });

  // Post-and-wire along the fields past the barn (both sides of the road), from its far (north) corner on.
  const past = alongOf(x0 - BARN.w / 2, z0 - BARN.d / 2) + 6;
  for (const [from, off] of [
    [past, 4.8],
    [past, -4.8],
  ]) {
    const to = from + 40;
    const posts: Vector2[] = [];
    for (let s = from; s <= to; s += 3.2) posts.push(local(...beside(s, off)));
    posts.forEach((p, i) => {
      const y = lift(p.x, p.y);
      // Weathered wooden posts, none quite the same height.
      const top = 1.15 + 0.2 * ((i * 7) % 3) * 0.5;
      l.frame.box(
        'paint',
        [p.x - 0.06, y, p.y - 0.06],
        [p.x + 0.06, y + top, p.y + 0.06],
        '#6e6254',
        { bottom: false },
      );
    });
    for (const y of [0.45, 0.8, 1.1])
      l.frame.sweep(
        'metal',
        posts,
        [
          [0, y],
          [0, y + 0.012],
        ],
        WIRE,
        { lift },
      );
  }
}

/** The walnut in the yard, behind the fence. */
export function barnTrees(ground: TerrainSampler): ScatterInstance[] {
  const [x, z] = [-553, -96];
  return [
    {
      asset: 'walnut_tree',
      variant: 1,
      x,
      y: ground.height(x, z),
      z,
      rotY: 1.3,
      scale: 0.75,
      tiltX: 0,
      tiltZ: 0,
    },
  ];
}
