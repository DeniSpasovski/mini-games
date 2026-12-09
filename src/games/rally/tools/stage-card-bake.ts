import {
  Color,
  FloatType,
  Group,
  MathUtils,
  OrthographicCamera,
  Scene,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { getAssetMeta } from '../assets/catalog';
import { Environment } from '../engine/environment';
import type { QualitySettings } from '../engine/quality';
import { worldUniforms } from '../engine/world-shading';
import { getStage, loadStage } from '../maps';
import { mapSeason, seasonMonth } from '../maps/shared/climate';
import { mapInSeason } from '../maps/shared/season-map';
import type { Season } from '../season';
import { isTreeType, speciesOfType } from '../trees/species';
import { seasonal } from '../trees/seasons';
import { generateVariant, registerVariant } from '../trees/variants';
import { AerialTerrain } from '../world/aerial-terrain';
import { AerialTrees, resetCanopies } from '../world/aerial-trees';
import { InstanceStreamer } from '../world/instance-streamer';
import { roadMeshJob } from '../world/road-mesh';
import { setGroundMoisture, setGroundTint } from '../world/terrain-material';
import { TerrainGrid } from '../world/terrain-renderer';
import { RENDER_MARGIN, World } from '../world/world';
import {
  CARD_MARGIN,
  type CardRect,
  cardPoint,
  encodeHeights,
  mapFolder,
  routeRect,
  stageCardHash,
  STAGE_CARD_VERSION,
  type StageCardData,
  stageBox,
  stagePoints,
} from './stage-card';

/** Long side of the baked image (px) and of the height grid (vertices). */
const IMAGE = 2048;
/** Long side (px) of a card turned along the route (`MapDef.previewCut`): long and thin, so more pixels along it. */
const IMAGE_TURNED = 4096;
/**
 * A turned card's corners reach out further than a north-up one's, past the map's bounds where the land has no data
 * (cut lakes, the ground rising to the edge): there the picture fades into the floor colour over this width (m).
 */
const BOUNDS_FADE = 200;
const GRID = 257;
/** Outer fraction of the image faded into the floor colour (no hard card edge in the view). */
const FADE = 0.07;
/** Long side (px) and JPEG quality of the small picture kept in the card's JSON (shown while the image loads). */
const THUMB = 256;
const THUMB_QUALITY = 0.6;
/**
 * The canopy discs against the far forest (world/far-forest.ts), which is what the woods look like from this far: its
 * crowns are the full crown radius and FAR_FILL denser, and brighter than a plain lit disc (its GAIN). Random discs
 * overlap where its cover adds up, hence a little more radius than that alone. Only where a crown is a pixel or two
 * (CANOPY_GROW_SCALE, metres per pixel: none below, all of it above): on a small card the discs are drawn true to size.
 */
const CANOPY_GROW = 1.5;
const CANOPY_GROW_SCALE = [1.5, 3.5];
const CANOPY_GAIN = 1.6;

/** Yield to the browser now and then while a long job runs (keeps the page responsive). */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * DEV ONLY (dynamically imported by the menu with `?bakecards=1` / `?bakecard=<id>`): bake a large map's stage card
 * (stage-card.ts) and save it through the dev server (`/__dev/stage-card`, rsbuild.config.ts) into
 * `maps/<id>/preview/`. Full scatter density (the old live card thinned it), trees as canopy discs, one sun shadow
 * map over the whole card so trees / buildings / hills cast long shadows into the image. `season` = the picture's
 * season (default: the map's own, which writes the card's data too; every season writes `<stage>-<season>.jpg`).
 */
export async function bakeStageCard(
  renderer: WebGLRenderer,
  quality: QualitySettings,
  stageId: string,
  season?: Season,
  log: (s: string) => void = console.info,
): Promise<string> {
  const info = getStage(stageId);
  if (info.id !== stageId) throw new Error(`unknown stage ${stageId}`);
  const { map: full, stage } = await loadStage(stageId);
  const own = mapSeason(full.environment);
  season ??= own;
  const map = mapInSeason(full, season);
  const mapId = stageId;
  const t0 = performance.now();
  log(`${mapId} ${season}: world`);
  await breathe();
  const world = new World(map, stage);
  seasonCanopies(world.placedAssets(), season, seasonMonth(map.environment));
  const box = stageBox(world);

  // Card rectangle: the route's bounding box + CARD_MARGIN, inside the map's terrain, snapped to the height grid; or
  // (`previewCut: 'route'`) the smallest rectangle round the route, turned to follow it.
  const b = map.bounds;
  const { rect, nx, nz, heights } =
    map.previewCut === 'route'
      ? turnedGrid(world, CARD_MARGIN)
      : northUpGrid(world, {
          x0: Math.max(b.minX - RENDER_MARGIN, box.x0 - CARD_MARGIN),
          x1: Math.min(b.maxX + RENDER_MARGIN, box.x1 + CARD_MARGIN),
          z0: Math.max(b.minZ - RENDER_MARGIN, box.z0 - CARD_MARGIN),
          z1: Math.min(b.maxZ + RENDER_MARGIN, box.z1 + CARD_MARGIN),
        });
  log(
    `${mapId}: heights ${nx} x ${nz}${rect.a !== undefined ? ` (turned ${Math.round(MathUtils.radToDeg(rect.a))} deg)` : ''}`,
  );

  // Scene: terrain, roads (+ buildings / landmarks / bridges), canopy discs, props - lit by the map's own sun.
  const scene = new Scene();
  const long = Math.max(rect.w, rect.h);
  const maxTex = renderer.capabilities.maxTextureSize;
  // Long side of the picture (px); a turned card is long and thin, so more along it (about the same pixel count).
  const image = rect.a !== undefined ? Math.min(IMAGE_TURNED, maxTex) : IMAGE;
  const env = new Environment(
    scene,
    renderer,
    { ...map.environment, fogDensity: 0 },
    {
      ...quality,
      shadowMapSize: Math.min(8192, maxTex),
      shadowExtent: long * 0.75,
    },
  );
  const saved = {
    cloud: worldUniforms.wsCloud.value.x,
    fog: worldUniforms.wsFog.value.w,
    wind: worldUniforms.wsWind.value.z,
  };
  // No drifting cloud shadows / height fog / sway baked into the image.
  worldUniforms.wsCloud.value.x = 0;
  worldUniforms.wsFog.value.w = 0;
  worldUniforms.wsWind.value.z = 0;
  scene.fog = null;
  env.sky.visible = false;
  // No meadow colour patches: their noise repeats every ~50 m, a grid from this high up.
  const tint = map.environment.groundTint;
  setGroundTint(tint && { ...tint, variety: 0 }, mapSeason(map.environment));
  setGroundMoisture(world.moisture);

  const content = new Group();
  scene.add(content);
  const terrain = new AerialTerrain(world, Math.min(1536, Math.ceil(long / 3)));
  content.add(terrain.mesh);
  log(`${mapId}: terrain`);
  let n = 0;
  while (!terrain.update(30)) if (++n % 4 === 0) await breathe();

  log(`${mapId}: roads, buildings, landmarks`);
  const road = new Group();
  content.add(road);
  const job = roadMeshJob(world);
  for (let r = job.next(); ; r = job.next()) {
    if (r.done) {
      if (r.value) road.add(r.value);
      break;
    }
    if (++n % 8 === 0) await breathe();
  }

  log(`${mapId}: trees`);
  const grow = MathUtils.lerp(
    1,
    CANOPY_GROW,
    MathUtils.smoothstep(
      long / image,
      CANOPY_GROW_SCALE[0],
      CANOPY_GROW_SCALE[1],
    ),
  );
  const trees = new AerialTrees(world, grow, CANOPY_GAIN);
  trees.mesh.castShadow = true;
  trees.mesh.receiveShadow = true;
  content.add(trees.mesh);
  const treeJob = trees.job();
  while (!treeJob.next().done) if (++n % 16 === 0) await breathe();

  log(`${mapId}: props`);
  const center = new Vector3(box.x, world.heightAt(box.x, box.z), box.z);
  const streamer = new InstanceStreamer(world, {
    lodScale: 6,
    detailDensity: 0,
    rebuildDistance: 25,
    budgetMs: 40,
  });
  streamer.filter = (asset) => getAssetMeta(asset).category !== 'vegetation';
  content.add(streamer.group);
  streamer.update(center); // starts loading the park's cars
  await streamer.ready;
  while (!streamer.commits) {
    streamer.update(center);
    await breathe();
  }
  content.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
    // GL lines (power line wires) are 1 px whatever the scale: black strokes across the card.
    if ((o as { isLine?: boolean }).isLine) o.visible = false;
  });

  // One shadow map over the whole card: the sun far out along its direction, a deep depth range.
  env.update(center);
  const sun = env.sun;
  const sc = sun.shadow.camera;
  sc.near = 10;
  sc.far = 12000;
  sc.updateProjectionMatrix();
  sun.position.copy(sun.target.position).addScaledVector(env.sunDir, 6000);
  sun.updateMatrixWorld();
  sun.shadow.bias = -0.00002;
  sun.shadow.normalBias = 1.5;
  sun.shadow.needsUpdate = true;

  // Straight down, screen-up = the card's -v side (north-up: -Z): image top = v 0 (texture v = 1 there).
  log(`${mapId}: render`);
  const w = Math.round((image * rect.w) / long);
  const h = Math.round((image * rect.h) / long);
  const mid = cardPoint(rect, 0.5, 0.5);
  const ang = rect.a ?? 0;
  const cam = new OrthographicCamera(
    -rect.w / 2,
    rect.w / 2,
    rect.h / 2,
    -rect.h / 2,
    1,
    20000,
  );
  cam.up.set(Math.sin(ang), 0, -Math.cos(ang));
  cam.position.set(mid.x, 9000, mid.z);
  cam.lookAt(mid.x, 0, mid.z);
  cam.updateProjectionMatrix();
  const px = new Float32Array(w * h * 4);
  const shoot = (samples: number) => {
    const target = new WebGLRenderTarget(w, h, { type: FloatType, samples });
    renderer.setRenderTarget(target);
    renderer.render(scene, cam);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, px);
    renderer.setRenderTarget(null);
    target.dispose();
  };
  shoot(4);
  // Software GL (a headless browser) reads a multisampled float target back as NaN: once more without MSAA.
  if (px.some(Number.isNaN)) {
    log(`${mapId}: no MSAA on this GPU, rendering without it`);
    shoot(0);
  }

  const route = stagePoints(world, 8);
  // A turned card: faded out at the map's bounds too (image x, y from the top-left -> 0..1, 1 = well inside).
  const inMap =
    rect.a === undefined
      ? undefined
      : (x: number, y: number) => {
          const p = cardPoint(rect, (x + 0.5) / w, (y + 0.5) / h);
          const m = Math.min(
            p.x - b.minX,
            b.maxX - p.x,
            p.z - b.minZ,
            b.maxZ - p.z,
          );
          return Math.max(0, Math.min(1, m / BOUNDS_FADE));
        };
  const { jpeg, thumb, floor } = encodeImage(px, w, h, inMap);

  const data: StageCardData = {
    version: STAGE_CARD_VERSION,
    hash: stageCardHash(map, stage),
    ...(own !== 'summer' ? { season: own } : {}),
    map: mapId,
    rect,
    grid: encodeHeights(heights, nx, nz),
    center: [box.x, center.y, box.z],
    size: box.size,
    stage: route.flatMap((p) => [
      Math.round(p.x * 10) / 10,
      Math.round(p.y * 10) / 10,
      Math.round(p.z * 10) / 10,
    ]),
    floor: `#${floor.getHexString()}`,
    thumb,
  };

  // Restore the shared state, free everything.
  worldUniforms.wsCloud.value.x = saved.cloud;
  worldUniforms.wsFog.value.w = saved.fog;
  worldUniforms.wsWind.value.z = saved.wind;
  terrain.dispose();
  trees.dispose();
  streamer.dispose();
  road.traverse((o) =>
    (o as { geometry?: { dispose(): void } }).geometry?.dispose(),
  );
  env.dispose();
  sun.shadow.map?.dispose();

  log(`${mapId}: save`);
  const res = await fetch(
    `/__dev/stage-card?map=${encodeURIComponent(mapFolder(info.map))}&stage=${encodeURIComponent(stageId)}&season=${season}&own=${own}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ json: JSON.stringify(data), jpeg }),
    },
  );
  const msg = await res.text();
  if (!res.ok) throw new Error(`${mapId}: ${msg}`);
  return `${mapId} ${season}: ${msg} (${w} x ${h}, ${((performance.now() - t0) / 1000).toFixed(1)} s)`;
}

interface CardGrid {
  rect: CardRect;
  nx: number;
  nz: number;
  heights: Float32Array;
}

/** North-up card over [x0, x1] x [z0, z1], snapped to the height grid: the same grid sampler as the aerial terrain. */
function northUpGrid(
  world: World,
  m: { x0: number; x1: number; z0: number; z1: number },
): CardGrid {
  const d = Math.max(m.x1 - m.x0, m.z1 - m.z0) / (GRID - 1);
  const nx = Math.round((m.x1 - m.x0) / d) + 1;
  const nz = Math.round((m.z1 - m.z0) / d) + 1;
  const rect = { x0: m.x0, z0: m.z0, w: (nx - 1) * d, h: (nz - 1) * d };
  const grid = new TerrainGrid(world.gen, rect.x0, rect.z0, d, nx, nz);
  grid.heights(0, nz + 2);
  const pos = new Float32Array(nx * nz * 3);
  grid.vertices(
    0,
    nz,
    pos,
    new Float32Array(nx * nz * 3),
    new Uint8Array(nx * nz * 4),
  );
  const heights = new Float32Array(nx * nz);
  for (let k = 0; k < heights.length; k++) heights[k] = pos[k * 3 + 1];
  return { rect, nx, nz, heights };
}

/** A turned card's short side: this many times the route's width + margins (centred on it). */
const TURNED_WIDEN = 1.2;
/** Card turned along the route (`MapDef.previewCut: 'route'`): the smallest rectangle round it + `margin`, widened. */
function turnedGrid(world: World, margin: number): CardGrid {
  const t = routeRect(stagePoints(world, 10), margin);
  // (wider across the route than the margin alone gives: a long thin strip read as too thin on the menu)
  const extra = (t.h * (TURNED_WIDEN - 1)) / 2;
  const r = {
    ...t,
    x0: t.x0 + Math.sin(t.a) * extra,
    z0: t.z0 - Math.cos(t.a) * extra,
    h: t.h + 2 * extra,
  };
  const d = r.w / (GRID - 1);
  const nx = GRID;
  const nz = Math.round(r.h / d) + 1;
  const rect = { ...r, h: (nz - 1) * d };
  const heights = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const p = cardPoint(rect, i / (nx - 1), j / (nz - 1));
      heights[j * nx + i] = world.gen.meshHeight(p.x, p.z);
    }
  return { rect, nx, nz, heights };
}

/**
 * The canopy discs take their colour from the tree variants' registered summaries (trees/variants.ts); register the
 * season's (same shapes, that season's leaves) and drop the colours cached for the last season baked.
 */
function seasonCanopies(
  assets: Iterable<string>,
  season: Season,
  month: number,
): void {
  resetCanopies();
  for (const id of assets)
    if (isTreeType(id))
      registerVariant(
        generateVariant(seasonal(speciesOfType(id), season, month), 0).info,
      );
}

/**
 * Highlight roll-off: sunlit pale roofs come out of the bake brighter than 1 and a plain clamp turned them into flat white
 * blobs, where an aerial photo of the same roofs is a light grey-cream (~0.6 linear). Above the knee a pixel's brightest
 * channel eases towards CEIL (colour kept); everything below is as lit.
 */
const ROLL_KNEE = 0.4;
const ROLL_CEIL = 0.72;
function rollOff(m: number): number {
  if (m <= ROLL_KNEE) return m;
  const e = m - ROLL_KNEE;
  const room = ROLL_CEIL - ROLL_KNEE;
  return ROLL_KNEE + (room * e) / (e + room);
}

/**
 * Linear float pixels (bottom row first) -> sRGB JPEG with faded edges (and where `inMap` is below 1); the floor colour =
 * the faded edge.
 */
function encodeImage(
  px: Float32Array,
  w: number,
  h: number,
  inMap?: (x: number, y: number) => number,
): { jpeg: string; thumb: string; floor: Color } {
  const toSrgb = (c: number) => {
    const v = Math.max(0, Math.min(1, c));
    return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  };
  // Floor = the image's average (of the map's land), a little darker (reads as the far-off land around the stage).
  const avg = [0, 0, 0];
  let sum = 0;
  for (let k = 0; k < w * h; k++) {
    const wt = inMap ? inMap(k % w, h - 1 - Math.floor(k / w)) : 1;
    sum += wt;
    for (let c = 0; c < 3; c++) avg[c] += px[k * 4 + c] * wt;
  }
  for (let c = 0; c < 3; c++) avg[c] = (avg[c] / sum) * 0.85;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const fx = FADE * w;
  const fz = FADE * h;
  for (let y = 0; y < h; y++) {
    const src = h - 1 - y; // readPixels: bottom row first
    for (let x = 0; x < w; x++) {
      const e = Math.min(
        1,
        Math.min(x, w - 1 - x) / fx,
        Math.min(y, h - 1 - y) / fz,
        inMap ? inMap(x, y) : 1,
      );
      const t = e * e * (3 - 2 * e);
      const k = (src * w + x) * 4;
      const o = (y * w + x) * 4;
      const r = avg[0] + (px[k] - avg[0]) * t;
      const g = avg[1] + (px[k + 1] - avg[1]) * t;
      const b = avg[2] + (px[k + 2] - avg[2]) * t;
      const m = Math.max(r, g, b);
      const s = m > ROLL_KNEE ? rollOff(m) / m : 1;
      img.data[o] = Math.round(255 * toSrgb(r * s));
      img.data[o + 1] = Math.round(255 * toSrgb(g * s));
      img.data[o + 2] = Math.round(255 * toSrgb(b * s));
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // Linear like the pixels (getHexString() writes sRGB, `new Color(hex)` reads it back to linear).
  const floor = new Color().setRGB(avg[0], avg[1], avg[2]);
  const k = THUMB / Math.max(w, h);
  const small = document.createElement('canvas');
  small.width = Math.round(w * k);
  small.height = Math.round(h * k);
  const sctx = small.getContext('2d')!;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(canvas, 0, 0, small.width, small.height);
  return {
    jpeg: canvas.toDataURL('image/jpeg', 0.88),
    thumb: small.toDataURL('image/jpeg', THUMB_QUALITY),
    floor,
  };
}
