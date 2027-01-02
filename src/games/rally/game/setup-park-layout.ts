/**
 * The setup screen's service park, as data (no three.js, no DOM): where the crew, the kit and the trucks stand round
 * the car, and where the camera goes for each thing being changed. The car is at the origin on its wheels, nose +Z,
 * its left side +X: the side every camera looks from, so nobody stands between it and the part in the shot.
 * `setup-park.ts` builds it, `showroom.ts` moves the camera.
 */
import { TEAM_COUNT, TEAMS } from '../assets/builders/teams';
import type { CarPhysicsDef } from '../physics/types';

/** What the camera looks at: the whole park, or the part being changed. */
export type SetupShot = 'park' | 'tyres' | 'susp' | 'gear';

export interface ParkItem {
  asset: string;
  variant: number;
  x: number;
  z: number;
  /** Yaw (rad). People and most props face +Z, vehicles +X. */
  rotY: number;
  /** On the camera's side of the car: steps out of the way for the shots that look at the whole flank. */
  near?: boolean;
  /** There only while the gearing is being changed. */
  gearOnly?: boolean;
  /** A `tyre_stack` of the car's own wheels: on the stage's recommended tyre, or on the one closest to it. */
  spares?: 'recommended' | 'nearby';
  /** Carries one of the car's own wheels. */
  carries?: boolean;
}

/** Whether `item` is in the picture while the camera is on `shot`. */
export function shownIn(item: ParkItem, shot: SetupShot): boolean {
  if (item.gearOnly) return shot === 'gear';
  return !item.near || shot === 'park' || shot === 'tyres';
}

/**
 * Whether `item` is one of the park rather than a mechanic at the car: it keeps clear of the car, and may be left out
 * while the camera is on top of it (`inTheWay`).
 */
export function givesWay(item: ParkItem): boolean {
  return item.asset !== 'mechanic';
}

/** The ground a thing stands on: its middle, half sizes along its own X and Z (m) and its yaw (rad). */
export interface Footprint {
  x: number;
  z: number;
  hx: number;
  hz: number;
  rotY: number;
}

/** The ground under `item`, whose model fills `box`. */
export function footprint(
  item: ParkItem,
  box: { min: { x: number; z: number }; max: { x: number; z: number } },
): Footprint {
  const mx = (box.min.x + box.max.x) / 2;
  const mz = (box.min.z + box.max.z) / 2;
  const cos = Math.cos(item.rotY);
  const sin = Math.sin(item.rotY);
  return {
    x: item.x + mx * cos + mz * sin,
    z: item.z - mx * sin + mz * cos,
    hx: (box.max.x - box.min.x) / 2,
    hz: (box.max.z - box.min.z) / 2,
    rotY: item.rotY,
  };
}

/** Nothing stands this close to the lens (m). */
const LENS = 1.2;
/** Nothing is seen through these: left out while they stand between the camera and the car. */
const SOLID = new Set(['service_truck', 'service_van', 'service_semi']);

/**
 * Whether `item`, standing on `foot`, is left out for a camera over (cx, cz). The park stays where it is however the
 * player turns the view, and all of it is there except what stands right at the lens and a truck or van between the
 * camera and the car.
 */
