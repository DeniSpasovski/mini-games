import { Noise2D } from '../../../../../shared/noise';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  type ColorRepresentation,
} from 'three';
import type { V3 } from '../../ajvatovci/hilltop/build/shapes';
import type { Frame } from '../../ajvatovci/start-row/build/kit';
import { tileOf, type MatKey } from '../../ajvatovci/start-row/build/materials';
import type { P } from './layout';

/** Walls, railings and soft edges along a line on the ground, each point of it at its own height. World metres. */

export type Lift = (x: number, z: number) => number;

/** `line` with a point at least every `step` m. */
function dense(line: P[], step: number): P[] {
  const out: P[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const n = Math.max(
      1,
      Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step),
    );
    for (let k = 1; k <= n; k++)
      out.push([
        a[0] + ((b[0] - a[0]) * k) / n,
        a[1] + ((b[1] - a[1]) * k) / n,
      ]);
  }
  return out;
}

interface Station {
  p: P;
  /** To the left of the line, mitred at a corner. */
  left: P;
  along: number;
}

function stations(line: P[], step: number): Station[] {
  const pts = dense(line, step);
  const dirs = pts.slice(1).map((b, i): P => {
    const a = pts[i];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  });
  let along = 0;
  return pts.map((p, i) => {
    const [a, b] = [
      dirs[Math.max(0, i - 1)],
      dirs[Math.min(i, dirs.length - 1)],
    ];
    if (i) along += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    const [x, z] = [a[1] + b[1], -(a[0] + b[0])];
    const l = Math.hypot(x, z) || 1;
    // (never longer than twice the wall at a sharp corner)
    const m = 1 / Math.max(0.5, (x * a[1] - z * a[0]) / l);
    return { p, left: [(x / l) * m, (z / l) * m], along };
  });
}

/** The point `d` m to the left of a station. */
const off = ({ p, left }: Station, d: number): P => [
  p[0] + left[0] * d,
  p[1] + left[1] * d,
];

export interface RunOptions {
  /** From and to this far left of the line (m, right = negative). */
  off: [number, number];
  /** Its foot and its top over the ground (m). */
  y: [number, number];
  color: string;
  /** The ground's height, taken `at` m left of the line. */
  lift: Lift;
  at?: number;
  /** World height of its foot instead of `y[0]`. */
  foot?: number;
  step?: number;
}

/** A solid run (a wall, a kerb, a rail) along `line`. */
export function run(f: Frame, key: MatKey, line: P[], o: RunOptions): void {
  const [o0, o1] = o.off;
  const st = stations(line, o.step ?? 1.2);
  const h = st.map((s) => o.lift(...off(s, o.at ?? 0)));
  const at = (i: number, d: number, top: boolean): V3 => {
    const [x, z] = off(st[i], d);
    return [x, top ? h[i] + o.y[1] : (o.foot ?? h[i] + o.y[0]), z];
  };
  const face = (
    q: [V3, V3, V3, V3],
    uv: [number, number][],
    want: V3,
  ): void => {
    const [a, b, , d] = q;
    const n = [
      (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]),
      (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]),
      (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]),
    ];
    if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] >= 0)
      f.quad(key, ...q, o.color, uv);
    else
      f.quad(key, q[0], q[3], q[2], q[1], o.color, [
        uv[0],
        uv[3],
        uv[2],
        uv[1],
      ]);
  };
  for (let i = 0; i + 1 < st.length; i++) {
    const [u0, u1] = [st[i].along, st[i + 1].along];
    for (const [d, s] of [
      [o1, 1],
      [o0, -1],
    ]) {
      const q: [V3, V3, V3, V3] = [
        at(i, d, false),
        at(i + 1, d, false),
        at(i + 1, d, true),
        at(i, d, true),
      ];
      const [lx, lz] = st[i].left;
      face(
        q,
        q.map((p, k) => [k === 1 || k === 2 ? u1 : u0, p[1]]),
        [lx * s, 0, lz * s],
      );
    }
    face(
      [
        at(i, o0, true),
        at(i + 1, o0, true),
        at(i + 1, o1, true),
        at(i, o1, true),
      ],
      [
        [u0, o0],
        [u1, o0],
        [u1, o1],
        [u0, o1],
      ],
      [0, 1, 0],
    );
  }
  for (const [i, j] of [
    [0, 1],
    [st.length - 1, st.length - 2],
  ]) {
    const q: [V3, V3, V3, V3] = [
      at(i, o0, false),
      at(i, o1, false),
      at(i, o1, true),
      at(i, o0, true),
    ];
    face(
      q,
      q.map((p, k) => [k === 1 || k === 2 ? o1 : o0, p[1]]),
      [st[i].p[0] - st[j].p[0], 0, st[i].p[1] - st[j].p[1]],
    );
  }
}

