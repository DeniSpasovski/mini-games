/**
 * The maths of the sky probe grid (world/sky-grid.ts): what the hills, woods and buildings round a point change in the
 * light it gets from the open sky, as spherical harmonics. Plain arrays only: it runs in the terrain worker and in tests.
 *
 * Every probe sends rays out over the sphere (`RAY_AZ` x `RAY_EL`). A ray that gets away sees the sky or the open
 * ground the `SkyProbe` already lights with: no change. One that ends on a slope, a wall or in a crown swaps that light
 * for the light coming off it. The grid holds only the sum of those swaps, so open land keeps exactly the plain look.
 */

/** Ray azimuths, and elevations: `UP` bands over the horizon, `DOWN` under it (each half in equal solid angles). */
export const RAY_AZ = 12;
const UP = 6;
const DOWN = 3;
export const RAY_EL = UP + DOWN;
const RAYS = RAY_AZ * RAY_EL;
/** Metres between probes, and probes along a side of one job's tile. */
export const PROBE_CELL = 8;
export const TILE_PROBES = 16;
export const TILE_SIZE = PROBE_CELL * TILE_PROBES;
/** The grid's window (world/sky-grid.ts): tiles a side, and how far from the camera it lights (m). */
export const GRID_TILES = 8;
export const GRID_REACH = 380;
/** The two probes over each point of the ground (m): a car's or a bush's height, and the tree tops'. */
export const PROBE_LOW = 1.2;
export const PROBE_HIGH = 14;
/** Values per probe: RGB of the constant term + the ground's height | the direction (y, z, x, grey) + 1 = baked. */
export const PROBE_FLOATS = 8;
/** Trees and walls are found up to this far (m), hills to `HILL_REACH`. */
export const TREE_REACH = 72;
const HILL_REACH = 320;
/** The occluder grid's texels (m). */
const OCC_CELL = 4;
/**
 * Light a metre of closed crown stops (1 / m). Crowns are full of holes, and this is by eye: at a wood's real 0.15 and
 * more the exposure of an open road leaves it black.
 */
const CROWN_DENSITY = 0.045;
/** The first metres (m) of a ray inside crowns do not count: a leaf's own crown is in its material already. */
const OWN_CROWN = 3;
/** Light a crown sends back: the share of its leaves in the sun, and the sky it sees. */
const CROWN_SUN = 0.4;
const CROWN_SKY = 0.6;
/** Sun and sky left on the ground under closed crowns. */
const FLOOR_SUN = 0.25;
const FLOOR_SKY = 0.5;
/** A wall's light: its share of the sun (over every side it can face) and of the sky. */
const WALL_SUN = 0.35;
const WALL_SKY = 0.5;

/** Values per packed tree (`SkyTileJob.trees`): x, z, crown radius, crown centre (world y), its half height. */
export const TREE_FLOATS = 5;

/** The light the grid changes (engine/environment.ts `skyRays`), in the `SkyProbe`'s units. */
export interface SkyRays {
  /** The open sky's and ground's light along each ray (`rayIndex`), RGB. */
  open: Float32Array;
  /** Light off sunlit open ground: the sun's part and the sky's, RGB. */
  groundSun: [number, number, number];
  groundSky: [number, number, number];
  /** Leaf colour over the ground's (linear, RGB). */
  leaf: [number, number, number];
  /** Towards the sun (unit). */
  sun: [number, number, number];
}

export interface SkyTileJob {
  /** Tile (its corner is at `tx * TILE_SIZE`). */
  tx: number;
  tz: number;
  light: SkyRays;
  /** Trees that reach within `TREE_REACH` of the tile, `TREE_FLOATS` each. */
  trees: Float32Array;
}

/** What the bake reads of the stage. */
export interface SkyScene {
  height(x: number, z: number): number;
  /** Footprints with their wall height, as BuildingDef. */
  buildings: readonly {
    x: number;
    z: number;
    w: number;
    d: number;
    angle: number;
    h: number;
  }[];
}

