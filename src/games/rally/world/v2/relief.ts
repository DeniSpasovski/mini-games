import { Noise2D } from '../../../../shared/noise';
import { Rng } from '../../../../shared/rng';

/**
 * The surface of a surveyed gravel stage (`NetworkDef.surveyed`, road engine v2): what the lidar measured per metre
 * (height on the centre line, the fall of each half, the driven width, the canopy over the road, closed low spots) plus
 * the relief it cannot see, laid by rules where it really forms: two packed wheel tracks with a loose ridge between
 * them and a band of loose stones at the edges, potholes (flat stretches, shade, low spots, the foot of a draw, junction mouths),
 * washboard on the steep climbs and before tight bends. One function, read by the physics (`NetField.top`), the road
 * mesh and the puddle / relief texture (v2/mesh.ts), so the car drives the shape it sees. Pure: node tests use it.
 *
 * Stations: metres along the survey from its first row (the time control); the stage way maps its own metres onto
 * them (`stationOf`). Laterals t: world metres, + = left of travel; `line` = the lateral of the line cars drive.
 */

/** maps/<id>/road-survey.json (scripts/realmap/road_survey.py). */
export interface RoadSurveyData {
  step: number;
  /** Absolute height of station 0 (m). */
  datum: number;
  /** Centre-line height per station, cm over `datum`. */
  h: number[];
  /** Fall of the left / right half to its edge per station, 0.1 % (+ = falls away from the centre). */
  fallL: number[];
  fallR: number[];
  /** Driven gravel width per station (cm). */
  width: number[];
  /**
   * The driven gravel's own cross shape per station (lidar): `tilt` its slope (0.1 %, + = the left edge higher: the bank
   * in a bend), `crown` its middle over the chord between the edges (mm, + = crowned, - = dished): a parabola between the
   * falls' edges in place of two flat halves; none: the two flat halves.
   */
  tilt?: number[];
  crown?: number[];
  /** Canopy over the road per station (%). */
  canopy: number[];
  /** Closed low spots in the lidar ground: stations, lateral (m, + left), depth (m), area (m2). */
  lowSpots: {
    s0: number;
    s1: number;
    t: number;
    depth: number;
    area: number;
  }[];
  /** Stretches [from, to] of rough road the cars feel (onboard videos). */
  rough?: [number, number][];
  /** Stations where a draw crosses (water runs under or over the road). */
  draws: number[];
  /** Low points of the height line. */
  lowPoints: number[];
}

export interface ReliefOptions {
  seed: number;
  /** Curvature (1 / m, + = turning left) per station, for the driven line and the braking zones. */
  curvature: Float32Array;
  /** Stations of the side-road mouths (potholes gather there). */
  mouths?: number[];
  /**
   * The grass verge's own relief (`NetworkDef.surveyed.verge`, 0 = flat as before): a low grassy bank in stretches,
   * hummocks and the worn cut-in on the inside of tight bends, over the verge's `vergeW` m; the car feels it.
   */
  verge?: number;
  vergeW?: number;
}

/** One pothole: station, lateral, half sizes along / across (m), depth (m), rotation (rad). */
export interface Pothole {
  s: number;
  t: number;
  rs: number;
  rt: number;
  d: number;
  rot: number;
}

/** Wheel track spacing from the driven line (m, the gravel shader's `hsp`). */
export const TRACK = 0.775;
/** Driven line: mean curvature over +-LINE_R m times LINE_GAIN, as the v1 gravel road (road-mesh.ts drivenLine). */
const LINE_R = 16;
const LINE_GAIN = 32;
/** A pothole's tyre-scale bowl in physics: a tyre bridges the steep rim, so it feels a softer, shallower dish. */
const TYRE_R = 0.32;

/** Holes on the GPU (gravel-road.ts GR_HOLES): records per texture row, and the most one metre's bin lists. */
export const HOLE_ROW = 1024;
export const HOLE_BIN_MAX = 12;

/** How far past the gravel's edge (m) the low spots' dishes and water reach onto the shoulder. */
export const LOW_OUT = 5.5;

