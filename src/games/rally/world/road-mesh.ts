import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Material,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from 'three';
import {
  applyRoadSurface,
  isRoadSurface,
  JUNCTION_OF,
  ROAD_SURFACE_LEN,
  type RoadSurfaceId,
  mapRoadCanopy,
  mapRoadTone,
} from '../engine/road-surface';
import { getTexture } from '../engine/textures';
import { facadePhotosReady } from '../engine/facade-textures';
import {
  gravelBase,
  gravelNodes,
  gravelShader,
  GRAVEL_DEFINES,
  setupGravelRibbon,
} from './gravel-road';
import {
  type PathDef,
  roadSurfaceAt,
  type RoadTexture,
} from '../maps/shared/types';
import { barrierMeshJob } from './barrier-mesh';
import { bridgeMeshJob } from './bridge-mesh';
import { culvertMeshJob } from './culvert-mesh';
import { ditchPipeMeshJob } from './ditch-pipe-mesh';
import { cutWallMeshJob } from './cut-wall-mesh';
import { rockCutMeshJob } from './rock-cut-mesh';
import { roadMarkingsMesh } from './road-markings';
import { aerialwayMeshJob } from './aerialway-mesh';
import { powerLineMeshJob } from './power-line-mesh';
import { railMeshJob } from './rail-mesh';
import { streetDetailMeshJob } from './street-detail-mesh';
import { newRoadQuery, type RoadSample } from './road';
import {
  KERBED_TEX,
  mudAt,
  roadWear,
  type Wear,
  WEAR_TEX,
  type WearMouth,
} from './road-wear';
import { hashString, Rng } from '../../../shared/rng';
import { countryWear, crackClimb, mapPaving } from '../engine/paving';
import { countrySpots, markedSpots, ribbonWear } from './stage-wear';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { netMaterial } from './v2/net-material';
import { SPLAT_DIRT, SPLAT_GRAVEL, SPLAT_ROCK } from './terrain-gen';
import { gantryMeshJob } from './gantry-mesh';
import { goreMeshJob } from './gore-mesh';
import {
  type Junction,
  type JunctionFillet,
  MOUTH_TEX,
  mouthFillets,
  mouthJunctions,
  pathTexture,
} from './junctions';
import { plazaMeshJob } from './plaza-mesh';
import { mergePaint } from './merge-paint';
import { junctionGlyphs } from './street-glyphs';
import { baseTexture, hasMarkings, straightJoint } from './street-markings';
import { type MarkRow, MarkingBuilder } from './street-markings-mesh';
import { stageSignMeshJob } from './stage-sign-mesh';
import { buildingMeshJob } from './building-mesh';
import { waterMeshJob } from './water-mesh';
import {
  filledStageLines,
  linedMaterial,
  syncLined,
} from './v2/stage-line-shader';
import {
  mudTracksMesh,
  netGeometry,
  netMeshes,
  plainTwin,
  stageEdges,
  turnTracksMesh,
} from './v2/mesh';
import {
  type NetGeometry,
  type PackedGeometry,
  unpackNetwork,
} from './v2/net-geometry';
import { landmarkGroup, type Landmarks } from './landmark-parts';
import { reedBedMeshJob } from './reed-bed';
import { nearStageRoad } from '../maps/shared/near-roads';
import type { World } from './world';
import { GroundTerrain } from './heightfield';
import { newPathQuery } from './real-data';
import { FOOT_WIDTH } from './terrain-gen';
import {
  SKIRT_DEPTH,
  SKIRT_LEAN,
  SKIRT_W,
  skirtU,
  STAGE_EDGE,
} from './road-slab';

/**
 * Road surface ribbon. Vertices sample the terrain generator (so the ribbon hugs
 * the carved terrain including the crown) and polygon offset keeps it on top
 * without z-fighting. Split into ~64 m segments so frustum culling works.
 *
 * Texture u runs across the road (0 = right edge, 1 = left edge), v along it.
 */
const ACROSS = [-1.04, -0.66, -0.33, 0, 0.33, 0.66, 1.04];
/** Metres of road per texture repeat (the parkway tile holds one 3 m dash + 9 m gap of the lane line). */
export const texLength = (t: RoadTexture): number =>
  t === 'road_parkway' || t === 'road_street4'
    ? 12
    : t === 'road_street' ||
        t === 'road_city' ||
        t === 'asphalt_street' ||
        t === 'asphalt_highway'
      ? 8
      : 7;
export { pathTexture };
const SEGMENT = 64; // samples per mesh
/** Segments whose wear shares a mesh. */
const WEAR_RUN = 16;
/** Stage tiles of old asphalt, which carry a country road's wear (not the re-laid `road_tarmac_new`). */
const OLD_TEX: ReadonlySet<string> = new Set([
  'road_tarmac',
  'road_tarmac_kerbed',
  'road_tarmac_lines',
  'road_tarmac_plain',
  'road_tarmac_plain_kerbed',
]);

const roadMaterials = new Map<string, MeshStandardMaterial>();

/**
 * Shared road material per texture. `layer` 0 = stage road, 2 = mainline highway ribbons (lane
 * markings), 1 = other roads: where ribbons overlap (junctions, merging ramps) the lower number wins. 3 = a road
 * drawn over the stage road (the real road running straight on where the stage road turns off it).
 */
export function getRoadMaterial(
  texture: RoadTexture | RoadSurfaceId = 'road',
  layer = 0,
  junction?: RoadSurfaceId,
  /** A road section's own tone (`RoadDef.sections[].tone`). */
  tone = 1,
): MeshStandardMaterial {
  // The stage road's rally tarmac wears (world/road-wear.ts; its mesh has the attributes).
  const wear = layer === 0 && WEAR_TEX.has(texture);
  // (the map's own tone too: a second map built in the same page gets its own materials)
  const key = `${texture}:${layer}:${junction ?? ''}:${tone}:${mapRoadTone()}:${mapRoadCanopy()}:${mapPaving()}`;
  let m = roadMaterials.get(key);
  if (!m) {
    const baked = isRoadSurface(texture);
    const gravel = texture === 'road';
    m = new MeshStandardMaterial({
      // Baked asphalt (engine/road-surface.ts) brings its own normal + roughness maps and tone variation.
      ...(gravel
        ? gravelBase()
        : baked
          ? {}
          : {
              map: getTexture(texture),
              // Relief from the texture itself: gravel stones / tarmac grain catch a low sun.
              bumpMap: getTexture(texture),
              bumpScale: 1.2,
              roughness: 0.86,
            }),
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor:
        layer === 3 ? -4 : layer === 0 ? -3 : layer === 2 ? -2 : -1,
      polygonOffsetUnits:
        layer === 3 ? -8 : layer === 0 ? -6 : layer === 2 ? -4 : -2,
    });
    // Canopy shadows beyond the shadow map; a wet tarmac film is glossier than wet gravel (engine/world-shading.ts).
    m.defines = {
      RALLY_GROUND: 1,
      RALLY_WET: baked || texture === 'road' ? 0.15 : 0.4,
      RALLY_PUDDLES: 1,
      // (none on this map's roads, nor the forest floor's dark pools under the crowns: `RoadDef.noCanopyShade`)
      ...(mapRoadCanopy()
        ? {}
        : { RALLY_NO_CANOPY: 1, RALLY_NO_FLOOR_SHADE: 1 }),
    };
    if (baked)
      applyRoadSurface(
        m,
        texture,
        junction ?? JUNCTION_OF[texture],
        wear,
        tone,
      );
    // The gravel is the terrain's own (world/gravel-road.ts), blended into the verge at its edges.
    if (gravel) setupGravelRibbon(m);
    roadMaterials.set(key, m);
  }
  return m;
}

/** Metres of asphalt next to a gravel section that cars have dusted with gravel (more along the wheel paths). */
const DIRT_LEN = 16;
const DIRT_WHEEL_LEN = 26;

/**
 * Where the stage road changes between baked asphalt and gravel, a layer of the gravel texture (same UVs as the gravel
 * ribbon, so it carries on without a seam) over the last metres of asphalt: patchy, densest at the change and
 * fading out, furthest along the wheel paths, like the gravel and dust cars drag onto the tarmac. It carries the
 * ribbon's wheel tracks too (`grX` from the same driven `line`, interpolated as `Road.at`).
 */