/** The ray a direction (unit) falls in. */
export function rayIndex(x: number, y: number, z: number): number {
  const a = Math.atan2(z, x) / (2 * Math.PI);
  const az = Math.min(RAY_AZ - 1, Math.floor((a - Math.floor(a)) * RAY_AZ));
  const el =
    y >= 0
      ? Math.min(UP - 1, Math.floor(y * UP))
      : UP + Math.min(DOWN - 1, Math.floor(-y * DOWN));
  return el * RAY_AZ + az;
}

/** Per ray: direction (x, y, z) and solid angle. */
const DIRS = new Float32Array(RAYS * 4);
for (let e = 0; e < RAY_EL; e++) {
  const y = e < UP ? (e + 0.5) / UP : -(e - UP + 0.5) / DOWN;
  const r = Math.sqrt(1 - y * y);
  for (let a = 0; a < RAY_AZ; a++) {
    const t = ((a + 0.5) / RAY_AZ) * 2 * Math.PI;
    DIRS.set(
      [
        Math.cos(t) * r,
        y,
        Math.sin(t) * r,
        (2 * Math.PI) / RAY_AZ / (e < UP ? UP : DOWN),
      ],
      (e * RAY_AZ + a) * 4,
    );
  }
}

/** Distances along the ground where a ray is looked at (m): fine among trees, coarse out to the hills. */
const STEPS: number[] = [0];
for (let d = 3; d < HILL_REACH; d += d < 12 ? 3 : d < 40 ? 5 : d * 0.25)
  STEPS.push(d);

/** Heights of the stage on the probes' lattice, kept in blocks (a tile needs its surroundings again and again). */
export class HeightCache {
  private blocks = new Map<string, Float32Array>();

  constructor(private height: (x: number, z: number) => number) {}

  private block(bx: number, bz: number): Float32Array {
    const key = `${bx},${bz}`;
    let b = this.blocks.get(key);
    if (!b) {
      if (this.blocks.size > 600) this.blocks.clear();
      b = new Float32Array(TILE_PROBES * TILE_PROBES);
      for (let j = 0; j < TILE_PROBES; j++)
        for (let i = 0; i < TILE_PROBES; i++)
          b[j * TILE_PROBES + i] = this.height(
            (bx * TILE_PROBES + i) * PROBE_CELL,
            (bz * TILE_PROBES + j) * PROBE_CELL,
          );
      this.blocks.set(key, b);
    }
    return b;
  }

  /** The lattice points [i0, i0 + n) x [j0, j0 + n). */
  grid(i0: number, j0: number, n: number): Float32Array {
    const out = new Float32Array(n * n);
    const T = TILE_PROBES;
    for (let j = 0; j < n; j++) {
      const gj = j0 + j;
      const bz = Math.floor(gj / T);
      for (let i = 0; i < n;) {
        const gi = i0 + i;
        const bx = Math.floor(gi / T);
        const b = this.block(bx, bz);
        const from = gi - bx * T;
        const run = Math.min(T - from, n - i);
        const row = (gj - bz * T) * T;
        out.set(b.subarray(row + from, row + from + run), j * n + i);
        i += run;
      }
    }
    return out;
  }
}

/**
 * Bakes one tile: `TILE_PROBES`^2 probes, low layer then high (`PROBE_FLOATS` each). Heights in it are the ground's (m).
 */
