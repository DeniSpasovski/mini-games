import { Color, Matrix4 } from 'three';
import type { Bucket } from '../../../ajvatovci/start-row/build/kit';
import type { MatKey } from '../../../ajvatovci/start-row/build/materials';
import { Local, type V3 } from '../../../ajvatovci/hilltop/build/shapes';
import { sheetPlane } from '../../../ajvatovci/farms/build';
import type { Street } from './street';

/**
 * One house in its own frame: x along its front (left to right seen from the street), z out of the front towards the
 * street (the front wall at z = 0, the house behind it at z < 0), y up from its ground floor.
 */

const GLASS_TRIM = '#e8e6df';
/** Siding boards (m). */
const BOARD = 0.22;

export interface WindowOptions {
  z?: number;
  frame?: string;
  /** White iron bars over it. */
  bars?: boolean;
  /** An awning over it: its colour and the stripes'. */
  awning?: [string, string?];
  shutters?: string;
  sill?: string;
}

export class House {
  readonly l: Local;
  /** The sidewalk under the front, from the floor (negative). */
  readonly walk: number;

  constructor(
    bucket: Bucket,
    street: Street,
    /** Middle of the front along the road, its offset, and the floor over the sidewalk. */
    readonly s: number,
    readonly off: number,
    floor: number,
  ) {
    const q = street.at(s, off);
    const next = street.at(s + 1, off);
    // (x runs south: left to right for who looks from the street)
    const yaw = Math.atan2(q.z - next.z, q.x - next.x);
    this.l = new Local(
      bucket,
      'jackie-start-houses',
      { x: q.x, z: q.z, yaw },
      q.e + floor,
    );
    this.walk = -floor;
  }

  box(
    key: MatKey,
    [x0, x1]: [number, number],
    [y0, y1]: [number, number],
    [z0, z1]: [number, number],
    color: string,
  ): void {
    this.l.box(
      key,
      [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)],
      [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
      color,
    );
  }

  /** Horizontal board shadow lines on a front face. */
  siding(
    x: [number, number],
    [y0, y1]: [number, number],
    z: number,
    color: string,
  ): void {
    const line = `#${new Color(color).multiplyScalar(0.72).getHexString()}`;
    for (let y = y0 + BOARD; y < y1 - 0.05; y += BOARD)
      this.box('paint', x, [y, y + 0.025], [z, z + 0.012], line);
  }

  /** Board lines on a side face at x, from z0 to z1. */
  sideSiding(
    x: number,
    out: 1 | -1,
    z: [number, number],
    [y0, y1]: [number, number],
    color: string,
  ): void {
    const line = `#${new Color(color).multiplyScalar(0.72).getHexString()}`;
    for (let y = y0 + BOARD; y < y1 - 0.05; y += BOARD)
      this.box('paint', [x, x + out * 0.012], [y, y + 0.025], z, line);
  }

  /** A sash window, its middle at (x, y). */
  window(
    x: number,
    y: number,
    w: number,
    h: number,
    o: WindowOptions = {},
  ): void {
    const z = o.z ?? 0;
    const frame = o.frame ?? GLASS_TRIM;
    const [x0, x1, y0, y1] = [x - w / 2, x + w / 2, y - h / 2, y + h / 2];
    const bar = (xs: [number, number], ys: [number, number], d = 0.07) =>
      this.box('paint', xs, ys, [z, z + d], frame);
    bar([x0 - 0.07, x1 + 0.07], [y0 - 0.07, y0]);
    bar([x0 - 0.07, x1 + 0.07], [y1, y1 + 0.09]);
    bar([x0 - 0.07, x0], [y0, y1]);
    bar([x1, x1 + 0.07], [y0, y1]);
    bar([x0, x1], [y - 0.025, y + 0.025], 0.05);
    if (w > 1) bar([x - 0.03, x + 0.03], [y0, y1], 0.05);
    this.l.fan(
      'glass',
      [
        [x0, y0, z + 0.03],
        [x1, y0, z + 0.03],
        [x1, y1, z + 0.03],
        [x0, y1, z + 0.03],
      ],
      '#ffffff',
      [0, 0, 1],
      (p) => [(p[0] - x0) / w, (p[1] - y0) / h],
    );
    this.box(
      'concrete',
      [x0 - 0.12, x1 + 0.12],
      [y0 - 0.13, y0 - 0.07],
      [z, z + 0.13],
      o.sill ?? '#cfcbc0',
    );
    if (o.shutters)
      for (const [a, b] of [
        [x0 - 0.1 - w * 0.28, x0 - 0.1],
        [x1 + 0.1, x1 + 0.1 + w * 0.28],
      ]) {
        this.box(
          'paint',
          [a, b],
          [y0 - 0.05, y1 + 0.05],
          [z, z + 0.05],
          o.shutters,
        );
        for (let v = y0 + 0.08; v < y1; v += 0.13)
          this.box(
            'paint',
            [a + 0.04, b - 0.04],
            [v, v + 0.03],
            [z + 0.05, z + 0.065],
            o.shutters,
          );
      }
    if (o.bars) {
      for (let u = x0 + 0.06; u <= x1; u += 0.13)
        this.box(
          'paint',
          [u, u + 0.018],
          [y0, y1],
          [z + 0.13, z + 0.148],
          '#d9d8d2',
        );
      for (const v of [y0, y, y1 - 0.02])
        this.box(
          'paint',
          [x0, x1],
          [v, v + 0.025],
          [z + 0.125, z + 0.155],
          '#d9d8d2',
        );
    }
    if (o.awning)
      this.awning(x, y1 + 0.12, w + 0.4, o.awning[0], o.awning[1], z);
  }

