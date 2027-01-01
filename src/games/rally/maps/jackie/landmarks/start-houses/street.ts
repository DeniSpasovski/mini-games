import { Color } from 'three';
import { hash3 } from '../../../../../../shared/rng';
import type { Bucket } from '../../../ajvatovci/start-row/build/kit';
import type { MatKey } from '../../../ajvatovci/start-row/build/materials';
import { Local, type V3 } from '../../../ajvatovci/hilltop/build/shapes';
import type { Network, Way } from '../../../../world/v2/network';
import { EDGES, lineAt } from './line';

/**
 * The street front of the start houses: walls, fences, gates, stairs and garages along the service road's east side,
 * in street coordinates - `s` m along it (north from its start, both edges as one), `off` m east of its middle line.
 * The front walls stand where the road network's cut wall would (`face`).
 */

/** The yards reach this far behind the front face: past the network's wall body (`WALL_BACK`) and its ragged step. */
const BEHIND = 4.8;
/** 0..1 for leaf `i`, draw `k`. */
const hash = (i: number, k: number): number =>
  hash3(i, k, 0, 4177) / 4294967296;
/** One sample of the line about this often (m). */
const STEP = 1.5;

/** Way `w` at `s` m along it: the point, its direction and the sample it lies on. */
function frameAt(w: Way, s: number) {
  const al = w.al;
  let i = 0;
  while (i < al.n - 2 && al.s[i + 1] < s) i++;
  const f = Math.min(
    1,
    Math.max(0, (s - al.s[i]) / (al.s[i + 1] - al.s[i] || 1)),
  );
  const mix = (a: ArrayLike<number>) => a[i] + (a[i + 1] - a[i]) * f;
  const tx = mix(al.tx);
  const tz = mix(al.tz);
  const len = Math.hypot(tx, tz) || 1;
  return { x: mix(al.x), z: mix(al.z), tx: tx / len, tz: tz / len, i, f };
}

type Height = number | null | ((s: number) => number);

export interface Spot {
  x: number;
  z: number;
  /** Sidewalk height at the front face. */
  e: number;
  /** The front face's offset from the road's middle line. */
  face: number;
}

export interface WallOptions {
  /** Top over the sidewalk (m). */
  h: number;
  key?: MatKey;
  color: string;
  /** Coping on top: its colour (and material). */
  cap?: string;
  capKey?: MatKey;
  /** The land behind: grass up to the yard's level (default), paving, or none (a building stands on it). */
  yard?: 'lawn' | 'paving' | 'none';
}

/** The grass texture is a saturated dark green: a tint over 1 brings it to the land's olive. */
export const LAWN = new Color().setRGB(1.3, 1.1, 1.25);

export class Street {
  /** World-space pieces: fans and boxes with no local frame. */
  readonly w: Local;
  constructor(
    bucket: Bucket,
    private readonly net: Network,
    readonly land: (x: number, z: number) => number,
  ) {
    this.w = new Local(
      bucket,
      'jackie-start-houses',
      { x: 0, z: 0, yaw: 0 },
      0,
    );
  }

  /** The point `off` east of the road at `s`, with the sidewalk's height there. */
  at(s: number, off?: number): Spot {
    const first = lineAt(EDGES[0].length);
    const k = s <= first.length ? 0 : 1;
    const way = this.net.ways.find((q) => q.id === EDGES[k].id)!;
    const along = Math.max(
      0,
      Math.min(way.al.length, k === 0 ? s : s - first.length),
    );
    const fr = frameAt(way, along);
    const foot = way.sec.footR;
    const face = foot + way.tpl.daylight.wallOffset;
    const t = off ?? face;
    return {
      x: fr.x - fr.tz * t,
      z: fr.z + fr.tx * t,
      e: this.net.surfaceAt(way, fr.i, fr.f, -foot),
      face,
    };
  }

  private samples(s0: number, s1: number): number[] {
    const n = Math.max(1, Math.ceil((s1 - s0) / STEP));
    return Array.from({ length: n + 1 }, (_, i) => s0 + ((s1 - s0) * i) / n);
  }

