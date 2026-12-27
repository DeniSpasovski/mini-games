import { smoothstep } from '../../../shared/noise';
import type { PadDef } from '../maps/shared/types';
import type { SurfaceId } from '../physics/surfaces';
import { newRoadQuery, type Road } from './road';
import { Grid, NOT_NEARER } from './v2/alignment';

/** Cell of the pads' grid (m). */
const PAD_CELL = 32;
/** A firm pad eases back to the ground over this far outside its outline (m). */
const FIRM_REACH = 2.5;

interface Pad {
  pts: Float64Array;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  blend: number;
  /** `PadDef.bank`. */
  bank: number;
  surface?: SurfaceId;
  /** Start of the frontage and its direction (unit), metres. */
  x0: number;
  z0: number;
  dx: number;
  dz: number;
  /** Along-frontage distance and level (road height + lift) of each knot, sorted. */
  ts: number[];
  hs: number[];
  /** Slope used beyond the first / last knot (end to end average). */
  slope: number;
  /** A terrace (`PadDef.level` with `at`): this one level over the whole pad. */
  flat?: number;
  /** `PadDef.bend`: the frontage knots in order, (x, z, level) each. */
  line?: Float64Array;
  /** `PadDef.hold`: applied again over the stage road's embankment. */
  hold?: boolean;
  /** `PadDef.firm`: its level holds inside its outline over the other pads. */
  firm?: boolean;
  /** A slant (`PadDef.tilt`) over its level, as `ramp` (always linear). */
  tilt?: Pad['ramp'];
  /** A ramp (`PadDef.ramp`): its start, the unit direction and length, the lifts at the two ends. */
  ramp?: {
    x0: number;
    z0: number;
    dx: number;
    dz: number;
    len: number;
    a: number;
    b: number;
    linear?: boolean;
  };
}

/**
 * Graded lots (MapDef.terrain.pads): inside a pad the terrain is level across the street and follows the
 * stage road's height along it (piecewise linear between the frontage points), outside it blends back to the
 * land. Built after the road, so the road profile itself is not changed by the pads.
 */
export class PadField {
  private pads: Pad[] = [];
  /** The `firm` ones. */
  private firm: Pad[] = [];
  /** Both by the cells of their boxes, in their order. */
  private readonly near = new Grid<Pad>(PAD_CELL);
  private readonly nearFirm = new Grid<Pad>(PAD_CELL);

  /** `land` = the terrain before any pad (for the terraces, `PadDef.level` with `at`). */
  constructor(
    defs: PadDef[],
    road: Road,
    land: (x: number, z: number) => number = () => 0,
  ) {
    const q = newRoadQuery();
    for (const d of defs) {
      // (a ramp's heights come from `ramp.lift`, over the bare road height)
      const lift = d.ramp ? 0 : (d.lift ?? 0.1);
      if (typeof d.level === 'number') {
        // A fixed level: no stage road beside the lot to follow.
        this.add(d, 0, 0, 1, 0, [0, 1], [d.level + lift, d.level + lift], 0);
        continue;
      }
      if (d.level) {
        // A terrace (a house on a hillside): one level over the whole pad, the land's height at `at` plus `lift`.
        const [x, z] = d.level.at;
        const at = d.level.road
          ? road.query(x, z, q).found
            ? q.height
            : land(x, z)
          : land(x, z);
        const flat = at + (d.level.lift ?? 0.1);
        this.add(d, x, z, 1, 0, [0, 1], [flat, flat], 0, flat);
        continue;
      }
      const knots: { x: number; z: number; h: number }[] = [];
      const frontage = d.frontage ?? [];
      for (let i = 0; i + 1 < frontage.length; i += 2) {
        const x = frontage[i];
        const z = frontage[i + 1];
        if (road.query(x, z, q).found) knots.push({ x, z, h: q.height + lift });
      }
      if (knots.length < 2) continue;
      const line = d.bend
        ? Float64Array.from(knots.flatMap((k) => [k.x, k.z, k.h]))
        : undefined;
      const first = knots[0];
      const last = knots[knots.length - 1];
      const length = Math.hypot(last.x - first.x, last.z - first.z) || 1;
      const dx = (last.x - first.x) / length;
      const dz = (last.z - first.z) / length;
      const along = knots
        .map((k) => ({
          t: (k.x - first.x) * dx + (k.z - first.z) * dz,
          h: k.h,
        }))
        .sort((a, b) => a.t - b.t);
      this.add(
        d,
        first.x,
        first.z,
        dx,
        dz,
        along.map((a) => a.t),
        along.map((a) => a.h),
        (along[along.length - 1].h - along[0].h) /
          Math.max(1e-6, along[along.length - 1].t - along[0].t),
        undefined,
        line,
      );
    }
  }

