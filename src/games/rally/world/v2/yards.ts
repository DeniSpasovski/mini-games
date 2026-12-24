import { hashString, Rng } from '../../../../shared/rng';
import {
  FENCE,
  FENCE_GATE,
  FENCE_LEN,
} from '../../assets/builders/yard-fences';
import type { ScatterInstance } from '../scatter';
import { pointAt, sampleAt } from './alignment';
import type { NetField } from './field';
import { type Network, ST_GROUND, type Way, worldT } from './network';
import type { YardsDef } from './types';

/**
 * The house plots along a town's streets (`NetworkDef.yards`): each side of a street is cut into plots a house front
 * wide; one with a house behind it gets a fence of one kind (`yard_fence` panels), a gate where its drive runs in, and
 * now and then the car on it. Along a main street many stand open to the sidewalk, cars nosed up to the house. Pure.
 */

/** Panels per plot. */
const PLOT: [number, number] = [5, 8];
/** Nothing this close to a street's end (m past the junction's cut): the corner stays open to see round. */
const CORNER = 5;
/** A lane's fences start this far from its ends (its streets' halves and corners), this far off its edge (m). */
const LANE_CORNER = 9;
const LANE_VERGE = 1;
/** Fence line past the edge of the street's section: a kerbless street's verge, a sidewalk's back (m). */
const SET_BACK = 0.35;
/** A plot is lived in when a house stands within `HOUSE_R` of a point this far behind its fence (m). */
const HOUSE_IN = 11;
const HOUSE_R = 9;
/** A parked car's middle behind the gate / behind the sidewalk of an open plot (m), and its half length and width. */
const DRIVE_IN = 4;
const FORECOURT_IN = 3.2;
const CAR = [2.3, 1];
/** Shares: open plots (side street, main street), cars on the drive, cars before an open front. */
const OPEN: [number, number] = [0.12, 0.6];
const DRIVE_CAR = 0.3;
const FRONT_CAR = 0.55;
/** The kinds of fence and how common each is. */
const KINDS: [keyof typeof FENCE, number][] = [
  ['railing', 0.55],
  ['rendered', 0.22],
  ['block', 0.13],
  ['boards', 0.1],
];

/** One side of a street: its fence line (points `FENCE_LEN` apart) and which side of its direction that is. */
interface Front {
  key: string;
  main: boolean;
  sg: 1 | -1;
  line: [number, number][];
}

/** The points of `dense` that lie `FENCE_LEN` apart. */
function panels(dense: Iterable<[number, number]>): [number, number][] {
  const out: [number, number][] = [];
  for (const [x, z] of dense) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(x - last[0], z - last[1]) >= FENCE_LEN)
      out.push([x, z]);
  }
  return out;
}

/** The line `off` m outside a street's section on one side, clear of the junctions at its ends. */
function* wayLine(
  w: Way,
  side: 0 | 1,
  off: number,
): Generator<[number, number]> {
  const sg = side === 0 ? 1 : -1;
  const t = sg * ((side === 0 ? w.sec.footL : w.sec.footR) + off);
  const p = { x: 0, z: 0, tx: 0, tz: 0 };
  const to = w.al.length - w.cut1 - CORNER;
  for (let s = w.cut0 + CORNER; s <= to; s += 0.25) {
    pointAt(w.al, s, p);
    const u = worldT(w, sampleAt(w.al, s), 0, t);
    yield [p.x + p.tz * u, p.z - p.tx * u];
  }
}

/** The same beside a lane of the map's own, given by its points: `t` m left of it (right: negative). */
function* laneLine(pts: number[], t: number): Generator<[number, number]> {
  let length = 0;
  for (let i = 2; i < pts.length; i += 2)
    length += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  let s = 0;
  for (let i = 2; i < pts.length; i += 2) {
    const [x, z] = [pts[i - 2], pts[i - 1]];
    const l = Math.hypot(pts[i] - x, pts[i + 1] - z);
    if (l < 0.01) continue;
    const [tx, tz] = [(pts[i] - x) / l, (pts[i + 1] - z) / l];
    for (let d = 0; d < l; d += 0.25)
      if (s + d > LANE_CORNER && s + d < length - LANE_CORNER)
        yield [x + tx * d + tz * t, z + tz * d - tx * t];
    s += l;
  }
}