  /** A quad facing `want`, metre UVs. */
  private quad(
    key: MatKey,
    pts: [V3, V3, V3, V3],
    color: string | Color,
    want: V3,
    uv: [number, number][],
  ): void {
    this.w.tri(key, pts[0], pts[1], pts[2], color, [uv[0], uv[1], uv[2]], want);
    this.w.tri(key, pts[0], pts[2], pts[3], color, [uv[0], uv[2], uv[3]], want);
  }

  /** Out of the yards towards the road at `s` (horizontal unit). */
  private out(s: number): V3 {
    const a = this.at(s, 0);
    const b = this.at(s, 1);
    return [a.x - b.x, 0, a.z - b.z];
  }

  /** The land's height over the sidewalk `off` behind the front face, the highest within 1.5 m along the road. */
  private rise(s: number, off: number): number {
    return Math.max(
      ...[-1.5, 0, 1.5].map((d) => {
        const at = this.at(s + d);
        const q = this.at(s + d, at.face + off);
        return this.land(q.x, q.z) - at.e;
      }),
    );
  }

  /**
   * A strip along the road between two lines, each `off` m behind the front face at a height over the sidewalk (a
   * number, one worked out along the road, or null = on the land), facing `up`, the road or away from it.
   */
  strip(
    key: MatKey,
    s0: number,
    s1: number,
    a: [off: number, y: Height],
    b: [off: number, y: Height],
    color: string | Color,
    facing: 'up' | 'road' | 'back',
  ): void {
    const p = (s: number, [o, y]: [number, Height]): V3 => {
      const at = this.at(s);
      const q = this.at(s, at.face + o);
      return [
        q.x,
        y === null
          ? this.land(q.x, q.z) + 0.04
          : at.e + (typeof y === 'number' ? y : y(s)),
        q.z,
      ];
    };
    const ss = this.samples(s0, s1);
    for (let i = 0; i + 1 < ss.length; i++) {
      const [u0, u1] = [ss[i], ss[i + 1]];
      const q: [V3, V3, V3, V3] = [p(u0, a), p(u1, a), p(u1, b), p(u0, b)];
      const o = this.out(u0);
      const want: V3 =
        facing === 'up' ? [0, 1, 0] : facing === 'road' ? o : [-o[0], 0, -o[2]];
      // (UVs: along the road, then across the yard or up the wall)
      const v = (m: number) =>
        facing === 'up' ? (m < 2 ? a[0] : b[0]) : q[m][1];
      this.quad(key, q, color, want, [
        [u0, v(0)],
        [u1, v(1)],
        [u1, v(2)],
        [u0, v(3)],
      ]);
    }
  }

  /** A block along the road: offsets (from the front face) o0..o1, heights y0..y1 over the sidewalk. */
  block(
    key: MatKey,
    [s0, s1]: [number, number],
    [o0, o1]: [number, number],
    [y0, y1]: [number, number],
    color: string,
  ): void {
    this.strip(key, s0, s1, [o0, y0], [o0, y1], color, 'road');
    this.strip(key, s0, s1, [o1, y1], [o1, y0], color, 'back');
    this.strip(key, s0, s1, [o0, y1], [o1, y1], color, 'up');
    for (const [s, k] of [
      [s0, -1],
      [s1, 1],
    ]) {
      const at = this.at(s);
      const p = (o: number, y: number): V3 => {
        const q = this.at(s, at.face + o);
        return [q.x, at.e + y, q.z];
      };
      const next = this.at(s + k);
      this.quad(
        key,
        [p(o0, y0), p(o1, y0), p(o1, y1), p(o0, y1)],
        color,
        [next.x - at.x, 0, next.z - at.z],
        [
          [o0, y0],
          [o1, y0],
          [o1, y1],
          [o0, y1],
        ],
      );
    }
  }