  /** A window on a side wall at x facing `out`, its middle at (z, y). */
  sideWindow(
    x: number,
    out: 1 | -1,
    z: number,
    y: number,
    w: number,
    h: number,
    frame = GLASS_TRIM,
  ): void {
    const d = (a: number, b: number): [number, number] => [
      x + out * a,
      x + out * b,
    ];
    this.box(
      'paint',
      d(0, 0.07),
      [y - h / 2 - 0.07, y + h / 2 + 0.09],
      [z - w / 2 - 0.07, z + w / 2 + 0.07],
      frame,
    );
    this.l.fan(
      'glass',
      [
        [x + out * 0.085, y - h / 2, z - w / 2],
        [x + out * 0.085, y - h / 2, z + w / 2],
        [x + out * 0.085, y + h / 2, z + w / 2],
        [x + out * 0.085, y + h / 2, z - w / 2],
      ],
      '#ffffff',
      [out, 0, 0],
      (p) => [(p[2] - z) / w + 0.5, (p[1] - y) / h + 0.5],
    );
    this.box(
      'paint',
      d(0.085, 0.1),
      [y - 0.025, y + 0.025],
      [z - w / 2, z + w / 2],
      frame,
    );
  }

  /** A striped awning hung at height y, sloping out and down. */
  awning(
    x: number,
    y: number,
    w: number,
    color: string,
    stripe?: string,
    z = 0,
    out = 0.65,
    drop = 0.42,
  ): void {
    const n = Math.max(3, Math.round(w / 0.22));
    for (let i = 0; i < n; i++) {
      const a = x - w / 2 + (w * i) / n;
      const b = a + w / n;
      const c = stripe && i % 2 ? stripe : color;
      const top: [V3, V3, V3, V3] = [
        [a, y, z],
        [b, y, z],
        [b, y - drop, z + out],
        [a, y - drop, z + out],
      ];
      this.l.fan('paint', top, c, [0, 1, 0.5], (p) => [p[0], p[2]]);
      this.l.fan('paint', top, c, [0, -1, -0.5], (p) => [p[0], p[2]]);
      // (scalloped valance)
      const v: V3[] = [
        [a, y - drop, z + out],
        [b, y - drop, z + out],
        [(a + b) / 2, y - drop - 0.14, z + out],
      ];
      this.l.fan('paint', v, c, [0, 0, 1], (p) => [p[0], p[1]]);
    }
  }

  /** A panelled door, its foot at y. */
  door(x: number, y: number, w: number, h: number, color: string, z = 0): void {
    this.box(
      'paint',
      [x - w / 2 - 0.09, x + w / 2 + 0.09],
      [y, y + h + 0.1],
      [z, z + 0.05],
      GLASS_TRIM,
    );
    this.box(
      'paint',
      [x - w / 2, x + w / 2],
      [y, y + h],
      [z + 0.05, z + 0.09],
      color,
    );
    const dark = `#${new Color(color).multiplyScalar(0.7).getHexString()}`;
    for (const [a, b] of [
      [0.15, 0.4],
      [0.48, 0.66],
    ])
      this.box(
        'paint',
        [x - w * 0.3, x + w * 0.3],
        [y + h * a, y + h * b],
        [z + 0.09, z + 0.105],
        dark,
      );
    this.box(
      'glass',
      [x - w * 0.28, x + w * 0.28],
      [y + h * 0.74, y + h * 0.9],
      [z + 0.08, z + 0.1],
      '#ffffff',
    );
    this.box(
      'metal',
      [x + w * 0.3, x + w * 0.38],
      [y + h * 0.45, y + h * 0.49],
      [z + 0.09, z + 0.14],
      '#c8a24a',
    );
  }

