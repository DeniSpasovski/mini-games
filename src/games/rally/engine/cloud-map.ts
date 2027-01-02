/** Side of the map of where the clouds stand (engine/gpu/clouds.ts), in texels. */
export const CLOUD_MAP = 256;

const rand = (x: number, y: number, k: number): number => {
  let h =
    Math.imul(x, 0x8da6b343) ^
    Math.imul(y, 0xd8163841) ^
    Math.imul(k, 0xcb1ab31f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};

/** Heaps round scattered middles, `n` a side, each of its own size (`u`, `v` 0..1 over the map, which tiles). */
function heaps(u: number, v: number, n: number, seed: number): number {
  const x = u * n;
  const y = v * n;
  const i = Math.floor(x);
  const j = Math.floor(y);
  let best = 0;
  for (let b = j - 1; b <= j + 1; b++)
    for (let a = i - 1; a <= i + 1; a++) {
      const p = (a + n) % n;
      const q = (b + n) % n;
      const dx = a + 0.15 + 0.7 * rand(p, q, seed) - x;
      const dy = b + 0.15 + 0.7 * rand(p, q, seed + 1) - y;
      const r = 0.45 + 0.55 * rand(p, q, seed + 2);
      best = Math.max(best, r - Math.hypot(dx, dy));
    }
  return best;
}

/** Value noise, `n` cells a side. */
function soft(u: number, v: number, n: number, seed: number): number {
  const x = u * n;
  const y = v * n;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const s = (t: number) => t * t * (3 - 2 * t);
  const at = (a: number, b: number) => rand(a % n, b % n, seed);
  const fx = s(x - i);
  const top = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
  const low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
  return top + (low - top) * s(y - j);
}

/**
 * Where heaped clouds stand, 0..1: big heaps with smaller ones on and between them, thicker in some parts of the sky.
 * By rank, so a cover `c` puts cloud over just that share of the land: where the map is above `1 - c`. It tiles.
 */
export function cloudRanks(): Float32Array {
  const raw = new Float32Array(CLOUD_MAP * CLOUD_MAP);
  for (let y = 0; y < CLOUD_MAP; y++)
    for (let x = 0; x < CLOUD_MAP; x++) {
      const u = (x + 0.5) / CLOUD_MAP;
      const v = (y + 0.5) / CLOUD_MAP;
      raw[y * CLOUD_MAP + x] =
        heaps(u, v, 11, 1) +
        0.45 * heaps(u, v, 23, 7) +
        0.22 * heaps(u, v, 47, 13) +
        0.45 * soft(u, v, 5, 21) +
        0.2 * soft(u, v, 11, 27);
    }
  const sorted = Float32Array.from(raw).sort();
  return raw.map((r) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    return lo / sorted.length;
  });
}
