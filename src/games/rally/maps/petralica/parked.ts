import type { TerrainSampler } from '../../world/heightfield';

/**
 * How something on wheels stands on the ground (`rotY` = its nose): height, nose and roll from the ground under its four
 * wheels. `over` = the paving's thickness over the land there; `axles` / `track` = between its wheels (m).
 */
export function standing(
  ground: TerrainSampler,
  x: number,
  z: number,
  rotY: number,
  { over = 0, axles = 2.6, track = 1.5 } = {},
): { y: number; tiltX: number; tiltZ: number } {
  const [c, s] = [Math.cos(rotY), Math.sin(rotY)];
  const at = (front: number, side: number) => {
    const [dx, dz] = [(front * axles) / 2, (side * track) / 2];
    return ground.height(x + dx * c + dz * s, z - dx * s + dz * c) + over;
  };
  const [fl, fr, rl, rr] = [at(1, -1), at(1, 1), at(-1, -1), at(-1, 1)];
  return {
    y: (fl + fr + rl + rr) / 4,
    tiltX: Math.atan2((fl + rl - fr - rr) / 2, track),
    tiltZ: Math.atan2((fl + fr - rl - rr) / 2, axles),
  };
}