  /** A retaining wall on the front face with its yard behind it. */
  wall(s0: number, s1: number, o: WallOptions): void {
    const key = o.key ?? 'render';
    this.block(key, [s0, s1], [0, 0.35], [-0.4, o.h], o.color);
    if (o.cap)
      this.block(
        o.capKey ?? 'concrete',
        [s0, s1],
        [-0.06, 0.41],
        [o.h, o.h + 0.12],
        o.cap,
      );
    if (o.yard === 'none') return;
    const [yk, yc]: [MatKey, string | Color] =
      o.yard === 'paving' ? ['concrete', '#b6b2aa'] : ['lawn', LAWN];
    const top = o.h - 0.03;
    const back = (u: number): number =>
      Math.max(top, this.rise(u, BEHIND) + 0.1);
    this.strip(yk, s0, s1, [0.35, top], [2.6, back], yc, 'up');
    this.strip(yk, s0, s1, [2.6, back], [BEHIND, null], yc, 'up');
    // Ends of the yard, closed down to the wall's foot.
    for (const [u, k] of [
      [s0, -1],
      [s1, 1],
    ]) {
      const at = this.at(u);
      const next = this.at(u + k);
      const q = (off: number, y: number): V3 => {
        const p = this.at(u, at.face + off);
        return [p.x, at.e + y, p.z];
      };
      const far = this.at(u, at.face + BEHIND);
      const pts: V3[] = [
        q(0.35, -0.4),
        q(BEHIND, -0.4),
        [far.x, this.land(far.x, far.z) + 0.04, far.z],
        q(2.6, back(u)),
        q(0.35, top),
      ];
      this.w.fan(key, pts, o.color, [next.x - at.x, 0, next.z - at.z], (p) => [
        p[0] + p[2],
        p[1],
      ]);
    }
  }