export function inTheWay(
  item: ParkItem,
  foot: Footprint,
  cx: number,
  cz: number,
  car: CarSize,
): boolean {
  if (!givesWay(item)) return false;
  const cos = Math.cos(foot.rotY);
  const sin = Math.sin(foot.rotY);
  /** A point of the ground in the thing's own frame. */
  const local = (x: number, z: number): [number, number] => [
    (x - foot.x) * cos - (z - foot.z) * sin,
    (x - foot.x) * sin + (z - foot.z) * cos,
  ];
  const [ax, az] = local(cx, cz);
  const off = Math.hypot(
    Math.max(0, Math.abs(ax) - foot.hx),
    Math.max(0, Math.abs(az) - foot.hz),
  );
  if (off < LENS) return true;
  if (!SOLID.has(item.asset)) return false;
  /** Whether the line from the camera to (x, z) on the car crosses the footprint. */
  const crosses = (x: number, z: number): boolean => {
    const [bx, bz] = local(x, z);
    let t0 = 0;
    let t1 = 1;
    for (const [a, d, h] of [
      [ax, bx - ax, foot.hx],
      [az, bz - az, foot.hz],
    ]) {
      if (Math.abs(d) < 1e-9) {
        if (Math.abs(a) > h) return false;
        continue;
      }
      const u = (-h - a) / d;
      const v = (h - a) / d;
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    return t0 <= t1;
  };
  const w = car.halfWidth;
  const l = car.halfLength;
  return [
    [0, 0],
    [w, l],
    [-w, l],
    [w, -l],
    [-w, -l],
    [w, 0],
    [-w, 0],
  ].some(([x, z]) => crosses(x, z));
}

export interface CarSize {
  /** Half the body length / width (m). */
  halfLength: number;
  halfWidth: number;
  frontZ: number;
  rearZ: number;
  /** Half the front track (m): where the wheel is from the centre line. */
  halfTrack: number;
  wheelRadius: number;
  /** Rear / mid engined (the weight sits towards the back): the gearbox is worked on under the tail, not the nose. */
  rearGearbox: boolean;
}

export function carSize(p: CarPhysicsDef): CarSize {
  return {
    halfLength: p.length / 2,
    halfWidth: p.width / 2,
    frontZ: p.front.z,
    rearZ: p.rear.z,
    halfTrack: p.front.track / 2,
    wheelRadius: p.wheelRadius,
    // (`z` is from the centre of mass: nearer the rear axle = the mass is at the back)
    rearGearbox: p.front.z > -p.rear.z,
  };
}

const rgb = (hex: string): number[] =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The team whose overalls are nearest the car's paint. */
export function teamForPaint(base: string): number {
  const [r, g, b] = rgb(base);
  let best = 0;
  let bd = Infinity;
  TEAMS.forEach((t, i) => {
    const [tr, tg, tb] = rgb(t.base);
    const d = (r - tr) ** 2 + (g - tg) ** 2 + (b - tb) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

/** Yaw that turns a +Z facing figure at (x, z) towards (tx, tz). */
const face = (x: number, z: number, tx: number, tz: number): number =>
  Math.atan2(tx - x, tz - z);

/** How far a mechanic's middle is from the body side: hands on the wheel, not in the air. */
export const REACH = 0.42;

/** How far a kneeling mechanic's back foot reaches behind their middle. */
const HEEL = 0.65;

/** Where the back foot of the kneeling figure `it` is. */
export const heel = (it: ParkItem): [number, number] => [
  it.x - Math.sin(it.rotY) * HEEL,
  it.z - Math.cos(it.rotY) * HEEL,
];

/** The crew, their kit and the park around them. */
export function parkLayout(car: CarSize, team: number): ParkItem[] {
  const { halfLength: L, halfWidth: W, frontZ: fz, rearZ: rz } = car;
  const hub = car.halfTrack;
  const q = Math.PI / 2;
  const items: ParkItem[] = [];
  const put = (
    asset: string,
    variant: number,
    x: number,
    z: number,
    rotY = 0,
  ) => items.push({ asset, variant, x, z, rotY });
  const at = (
    asset: string,
    variant: number,
    x: number,
    z: number,
    tx: number,
    tz: number,
  ) => put(asset, variant, x, z, face(x, z, tx, tz));
  // Mechanics at the car (variant = team + pose: 0 on one knee leaning in low, 2 on one knee, 3 on their back). The one
  // at the near front wheel kneels behind it, so the camera on that wheel sees past them.
  const kneel = team + 2 * TEAM_COUNT;
  const kneelLow = team;
  at('mechanic', kneel, W + REACH, fz - 0.7, hub, fz);
  items[items.length - 1].near = true;
  at('mechanic', kneelLow, -(W + REACH), fz, -hub, fz);
  at('mechanic', kneel, -(W + REACH), rz, -hub, rz);
  // For the gearing the car goes higher and one slides under the end the gearbox is at, legs out.
  const end = car.rearGearbox ? -1 : 1;
  put(
    'mechanic',
    team + 3 * TEAM_COUNT,
    0.15,
    end * (L - 0.45),
    end > 0 ? 0 : Math.PI,
  );
  items[items.length - 1].gearOnly = true;
  // The rest of the team: a tyre carried in, the engineer with the laptop, the manager, the two drivers.
  at('crew', team, W + 0.75, rz - 1.0, hub, fz);
  Object.assign(items[items.length - 1], { near: true, carries: true });
  at('crew', team + TEAM_COUNT, -(W + 1.0), 0.15, 0, 0.15);
  at('crew', team + 2 * TEAM_COUNT, -(W + 1.4), -2.3, 0, 0);
  at('driver', team, -(W + 1.75), fz + 0.85, 0, 1.2);
  at('driver', team + TEAM_COUNT, -(W + 2.75), fz + 0.3, -0.5, 2);
  // Kit round the mat.
  const stack = (variant: number, x: number, z: number) => {
    put('tyre_stack', variant, x, z);
    return items[items.length - 1];
  };
  stack(0, -(W + 0.72), fz + 1.05).spares = 'nearby';
  stack(1, -(W + 1.1), -3.05).spares = 'nearby';
  Object.assign(stack(2, W + 0.95, rz - 2.1), {
    near: true,
    spares: 'recommended',
  });
  put('trolley_jack', 0, -0.9, L + 0.95, 2.4);
  put('tool_chest', 3, -(W + 1.95), fz + 0.1, q);
  put('jerrycan', 0, -(W + 2.0), -0.9, 0.2);
  put('jerrycan', 1, -(W + 2.05), -1.25, -0.3);
  put('generator', 0, -(W + 3.1), fz + 2.2, q);
  put('tripod_light', 0, -(W + 2.9), fz + 1.4, q);
  put('wheelie_bin', 0, -10.2, 6.4, 0.4);
  // The camera goes round 9.5 m from the car when the player turns the view: what stands out here keeps off that circle,
  // so nothing vanishes at the lens. Only the team's truck is on it.
  // Behind: the team's tent and truck.
  put('gazebo_long', team, -(W + 3.5), -0.5, q);
  put('table_chairs', 0, -(W + 3.9), -1.8);
  put('service_truck', team, -(W + 7.4), -1.5, q);
  put('feather_flag', team, -5.6, 5.2, q);
  put('feather_flag', team, -8.2, -9, q);
  put('feather_flag', team, 2.2, -13.6);
  // The rest of the park, far enough to sit in the blur.
  const other = (n: number) => (team + n) % TEAM_COUNT;
  put('service_van', team, -2.9, -12.9);
  put('gazebo', team, 4.2, -13);
  put('gazebo_long', other(3), -9, -14, q);
  put('service_truck', other(3), -14, -13, q);
  put('service_semi', other(5), -20, 4, q);
  put('service_truck', other(7), -4, -20);
  put('service_van', other(1), 8, -18, 0.4);
  put('gazebo', other(4), -16, 14);
  put('service_truck', other(9), -14, 18, q * 1.5);
  // The far side of the park, behind the camera's own view: seen when the player turns round.
  put('service_truck', other(11), 17, 1, q);
  put('gazebo_long', other(8), 10.5, 15.5, -q / 2);
  put('service_van', other(6), 4, 17, q);
  put('feather_flag', other(8), 7.2, 14);
  // Guests and a photographer at the edge.
  put('visitor', 5, 0.9, -11.9, 0.3);
  put('visitor', 14, 1.7, -12.2, -0.6);
  at('photographer', 0, 6.4, -11, 0, 0);
  // Out of reach of the car's corners and of the kneeling mechanics' back feet.
  const clear = Math.max(
    Math.hypot(L, W) + 0.35,
    ...items
      .filter((it) => !givesWay(it) && !it.gearOnly)
      .map((it) => Math.hypot(...heel(it)) + 0.45),
  );
  for (const it of items) {
    const r = Math.hypot(it.x, it.z);
    if (givesWay(it) && r < clear) {
      it.x *= clear / r;
      it.z *= clear / r;
    }
  }
  return items;
}

/** A camera: the point looked at, and where from (yaw round it from +Z towards +X, distance along the ground, height). */
export interface ShotPose {
  look: [number, number, number];
  yaw: number;
  dist: number;
  height: number;
  fov: number;
}

const pose = (
  look: [number, number, number],
  [dx, dz]: [number, number],
  height: number,
  fov: number,
): ShotPose => ({
  look,
  yaw: Math.atan2(dx, dz),
  dist: Math.hypot(dx, dz),
  height,
  fov,
});

export function setupShot(shot: SetupShot, car: CarSize): ShotPose {
  const { frontZ: fz, halfTrack: t, wheelRadius: r } = car;
  switch (shot) {
    case 'tyres':
      // Close on the near front wheel, left of the middle: the mechanic at it stays clear of the card.
      return pose(
        [t * 0.7 + 0.38, r * 1.6, fz * 0.75 - 0.5],
        [3.25, 2.55],
        r * 1.6 + 0.36,
        33,
      );
    case 'susp':
      // Low and nearly side on: the ride height against the wheels.
      return pose([0.2, 0.6, 0], [6.4, 1.9], 0.72, 31);
    case 'gear':
      // Low, at the end the gearbox is at: the legs of the mechanic under it. The tail comes out on the right of the
      // picture, where the card is: more from behind, to keep them clear of it.
      return car.rearGearbox
        ? pose([0.2, 0.5, -car.halfLength * 0.9], [3.8, -4.4], 1.15, 34)
        : pose([0.2, 0.5, car.halfLength * 0.6], [4.6, 3.6], 1.15, 34);
    default:
      return pose([-0.5, 0.55, -0.4], [7.2, 6.2], 1.75, 33);
  }
}

/** Where the camera of a pose stands. */
export function shotPosition(s: ShotPose): [number, number, number] {
  return [
    s.look[0] + Math.sin(s.yaw) * s.dist,
    s.height,
    s.look[2] + Math.cos(s.yaw) * s.dist,
  ];
}
