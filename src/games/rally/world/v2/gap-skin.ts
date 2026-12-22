import { inPolygon } from './alignment';

/** The skin's grid (m): a whole part of the terrain's 1 m cells, split on the same diagonal, so neither cuts the other. */
export const SKIN_STEP = 0.5;
/** Relaxing passes: a gap is at most ~12 m wide (24 points), long settled by then. */
const PASSES = 400;

/** The segment (x0, z0) - (x1, z1) touches the unit square at (i, k). */
function touches(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  i: number,
  k: number,
): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const [a, d, lo] of [
    [x0, x1 - x0, i],
    [z0, z1 - z0, k],
  ]) {
    if (d === 0) {
      if (a < lo || a > lo + 1) return false;
      continue;
    }
    const u = (lo - a) / d;
    const v = (lo + 1 - a) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 <= t1;
}

interface Node {
  i: number;
  k: number;
  h: number;
  /** Under a lane's pavement: its height is the lane's. */
  lane: boolean;
  /** Its height is given (a lane's, or the land's at a lot's rim). */
  fixed: boolean;
}

/**
 * The one surface of a paved gap between lanes (`NetworkDef.levelGaps`): on the lanes round it (its outline reaches in
 * under them) their own height, between them a skin stretched smoothly from edge to edge. The land, the wheels, the
 * drawn ground's cut and the asphalt laid on it all read this, so they meet the lanes and each other. A car park
 * (`NetworkDef.pavedLots`) is one too, its rim off the lanes on the land there (`landAt`).
 */
export class GapSkin {
  readonly box: [number, number, number, number];
  private nodes = new Map<number, Node>();

  constructor(
    readonly poly: number[],
    /** The lane surface at (x, z), undefined off every pavement. */
    laneAt: (x: number, z: number) => number | undefined,
    /** A car park: the land round it, which its rim keeps where no lane runs. */
    readonly landAt?: (x: number, z: number) => number,
  ) {
    const xs = poly.filter((_, i) => i % 2 === 0);
    const zs = poly.filter((_, i) => i % 2 === 1);
    this.box = [
      Math.min(...xs),
      Math.max(...xs),
      Math.min(...zs),
      Math.max(...zs),
    ];
    const cell = (i: number, k: number) => {
      for (const [a, b] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        const key = this.key(i + a, k + b);
        if (this.nodes.has(key)) continue;
        const h = laneAt((i + a) * SKIN_STEP, (k + b) * SKIN_STEP);
        this.nodes.set(key, {
          i: i + a,
          k: k + b,
          h: h ?? NaN,
          lane: h !== undefined,
          fixed: h !== undefined,
        });
      }
    };
    // every grid square the gap touches: those its outline runs through and those inside it
    for (let q = 0; q < xs.length; q++) {
      const r = (q + 1) % xs.length;
      const [x0, z0] = [xs[q] / SKIN_STEP, zs[q] / SKIN_STEP];
      const [x1, z1] = [xs[r] / SKIN_STEP, zs[r] / SKIN_STEP];
      for (
        let i = Math.ceil(Math.min(x0, x1)) - 1;
        i <= Math.floor(Math.max(x0, x1));
        i++
      )
        for (
          let k = Math.ceil(Math.min(z0, z1)) - 1;
          k <= Math.floor(Math.max(z0, z1));
          k++
        )
          if (touches(x0, z0, x1, z1, i, k)) cell(i, k);
    }
    for (
      let i = Math.floor(this.box[0] / SKIN_STEP);
      i * SKIN_STEP < this.box[1];
      i++
    )
      for (
        let k = Math.floor(this.box[2] / SKIN_STEP);
        k * SKIN_STEP < this.box[3];
        k++
      )
        if (inPolygon(poly, (i + 0.5) * SKIN_STEP, (k + 0.5) * SKIN_STEP))
          cell(i, k);
    this.stretch();
  }

  private key(i: number, k: number): number {
    return (i + 1048576) * 2097152 + (k + 1048576);
  }

  /** Between the lanes each point is the mean of its neighbours. */
  private stretch(): void {
    const all = [...this.nodes.values()];
    const next = (n: Node) =>
      [
        this.nodes.get(this.key(n.i + 1, n.k)),
        this.nodes.get(this.key(n.i - 1, n.k)),
        this.nodes.get(this.key(n.i, n.k + 1)),
        this.nodes.get(this.key(n.i, n.k - 1)),
      ].filter((q) => q !== undefined);
    if (this.landAt)
      for (const n of all) {
        if (n.lane || next(n).length === 4) continue;
        n.h = this.landAt(n.i * SKIN_STEP, n.k * SKIN_STEP);
        n.fixed = true;
      }
    const lanes = all.filter((n) => n.fixed);
    if (!lanes.length) return;
    const free = all.filter((n) => !n.fixed);
    for (const n of free) {
      // (from the nearest lane's height: long gaps climb with the road)
      let best = Infinity;
      for (const l of lanes) {
        const d = (l.i - n.i) ** 2 + (l.k - n.k) ** 2;
        if (d < best) {
          best = d;
          n.h = l.h;
        }
      }
    }
    const round = free.map(next);
    // (a car park is up to 50 m wide: over-relaxed, it settles in the same passes)
    const pull = this.landAt ? 1.8 : 1;
    for (let p = 0; p < PASSES; p++)
      for (let q = 0; q < free.length; q++) {
        let s = 0;
        for (const n of round[q]) s += n.h;
        if (round[q].length)
          free[q].h += pull * (s / round[q].length - free[q].h);
      }
  }

  has(x: number, z: number): boolean {
    const b = this.box;
    return (
      x >= b[0] &&
      x <= b[1] &&
      z >= b[2] &&
      z <= b[3] &&
      inPolygon(this.poly, x, z)
    );
  }

  /** Grid point (i, k) of the skin: its height and whether a lane covers it. */
  node(i: number, k: number): { h: number; lane: boolean } | undefined {
    return this.nodes.get(this.key(i, k));
  }

  /** The lowest grid point within `r` m of (x, z) along both axes. */
  lowest(x: number, z: number, r: number): number {
    let h = Infinity;
    for (let i = Math.ceil((x - r) / SKIN_STEP); i * SKIN_STEP <= x + r; i++)
      for (let k = Math.ceil((z - r) / SKIN_STEP); k * SKIN_STEP <= z + r; k++)
        h = Math.min(h, this.node(i, k)?.h ?? Infinity);
    return h;
  }

  /** Height at (x, z), linear on the grid's triangles; NaN off the grid. */
  height(x: number, z: number): number {
    const i = Math.floor(x / SKIN_STEP);
    const k = Math.floor(z / SKIN_STEP);
    const u = x / SKIN_STEP - i;
    const v = z / SKIN_STEP - k;
    const h00 = this.node(i, k)?.h ?? NaN;
    if (u === 0 && v === 0) return h00;
    const h11 = this.node(i + 1, k + 1)?.h ?? NaN;
    if (u > v) {
      const h10 = this.node(i + 1, k)?.h ?? NaN;
      return h00 + (h10 - h00) * u + (h11 - h10) * v;
    }
    const h01 = this.node(i, k + 1)?.h ?? NaN;
    return h00 + (h11 - h01) * u + (h01 - h00) * v;
  }
}
