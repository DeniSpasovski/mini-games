import {
  CylinderGeometry,
  IcosahedronGeometry,
  Matrix4,
  Vector2,
  type Color,
} from 'three';
import type { Local, V3 } from '../../ajvatovci/hilltop/build/shapes';
import type { Frame } from '../../ajvatovci/start-row/build/kit';
import { Rng } from '../../../../../shared/rng';
import {
  CANAL,
  CANAL_BED,
  CANAL_CORNER,
  CANAL_END,
  CANAL_ROAD,
  CANAL_STREET,
  CANAL_YARD,
  CORNER_GROUND,
  mainRoadZ,
  streetAt,
  yardLevel,
  type P,
} from './layout';
import { railing, run, softEdge, type Lift } from './runs';

/**
 * The open canal at the corner of the village street and the main road: a concrete wall along the street, a wall of
 * river stones with a railing on the yard's side, the culvert under the main road, weeds and stones in its bed.
 */

type Put = (x: number, z: number, yaw: number, y: number) => Local;

const CONCRETE = '#d2cabb';
const COPING = '#bdb5a3';
const DARK = '#15130f';
const FOOT = CANAL_BED - 0.25;

/** Where the two signs for those who come down the street stand. */
export const SIGNS = ((): { x: number; z: number; yaw: number } => {
  const p = streetAt(9, -3.3);
  return { x: p.x, z: p.z, yaw: Math.atan2(p.tx, p.tz) };
})();

/** `line` carried on by `d` m past its end (or before its start). */
function longer(line: P[], d: number, start = false): P[] {
  const l = start ? [...line].reverse() : line;
  const [a, b] = l.slice(-2);
  const k = d / Math.hypot(b[0] - a[0], b[1] - a[1]);
  const out: P[] = [...l, [b[0] + (b[0] - a[0]) * k, b[1] + (b[1] - a[1]) * k]];
  return start ? out.reverse() : out;
}

/** The part of a straight `line` from `a` to `b` m along it. */
function part([p, q]: P[], a: number, b: number): P[] {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  return [a, b].map((d): P => [
    p[0] + ((q[0] - p[0]) * d) / l,
    p[1] + ((q[1] - p[1]) * d) / l,
  ]);
}

