import { TREE_ROWS } from './layout';

/** Places a chunk's trees are put in at a time. */
export const PAGE = 64;
/** Numbers a place, and a page. */
const FLOATS = TREE_ROWS * 4;
const PAGE_FLOATS = PAGE * FLOATS;

/** Trees of a scatter chunk in the buffer. */
interface Block {
  pages: number[];
  /** Trees by variant slot, as pairs. */
  counts: [slot: number, n: number][];
}

/**
 * Who stands where in the `trees` buffer (layout.ts), and nothing of three: a chunk takes whole pages, so chunks come and
 * go without moving one another's trees. A page given up is free only after a compute pass has seen it empty
 * (`passed`): the next tree there would take over the last one's level and fade.
 */
export class TreePlaces {
  data: Float32Array;
  /** Trees of each variant. */
  readonly perVariant: Uint32Array;
  private readonly blocks = new Map<string, Block>();
  private free: number[] = [];
  private emptied: number[] = [];

  constructor(
    room: number,
    variants: number,
    /** Numbers of `data` that changed. */
    private readonly changed: (at: number, count: number) => void,
    /** More room is needed: calls `grow`. */
    private readonly full: () => void,
  ) {
    this.data = new Float32Array(room * FLOATS);
    this.perVariant = new Uint32Array(variants);
    this.addPages(0);
  }

  get room(): number {
    return this.data.length / FLOATS;
  }
  get freePages(): number {
    return this.free.length;
  }
  get trees(): number {
    return this.perVariant.reduce((a, n) => a + n, 0);
  }
  get keys(): IterableIterator<string> {
    return this.blocks.keys();
  }
  has(key: string): boolean {
    return this.blocks.has(key);
  }

  private addPages(from: number): void {
    for (let p = this.room / PAGE - 1; p >= from; p--) this.free.push(p);
  }

  /** Every tree keeps its place; `data` is a new array. */
  grow(room: number): void {
    const had = this.data;
    this.data = new Float32Array(room * FLOATS);
    this.data.set(had);
    this.addPages(had.length / PAGE_FLOATS);
  }

  /** Puts a chunk's trees in; `write` fills one tree's numbers and says its variant slot (-1: no tree). */
  put<T>(
    key: string,
    list: readonly T[],
    write: (tree: T, data: Float32Array, at: number) => number,
  ): boolean {
    const pages: number[] = [];
    const counts = new Map<number, number>();
    const row = new Float32Array(FLOATS);
    let at = 0;
    let left = 0;
    for (const tree of list) {
      const slot = write(tree, row, 0);
      if (slot < 0) continue;
      if (!left) {
        if (!this.free.length) this.full();
        const page = this.free.pop()!;
        pages.push(page);
        at = page * PAGE_FLOATS;
        left = PAGE;
        this.changed(at, PAGE_FLOATS);
      }
      this.data.set(row, at);
      at += FLOATS;
      left--;
      counts.set(slot, (counts.get(slot) ?? 0) + 1);
    }
    for (const [v, n] of counts) this.perVariant[v] += n;
    this.blocks.set(key, { pages, counts: [...counts] });
    return pages.length > 0;
  }

  /** Empties a chunk's pages. */
  take(key: string): boolean {
    const block = this.blocks.get(key);
    if (!block) return false;
    this.blocks.delete(key);
    for (const [v, n] of block.counts) this.perVariant[v] -= n;
    for (const page of block.pages) {
      const at = page * PAGE_FLOATS;
      this.data.fill(0, at, at + PAGE_FLOATS);
      this.changed(at, PAGE_FLOATS);
      this.emptied.push(page);
    }
    return block.pages.length > 0;
  }

  /** A compute pass has run over the places as they are. */
  passed(): void {
    this.free.push(...this.emptied.splice(0));
  }
}
