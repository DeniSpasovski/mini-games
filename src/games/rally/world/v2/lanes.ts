import type { PropTrack, RoadRole } from './props';

/**
 * Roads 2.5: lanes along the curve. A road is one curve whose lane count can change along it (`PropTrack` lanes: a
 * turn lane before a junction, a climbing lane, a carriageway dropping from three lanes to two). The road is not cut
 * in two for that: its reference line runs on, the pavement widens on the side the lane is added and narrows where it
 * ends, and the lines are those of the lanes there. This module works that out from the track alone:
 *
 *   run    = a stretch with one lane count
 *   extra  = how much wider than the way's own cross-section the lanes are on each side at s, with a taper where the
 *            count changes: the taper lies in the wider run (the narrow run keeps its width up to the change), its
 *            length by the road's role (a parkway drops a lane over a long run-out, a street opens a turn lane short)
 *   lines  = the lane boundaries of each run. A boundary never moves sideways, so a line is one lateral over a stretch;
 *            it is painted only where the lane outside it has most of its width (a new lane's line starts near the
 *            end of its taper), and runs on unbroken through every run that has that boundary.
 *
 * Laterals are metres from the reference line, + = left of the way's direction, as everywhere in the engine: a two-way
 * road has its oncoming lanes left of the line and its own right of it; a one-way road's first lanes are centred on
 * it and it gains lanes on its `grow` side.
 *
 * Pure data (node tests import it).
 */

/** The lanes a way's own cross-section was built with (`Section.lanesF` / `lanesB`, `Way.oneway`). */
export interface LaneBase {
  lanes: [number, number];
  oneway: boolean;
  laneW: number;
}

export interface LaneRun {
  from: number;
  to: number;
  /** Lanes [with, against] the way's direction. */
  lanes: [number, number];
  /** The lanes' outer edges [left, right] from the reference line (m, both positive), at full width. */
  half: [number, number];
}

export interface LaneLine {
  /** Lateral of the boundary (m, + left). */
  t: number;
  from: number;
  to: number;
  /** `centre`: between the two directions of a two-way road. */
  kind: 'lane' | 'centre';
}

export interface LaneProfile {
  runs: LaneRun[];
  /** The lanes' outer edges [left, right] at s (m from the reference line, both positive), tapers included. */
  half(s: number): [number, number];
  /** ... less the base cross-section's: what the pavement gains [left, right] at s (negative: it narrows). */
  extra(s: number): [number, number];
  lines: LaneLine[];
}

export interface LaneRule {
  /** Metres of taper per metre of widening, by role. */
  taper: Readonly<Record<RoadRole, number>>;
  /** A taper takes at most this share of the run it lies in. */
  share: number;
  /** A line is painted where the lane outside it has at least this share of its width. */
  room: number;
  /** A one-way road gains its lanes on this side (0 left, 1 right) unless told otherwise. */
  grow: 0 | 1;
}

export const LANE_RULE: LaneRule = {
  taper: {
    primary: 15,
    ramp: 15,
    secondary: 10,
    street: 6,
    service: 4,
    track: 4,
    trail: 4,
  },
  share: 0.5,
  room: 0.75,
  grow: 1,
};

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** The lanes' outer edges [left, right] of `lanes` on a road built as `base` (m from the reference line). */
function halfOf(
  lanes: [number, number],
  base: LaneBase,
  grow: 0 | 1,
): [number, number] {
  const lw = base.laneW;
  if (base.oneway || base.lanes[1] === 0) {
    // (centred on the line at its own count; a lane more or less on the `grow` side)
    const n0 = base.lanes[0];
    const more = (lanes[0] + lanes[1] - n0) * lw;
    const h = (n0 * lw) / 2;
    return grow === 0 ? [h + more, h] : [h, h + more];
  }
  return [lanes[1] * lw, lanes[0] * lw];
}

/** The lane boundaries inside the lanes of a run (not its edges): lateral and kind. */
function boundaries(
  lanes: [number, number],
  base: LaneBase,
  half: [number, number],
): { t: number; kind: LaneLine['kind'] }[] {
  const lw = base.laneW;
  const out: { t: number; kind: LaneLine['kind'] }[] = [];
  if (base.oneway || base.lanes[1] === 0) {
    const n = lanes[0] + lanes[1];
    for (let j = 1; j < n; j++) out.push({ t: half[0] - j * lw, kind: 'lane' });
    return out;
  }
  for (let j = lanes[1] - 1; j >= 1; j--) out.push({ t: j * lw, kind: 'lane' });
  if (lanes[0] > 0 && lanes[1] > 0) out.push({ t: 0, kind: 'centre' });
  for (let j = 1; j < lanes[0]; j++) out.push({ t: -j * lw, kind: 'lane' });
  return out;
}

