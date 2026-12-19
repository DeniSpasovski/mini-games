import type { ChicaneDef, PropPlacement } from './types';

/**
 * Race-day tyre chicanes (`RoadDef.chicanes`): each wall is two rows of tyre stacks from one road edge across past the
 * centre line, the next wall from the other edge `gap` m on, so the cars weave through at low speed. The props are solid
 * (`tyre_stack` colliders); `chicaneLine` gives the autopilot its line through them.
 */

/** Diameter of one stack (m; the catalog collider's radius is 0.36). */
const STACK = 0.74;
const DEFAULT_GAP = 24;

const wallsOf = (c: ChicaneDef) => c.walls ?? 2;
const gapOf = (c: ChicaneDef) => c.gap ?? DEFAULT_GAP;

/** The tyre stacks of every chicane, for `MapDef.props` (`half` = the road's half width, m). */
export function chicaneProps(
  chicanes: ChicaneDef[],
  half: number,
): PropPlacement[] {
  const out: PropPlacement[] = [];
  for (const c of chicanes) {
    const reach = c.reach ?? half;
    const n = Math.max(1, Math.round(reach / STACK));
    for (let w = 0; w < wallsOf(c); w++) {
      const side = (w % 2 === 0 ? c.first : -c.first) as 1 | -1;
      const along = c.at + w * gapOf(c);
      for (let row = 0; row < 2; row++)
        for (let i = 0; i < n; i++)
          out.push({
            asset: 'tyre_stack',
            along: along + row * STACK,
            lateral: side * (half - STACK / 2 - i * STACK + 0.1),
            rotY: (i * 47 + row * 113 + w * 29) % 360,
            // (the tallest stacks: 3 and 4 tyres)
            variant: 1 + ((i + row + w) % 2),
          });
    }
  }
  return out;
}

/** First and last station of a chicane's walls (m). */
export const chicaneSpan = (c: ChicaneDef): [number, number] => [
  c.at,
  c.at + (wallsOf(c) - 1) * gapOf(c) + STACK,
];

/** How far before / after the walls the line starts to move over (m). */
const LEAD = 26;

const ease = (t: number) =>
  0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));

/**
 * The autopilot's lateral target through the chicanes at station `along` (m, + = left): beside each wall the car runs
 * in the open half (`off` m from the centre), between walls it crosses over, before the first and after the last it
 * eases from / back to the centre. 0 away from every chicane.
 */
export function chicaneLine(
  chicanes: ChicaneDef[] | undefined,
  along: number,
  off = 1.65,
): number {
  if (!chicanes) return 0;
  for (const c of chicanes) {
    const n = wallsOf(c);
    const g = gapOf(c);
    const [a, b] = chicaneSpan(c);
    if (along < a - LEAD || along > b + LEAD) continue;
    // the open side at wall w is the side opposite the wall
    const open = (w: number) => -(w % 2 === 0 ? c.first : -c.first) * off;
    if (along < a) return open(0) * ease((along - (a - LEAD)) / (LEAD - 4));
    if (along > b)
      return open(n - 1) * (1 - ease((along - b - 2) / (LEAD - 4)));
    const w = Math.min(n - 1, Math.floor((along - a) / g));
    const t = (along - a - w * g) / g;
    if (w >= n - 1) return open(n - 1);
    // hold the open side past the wall, then cross over before the next one
    return open(w) + (open(w + 1) - open(w)) * ease((t - 0.12) / 0.7);
  }
  return 0;
}

/** Speed through a chicane (m/s: 40 km/h). */
export const CHICANE_SPEED = 11;

/** Metres from `along` to the next chicane's lead-in start ahead (Infinity if none), 0 inside one. */
export function chicaneAhead(
  chicanes: ChicaneDef[] | undefined,
  along: number,
): number {
  let best = Infinity;
  for (const c of chicanes ?? []) {
    const [a, b] = chicaneSpan(c);
    if (along >= a - LEAD / 2 && along <= b + 4) return 0;
    if (a - LEAD / 2 > along) best = Math.min(best, a - LEAD / 2 - along);
  }
  return best;
}
