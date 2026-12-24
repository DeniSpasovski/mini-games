import { smoothstep } from '../../../shared/noise';
import type { PathNetwork } from './real-data';

/**
 * Pipes under the lanes, trails and railways that cross a field ditch (`terrain.ditches`) on an earth fill: the water
 * runs on through it. Pure (node tests): `planDitchPipes` finds the crossings, `ditchPipeEnds` fits a pipe to the
 * ground there; world/ditch-pipe-mesh.ts draws them.
 */

/** The fill's sides run down to the bed over this far (m). */
const FILL_RUN = 1.5;
/** A paved street's fill stays level this far past its edge, under its sidewalks (m). */
const WALKS = 2.1;
/** Pipe inside radius (m): a farm lane's, and under a railway or a wide road. */
const RADIUS = 0.5;
const RADIUS_WIDE = 0.6;
const WIDE = 4.5;
/** How far the bottom lies in the bed's silt (m). */
const SUNK = 0.06;
/** Two ways this close along a ditch share a pipe (m). */
const SAME = 1;
/** The fill counts as down this far under the water, over this share of the pipe's width (m, half). */
const UNDER = 0.12;
const ACROSS = 0.7;
/** The dark inside starts this far past there (the drawn ground is a 1 m grid), the pipe stands this far out of it (m). */
const CLEAR = 0.35;
const OUT = 0.5;
/** Longest pipe to either side of the crossing (m), and the step it is looked for in. */
const REACH = 12;
const STEP = 0.1;

export interface DitchPipe {
  /** Ditch (index in the channels), distance along it and the point there. */
  channel: number;
  along: number;
  x: number;
  z: number;
  /** The road over it: its half width (m). */
  half: number;
  /** Level ground on past that, on both sides (m). */
  walks: number;
  radius: number;
}

export interface DitchPipeEnd {
  /** Mouth (m, on the ditch's line), the way out of the pipe (unit) and how far in its dark inside starts (m). */
  x: number;
  z: number;
  dx: number;
  dz: number;
  depth: number;
  /** Water level there (m). */
  water: number;
}

/** Where ground ways (not `isDeck`) cross the channels that are ditches. */
export function planDitchPipes(
  paths: PathNetwork,
  channels: PathNetwork,
  isDitch: (channel: number) => boolean,
  isDeck: (path: number) => boolean,
): DitchPipe[] {
  const out: DitchPipe[] = [];
  channels.paths.forEach((c, channel) => {
    if (!isDitch(channel)) return;
    let start = 0;
    for (let i = 0; i + 3 < c.pts.length; i += 2) {
      const [ax, az, bx, bz] = c.pts.slice(i, i + 4);
      const length = Math.hypot(bx - ax, bz - az);
      paths.paths.forEach((p, path) => {
        if (isDeck(path)) return;
        for (let k = 0; k + 3 < p.pts.length; k += 2) {
          const t = crossing(ax, az, bx, bz, p.pts, k);
          if (t === undefined) continue;
          const along = start + t * length;
          const half = p.width / 2;
          const same = out.find(
            (o) => o.channel === channel && Math.abs(o.along - along) < SAME,
          );
          if (same) {
            same.half = Math.max(same.half, half);
            continue;
          }
          out.push({
            channel,
            along,
            x: ax + (bx - ax) * t,
            z: az + (bz - az) * t,
            half,
            walks: p.surface === 'tarmac' ? WALKS : 0,
            radius: p.width > WIDE ? RADIUS_WIDE : RADIUS,
          });
        }
      });
      start += length;
    }
  });
  return out;
}

/** How far along a..b (0..1) segment `k` of `pts` crosses it. */
function crossing(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  pts: ArrayLike<number>,
  k: number,
): number | undefined {
  const [ux, uz] = [bx - ax, bz - az];
  const [vx, vz] = [pts[k + 2] - pts[k], pts[k + 3] - pts[k + 1]];
  const det = ux * vz - uz * vx;
  if (Math.abs(det) < 1e-9) return undefined;
  const [wx, wz] = [pts[k] - ax, pts[k + 1] - az];
  const t = (wx * vz - wz * vx) / det;
  const s = (wx * uz - wz * ux) / det;
  return t >= 0 && t <= 1 && s >= 0 && s <= 1 ? t : undefined;
}