/**
 * The lanes of a way along its curve, from its property track; undefined where the lane count never changes (the way's
 * one cross-section says it all). `grow`: the side a one-way road gains lanes on in the run at s (default the rule's).
 */
export function laneProfile(
  track: PropTrack,
  base: LaneBase,
  rule: LaneRule = LANE_RULE,
  grow: (s: number) => 0 | 1 = () => rule.grow,
): LaneProfile | undefined {
  // runs of one lane count (the track's pieces differ in other things too)
  const runs: LaneRun[] = [];
  const roles: RoadRole[] = [];
  for (const sp of track.spans) {
    const last = runs[runs.length - 1];
    const l = sp.props.lanes;
    if (last && last.lanes[0] === l[0] && last.lanes[1] === l[1]) {
      last.to = sp.to;
      continue;
    }
    runs.push({
      from: sp.from,
      to: sp.to,
      lanes: [l[0], l[1]],
      half: halfOf(l, base, grow((sp.from + sp.to) / 2)),
    });
    roles.push(sp.props.role);
  }
  if (runs.length < 2) return undefined;
  const base0 = halfOf(base.lanes, base, rule.grow);
  // the taper at each joint (between run k and k + 1) per side: its length, lying in the wider of the two runs
  const taper = (k: number, side: 0 | 1): number => {
    const a = runs[k];
    const b = runs[k + 1];
    const d = Math.abs(b.half[side] - a.half[side]);
    if (d < 1e-6) return 0;
    const wide = b.half[side] > a.half[side] ? b : a;
    const per = Math.max(rule.taper[roles[k]], rule.taper[roles[k + 1]]);
    return Math.min(per * d, (wide.to - wide.from) * rule.share);
  };
  const runAt = (s: number): number => {
    let k = runs.length - 1;
    while (k > 0 && runs[k].from > s + 1e-9) k--;
    return k;
  };
  const half = (s: number): [number, number] => {
    const k = runAt(s);
    const r = runs[k];
    const out: [number, number] = [r.half[0], r.half[1]];
    for (const side of [0, 1] as const) {
      // (narrower before it: opening over the taper from its start; narrower after it: closing into its end)
      const p = runs[k - 1];
      if (p && p.half[side] < r.half[side]) {
        const T = taper(k - 1, side);
        if (s < r.from + T)
          out[side] =
            p.half[side] +
            (r.half[side] - p.half[side]) * smooth((s - r.from) / T);
      }
      const q = runs[k + 1];
      if (q && q.half[side] < r.half[side]) {
        const T = taper(k, side);
        if (s > r.to - T)
          out[side] = Math.min(
            out[side],
            q.half[side] +
              (r.half[side] - q.half[side]) * smooth((r.to - s) / T),
          );
      }
    }
    return out;
  };
  // lines: each run's boundaries where the lane outside has room, one line through the runs that share a boundary
  const lines: LaneLine[] = [];
  const STEP = 0.5;
  const open = new Map<string, LaneLine>();
  for (const r of runs) {
    const seen = new Set<string>();
    for (const b of boundaries(r.lanes, base, r.half)) {
      const key = `${b.kind}:${b.t.toFixed(3)}`;
      seen.add(key);
      const room = (s: number): boolean => {
        if (b.kind === 'centre') return true;
        const h = half(s);
        // (the lane outside the line, on the line's own side of the road - for a one-way road's centred lanes the side
        // towards the nearer edge)
        const out = b.t >= 0 ? h[0] - b.t : h[1] + b.t;
        const inn = b.t >= 0 ? h[1] + b.t : h[0] - b.t;
        return Math.min(out, inn) >= rule.room * base.laneW - 1e-6;
      };
      let cur = open.get(key);
      // (carried on from the run before only if it reached this run's start)
      if (cur && cur.to < r.from - 1e-6) cur = undefined;
      for (let s = r.from; s < r.to - 1e-9; s += STEP) {
        const e = Math.min(r.to, s + STEP);
        if (room((s + e) / 2)) {
          if (cur && Math.abs(cur.to - s) < 1e-6) cur.to = e;
          else {
            cur = { t: b.t, from: s, to: e, kind: b.kind };
            lines.push(cur);
          }
        }
      }
      if (cur) open.set(key, cur);
    }
    for (const key of open.keys()) if (!seen.has(key)) open.delete(key);
  }
  return {
    runs,
    half,
    extra: (s) => {
      const h = half(s);
      return [h[0] - base0[0], h[1] - base0[1]];
    },
    lines,
  };
}
