/**
 * Parts shared by the trees and plants of every map. The full mesh gets the soft, rounded version; the simple one
 * keeps plain boxes and cones (it is what casts the shadows).
 */
import { type BallOpts, type Mesher, PAL as C } from './kit';

/** Lighter tops of the greens, so crowns have a lit and a shaded side from any angle. */
export const LEAF_TOP = 0x8ed156;
export const LEAF_DARK_TOP = 0x5cab47;

/** The look of a tree or bush crown: clumps of leaves, lighter towards the top. */
export const leafy = (color: number, o: BallOpts = {}): BallOpts => ({
  top: color === C.leafDark ? LEAF_DARK_TOP : LEAF_TOP,
  leaves: 0.14,
  ...o,
});

/** A trunk about `w` thick and `h` high, flaring at the root. */
export function trunk(
  m: Mesher,
  w: number,
  h: number,
  color: number,
  taper = 1,
  x = 0,
  z = 0,
): void {
  if (m.lod === 0)
    m.lathe(
      x,
      0,
      z,
      [
        [w * 0.8, 0],
        [w * 0.56, h * 0.08],
        [w * 0.5 * (0.5 + taper / 2), h * 0.55],
        [w * 0.5 * taper, h],
      ],
      color,
      { seg: 8, surf: 'wood' },
    );
  else m.box(x, 0, z, w, h, w, color, { taper });
}

/** One tier of a pine: a cone of radius `r` with a rounded, drooping rim. */
export function pineTier(
  m: Mesher,
  y0: number,
  h: number,
  r: number,
  color: number,
): void {
  if (m.lod === 0)
    m.lathe(
      0,
      y0,
      0,
      [
        [r * 0.3, h * 0.12],
        [r * 0.93, 0],
        [r, h * 0.07],
        [r * 0.9, h * 0.17],
        [r * 0.45, h * 0.6],
        [0.12, h],
      ],
      color,
      { seg: 12 },
    );
  else m.cyl(0, y0, 0, r, 0.12, h, 8, color);
}