  /** A flat roof: the membrane, a parapet and a cornice board on the front and sides. */
  flatRoof(
    x: [number, number],
    z: [number, number],
    y: number,
    trim: string,
    rise = 0.35,
  ): void {
    this.box('roofing', x, [y - 0.05, y + 0.06], z, '#9a9a97');
    const [x0, x1] = x;
    const [z0, z1] = z;
    for (const [xs, zs] of [
      [
        [x0 - 0.12, x1 + 0.12],
        [z1 - 0.12, z1 + 0.12],
      ],
      [
        [x0 - 0.12, x0 + 0.12],
        [z0, z1 - 0.12],
      ],
      [
        [x1 - 0.12, x1 + 0.12],
        [z0, z1 - 0.12],
      ],
      [
        [x0 + 0.12, x1 - 0.12],
        [z0, z0 + 0.2],
      ],
    ] as [[number, number], [number, number]][])
      this.box('paint', xs, [y - 0.12, y + rise], zs, trim);
  }

  /** A two-pitch roof with the gable to the street (ridge front to back); the gable walls filled. */
  frontGable(
    [x0, x1]: [number, number],
    [z0, z1]: [number, number],
    eave: number,
    rise: number,
    color: string,
    wall: { key: MatKey; color: string },
    over = 0.35,
    key: MatKey = 'shingles',
  ): void {
    const mx = (x0 + x1) / 2;
    const t = rise / ((x1 - x0) / 2);
    const yE = eave - over * t;
    const ridge = eave + rise;
    for (const [xe, k] of [
      [x0 - over, 1],
      [x1 + over, -1],
    ]) {
      // (first edge = the eave)
      const pts: V3[] =
        k === 1
          ? [
              [xe, yE, z0 - over],
              [xe, yE, z1 + over],
              [mx, ridge, z1 + over],
              [mx, ridge, z0 - over],
            ]
          : [
              [xe, yE, z1 + over],
              [xe, yE, z0 - over],
              [mx, ridge, z0 - over],
              [mx, ridge, z1 + over],
            ];
      sheetPlane(this.l, pts, color, key);
    }
    for (const [z, n] of [
      [z1, 1],
      [z0, -1],
    ])
      this.l.fan(
        wall.key,
        [
          [x0, eave, z],
          [x1, eave, z],
          [mx, ridge - 0.04, z],
        ],
        wall.color,
        [0, 0, n],
        (p) => [p[0], p[1]],
      );
    // Rake boards on the front gable.
    for (const [xa, xb] of [
      [x0 - over, mx],
      [mx, x1 + over],
    ]) {
      const ya = xa === mx ? ridge : yE;
      const yb = xb === mx ? ridge : yE;
      this.l.fan(
        'paint',
        [
          [xa, ya - 0.16, z1 + over],
          [xb, yb - 0.16, z1 + over],
          [xb, yb + 0.03, z1 + over],
          [xa, ya + 0.03, z1 + over],
        ],
        GLASS_TRIM,
        [0, 0, 1],
        (p) => [p[0], p[1]],
      );
    }
  }

  /** A low hip roof over a rectangle. */
  hip(
    [x0, x1]: [number, number],
    [z0, z1]: [number, number],
    eave: number,
    rise: number,
    color: string,
    over = 0.4,
    key: MatKey = 'shingles',
  ): void {
    const [a, b, c, d] = [x0 - over, x1 + over, z0 - over, z1 + over];
    const half = Math.min(b - a, d - c) / 2;
    const ridge = eave + rise;
    const along = b - a >= d - c;
    const r0: V3 = along
      ? [a + half, ridge, (c + d) / 2]
      : [(a + b) / 2, ridge, c + half];
    const r1: V3 = along
      ? [b - half, ridge, (c + d) / 2]
      : [(a + b) / 2, ridge, d - half];
    const [p0, p1, p2, p3]: V3[] = [
      [a, eave, d],
      [b, eave, d],
      [b, eave, c],
      [a, eave, c],
    ];
    const faces: V3[][] = along
      ? [
          [p0, p1, r1, r0],
          [p1, p2, r1],
          [p2, p3, r0, r1],
          [p3, p0, r0],
        ]
      : [
          [p0, p1, r1],
          [p1, p2, r0, r1],
          [p2, p3, r0],
          [p3, p0, r1, r0],
        ];
    for (const f of faces) sheetPlane(this.l, f, color, key);
    // Eaves board.
    for (const [xs, zs] of [
      [
        [a, b],
        [d - 0.04, d],
      ],
      [
        [a, a + 0.04],
        [c, d],
      ],
      [
        [b - 0.04, b],
        [c, d],
      ],
    ] as [[number, number], [number, number]][])
      this.box('paint', xs, [eave - 0.22, eave], zs, GLASS_TRIM);
  }

