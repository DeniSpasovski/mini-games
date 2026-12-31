import { Vector3 } from 'three';
import { Bucket, Frame } from '../../maps/ajvatovci/start-row/build/kit';

/**
 * Map tool only (node, source maps on): which line of source made each thing. While `trace()` runs, every instance or
 * collider put on a list (`push`, `map`) and every triangle of the hand-built landmarks' kit keeps the stack that made it. Nothing in
 * the game is changed for it: the array and the kit are wrapped for the run.
 */

const made = new WeakMap<object, string>();

/** Files that only pass things on: never the line to look at. */
const HELPERS =
  /tools\/map\/|start-row\/build\/kit\.ts|hilltop\/build\/shapes\.ts/;

/**
 * "maps/petralica/valley/index.ts:261 < maps/petralica/valley/index.ts:348": the two lines nearest the make, helpers left
 * out, and where both are in a shared builder also the map's line that used it.
 */
function lineOf(stack: string): string {
  const lines: string[] = [];
  const file = (line: string) => line.split(':')[0];
  for (const m of stack.matchAll(/src\/games\/rally\/([\w./-]+\.ts):(\d+)/g)) {
    if (HELPERS.test(m[1])) continue;
    const line = `${m[1]}:${m[2]}`;
    if (lines[lines.length - 1] === line) continue;
    if (lines.length < 2) lines.push(line);
    else if (file(lines[0]) !== file(lines[1])) break;
    else if (m[1] !== file(lines[0])) {
      if (m[1].startsWith('maps/')) lines.push(line);
      break;
    }
  }
  return lines.join(' < ');
}

const here = (): string => new Error().stack ?? '';

export const sourceOf = (o: object): string | undefined => {
  const s = made.get(o);
  return s === undefined ? undefined : lineOf(s) || undefined;
};

/** A traced kit triangle: nine coordinates, and who drew it. */
export interface KitTriangle {
  p: number[];
  src: () => string;
}
export const kitTriangles: KitTriangle[] = [];

let tracing = false;

/** Records the sources from here on (once, before the World is built). */
export function trace(): void {
  if (tracing) return;
  tracing = true;
  Error.stackTraceLimit = 40;
  const push = Array.prototype.push;
  const map = Array.prototype.map;
  let inside = false;
  const mark = (items: unknown[]) => {
    if (inside) return;
    inside = true;
    for (const o of items)
      if (
        o !== null &&
        typeof o === 'object' &&
        ('asset' in o || 'kind' in o) &&
        'x' in o &&
        !made.has(o)
      )
        made.set(o, here());
    inside = false;
  };
  Array.prototype.push = function (this: unknown[], ...items: unknown[]) {
    mark(items);
    return push.apply(this, items);
  };
  Array.prototype.map = function <U>(
    this: unknown[],
    fn: (v: unknown, i: number, a: unknown[]) => U,
    self?: unknown,
  ): U[] {
    const out = map.call(this, fn, self) as U[];
    mark(out);
    return out;
  };

  // The kit: the stack of the outermost drawing call, for every vertex written inside it.
  type Soup = { pos: number[] };
  const soups = new Map<Soup, [from: number, stack: string][]>();
  let current = '';
  let depth = 0;
  const frame = Frame.prototype as unknown as Record<
    string,
    (...a: unknown[]) => unknown
  >;
  for (const name of ['tri', 'quad', 'box', 'add', 'polygon', 'sweep']) {
    const draw = frame[name];
    frame[name] = function (this: unknown, ...args: unknown[]) {
      if (depth++ === 0) current = here();
      try {
        return draw.apply(this, args);
      } finally {
        depth--;
      }
    };
  }
  const write = frame.write;
  frame.write = function (this: unknown, ...args: unknown[]) {
    const soup = args[0] as Soup;
    let marks = soups.get(soup);
    if (!marks) soups.set(soup, (marks = []));
    if (marks[marks.length - 1]?.[1] !== current)
      push.call(marks, [soup.pos.length, current]);
    return write.apply(this, args);
  };
  // `build` empties the bucket: read its triangles out first.
  const bucket = Bucket.prototype as unknown as {
    build: (...a: unknown[]) => unknown;
    tiles: Map<string, Map<string, Soup>>;
  };
  const build = bucket.build;
  bucket.build = function (this: typeof bucket, ...args: unknown[]) {
    for (const tile of this.tiles.values())
      for (const soup of tile.values()) {
        const marks = soups.get(soup) ?? [];
        for (let m = 0; m < marks.length; m++) {
          const [from, stack] = marks[m];
          const to = marks[m + 1]?.[0] ?? soup.pos.length;
          const src = () => lineOf(stack);
          for (let v = from; v + 9 <= to; v += 9)
            push.call(kitTriangles, { p: soup.pos.slice(v, v + 9), src });
        }
        soups.delete(soup);
      }
    return build.apply(this, args);
  };
}

/** Draws every landmark of the world, so their kit triangles are known (geometry only, nothing is rendered). */
export function drawLandmarks(world: {
  landmarks: { build(w: never): Generator<void, unknown> }[];
}): string[] {
  const failed: string[] = [];
  for (const l of world.landmarks)
    try {
      const job = l.build(world as never);
      while (!job.next().done);
    } catch (err) {
      failed.push(`${(l as unknown as { id: string }).id}: ${String(err)}`);
    }
  return failed;
}

const e1 = new Vector3();
const e2 = new Vector3();
const h = new Vector3();
const s = new Vector3();
const q = new Vector3();

/** The nearest hand-built triangle the ray (from `o`, along `d`) meets before `far`. */
export function kitHit(
  { o, d }: { o: Vector3; d: Vector3 },
  far: number,
): { dist: number; point: Vector3; src: string } | undefined {
  let best = far;
  let src: (() => string) | undefined;
  for (const { p, src: from } of kitTriangles) {
    e1.set(p[3] - p[0], p[4] - p[1], p[5] - p[2]);
    e2.set(p[6] - p[0], p[7] - p[1], p[8] - p[2]);
    h.crossVectors(d, e2);
    const a = e1.dot(h);
    if (Math.abs(a) < 1e-9) continue;
    s.set(o.x - p[0], o.y - p[1], o.z - p[2]);
    const u = s.dot(h) / a;
    if (u < 0 || u > 1) continue;
    q.crossVectors(s, e1);
    const v = d.dot(q) / a;
    if (v < 0 || u + v > 1) continue;
    const t = e2.dot(q) / a;
    if (t > 0.2 && t < best) {
      best = t;
      src = from;
    }
  }
  return src
    ? { dist: best, point: o.clone().addScaledVector(d, best), src: src() }
    : undefined;
}
