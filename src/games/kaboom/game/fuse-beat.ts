/**
 * The fuse tick on the band's clock (SOUND-DIRECTION.md -> Fuse): one tick voice for every burning TNT, on the sixteenth grid.
 * DOM-free.
 */

/** 120 BPM (`BEAT` in scripts/kaboom/bake-sfx.py): a bar is the 2 s fuse. */
export const BEAT_S = 0.5;
export const SIXTEENTH_S = BEAT_S / 4;

/** Sixteenths between two ticks of a fuse with `left` seconds to go: beats, then eighths, then sixteenths. */
export const tickEvery = (left: number): 1 | 2 | 4 =>
  left > 1 ? 4 : left > 0.5 ? 2 : 1;

/** How much a TNT matters to the ear, 0..1: near the player (`dist` in cells) and about to blow. */
export const fuseWeight = (left: number, dist: number): number =>
  Math.min(1, Math.max(0.4, 1.2 - 0.6 * left)) / (1 + (dist / 4) ** 2);