  /** A small pent roof off a front wall, its top at (y, z). */
  pent(
    x: [number, number],
    y: number,
    z: number,
    out: number,
    drop: number,
    color: string,
    key: MatKey = 'shingles',
  ): void {
    sheetPlane(
      this.l,
      [
        [x[0], y - drop, z + out],
        [x[1], y - drop, z + out],
        [x[1], y, z],
        [x[0], y, z],
      ],
      color,
      key,
    );
  }

  /** A three-sided bay: from y0 to y1, `w` at the wall, standing `out` of it, with its windows per row. */
  bay(
    x: number,
    [y0, y1]: [number, number],
    w: number,
    out: number,
    color: string,
    rows: number[],
    o: { z?: number; key?: MatKey; h?: number; frame?: string } = {},
  ): void {
    const z = o.z ?? 0;
    const key = o.key ?? 'render';
    const f = w - 2 * out;
    const plan: [number, number][] = [
      [x - w / 2, z],
      [x - f / 2, z + out],
      [x + f / 2, z + out],
      [x + w / 2, z],
    ];
    for (let i = 0; i < 3; i++) {
      const [ax, az] = plan[i];
      const [bx, bz] = plan[i + 1];
      const n: V3 = [az - bz, 0, bx - ax];
      this.l.fan(
        key,
        [
          [ax, y0, az],
          [bx, y0, bz],
          [bx, y1, bz],
          [ax, y1, az],
        ],
        color,
        n,
        (p) => [p[0] + p[2], p[1]],
      );
    }
    for (const [y, n] of [
      [y0, -1],
      [y1, 1],
    ])
      this.l.fan(
        'paint',
        plan.map(([px, pz]): V3 => [px, y, pz]),
        color,
        [0, n, 0],
        () => [0, 0],
      );
    const h = o.h ?? 1.3;
    for (const y of rows) {
      this.window(x, y, f - 0.25, h, { z: z + out, frame: o.frame });
      // The angled sides' panes.
      for (const [i, sign] of [
        [0, -1],
        [2, 1],
      ]) {
        const [ax, az] = plan[i];
        const [bx, bz] = plan[i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        const at = (t: number, yy: number, lift: number): V3 => {
          const nx = (az - bz) / len;
          const nz = (bx - ax) / len;
          return [
            ax + (bx - ax) * t + nx * lift,
            yy,
            az + (bz - az) * t + nz * lift,
          ];
        };
        for (const [key2, m, lift, c] of [
          ['paint', 0.12, 0.015, o.frame ?? GLASS_TRIM],
          ['glass', 0.2, 0.03, '#ffffff'],
        ] as [MatKey, number, number, string][])
          this.l.fan(
            key2,
            [
              at(m, y - h / 2 - (0.2 - m), lift),
              at(1 - m, y - h / 2 - (0.2 - m), lift),
              at(1 - m, y + h / 2 + (0.2 - m), lift),
              at(m, y + h / 2 + (0.2 - m), lift),
            ],
            c,
            [sign * 0.6, 0, 1],
            (p) => [p[0] > ax + 0.01 ? 1 : 0, p[1] > y ? 1 : 0],
          );
      }
    }
  }

  /** A picket railing along x at (y, z), `h` high; `cross` = X braces between posts (a lattice). */
  rail(
    [x0, x1]: [number, number],
    y: number,
    z: number,
    color: string,
    o: { h?: number; pitch?: number; cross?: boolean; key?: MatKey } = {},
  ): void {
    const h = o.h ?? 0.95;
    const key = o.key ?? 'paint';
    this.box(
      key,
      [x0, x1],
      [y + h - 0.05, y + h + 0.01],
      [z - 0.035, z + 0.035],
      color,
    );
    this.box(key, [x0, x1], [y + 0.08, y + 0.13], [z - 0.02, z + 0.02], color);
    const n = Math.max(
      1,
      Math.round((x1 - x0) / (o.cross ? 0.9 : (o.pitch ?? 0.13))),
    );
    for (let i = 0; i <= n; i++) {
      const u = x0 + ((x1 - x0) * i) / n;
      const r = o.cross || i % 12 === 0 ? 0.035 : 0.014;
      this.box(key, [u - r, u + r], [y, y + h], [z - r, z + r], color);
      if (!o.cross || i === n) continue;
      const w = (x1 - x0) / n;
      const len = Math.hypot(w, h - 0.2);
      for (const k of [1, -1]) {
        const m = new Matrix4()
          .makeTranslation(u + w / 2, y + h / 2, z)
          .multiply(new Matrix4().makeRotationZ(k * Math.atan2(h - 0.2, w)));
        this.l.box(
          key,
          [-len / 2, -0.022, -0.015],
          [len / 2, 0.022, 0.015],
          color,
          m,
        );
      }
    }
  }

  /** A railing running back along z at x. */
  sideRail(
    x: number,
    y: number,
    [z0, z1]: [number, number],
    color: string,
    h = 0.95,
  ): void {
    this.box(
      'paint',
      [x - 0.035, x + 0.035],
      [y + h - 0.05, y + h + 0.01],
      [z0, z1],
      color,
    );
    for (let z = z0; z <= z1 + 0.01; z += 0.13)
      this.box(
        'paint',
        [x - 0.014, x + 0.014],
        [y, y + h],
        [z - 0.014, z + 0.014],
        color,
      );
  }

  /**
   * A straight stair out from the front: from the landing at (y1, z0) down to y0, going towards the street, with
   * railings at both sides.
   */
  stair(
    x: number,
    w: number,
    [y0, y1]: [number, number],
    z0: number,
    run: number,
    o: { color: string; tread: string; rail?: string },
  ): void {
    const n = Math.max(2, Math.round((y1 - y0) / 0.18));
    const tread = run / n;
    for (let i = 0; i < n; i++) {
      const y = y1 - ((y1 - y0) * i) / n;
      const z = z0 + i * tread;
      this.box(
        'concrete',
        [x - w / 2, x + w / 2],
        [y0 - 0.2, y - 0.05],
        [z, z + tread],
        o.color,
      );
      this.box(
        'paint',
        [x - w / 2 - 0.03, x + w / 2 + 0.03],
        [y - 0.05, y],
        [z, z + tread + 0.04],
        o.tread,
      );
    }
    if (!o.rail) return;
    const slope = Math.atan2(y1 - y0, run);
    const len = Math.hypot(run, y1 - y0);
    for (const k of [-1, 1]) {
      const u = x + (k * w) / 2;
      const m = new Matrix4()
        .makeTranslation(u, (y0 + y1) / 2 + 0.95, z0 + run / 2)
        .multiply(new Matrix4().makeRotationX(slope));
      this.l.box(
        'paint',
        [-0.035, -0.035, -len / 2],
        [0.035, 0.035, len / 2],
        o.rail,
        m,
      );
      for (let i = 0; i <= n; i += 1) {
        const y = y1 - ((y1 - y0) * i) / n;
        const z = z0 + i * tread;
        const r = i === 0 || i === n ? 0.045 : 0.016;
        this.box(
          'paint',
          [u - r, u + r],
          [y - 0.1, y + 0.95],
          [z - r, z + r],
          o.rail,
        );
      }
    }
  }

  /** A window AC unit on a front (z) face. */
  ac(x: number, y: number, z = 0): void {
    this.box(
      'paint',
      [x - 0.32, x + 0.32],
      [y, y + 0.4],
      [z, z + 0.34],
      '#c9c7bf',
    );
    this.box(
      'metal',
      [x - 0.27, x + 0.27],
      [y + 0.05, y + 0.35],
      [z + 0.34, z + 0.36],
      '#7f8283',
    );
  }

  chimney(
    x: number,
    z: number,
    y0: number,
    y1: number,
    color = '#8c4636',
  ): void {
    this.box(
      'paleBrick',
      [x - 0.3, x + 0.3],
      [y0, y1],
      [z - 0.3, z + 0.3],
      color,
    );
    this.box(
      'concrete',
      [x - 0.36, x + 0.36],
      [y1, y1 + 0.1],
      [z - 0.36, z + 0.36],
      '#b9b5ab',
    );
  }
}
