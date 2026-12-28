import { DoubleSide, Group, Mesh, MeshLambertMaterial } from 'three';
import { Noise2D } from '../../../shared/noise';
import type { Surface } from '../items/surfaces';
import { COLORS } from '../map/generate';
import { coastRadius, insideIsland, type MapData } from '../map/types';
import { LOOK, blendQuad, buildCityDecor, tone } from './city-decor';
import { createGroundMaterial } from './materials';
import { drawnIsland } from './shoreline';
import { Soup } from './soup';
import { buildWater } from './water';

export { WATER_Y } from './water';

/**
 * Ground + water for a map: striped grass, the beach ring, coast skirt, the sea and the dressing
 * (`city-decor.ts`, which also draws every GroundRect: roads, sidewalks, lots). All ground
 * uses the stencil-cut material, so the hole opens through everything. `group.userData.animate(seconds)`
 * moves the water; the game and the map viewer call it every frame.
 */
export function buildGround(map: MapData): Group {
  const group = new Group();
  const island = drawnIsland(map);
  const { coast } = island;
  const n = coast.length;
  const ground = new Soup();
  const skirt = new Soup();

  // grass fan + skirt
  const at = (a: number, inset: number): [number, number] => {
    const r = coastRadius(coast, a) - inset;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const noise = new Noise2D(map.seed + 57);
  ground.surf = 'grass';
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const [x0, z0] = at(a0, 0);
    const [x1, z1] = at(a1, 0);
    const [sx0, sz0] = at(a0, map.beachWidth);
    const [sx1, sz1] = at(a1, map.beachWidth);
    ground.tri([0, 0, 0], [sx1, 0, sz1], [sx0, 0, sz0], LOOK.grass);
    const [top, foot] = [LOOK.wetSand, COLORS.skirt];
    skirt.blend(
      [
        [x0, 0.008, z0],
        [x1, 0.008, z1],
        [x1, -2.6, z1],
      ],
      [top, top, foot],
    );
    skirt.blend(
      [
        [x0, 0.008, z0],
        [x1, -2.6, z1],
        [x0, -2.6, z0],
      ],
      [top, foot, foot],
    );
  }

  // open grass (outside the blocks): soft mown stripes and patches of tone, fading out before the beach
  const live = map.blocks.filter((b) => b.district !== 'edge');
  const covered = (x: number, z: number): boolean =>
    live.some((b) => Math.abs(x - b.cx) < 25 && Math.abs(z - b.cz) < 25);
  const size = 5;
  const R = Math.ceil(Math.max(...coast) / size);
  const grassAt = (x: number, z: number, stripe: number): number => {
    const inside = coastRadius(coast, Math.atan2(z, x)) - Math.hypot(x, z);
    const fade = Math.min(1, Math.max(0, (inside - map.beachWidth - 3) / 12));
    const patches =
      noise.noise2(x / 34, z / 34) * 0.07 + noise.noise2(x / 9, z / 9) * 0.035;
    return tone(LOOK.grass, 1 + (stripe + patches) * fade);
  };
  for (let gx = -R; gx < R; gx++)
    for (let gz = -R; gz < R; gz++) {
      const x0 = gx * size;
      const z0 = gz * size;
      const p: [number, number][] = [
        [x0, z0],
        [x0 + size, z0],
        [x0 + size, z0 + size],
        [x0, z0 + size],
      ];
      if (
        !p.every(([x, z]) => insideIsland(coast, x, z, map.beachWidth + 3)) ||
        covered(x0 + size / 2, z0 + size / 2)
      )
        continue;
      const stripe = gx & 1 ? 0.028 : -0.028;
      blendQuad(
        ground,
        p,
        0.004,
        p.map(([x, z]) => grassAt(x, z, stripe)),
      );
    }

  // beach: grass thinning into sand along a ragged edge, then dry and wet sand
  const steps = n;
  const edge = (i: number): [number, number][] => {
    const a = ((i % steps) / steps) * Math.PI * 2;
    const k = noise.noise2(Math.cos(a) * 26, Math.sin(a) * 26);
    const w = map.beachWidth;
    return [w + 4, w + 0.5 + k * 1.3, w - 2.5 + k * 2.2, 5, 2.6, 0].map(
      (inset) => at(a, inset),
    );
  };
  const bands: [Surface, number, number][] = [
    ['grass', LOOK.grass, 0xa9c36c],
    ['grass', 0xa9c36c, LOOK.sand],
    ['sand', LOOK.sand, LOOK.sand],
    ['sand', LOOK.sand, LOOK.wetSand],
    ['sand', LOOK.wetSand, LOOK.wetSand],
  ];
  for (let i = 0; i < steps; i++) {
    const p = edge(i);
    const q = edge(i + 1);
    bands.forEach(([surf, outer, inner], b) => {
      ground.surf = surf;
      blendQuad(ground, [p[b], q[b], q[b + 1], p[b + 1]], 0.008, [
        outer,
        outer,
        inner,
        inner,
      ]);
    });
  }

  const groundMesh = new Mesh(ground.geometry(), createGroundMaterial());
  groundMesh.receiveShadow = true;
  group.add(groundMesh);
  const skirtMesh = new Mesh(
    skirt.geometry(),
    new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
  );
  group.add(skirtMesh);

  // sea (animated ripples + breathing foam) and the dressing: curbs, roundabouts, decals, rocks, pier
  const water = buildWater({ coast });
  group.add(water.group, buildCityDecor(island, map.coast));
  group.userData.animate = water.animate;
  return group;
}