function surfaceFadeMesh(world: World, line: Float32Array): Mesh | null {
  const road = world.map.road;
  const changes: { at: number; dir: 1 | -1 }[] = [];
  for (const sec of road.sections ?? []) {
    const before = roadSurfaceAt(road, sec.from - 0.01).texture;
    const after = roadSurfaceAt(road, sec.from).texture;
    // dir: which way the asphalt lies from the change
    if (before === 'road' && isRoadSurface(after))
      changes.push({ at: sec.from, dir: 1 });
    else if (after === 'road' && isRoadSurface(before))
      changes.push({ at: sec.from, dir: -1 });
  }
  if (!changes.length) return null;
  const hf = world.analytic;
  const nTmp = new Vector3();
  const cols = ACROSS.length;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const dw: number[] = [];
  const grX: number[] = [];
  const idx: number[] = [];
  const STEP = 0.5;
  const samples = world.road.samples;
  for (const { at, dir } of changes) {
    const rows = Math.ceil((DIRT_WHEEL_LEN + 1) / STEP) + 1;
    const base = pos.length / 3;
    for (let r = 0; r < rows; r++) {
      // from 1 m into the gravel to the end of the dust on the asphalt
      const t = -1 + r * STEP;
      const d = at + dir * t;
      const s = world.road.at(d);
      const onBridge = !!world.road.bridgeAt(d);
      // The driven line at s (Road.at's interpolation).
      const lf = (s.dist / world.road.length) * (samples.length - 1);
      const li = Math.min(samples.length - 2, Math.floor(lf));
      const ln = line[li] + (line[li + 1] - line[li]) * (lf - li);
      for (const a of ACROSS) {
        const lat = a * s.halfWidth;
        const x = s.x + s.tz * lat;
        const z = s.z - s.tx * lat;
        const deck = onBridge ? world.gen.deckHeightAt(x, z) : NaN;
        pos.push(x, (Number.isNaN(deck) ? hf.height(x, z) : deck) + 0.025, z);
        // (on a deck the ground below is the channel / street under it: its slopes are not the road's)
        if (Number.isNaN(deck)) hf.normal(x, z, nTmp);
        else nTmp.set(0, 1, 0);
        nor.push(nTmp.x, nTmp.y, nTmp.z);
        uv.push(1 - (a + 1.04) / 2.08, d / texLength('road'));
        grX.push(lat - ln, s.halfWidth - Math.abs(lat), ln);
        // wheel paths at about a third of the width either side of the centre
        const wheel = Math.max(0, 1 - Math.abs(Math.abs(a) - 0.45) / 0.3);
        const len = DIRT_LEN + (DIRT_WHEEL_LEN - DIRT_LEN) * wheel;
        const f = Math.max(0, 1 - Math.max(0, t) / len);
        dw.push(f);
      }
    }
    for (let r = 0; r < rows - 1; r++)
      for (let c = 0; c < cols - 1; c++) {
        const a = base + r * cols + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        // rows run against the road's direction where the asphalt lies behind the change
        if (dir > 0) idx.push(a, d, e, a, e, b);
        else idx.push(a, e, d, a, b, e);
      }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('dw', new BufferAttribute(new Float32Array(dw), 1));
  g.setAttribute('grX', new BufferAttribute(new Float32Array(grX), 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new MeshStandardMaterial({
    ...gravelBase(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -8,
  });
  m.defines = {
    ...GRAVEL_DEFINES,
    GR_TRACKS: 1,
    RALLY_WET: 0.15,
    RALLY_PUDDLES: 1,
  };
  m.onBeforeCompile = (shader, renderer) => {
    Material.prototype.onBeforeCompile.call(m, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float dw;
        varying float vDw;
        varying vec2 vDXZ;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vDw = dw;
        vDXZ = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vDw;
        varying vec2 vDXZ;
        float dfHash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
        float dfNoise( vec2 p ) {
          vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( dfHash( i ), dfHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( dfHash( i + vec2( 0.0, 1.0 ) ), dfHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          // patches (2 m), ragged at the stone scale (0.3 m)
          float n = 0.65 * dfNoise( vDXZ / 2.0 ) + 0.35 * dfNoise( vDXZ / 0.3 + 5.0 );
          float cover = smoothstep( n - 0.12, n + 0.12, vDw * 1.15 );
          // a thin film of dust between the patches
          diffuseColor.a *= max( cover, 0.5 * vDw );
        }`,
      );
    // The ribbon's gravel, so it carries on without a seam.
    gravelShader(shader, false);
  };
  gravelNodes(m, { fade: false, dust: true, litter: false });
  m.customProgramCacheKey = () => 'gravel-road-fade';
  const mesh = new Mesh(g, m);
  mesh.name = 'surfaceFade';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 1;
  return mesh;
}

/** Milliseconds each road mesh job took (diagnostics, also on `globalThis.__roadJobMs`). */
export const roadJobMs: Record<string, number> = {};
(globalThis as { __roadJobMs?: Record<string, number> }).__roadJobMs =
  roadJobMs;

/** Run a time-sliced job, adding the time spent inside it (not the frames between slices) to `roadJobMs[name]`. */
function* timed<T>(name: string, job: Generator<void, T>): Generator<void, T> {
  for (;;) {
    const t = performance.now();
    const r = job.next();
    roadJobMs[name] = (roadJobMs[name] ?? 0) + performance.now() - t;
    if (r.done) return r.value;
    yield;
  }
}

export function buildRoadMesh(world: World): Group {
  const job = roadMeshJob(world);
  let r = job.next();
  while (!r.done) r = job.next();
  return r.value;
}

/** What the terrain worker makes for the road mesh (`TerrainJobs`), on its way; null = it could not make it. */
export interface NetFromWorker {
  network: Promise<NetGeometry<PackedGeometry> | null>;
  /** (undefined: the map has none a worker can build) */
  landmarks?: Promise<Landmarks | null>;
}
/** Longer than the page would take to make the network itself, even on a slow phone. */
const WORKER_WAIT_MS = 60_000;

/**
 * buildRoadMesh in slices of about `sliceMs` with `pause` awaited between them (the game's load, the map viewer): the
 * loading bar keeps moving and no single task freezes the tab. Same meshes as buildRoadMesh; with `first`, without the
 * roads that wait for the car to come near (`NetworkDef.loadFirst`, world/far-roads.ts). `net`: that first part of the
 * network as a worker makes it.
 */
export async function buildRoadMeshSliced(
  world: World,
  pause: () => Promise<void>,
  first = false,
  net?: NetFromWorker,
  sliceMs = 25,
): Promise<Group> {
  // (the street space's baked heights, loading since the world was made)
  await world.streetSpaceReady;
  const job = roadMeshJob(world, first, net);
  let r = job.next();
  while (!r.done) {
    if (r.value) {
      // (nothing left to do here but wait for the worker: the bar keeps moving. One that stays silent is given up on)
      let ready = false;
      const wait = r.value.then(() => (ready = true));
      const giveUp = performance.now() + WORKER_WAIT_MS;
      while (!ready && performance.now() < giveUp) {
        await Promise.race([wait, new Promise((go) => setTimeout(go, 100))]);
        await pause();
      }
      r = job.next();
      continue;
    }
    const until = performance.now() + sliceMs;
    while (!r.done && !r.value && performance.now() < until) r = job.next();
    if (!r.done) await pause();
  }
  return r.value;
}

/** A junction mouth: the side road, its rounded corners, their dust strips and the pad outline (see `junctionMouths`). */
interface Mouth {
  j: Junction;
  fillets: JunctionFillet[];
  /** Per fillet: its arc moved `band` inside (the inner edge of its dust strip). */
  inners: number[][][];
  /** Width of the dust strip round each curve (m). */
  band: number;
  /** The pad: both corners and the side road's first metres, from one stage edge up the side road and back. */
  outline: number[][];
  /** The side road's texture. */
  tex: RoadTexture;
  /** Metres over which the surfaces round the pad fade back to their own texture. */
  fade: number;
  /** Bounding box of the outline grown by `fade`. */
  box: [number, number, number, number];
  /** An older side road's own asphalt up to the stage road's edge (`NetworkDef.seamMouths`): the stage keeps its own. */
  seam: boolean;
}

/**
 * Metres over which the road surfaces blend from the world-aligned junction asphalt back to their own texture (over
 * two side road rows, PATH_STEP). Painted lines (a lined stage road, a street's centre line) end within LINE_FADE, as
 * real lines stop at a mouth instead of wearing away.
 */
const BLEND_FADE = 6;
const LINE_FADE = 2;
/** Stage road textures with painted lines. */
const LINED = new Set<RoadTexture>(['road_tarmac_lines', 'road_tarmac_new']);

/** A lane turning off flat leaves the stage road's edge up to this far (m) along it from where v1 had it leave. */
const FLAT_REACH = 25;
/**
 * A path's junction the network meets the stage road at too (`NetworkDef.pathsKept`): the network draws it. (A lane
 * turning off flat: the two lines lie beside each other, their points on the stage road's edge far apart along it.)
 */
const drawnByNet = (world: World, j: Junction): boolean =>
  !!world.gen.net?.pathsKept &&
  world.sideMouths.some((s) => {
    const [x, z] = [s.x - j.x, s.z - j.z];
    const near = j.width + 4;
    const off = Math.hypot(x, z);
    return (
      off < near ||
      (j.surface === 'tarmac' &&
        s.side === j.side &&
        off < FLAT_REACH &&
        s.dx * j.dx + s.dz * j.dz > 0.95 &&
        Math.abs(x * j.dz - z * j.dx) < near)
    );
  });

/**
 * Junction mouths of plain tarmac side roads and city streets (`MOUTH_TEX`) on the stage road (not on a plaza, which
 * is the junction box of its own streets). Exported for the kerb returns round the corners (street-detail-mesh.ts).
 *
 * How the mouth is surfaced (the usual answer for spline roads: one surface the crossing roads blend into, as terrain
 * virtual texturing / blend masks do it): every road surface there (stage road edge, side road, corners) fades within
 * `BLEND_FADE` of the pad into the same world-aligned asphalt (`road_tarmac_junction`, sampled by world XZ in the road
 * shader, weight in the `jw` attribute), so where they meet they are one continuous surface with no seams, folds or
 * wheel paths running into the stage road. The gravel dust runs round each curve.
 */
const mouthCache = new WeakMap<World, Mouth[]>();
export function junctionMouths(world: World): Mouth[] {
  const cached = mouthCache.get(world);
  if (cached) return cached;
  const city = world.map.cityStreets;
  const mouths = mouthJunctions(
    // (a v2 network under the map's own stage ribbon: its side ways' mouths, `NetworkDef.sideMouths`)
    world.gen.net?.stageRibbon
      ? // (`NetworkDef.pathsKept`: a path's junction the network meets the stage at too is the network's mouth here;
        // theirs would double it. A lane the network does not draw keeps its own)
        [
          ...world.gen.junctions.filter(
            (j) =>
              !drawnByNet(world, j) &&
              !world.gen.paths?.paths[j.path]?.modelled,
          ),
          ...world.sideMouths,
        ]
      : world.gen.junctions,
    world.road,
    world.map,
    (pi) => world.gen.isParkwayLane(pi),
    (x, z) => world.gen.plazas.inside(x, z, 2),
  ).map((j) => {
    const fillets = mouthFillets(j, world.road);
    const band = 0.18 * j.width;
    const radius = Math.min(8, Math.max(4, j.width * 1.4));
    const nx0 = -j.dz;
    const nz0 = j.dx;
    const inners: number[][][] = [];
    // Each side's pad edge, from the stage road up the side road: the inner edge of its dust strip, or (no fillet)
    // the side road's edge `band` inside, so its own dusty edge still shows.
    const sides = new Map<number, number[][]>();
    for (const f of fillets) {
      const n = f.arc.length;
      const [mx, mz] = [
        (f.arc[0][0] + f.arc[n - 1][0]) / 2,
        (f.arc[0][1] + f.arc[n - 1][1]) / 2,
      ];
      const inner = f.arc.map(([x, z], k) => {
        const [ax, az] = f.arc[Math.max(0, k - 1)];
        const [bx, bz] = f.arc[Math.min(n - 1, k + 1)];
        const tl = Math.hypot(bx - ax, bz - az) || 1;
        let nx = -(bz - az) / tl;
        let nz = (bx - ax) / tl;
        // Inside = away from the chord's middle (the curve bows from the chord towards the corner).
        if (nx * (mx - x) + nz * (mz - z) > 0) [nx, nz] = [-nx, -nz];
        return [x + nx * band, z + nz * band];
      });
      inners.push(inner);
      const sd = (f.c[0] - j.x) * nx0 + (f.c[1] - j.z) * nz0 >= 0 ? 1 : -1;
      sides.set(sd, inner);
    }
    for (const sd of [1, -1])
      if (!sides.has(sd)) {
        const e = (sd * j.width) / 2 - sd * band;
        const ex = j.x + nx0 * e;
        const ez = j.z + nz0 * e;
        const line: number[][] = [];
        for (let d = -2; d <= radius + 1e-6; d += radius / 4)
          line.push([ex + j.dx * d, ez + j.dz * d]);
        sides.set(sd, line);
      }
    let outline = [...sides.get(1)!, ...[...sides.get(-1)!].reverse()];
    // (a v2 network's side way: its mouth's own paving, `stageMouth` - the stage edge blends into exactly the pad
    // drawn there, not into a v1 outline beside it with the edge's dusty band left showing between the two)
    const at = j.path === -1 ? netMouth(world, j) : undefined;
    const pad = at?.outline;
    if (pad) outline = pad;
    const xs = outline.map((q) => q[0]);
    const zs = outline.map((q) => q[1]);
    const tex = pathTexture(j.kind, j.width, city);
    // (a v2 mouth's pad has no dust strip round its corners: the stage edge's dusty band fades out over the full
    // reach, not ending as a strip beside the pad)
    const fade =
      (tex === 'road_tarmac' || pad) &&
      // (the map's own tile: where the network paints its lines they stop as the tile's did, `stageLines`)
      !LINED.has(roadSurfaceAt(world.map.road, j.along).texture)
        ? BLEND_FADE
        : LINE_FADE;
    const box: Mouth['box'] = [
      Math.min(...xs) - fade,
      Math.min(...zs) - fade,
      Math.max(...xs) + fade,
      Math.max(...zs) + fade,
    ];
    const seam = !!at?.seam;
    return { j, fillets, inners, band, outline, tex, fade, box, seam };
  });
  mouthCache.set(world, mouths);
  return mouths;
}

/** The v2 network's mouth paving (`Junction.mouth`) holding a side way's v1 junction point (`World.sideMouths`). */
function netMouth(
  world: World,
  j: Junction,
): { outline: number[][]; seam: boolean } | undefined {
  const net = world.gen.net;
  if (!net) return undefined;
  const px = j.x + j.dx;
  const pz = j.z + j.dz;
  for (const m of net.junctions) {
    if (!m.mouth) continue;
    if (px < m.minX || px > m.maxX || pz < m.minZ || pz > m.maxZ) continue;
    const o = m.poly;
    let inside = false;
    for (let a = 0, b = o.length - 2; a < o.length; b = a, a += 2)
      if (
        o[a + 1] > pz !== o[b + 1] > pz &&
        px < ((o[b] - o[a]) * (pz - o[a + 1])) / (o[b + 1] - o[a + 1]) + o[a]
      )
        inside = !inside;
    if (!inside) continue;
    const out: number[][] = [];
    for (let k = 0; k < o.length; k += 2) out.push([o[k], o[k + 1]]);
    return { outline: out, seam: net.seamMouths.has(m.mouth.way.id) };
  }
  return undefined;
}

/** The point lies within `pad` m of a mouth's box (the junction's carve round it folds the terrain). */
function nearMouth(
  mouths: Mouth[],
  x: number,
  z: number,
  pad: number,
): boolean {
  return mouths.some(
    ({ box: [x0, z0, x1, z1] }) =>
      x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad,
  );
}

/** The point lies in the box of a straight-on mouth (`Junction.through`). */
function nearThrough(mouths: Mouth[], x: number, z: number): boolean {
  return mouths.some(
    ({ j, box: [x0, z0, x1, z1] }) =>
      j.through && x > x0 && x < x1 && z > z0 && z < z1,
  );
}

/**
 * Weight of the world-aligned junction asphalt at a point: 1 on a pad, fading to 0 `fade` away from it. `seams`: the
 * mouths with a seam at the stage road's edge (`Mouth.seam`) too, or those alone; without it they have no weight.
 */
function junctionBlend(
  mouths: Mouth[],
  x: number,
  z: number,
  seams?: 'too' | 'only',
): number {
  let w = 0;
  for (const m of mouths) {
    if (m.seam ? !seams : seams === 'only') continue;
    const [x0, z0, x1, z1] = m.box;
    if (x < x0 || x > x1 || z < z0 || z > z1) continue;
    const o = m.outline;
    let inside = false;
    let d2 = Infinity;
    for (let i = 0, k = o.length - 1; i < o.length; k = i++) {
      const [ax, az] = o[k];
      const [bx, bz] = o[i];
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
        inside = !inside;
      const ex = bx - ax;
      const ez = bz - az;
      const t = Math.max(
        0,
        Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)),
      );
      d2 = Math.min(d2, (ax + ex * t - x) ** 2 + (az + ez * t - z) ** 2);
    }
    if (inside) return 1;
    const f = Math.max(0, 1 - Math.sqrt(d2) / m.fade);
    w = Math.max(w, f * f * (3 - 2 * f));
  }
  return w;
}

/**
 * The junction asphalt's weight at a point (`junctionBlend` over the world's mouths): a v2 side way under the map's own
 * stage ribbon (`NetworkDef.sideMouths`) fades into its mouth as a v1 side road does (v2/mesh-ways.ts `waySurface`).
 */
export function mouthBlendAt(
  world: World,
  x: number,
  z: number,
  seams?: 'too' | 'only',
): number {
  return junctionBlend(junctionMouths(world), x, z, seams);
}

/** Side road kinds that carry vehicles out onto the stage road (mud), by how much; other dirt ways wash gravel out. */
const MUD_KINDS: Record<string, number> = {
  track: 0.85,
  unclassified: 0.7,
  service: 0.6,
  residential: 0.6,
  tertiary: 0.6,
};

/**
 * Another paving at (x, z) at about height `y` beside the map's own stage ribbon (`NetworkDef.stageRibbon`): a network
 * road (a lane of a channelised junction, a side road's mouth pad) or a landmark's asphalt or kerbed island. The ribbon's
 * edge there neither crumbles (`stageRoadWear`) nor drops a skirt (a dark seam line along the joint).
 */
function pavedOnNet(world: World, x: number, z: number, y: number): boolean {
  const net = world.gen.net;
  const field = world.gen.netField;
  if (!net?.stageRibbon) return false;
  if (
    field &&
    (field.pavedByOther(x, z, y, net.stage) ||
      field.occupied(x, z, 0, false, true))
  )
    return true;
  return world.landmarks.some((l) => {
    const id = l.surfaceAt?.(x, z);
    return id === 'tarmac' || id === 'concrete' || !!l.pavedBesideRoad?.(x, z);
  });
}

/** Past the stage road's edge (m): where another paving there closes its verge (`stageRoadWear`). */
const PAVED_PROBE = [0.3, 0.9];
/** Samples (~1 m) either side of such a paving that stay closed. */
const PAVED_HOLD = 3;
/**
 * The verge value of an edge closed by such a paving: byte 1 in `rwC` (no crumble at this looseness), which the shader reads
 * as "paved beside": no litter blown against an edge another paving carries on from (`ROAD_WEAR_FRAGMENT`).
 */
const PAVED_VERGE = 1 / 255;
/**
 * Samples (~1 m each) past such an edge over which the litter thins in again: bytes 2 .. LITTER_FADE in `rwC`, read
 * by the shader (`ROAD_WEAR_FRAGMENT`).
 */
const LITTER_FADE = 5;
/** A verge as its `rwC` byte: bytes 1 .. LITTER_FADE are kept for a paved edge and its fade. */
const vergeByte = (v: number): number => {
  const b = Math.round(255 * v);
  // (the verges are Float32: compare as such)
  return b >= 1 && b <= LITTER_FADE && v !== Math.fround(b / 255)
    ? LITTER_FADE + 1
    : b;
};
/**
 * The stage road's rally wear (world/road-wear.ts) when it has rally tarmac: the verge each side (what is beside the
 * edge: bare earth / gravel gives more than grass; nothing on a deck, a kerbed street or behind a barrier) and the dirt
 * mouths (tracks bring mud, paths wash gravel out, more where they come down to the road).
 */
function stageRoadWear(world: World, line: Float32Array): Wear | null {
  const road = world.map.road;
  const samples = world.road.samples;
  if (!samples.some((s) => WEAR_TEX.has(roadSurfaceAt(road, s.dist).texture)))
    return null;
  const n = samples.length;
  const vergeL = new Float32Array(n);
  const vergeR = new Float32Array(n);
  const gen = world.gen;
  const nTmp = new Vector3();
  const splat = [0, 0, 0, 0];
  const STEP = 4;
  const at = (i: number, side: 1 | -1): number => {
    const s = samples[i];
    const tex = roadSurfaceAt(road, s.dist).texture;
    if (
      !WEAR_TEX.has(tex) ||
      KERBED_TEX.has(tex) ||
      world.road.bridgeAt(s.dist)
    )
      return 0;
    const net = gen.net;
    const e = side * (s.halfWidth + 0.4);
    const ex = s.x + s.tz * e;
    const ez = s.z - s.tx * e;
    // (a v2 side way's mouth under the map's own ribbon: no crumbled edge where the edge fades into its pad - the
    // dust ran on along the edge beside the pad's corner as a beige strip, the hotel lane at Vodno 446 m)
    const mouth = net?.stageRibbon
      ? junctionBlend(junctionMouths(world), ex, ez, 'too')
      : 0;
    if (mouth >= 1) return PAVED_VERGE;
    const lat = side * (s.halfWidth + road.shoulder + 0.8);
    const x = s.x + s.tz * lat;
    const z = s.z - s.tx * lat;
    world.analytic.normal(x, z, nTmp);
    gen.splat(x, z, 1 - nTmp.y, Math.abs(lat), s.halfWidth, splat);
    const bare = Math.min(
      1,
      splat[SPLAT_DIRT] + splat[SPLAT_ROCK] + splat[SPLAT_GRAVEL],
    );
    return (0.55 + 0.45 * bare) * (1 - mouth);
  };
  // Another road's paving against the edge - a lane of a channelised junction beside it, a side road's mouth pad, a
  // landmark's asphalt or kerbed island: no verge to crumble. Probed every sample just past the edge and a little
  // further, and held PAVED_HOLD samples either side, so the crumble never runs on along the joint between the two
  // pavings (dark crack lines and earth-coloured bites across the hairpin's junction on Vodno).
  const pavedBeside = (i: number, side: 1 | -1): boolean => {
    const s = samples[i];
    for (const d of PAVED_PROBE) {
      const e = side * (s.halfWidth + d);
      if (pavedOnNet(world, s.x + s.tz * e, s.z - s.tx * e, s.y)) return true;
    }
    return false;
  };
  for (const side of [1, -1] as const) {
    const out = side > 0 ? vergeL : vergeR;
    let prev = at(0, side);
    for (let i = 0; i < n; i += STEP) {
      const next = at(Math.min(n - 1, i + STEP), side);
      for (let k = 0; k < STEP && i + k < n; k++)
        out[i + k] = prev + ((next - prev) * k) / STEP;
      prev = next;
    }
    if (gen.net?.stageRibbon) {
      const paved = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (pavedBeside(i, side)) paved[i] = 1;
      for (let i = 0; i < n; i++)
        if (paved[i])
          for (
            let k = Math.max(0, i - PAVED_HOLD);
            k <= Math.min(n - 1, i + PAVED_HOLD);
            k++
          )
            out[k] = PAVED_VERGE;
    }
    // A barrier at the edge: no wheel goes off there. A kerb strip or lined gutter at the edge (kinds 'edge' / 'gutter')
    // closes it: no crumbled edge on the asphalt, the loose ground lies beyond the strip.
    for (const b of world.barrierRuns)
      if (b.path === undefined && b.side === side) {
        const k = b.rule.kind;
        const closed = k === 'edge' || (k === 'gutter' && b.rule.offset < 1);
        for (
          let i = Math.max(0, Math.floor(b.from));
          i <= Math.min(n - 1, b.to);
          i++
        )
          // (a paved edge stays one)
          if (out[i] !== Math.fround(PAVED_VERGE)) out[i] *= closed ? 0 : 0.15;
      }
    // Either side of a paved edge the litter thins in again (it ended square across the road's edge band).
    if (gen.net?.stageRibbon)
      for (let i = 0; i < n; i++)
        if (out[i] === Math.fround(PAVED_VERGE))
          for (let k = 1; k < LITTER_FADE; k++)
            for (const o of [i - k, i + k])
              if (out[o] > (1 + k) / 255) out[o] = (1 + k) / 255;
  }
  const mouths: WearMouth[] = [];
  for (const j of gen.junctions) {
    if (j.surface !== 'dirt') continue;
    const tex = roadSurfaceAt(road, j.along).texture;
    if (!WEAR_TEX.has(tex) || KERBED_TEX.has(tex)) continue;
    const mud = MUD_KINDS[j.kind];
    if (mud !== undefined && j.width > FOOT_WIDTH) {
      mouths.push({
        along: j.along,
        side: j.side,
        width: j.width,
        vehicles: true,
        strength: mud,
      });
      continue;
    }
    // A path: gravel washed out of it, more where it comes down to the road (rain runs down it).
    const drop =
      gen.height(j.x + j.dx * 8, j.z + j.dz * 8) - gen.height(j.x, j.z);
    const foot = j.kind === 'footway' || j.kind === 'steps' ? 0.5 : 1;
    mouths.push({
      along: j.along,
      side: j.side,
      width: j.width,
      vehicles: false,
      strength: foot * (0.2 + 0.3 * Math.min(1, Math.max(0, drop / 1.2))),
    });
  }
  return roadWear({
    samples,
    line,
    reverse: !!world.stageDef.reverse,
    vergeL,
    vergeR,
    mouths,
    seed: hashString(world.map.id),
  });
}

/** Metres in from the stage road's edge over which it fades into the junction asphalt beside a lane laid with it. */
const BESIDE_FADE = 0.9;
const NO_BESIDE: readonly [boolean, boolean] = [false, false];
/**
 * Whether a lane laid with the stage road (`Template.stageTarmac`) lies against the stage road's edge at this sample,
 * [left, right].
 */
function besideLanes(world: World, s: RoadSample): [boolean, boolean] {
  const gen = world.gen;
  const out: [boolean, boolean] = [false, false];
  for (const side of [1, -1] as const) {
    const e = side * (s.halfWidth + 0.4);
    const x = s.x + s.tz * e;
    const z = s.z - s.tx * e;
    const w =
      gen.net && gen.netField
        ? gen.netField.pavedByOther(x, z, s.y, gen.net.stage)
        : undefined;
    // (under the map's own ribbon any other road paved against the edge - a merging way laid edge to edge, a side
    // road's pad, a car park's asphalt joined on to it - is one surface with it: no dusty rim across it, the side road
    // past Vodno's finish, its car parks)
    out[side > 0 ? 0 : 1] =
      !!w?.tpl.stageTarmac ||
      (!!gen.net?.stageRibbon &&
        (!!w ||
          !!gen.netField?.occupied(x, z, 0, false, true) ||
          world.landmarks.some((l) => !!l.pavedBesideRoad?.(x, z))));
  }
  return out;
}

/** Metres the driven line moves into a bend per 1/m of curvature (a 30 m radius bend: ~1 m towards the inside). */
const LINE_GAIN = 32;

/**
 * Lateral offset (m, + left) of the line cars drive along a gravel stage road: the middle on a straight (one lane), cut
 * towards the inside of a bend (curvature smoothed over ~30 m so the line starts turning in before the bend), kept so
 * the outer wheel stays ~0.3 m off the edge.
 */
function drivenLine(samples: readonly RoadSample[]): Float32Array {
  const n = samples.length;
  const out = new Float32Array(n);
  let lo = 0;
  let hi = 0;
  let sum = 0;
  let wsum = 0;
  const R = 16;
  for (let i = 0; i < n; i++) {
    const d = samples[i].dist;
    while (hi < n && samples[hi].dist <= d + R) {
      const w = Math.max(
        1e-3,
        (samples[Math.min(n - 1, hi + 1)].dist -
          samples[Math.max(0, hi - 1)].dist) /
          2,
      );
      sum += samples[hi].curvature * w;
      wsum += w;
      hi++;
    }
    while (samples[lo].dist < d - R) {
      const w = Math.max(
        1e-3,
        (samples[Math.min(n - 1, lo + 1)].dist -
          samples[Math.max(0, lo - 1)].dist) /
          2,
      );
      sum -= samples[lo].curvature * w;
      wsum -= w;
      lo++;
    }
    const k = wsum > 0 ? sum / wsum : 0;
    const lim = Math.max(0, samples[i].halfWidth - 1.1);
    out[i] = Math.max(-lim, Math.min(lim, k * LINE_GAIN));
  }
  return out;
}

/** The map's own paths are drawn beside its network's roads (`NetworkDef.pathsKept`, `farPaths`). */
const v1Ribbons = (world: World): boolean =>
  !!world.gen.net?.pathsKept || !!world.map.network?.farPaths;

/** The road mesh in steps; a promise among them is the wait for `net` (only when one is given). */
export function roadMeshJob(world: World): Generator<void, Group>;
export function roadMeshJob(
  world: World,
  first: boolean,
  net?: NetFromWorker,
): Generator<void | Promise<void>, Group>;
export function* roadMeshJob(
  world: World,
  first = false,
  net?: NetFromWorker,
): Generator<void | Promise<void>, Group> {
  world.analytic.remember(true);
  try {
    return yield* roadJob(world, first, net);
  } finally {
    world.analytic.remember(false);
  }
}

function* roadJob(
  world: World,
  first: boolean,
  fromWorker?: NetFromWorker,
): Generator<void | Promise<void>, Group> {
  // Road engine v2 (MapDef.network): the network draws every road, junction, wall and structure (world/v2/mesh.ts); the
  // stage road and path ribbons are left out, unless the map keeps its own stage ribbon on the network's surface
  // (`NetworkDef.stageRibbon`). A worker may still be at the network, so it comes last.
  const net = world.gen.net;
  const ribbons = new Group();
  if (!net || net.stageRibbon) yield* stageRoadJob(world, ribbons);
  // (`NetworkDef.pathsKept` / `farPaths`: the v1 ribbons too, where no network way covers them)
  const paths =
    !net || v1Ribbons(world)
      ? yield* timed('paths', pathMeshesJob(world))
      : undefined;
  if (paths) ribbons.add(paths);
  const rest = new Group();
  yield* restJob(world, rest, fromWorker?.landmarks);
  const group = new Group();
  group.name = 'road';
  if (net) {
    const got: { made?: NetGeometry | null } = {};
    if (fromWorker)
      yield fromWorker.network.then((r) => {
        got.made = r && unpackNetwork(r);
        if (r?.edges) net.worn?.take(r.edges);
      });
    const made = got.made ?? (yield* timed('net', netGeometry(world, first)));
    if (made) group.add(yield* timed('netMeshes', netMeshes(net, made)));
  }
  for (const m of [...ribbons.children]) group.add(m);
  // (the wheel tracks of turning cars, on all of them: `NetworkDef.wornJunctions`)
  for (const m of turnTracksMesh(world, group)) group.add(m);
  yield;
  // (and the dirt out of the unpaved lanes)
  for (const m of mudTracksMesh(world, group)) group.add(m);
  for (const m of [...rest.children]) group.add(m);
  return group;
}

/**
 * The stage road's surface at a distance along it as the ribbon lays it: the map's own (`RoadDef.sections`), or - where a
 * v2 network paints the stage road's lines on its curve (`NetworkDef.stageOnNetwork`) - its tile's lineless twin
 * (`Surfacing.plain`, v2/props.ts).
 */
function ribbonSurface(
  world: World,
  along: number,
): ReturnType<typeof roadSurfaceAt> {
  const at = roadSurfaceAt(world.map.road, along);
  if (!world.gen.net?.stageOnNetwork) return at;
  const plain = plainTwin(at.texture);
  return plain ? { ...at, texture: plain } : at;
}

/**
 * The stage ribbon's half widths per road sample, left and right (m): the samples' own, or under a network that draws
 * the stage (`NetworkDef.stageOnNetwork`) the network stage way's pavement edges there (`stageEdges`, v2/mesh.ts).
 */
function stageSides(world: World): { l: Float64Array; r: Float64Array } {
  const samples = world.road.samples;
  const net = world.gen.net;
  if (net?.stageOnNetwork) return stageEdges(net, samples);
  const l = new Float64Array(samples.length);
  samples.forEach((s, i) => (l[i] = s.halfWidth));
  return { l, r: l };
}

/**
 * The rows that draw the road's asphalt on past its last sample to `RoadDef.pavedTo`, about 1 m apart: the line eased
 * onto the target, its direction turned until the last row lies along `across`.
 */
function pavedOn(world: World): RoadSample[] {
  const def = world.map.road.pavedTo;
  const end = world.road.samples[world.road.samples.length - 1];
  if (!def) return [];
  const [x, z] = def.to;
  const length = Math.hypot(x - end.x, z - end.z);
  if (length > 10) return [];
  // (left = (tz, -tx): the tangent whose left is `across`)
  const [ax, az] = def.across;
  const a = Math.hypot(ax, az);
  const rows = Math.ceil(length);
  return Array.from({ length: rows }, (_, i) => {
    const t = (i + 1) / rows;
    const tx = end.tx + (-az / a - end.tx) * t;
    const tz = end.tz + (ax / a - end.tz) * t;
    const l = Math.hypot(tx, tz);
    return {
      ...end,
      x: end.x + (x - end.x) * t,
      z: end.z + (z - end.z) * t,
      dist: end.dist + length * t,
      tx: tx / l,
      tz: tz / l,
    };
  });
}

/** The stage road ribbon, one mesh per segment, and the dirt fade at its surface changes. */
function* stageRoadJob(world: World, group: Group): Generator<void> {
  const lines = filledStageLines(world);
  const samples = world.road.samples;
  // Analytic sampling: same values as the heightfield at grid points, without
  // generating the 1 m cache along the whole road at load.
  const hf = world.analytic;
  const nTmp = new Vector3();
  const cols = ACROSS.length;
  // Segment starts: every SEGMENT samples, plus a break where the road surface changes.
  const starts: number[] = [];
  for (let i = 0; i < samples.length - 1;) {
    starts.push(i);
    const at = ribbonSurface(world, samples[i].dist);
    let end = Math.min(samples.length - 1, i + SEGMENT);
    for (let j = i + 1; j <= end; j++) {
      const next = ribbonSurface(world, samples[j].dist);
      if (next.texture !== at.texture || next.tone !== at.tone) {
        end = j;
        break;
      }
    }
    i = end;
  }
  const mouths = junctionMouths(world);
  const net = world.gen.paths;
  const runOn = new Set<number>();
  // Start of each road drawn over the stage road (`widenEnd.over`), from its end out past the junction: the stage
  // road beside it is the junction asphalt (its own wheel paths start where it turns off).
  const overArms: { pts: [number, number][]; hw: number }[] = [];
  net?.paths.forEach((p, i) => {
    if (!p.widenEnd) return;
    // (not where the network draws the junction: the stage road runs on through it as at any side road)
    if (
      p.widenEnd.over &&
      world.gen.junctions.some((j) => j.path === i && drawnByNet(world, j))
    )
      return;
    runOn.add(i);
    if (!p.widenEnd.over) return;
    // (pts is flat x, z pairs)
    const n = p.pts.length / 2;
    const pt = (k: number): [number, number] => {
      const j = p.widenEnd!.atEnd ? n - 1 - k : k;
      return [p.pts[j * 2], p.pts[j * 2 + 1]];
    };
    const arm: [number, number][] = [pt(0)];
    for (let k = 1, d = 0; k < n && d < OVER_ARM + OVER_FADE; k++) {
      const q = pt(k);
      d += Math.hypot(q[0] - arm[k - 1][0], q[1] - arm[k - 1][1]);
      arm.push(q);
    }
    overArms.push({ pts: arm, hw: p.widenEnd.width / 2 });
  });
  const rpq = newPathQuery();
  // The road's half width on each side per sample (left, right): the map's own, or under a network that draws the
  // stage (`stageOnNetwork`) its stage way's pavement edges (a lane added along the road widens its side alone).
  const sides = stageSides(world);
  const line = drivenLine(samples);
  const tWear = performance.now();
  const wear = stageRoadWear(world, line);
  roadJobMs.wear = performance.now() - tWear;
  const density = countryWear();
  const halfAt = (s: number) =>
    sides.l[Math.min(samples.length - 1, Math.round(s))];
  const rng = new Rng(0x51a6e);
  const spots = density
    ? countrySpots(rng, 4, world.road.length - 4, halfAt, density, crackClimb)
    : [];
  // (the repairs the map marks itself, in the same scans: road-markings.ts leaves them to us)
  const marked = density
    ? markedSpots(rng, world.map.road.markings ?? [], halfAt)
    : [];
  // (the last segment also draws the asphalt past the road's end; what the road carries per sample holds its last value)
  const last = samples.length - 1;
  const rowsAt = [...samples, ...pavedOn(world)];
  const wearParts: BufferGeometry[] = [];
  for (const [si, start] of starts.entries()) {
    const end = starts[si + 1] ?? rowsAt.length - 1;
    const rows = end - start + 1;
    const segTex = ribbonSurface(world, samples[start].dist).texture;
    // (+ two skirt vertices per row after the grid: the slab's chamfer down into the verge on each side)
    const nv = rows * (cols + 2);
    const pos = new Float32Array(nv * 3);
    const nor = new Float32Array(nv * 3);
    const uv = new Float32Array(nv * 2);
    const jw = new Float32Array(nv);
    const grX = segTex === 'road' ? new Float32Array(nv * 3) : null;
    const worn = wear && WEAR_TEX.has(segTex);
    const rwA = worn ? new Float32Array(nv * 3) : null;
    const rwB = worn ? new Uint8Array(nv * 4) : null;
    const rwC = worn ? new Uint8Array(nv * 2) : null;
    const blends = !!JUNCTION_OF[segTex as RoadSurfaceId];
    // (`?lines=shader`, dev only: the network's stage lines drawn by this ribbon's shader; road distance + 1, lateral)
    const sl = lines ? new Float32Array(nv * 2) : null;
    for (let r = 0; r < rows; r++) {
      const s = rowsAt[start + r];
      const i = Math.min(start + r, last);
      const onBridge = !!world.road.bridgeAt(s.dist);
      // (a lane laid with the stage road beside its edge - the road widening at a channelised junction, `stageTarmac`:
      // the edge band, its line and dusty rim fade into the junction asphalt)
      const beside = blends ? besideLanes(world, s) : NO_BESIDE;
      // left = (tz, -tx)
      for (let c = 0; c < cols; c++) {
        // (this column's side: + left)
        const hw = ACROSS[c] >= 0 ? sides.l[i] : sides.r[i];
        const lat = ACROSS[c] * hw;
        const x = s.x + s.tz * lat;
        const z = s.z - s.tx * lat;
        const v = r * cols + c;
        pos[v * 3] = x;
        // On a bridge the deck is not the ground: sample it at the road edge for the verge columns.
        const lc = Math.max(-hw, Math.min(hw, lat));
        const deck = onBridge
          ? world.gen.deckHeightAt(s.x + s.tz * lc, s.z - s.tx * lc)
          : NaN;
        pos[v * 3 + 1] = (Number.isNaN(deck) ? hf.height(x, z) : deck) + 0.02;
        pos[v * 3 + 2] = z;
        // (on a deck the ground below is the channel / street under it: its slopes are not the road's)
        if (Number.isNaN(deck)) hf.normal(x, z, nTmp);
        else nTmp.set(0, 1, 0);
        nor[v * 3] = nTmp.x;
        nor[v * 3 + 1] = nTmp.y;
        nor[v * 3 + 2] = nTmp.z;
        uv[v * 2] = 1 - (ACROSS[c] + 1.04) / 2.08;
        if (sl) {
          sl[v * 2] = s.dist + 1;
          sl[v * 2 + 1] = lat;
        }
        // Gravel: metres across from the line cars drive (+ left), to the road's edge, and how far the line cuts into
        // the bend, for the wheel tracks and the loose gravel (world/gravel-road.ts).
        if (grX) {
          grX[v * 3] = lat - line[i];
          grX[v * 3 + 1] = hw - Math.abs(lat);
          grX[v * 3 + 2] = line[i];
        }
        // Rally wear: metres left of the centre, half width, driven line; dirt left / right, rubber, mud (0..255).
        if (rwA && rwB) {
          rwA[v * 3] = lat;
          rwA[v * 3 + 1] = hw;
          rwA[v * 3 + 2] = line[i];
          rwB[v * 4] = Math.round(255 * wear!.dirtL[i]);
          rwB[v * 4 + 1] = Math.round(255 * wear!.dirtR[i]);
          rwB[v * 4 + 2] = Math.round(255 * wear!.rub[i]);
          rwB[v * 4 + 3] = Math.round(255 * mudAt(wear!, i, lat, hw));
          rwC![v * 2] = vergeByte(wear!.vergeL[i]);
          rwC![v * 2 + 1] = vergeByte(wear!.vergeR[i]);
        }
        // Across a junction mouth the edge band fades into the junction asphalt (only the outer columns, out to
        // where the side road's pad dips under: the stage road's own wheel paths run on through the junction).
        if (blends)
          for (const a of overArms) {
            const f = overArmBlend(a.pts, a.hw, x, z);
            if (f > 0) jw[v] = Math.max(jw[v], f);
          }
        if (beside[lat >= 0 ? 0 : 1])
          jw[v] = Math.max(
            jw[v],
            Math.min(1, Math.max(0, 1 - (hw - Math.abs(lat)) / BESIDE_FADE)),
          );
        if (blends && Math.abs(ACROSS[c]) > 0.5) {
          jw[v] = Math.max(jw[v], junctionBlend(mouths, x, z));
          // A way running on from the stage road (`PathDef.widenEnd`) is one surface with it: no edge band across it.
          if (runOn.size) {
            net!.query(x, z, rpq, 'tarmac', (i) => runOn.has(i));
            if (rpq.found)
              jw[v] = Math.max(
                jw[v],
                Math.min(
                  1,
                  Math.max(0, (rpq.halfWidth + 1 - rpq.distance) / 1.5),
                ),
              );
          }
        }
        uv[v * 2 + 1] = s.dist / texLength(segTex);
      }
    }
    const idx: number[] = [];
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        // Winding chosen so the face normal points up (+Y) for a road heading +Z.
        idx.push(a, d, e, a, e, b);
      }
    }
    // The slab's skirts (world/road-slab.ts): from each edge column out and SKIRT_DEPTH down, the normal leaning out (on
    // a bridge deck, where the slab fades out, a lip straight down with the edge's own attributes).
    for (let r = 0; r < rows; r++) {
      const s = rowsAt[start + r];
      const i = Math.min(start + r, last);
      const onBridge = !!world.road.bridgeAt(s.dist);
      for (const side of [-1, 1]) {
        const e = r * cols + (side < 0 ? 0 : cols - 1);
        const k = rows * cols + r * 2 + (side < 0 ? 0 : 1);
        const top = pos[e * 3 + 1];
        const hw = side < 0 ? sides.r[i] : sides.l[i];
        const lat = side * (hw * STAGE_EDGE + SKIRT_W);
        let x = onBridge ? pos[e * 3] : s.x + s.tz * lat;
        let z = onBridge ? pos[e * 3 + 2] : s.z - s.tx * lat;
        // (none where a side road or a mouth corner carries on from the edge: the toe folds back onto it)
        const flush =
          !onBridge &&
          (world.slab.paved(x, z, 'stage') || pavedOnNet(world, x, z, top));
        if (flush) {
          x = pos[e * 3];
          z = pos[e * 3 + 2];
        }
        pos[k * 3] = x;
        pos[k * 3 + 1] = flush
          ? top
          : onBridge
            ? top - 0.02
            : top - SKIRT_DEPTH;
        pos[k * 3 + 2] = z;
        if (onBridge || flush)
          for (let i = 0; i < 3; i++) nor[k * 3 + i] = nor[e * 3 + i];
        else skirtNormal(side * s.tz, -side * s.tx, nor, k);
        // (the road's edge strip mirrored onto it; on the gravel its ragged edge carries on down: stones spilling over)
        uv[k * 2] = skirtU(uv[e * 2], 1 / (2.08 * hw));
        uv[k * 2 + 1] = uv[e * 2 + 1];
        jw[k] = jw[e];
        if (sl) {
          sl[k * 2] = sl[e * 2];
          sl[k * 2 + 1] = sl[e * 2 + 1];
        }
        if (grX) for (let i = 0; i < 3; i++) grX[k * 3 + i] = grX[e * 3 + i];
        if (rwA && rwB) {
          for (let n = 0; n < 3; n++) rwA[k * 3 + n] = rwA[e * 3 + n];
          for (let n = 0; n < 4; n++) rwB[k * 4 + n] = rwB[e * 4 + n];
          for (let n = 0; n < 2; n++) rwC![k * 2 + n] = rwC![e * 2 + n];
        }
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      const sr = rows * cols + r * 2;
      const er = r * cols;
      // right: skirt (outer) -> edge column 0; left: edge column cols - 1 -> skirt (as the grid, lower lateral first)
      idx.push(sr, sr + 2, er + cols, sr, er + cols, er);
      const lr = er + cols - 1;
      idx.push(lr, lr + cols, sr + 3, lr, sr + 3, sr + 1);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setAttribute('jw', new BufferAttribute(jw, 1));
    if (grX) g.setAttribute('grX', new BufferAttribute(grX, 3));
    if (sl) g.setAttribute('sl', new BufferAttribute(sl, 2));
    if (rwA && rwB) {
      g.setAttribute('rwA', new BufferAttribute(rwA, 3));
      g.setAttribute('rwB', new BufferAttribute(rwB, 4, true));
      g.setAttribute('rwC', new BufferAttribute(rwC!, 2, true));
    }
    g.setIndex(idx);
    g.computeBoundingSphere();
    const mat = getRoadMaterial(
      ribbonSurface(world, samples[start].dist).texture,
      0,
      undefined,
      ribbonSurface(world, samples[start].dist).tone,
    );
    const mesh = new Mesh(g, lines ? linedMaterial(mat, lines) : mat);
    if (lines) mesh.onBeforeRender = () => syncLined(mesh.material as Material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    // Before the terrain (0): its fragments under the road fail the depth test and are never shaded.
    mesh.renderOrder = -0.2;
    group.add(mesh);
    // Patches and cracks on the old asphalt (not on a re-laid stretch), draped on this stretch's own rows.
    const old =
      OLD_TEX.has(segTex) &&
      !roadSurfaceAt(world.map.road, samples[start].dist).relaid;
    const here = old ? [...spots, ...marked] : marked;
    if (here.length) {
      const g = ribbonWear(
        {
          dist: Array.from({ length: rows }, (_, r) => rowsAt[start + r].dist),
          lats: (r) => {
            const i = Math.min(start + r, last);
            return ACROSS.map((a) => a * (a >= 0 ? sides.l[i] : sides.r[i]));
          },
          at: (r, c) => {
            const v = (r * cols + c) * 3;
            return [pos[v], pos[v + 1], pos[v + 2]];
          },
        },
        here,
      );
      if (g) wearParts.push(g);
    }
    // (a few stretches' wear in one mesh: a draw call each would cost more than it culls)
    const material = netMaterial('wear');
    if (
      wearParts.length &&
      material &&
      (si % WEAR_RUN === WEAR_RUN - 1 || si === starts.length - 1)
    ) {
      const wearMesh = new Mesh(mergeGeometries(wearParts.splice(0)), material);
      wearMesh.geometry.computeBoundingSphere();
      wearMesh.receiveShadow = true;
      wearMesh.matrixAutoUpdate = false;
      wearMesh.renderOrder = -0.2;
      wearMesh.name = 'stage:wear';
      group.add(wearMesh);
    }
    yield;
  }
  const dirt = surfaceFadeMesh(world, line);
  if (dirt) group.add(dirt);
}

/** Everything but the stage road and path ribbons: barriers, kerbs, plazas, walls, bridges, buildings ... */
function* restJob(
  world: World,
  group: Group,
  fromWorker?: Promise<Landmarks | null>,
): Generator<void | Promise<void>> {
  const barriers = yield* timed('barriers', barrierMeshJob(world));
  if (barriers) group.add(barriers);
  const streets = yield* timed('streetDetail', streetDetailMeshJob(world));
  if (streets) group.add(streets);
  const gore = yield* timed('gore', goreMeshJob(world));
  if (gore) group.add(gore);
  const plazas = yield* timed('plazas', plazaMeshJob(world));
  if (plazas) group.add(plazas);
  const power = yield* timed('powerLines', powerLineMeshJob(world));
  if (power) group.add(power);
  const aerial = yield* timed('aerialways', aerialwayMeshJob(world));
  if (aerial) group.add(aerial);
  const rail = yield* timed('railways', railMeshJob(world));
  if (rail) group.add(rail);
  const cutWalls = yield* timed('cutWalls', cutWallMeshJob(world));
  if (cutWalls) group.add(cutWalls);
  const rockCuts = yield* timed('rockCuts', rockCutMeshJob(world));
  if (rockCuts) group.add(rockCuts);
  const culverts = yield* timed('culverts', culvertMeshJob(world));
  if (culverts) group.add(culverts);
  const pipes = yield* timed('ditchPipes', ditchPipeMeshJob(world));
  if (pipes) group.add(pipes);
  const markings = roadMarkingsMesh(world);
  if (markings) group.add(markings);
  const signs = yield* timed('stageSigns', stageSignMeshJob(world));
  if (signs) group.add(signs);
  const gantries = yield* timed('gantries', gantryMeshJob(world));
  if (gantries) group.add(gantries);
  const bridges = yield* timed('bridges', bridgeMeshJob(world));
  if (bridges) group.add(bridges);
  const buildings = yield* timed('buildings', buildingMeshJob(world));
  if (buildings) group.add(buildings);
  // Landmark walls may wear a facade scan (kit `drystone`): its photo must be decoded before the texture is drawn.
  while (world.landmarks.length && !facadePhotosReady) yield;
  let made: Landmarks | null = null;
  if (fromWorker)
    yield fromWorker.then((r) => {
      made = r;
    });
  for (const landmark of world.landmarks) {
    const parts = (made as Landmarks | null)?.[landmark.id];
    const built = parts
      ? landmarkGroup(parts)
      : yield* timed('landmarks', landmark.build(world));
    if (built) group.add(built);
  }
  const water = yield* timed('water', waterMeshJob(world));
  if (water) group.add(water);
  const reedBeds = yield* timed('reedBeds', reedBedMeshJob(world));
  if (reedBeds) group.add(reedBeds);
}

const PATH_ACROSS = [-1, -0.5, 0, 0.5, 1];
/**
 * A side road sinks under the stage ribbon over this many metres inside the road's half width (the ribbon reaches 4 %
 * past it): sinking at or outside the edge let the verge show through the side road at the mouth.
 */
const SINK_RAMP = 0.8;
/** A road drawn over the stage road fades from the junction asphalt into its own wheel paths over this many metres. */
const OVER_FADE = 9;
/** How far a road drawn over the stage road runs on it from its end to the junction (junctions.ts THROUGH_ARM + 3). */
const OVER_ARM = 18;
/** Lift of a road drawn over the stage road where it covers it (the stage road's camber pokes through otherwise). */
const OVER_LIFT = 0.06;
/** Junction-asphalt weight of a stage road point beside the start of a road drawn over it (`arm` from its end). */
function overArmBlend(
  arm: [number, number][],
  hw: number,
  x: number,
  z: number,
): number {
  let best = Infinity;
  let at = 0;
  for (let k = 1, d = 0; k < arm.length; k++) {
    const [ax, az] = arm[k - 1];
    const dx = arm[k][0] - ax;
    const dz = arm[k][1] - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const dist = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (dist < best) {
      best = dist;
      at = d + Math.sqrt(l2) * t;
    }
    d += Math.sqrt(l2);
  }
  const along = Math.min(1, Math.max(0, 1 - (at - OVER_ARM) / OVER_FADE));
  const across = Math.min(1, Math.max(0, (hw * 2.5 - best) / 2));
  const f = along * across;
  return f * f * (3 - 2 * f);
}
/** A road query's point lies beside the stage road, not out past its start or finish (clamped to an end). */
const onStageSpan = (world: World, along: number): boolean =>
  along > 0.05 && along < world.road.length - 0.05;
/** A skirt toe's normal: out along (ox, oz) (unit, horizontal), leaning up by SKIRT_LEAN. */
function pushSkirtNormal(out: number[], ox: number, oz: number): void {
  const l = Math.hypot(1, SKIRT_LEAN);
  out.push(ox / l, SKIRT_LEAN / l, oz / l);
}
function skirtNormal(
  ox: number,
  oz: number,
  nor: Float32Array,
  k: number,
): void {
  const l = Math.hypot(1, SKIRT_LEAN);
  nor[k * 3] = ox / l;
  nor[k * 3 + 1] = SKIRT_LEAN / l;
  nor[k * 3 + 2] = oz / l;
}
/** Rings of a junction fillet fan from its corner to its arc. */
const FILLET_RINGS = 4;
const PATH_STEP = 3; // m between ribbon rows
/** A lane runs on under a network street's paving for this many rows at most (`NetworkDef.pathsKept`). */
const RUN_IN = 2;
/** ... and under its end by this at least (m). */
const RUN_IN_LAP = 0.3;
/** A foot way lies on the ground (no levelled bed under it): rows this close, or it sank into a bank's brow between them. */
const FOOT_STEP = 1;
/** The network's paving of a road it joins to the stage road starts this near their junction (m). */
const NET_START = 40;
const PATH_TILE = 256; // m, one merged mesh per tile
/** A street only ever seen from afar (`PathDef.far`): rows this far apart (m), its two edges, no slab side, in tiles this large (m). */
const FAR_STEP = 9;
const FAR_ACROSS = [-1, 1];
const FAR_TILE = 1536;
/** Widest gap between a ribbon's columns (m): a wide way (a lane start, a boulevard) lies on curved ground. */
const PATH_COL_GAP = 1.5;
/** Lateral columns of a ribbon `width` m wide, -1 .. 1 (PATH_ACROSS for a street up to 6 m). */
function pathAcross(width: number): number[] {
  const n = Math.max(4, Math.ceil(width / PATH_COL_GAP));
  return n === 4
    ? PATH_ACROSS
    : Array.from({ length: n + 1 }, (_, i) => -1 + (2 * i) / n);
}
/** A ribbon over another street's ground less than this below its own line keeps its line (m). */
const AT_GRADE_RIBBON = 1;
/** A street's end lies inside the street it meets for at most this long (m). */
const MEET_REACH = 30;

/**
 * Where the paint of a street starts (`atEnd` false) / ends: past the rows at that end that lie inside another street
 * (`MarkRow.skip`), m along. A stop bar stands before them, not in the cross street.
 */
function freeFrom(rows: readonly MarkRow[], atEnd: boolean): number {
  const n = rows.length;
  const L = rows[n - 1].d;
  for (let k = 0; k < n; k++) {
    const r = rows[atEnd ? n - 1 - k : k];
    if (!r.skip) return r.d;
    if ((atEnd ? L - r.d : r.d) > MEET_REACH) break;
  }
  return atEnd ? L : 0;
}

/**
 * Paved non-stage roads (village streets, motorway, ...) as terrain-hugging ribbons,
 * merged per 256 m tile. Unpaved tracks too on maps with `trackRibbons` (gravel texture); elsewhere they are only
 * painted into the terrain splat.
 */
function* pathMeshesJob(world: World): Generator<void, Group | undefined> {
  // Bridge decks are drawn by bridge-mesh at their own height.
  const tracks = !!world.map.trackRibbons;
  // The map's junction asphalt (the stage road's surface laid flat): mouths and the side roads fading into it.
  const junctionTex =
    JUNCTION_OF[(world.map.road.texture ?? 'road') as RoadSurfaceId] ??
    'road_tarmac_junction';
  // (a race with the roads near its own only, `roadsNear`: a street the network has not is not drawn here instead)
  const within = world.map.network?.within;
  const near = within ? nearStageRoad(world.map, within) : undefined;
  const paths = world.gen.paths?.paths.filter(
    (p) =>
      (p.surface === 'tarmac' || (tracks && p.surface === 'dirt')) &&
      !p.bridge &&
      !p.modelled &&
      !(near && p.surface === 'tarmac' && !near(p.pts)),
  );
  if (!paths?.length) return undefined;
  // The ground, not the top surface: a street under a stage-road bridge stays down in its underpass.
  const hf = new GroundTerrain(world.gen);
  // A skirt's toe under an edge at `top`: the slab's side (road-slab.ts SKIRT_DEPTH).
  const skirtToe = (top: number): number => top - SKIRT_DEPTH;

  const nTmp = new Vector3();
  const rq = newRoadQuery();
  const pqOther = newPathQuery();
  const pqEdge = newPathQuery();
  const hasJoiners = paths.some((q) => q.joinsUnder);
  const tiles = new Map<
    string,
    {
      tex: RoadTexture;
      /** Drawn over the stage road (`PathDef.widenEnd.over`). */
      over?: boolean;
      pos: number[];
      nor: number[];
      uv: number[];
      /** Junction blend weight (see `junctionMouths`). */
      jw: number[];
      idx: number[];
    }
  >();
  const mouths = junctionMouths(world);
  const markings = new MarkingBuilder();
  // Lane lines stop where another street's carriageway crosses or meets this one (at its level, not along it): NYC paints
  // no lines inside an intersection, and the ways' paint crossed in a mesh of lines. Driveways / service ways do not
  // break a street's lines (except in a junction box that keeps its ribbons, MapDef.ribbonAreas).
  const xq = newPathQuery();
  const xa = { x: 0, z: 0 };
  const xb = { x: 0, z: 0 };
  const crossed = (
    pi: number,
    x: number,
    z: number,
    tx: number,
    tz: number,
    y: number,
  ): boolean => {
    const net = world.gen.paths!;
    const plazas = world.gen.plazas;
    const box = !plazas.empty && plazas.keepsRibbons(x, z);
    net.query(
      x,
      z,
      xq,
      'tarmac',
      (qi) =>
        qi !== pi &&
        !net.paths[qi].bridge &&
        (box || net.paths[qi].kind !== 'service'),
    );
    if (!xq.found || xq.distance > net.halfWidthAt(xq.path, xq.along))
      return false;
    if (Math.abs(world.gen.pathHeight(xq.path, xq.along) - y) > 1.5)
      return false;
    const L = net.lengths[xq.path];
    net.pointAt(xq.path, Math.max(0, xq.along - 2), xa);
    net.pointAt(xq.path, Math.min(L, xq.along + 2), xb);
    const l = Math.hypot(xb.x - xa.x, xb.z - xa.z) || 1;
    return Math.abs(((xb.x - xa.x) * tx + (xb.z - xa.z) * tz) / l) < 0.9;
  };
  // (x, z) on the ribbon of another ground street than `pi`
  const oq = newPathQuery();
  const onOther = (pi: number, x: number, z: number): boolean => {
    const net = world.gen.paths!;
    net.query(x, z, oq, 'tarmac', (qi) => qi !== pi && !net.paths[qi].bridge);
    return oq.found && oq.distance <= net.halfWidthAt(oq.path, oq.along);
  };
  // the crosswalks per street (street-detail.ts): stop bars stand before them
  const crossingsOf = new Map<number, { at: number; atEnd: boolean }[]>();
  for (const c of world.streetDetail?.crossings ?? []) {
    const list = crossingsOf.get(c.path) ?? [];
    list.push(c);
    crossingsOf.set(c.path, list);
  }
  // The neighbour point beyond an end where exactly one other way of the same kind continues (an OSM joint): the
  // end row is mitred to the mean direction, so a bend at the joint leaves no wedge of bare ground in the street.
  const beyond = (p: PathDef, atEnd: boolean): [number, number] | undefined => {
    const n = p.pts.length;
    const x = atEnd ? p.pts[n - 2] : p.pts[0];
    const z = atEnd ? p.pts[n - 1] : p.pts[1];
    let hit: [number, number] | undefined;
    let count = 0;
    for (const q of paths) {
      if (q === p) continue;
      const m = q.pts.length;
      for (const qEnd of [false, true]) {
        const qx = qEnd ? q.pts[m - 2] : q.pts[0];
        const qz = qEnd ? q.pts[m - 1] : q.pts[1];
        if (Math.abs(qx - x) > 0.5 || Math.abs(qz - z) > 0.5) continue;
        count++;
        if (q.kind === p.kind && q.width === p.width)
          hit = qEnd ? [q.pts[m - 4], q.pts[m - 3]] : [q.pts[2], q.pts[3]];
      }
    }
    return count === 1 ? hit : undefined;
  };
  for (const p of paths) {
    // Resample the polyline every PATH_STEP metres.
    const step = p.far
      ? FAR_STEP
      : p.width <= FOOT_WIDTH
        ? FOOT_STEP
        : PATH_STEP;
    const pts: [number, number, number][] = [];
    let dist = 0;
    for (let k = 0; k + 3 < p.pts.length; k += 2) {
      const ax = p.pts[k];
      const az = p.pts[k + 1];
      const L = Math.hypot(p.pts[k + 2] - ax, p.pts[k + 3] - az);
      const n = Math.max(1, Math.ceil(L / step));
      for (let i = 0; i < n; i++) {
        const t = i / n;
        pts.push([
          ax + (p.pts[k + 2] - ax) * t,
          az + (p.pts[k + 3] - az) * t,
          dist + L * t,
        ]);
      }
      dist += L;
    }
    const e = p.pts.length;
    pts.push([p.pts[e - 2], p.pts[e - 1], dist]);
    if (pts.length < 2) continue;
    // An end that stops short of the stage road (OSM joins the way to the road's raw line; the drawn road is smoothed
    // and can run metres away on a bend, and a slanted way's square end leaves one corner out on the verge) runs on
    // until both corners of its end are well under the stage ribbon, so no verge shows between them. A way not joined to the
    // road (`junction: false`) keeps its ends.
    const under = (x: number, z: number) => {
      world.road.query(x, z, rq);
      return rq.found && rq.distance < rq.halfWidth - 0.3;
    };
    for (const atEnd of p.junction === false ? [] : [false, true]) {
      const [ex, ez, ed] = atEnd ? pts[pts.length - 1] : pts[0];
      const [px, pz] = atEnd ? pts[pts.length - 2] : pts[1];
      world.road.query(ex, ez, rq);
      if (!rq.found || rq.distance > rq.halfWidth + 12) continue;
      const l = Math.hypot(ex - px, ez - pz) || 1;
      const dx = (ex - px) / l;
      const dz = (ez - pz) / l;
      const hw = p.width / 2;
      const ok = (d: number) => {
        const x = ex + dx * d;
        const z = ez + dz * d;
        return (
          under(x + dz * hw, z - dx * hw) && under(x - dz * hw, z + dx * hw)
        );
      };
      if (ok(0)) continue;
      let reach = 0;
      for (let d = 0.5; d <= 16; d += 0.5)
        if (ok(d)) {
          reach = d;
          break;
        }
      // Rows every half metre, so the sink follows the stage road's edge across the run.
      for (let d = 0.5; d <= reach; d += 0.5) {
        const row: [number, number, number] = [
          ex + dx * d,
          ez + dz * d,
          atEnd ? ed + d : ed - d,
        ];
        if (atEnd) pts.push(row);
        else pts.unshift(row);
      }
    }
    const mid = pts[pts.length >> 1];
    // A lane in the highway's cut (MapDef.parkwayLanes) is a carriageway: lane markings, no centre line.
    // Streets that carry the street model: base asphalt at true scale, the lines come from the marking layer.
    const isLane = world.gen.isParkwayLane(world.gen.paths!.paths.indexOf(p));
    const tex: RoadTexture = isLane
      ? 'road_parkway'
      : p.surface === 'dirt'
        ? 'road'
        : world.map.cityStreets && hasMarkings(p)
          ? baseTexture(p)
          : (p.tile ?? pathTexture(p.kind, p.width, world.map.cityStreets));
    const over = !!p.widenEnd?.over;
    const size = p.far ? FAR_TILE : PATH_TILE;
    const key = `${tex}:${over ? 'over:' : ''}${p.far ? 'far:' : ''}${Math.floor(mid[0] / size)},${Math.floor(mid[1] / size)}`;
    let tile = tiles.get(key);
    if (!tile)
      tiles.set(
        key,
        (tile = { tex, over, pos: [], nor: [], uv: [], jw: [], idx: [] }),
      );
    const v0 = tile.pos.length / 3;
    const rowTan: [number, number][] = [];
    const field = v1Ribbons(world) ? world.gen.netField : undefined;
    const plazas = world.gen.plazas;
    const before = beyond(p, false);
    const after = beyond(p, true);
    const net = world.gen.paths!;
    const pi = net.paths.indexOf(p);
    // (the carriageways / parkway lanes run down in the trench under a plaza: drawn)
    const onTop = !world.gen.isCarriageway(pi);
    const marked =
      !!world.map.cityStreets && hasMarkings(p) && !world.gen.isParkwayLane(pi);
    const markRows: MarkRow[] = [];
    const across = p.far ? FAR_ACROSS : pathAcross(p.width);
    const cols = across.length;
    // (each row: the columns, then its two skirt vertices)
    const stride = cols + 2;
    // Where a paved way overlaps an earlier one (a fork's shared start, a way doubled in the map data) it lies 1.5 cm
    // under it: two ribbons at one height flickered between their textures.
    for (let r = 0; r < pts.length; r++) {
      // Lane drops / gains taper (the width meets the continuing way's), see PathNetwork.halfWidthAt.
      // (clamped: an end run on under the stage road lies past the way's own length)
      const along = Math.min(net.lengths[pi], Math.max(0, pts[r][2]));
      const hw = net.halfWidthAt(pi, along);
      let a: number[] = pts[Math.max(0, r - 1)];
      let b: number[] = pts[Math.min(pts.length - 1, r + 1)];
      if (r === 0) a = before ?? a;
      if (r === pts.length - 1) b = after ?? b;
      const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const tx = (b[0] - a[0]) / tl;
      const tz = (b[1] - a[1]) / tl;
      hf.normal(pts[r][0], pts[r][1], nTmp);
      // The street's own height line: where the land under an edge falls away (the parkway cut beside a service road,
      // a pit at a deck end, the trench under a portal slab) the ribbon stays on it - sagging with the land let the
      // terrain show through the lanes.
      const prof = world.gen.pathHeight(pi, along);
      const rowTops: number[] = [];
      let near = false;
      if (tex === 'road_tarmac') {
        net.query(pts[r][0], pts[r][1], pqEdge, 'tarmac', (i) => i < pi);
        near = pqEdge.found && pqEdge.distance < pqEdge.halfWidth + hw;
      }
      for (let c = 0; c < cols; c++) {
        const lat = across[c] * hw;
        const x = pts[r][0] + tz * lat;
        const z = pts[r][1] - tx * lat;
        // Same 3 cm lift as the stage ribbon (polygon offset decides who is on top) - but sunk under the
        // stage road where they overlap, so a ramp / side street never paints over its lane markings. Not a street
        // passing under a stage-road bridge (it sank into the trench floor: gravel through the street).
        world.road.query(x, z, rq);
        const ground = hf.height(x, z);
        // (Not on / under the stage road: a ramp sinks under its lanes, an underpass street stays on its floor.)
        const free =
          !rq.found ||
          (rq.distance > rq.halfWidth + 1 &&
            !(world.road.bridges.length && world.road.bridgeAt(rq.along)));
        // Where it overlaps a lower street at grade the ground there is the nearer one's (TerrainGenerator.carvePaths):
        // the higher ribbon stays on its line and covers it (its edge sagged onto the lower one, the ground showed through).
        const overlap =
          ground < prof && ground > prof - AT_GRADE_RIBBON && onOther(pi, x, z);
        // (a foot way lies on the ground: a trail climbing the stage road's cut bank stood up off it as a wall)
        const y =
          overlap ||
          (free &&
            p.width > FOOT_WIDTH &&
            ground < prof - 0.15 &&
            (ground > prof - 3 || world.gen.portals.inside(x, z)))
            ? prof
            : ground;
        // (not past the stage road's start / finish: the street carrying on from it is the only surface there)
        // (a road drawn over the stage road lies on it instead: lifted clear of its camber and verges)
        const cover =
          rq.found &&
          onStageSpan(world, rq.along) &&
          Math.abs(world.road.at(rq.along).y - y) < 1
            ? 1 -
              Math.min(
                1,
                Math.max(
                  0,
                  (rq.distance - rq.halfWidth + SINK_RAMP) / SINK_RAMP,
                ),
              )
            : 0;
        const sink = over ? 0 : cover;
        // Inside a junction plaza the plaza is the surface: a ribbon along its edge stays just under it.
        // Within a few metres of the stage road the carved shoulder folds the terrain into creases that a 3 cm lift does
        // not clear (the end of a side road showed the terrain through it): the ribbon rises up to 5 cm more there.
        const crease =
          rq.found && rq.distance > rq.halfWidth
            ? Math.max(0, 1 - (rq.distance - rq.halfWidth) / 8)
            : 0;
        // A way that joins another one (`PathDef.joinsUnder`) lies under that one's ribbon where they overlap; the way it joins rises
        // up to 5 cm near the joining one's edge (the junction's carve folds the terrain into creases, like the stage road's).
        let sinkOther = 0;
        let creaseOther = 0;
        if (p.joinsUnder || hasJoiners) {
          net.query(x, z, pqOther, undefined, (i) => i !== pi);
          if (pqOther.found) {
            // (full under the other ribbon, none a step outside its edge: a ribbon dipping below the terrain there shows it)
            if (p.joinsUnder)
              sinkOther =
                1 -
                Math.min(
                  1,
                  Math.max(0, (pqOther.distance - pqOther.halfWidth) / 0.3),
                );
            else if (net.paths[pqOther.path].joinsUnder)
              creaseOther = Math.max(
                0,
                1 - Math.max(0, pqOther.distance - pqOther.halfWidth) / 6,
              );
          }
        }
        // (where a joining way's or a junction mouth's carve folds the terrain, the ribbon covers the highest ground round
        // the vertex: the terrain showed through a street in pale patches up its mouth)
        if (
          MOUTH_TEX.has(tex) &&
          (!rq.found || rq.distance > rq.halfWidth + 1) &&
          nearMouth(mouths, x, z, 4)
        )
          creaseOther = Math.max(creaseOther, crease > 0 ? 1 - crease : 1);
        // (off the stage road's start / finish the street carrying on from it covers the carve's creases the same way)
        if (
          rq.found &&
          !onStageSpan(world, rq.along) &&
          rq.distance < rq.halfWidth + 4
        )
          creaseOther = 1;
        let yTop = y;
        if (creaseOther > 0)
          yTop = Math.max(
            y,
            hf.height(x + 1.5, z),
            hf.height(x - 1.5, z),
            hf.height(x, z + 1.5),
            hf.height(x, z - 1.5),
          );
        let top =
          y +
          (yTop - y) * creaseOther +
          0.03 +
          0.05 * Math.max(crease, creaseOther) -
          0.08 * sink -
          0.1 * sinkOther;
        if (onTop && !plazas.empty && plazas.inside(x, z)) {
          const ph = plazas.height(x, z);
          // (an area that keeps its ribbons: they lie on the paving)
          if (ph !== undefined)
            top = plazas.keepsRibbons(x, z)
              ? ph + 0.02
              : Math.min(top, ph + 0.01);
        }
        let under = 0;
        if (near) {
          net.query(x, z, pqEdge, 'tarmac', (i) => i < pi);
          if (pqEdge.found && pqEdge.distance < pqEdge.halfWidth + 0.3)
            under = 0.015;
        }
        // (`v1Ribbons`: just under the network's paving where it runs in under that)
        if (field?.onPaving(x, z)) under = 0.025;
        const vy =
          top -
          under +
          (over && rq.found && onStageSpan(world, rq.along)
            ? OVER_LIFT *
              Math.min(1, Math.max(0, (rq.halfWidth + 6 - rq.distance) / 3))
            : 0);
        tile.pos.push(x, vy, z);
        rowTops.push(vy);
        // (a straight-on road keeps its own wheel paths through the mouth: only its edges blend)
        // Over the stage road its start is the junction asphalt (as is the stage road there), fading into its own
        // wheel paths: no seam where the two textures meet.
        const fromEnd = p.widenEnd?.atEnd ? net.lengths[pi] - along : along;
        tile.jw.push(
          Math.max(
            MOUTH_TEX.has(tex) &&
              !(Math.abs(across[c]) < 0.75 && nearThrough(mouths, x, z))
              ? junctionBlend(mouths, x, z)
              : 0,
            over ? Math.min(1, Math.max(0, 1 - (fromEnd - 3) / OVER_FADE)) : 0,
          ),
        );
        // One normal per row (taken at the centre): the ribbons are flat roads, and this saves four height samples per vertex.
        tile.nor.push(nTmp.x, nTmp.y, nTmp.z);
        // (modelled streets: metres across, so the same asphalt at any width)
        let u = marked ? lat / 8 : 1 - (across[c] + 1) / 2;
        // An edge lying on another paved way (a fork, a crossing): no dusty edge band in the middle of the paving -
        // mirrored back over the next column instead (plain asphalt, same scale).
        if (tex === 'road_tarmac' && (c === 0 || c === cols - 1)) {
          net.query(x, z, pqEdge, 'tarmac', (i) => i !== pi);
          if (pqEdge.found && pqEdge.distance < pqEdge.halfWidth - 0.2)
            u = 2 * (1 - (across[c === 0 ? 1 : c - 1] + 1) / 2) - u;
        }
        // A foot way on the gravel shader: u + 2 asks for one trodden earth tread instead of wheel ruts (gravel-road.ts).
        if (tex === 'road' && p.width <= FOOT_WIDTH) u += 2;
        tile.uv.push(u, pts[r][2] / texLength(tex));
      }
      if (marked)
        markRows.push({
          x: pts[r][0],
          z: pts[r][1],
          tx,
          tz,
          hw,
          d: pts[r][2],
          y: rowTops,
          skip:
            (onTop &&
              !plazas.empty &&
              plazas.inside(pts[r][0], pts[r][1]) &&
              !plazas.keepsRibbons(pts[r][0], pts[r][1])) ||
            crossed(pi, pts[r][0], pts[r][1], tx, tz, prof),
        });
      // The slab's skirts (world/road-slab.ts): from each edge out and down under the ground past the chamfer.
      const base = v0 + r * stride;
      for (const side of [-1, 1]) {
        const lat = side * (hw + SKIRT_W);
        const x = pts[r][0] + tz * lat;
        const z = pts[r][1] - tx * lat;
        const e = base + (side < 0 ? 0 : cols - 1);
        // (none where the edge meets another paved surface: the toe folds back onto the edge)
        if (world.slab.paved(x, z, pi)) {
          tile.pos.push(
            tile.pos[e * 3],
            tile.pos[e * 3 + 1],
            tile.pos[e * 3 + 2],
          );
          tile.nor.push(
            tile.nor[e * 3],
            tile.nor[e * 3 + 1],
            tile.nor[e * 3 + 2],
          );
        } else {
          tile.pos.push(x, skirtToe(tile.pos[e * 3 + 1]), z);
          pushSkirtNormal(tile.nor, side * tz, -side * tx);
        }
        tile.jw.push(tile.jw[e]);
        tile.uv.push(skirtU(tile.uv[e * 2], 1 / (2 * hw)), tile.uv[e * 2 + 1]);
      }
      if (r === 0 || r === pts.length - 1) rowTan.push([tx, tz]);
      if (r % 256 === 255) yield;
    }
    // (`v1Ribbons`: a row the network's paving covers is the network's to draw)
    const onNet = (r: number) =>
      !!field && field.onPaving(pts[r][0], pts[r][1], 1);
    // (and so is its start at the stage road, up to that paving: left there it stood over the stage road's edge as a
    // raised strip, or beside a lane that turns off it flat)
    let from = 0;
    let to = pts.length - 1;
    for (const j of world.gen.junctions) {
      if (j.path !== pi || !drawnByNet(world, j)) continue;
      const off = (r: number) => Math.hypot(pts[r][0] - j.x, pts[r][1] - j.z);
      const atEnd = off(pts.length - 1) < off(0);
      const dir = atEnd ? -1 : 1;
      let r = atEnd ? pts.length - 1 : 0;
      while (pts[r + dir] && off(r) < NET_START && !onNet(r)) r += dir;
      if (!onNet(r)) continue;
      if (atEnd) to = r;
      else from = r;
    }
    const covered = (r: number) => r < from || r > to || onNet(r);
    // (a lane coming in to a network street at an angle runs on until its whole width is under that one's paving: stopped
    // at the first row near it, it left a strip of dirt along the street)
    // (by RUN_IN_LAP: an end row right on that paving's end left a slit across the lane)
    const inNet = (r: number, dir: number) => {
      const [bx, bz] = [
        pts[r - dir][0] - pts[r][0],
        pts[r - dir][1] - pts[r][1],
      ];
      const back = RUN_IN_LAP / (Math.hypot(bx, bz) || 1);
      return [0, -0.9, 0.9].every((a) => {
        const e = (v0 + r * stride + (a < 0 ? 0 : cols - 1)) * 3;
        const k = Math.abs(a);
        return field!.onPaving(
          pts[r][0] + (tile.pos[e] - pts[r][0]) * k + bx * back,
          pts[r][1] + (tile.pos[e + 2] - pts[r][1]) * k + bz * back,
        );
      });
    };
    const runIn = new Set<number>();
    if (field)
      for (let r = from; r < to; r++) {
        if (covered(r) === covered(r + 1)) continue;
        const dir = covered(r) ? -1 : 1;
        let k = dir > 0 ? r + 1 : r;
        for (
          let n = 0;
          n < RUN_IN && k > from && k < to && !inNet(k, dir);
          n++
        ) {
          runIn.add(dir > 0 ? k : k - 1);
          k += dir;
        }
      }
    const inPlaza = (r: number) =>
      onTop &&
      !plazas.empty &&
      plazas.inside(pts[r][0], pts[r][1]) &&
      !plazas.keepsRibbons(pts[r][0], pts[r][1]);
    // Vertices of a row in lateral order (right skirt, the columns, left skirt).
    const lateral = (b: number) => [
      ...(p.far ? [] : [b + cols]),
      ...across.map((_, c) => b + c),
      ...(p.far ? [] : [b + cols + 1]),
    ];
    const quads = (lo: number[], hi: number[]) => {
      for (let c = 0; c < lo.length - 1; c++)
        tile.idx.push(lo[c], hi[c], hi[c + 1], lo[c], hi[c + 1], lo[c + 1]);
    };
    for (let r = 0; r < pts.length - 1; r++) {
      // Inside a junction plaza the plaza is the street (no lane lines, no ribbons crossing each other).
      if (inPlaza(r) && inPlaza(r + 1)) continue;
      if (covered(r) && covered(r + 1) && !runIn.has(r)) continue;
      quads(lateral(v0 + r * stride), lateral(v0 + (r + 1) * stride));
    }
    // A dead end (no ribbon carries on from it) gets an end skirt too: the slab's square cap.
    for (const atEnd of [false, true]) {
      const r = atEnd ? pts.length - 1 : 0;
      if (p.far || (atEnd ? after : before) || inPlaza(r) || covered(r))
        continue;
      const [tx, tz] = rowTan[atEnd ? 1 : 0];
      const out = (atEnd ? 1 : -1) * SKIRT_W;
      const row = lateral(v0 + r * stride);
      const toe: number[] = [];
      for (const k of row) {
        const x = tile.pos[k * 3] + tx * out;
        const z = tile.pos[k * 3 + 2] + tz * out;
        toe.push(tile.pos.length / 3);
        if (world.slab.paved(x, z, pi)) {
          tile.pos.push(
            tile.pos[k * 3],
            tile.pos[k * 3 + 1],
            tile.pos[k * 3 + 2],
          );
          tile.nor.push(
            tile.nor[k * 3],
            tile.nor[k * 3 + 1],
            tile.nor[k * 3 + 2],
          );
        } else {
          tile.pos.push(x, skirtToe(tile.pos[k * 3 + 1]), z);
          pushSkirtNormal(tile.nor, Math.sign(out) * tx, Math.sign(out) * tz);
        }
        tile.jw.push(tile.jw[k]);
        tile.uv.push(tile.uv[k * 2], tile.uv[k * 2 + 1] + out / texLength(tex));
      }
      if (atEnd) quads(row, toe);
      else quads(toe, row);
    }
    if (marked) {
      const len = pts[pts.length - 1][2];
      markings.addPath(
        p,
        markRows,
        len,
        straightJoint(paths, p, false),
        straightJoint(paths, p, true),
        mergePaint(paths, p),
      );
      markings.addGlyphs(
        p,
        markRows,
        junctionGlyphs(p, len, crossingsOf.get(pi) ?? [], p.width, [
          freeFrom(markRows, false),
          freeFrom(markRows, true),
        ]),
      );
    }
    yield;
  }
  // Junction mouths (`junctionMouths`): the pad (fully the world-aligned junction asphalt) and a dust strip round each
  // curve, in the side road ribbons' tiles / material, on their height rule (sunk under the stage road's edge).
  const padLen = ROAD_SURFACE_LEN[junctionTex];
  for (const { j, fillets, inners, band, outline, tex } of mouths) {
    // (the network paves its own mouths, path -1: a v1 pad over them left a dirt gap where the two shapes differ)
    if (j.path < 0) continue;
    const key = `${tex}:${Math.floor(j.x / PATH_TILE)},${Math.floor(j.z / PATH_TILE)}`;
    let tile = tiles.get(key);
    if (!tile)
      tiles.set(
        key,
        (tile = { tex, pos: [], nor: [], uv: [], jw: [], idx: [] }),
      );
    const t = tile;
    const yAt = (x: number, z: number): number => {
      world.road.query(x, z, rq);
      const ground = hf.height(x, z);
      const sink =
        rq.found &&
        onStageSpan(world, rq.along) &&
        Math.abs(world.road.at(rq.along).y - ground) < 1
          ? 1 -
            Math.min(
              1,
              Math.max(0, (rq.distance - rq.halfWidth + SINK_RAMP) / SINK_RAMP),
            )
          : 0;
      // The side road ribbon's crease lift near the stage road plus 1.5 cm, and (like a ribbon where another way
      // joins it) over the highest ground round the vertex: the junction's carve folds the terrain into creases.
      const crease =
        rq.found && rq.distance > rq.halfWidth
          ? Math.max(0, 1 - (rq.distance - rq.halfWidth) / 8)
          : 0;
      const top = Math.max(
        ground,
        hf.height(x + 1.5, z),
        hf.height(x - 1.5, z),
        hf.height(x, z + 1.5),
        hf.height(x, z - 1.5),
      );
      return (
        ground +
        (top - ground) * crease +
        0.045 +
        0.05 * crease -
        0.08 * sink -
        // (under a straight-on road's ribbon: the pad only fills the corners, the road runs over it)
        (j.through ? 0.04 : 0)
      );
    };
    const put = (x: number, z: number, u: number, v: number, w: number) => {
      t.pos.push(x, yAt(x, z), z);
      // (its own ground normal: one for the whole mouth lit the pad unlike the ribbons round it on a slope)
      hf.normal(x, z, nTmp);
      t.nor.push(nTmp.x, nTmp.y, nTmp.z);
      t.uv.push(u, v);
      t.jw.push(w);
    };
    // Dust strip round each curve: from the arc (u 0, the texture's edge) to the pad, blending into it.
    fillets.forEach((f, fi) => {
      const inner = inners[fi];
      let dist = 0;
      for (let k = 0; k < f.arc.length - 1; k++) {
        const [px, pz] = f.arc[k];
        const [qx, qz] = f.arc[k + 1];
        const step = Math.hypot(qx - px, qz - pz) / texLength(tex);
        const v0 = t.pos.length / 3;
        const ub = band / j.width;
        put(px, pz, 0, dist, 0);
        put(qx, qz, 0, dist + step, 0);
        put(inner[k + 1][0], inner[k + 1][1], ub, dist + step, 1);
        put(inner[k][0], inner[k][1], ub, dist, 1);
        const up =
          (qx - px) * (inner[k][1] - pz) - (qz - pz) * (inner[k][0] - px) < 0;
        if (up) t.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
        else t.idx.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
        dist += step;
      }
    });
    // The pad: fanned from a point in the mouth, with rings so it follows the ground (one flat triangle let the
    // terrain poke through). Face up (+Y).
    const tri = (pa: number[], pb: number[], pc: number[]) => {
      const up =
        (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]) <
        0;
      const v0 = t.pos.length / 3;
      for (const [x, z] of [pa, pb, pc]) put(x, z, x / padLen, z / padLen, 1);
      if (up) t.idx.push(v0, v0 + 1, v0 + 2);
      else t.idx.push(v0, v0 + 2, v0 + 1);
    };
    const radius = Math.min(8, Math.max(4, j.width * 1.4));
    const centre = [j.x + j.dx * radius * 0.4, j.z + j.dz * radius * 0.4];
    const ring = (f: number) =>
      [...outline, outline[0]].map(([x, z]) => [
        centre[0] + (x - centre[0]) * f,
        centre[1] + (z - centre[1]) * f,
      ]);
    let prev = ring(1 / FILLET_RINGS);
    for (let k = 0; k < prev.length - 1; k++) tri(centre, prev[k], prev[k + 1]);
    for (let r = 2; r <= FILLET_RINGS; r++) {
      const next = ring(r / FILLET_RINGS);
      for (let k = 0; k < next.length - 1; k++) {
        tri(prev[k], next[k], next[k + 1]);
        tri(prev[k], next[k + 1], prev[k + 1]);
      }
      prev = next;
    }
  }
  yield;
  const group = new Group();
  group.name = 'paths';
  for (const t of tiles.values()) {
    const mat = getRoadMaterial(
      t.tex,
      t.over
        ? 3
        : t.tex === 'road_parkway' || t.tex === 'asphalt_highway'
          ? 2
          : 1,
      MOUTH_TEX.has(t.tex) ? junctionTex : undefined,
    );
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(t.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(t.nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(t.uv), 2));
    g.setAttribute('jw', new BufferAttribute(new Float32Array(t.jw), 1));
    g.setIndex(t.idx);
    g.computeBoundingSphere();
    const mesh = new Mesh(g, mat);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    yield;
  }
  // The paint of the modelled streets.
  const paint = markings.build();
  if (paint) group.add(paint);
  return group;
}
