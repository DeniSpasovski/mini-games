import { Vector3 } from 'three';
import { urlParam } from '../../engine/url-param';

/** `?treelook=0`: the leaves as they were before these values. */
const off = urlParam('treelook') === '0';
const value = (tuned: number, plain: number) => ({
  value: off ? plain : tuned,
});

/**
 * How the WebGPU trees' leaves are coloured, matched on photos and onboard video of the stages in summer: the tone curve
 * and the map's grade push dark greens far past what a camera shows. Only green changes, in the leaf's own shader (no
 * extra pass). Read every frame: a value changed from the console (`__treeLook`, dev builds) shows at once.
 * The other plants have `V2.plants` (engine/environment.ts).
 */
export const treeLook = {
  /** A leaf's brightness (after exposure) where it stops counting as shaded and where it is fully sunlit. */
  sunFrom: value(0.025, 0.025),
  sunTo: value(0.22, 0.3),
  /** Saturation left to a leaf in shade and in full sun. */
  satShade: value(0.55, 1),
  satSun: value(1, 1),
  /** Red and blue of a leaf against its green, in shade (the sky lights it: bluer) and in sun (warmer). */
  redShade: value(1, 1),
  redSun: value(1.04, 1),
  blueShade: value(1.1, 1),
  blueSun: value(1, 1),
  /** Light on a shaded leaf. */
  shade: value(1.2, 1),
  /** Light through the leaves against the sun, and their shine. */
  through: value(0.7, 0.45),
  shine: value(0.01, 0.01),
  /** The needles' colour: their drawn and photographed atlases are bluer than a leaf, and went grey-teal. */
  needle: { value: new Vector3(...(off ? [1, 1, 1] : [1.05, 1, 0.55])) },
};

if (import.meta.env.DEV)
  (globalThis as { __treeLook?: unknown }).__treeLook = treeLook;