/** 0..1: how much of a road's level the fill over a pipe keeps `e` m off the road's edge at (x, z) (1 at the edge). */
export function ditchFill(
  pipes: readonly DitchPipe[],
  x: number,
  z: number,
  e: number,
): number {
  if (e >= WALKS + FILL_RUN) return 0;
  for (const p of pipes) {
    const r = p.half + p.walks + FILL_RUN + 4;
    if ((x - p.x) ** 2 + (z - p.z) ** 2 < r * r)
      return 1 - smoothstep(p.walks, p.walks + FILL_RUN, e);
  }
  return 0;
}

/** `along` m on channel `channel`; past its end on the one that runs on from there (the data cuts a drain at a road). */
function follow(
  channels: PathNetwork,
  channel: number,
  along: number,
): [channel: number, along: number] {
  const length = channels.lengths[channel];
  if (along >= 0 && along <= length) return [channel, along];
  const over = along < 0 ? -along : along - length;
  const end = { x: 0, z: 0 };
  const other = { x: 0, z: 0 };
  channels.pointAt(channel, along < 0 ? 0 : length, end);
  for (let i = 0; i < channels.paths.length; i++) {
    if (i === channel) continue;
    for (const a of [0, channels.lengths[i]]) {
      channels.pointAt(i, a, other);
      if (Math.hypot(other.x - end.x, other.z - end.z) < SAME)
        return [i, a ? a - over : over];
    }
  }
  return [channel, along];
}

/**
 * The two ends of a pipe: out along the ditch to where the ground has come down to the water. None where the ditch is
 * not filled (a bridge's opening) or the fill runs on (another road beside it).
 */
export function ditchPipeEnds(
  pipe: DitchPipe,
  channels: PathNetwork,
  ground: (x: number, z: number) => number,
  waterAt: (channel: number, along: number) => number,
): DitchPipeEnd[] {
  const at = (s: number, out: { x: number; z: number }) =>
    channels.pointAt(...follow(channels, pipe.channel, pipe.along + s), out);
  const water = (s: number): number =>
    waterAt(...follow(channels, pipe.channel, pipe.along + s));
  /** The ditch's line `s` m along from the crossing, and its direction there. */
  const line = (s: number) => {
    const p = { x: 0, z: 0 };
    const q = { x: 0, z: 0 };
    at(s - 0.5, q);
    at(s + 0.5, p);
    const l = Math.hypot(p.x - q.x, p.z - q.z) || 1;
    at(s, q);
    return { x: q.x, z: q.z, tx: (p.x - q.x) / l, tz: (p.z - q.z) / l };
  };
  if (ground(pipe.x, pipe.z) < water(0) + pipe.radius) return [];
  const filled = (s: number): boolean => {
    const p = line(s);
    const w = pipe.radius * ACROSS;
    const down = water(s) - UNDER;
    return [-w, 0, w].some(
      (t) => ground(p.x + p.tz * t, p.z - p.tx * t) > down,
    );
  };
  const ends: DitchPipeEnd[] = [];
  for (const side of [-1, 1]) {
    let s = pipe.half + pipe.walks;
    while (s < REACH && filled(side * s)) s += STEP;
    if (s >= REACH) continue;
    const out = side * (s + CLEAR + OUT);
    const { x, z, tx, tz } = line(out);
    ends.push({
      x,
      z,
      dx: tx * side,
      dz: tz * side,
      depth: OUT,
      water: water(out),
    });
  }
  return ends;
}

/** The pipe's inside bottom over a ditch bed at `bed` (m). */
export const ditchPipeInvert = (bed: number): number => bed - SUNK;
