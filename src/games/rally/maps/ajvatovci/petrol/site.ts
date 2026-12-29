import { type Site, toLocal } from '../hilltop/site';

/**
 * The petrol station between Ilinden's frontage street and the A2, west of the village (aerial photos, street-level
 * photos): a forecourt the slip lane off the motorway runs into, a square canopy over two pump islands, the white
 * kiosk north of it and a small shed. World metres (+X east, +Z south).
 */
export const PETROL: Site = { x: -3805.8, z: 911, yaw: -0.258 };

/** The paved forecourt (x, z): under the lanes that run in at its east and west ends. */
export const FORECOURT: [number, number][] = [
  [-3831.4, 898.3],
  [-3817.3, 895.8],
  [-3815.1, 902],
  [-3800.3, 899.8],
  [-3789.9, 899.8],
  [-3761.1, 895],
  [-3755.9, 899.8],
  [-3757.4, 905],
  [-3777.4, 909.4],
  [-3792.2, 914.6],
  [-3814.4, 921.3],
  [-3842.5, 925.7],
  [-3855, 923.5],
];

/** Local rectangles [x0, x1, z0, z1]: x along the canopy, +z toward the motorway. */
export const CANOPY = [-8.3, 8.3, -8, 8] as const;
export const KIOSK = [-6.3, 6.4, -15, -9.3] as const;
export const SHED = [9, 12.2, -6.2, 2] as const;
/** The pump islands' centre lines (local z), their columns (local x). */
export const ISLANDS = [-3.4, 3.4];
export const COLUMNS = [-3.6, 3.6];

/** Inside the forecourt, or `m` m from its edge. */
export function onForecourt(x: number, z: number, m = 0): boolean {
  let inside = false;
  let near = Infinity;
  for (let i = 0, j = FORECOURT.length - 1; i < FORECOURT.length; j = i++) {
    const [ax, az] = FORECOURT[i];
    const [bx, bz] = FORECOURT[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
      inside = !inside;
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)),
    );
    near = Math.min(near, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return inside || near < m;
}

/** Whether (x, z) lies in one of the station's buildings or under its canopy, grown by `m`. */
export function onBuilt(x: number, z: number, m = 0): boolean {
  const [lx, lz] = toLocal(PETROL, x, z);
  return [CANOPY, KIOSK, SHED].some(
    ([x0, x1, z0, z1]) =>
      lx > x0 - m && lx < x1 + m && lz > z0 - m && lz < z1 + m,
  );
}
