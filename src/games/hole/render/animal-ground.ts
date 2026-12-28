import { Color, DoubleSide, Group, Mesh, MeshLambertMaterial } from 'three';
import { Noise2D } from '../../../shared/noise';
import { Rng } from '../../../shared/rng';
import type { Surface } from '../items/surfaces';
import { BIOMES, SEA, biomeCode, type BiomeId } from '../map/animal/biomes';
import { coastRadius, insideIsland, type MapData } from '../map/types';
import { createGroundMaterial } from './materials';
import { Soup, type V3 } from './soup';
import { WATER_Y, buildWater } from './water';

const SKIRT = 0x8b6f52;
/** Beach band width (m): the same as the generator. */
const BEACH = 14;
/** Spacing of the land grid (m). */
const CELL = 5;

/** Two tones per biome, mixed by slow noise, and the surface tile. */
const LOOK: Record<BiomeId, { a: number; b: number; surf: Surface }> = {
  meadow: { a: 0x79c465, b: 0x93d06c, surf: 'grass' },
  forest: { a: 0x4a9348, b: 0x6c8c47, surf: 'grass' },
  savanna: { a: 0xd0ba60, b: 0xb7a554, surf: 'grass' },
  wetland: { a: 0x86ab62, b: 0x68936a, surf: 'grass' },
  highlands: { a: 0x8ab463, b: 0xa2ad7c, surf: 'grass' },
  beach: { a: 0xe8d49c, b: 0xdfca90, surf: 'sand' },
  jungle: { a: 0x3d8849, b: 0x54a045, surf: 'grass' },
  zoo: { a: 0xbb9d6c, b: 0xab8c5e, surf: 'dirt' },
  lab: { a: 0xc9cdd1, b: 0xc3c8cd, surf: 'paving' },
  farm: { a: 0x8ccf6a, b: 0xa3d473, surf: 'grass' },
};

const DIRT = 0xbd9b68;
const MUD = 0x9a8a62;
const SAND = 0xe8d49c;
const WET_SAND = 0xcdb47c;
const SHALLOW = 0x74cfe0;
const WATER = 0x3f97d6;
const FOAM = 0xeafaff;

/** Surface of a compound patch, by its colour in the generator. */
const RECT_SURF: Record<number, Surface> = {
  0x8f9499: 'asphalt',
  0xd5d8da: 'paving',
  0xaab0b5: 'paving',
  0xb59a6a: 'dirt',
  0xc4a878: 'dirt',
};

type Pt = [number, number];

/** A soup whose triangles take a colour per corner, so tones blend across them. */
class BlendSoup extends Soup {
  shade(p: [V3, V3, V3], c: [Color, Color, Color]): void {
    const [a, b, d] = p;
    const up = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]);
    const order = up >= 0 ? [0, 1, 2] : [0, 2, 1];
    this.tri(p[order[0]], p[order[1]], p[order[2]], 0);
    const at = this.col.length - 9;
    order.forEach((k, i) => {
      this.col[at + i * 3] = c[k].r;
      this.col[at + i * 3 + 1] = c[k].g;
      this.col[at + i * 3 + 2] = c[k].b;
    });
  }

  /**
   * A strip along `line`: one row of corners per offset (metres to the left), coloured by `colour`.
   * `rim` = surface of the two outer lanes, where the strip fades into the land.
   */
  ribbon(
    line: Line,
    offsets: number[],
    y: number,
    colour: (lane: number, x: number, z: number) => Color,
    rim: Surface = this.surf,
  ): void {
    const middle = this.surf;
    const at = (i: number, k: number): [V3, Color] => {
      const x = line.pts[i][0] + line.side[i][0] * offsets[k];
      const z = line.pts[i][1] + line.side[i][1] * offsets[k];
      return [[x, y, z], colour(k, x, z)];
    };
    for (let i = 0; i + 1 < line.pts.length; i++)
      for (let k = 0; k + 1 < offsets.length; k++) {
        const [a, ca] = at(i, k);
        const [b, cb] = at(i + 1, k);
        const [c, cc] = at(i + 1, k + 1);
        const [d, cd] = at(i, k + 1);
        this.surf = k === 0 || k + 2 === offsets.length ? rim : middle;
        this.shade([a, b, c], [ca, cb, cc]);
        this.shade([a, c, d], [ca, cc, cd]);
      }
    this.surf = middle;
  }
}

