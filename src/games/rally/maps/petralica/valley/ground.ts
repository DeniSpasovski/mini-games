import { BufferAttribute, BufferGeometry, Color } from 'three';
import { Noise2D, smoothstep } from '../../../../../shared/noise';
import type { World } from '../../../world/world';
import type { Frame } from '../../ajvatovci/start-row/build/kit';
import { tileOf } from '../../ajvatovci/start-row/build/materials';
import {
  nearPolygon,
  offLine,
  PLOT,
  streetAt,
  type P,
} from '../ginovci/layout';
import type { Lift } from '../ginovci/runs';
import {
  APRON,
  BED,
  BED_HALF,
  BED_ROW,
  BEDS,
  beside,
  BRIDGE,
  DRIVE,
  LANE,
  HALF,
  NEW_ROAD,
  OPEN_YARD,
  SHED_YARD,
  stageOf,
  YARD,
} from './layout';

/**
 * Loose ground laid over the land where the drawn terrain has one brown earth for all of it: crushed stone on the new
 * road's shoulders, the pale gravel of the apron and the works yard, the railway works' red soil with its tyre ruts.
 * Layers of one scan (`gritTint`), faded out by the vertices' alpha.
 */

/** Over the land, and over the road's ribbon where it lies on its edge (m). */
const LIFT = 0.05;

const big = new Noise2D(0x71);
const fine = new Noise2D(0x72);

/** What shows at a point: linear colour over the scan, and how much of it. */
type Paint = (x: number, z: number, u: number, v: number) => [Color, number];

/**
 * The land with what is drawn of it: the terrain's 1 m grid runs straight over the hollows between its points (a ditch beside
 * the road), and would stand through a thin layer laid on the land itself.
 */
export function overDrawn(world: World): Lift {
  const points = new Map<string, number>();
  const at = (i: number, k: number): number => {
    const key = `${i},${k}`;
    let h = points.get(key);
    if (h === undefined) points.set(key, (h = world.gen.meshHeight(i, k)));
    return h;
  };
  return (x, z) => {
    const [i, k] = [Math.floor(x), Math.floor(z)];
    const [u, v] = [x - i, z - k];
    const [a, b, c, d] = [
      at(i, k),
      at(i + 1, k),
      at(i, k + 1),
      at(i + 1, k + 1),
    ];
    // (either way the square may be cut in two)
    const one =
      u > v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v;
    const two =
      u + v < 1
        ? a + (b - a) * u + (c - a) * v
        : d + (c - d) * (1 - u) + (b - d) * (1 - v);
    return Math.max(world.analytic.height(x, z), one, two);
  };
}

/** A grid `u0..u1` by `vs` of points, draped on the land. */
export function layer(
  f: Frame,
  at: (u: number, v: number) => P,
  [u0, u1, step]: [number, number, number],
  vs: number[],
  lift: Lift,
  paint: Paint,
): void {
  const n = Math.round((u1 - u0) / step);
  const [tu, tv] = tileOf('gritTint');
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  for (let i = 0; i <= n; i++)
    for (const v of vs) {
      const u = u0 + ((u1 - u0) * i) / n;
      const [x, z] = at(u, v);
      const [c, a] = paint(x, z, u, v);
      pos.push(x, lift(x, z) + LIFT, z);
      const e = 0.6;
      const [dx, dz] = [
        (lift(x - e, z) - lift(x + e, z)) / (2 * e),
        (lift(x, z - e) - lift(x, z + e)) / (2 * e),
      ];
      const l = Math.hypot(dx, 1, dz);
      nor.push(dx / l, 1 / l, dz / l);
      uv.push(x / tu, z / tv);
      col.push(c.r, c.g, c.b, Math.max(0, Math.min(1, a)));
    }
  const idx: number[] = [];
  const m = vs.length;
  for (let i = 0; i < n; i++)
    for (let k = 0; k + 1 < m; k++) {
      const q = [
        i * m + k,
        i * m + k + 1,
        (i + 1) * m + k + 1,
        (i + 1) * m + k,
      ];
      if (q.every((p) => col[p * 4 + 3] <= 0.01)) continue;
      // (face up, whichever way the grid runs)
      const [a, b, d] = [q[0], q[1], q[3]].map((p) => p * 3);
      const up =
        (pos[b + 2] - pos[a + 2]) * (pos[d] - pos[a]) -
          (pos[b] - pos[a]) * (pos[d + 2] - pos[a + 2]) >
        0;
      const t = up ? q : [q[0], q[3], q[2], q[1]];
      idx.push(t[0], t[1], t[2], t[0], t[2], t[3]);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 4));
  g.setIndex(idx);
  f.add('gritTint', g);
}