/** A railing of thin upright bars between two rails, on square posts. */
export function railing(
  f: Frame,
  line: P[],
  o: {
    /** Left of the line (m). */
    off: number;
    lift: Lift;
    /** Its foot over the ground, its height, the bars' spacing (m). */
    y?: number;
    tall?: number;
    gap?: number;
    color?: string;
  },
): void {
  const { off: d, lift, y = 0, tall = 0.8, gap = 0.13, color = '#23262a' } = o;
  for (const h of [0.1, tall - 0.12])
    run(f, 'metal', line, {
      off: [d - 0.018, d + 0.018],
      y: [y + h, y + h + 0.035],
      color,
      lift,
      at: d,
      step: 2,
    });
  const bar = ([x, z]: P, w: number, lo: number, hi: number): void => {
    const g = lift(x, z) + y;
    f.box('metal', [x - w, g + lo, z - w], [x + w, g + hi, z + w], color, {
      bottom: false,
    });
  };
  for (let i = 1; i < line.length; i++) {
    const [a, b] = stations([line[i - 1], line[i]], Infinity);
    const n = Math.max(1, Math.round(b.along / gap));
    const each = Math.max(1, Math.round(1.9 / (b.along / n)));
    const [p, q] = [off(a, d), off(b, d)];
    for (let k = i > 1 ? 1 : 0; k <= n; k++) {
      const at: P = [
        p[0] + ((q[0] - p[0]) * k) / n,
        p[1] + ((q[1] - p[1]) * k) / n,
      ];
      if (k === n || k % each === 0) bar(at, 0.028, -0.15, tall + 0.04);
      else bar(at, 0.008, 0.06, tall);
    }
  }
}

const EDGE = new Noise2D(0x95);

/**
 * Ground laid along a line from its edge at `from` to `to` (m left of it), where it fades into the land over `fade` m:
 * it covers what the drawn ground's 1 m grid cannot follow beside a wall.
 */
export function softEdge(
  f: Frame,
  key: 'lawnSoft' | 'gritTint',
  line: P[],
  o: {
    from: number;
    to: number;
    fade: number;
    color: ColorRepresentation;
    lift: Lift;
    y?: number;
    /** Its faded edge wanders this far (m), thin in places, and it fades at both ends of the line too. */
    ragged?: number;
  },
): void {
  const s = Math.sign(o.to - o.from);
  const rows: [number, number][] = [
    [o.from, 1],
    [o.from + (o.to - o.from - s * o.fade) / 2, 1],
    [o.to - s * o.fade, 1],
    [o.to, 0],
  ];
  const st = stations(line, 0.8);
  const [tu, tv] = tileOf(key);
  const c = new Color(o.color);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const put = (i: number, k: number): void => {
    let [t, alpha] = rows[k];
    if (o.ragged && k) {
      const [mx, mz] = off(st[i], t);
      const n = EDGE.noise2(mx * 0.45, mz * 0.45);
      t += (s * o.ragged * n * k) / 3;
      alpha *= Math.min(1, 1.05 + 0.6 * EDGE.noise2(mz * 0.3, mx * 0.3));
      if (i === 0 || i === st.length - 1) alpha = 0;
    }
    const [x, z] = off(st[i], t);
    pos.push(x, o.lift(x, z) + (o.y ?? 0.02), z);
    nor.push(0, 1, 0);
    uv.push(x / tu, z / tv);
    col.push(c.r, c.g, c.b, alpha);
  };
  for (let i = 0; i + 1 < st.length; i++)
    for (let k = 0; k + 1 < rows.length; k++)
      for (const [a, b] of s > 0
        ? [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
            [1, 1],
            [0, 1],
          ]
        : [
            [0, 0],
            [1, 1],
            [1, 0],
            [0, 0],
            [0, 1],
            [1, 1],
          ])
        put(i + a, k + b);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 4));
  f.add(key, g);
}