/** A sampled polyline with the sideways offset direction at every sample. */
interface Line {
  pts: Pt[];
  side: Pt[];
}

/** Samples every `step` m; the side vector follows the neighbours, so strips bend without notches. */
function sample(path: Pt[], step: number): Line {
  const pts: Pt[] = [];
  for (let k = 0; k + 1 < path.length; k++) {
    const [ax, az] = path[k];
    const [bx, bz] = path[k + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let s = 0; s < n; s++)
      pts.push([ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n]);
  }
  pts.push(path[path.length - 1]);
  const side = pts.map((_, i): Pt => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  });
  return { pts, side };
}

/** The runs of a line whose samples pass `keep`. */
function split(line: Line, keep: (p: Pt) => boolean): Line[] {
  const out: Line[] = [];
  let run: Line = { pts: [], side: [] };
  line.pts.forEach((p, i) => {
    if (keep(p)) {
      run.pts.push(p);
      run.side.push(line.side[i]);
      return;
    }
    if (run.pts.length > 1) out.push(run);
    run = { pts: [], side: [] };
  });
  if (run.pts.length > 1) out.push(run);
  return out;
}

/** The parts of a line that lie on the island, at least `inset` m from the coast. */
function onLand(line: Line, coast: number[], inset: number): Line[] {
  return split(line, ([x, z]) => insideIsland(coast, x, z, inset));
}

/**
 * Ground of Animal Island: a soft-toned land grid per biome, dirt trails between the biomes, the beach,
 * the compound patches, farm fields, rivers and ponds with shallow edges, the skirt and the sea.
 * Everything uses the stencil-cut ground material, so the hole opens through all of it; all of it is
 * one mesh, and flat, so nothing here reads as something to eat. `userData.animate(seconds)` moves the sea.
 */