export function bakeSkyTile(
  job: SkyTileJob,
  scene: SkyScene,
  heights: HeightCache,
): Float32Array {
  const T = TILE_PROBES;
  const { light } = job;
  const { open, groundSun, groundSky, leaf, sun } = light;

  // The ground round the tile, and the light on it: the sun by its slope.
  const m = Math.ceil(HILL_REACH / PROBE_CELL) + 1;
  const n = T + 2 * m;
  const i0 = job.tx * T - m;
  const j0 = job.tz * T - m;
  const h = heights.grid(i0, j0, n);
  const at = (gx: number, gz: number): number => {
    const x = Math.min(n - 1.001, Math.max(0, gx));
    const z = Math.min(n - 1.001, Math.max(0, gz));
    const i = Math.floor(x);
    const j = Math.floor(z);
    const fx = x - i;
    const fz = z - j;
    const k = j * n + i;
    return (
      (h[k] * (1 - fx) + h[k + 1] * fx) * (1 - fz) +
      (h[k + n] * (1 - fx) + h[k + n + 1] * fx) * fz
    );
  };
  const slope = new Float32Array(n * n).fill(1);
  if (sun[1] > 0.02)
    for (let j = 1; j < n - 1; j++)
      for (let i = 1; i < n - 1; i++) {
        const k = j * n + i;
        const dx = (h[k + 1] - h[k - 1]) / (2 * PROBE_CELL);
        const dz = (h[k + n] - h[k - n]) / (2 * PROBE_CELL);
        const l = (sun[1] - sun[0] * dx - sun[2] * dz) / Math.hypot(1, dx, dz);
        slope[k] = Math.min(2.5, Math.max(0, l / Math.max(0.15, sun[1])));
      }

  // Crowns and walls round it: cover (0..1), underside and top (world y), wall top.
  const on = Math.ceil((TILE_SIZE + 2 * TREE_REACH) / OCC_CELL);
  const ox = job.tx * TILE_SIZE - TREE_REACH;
  const oz = job.tz * TILE_SIZE - TREE_REACH;
  const cover = new Float32Array(on * on);
  const under = new Float32Array(on * on);
  const top = new Float32Array(on * on);
  const wall = new Float32Array(on * on).fill(-1e9);
  const { trees } = job;
  for (let o = 0; o < trees.length; o += TREE_FLOATS) {
    const [x, z, r, y, ry] = trees.subarray(o, o + TREE_FLOATS);
    const reach = r + OCC_CELL * 0.5;
    const a0 = Math.max(0, Math.floor((x - reach - ox) / OCC_CELL));
    const a1 = Math.min(on - 1, Math.floor((x + reach - ox) / OCC_CELL));
    const b0 = Math.max(0, Math.floor((z - reach - oz) / OCC_CELL));
    const b1 = Math.min(on - 1, Math.floor((z + reach - oz) / OCC_CELL));
    for (let b = b0; b <= b1; b++)
      for (let a = a0; a <= a1; a++) {
        const dx = ox + (a + 0.5) * OCC_CELL - x;
        const dz = oz + (b + 0.5) * OCC_CELL - z;
        const c = Math.min(1, Math.max(0, (reach - Math.hypot(dx, dz)) / 3));
        if (c <= 0) continue;
        const k = b * on + a;
        const had = cover[k];
        const w = c / (had + c);
        under[k] = had ? under[k] + (y - ry - under[k]) * w : y - ry;
        top[k] = had ? top[k] + (y + ry - top[k]) * w : y + ry;
        cover[k] = Math.min(1, had + c);
      }
  }
  for (const b of scene.buildings) {
    const reach = Math.hypot(b.w, b.d) / 2;
    if (
      b.x + reach < ox ||
      b.z + reach < oz ||
      b.x - reach > ox + on * OCC_CELL ||
      b.z - reach > oz + on * OCC_CELL
    )
      continue;
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    const y = scene.height(b.x, b.z) + b.h;
    const a0 = Math.max(0, Math.floor((b.x - reach - ox) / OCC_CELL));
    const a1 = Math.min(on - 1, Math.floor((b.x + reach - ox) / OCC_CELL));
    const b0 = Math.max(0, Math.floor((b.z - reach - oz) / OCC_CELL));
    const b1 = Math.min(on - 1, Math.floor((b.z + reach - oz) / OCC_CELL));
    for (let j = b0; j <= b1; j++)
      for (let i = a0; i <= a1; i++) {
        const dx = ox + (i + 0.5) * OCC_CELL - b.x;
        const dz = oz + (j + 0.5) * OCC_CELL - b.z;
        if (
          Math.abs(dx * c + dz * s) <= b.w / 2 &&
          Math.abs(-dx * s + dz * c) <= b.d / 2
        )
          wall[j * on + i] = Math.max(wall[j * on + i], y);
      }
  }

  const out = new Float32Array(T * T * 2 * PROBE_FLOATS);
  const lit = [0, 0, 0];
  for (let j = 0; j < T; j++)
    for (let i = 0; i < T; i++) {
      const px = (job.tx * T + i) * PROBE_CELL;
      const pz = (job.tz * T + j) * PROBE_CELL;
      const ground = at(i + m, j + m);
      const own =
        Math.floor((pz - oz) / OCC_CELL) * on +
        Math.floor((px - ox) / OCC_CELL);
      for (let layer = 0; layer < 2; layer++) {
        const y0 = ground + (layer ? PROBE_HIGH : PROBE_LOW);
        const o = (layer * T * T + j * T + i) * PROBE_FLOATS;
        out[o + 3] = ground;
        out[o + 7] = 1;
        // (a probe inside a building: its own walls do not count)
        const inside = wall[own] > y0;
        for (let r = 0; r < RAYS; r++) {
          const rx = DIRS[r * 4];
          const ry = DIRS[r * 4 + 1];
          const rz = DIRS[r * 4 + 2];
          const flat = Math.hypot(rx, rz);
          const ux = rx / flat;
          const uz = rz / flat;
          const tan = ry / flat;
          let through = 1;
          let skip = OWN_CROWN;
          lit[0] = lit[1] = lit[2] = 0;
          let left = !inside;
          for (let s = 1; s < STEPS.length; s++) {
            const d0 = STEPS[s - 1];
            const d1 = STEPS[s];
            const mid = (d0 + d1) / 2;
            const x = px + ux * mid;
            const z = pz + uz * mid;
            const y = y0 + tan * mid;
            let shade = 0;
            if (mid < TREE_REACH) {
              const a = Math.floor((x - ox) / OCC_CELL);
              const b = Math.floor((z - oz) / OCC_CELL);
              if (a >= 0 && b >= 0 && a < on && b < on) {
                const k = b * on + a;
                shade = cover[k];
                if (left && y < wall[k]) {
                  for (let c = 0; c < 3; c++)
                    lit[c] +=
                      through *
                      (groundSun[c] * WALL_SUN + groundSky[c] * WALL_SKY);
                  through = 0;
                  break;
                }
                left ||= wall[k] < y;
                if (shade > 0) {
                  // The ray's length inside this crown.
                  const ya = y0 + tan * d0;
                  const yb = y0 + tan * d1;
                  const lo = Math.max(Math.min(ya, yb), under[k]);
                  const hi = Math.min(Math.max(ya, yb), top[k]);
                  const span = Math.abs(yb - ya);
                  let len =
                    span > 0.01
                      ? (Math.max(0, hi - lo) / span) * ((d1 - d0) / flat)
                      : ya > under[k] && ya < top[k]
                        ? d1 - d0
                        : 0;
                  const free = Math.min(skip, len);
                  skip -= free;
                  len -= free;
                  if (len > 0) {
                    const t = through * Math.exp(-CROWN_DENSITY * shade * len);
                    for (let c = 0; c < 3; c++)
                      lit[c] +=
                        (through - t) *
                        leaf[c] *
                        (groundSun[c] * CROWN_SUN + groundSky[c] * CROWN_SKY);
                    through = t;
                  }
                }
              }
            }
            const gx = i + m + (ux * mid) / PROBE_CELL;
            const gz = j + m + (uz * mid) / PROBE_CELL;
            if (y < at(gx, gz)) {
              const k = Math.round(gz) * n + Math.round(gx);
              const sunOn = slope[k] * (1 + (FLOOR_SUN - 1) * shade);
              const skyOn = 1 + (FLOOR_SKY - 1) * shade;
              for (let c = 0; c < 3; c++)
                lit[c] +=
                  through * (groundSun[c] * sunOn + groundSky[c] * skyOn);
              through = 0;
              break;
            }
            if (through < 0.02) break;
          }
          const w = DIRS[r * 4 + 3];
          const dr = lit[0] - (1 - through) * open[r * 3];
          const dg = lit[1] - (1 - through) * open[r * 3 + 1];
          const db = lit[2] - (1 - through) * open[r * 3 + 2];
          out[o] += 0.282095 * w * dr;
          out[o + 1] += 0.282095 * w * dg;
          out[o + 2] += 0.282095 * w * db;
          const grey = 0.488603 * w * (0.2126 * dr + 0.7152 * dg + 0.0722 * db);
          out[o + 4] += grey * ry;
          out[o + 5] += grey * rz;
          out[o + 6] += grey * rx;
        }
      }
    }
  return out;
}