/** Give way over turn right, on one post that has been leant on. */
function signs(l: Local): void {
  const lean = new Matrix4().makeRotationZ(0.14);
  const grey = '#8d9296';
  l.add(
    'metal',
    new CylinderGeometry(0.03, 0.03, 3.2, 10).translate(0, 1.2, 0),
    grey,
    lean,
  );
  const plate = (
    key: 'metal' | 'paint',
    pts: [number, number][],
    z: number,
    color: string,
    want: V3,
  ) =>
    l.fan(
      key,
      pts.map(([x, y]): V3 => {
        const v = [
          x * Math.cos(0.14) - y * Math.sin(0.14),
          x * Math.sin(0.14) + y * Math.cos(0.14),
        ];
        return [v[0], v[1], z];
      }),
      color,
      want,
      () => [0, 0],
    );
  const tri = (r: number): [number, number][] => {
    // (its corners rounded)
    const out: [number, number][] = [];
    for (let c = 0; c < 3; c++) {
      const a = -Math.PI / 2 + (c * Math.PI * 2) / 3;
      for (let k = -2; k <= 2; k++) {
        const b = a + (k / 2) * (Math.PI / 3);
        out.push([
          Math.cos(a) * r + Math.cos(b) * 0.05,
          2.32 + Math.sin(a) * r + Math.sin(b) * 0.05,
        ]);
      }
    }
    return out;
  };
  const disc = (r: number): [number, number][] =>
    Array.from({ length: 26 }, (_, i) => {
      const a = (i / 26) * Math.PI * 2;
      return [Math.cos(a) * r, 1.58 + Math.sin(a) * r];
    });
  for (const [pts, color] of [
    [tri(0.47), '#c3202b'],
    [disc(0.31), '#f1f1ee'],
  ] as const) {
    plate('metal', pts, 0.034, grey, [0, 0, -1]);
    plate('paint', pts, 0.042, color, [0, 0, 1]);
  }
  plate('paint', tri(0.3), 0.046, '#f1f1ee', [0, 0, 1]);
  plate('paint', disc(0.29), 0.046, '#1c4fa3', [0, 0, 1]);
  // The arrow: up, round, to the right.
  const bent: [number, number][] = [
    [-0.12, 1.4],
    [-0.12, 1.58],
    [-0.09, 1.65],
    [-0.02, 1.68],
    [0.06, 1.68],
  ];
  const w = 0.03;
  for (let i = 1; i < bent.length; i++) {
    const [a, b] = [bent[i - 1], bent[i]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [nx, ny] = [(-(b[1] - a[1]) / d) * w, ((b[0] - a[0]) / d) * w];
    plate(
      'paint',
      [
        [a[0] - nx, a[1] - ny],
        [b[0] - nx, b[1] - ny],
        [b[0] + nx, b[1] + ny],
        [a[0] + nx, a[1] + ny],
      ],
      0.05,
      '#f1f1ee',
      [0, 0, 1],
    );
  }
  plate(
    'paint',
    [
      [0.05, 1.58],
      [0.18, 1.68],
      [0.05, 1.78],
    ],
    0.05,
    '#f1f1ee',
    [0, 0, 1],
  );
}

export function canal(f: Frame, put: Put, ground: Lift, grass: Color): void {
  const road: Lift = (x) => ground(x, mainRoadZ(x) - 3.5);
  const yard: Lift = (x, z) => yardLevel(x, z);
  // The street's height beside its wall, wherever along it.
  const s0 = streetAt(6, -2.6);
  const street: Lift = (x, z) => {
    const s = 6 + (x - s0.x) * s0.tx + (z - s0.z) * s0.tz;
    const p = streetAt(Math.max(4, Math.min(16, s)), -2.6);
    return ground(p.x, p.z);
  };

  f.polygon(
    'gravel',
    CANAL.map(([x, z]) => new Vector2(x, z)),
    CANAL_BED + 0.03,
    '#8d8270',
  );
  // Along the street: concrete, its kerb a hand over the asphalt.
  run(f, 'wall', longer(CANAL_STREET, 0.9, true), {
    off: [-0.27, 0],
    y: [0, 0.1],
    foot: FOOT,
    color: CONCRETE,
    lift: street,
  });
  f.polygon(
    'gravel',
    CORNER_GROUND.map(([x, z]) => new Vector2(x, z)),
    0.02,
    '#b9ac96',
    { lift: street },
  );
  // The yard's side: river stones, a concrete coping, the railing on it. The yard behind.
  const bank = longer(CANAL_YARD, 0.9);
  const corner = longer(CANAL_CORNER, 0.2);
  run(f, 'drystone', corner, {
    off: [-0.3, 0],
    y: [0, 0.03],
    foot: FOOT,
    color: '#a79c8d',
    lift: street,
  });
  run(f, 'drystone', bank, {
    off: [-0.35, 0],
    y: [0, 0.02],
    foot: FOOT,
    color: '#b3a797',
    lift: yard,
  });
  run(f, 'wall', bank, {
    off: [-0.4, 0.06],
    y: [0.02, 0.12],
    color: COPING,
    lift: yard,
  });
  railing(f, CANAL_YARD, { off: -0.17, lift: yard, y: 0.12, tall: 0.95 });
  softEdge(
    f,
    'lawnSoft',
    [part(CANAL_YARD, 0.7, 1)[0], ...CANAL_YARD.slice(1)],
    {
      from: -0.38,
      to: -2.6,
      fade: 0.8,
      color: grass,
      lift: ground,
    },
  );
  // The far end: under the slab the yard's concrete lies on.
  run(f, 'wall', CANAL_END, {
    off: [-0.9, -0.86],
    y: [0, 0],
    foot: FOOT,
    color: DARK,
    lift: street,
  });
  run(f, 'wall', CANAL_END, {
    off: [-1, 0.08],
    y: [-0.17, 0.05],
    color: '#c3bcab',
    lift: street,
  });

  // Under the main road: the headwall round the culvert's mouth, the slab up to the asphalt.
  const long = Math.hypot(
    CANAL_ROAD[1][0] - CANAL_ROAD[0][0],
    CANAL_ROAD[1][1] - CANAL_ROAD[0][1],
  );
  const [m0, m1, head] = [1.1, 3.1, -0.1];
  for (const [a, b] of [
    [0, m0],
    [m1, long],
  ])
    run(f, 'wall', part(CANAL_ROAD, a, b), {
      off: [-0.3, 0],
      y: [0, 0],
      foot: FOOT,
      color: '#8f897d',
      lift: road,
    });
  run(f, 'wall', part(CANAL_ROAD, m0, m1), {
    off: [-0.3, 0],
    y: [0, 0],
    foot: head,
    color: '#8f897d',
    lift: road,
  });
  // (inside it)
  run(f, 'wall', part(CANAL_ROAD, m0, m1), {
    off: [-0.42, -0.4],
    y: [0, -0.2],
    foot: FOOT,
    color: DARK,
    lift: road,
  });
  for (const d of [m0 - 0.05, m1])
    run(f, 'wall', part(CANAL_ROAD, d, d + 0.05), {
      off: [-0.4, -0.3],
      y: [0, -0.2],
      foot: FOOT,
      color: '#2a2722',
      lift: road,
    });
  run(f, 'wall', part(CANAL_ROAD, -0.4, long + 0.5), {
    off: [-0.58, 0.07],
    y: [-0.12, 0.03],
    color: '#b8b1a2',
    lift: road,
  });

  // A concrete manhole's ring in the bed, stones and lumps of old concrete at the street's end.
  const ring = put(-1306, 3872.4, 0.3, CANAL_BED);
  ring.add(
    'wall',
    new CylinderGeometry(0.45, 0.45, 0.42, 20).translate(0, 0.21, 0),
    '#8b857a',
  );
  ring.add(
    'wall',
    new CylinderGeometry(0.5, 0.5, 0.07, 20).translate(0, 0.45, 0),
    '#77726a',
  );
  const rng = new Rng(0xca4a);
  for (let i = 0; i < 26; i++) {
    const s = rng.range(8.5, 11);
    const p = streetAt(s, -3.05 - rng.range(0, 0.6 + (11 - s) * 0.2));
    const r = rng.range(0.1, 0.24);
    const heap = Math.max(0, 9.6 - s) * 0.4;
    put(p.x, p.z, rng.range(0, 6), CANAL_BED + rng.range(0, heap)).add(
      'limestone',
      new IcosahedronGeometry(r, 1).scale(1.25, 0.75, 1),
      rng.pick(['#a39a8b', '#8f897f', '#b3a896']),
    );
  }
  signs(put(SIGNS.x, SIGNS.z, SIGNS.yaw, CANAL_BED + 0.65));
}