/** Every street front of the area. */
function* fronts(net: Network, def: YardsDef): Generator<Front> {
  const [x0, z0, x1, z1] = def.box;
  const inside = (x: number, z: number) =>
    x >= x0 && x <= x1 && z >= z0 && z <= z1;
  for (const w of net.ways) {
    const mid = w.al.n >> 1;
    if (w.internal || w.stage || !inside(w.al.x[mid], w.al.z[mid])) continue;
    if (w.st.some((k) => k !== ST_GROUND)) continue;
    for (const side of [0, 1] as const)
      yield {
        key: `${w.id}/${side}`,
        main: def.main.includes(w.kind),
        sg: side === 0 ? 1 : -1,
        line: panels(wayLine(w, side, SET_BACK)),
      };
  }
  for (const { pts, width } of def.lanes ?? [])
    for (const sg of [1, -1] as const)
      if (inside(pts[0], pts[1]))
        yield {
          key: `${pts[0]},${pts[1]}/${sg}`,
          main: false,
          sg,
          line: panels(laneLine(pts, sg * (width / 2 + LANE_VERGE))),
        };
}

export function yardInstances(
  net: Network,
  field: NetField,
  def: YardsDef,
  seed: number,
  /** A house within `r` m of the point. */
  house: (x: number, z: number, r: number) => boolean,
  /** Another map feature (a lane the network does not draw, a railway) within `r` m of the point. */
  taken: (x: number, z: number, r: number) => boolean,
): ScatterInstance[] {
  const out: ScatterInstance[] = [];
  const ground = (x: number, z: number) =>
    net.drape ? net.drape(x, z) : field.ground(x, z);
  const free = (x: number, z: number, r: number) =>
    !house(x, z, r) && !taken(x, z, r) && !field.occupied(x, z, r);
  const put = (
    asset: string,
    variant: number,
    x: number,
    z: number,
    y: number,
    rotY: number,
  ) =>
    out.push({ asset, variant, x, y, z, rotY, scale: 1, tiltX: 0, tiltZ: 0 });
  /** A car with its middle `d` m behind the fence point (x, z), nose along (nx, nz), if there is room. */
  const car = (
    rng: Rng,
    x: number,
    z: number,
    nx: number,
    nz: number,
    d: number,
  ) => {
    const cx = x + nx * d;
    const cz = z + nz * d;
    for (const a of [-CAR[0], 0, CAR[0]])
      if (!free(cx + nx * a, cz + nz * a, CAR[1])) return;
    // (nose in or nose out)
    const f = rng.chance(0.6) ? 1 : -1;
    put(
      'street_car',
      rng.int(0, 11),
      cx,
      cz,
      ground(cx, cz),
      -Math.atan2(nz * f, nx * f),
    );
  };
  for (const { key, main, sg, line } of fronts(net, def)) {
    const rng = new Rng(hashString(key) ^ seed);
    for (let k = 0; k + 2 < line.length;) {
      const n = Math.min(line.length - 1 - k, rng.int(PLOT[0], PLOT[1]));
      const from = k;
      k += n;
      // out of the street, over the plot
      const [ax, az] = line[from];
      const [bx, bz] = line[from + n];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (sg * (bz - az)) / l;
      const nz = (-sg * (bx - ax)) / l;
      const px = (ax + bx) / 2;
      const pz = (az + bz) / 2;
      // (the draws of a plot are made whether it is built or not: one house more or less changes its own plot only)
      const open = rng.chance(OPEN[main ? 1 : 0]);
      const gate = from + rng.int(0, n - 1);
      const drive = rng.chance(DRIVE_CAR);
      let pick = rng.range(0, 1);
      const kind =
        KINDS.find(([, share]) => (pick -= share) < 0)?.[0] ?? 'railing';
      const variant = rng.pick(FENCE[kind]);
      if (!house(px + nx * HOUSE_IN, pz + nz * HOUSE_IN, HOUSE_R)) continue;
      if (open) {
        if (main)
          for (let i = from + 1; i < from + n; i++)
            if (rng.chance(FRONT_CAR))
              car(rng, line[i][0], line[i][1], nx, nz, FORECOURT_IN);
        continue;
      }
      for (let i = from; i < from + n; i++) {
        const [ux, uz] = line[i];
        const [vx, vz] = line[i + 1];
        const cx = (ux + vx) / 2;
        const cz = (uz + vz) / 2;
        if (!free(ux, uz, 0.2) || !free(vx, vz, 0.2) || !free(cx, cz, 0.2))
          continue;
        // (the panel's front, +Z, to the street)
        const yaw = -Math.atan2(sg * (vz - uz), sg * (vx - ux));
        put(
          'yard_fence',
          i === gate ? FENCE_GATE[kind] : variant,
          cx,
          cz,
          Math.min(ground(ux, uz), ground(vx, vz)) + 0.05,
          yaw,
        );
        if (i === gate && drive) car(rng, cx, cz, nx, nz, DRIVE_IN);
      }
    }
  }
  return out;
}