export function buildAnimalGround(map: MapData): Group {
  const group = new Group();
  const t = map.terrain!;
  const n = map.coast.length;
  const rng = new Rng((map.seed ^ 0x6a09e667) >>> 0);
  const noise = new Noise2D((map.seed ^ 0x3c6ef372) >>> 0);
  const ground = new BlendSoup();
  const skirt = new Soup();
  const palette = new Map<number, Color>();
  const col = (hex: number): Color => {
    let c = palette.get(hex);
    if (!c) palette.set(hex, (c = new Color(hex)));
    return c;
  };

  const biomeAt = (x: number, z: number): BiomeId | null => {
    const code = biomeCode(t.biome, x, z);
    return code === SEA ? null : BIOMES[code];
  };
  /** The land colour at a point: the biomes around it mixed, so borders are soft and wavy. */
  const shades = new Map<string, Color>();
  const landColor = (x: number, z: number): Color => {
    const key = `${x.toFixed(1)},${z.toFixed(1)}`;
    const known = shades.get(key);
    if (known) return known;
    const wx = x + noise.noise2(x / 17, z / 17) * 5;
    const wz = z + noise.noise2(z / 17 + 40, x / 17) * 5;
    const tone = Math.min(
      1,
      Math.max(0, 0.5 + noise.fbm(x / 26, z / 26, 2) * 1.1),
    );
    const out = new Color(0, 0, 0);
    const mix = new Color();
    let count = 0;
    for (const [dx, dz] of [
      [0, 0],
      [4, 4],
      [-4, 4],
      [4, -4],
      [-4, -4],
    ]) {
      const b = biomeAt(wx + dx, wz + dz);
      if (!b) continue;
      out.add(mix.copy(col(LOOK[b].a)).lerp(col(LOOK[b].b), tone));
      count++;
    }
    if (count) out.multiplyScalar(1 / count);
    else out.copy(col(SAND));
    out.multiplyScalar(1 + noise.noise2(x / 8, z / 8) * 0.05);
    shades.set(key, out);
    return out;
  };

  // ---- land: a jittered grid, its rim pulled onto the inner edge of the beach
  const reach = Math.ceil(Math.max(...map.coast) / CELL) + 1;
  const corner = (ix: number, iz: number): { p: Pt; out: boolean } => {
    const x = ix * CELL + noise.noise2(ix * 7.3, iz * 3.1) * 1.3;
    const z = iz * CELL + noise.noise2(iz * 5.7, ix * 9.2) * 1.3;
    const r = Math.hypot(x, z);
    const max = coastRadius(map.coast, Math.atan2(z, x)) - BEACH + 0.4;
    return r > max
      ? { p: [(x / r) * max, (z / r) * max], out: true }
      : { p: [x, z], out: false };
  };
  /** The land triangles by grid cell, to read the colour the land really has at a point. */
  const cells = new Map<string, { p: Pt[]; c: Color[] }[]>();
  for (let iz = -reach; iz < reach; iz++)
    for (let ix = -reach; ix < reach; ix++) {
      const tris: { p: Pt[]; c: Color[] }[] = [];
      cells.set(`${ix},${iz}`, tris);
      const q = [
        corner(ix, iz),
        corner(ix + 1, iz),
        corner(ix + 1, iz + 1),
        corner(ix, iz + 1),
      ];
      if (q.every((c) => c.out)) continue;
      for (const tri of [
        [0, 1, 2],
        [0, 2, 3],
      ]) {
        const p = tri.map((k) => q[k].p);
        const mid = biomeAt(
          (p[0][0] + p[1][0] + p[2][0]) / 3,
          (p[0][1] + p[1][1] + p[2][1]) / 3,
        );
        ground.surf = LOOK[mid ?? 'beach'].surf;
        const c = p.map(([x, z]) => landColor(x, z)) as [Color, Color, Color];
        tris.push({ p, c });
        ground.shade(p.map(([x, z]): V3 => [x, 0.002, z]) as [V3, V3, V3], c);
      }
    }
  /** The colour drawn on the land at a point: what a trail or a bank has to fade into. */
  const landAt = (x: number, z: number): Color => {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let iz = cz - 1; iz <= cz + 1; iz++)
      for (let ix = cx - 1; ix <= cx + 1; ix++)
        for (const { p, c } of cells.get(`${ix},${iz}`) ?? []) {
          const [[ax, az], [bx, bz], [dx, dz]] = p;
          const area = (bx - ax) * (dz - az) - (dx - ax) * (bz - az);
          if (Math.abs(area) < 1e-6) continue;
          const u = ((bx - x) * (dz - z) - (dx - x) * (bz - z)) / area;
          const v = ((dx - x) * (az - z) - (ax - x) * (dz - z)) / area;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const w = 1 - u - v;
          return new Color(
            c[0].r * u + c[1].r * v + c[2].r * w,
            c[0].g * u + c[1].g * v + c[2].g * w,
            c[0].b * u + c[1].b * v + c[2].b * w,
          );
        }
    return landColor(x, z);
  };

  // ---- beach: grass fades into dry sand, wet sand at the water
  const at = (i: number, inset: number): Pt => {
    const a = (i / n) * Math.PI * 2;
    const r = coastRadius(map.coast, a) - inset;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  ground.surf = 'sand';
  const rings: [number, (x: number, z: number) => Color][] = [
    [BEACH + 0.6, landAt],
    [BEACH - 3.5, () => col(SAND)],
    [3, () => col(SAND)],
    [1.2, () => col(WET_SAND)],
    [0, () => col(WET_SAND)],
  ];
  for (let i = 0; i < n; i++)
    for (let k = 0; k + 1 < rings.length; k++) {
      const [outer, c1] = rings[k + 1];
      const [inner, c0] = rings[k];
      const a = at(i, inner);
      const b = at(i + 1, inner);
      const c = at(i + 1, outer);
      const d = at(i, outer);
      const v = ([x, z]: Pt): V3 => [x, 0.004, z];
      ground.shade([v(a), v(b), v(c)], [c0(...a), c0(...b), c1(...c)]);
      ground.shade([v(a), v(c), v(d)], [c0(...a), c1(...c), c1(...d)]);
    }
  ground.surf = 'none';
  for (let i = 0; i < n; i++) {
    const [x0, z0] = at(i, 0);
    const [x1, z1] = at(i + 1, 0);
    skirt.tri([x0, 0.004, z0], [x1, 0.004, z1], [x1, -2.6, z1], WET_SAND);
    skirt.tri([x0, 0.004, z0], [x1, -2.6, z1], [x0, -2.6, z0], SKIRT);
  }

  // ---- dirt trails: a winding loop through the middle of the wild biomes and the farm
  const sums = new Map<BiomeId, [number, number, number]>();
  const b = t.biome;
  for (let iz = 0; iz < b.nz; iz++)
    for (let ix = 0; ix < b.nx; ix++) {
      const code = b.data[iz * b.nx + ix];
      if (code === SEA) continue;
      const s = sums.get(BIOMES[code]) ?? [0, 0, 0];
      s[0] += b.x0 + (ix + 0.5) * b.cell;
      s[1] += b.z0 + (iz + 0.5) * b.cell;
      s[2]++;
      sums.set(BIOMES[code], s);
    }
  const centre = (id: BiomeId): Pt | null => {
    const s = sums.get(id);
    return s ? [s[0] / s[2], s[1] / s[2]] : null;
  };
  const stops = (
    ['meadow', 'farm', 'forest', 'highlands', 'savanna', 'wetland'] as const
  )
    .map(centre)
    .filter((p): p is Pt => !!p)
    .sort((p, q) => Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0]));
  if (stops.length > 2) {
    const path: Pt[] = [];
    stops.forEach((p, i) => {
      const q = stops[(i + 1) % stops.length];
      const prev = stops[(i + stops.length - 1) % stops.length];
      const next = stops[(i + 2) % stops.length];
      // a smooth curve from p to q with a little wander
      for (let s = 0; s < 10; s++) {
        const u = s / 10;
        const pt = [0, 1].map(
          (k) =>
            0.5 *
            (2 * p[k] +
              (q[k] - prev[k]) * u +
              (2 * prev[k] - 5 * p[k] + 4 * q[k] - next[k]) * u * u +
              (3 * p[k] - prev[k] - 3 * q[k] + next[k]) * u * u * u),
        );
        pt[0] += noise.noise2(i * 3.1, u * 3) * 6 * Math.sin(u * Math.PI);
        pt[1] += noise.noise2(u * 3, i * 4.7) * 6 * Math.sin(u * Math.PI);
        path.push([pt[0], pt[1]]);
      }
    });
    path.push(path[0]);
    const dirt = col(DIRT);
    const c = t.compound;
    const open = ([x, z]: Pt): boolean =>
      insideIsland(map.coast, x, z, BEACH - 2) &&
      (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1);
    ground.surf = 'dirt';
    for (const run of split(sample(path, 4), open))
      ground.ribbon(
        run,
        [-3.2, -1.4, 1.4, 3.2],
        0.005,
        (lane, x, z) => (lane === 0 || lane === 3 ? landAt(x, z) : dirt),
        'grass',
      );
  }

  // ---- farm fields: long furrows beside the barn
  const farm = centre('farm');
  if (farm) {
    const turn = rng.range(0, Math.PI);
    const ux = Math.cos(turn);
    const uz = Math.sin(turn);
    const world = (along: number, across: number): Pt => [
      farm[0] + ux * along - uz * across,
      farm[1] + uz * along + ux * across,
    ];
    ground.surf = 'dirt';
    for (const offset of [-17, 17])
      for (let k = 0; k < 10; k++) {
        const across = offset + (k - 4.5) * 1.5;
        const ends: Pt[] = [world(-11, across), world(11, across)];
        if (!ends.every((p) => biomeAt(...p) === 'farm')) continue;
        const soil = col(k % 2 ? 0x9a7452 : 0xb08a60);
        ground.ribbon(sample(ends, 6), [-0.62, 0.62], 0.0065, () => soil);
      }
  }

  // ---- compound patches
  for (const r of map.rects) {
    ground.surf = RECT_SURF[r.color] ?? 'none';
    ground.flat(r.x0, r.z0, r.x1, r.z1, r.y, r.color);
  }

  // ---- water: banks below, shallows above them, the deep channel on top (no two layers share a height)
  const rivers = t.rivers.map((rv) => ({
    half: rv.width / 2,
    runs: onLand(sample(rv.pts, 3), map.coast, -0.3),
  }));
  ground.surf = 'dirt';
  for (const r of rivers)
    for (const run of r.runs)
      ground.ribbon(
        run,
        [-r.half - 3, -r.half - 1, r.half + 1, r.half + 3],
        0.0075,
        (lane, x, z) => (lane === 0 || lane === 3 ? landAt(x, z) : col(MUD)),
        'grass',
      );
  const disc = (
    x: number,
    z: number,
    r0: number,
    r1: number,
    y: number,
    c0: (x: number, z: number) => Color,
    c1: (x: number, z: number) => Color,
  ): void => {
    const seg = 32;
    const p = (i: number, r: number): Pt => {
      const a = (i / seg) * Math.PI * 2;
      return [x + Math.cos(a) * r, z + Math.sin(a) * r];
    };
    const v = ([px, pz]: Pt): V3 => [px, y, pz];
    for (let i = 0; i < seg; i++) {
      const a = p(i, r0);
      const b0 = p(i + 1, r0);
      const c = p(i + 1, r1);
      const d = p(i, r1);
      ground.shade([v(a), v(d), v(c)], [c0(...a), c1(...d), c1(...c)]);
      if (r0 > 0)
        ground.shade([v(a), v(c), v(b0)], [c0(...a), c1(...c), c0(...b0)]);
    }
  };
  const mud = () => col(MUD);
  const shallow = () => col(SHALLOW);
  const water = () => col(WATER);
  for (const pd of t.ponds) {
    ground.surf = 'grass';
    disc(pd.x, pd.z, pd.r + 1, pd.r + 3, 0.0085, mud, landAt);
    ground.surf = 'dirt';
    disc(pd.x, pd.z, 0, pd.r + 1, 0.0085, mud, mud);
  }
  ground.surf = 'none';
  for (const r of rivers)
    for (const run of r.runs)
      ground.ribbon(
        run,
        [-r.half, -r.half + 1.8, r.half - 1.8, r.half],
        0.0095,
        (lane) => col(lane === 0 || lane === 3 ? SHALLOW : WATER),
      );
  for (const pd of t.ponds)
    disc(pd.x, pd.z, pd.r - 2, pd.r, 0.0105, water, shallow);
  for (const r of rivers)
    for (const run of r.runs)
      ground.ribbon(run, [-r.half + 1.8, 0, r.half - 1.8], 0.0115, water);
  for (const pd of t.ponds) disc(pd.x, pd.z, 0, pd.r - 2, 0.0125, water, water);

  // ---- where a river reaches the sea: a fall over the edge and foam below it
  for (const r of rivers)
    for (const run of r.runs)
      for (const end of [0, run.pts.length - 1]) {
        const [x, z] = run.pts[end];
        if (insideIsland(map.coast, x, z, 3.5)) continue;
        const a = Math.atan2(z, x);
        const edge = coastRadius(map.coast, a) + 0.15;
        const half = r.half / edge;
        const rim = (k: number, out: number, y: number): V3 => {
          const at = a + half * k;
          const rr = coastRadius(map.coast, at) + out;
          return [Math.cos(at) * rr, y, Math.sin(at) * rr];
        };
        const top = col(SHALLOW);
        const low = col(FOAM);
        for (let k = -1; k < 0.99; k += 0.5) {
          const p0 = rim(k, 0.15, 0.012);
          const p1 = rim(k + 0.5, 0.15, 0.012);
          const q0 = rim(k, 0.7, WATER_Y);
          const q1 = rim(k + 0.5, 0.7, WATER_Y);
          // the fall is upright: wound to face out to sea
          skirt.tri(p0, p1, q1, SHALLOW);
          skirt.tri(p0, q1, q0, FOAM);
          const f0 = rim(k * 1.15, 3.4 + rng.range(-0.8, 0.8), WATER_Y + 0.03);
          const f1 = rim(
            (k + 0.5) * 1.15,
            3.4 + rng.range(-0.8, 0.8),
            WATER_Y + 0.03,
          );
          ground.shade([q0, q1, f1], [low, low, top]);
          ground.shade([q0, f1, f0], [low, top, top]);
        }
      }

  const groundMesh = new Mesh(ground.geometry(), createGroundMaterial());
  groundMesh.receiveShadow = true;
  group.add(groundMesh);
  group.add(
    new Mesh(
      skirt.geometry(),
      new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
    ),
  );
  const sea = buildWater(map);
  group.add(sea.group);
  group.userData.animate = sea.animate;
  return group;
}
