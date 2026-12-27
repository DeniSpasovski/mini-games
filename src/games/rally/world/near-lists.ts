/**
 * Shorter lists for a "nearest of these segments" search: a coarse grid lists every segment that may count anywhere in its
 * cell, most of them further from a given point than one right beside it. Here each small cell inside keeps only those that
 * can be the answer at some point of it, picked by their distance from its middle (no point of the cell is further from
 * there than `half`), so a search over the short list finds exactly what one over the long list does.
 */
export class NearLists {
  /** By cell: its short list, or undefined after a first visit (one point there does not pay for the list). */
  private readonly lists = new Map<number, Int32Array | undefined>();
  private key = 0;
  /** No point of a cell is further from its middle than this (m, a hair more for the rounding). */
  readonly half: number;

  /** `cell` (m) divides the coarse grid's; `pick` = the ids of `list` to keep for the cell round (x, z), in their order. */
  constructor(
    private readonly cell: number,
    private readonly pick: (
      list: ArrayLike<number>,
      x: number,
      z: number,
      half: number,
    ) => number[],
  ) {
    this.half = cell * Math.SQRT1_2 + 1e-6;
  }

  /** The short list at (x, z), if its cell has one; else ask `learn` with the coarse one. */
  at(x: number, z: number): Int32Array | undefined {
    const c = this.cell;
    this.key =
      ((Math.floor(x / c) + 16384) << 15) | (Math.floor(z / c) + 16384);
    return this.lists.get(this.key);
  }

  /** After `at` found none: this visit's list, made short from the cell's second visit on. */
  learn(list: readonly number[]): ArrayLike<number> {
    const { lists, key, cell } = this;
    if (lists.size >= CELLS) lists.clear();
    if (!lists.has(key)) {
      lists.set(key, undefined);
      return list;
    }
    const x = ((key >> 15) - 16384 + 0.5) * cell;
    const z = ((key & 32767) - 16384 + 0.5) * cell;
    const short = Int32Array.from(this.pick(list, x, z, this.half));
    lists.set(key, short);
    return short;
  }

  clear(): void {
    this.lists.clear();
  }
}
/** Cells remembered before they start over (a drive comes back to few). */
const CELLS = 32768;

/** Distance from (x, z) to the segment from (ax, az) along (ex, ez) (m). */
export function segmentDistance(
  ax: number,
  az: number,
  ex: number,
  ez: number,
  x: number,
  z: number,
): number {
  const l2 = ex * ex + ez * ez || 1e-9;
  const f = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / l2));
  return Math.hypot(ax + ex * f - x, az + ez * f - z);
}