  private add(
    d: PadDef,
    x0: number,
    z0: number,
    dx: number,
    dz: number,
    ts: number[],
    hs: number[],
    slope: number,
    flat?: number,
    line?: Float64Array,
  ): void {
    const pts = Float64Array.from(d.polygon);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      minX = Math.min(minX, pts[i]);
      maxX = Math.max(maxX, pts[i]);
      minZ = Math.min(minZ, pts[i + 1]);
      maxZ = Math.max(maxZ, pts[i + 1]);
    }
    const sloped = (
      r: {
        from: [number, number];
        to: [number, number];
        lift: [number, number];
      },
      linear?: boolean,
    ): Pad['ramp'] => {
      const rx = r.to[0] - r.from[0];
      const rz = r.to[1] - r.from[1];
      const len = Math.hypot(rx, rz) || 1;
      return {
        x0: r.from[0],
        z0: r.from[1],
        dx: rx / len,
        dz: rz / len,
        len,
        a: r.lift[0],
        b: r.lift[1],
        linear,
      };
    };
    const pad: Pad = {
      hold: d.hold,
      firm: d.firm,
      ramp: d.ramp && sloped(d.ramp, d.ramp.linear),
      tilt: d.tilt && sloped(d.tilt, true),
      pts,
      minX: minX - d.blend,
      maxX: maxX + d.blend,
      minZ: minZ - d.blend,
      maxZ: maxZ + d.blend,
      blend: d.blend,
      bank: d.bank ?? 1.6,
      surface: d.surface,
      x0,
      z0,
      dx,
      dz,
      ts,
      hs,
      slope,
      flat,
      line,
    };
    this.pads.push(pad);
    this.near.add(pad, pad.minX, pad.minZ, pad.maxX, pad.maxZ);
    if (!pad.firm) return;
    this.firm.push(pad);
    const r = FIRM_REACH;
    this.nearFirm.add(
      pad,
      pad.minX - r,
      pad.minZ - r,
      pad.maxX + r,
      pad.maxZ + r,
    );
  }

  /**
   * Level of the pad at (x, z): level across the street, following the road along it. A lot may be deep and
   * skewed to the street, so the along-street coordinate runs well past the frontage: beyond the ends the
   * average slope continues (limited to 120 m), so one bad frontage can never send a pad skywards.
   */
  private level(p: Pad, x: number, z: number): number {
    if (p.flat !== undefined) return p.flat;
    if (p.line) return this.rampOf(p, x, z, bentLevel(p.line, x, z));
    const t = (x - p.x0) * p.dx + (z - p.z0) * p.dz;
    const n = p.ts.length;
    let base: number;
    if (t <= p.ts[0]) base = p.hs[0] + p.slope * Math.max(-120, t - p.ts[0]);
    else if (t >= p.ts[n - 1])
      base = p.hs[n - 1] + p.slope * Math.min(120, t - p.ts[n - 1]);
    else {
      let i = 1;
      while (i < n - 1 && p.ts[i] < t) i++;
      const u = (t - p.ts[i - 1]) / (p.ts[i] - p.ts[i - 1] || 1);
      base = p.hs[i - 1] + (p.hs[i] - p.hs[i - 1]) * u;
    }
    return this.rampOf(p, x, z, base);
  }

  /** `base` plus a ramp pad's lift and its tilt at (x, z). */
  private rampOf(p: Pad, x: number, z: number, base: number): number {
    const along = (r: NonNullable<Pad['ramp']>): number => {
      const u = Math.min(
        1,
        Math.max(0, ((x - r.x0) * r.dx + (z - r.z0) * r.dz) / r.len),
      );
      return r.a + (r.b - r.a) * (r.linear ? u : smoothstep(0, 1, u));
    };
    return base + (p.ramp ? along(p.ramp) : 0) + (p.tilt ? along(p.tilt) : 0);
  }

  /** Surface of a pad with one at (x, z) (inside its outline), else undefined. */
  surfaceAt(x: number, z: number): SurfaceId | undefined {
    for (const p of this.near.at(x, z)) {
      if (!p.surface || x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ)
        continue;
      if (distance(p.pts, x, z) === 0) return p.surface;
    }
    return undefined;
  }

  /** Gravel weight (1 inside, fading out over 3 m) of the pads whose surface is gravel. */
  gravel(x: number, z: number): number {
    let w = 0;
    for (const p of this.near.at(x, z)) {
      if (
        (p.surface !== 'gravel' && p.surface !== 'gravel_loose') ||
        x < p.minX ||
        x > p.maxX ||
        z < p.minZ ||
        z > p.maxZ
      )
        continue;
      w = Math.max(w, 1 - smoothstep(0, 3, distance(p.pts, x, z)));
    }
    return w;
  }

  /** `h` (the ground beside the stage road, its embankment in) with the pads that hold their level over it (`PadDef.hold`). */
  applyHeld(x: number, z: number, h: number): number {
    for (const p of this.near.at(x, z)) {
      if (!p.hold || x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ)
        continue;
      const d = distance(p.pts, x, z);
      if (d > p.blend) continue;
      const target = this.level(p, x, z);
      h += (target - h) * (1 - smoothstep(0, p.blend, d));
    }
    return h;
  }

  /** Any `firm` pads? */
  get hasFirm(): boolean {
    return this.firm.length > 0;
  }

  /**
   * `h` (the ground after the lanes / the stage road are carved) with the firm pads held again: their level inside
   * the outline, easing back to `h` over FIRM_REACH m outside it (a lane's bank never runs up a building's wall).
   * `keep(x, z)` (asked only near a firm pad): leave `h` as it is here (on a lane).
   */
  applyFirm(
    x: number,
    z: number,
    h: number,
    keep?: (x: number, z: number) => boolean,
  ): number {
    const reach = FIRM_REACH;
    let best: Pad | undefined;
    let deepest = 0;
    let nearest = reach;
    for (const p of this.nearFirm.at(x, z)) {
      if (
        x < p.minX - reach ||
        x > p.maxX + reach ||
        z < p.minZ - reach ||
        z > p.maxZ + reach
      )
        continue;
      const d = distance(p.pts, x, z);
      if (d === 0) {
        const k = depth(p.pts, x, z);
        if (k >= deepest) [best, deepest, nearest] = [p, k, 0];
      } else if (d < nearest) [best, nearest] = [p, d];
    }
    if (!best || keep?.(x, z)) return h;
    const target = this.level(best, x, z);
    return h + (target - h) * (1 - smoothstep(0, reach, nearest));
  }

  /** The pads that count at the last point asked for: the firm one it lies in, else each within its blend. */
  private readonly here: {
    x: number;
    z: number;
    firm?: Pad;
    list: { pad: Pad; d: number; target: number }[];
  } = { x: NaN, z: NaN, list: [] };

  private padsAt(x: number, z: number): PadField['here'] {
    const here = this.here;
    if (here.x === x && here.z === z) return here;
    here.x = x;
    here.z = z;
    here.list.length = 0;
    // Inside a firm pad: its own level (inside two, the one it is deeper in: each building's own yard up to the
    // line between them).
    let firm: Pad | undefined;
    let deepest = 0;
    for (const p of this.nearFirm.at(x, z)) {
      if (x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
      const d = depth(p.pts, x, z);
      if (d > deepest) [firm, deepest] = [p, d];
    }
    here.firm = firm;
    if (firm) return here;
    for (const p of this.near.at(x, z)) {
      if (x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
      const d = distance(p.pts, x, z);
      if (d <= p.blend)
        here.list.push({ pad: p, d, target: this.level(p, x, z) });
    }
    return here;
  }

  /** `h` (the land height) with every pad applied. */
  apply(x: number, z: number, h: number): number {
    const { firm, list } = this.padsAt(x, z);
    if (firm) return this.level(firm, x, z);
    for (const { pad, d, target } of list) {
      const reach = Math.min(pad.blend, 1.5 + Math.abs(h - target) * pad.bank);
      h += (target - h) * (1 - smoothstep(0, reach, d));
    }
    return h;
  }
}

/** How far (x, z) lies inside the polygon (distance to its edge), 0 outside. */
function depth(pts: Float64Array, x: number, z: number): number {
  return distance(pts, x, z) > 0 ? 0 : edgeDistance(pts, x, z);
}

/** Distance from (x, z) to the polygon's edge. */
function edgeDistance(pts: Float64Array, x: number, z: number): number {
  let best = Infinity;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = pts[i * 2];
    const az = pts[i * 2 + 1];
    const ex = pts[j * 2] - ax;
    const ez = pts[j * 2 + 1] - az;
    const len2 = ex * ex + ez * ez;
    const t = len2
      ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2))
      : 0;
    best = Math.min(best, Math.hypot(x - (ax + ex * t), z - (az + ez * t)));
  }
  return best;
}