  /** An iron picket fence: posts, two rails, pickets. `base` = its foot over the sidewalk. */
  fence(
    s0: number,
    s1: number,
    o: {
      base: number;
      h: number;
      color: string;
      off?: number;
      pitch?: number;
    },
  ): void {
    const off = o.off ?? 0.12;
    const pitch = o.pitch ?? 0.15;
    for (const y of [o.base + 0.12, o.base + o.h - 0.12])
      this.block(
        'metal',
        [s0, s1],
        [off - 0.02, off + 0.02],
        [y - 0.02, y + 0.02],
        o.color,
      );
    const n = Math.max(1, Math.round((s1 - s0) / pitch));
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n;
      const post = i % 16 === 0 || i === n;
      const at = this.at(s);
      const q = this.at(s, at.face + off);
      const r = post ? 0.035 : 0.012;
      this.w.box(
        'metal',
        [q.x - r, at.e + o.base - (post ? 0.1 : 0), q.z - r],
        [q.x + r, at.e + o.base + o.h + (post ? 0.08 : 0), q.z + r],
        o.color,
      );
    }
  }

  /** A board fence: horizontal planks with gaps, posts every 2.4 m, over a block base. */
  boards(
    s0: number,
    s1: number,
    o: { base: number; h: number; color: string },
  ): void {
    this.block('concrete', [s0, s1], [0, 0.3], [-0.4, o.base], '#9b978e');
    const tone = new Color(o.color);
    for (let y = o.base, i = 0; y < o.base + o.h; y += 0.19, i++) {
      const c = tone.clone().multiplyScalar(i % 2 ? 0.92 : 1.06);
      this.block(
        'paint',
        [s0, s1],
        [0.1, 0.13],
        [y + 0.01, y + 0.17],
        `#${c.getHexString()}`,
      );
    }
    for (let s = s0; s <= s1; s += 2.4)
      this.block(
        'paint',
        [s, Math.min(s1, s + 0.1)],
        [0.13, 0.22],
        [o.base, o.base + o.h + 0.04],
        o.color,
      );
  }

  /**
   * A clipped hedge or an ivy mat: a dark core under small leaves turned every way. `across` = it runs back from the
   * street (offsets o0..o1 long, s0..s1 thick) instead of along it.
   */
  hedge(
    s0: number,
    s1: number,
    [o0, o1]: [number, number],
    [y0, y1]: [number, number],
    color: string,
    across = false,
  ): void {
    const tone = new Color(color);
    const core = `#${tone.clone().multiplyScalar(0.55).getHexString()}`;
    const [ds, od] = across ? [0.09, 0.1] : [0.1, 0.09];
    this.block(
      'leaf',
      [s0 + ds, s1 - ds],
      [o0 + od, o1 - od],
      [y0 + 0.08, y1 - 0.1],
      core,
    );
    // `len` runs along the hedge, `w0..w1` through it.
    const [len, w0, w1] = across ? [o1 - o0, s0, s1] : [s1 - s0, o0, o1];
    const t = w1 - w0;
    const n = Math.round(len * (y1 - y0 + 2 * t) * 70);
    for (let i = 0; i < n; i++) {
      const u = hash(i, 1) * len;
      const v = hash(i, 2);
      const side = hash(i, 3) * (y1 - y0 + 2 * t);
      // (on one face, the top, or the other face; ragged)
      const w = side < y1 - y0 ? w0 : side < y1 - y0 + t ? w0 + v * t : w1;
      const y =
        side < y1 - y0
          ? y0 + v * (y1 - y0) * (0.85 + 0.15 * hash(i, 6))
          : side < y1 - y0 + t
            ? y1
            : y0 + v * (y1 - y0);
      const s = across ? w + (hash(i, 4) - 0.5) * 0.12 : s0 + u;
      const at = this.at(s);
      const off = across ? o0 + u : w + (hash(i, 4) - 0.5) * 0.12;
      const q = this.at(s, at.face + off);
      const c = tone.clone().multiplyScalar(0.75 + hash(i, 5) * 0.6);
      const r = 0.07 + hash(i, 7) * 0.07;
      const a = hash(i, 8) * Math.PI * 2;
      const tip = (k: number, lift: number): V3 => [
        q.x + Math.cos(a + k) * r,
        at.e + y + lift,
        q.z + Math.sin(a + k) * r,
      ];
      const p = [
        tip(0, (hash(i, 9) - 0.5) * 0.1),
        tip(2.1, (hash(i, 10) - 0.5) * 0.14),
        tip(4.2, (hash(i, 11) - 0.5) * 0.1),
      ] as const;
      // (seen from both faces)
      const next = this.at(s0 + 1);
      const here = this.at(s0);
      const out: V3 = across
        ? [next.x - here.x, 0, next.z - here.z]
        : this.out(s0);
      for (const want of [out, [-out[0], 0, -out[2]] as V3])
        this.w.tri(
          'leaf',
          ...p,
          `#${c.getHexString()}`,
          [
            [0, 0],
            [1, 0],
            [0.5, 1],
          ],
          want,
        );
    }
  }

  /** A painted line `w` wide over points [s, height over the sidewalk], `off` out of the front face (spray paint). */
  stroke(pts: [number, number][], w: number, off: number, color: string): void {
    const p = (s: number, y: number): V3 => {
      const at = this.at(s);
      const q = this.at(s, at.face - off);
      return [q.x, at.e + y, q.z];
    };
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      // (square to the line, and each end run on a little so the joints close)
      const [ds, dy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const [ns, ny] = [(-dy * w) / 2, (ds * w) / 2];
      const [es, ey] = [(ds * w) / 3, (dy * w) / 3];
      this.quad(
        'paint',
        [
          p(a[0] - es + ns, a[1] - ey + ny),
          p(b[0] + es + ns, b[1] + ey + ny),
          p(b[0] + es - ns, b[1] + ey - ny),
          p(a[0] - es - ns, a[1] - ey - ny),
        ],
        color,
        this.out(a[0]),
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
      );
    }
  }

  /** A garage door on the front face, `h` high, with its frame; `cross` = barn-style braces. */
  garage(
    s0: number,
    s1: number,
    o: { h: number; color: string; frame: string; cross?: string },
  ): void {
    this.block(
      'roller',
      [s0 + 0.12, s1 - 0.12],
      [-0.04, 0.05],
      [0, o.h],
      o.color,
    );
    for (const [a, b] of [
      [s0, s0 + 0.12],
      [s1 - 0.12, s1],
    ])
      this.block('paint', [a, b], [-0.1, 0.1], [0, o.h + 0.14], o.frame);
    this.block('paint', [s0, s1], [-0.1, 0.1], [o.h, o.h + 0.14], o.frame);
    if (!o.cross) return;
    const mid = (s0 + s1) / 2;
    this.block(
      'paint',
      [mid - 0.06, mid + 0.06],
      [-0.08, -0.04],
      [0, o.h],
      o.cross,
    );
    this.block(
      'paint',
      [s0, s1],
      [-0.08, -0.04],
      [o.h * 0.5, o.h * 0.5 + 0.1],
      o.cross,
    );
    // Braces: stepped short bars from the middle up and out on both leaves.
    const half = (s1 - s0) / 2 - 0.15;
    for (let i = 0; i < 10; i++)
      for (const k of [-1, 1]) {
        const u = mid + (k * (half * (i + 0.5))) / 10;
        const y = (o.h * 0.5 * (i + 0.5)) / 10;
        this.block(
          'paint',
          [u - half / 18, u + half / 18],
          [-0.07, -0.04],
          [y, y + 0.13],
          o.cross,
        );
      }
  }

  /**
   * Steps from the sidewalk into the lot, up to `rise`, between s0 and s1; with `rail`, iron railings at both sides.
   * `run` = how far in they reach from `from` (both from the front face).
   */
  stairs(
    s0: number,
    s1: number,
    o: {
      rise: number;
      from?: number;
      run: number;
      color: string;
      tread?: string;
      rail?: string;
    },
  ): void {
    const from = o.from ?? 0;
    const n = Math.max(2, Math.round(o.rise / 0.18));
    const tread = o.run / n;
    for (let i = 0; i < n; i++) {
      const y = (o.rise * (i + 1)) / n;
      const a = from + i * tread;
      this.block(
        'concrete',
        [s0, s1],
        [a, a + tread],
        [-0.3, y - 0.04],
        o.color,
      );
      this.block(
        'paint',
        [s0, s1],
        [a - 0.03, a + tread],
        [y - 0.04, y],
        o.tread ?? '#c9c5bc',
      );
      if (!o.rail) continue;
      for (const s of [s0 + 0.04, s1 - 0.04]) {
        this.block(
          'metal',
          [s - 0.015, s + 0.015],
          [a + tread / 2 - 0.015, a + tread / 2 + 0.015],
          [y, y + 0.95],
          o.rail,
        );
        this.block(
          'metal',
          [s - 0.03, s + 0.03],
          [a, a + tread],
          [y + 0.93, y + 0.99],
          o.rail,
        );
      }
    }
  }

  /** A driveway: from the sidewalk up (or level) to `toY` over the sidewalk, `run` m in from the face. */
  drive(
    s0: number,
    s1: number,
    o: { run: number; toY: number | null; color: string },
  ): void {
    if (o.toY === null) {
      this.strip('asphalt', s0, s1, [-0.6, 0.02], [o.run, null], o.color, 'up');
      return;
    }
    const mid: [number, number] = [3.3, o.toY * 0.75];
    this.strip('asphalt', s0, s1, [-0.6, 0.02], mid, o.color, 'up');
    this.strip('asphalt', s0, s1, mid, [o.run, null], o.color, 'up');
  }

  /** A square pier with a cap (brick gate posts). */
  pier(
    s: number,
    o: { h: number; key?: MatKey; color: string; cap: string },
  ): void {
    this.block(
      o.key ?? 'paleBrick',
      [s - 0.22, s + 0.22],
      [-0.06, 0.38],
      [-0.2, o.h],
      o.color,
    );
    this.block(
      'concrete',
      [s - 0.27, s + 0.27],
      [-0.11, 0.43],
      [o.h, o.h + 0.1],
      o.cap,
    );
    this.block(
      'concrete',
      [s - 0.14, s + 0.14],
      [0.02, 0.3],
      [o.h + 0.1, o.h + 0.22],
      o.cap,
    );
  }
}
