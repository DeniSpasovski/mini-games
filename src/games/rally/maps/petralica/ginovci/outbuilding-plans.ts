import type { BuildingDef } from '../../shared/types';
import { streetAt } from './layout';

/**
 * The small old buildings right at the street's edge, where the fence stops at their walls: a shop, a garage, sheds, the
 * timber barn. Laid out by eye from street-level photos. Pure: no three.js (outbuildings.ts builds them).
 */

export type OutbuildingKind =
  'shop' | 'garage' | 'shed' | 'leanTo' | 'barn' | 'corner';

export interface Outbuilding {
  as: OutbuildingKind;
  /** +1 = left of the stage. */
  side: 1 | -1;
  /** Metres along the stage. */
  from: number;
  to: number;
  /** Its wall to the road, m off the middle line, and how far it runs back from there. */
  near: number;
  deep: number;
  /** Walls at their lowest eave, the roof's top (m). */
  h: number;
  top: number;
}

/** By the first 230 m (built with ginovci/). */
export const OUTBUILDINGS: Outbuilding[] = [
  {
    as: 'shop',
    side: 1,
    from: 121.5,
    to: 130,
    near: 5.4,
    deep: 7.2,
    h: 2.9,
    top: 4.1,
  },
  {
    as: 'garage',
    side: 1,
    from: 143,
    to: 149.4,
    near: 5.5,
    deep: 3.9,
    h: 2.2,
    top: 2.95,
  },
  {
    as: 'shed',
    side: -1,
    from: 132.6,
    to: 139.6,
    near: 5.8,
    deep: 3.4,
    h: 1.9,
    top: 2.35,
  },
];

/** The timber barn and the long lean-to beside it, on the right (built with valley/). */
export const BARN: Outbuilding[] = [
  {
    as: 'leanTo',
    side: -1,
    from: 335.5,
    to: 346,
    near: 4.85,
    deep: 4,
    h: 2.4,
    top: 3.15,
  },
  {
    as: 'barn',
    side: -1,
    from: 346,
    to: 351.2,
    near: 4.85,
    deep: 6.2,
    h: 3.3,
    top: 5.9,
  },
];

/** The green corner shop on the right, its terrace up to the road (built with valley/). */
export const CORNER_SHOP: Outbuilding[] = [
  {
    as: 'corner',
    side: -1,
    from: 654.1,
    to: 666.5,
    near: 4.9,
    deep: 9.6,
    h: 2.75,
    top: 4.35,
  },
];

const middle = ({ side, from, to, near, deep }: Outbuilding) =>
  streetAt((from + to) / 2, side * (near + deep / 2));

/** Its plan as a building: `w` along the stage, `d` back from it. */
export function planOf(o: Outbuilding): BuildingDef {
  const p = middle(o);
  return {
    id: 0,
    x: p.x,
    z: p.z,
    w: o.to - o.from,
    d: o.deep,
    angle: Math.atan2(p.tz, p.tx),
    h: o.h,
    floors: 1,
    type: 'house',
    source: 'manual',
    along: 0,
  };
}

/** Each one's plan. */
export const PLANS = new Map(
  [...OUTBUILDINGS, ...BARN, ...CORNER_SHOP].map(
    (o) => [o, planOf(o)] as const,
  ),
);

/** Is (x, z) within `m` of one of them? */
export const inOutbuilding = (
  list: Outbuilding[],
  x: number,
  z: number,
  m: number,
): boolean =>
  list.some((o) => {
    const b = PLANS.get(o)!;
    const [dx, dz] = [x - b.x, z - b.z];
    const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
    return (
      Math.abs(dx * c + dz * s) < b.w / 2 + m &&
      Math.abs(dz * c - dx * s) < b.d / 2 + m
    );
  });
