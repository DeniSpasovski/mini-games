import { Color, Vector3 } from 'three';

/**
 * TRIAL, off by default: `?beam=march` works the headlights' light in rain and fog out along every line of sight
 * (engine/gpu/post-real.ts), in place of the two cones of game/headlights.ts.
 */
export const MARCHED_BEAM =
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).get('beam') === 'march';

/** The lit air, as the car's headlights set it every frame. */
export const beamAir = {
  /** 0 = nothing to see (clear air, lights off). */
  gain: 0,
  /** Between the lamps' middle axis and the edge of the low beam, across (tangent). */
  across: 0.4,
  lamps: [new Vector3(), new Vector3()] as const,
  /** Along the beam and to the car's side (world, unit). */
  ahead: new Vector3(0, 0, 1),
  side: new Vector3(1, 0, 0),
  color: new Color(1, 1, 1),
};