export const range = (a: number, b: number, step: number): number[] => {
  const n = Math.round((b - a) / step);
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
};
export const tone = (c: Color, x: number, z: number, k: number): Color =>
  c
    .clone()
    .multiplyScalar(
      1 + k * big.noise2(x * 0.23, z * 0.23) + k * 0.6 * fine.noise2(x, z),
    );

const STONE = new Color().setRGB(1.3, 1.18, 0.98);
const PALE = new Color().setRGB(1.42, 1.26, 1.0);
const EARTHY = new Color().setRGB(1.08, 0.92, 0.72);
const SOIL = new Color().setRGB(0.4, 0.29, 0.21);
const RED = new Color().setRGB(1.02, 0.58, 0.34);

/** The point `u` m along the works' bed and `v` m left of it. */
function bedAt(u: number, v: number): P {
  let left = u;
  for (let i = 1; ; i++) {
    const [a, b] = [BED[i - 1], BED[i]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left > l && i + 1 < BED.length) {
      left -= l;
      continue;
    }
    const [tx, tz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    return [a[0] + tx * left + tz * v, a[1] + tz * left - tx * v];
  }
}
const BED_LENGTH = BED.slice(1).reduce(
  (s, b, i) => s + Math.hypot(b[0] - BED[i][0], b[1] - BED[i][1]),
  0,
);

/** 0 on the stage road's asphalt, 1 just off it. */
const offRoad = (x: number, z: number): number => {
  const o = stageOf(x, z);
  return o ? smoothstep(HALF - 0.25, HALF + 0.35, Math.abs(o.t)) : 1;
};

export function* looseGround(
  frame: (x: number, z: number) => Frame,
  lift: Lift,
): Generator<void> {
  // The shoulders, a 64 m piece at a time.
  for (const side of [1, -1])
    for (let s = NEW_ROAD.from; s < NEW_ROAD.to; s += 64) {
      const end = Math.min(NEW_ROAD.to, s + 64);
      layer(
        frame(...beside(s + 20, 0)),
        (u, v) => beside(u, side * v),
        [s, end, 1],
        [HALF - 0.4, HALF - 0.15, HALF + 0.1, 3.2, 3.6, 4.2, 4.7, 5.2, 5.8],
        lift,
        (x, z, u, v) => {
          const deck = u > BRIDGE.from - 1 && u < BRIDGE.to + 1;
          const ends =
            smoothstep(NEW_ROAD.from, NEW_ROAD.from + 8, u) *
            (1 - smoothstep(NEW_ROAD.to - 12, NEW_ROAD.to, u));
          const edge = 4.7 + 0.55 * big.noise2(x * 0.3, z * 0.3);
          return [
            // (earth trodden into it in patches)
            tone(STONE, x, z, 0.1).lerp(
              EARTHY,
              0.55 * smoothstep(0, 0.7, big.noise2(x * 0.11, z * 0.11)),
            ),
            // (kicked a little over the asphalt's edge, whole from there on: the brown verge under it would show)
            deck
              ? 0
              : ends *
                smoothstep(
                  HALF - 0.35,
                  HALF + 0.05,
                  v + 0.3 * Math.max(0, fine.noise2(x, z)),
                ) *
                (1 - smoothstep(edge - 0.5, edge + 0.4, v)),
          ];
        },
      );
      yield;
    }
  // The apron before the crossing.
  layer(
    frame(...beside(730, 9)),
    beside,
    [APRON.from - 2, APRON.to + 8, 0.5],
    [
      ...[-0.1, 0.1, 0.4, 0.8, 1.2].map((o) => HALF + o),
      ...range(HALF + 1.7, APRON.deep + 2, 1),
    ],
    // (over the side road's own asphalt, which ends under it)
    (x, z) =>
      lift(x, z) +
      0.08 * smoothstep(HALF - 0.1, HALF + 0.7, stageOf(x, z)?.t ?? 0),
    (x, z, u, v) => {
      const mid = (APRON.from + APRON.to) / 2;
      const r = Math.hypot(
        (u - mid) / ((APRON.to - APRON.from) / 2 + 2),
        (v - 2) / (APRON.deep - 2),
      );
      const n = 0.1 * big.noise2(x * 0.2, z * 0.2) + 0.05 * fine.noise2(x, z);
      return [
        tone(PALE, x, z, 0.12),
        0.93 * (1 - smoothstep(0.82, 1.02, r + n)),
      ];
    },
  );
  yield;
  // The drive by the lane, thinner towards its edges; the field lane, grass down its middle and out over its far end.
  for (const [line, from, to, side] of [
    [DRIVE, 671, 690, -1],
    [LANE, 526.5, 537.5, -1],
    [SHED_YARD, 273, 282.5, -1],
    [OPEN_YARD, 581, 603.5, 1],
  ] as const) {
    const lane = line === LANE;
    layer(
      frame(...beside((from + to) / 2, side * 12)),
      beside,
      [from, to, 0.5],
      side > 0 ? range(2.5, 11, 0.5) : range(-26, -2.5, 0.5),
      lift,
      (x, z) => {
        const edge = offLine([...line, line[0]], x, z);
        const d =
          (nearPolygon(line, x, z, 0) ? edge : -edge) +
          0.25 * fine.noise2(x, z);
        const t = -(stageOf(x, z)?.t ?? 0);
        const worn = lane
          ? (1 - smoothstep(12, 21, t)) *
            (1 - 0.6 * smoothstep(1.1, 1.6, d) * smoothstep(5, 9, t))
          : 1;
        return [
          tone(lane || side > 0 ? EARTHY : PALE, x, z, 0.1),
          0.95 * offRoad(x, z) * smoothstep(-0.35, 0.35, d) * worn,
        ];
      },
    );
  }
  yield;
  // The kitchen gardens: dug black, in ridges along the rows.
  for (const [side, from, to, near, far] of BEDS) {
    layer(
      frame(...beside((from + to) / 2, side * near)),
      (u, v) => beside(u, side * v),
      [from - 0.6, to + 0.6, 0.6],
      range(near - 0.6, far + 0.6, 0.15),
      lift,
      (x, z, u, v) => {
        const n = 0.35 * fine.noise2(x, z);
        const d = Math.min(u - from, to - u, v - near, far - v) + n;
        const ridge = Math.cos(((v - near) / BED_ROW) * Math.PI * 2);
        return [
          tone(SOIL, x, z, 0.14).multiplyScalar(0.94 + 0.16 * ridge),
          0.96 * smoothstep(-0.4, 0.4, d),
        ];
      },
    );
    yield;
  }
  // The dug plot of the first houses, before the valley's own stretch begins.
  {
    const at = (u: number, v: number): P => {
      const { x, z } = streetAt(u, v);
      return [x, z];
    };
    const { from, to, near, far } = PLOT;
    layer(
      frame(...at((from + to) / 2, near)),
      at,
      [from - 0.6, to + 0.6, 0.6],
      range(near - 0.3, far + 0.6, 0.3),
      lift,
      (x, z, u, v) => {
        const n = 0.5 * fine.noise2(x, z) + 0.4 * big.noise2(x * 0.3, z * 0.3);
        const d = Math.min(u - from, to - u, v - near + 0.3, far - v) + n;
        const clod = 0.12 * fine.noise2(x * 2.3, z * 2.3);
        return [
          tone(SOIL, x, z, 0.16).multiplyScalar(1.05 + clod),
          0.95 * smoothstep(-0.3, 0.5, d),
        ];
      },
    );
  }
  yield;
  // The works yard.
  layer(
    frame(-930, 3065),
    (u, v) => [u, v],
    [-958, -902, 1],
    range(3036, 3112, 1),
    lift,
    (x, z) => {
      if (!nearPolygon(YARD, x, z, 0)) return [PALE, 0];
      const worn = big.noise2(x * 0.12 + 5, z * 0.12);
      return [
        tone(PALE, x, z, 0.16).lerp(
          new Color().setRGB(0.75, 0.62, 0.47),
          0.35 + 0.3 * worn,
        ),
        offRoad(x, z) * (0.86 + 0.12 * worn),
      ];
    },
  );
  yield;
  // The red soil of the works: the bed with its ruts, its banks.
  for (let u = 0; u < BED_LENGTH; u += 60) {
    const end = Math.min(BED_LENGTH, u + 60);
    layer(
      frame(...bedAt(u + 30, 0)),
      bedAt,
      [u, end, 1],
      range(-14, 14, 0.5),
      lift,
      (x, z, at, v) => {
        const o = stageOf(x, z);
        const east = (o?.t ?? -60) < 0;
        // (its banks where it is cut in; beside the road and west of it only what the machines spread)
        const reach =
          BED_HALF + (east ? 5.2 * smoothstep(8, 16, -(o?.t ?? -60)) : 0.8);
        const n =
          0.9 * big.noise2(x * 0.16, z * 0.16) +
          0.4 * fine.noise2(x * 0.7, z * 0.7);
        const wander = 1.2 * big.noise2(at * 0.03, 3);
        const rut = [-2.9, -1.1, 0.8, 2.6].reduce(
          (m, r) => Math.max(m, 1 - Math.abs(v - r - wander) / 0.4),
          0,
        );
        const c = tone(RED, x, z, 0.16).multiplyScalar(1 - 0.3 * rut);
        const ends =
          smoothstep(0, 14, at) *
          (1 - smoothstep(BED_LENGTH - 16, BED_LENGTH, at));
        return [
          c,
          0.95 *
            ends *
            offRoad(x, z) *
            (1 - smoothstep(reach - 0.6, reach + 1.2, Math.abs(v) + n)),
        ];
      },
    );
    yield;
  }
}