/** Distance from (x, z) to the polygon (0 inside). */
export function distance(pts: Float64Array, x: number, z: number): number {
  let inside = false;
  let best = Infinity;
  let far = Infinity;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = pts[i * 2];
    const az = pts[i * 2 + 1];
    const bx = pts[j * 2];
    const bz = pts[j * 2 + 1];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
      inside = !inside;
    const ex = bx - ax;
    const ez = bz - az;
    const len2 = ex * ex + ez * ez;
    const t = len2
      ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2))
      : 0;
    const dx = x - (ax + ex * t);
    const dz = z - (az + ez * t);
    if (dx * dx + dz * dz > far) continue;
    best = Math.min(best, Math.hypot(dx, dz));
    far = best * best * NOT_NEARER;
  }
  return inside ? 0 : best;
}

/**
 * The level of the frontage line (`PadDef.bend`: knots x, z, level) where it is nearest (x, z); past an end, that end
 * piece's slope carries on (up to 120 m).
 */
function bentLevel(line: Float64Array, x: number, z: number): number {
  const n = line.length / 3;
  let best = Infinity;
  let h = line[2];
  for (let i = 0; i + 1 < n; i++) {
    const ax = line[i * 3];
    const az = line[i * 3 + 1];
    const dx = line[i * 3 + 3] - ax;
    const dz = line[i * 3 + 4] - az;
    const len2 = dx * dx + dz * dz || 1;
    const len = Math.sqrt(len2);
    let u = ((x - ax) * dx + (z - az) * dz) / len2;
    // (the first piece runs on before its start, the last past its end)
    const lo = i === 0 ? -120 / len : 0;
    const hi = i + 2 === n ? 1 + 120 / len : 1;
    u = Math.max(lo, Math.min(hi, u));
    const d = Math.hypot(x - (ax + dx * u), z - (az + dz * u));
    if (d < best) {
      best = d;
      h = line[i * 3 + 2] + (line[i * 3 + 5] - line[i * 3 + 2]) * u;
    }
  }
  return h;
}