/**
 * How far below the road the water in a hole stands (m) on ground `wet` 0..1: the dips fill from the bottom, a deep
 * pothole holds water after a shower (light rain: only the deepest few hold any), every hole and hollow is brim-full
 * in a downpour. Dry below wet 0.3 (as
 * puddles.ts). The road shader's twin: gravel-road.ts `grHoleWater`.
 */
export function holeGap(wet: number): number {
  return (
    0.005 + 0.08 * Math.sqrt(1 - Math.min(1, Math.max(0, (wet - 0.3) / 0.6)))
  );
}

const bell = (u: number) => {
  const a = 1 - u * u;
  return a > 0 ? a * a : 0;
};
const sstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export class RoadRelief {
  /** Number of stations. */
  readonly n: number;
  readonly datum: number;
  /** Height over datum (m), falls (fraction), width (m), canopy (0..1), driven line (m, + left) per station. */
  readonly h: Float32Array;
  readonly fallL: Float32Array;
  readonly fallR: Float32Array;
  readonly width: Float32Array;
  readonly canopy: Float32Array;
  /** The gravel's measured slope (fraction, + = left higher) and middle over the edge chord (m, + = crowned), or none. */
  readonly tilt: Float32Array | undefined;
  readonly crown: Float32Array | undefined;
  readonly line: Float32Array;
  /** Washboard amplitude (m) and wheel-track depth (m) per station. */
  readonly wash: Float32Array;
  readonly rut: Float32Array;
  /** Washboard phase drift (rad) per station: the ripples' spacing wanders between ~0.65 and ~0.95 m. */
  private readonly phase: Float32Array;
  readonly holes: Pothole[] = [];
  readonly lows: { s0: number; s1: number; t: number; rt: number; d: number }[];
  /** Holes by station: indices of the holes touching metre k (CSR). */
  private readonly binStart: Int32Array;
  private readonly binIdx: Int32Array;
  /** Verge relief strength (0 = flat), its width (m), its noise and the curvature per station (for the cut-ins). */
  private readonly verge: number;
  private readonly vergeW: number;
  private readonly vNoise: Noise2D;
  private readonly curv: Float32Array;

  constructor(data: RoadSurveyData, opts: ReliefOptions) {
    const n = data.h.length;
    this.n = n;
    this.datum = data.datum;
    const f32 = (a: number[], k: number) => Float32Array.from(a, (v) => v * k);
    this.h = f32(data.h, 0.01);
    this.fallL = f32(data.fallL, 0.001);
    this.fallR = f32(data.fallR, 0.001);
    this.width = f32(data.width, 0.01);
    this.canopy = f32(data.canopy, 0.01);
    const shaped = !!data.tilt && !!data.crown;
    this.tilt = shaped ? f32(data.tilt!, 0.001) : undefined;
    this.crown = shaped ? f32(data.crown!, 0.001) : undefined;
    const noise = new Noise2D(opts.seed);
    this.verge = opts.verge ?? 0;
    this.vergeW = opts.vergeW ?? 1.5;
    this.vNoise = new Noise2D(opts.seed ^ 0x7e26e);
    this.curv = Float32Array.from(opts.curvature);
    // the line cars drive: into the bends, never closer than 1.1 m to an edge
    const k = opts.curvature;
    this.line = new Float32Array(n);
    {
      let sum = 0;
      let lo = 0;
      let hi = 0;
      for (let i = 0; i < n; i++) {
        while (hi < n && hi <= i + LINE_R)
          sum += k[Math.min(k.length - 1, hi++)];
        while (lo < i - LINE_R) sum -= k[Math.min(k.length - 1, lo++)];
        const lim = Math.max(0, this.width[i] / 2 - 1.1);
        this.line[i] = Math.max(
          -lim,
          Math.min(lim, (sum / (hi - lo)) * LINE_GAIN),
        );
      }
    }
    // grade per station (over +-5 m)
    const grade = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 5);
      const b = Math.min(n - 1, i + 5);
      grade[i] = (this.h[b] - this.h[a]) / Math.max(1, b - a);
    }
    // braking zones: the 60 m before a bend tighter than 90 m radius (either direction of travel: the stage is driven
    // uphill from station 0, but the cars brake for it from the approach side only)
    const brake = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = 1 / Math.max(1e-4, Math.abs(k[Math.min(k.length - 1, i)]));
      if (r > 90) continue;
      const w = sstep(90, 35, r);
      for (let j = Math.max(0, i - 60); j < i; j++)
        brake[j] = Math.max(
          brake[j],
          w * sstep(0, 25, i - j) * sstep(60, 35, i - j),
        );
    }
    // washboard: the steep climbs (wheelspin ripples) and the braking zones, patchy along the road
    this.wash = new Float32Array(n);
    this.phase = new Float32Array(n);
    this.rut = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const climb = sstep(0.07, 0.12, Math.abs(grade[i]));
      // (small and sparse: the onboard videos show none clearly; the one rough stretch the cars feel is `rough`)
      const patch = sstep(0.05, 0.45, noise.noise2(i / 70, 3.7));
      const rough = (data.rough ?? []).some(([a, b]) => i >= a && i <= b)
        ? 1
        : 0;
      this.wash[i] = Math.max(
        0.005 * Math.max(climb, 0.9 * brake[i]) * patch,
        0.008 * rough,
      );
      this.phase[i] = 2.2 * noise.noise2(i / 23, 9.1);
      // the tracks: deeper where the road is soft (shade, flats) and patchy
      this.rut[i] =
        0.009 +
        0.008 * (0.5 + 0.5 * noise.noise2(i / 45, 1.3)) +
        0.006 * this.canopy[i];
    }
    // lidar low spots: shallow dishes at their measured place
    this.lows = data.lowSpots.map((p) => {
      const len = Math.max(2, p.s1 - p.s0 + 1.5);
      return {
        s0: p.s0 - 0.75,
        s1: p.s1 + 0.75,
        t: p.t,
        rt: Math.max(0.8, Math.min(2.6, p.area / len / 2 + 0.4)),
        d: p.depth,
      };
    });
    // potholes: a propensity per metre from where water stands and the road softens, then seeded clusters
    const rng = new Rng(opts.seed ^ 0x5eed);
    const near = (list: number[], i: number, r: number) =>
      list.reduce((m, s) => Math.max(m, sstep(r, 0, Math.abs(s - i))), 0);
    for (let i = 0; i < n; i++) {
      const g = Math.abs(grade[i]);
      const flat = sstep(0.035, 0.01, g);
      let low = 0;
      for (const p of this.lows)
        low = Math.max(low, sstep(6, 0, Math.max(p.s0 - i, i - p.s1, 0)));
      let p =
        0.0015 +
        0.008 * flat +
        0.008 * this.canopy[i] * flat +
        0.06 * low +
        0.02 * near(data.lowPoints, i, 14) +
        0.012 * near(data.draws, i, 10) +
        0.02 * near(opts.mouths ?? [], i, 12);
      p *= 1 - 0.7 * sstep(0.07, 0.11, g);
      if (rng.next() >= p) continue;
      const hw = this.width[i] / 2;
      const count = 1 + Math.floor(rng.next() * rng.next() * 3);
      // where the cluster sits across: mostly in a wheel track, else by the low spot's edge or anywhere
      const lp = this.lows.find((q) => i >= q.s0 - 4 && i <= q.s1 + 4);
      const r0 = rng.next();
      const t0 = lp
        ? lp.t + (rng.next() - 0.5) * 1.6
        : r0 < 0.5
          ? this.line[i] + (rng.next() < 0.5 ? -1 : 1) * TRACK
          : (rng.next() * 2 - 1) * (hw - 0.6);
      for (let c = 0; c < count; c++) {
        const big = rng.next();
        const rs = 0.18 + 0.4 * big * big + 0.05 * rng.next();
        const s = i + (c === 0 ? 0 : (rng.next() - 0.5) * 6);
        const t = Math.max(
          -(hw - 0.35 - rs),
          Math.min(
            hw - 0.35 - rs,
            t0 + (c === 0 ? 0 : (rng.next() - 0.5) * 2.2),
          ),
        );
        if (s < 1 || s > n - 2) continue;
        this.holes.push({
          s,
          t,
          rs,
          rt: rs * (0.7 + 0.6 * rng.next()),
          d:
            0.025 +
            0.045 * Math.min(1, rs / 0.6) * (0.6 + 0.4 * rng.next()) +
            0.02 * low,
          rot: rng.next() * Math.PI,
        });
      }
    }
    // bins: every metre a hole's box touches
    const lists: number[][] = Array.from({ length: n }, () => []);
    this.holes.forEach((p, j) => {
      const r = Math.max(p.rs, p.rt) + 0.2;
      for (
        let m = Math.max(0, Math.floor(p.s - r));
        m <= Math.min(n - 1, Math.floor(p.s + r));
        m++
      )
        lists[m].push(j);
    });
    this.binStart = new Int32Array(n + 1);
    for (let m = 0; m < n; m++)
      this.binStart[m + 1] = this.binStart[m] + lists[m].length;
    this.binIdx = new Int32Array(this.binStart[n]);
    lists.forEach((l, m) => this.binIdx.set(l, this.binStart[m]));
  }

  private lerpAt(a: Float32Array, st: number): number {
    const x = Math.min(this.n - 1.0001, Math.max(0, st));
    const i = Math.floor(x);
    return a[i] + (a[i + 1] - a[i]) * (x - i);
  }

  /** Centre-line height over the datum at station st (m): Catmull-Rom through the metres (the 3-20 m bumps kept). */
  height(st: number): number {
    const h = this.h;
    const x = Math.min(this.n - 1.0001, Math.max(0, st));
    const i = Math.floor(x);
    const u = x - i;
    const p0 = h[Math.max(0, i - 1)];
    const p1 = h[i];
    const p2 = h[i + 1];
    const p3 = h[Math.min(this.n - 1, i + 2)];
    return (
      p1 +
      0.5 *
        u *
        (p2 -
          p0 +
          u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)))
    );
  }

  fallLeft(st: number): number {
    return this.lerpAt(this.fallL, st);
  }
  fallRight(st: number): number {
    return this.lerpAt(this.fallR, st);
  }
  halfWidth(st: number): number {
    return this.lerpAt(this.width, st) / 2;
  }
  lineAt(st: number): number {
    return this.lerpAt(this.line, st);
  }

  /**
   * The gravel's measured cross shape over the two flat halves of the falls (m) at station st, lateral t (+ left), half
   * width hw: its slope and its rounded crown or dish (a parabola). The falls run to the parabola's edges
   * (road_survey.py), so it is 0 there and the verge goes on from them.
   */
  shapeAt(st: number, t: number, hw: number): number {
    const u = Math.abs(t);
    if (!this.tilt || !this.crown || u >= hw) return 0;
    const flat =
      t >= 0
        ? -this.lerpAt(this.fallL, st) * t
        : this.lerpAt(this.fallR, st) * t;
    const q = t / hw;
    const shape =
      this.lerpAt(this.tilt, st) * t - this.lerpAt(this.crown, st) * q * q;
    return shape - flat;
  }

  /**
   * Relief (m) over the surveyed plane at station st, lateral t (world m, + left), on a road of half width hw:
   * the measured crown or dish, tracks, ridge, edge stones, washboard, potholes, low spots. `phys`: a pothole as a tyre
   * feels it (its rim bridged).
   */
  at(st: number, t: number, hw: number, phys = false): number {
    if (st < 0 || st > this.n - 1) return 0;
    const line = this.lerpAt(this.line, st);
    const x = t - line;
    const e = hw - Math.abs(t);
    // (nothing past the verge: the relief fades out over the last 0.2 m beyond the edge; but the lidar's low spots run on
    // over the shoulder, where most of them lie - the edge of the crown and the grass beside it, where water stands)
    const onRoad = sstep(-0.6, -0.1, e);
    const low =
      this.lowDips(st, t) * sstep(-LOW_OUT, 0.5 - LOW_OUT, e) +
      (this.verge > 0 && e < -0.15 ? this.vergeAt(st, t, -e) : 0);
    if (onRoad <= 0) return low;
    const rd = this.lerpAt(this.rut, st);
    const tl = bell((x - TRACK) / 0.36);
    const tr = bell((x + TRACK) / 0.36);
    const tracks = Math.max(tl, tr);
    let v = this.shapeAt(st, t, hw) - rd * tracks;
    // the low loose strip between the tracks, a thin band of loose stones along each edge (no berm: the videos)
    v += 0.55 * rd * bell(x / 0.42);
    v += 0.006 * bell((e - 0.2) / 0.3);
    // washboard: ripples across the road, strongest in the tracks
    const wa = this.lerpAt(this.wash, st);
    if (wa > 0) {
      const ph = this.lerpAt(this.phase, st);
      v +=
        wa *
        (0.35 + 0.65 * tracks) *
        Math.sin((2 * Math.PI * (st + 0.1 * t)) / 0.8 + ph);
    }
    v += this.holeDips(st, t, phys);
    return v * onRoad + low;
  }

  /**
   * The verge's relief (m) at station st, lateral t, u m past the gravel's edge: a low grassy bank (the grader's spoil,
   * grown over) in stretches, hummocks a metre or two across, and the inside of a tight bend worn down where wheels cut
   * it. Sized for the drawn land's 1 m grid (the tussocks below that are the ground shader's); it rises from 0.15 m past
   * the edge and is back to 0 at the verge's outer edge, so the cut / fill beyond starts where it did.
   */
  private vergeAt(st: number, t: number, u: number): number {
    const W = this.vergeW;
    const win = sstep(0.15, 0.55, u) * sstep(W, W - 0.35, u);
    if (win <= 0) return 0;
    const side = t >= 0 ? 1 : -1;
    const nz = this.vNoise;
    // the bank: 0 - 18 cm, its crest 0.6 - 0.9 m out, in stretches tens of metres long (each side its own)
    const bankH = 0.18 * sstep(-0.2, 0.4, nz.noise2(st / 26, side * 5.3));
    const crest = 0.75 + 0.15 * nz.noise2(st / 9, side * 2.1);
    let v = bankH * bell((u - crest) / 0.55);
    // hummocks: 1.5 - 3 m across
    v += 0.07 * nz.fbm(st / 2.2, u / 1.6 + side * 11.7, 2);
    // the inside of a tight bend: worn into a shallow scoop where wheels run over the edge
    const k =
      this.curv[Math.min(this.curv.length - 1, Math.max(0, Math.round(st)))];
    if (k * side > 0)
      v -= 0.06 * sstep(1 / 90, 1 / 35, Math.abs(k)) * bell((u - 0.5) / 0.6);
    return this.verge * win * v;
  }

  /** Potholes and low spots only (m, <= 0): what holds water. */
  dips(st: number, t: number, phys = false): number {
    return Math.min(this.holeDips(st, t, phys), this.lowDips(st, t));
  }

  /** The potholes alone (m, <= 0). */
  private holeDips(st: number, t: number, phys: boolean): number {
    let v = 0;
    const m = Math.floor(st);
    if (m >= 0 && m < this.n) {
      for (let k = this.binStart[m]; k < this.binStart[m + 1]; k++) {
        const p = this.holes[this.binIdx[k]];
        const ds = st - p.s;
        const dt = t - p.t;
        const c = Math.cos(p.rot);
        const s = Math.sin(p.rot);
        const a = (ds * c + dt * s) / p.rs;
        const b = (dt * c - ds * s) / p.rt;
        const q = Math.sqrt(a * a + b * b);
        if (phys) {
          // the tyre's footprint: a wider, shallower cosine dish (a small hole only part as deep)
          const r = Math.max(p.rs, p.rt);
          const grow = (r + TYRE_R * 0.5) / r;
          const qq = q / grow;
          if (qq < 1)
            v = Math.min(
              v,
              -p.d *
                Math.min(1, (r / TYRE_R) ** 1.5) *
                0.5 *
                (1 + Math.cos(Math.PI * qq)),
            );
        } else if (q < 1) {
          // a flat floor, a steep worn wall, a little rounded at the rim
          v = Math.min(v, -p.d * sstep(1, 0.55, q));
        }
      }
    }
    return v;
  }

  /** The lidar's low spots alone (m, <= 0): cosine dishes, the same on the road and the shoulder. */
  lowDips(st: number, t: number): number {
    let v = 0;
    for (const p of this.lows) {
      if (st < p.s0 || st > p.s1) continue;
      const u = (st - (p.s0 + p.s1) / 2) / ((p.s1 - p.s0) / 2);
      const w = (t - p.t) / p.rt;
      const q = Math.sqrt(u * u + w * w);
      if (q < 1) v = Math.min(v, -p.d * 0.5 * (1 + Math.cos(Math.PI * q)));
    }
    return v;
  }

  /** Water standing at (st, t) on ground `wet` 0..1 (m deep): in the holes and the low spots (`holeGap`). */
  waterAt(st: number, t: number, wet: number): number {
    if (wet <= 0.3) return 0;
    return Math.max(0, -this.dips(st, t, false) - holeGap(wet));
  }

  /**
   * The holes for the road shader (gravel-road.ts GR_HOLES): `rec` = two RGBA texels per record (s, t, rs, rt) and
   * (cos, sin, depth, kind: 0 pothole, 1 low spot), one record per metre a hole touches, in metre order; `bin` = one
   * RGBA texel per metre (first record, count, the stone's brightness and warmth there from `stretches`, GravelStone).
   * Rows of HOLE_ROW texels.
   */
  gpuHoles(stretches: [number, number, number, number][] = []): {
    rec: Float32Array;
    recRows: number;
    bin: Float32Array;
    binRows: number;
  } {
    const n = this.n;
    const lists: number[][][] = Array.from({ length: n }, () => []);
    for (let m = 0; m < n; m++)
      for (let k = this.binStart[m]; k < this.binStart[m + 1]; k++) {
        const p = this.holes[this.binIdx[k]];
        lists[m].push([
          p.s,
          p.t,
          p.rs,
          p.rt,
          Math.cos(p.rot),
          Math.sin(p.rot),
          p.d,
          0,
        ]);
      }
    for (const p of this.lows)
      for (
        let m = Math.max(0, Math.floor(p.s0));
        m <= Math.min(n - 1, Math.floor(p.s1));
        m++
      )
        lists[m].push([
          (p.s0 + p.s1) / 2,
          p.t,
          (p.s1 - p.s0) / 2,
          p.rt,
          1,
          0,
          p.d,
          1,
        ]);
    // (the deepest first: a crowded metre drops its shallowest)
    for (const l of lists) l.sort((a, b) => b[6] - a[6]).splice(HOLE_BIN_MAX);
    const total = lists.reduce((a, l) => a + l.length, 0);
    const recRows = Math.max(1, Math.ceil((total * 2) / HOLE_ROW));
    const rec = new Float32Array(recRows * HOLE_ROW * 4);
    const binRows = Math.ceil(n / HOLE_ROW);
    const bin = new Float32Array(binRows * HOLE_ROW * 4);
    let r = 0;
    lists.forEach((l, m) => {
      bin[m * 4] = r;
      bin[m * 4 + 1] = l.length;
      // (the stone's colour by stretch: brightness and warmth, eased in and out over 30 m)
      for (const [a, b, br, wm] of stretches) {
        const f = Math.min(sstep(a - 30, a, m), sstep(b + 30, b, m));
        bin[m * 4 + 2] += br * f;
        bin[m * 4 + 3] += wm * f;
      }
      for (const v of l) rec.set(v, 8 * r++);
    });
    return { rec, recRows, bin, binRows };
  }
}
