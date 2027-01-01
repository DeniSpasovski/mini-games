import {
  Box3,
  Box3Helper,
  BoxGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { isGpu, prepareRenderer } from '../engine/gpu/switch';
import { loadQuality } from '../engine/quality';
import { readUrlState, writeUrlState } from '../../../shared/url-state';
import {
  ASSET_CATALOG,
  BOX_BUILDINGS,
  getAssetMeta,
  hasAsset,
  HOUSE_WALL_FRACTION,
  SPECTATOR_CAST,
} from '../assets/catalog';
import { buildAsset, variantSeed } from '../assets/library';
import { loadSimready } from '../assets/builders/simready';
import { loadVehicles, VEHICLE_GROUPS } from '../assets/builders/vehicle-data';
import {
  SPECTATOR_ALL_POSES,
  SPECTATOR_PEOPLE,
  spectatorFigure,
  spectatorPick,
} from '../assets/builders/people';
import { castPerson } from '../assets/builders/people-cast';
import { EVENT_LOGO_STAGES } from '../assets/shirts/event-logos';
import { LIVERY_SHIRT_IDS } from '../assets/shirts/livery-shirts';
import { setShirtOverride, shirtLook } from '../assets/shirts/spectator-shirts';
import { worldUniforms } from '../engine/world-shading';
import { Rng } from '../../../shared/rng';
import {
  LAZY_PACK_KINDS,
  loadTreePacks,
  setPackSeason,
} from '../assets/builders/tree-packs';
import type { BuiltAsset } from '../assets/types';
import { shapedDepthMaterial } from '../engine/materials';
import { CarModel } from '../cars/shared/car-model';
import { CARS, getCar } from '../cars';
import { isTestCar, listLabel } from '../release';
import {
  CAMERA_LINK_DEFAULTS,
  parseVec3,
  showViewerLoading,
  VIEWER_HOUR,
  ViewerShell,
} from '../debug/viewer-shell';
import { paramOneOf } from '../../../shared/url-params';
import { offeredWeathers } from '../weather';
import {
  getTexture,
  TEXTURE_IDS,
  textureName,
  type TextureId,
} from '../engine/textures';
import { createTrees, type Trees } from '../trees/draw';
import { TreeLibrary } from '../trees/load';
import { placeTree } from '../trees/placement';
import {
  bareSpecies,
  speciesOfType,
  TREE_TYPES,
  variantCount,
  type SpeciesDef,
} from '../trees/species';
import { DEFAULT_SEASON, SEASONS, seasonParam } from '../season';
import type { BuildingDef } from '../maps/shared/types';
import {
  BUILDING_SINK,
  buildingDoor,
  buildingInstance,
  buildingWindows,
} from '../world/buildings';
import type { TerrainSampler } from '../world/heightfield';
import type { RoadQuery } from '../world/road';
import type { ScatterChunk, ScatterInstance } from '../world/scatter';
import type { World } from '../world/world';
import type { Country } from '../maps/shared/types';

/**
 * Asset debugger: every procedural asset, car and texture in one list.
 *   asset-debug.html?asset=rock_boulder&seed=42&lod=1&grid=10&wire=1&bounds=1&collider=1
 *   asset-debug.html?asset=tex:road&repeat=3
 *   asset-debug.html?asset=car:skoda_rally&seed=5
 *   asset-debug.html?asset=tree:oak_tree&variant=2&season=autumn&grid=3
 *   asset-debug.html?asset=house_pitched&variant=4&size=14,6,8   (a building at width, wall height, depth in metres)
 *   asset-debug.html?asset=spectator&person=hoodie&pose=clap&lineup=every+pose&watch=1
 *   asset-debug.html?asset=spectator&person=whitetee&shirt=logo:vodno (or livery:blocks)
 * `seed=-1` uses the in-world variant seed for `variant`.
 * "Copy camera link" (Camera section) shares the exact view (`cam`, `look`, `fov`, `clean=1` hides the panel).
 * The Options section shows only the controls the picked kind uses (`showOptions`); hidden ones keep their URL value.
 */
const DEFAULTS = {
  asset: 'rock_boulder',
  seed: -1,
  variant: 0,
  lod: 0,
  grid: 1,
  spacing: 0,
  wire: false,
  bounds: false,
  collider: false,
  turntable: false,
  /** Trees: leaf sprites drawn (off: the wood alone, to see what the sprays hang on). */
  leaves: true,
  repeat: 1,
  /** Trees: as on a map of this country (`us`: red oaks among the oaks, trees/refine.ts `kindOf`). */
  country: '',
  /** Trees: leaf colours of this season. */
  season: DEFAULT_SEASON as string,
  /**
   * Trees, tuning (`SpeciesDef.foliage`, `treeOverride`): `cover` / `sprite` scale the species' own leaf cover and
   * sprite size; `sparse` (share of thin variants), `sparseCover` (their cover), `light` / `clump` (`colorSpread`
   * exposure / clump) replace it, -1 = the species' own; `bare` = no leaves (`bareSpecies`).
   */
  cover: 1,
  sprite: 1,
  sparse: -1,
  sparseCover: -1,
  light: -1,
  clump: -1,
  bare: false,
  /** Spectators: a cast name / pose instead of the variant's (empty = the variant's), a row of all, heads turning. */
  person: '',
  pose: '',
  lineup: 'off',
  watch: false,
  /** Spectators: the print on the plain tops (`logo:<stage>` / `livery:<id>`; empty = the variant's). */
  shirt: '',
  /** Buildings: footprint shown, "width,wall height,depth" in metres (empty = 10,3.3,7). */
  size: '',
  /** Weather and hour of day (`Environment` reads `?weather=` / `?tod=`), as in the car viewer. */
  weather: 'dry',
  tod: VIEWER_HOUR,
  // Shared camera: cam / look / fov / clean (see "Copy camera link").
  ...CAMERA_LINK_DEFAULTS,
};
const state = readUrlState(DEFAULTS);
state.weather = paramOneOf(state.weather, offeredWeathers(), DEFAULTS.weather);
/** Half size of the sun's shadow box (m) for trees: a tall poplar and its evening shadow. */
const TREE_SHADOW_EXTENT = 40;
const sync = (push = false) => writeUrlState(state, DEFAULTS, push);

const isTree = (id: string) => id.startsWith('tree:');
/** Pack trees (catalog assets): a tree's shadow box, the season control. */
const isPack = (id: string) => id.startsWith('pack_');
type AssetKind = 'asset' | 'car' | 'tree' | 'tex';
const kindOf = (id: string): AssetKind =>
  id.startsWith('tex:')
    ? 'tex'
    : id.startsWith('car:')
      ? 'car'
      : isTree(id)
        ? 'tree'
        : 'asset';
// A tree needs a bigger shadow box than a prop (set at load: switching between the two reloads the page).
await prepareRenderer(loadQuality());
const shell = new ViewerShell({
  title: 'Asset debugger',
  shadowExtent:
    isTree(state.asset) || isPack(state.asset) ? TREE_SHADOW_EXTENT : 12,
});
const { scene, camera, controls } = shell;
const holder = new Group();
scene.add(holder);
let disposeCurrent: () => void = () => {};

// --- list ---------------------------------------------------------------------------
const items = [
  ...ASSET_CATALOG.map((a) => ({
    id: a.id,
    label: a.name,
    group: a.category,
    hint: a.description,
  })),
  ...CARS.map((c) => ({
    id: `car:${c.id}`,
    label: listLabel(c.name, isTestCar(c.id)),
    group: 'cars',
    hint: c.description,
  })),
  ...Object.entries(TREE_TYPES).map(([type, species]) => ({
    id: `tree:${type}`,
    label: species,
    group: 'trees',
    hint: type,
  })),
  ...TEXTURE_IDS().map((t) => ({
    id: `tex:${t}`,
    label: textureName(t),
    group: 'textures',
    hint: t,
  })),
];
shell.panel.section('Assets').list(items, state.asset, (id) => {
  const reload =
    isTree(id) !== isTree(state.asset) || isPack(id) !== isPack(state.asset);
  state.asset = id;
  state.lod = 0;
  ViewerShell.clearCameraLink(state); // the new asset is framed afresh
  sync(true);
  if (reload) return location.reload();
  lodCtl.set('0');
  rebuild(true);
});

const vars = shell.panel.section('Options');
const seedCtl = vars.seed('Seed', state.seed, (v) => {
  state.seed = v;
  sync();
  rebuild();
});
const seedNote = vars.note('');
const variantCtl = vars.slider(
  'Variant',
  state.variant,
  { min: 0, max: 7, step: 1 },
  (v) => {
    state.variant = v;
    sync();
    rebuild();
  },
);
const lodCtl = vars.select(
  'LOD',
  String(state.lod),
  ['0', '1', '2', '3'],
  (v) => {
    state.lod = Number(v);
    sync();
    rebuild();
  },
);
const gridCtl = vars.slider(
  'Instances N×N',
  state.grid,
  { min: 1, max: 40, step: 1 },
  (v) => {
    state.grid = v;
    sync();
    rebuild();
  },
);
const spacingCtl = vars.slider(
  'Gap (0 = auto)',
  state.spacing,
  { min: 0, max: 20, step: 0.5 },
  (v) => {
    state.spacing = v;
    sync();
    rebuild();
  },
);
const repeatCtl = vars.slider(
  'Repeat',
  state.repeat,
  { min: 1, max: 8, step: 1 },
  (v) => {
    state.repeat = v;
    sync();
    rebuild();
  },
);
const seasonCtl = vars.select('Season', state.season, [...SEASONS], (v) => {
  state.season = v;
  sync();
  rebuild();
});
const wireCtl = vars.checkbox('Wireframe', state.wire, (v) => {
  state.wire = v;
  sync();
  rebuild();
});
const boundsCtl = vars.checkbox('Bounds', state.bounds, (v) => {
  state.bounds = v;
  sync();
  rebuild();
});
const colliderCtl = vars.checkbox('Colliders', state.collider, (v) => {
  state.collider = v;
  sync();
  rebuild();
});
/** Box buildings: the footprint shown (`size` = width, wall height, depth in metres). */
const SIZE_DEFAULT = [10, 3.3, 7];
const sizeOf = (): number[] => parseVec3(state.size) ?? SIZE_DEFAULT;
const sizeCtls = (
  [
    ['Width (m)', 2, 50, 0.5],
    ['Wall height (m)', 2, 12, 0.1],
    ['Depth (m)', 2, 30, 0.5],
  ] as const
).map(([label, min, max, step], k) =>
  vars.slider(label, sizeOf()[k], { min, max, step }, (v) => {
    const next = sizeOf();
    next[k] = v;
    state.size = next.join(',');
    sync();
    rebuild();
  }),
);
vars.checkbox('Turntable', state.turntable, (v) => {
  state.turntable = v;
  sync();
});
const leavesCtl = vars.checkbox('Leaves', state.leaves, (v) => {
  state.leaves = v;
  sync();
  showLeaves();
});

// Trees: the species' foliage tuned live (regrown in the worker on each change; URL keeps it).
const tune = shell.panel.section('Tree tuning');
const tuneSlider = (
  label: string,
  key: 'cover' | 'sprite' | 'sparse' | 'sparseCover' | 'light' | 'clump',
  min: number,
  max: number,
  step: number,
) =>
  tune.slider(label, state[key], { min, max, step }, (v) => {
    state[key] = v;
    sync();
    rebuild();
  });
tuneSlider('Leaf cover ×', 'cover', 0.1, 1.5, 0.05);
tuneSlider('Sprite size ×', 'sprite', 0.4, 1.8, 0.05);
tuneSlider('Sparse share (-1 own)', 'sparse', -1, 1, 0.05);
tuneSlider('Sparse cover (-1 own)', 'sparseCover', -1, 1, 0.05);
tuneSlider('Light spread (-1 own)', 'light', -1, 0.8, 0.02);
tuneSlider('Clump colour (-1 own)', 'clump', -1, 0.3, 0.01);
tune.checkbox('Bare (no leaves)', state.bare, (v) => {
  state.bare = v;
  sync();
  rebuild();
});
tune.note('Each change regrows the variants (a few s).');

// Spectators: person and pose picked apart from the variant, a line-up, the heads that follow a car.
const fan = shell.panel.section('Spectator');
const OWN = 'from variant';
const personName = (i: number) => castPerson(i).name;
const fanSelect = (
  label: string,
  key: 'person' | 'pose' | 'shirt',
  options: string[],
) =>
  fan.select(label, state[key] || OWN, [OWN, ...options], (v) => {
    state[key] = v === OWN ? '' : v;
    sync();
    rebuild(state.lineup !== 'off');
  });
fanSelect('Person', 'person', SPECTATOR_PEOPLE.map(personName));
fanSelect('Pose', 'pose', [...SPECTATOR_ALL_POSES]);
fanSelect('Shirt', 'shirt', [
  ...EVENT_LOGO_STAGES.map((id) => `logo:${id}`),
  ...LIVERY_SHIRT_IDS.map((id) => `livery:${id}`),
]);
fan.select(
  'Line-up',
  state.lineup,
  ['off', 'every person', 'every pose'],
  (v) => {
    state.lineup = v;
    sync();
    rebuild(true);
  },
);
fan.checkbox('Heads follow the camera', state.watch, (v) => {
  state.watch = v;
  sync();
});
fan.note('Heads turn only when sitting or squatting.');

/** The species with the Tree tuning section's values (itself when they are all the defaults). */
function treeOverride(def: SpeciesDef): SpeciesDef {
  const f = def.foliage;
  const own = (v: number) => v < 0;
  const plain =
    state.cover === 1 &&
    state.sprite === 1 &&
    own(state.sparse) &&
    own(state.sparseCover) &&
    own(state.light) &&
    own(state.clump);
  if (plain) return state.bare ? bareSpecies(def, def.name) : def;
  const sparse = f.sparse ?? { share: 0, cover: 0.6 };
  const tuned: SpeciesDef = {
    ...def,
    foliage: {
      ...f,
      cover: (f.cover ?? 1) * state.cover,
      spriteSize: f.spriteSize * state.sprite,
      sparse: {
        share: own(state.sparse) ? sparse.share : state.sparse,
        cover: own(state.sparseCover) ? sparse.cover : state.sparseCover,
      },
      colorSpread: {
        ...f.colorSpread,
        ...(own(state.light) ? {} : { exposure: state.light }),
        ...(own(state.clump) ? {} : { clump: state.clump }),
      },
    },
  };
  return state.bare ? bareSpecies(tuned, def.name) : tuned;
}

const infoSec = shell.panel.section('Info');
const desc = infoSec.html('');
const info = infoSec.info();
shell.addCameraShare(shell.panel.section('Camera'), state, sync);
// The car viewer's Scene section without its backdrop.
const sceneSec = shell.panel.section(
  'Scene',
  state.weather !== DEFAULTS.weather || state.tod !== VIEWER_HOUR,
);
shell.addWeatherAndTime(sceneSec, state, sync, {
  tod: VIEWER_HOUR,
  hour: VIEWER_HOUR,
});
if (offeredWeathers().length > 1)
  sceneSec.note('Changing weather reloads the page.');
shell.addSceneSection(false, sceneSec);
if (state.tod !== VIEWER_HOUR) shell.setHour(state.tod);
shell.addHelp(
  [['F6', 'next tree debug view (trees)']],
  [
    'Every asset shares geometry + material across instances (InstancedMesh): raise Instances to stress-test.',
  ],
);

/**
 * Only the controls the picked kind uses (the others keep their URL value): props = seed, variant, LOD,
 * instances, wire, bounds, colliders; trees = seed, variant, instances, season, leaves; cars = livery number;
 * textures = repeat. `variants` / `lods` = the picked asset's counts.
 */
function showOptions(
  kind: AssetKind,
  variants = 1,
  lods = 1,
  boxBuilding = false,
): void {
  const show = (ctl: { el: HTMLElement }, on: boolean) => (ctl.el.hidden = !on);
  const asset = kind === 'asset';
  const tree = kind === 'tree';
  show(seedCtl, kind !== 'tex');
  seedNote.hidden = kind === 'tex';
  seedNote.textContent =
    kind === 'car'
      ? 'The livery number (0 and up).'
      : '-1 = the in-world seed of the variant.';
  show(variantCtl, (asset || tree) && variants > 1);
  variantCtl.setRange(0, Math.max(0, variants - 1));
  show(lodCtl, asset && lods > 1);
  lodCtl.el
    .querySelectorAll('option')
    .forEach((o, i) => (o.hidden = i >= lods));
  show(gridCtl, asset || tree);
  show(spacingCtl, asset || tree);
  show(repeatCtl, kind === 'tex');
  show(seasonCtl, tree);
  show(leavesCtl, tree);
  show(wireCtl, asset);
  show(boundsCtl, asset);
  show(colliderCtl, asset);
  for (const c of sizeCtls) show(c, asset && boxBuilding);
  tune.el.hidden = !tree;
  fan.el.hidden = state.asset !== 'spectator';
}

// --- build ---------------------------------------------------------------------------------
function frame(size: Vector3, center: Vector3): void {
  const r = Math.max(size.x, size.y, size.z) * 0.5 + 0.5;
  const span = state.grid > 1 ? spacingFor(size) * state.grid : 0;
  const d = r * 2.8 + span * 0.7;
  controls.target.copy(center);
  camera.position.set(
    center.x + d * 0.75,
    center.y + d * 0.45,
    center.z + d * 0.9,
  );
}

/** Instance scale of a building shown at `size` = "width,wall height,depth" (m; default a 10 x 7 m house, 3.3 m walls). */
function buildingScale(id: string): Vector3 {
  const [w, h, d] = sizeOf();
  return new Vector3(
    w,
    BOX_BUILDINGS.includes(id) && id.startsWith('house')
      ? h / HOUSE_WALL_FRACTION
      : h,
    d,
  );
}

function spacingFor(size: Vector3): number {
  return state.spacing || Math.max(1.5, Math.max(size.x, size.z) * 1.4);
}

/** Removes the "Loading <asset>" plate of the asset being built (cars: their GLB, trees: their variants). */
let hideLoading = () => {};
const loadingPlate = (name: string) => {
  hideLoading();
  return (hideLoading = showViewerLoading(
    `Loading ${name} …`,
    shell.panel.viewport,
  ));
};

function rebuild(reframe = false): void {
  hideLoading();
  disposeCurrent();
  holder.clear();
  holder.rotation.set(0, 0, 0);
  const id = state.asset;
  showOptions(kindOf(id));
  if (id.startsWith('tex:'))
    return showTexture(id.slice(4) as TextureId, reframe);
  if (id.startsWith('car:')) return showCar(id.slice(4), reframe);
  if (isTree(id)) return showTree(id.slice(5), reframe);
  if (
    id === 'spectator' &&
    (state.person || state.pose || state.shirt || state.lineup !== 'off')
  )
    return showSpectators(reframe);
  if (!hasAsset(id)) return;
  const meta = getAssetMeta(id);
  showOptions(
    'asset',
    meta.variants,
    meta.lods.length,
    BOX_BUILDINGS.includes(id) || id === 'house_windows',
  );
  if (isPack(id)) {
    seasonCtl.el.hidden = false;
    setPackSeason(seasonParam(state.season, DEFAULT_SEASON));
  }
  const lod = Math.min(state.lod, meta.lods.length - 1);
  const seed =
    state.seed < 0
      ? variantSeed(id, state.variant % meta.variants)
      : state.seed;
  const t0 = performance.now();
  const built: BuiltAsset = buildAsset(
    id,
    seed,
    state.variant % meta.variants,
    lod,
  );
  const buildMs = performance.now() - t0;

  const n = state.grid;
  const box = new Box3();
  for (const part of built.parts) {
    part.geometry.computeBoundingBox();
    box.union(part.geometry.boundingBox!);
  }
  // Box buildings are unit boxes scaled per instance to a footprint: show them at `size` (width, wall height, depth
  // in m), with the front door the world stands at them (world/buildings.ts).
  // (The windows alone are shown on the same footprint: on a unit wall no window fits.)
  const isBox = BOX_BUILDINGS.includes(id);
  const fit = isBox || id === 'house_windows' ? buildingScale(id) : undefined;
  if (fit) {
    box.min.multiply(fit);
    box.max.multiply(fit);
  }
  const size = box.getSize(new Vector3());
  const spacing = spacingFor(size);
  const mats: Material[] = [];
  let tris = 0;
  for (const part of built.parts) {
    const mat = state.wire ? wireCopy(part.material) : part.material;
    if (mat !== part.material) mats.push(mat);
    const mesh = new InstancedMesh(part.geometry, mat, n * n);
    const m = new Matrix4();
    let i = 0;
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        m.makeRotationY(n > 1 ? (x * 7 + z * 13) % 6.28 : 0).setPosition(
          (x - (n - 1) / 2) * spacing,
          // (A building goes a little into the ground, as in the world.)
          fit ? -BUILDING_SINK : 0,
          (z - (n - 1) / 2) * spacing,
        );
        if (fit) m.scale(fit);
        mesh.setMatrixAt(i++, m);
      }
    }
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.customDepthMaterial = shapedDepthMaterial(part.material);
    holder.add(mesh);
    tris += triCount(part.geometry) * n * n;
  }
  const extra: BufferGeometry[] = [];
  if (fit && isBox && lod === 0)
    tris += addOpenings(id, fit, n, spacing, extra);
  if (state.bounds) holder.add(new Box3Helper(box, 0xffcc00));
  if (state.collider)
    addColliders(
      meta.colliders ?? [],
      // A building's collider is its footprint box up to the wall top.
      fit && isBox
        ? new Vector3(
            fit.x,
            id.startsWith('house') ? fit.y * HOUSE_WALL_FRACTION : fit.y,
            fit.z,
          )
        : undefined,
    );

  info({
    id,
    category: meta.category,
    'seed used': seed,
    variant: `${state.variant % meta.variants} / ${meta.variants}`,
    lod: `${lod} (draw < ${meta.lods[lod].maxDistance} m${meta.lods[lod].castShadow ? ', shadows' : ''})`,
    lods: meta.lods.map((l) => l.maxDistance).join(' / ') + ' m',
    parts: built.parts
      .map((p) => (p.material as Material).name || p.material.type)
      .join(', '),
    'tris / instance': (tris / (n * n)).toLocaleString(),
    'tris total': tris.toLocaleString(),
    'draw calls': built.parts.length,
    size: `${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)} m`,
    colliders:
      meta.colliders?.map((c) => `${c.kind} r${c.r}`).join(', ') ?? 'none',
    'build ms': buildMs.toFixed(1),
  });
  desc.textContent = meta.description;
  if (reframe) frame(size, box.getCenter(new Vector3()));
  disposeCurrent = () => {
    for (const p of built.parts) p.geometry.dispose();
    for (const g of extra) g.dispose();
    for (const m of mats) m.dispose();
    holder.traverse((o) => o instanceof InstancedMesh && o.dispose());
  };
}

/** The picked spectator, or a line-up of every person / pose, side by side. */
function showSpectators(reframe: boolean): void {
  const meta = getAssetMeta('spectator');
  showOptions('asset', meta.variants, meta.lods.length);
  for (const c of [gridCtl, spacingCtl, boundsCtl, colliderCtl])
    c.el.hidden = true;
  const variant = state.variant % meta.variants;
  const own = spectatorPick(variant);
  const who =
    SPECTATOR_PEOPLE.find((i) => personName(i) === state.person) ?? own.who;
  const pose = SPECTATOR_ALL_POSES.find((p) => p === state.pose) ?? own.pose;
  const row =
    state.lineup === 'every person'
      ? SPECTATOR_PEOPLE.map((w) => ({ who: w, pose }))
      : state.lineup === 'every pose'
        ? SPECTATOR_ALL_POSES.map((p) => ({ who, pose: p }))
        : [{ who, pose }];
  const lod = Math.min(state.lod, meta.lods.length - 1);
  const seed = state.seed < 0 ? variantSeed('spectator', variant) : state.seed;
  setShirtOverride(state.shirt);
  const turn = Math.floor(variant / SPECTATOR_CAST);
  const cols = Math.min(row.length, 7);
  const box = new Box3();
  const geometries: BufferGeometry[] = [];
  const mats: Material[] = [];
  let tris = 0;
  row.forEach((f, i) => {
    const at = new Vector3(
      ((i % cols) - (cols - 1) / 2) * 1.4,
      0,
      -Math.floor(i / cols) * 2,
    );
    const shirt = shirtLook(f.who, state.shirt ? 0 : turn);
    for (const part of spectatorFigure(
      f.who,
      f.pose,
      lod,
      new Rng(seed + i),
      shirt,
    ).parts) {
      const mat = state.wire ? wireCopy(part.material) : part.material;
      if (mat !== part.material) mats.push(mat);
      const mesh = new InstancedMesh(part.geometry, mat, 1);
      mesh.setMatrixAt(0, new Matrix4().setPosition(at));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.customDepthMaterial = shapedDepthMaterial(part.material);
      holder.add(mesh);
      part.geometry.computeBoundingBox();
      box.union(part.geometry.boundingBox!.clone().translate(at));
      geometries.push(part.geometry);
      tris += triCount(part.geometry);
    }
  });
  info({
    id: 'spectator',
    variant: `${variant} / ${meta.variants}`,
    shown:
      row.length > 1
        ? `${row.length} figures (${state.lineup})`
        : `${personName(who)}, ${pose}`,
    lod,
    'tris / figure': Math.round(tris / row.length).toLocaleString(),
  });
  desc.textContent = meta.description;
  if (reframe) {
    const size = box.getSize(new Vector3());
    const d = Math.max(size.x * 1.25 + size.z / 2, size.y * 1.8, 3);
    box.getCenter(controls.target);
    camera.position.copy(controls.target).add(new Vector3(0, d * 0.3, d));
  }
  disposeCurrent = () => {
    for (const g of geometries) g.dispose();
    for (const m of mats) m.dispose();
    holder.traverse((o) => o instanceof InstancedMesh && o.dispose());
  };
}

/** The colliders as wireframes; `scale` = the instance scale of a box building (its collider is the unit box). */
function addColliders(
  cols: NonNullable<ReturnType<typeof getAssetMeta>['colliders']>,
  scale?: Vector3,
): void {
  const mat = new MeshBasicMaterial({ color: 0xff3366, wireframe: true });
  for (const c of cols) {
    const h = c.h ?? 1;
    const g =
      c.kind === 'cylinder'
        ? new CylinderGeometry(c.r, c.r, h, 16).translate(0, h / 2, 0)
        : c.kind === 'box' && c.hx && c.hz
          ? new BoxGeometry(c.hx * 2, h, c.hz * 2).translate(0, h / 2, 0)
          : new SphereGeometry(c.r, 16, 10);
    const mesh = new Mesh(g, mat);
    mesh.position.set(c.x ?? 0, c.y ?? 0, c.z ?? 0);
    if (scale) {
      mesh.scale.copy(scale);
      mesh.position.y -= BUILDING_SINK;
    }
    holder.add(mesh);
  }
}

/** The windows and front doors of the box buildings on show, as the world adds them; returns their triangles. */
function addOpenings(
  id: string,
  fit: Vector3,
  n: number,
  spacing: number,
  built: BufferGeometry[],
): number {
  const variant = state.variant % getAssetMeta(id).variants;
  const def: BuildingDef = {
    id: 0,
    x: 0,
    z: 0,
    w: fit.x,
    d: fit.z,
    angle: 0,
    h: sizeOf()[1],
    floors: variant >= (id === 'house_stone' ? 2 : 4) ? 2 : 1,
    type: id === 'building_flat' ? 'flat' : 'house',
    source: 'viewer',
    along: 0,
  };
  const flat = { height: () => 0 } as unknown as TerrainSampler;
  // (The style is the variant on show, not the one the building's id would pick.)
  const body = { ...buildingInstance(def, flat), asset: id, variant };
  let tris = 0;
  for (const inst of [
    buildingWindows(def, body),
    buildingDoor(def, flat, body),
  ]) {
    if (!inst) continue;
    const local = new Matrix4()
      .makeTranslation(inst.x, inst.y, inst.z)
      .scale(new Vector3(inst.sx ?? 1, inst.sy ?? 1, inst.sz ?? 1));
    for (const part of buildAsset(inst.asset, 0, inst.variant, 0).parts) {
      const mesh = new InstancedMesh(part.geometry, part.material, n * n);
      const m = new Matrix4();
      let i = 0;
      for (let z = 0; z < n; z++)
        for (let x = 0; x < n; x++) {
          m.makeRotationY(n > 1 ? (x * 7 + z * 13) % 6.28 : 0).setPosition(
            (x - (n - 1) / 2) * spacing,
            0,
            (z - (n - 1) / 2) * spacing,
          );
          mesh.setMatrixAt(i++, m.multiply(local));
        }
      mesh.receiveShadow = true;
      holder.add(mesh);
      built.push(part.geometry);
      tris += triCount(part.geometry) * n * n;
    }
  }
  return tris;
}

function showTexture(id: TextureId, reframe: boolean): void {
  const src = getTexture(id);
  const tex = src.clone();
  tex.repeat.set(state.repeat, state.repeat);
  tex.needsUpdate = true;
  const img = src.image as HTMLCanvasElement;
  const aspect = img.width / img.height;
  const mat = new MeshStandardMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.01,
    side: 2,
    roughness: 0.9,
  });
  const plane = new Mesh(new PlaneGeometry(4 * aspect, 4), mat);
  plane.position.y = 2.2;
  plane.castShadow = true;
  holder.add(plane);
  info({
    id,
    size: `${img.width} × ${img.height}`,
    colorSpace: src.colorSpace || 'linear',
    repeat: state.repeat,
  });
  desc.textContent =
    'Procedural canvas texture (engine/textures.ts). Shared by every material that uses it.';
  if (reframe) {
    controls.target.set(0, 2.2, 0);
    camera.position.set(0, 2.4, 7);
  }
  disposeCurrent = () => {
    plane.geometry.dispose();
    mat.dispose();
    tex.dispose();
  };
}

function showCar(carId: string, reframe: boolean): void {
  // Unknown / hidden (test-only, published build) ids fall back to the default car.
  const def = getCar(carId);
  const model = new CarModel(def, { livery: Math.max(0, state.seed) });
  model.root.position.y = def.physics.comHeight;
  holder.add(model.root);
  void model.ready.then(loadingPlate(def.name));
  info({
    id: carId,
    triangles: model.triangleCount().toLocaleString(),
    livery: Math.max(0, state.seed),
  });
  desc.innerHTML = `${def.description}<br/><a href="car-viewer.html?car=${encodeURIComponent(def.id)}&livery=${Math.max(0, state.seed)}">Open in car viewer →</a>`;
  if (reframe) frame(new Vector3(2, 1.5, 4.2), new Vector3(0, 0.7, 0));
  disposeCurrent = () => model.dispose();
}

/**
 * A tree type as the game draws it: its species' variants grown (or read from the disk cache) by `TreeLibrary`, drawn
 * by the game's `TreeRenderer` over a stand-in world of one chunk (flat ground, every tree in the first row), so its
 * levels, fades, sprites, impostor and shadows are the stage's; the shell's sun and sky light it. `seed` -1: the
 * variants in order from `variant` at the species' mean size; else hashed poses (variant, turn, size) from `seed`.
 */
let trees: Trees | null = null;
let treeJob = 0;
function showTree(type: string, reframe: boolean): void {
  if (!(type in TREE_TYPES)) return;
  const job = ++treeJob;
  const season = seasonParam(state.season, DEFAULT_SEASON);
  const def = treeOverride(speciesOfType(type)); // (bare: its own variant count)
  showOptions('tree', variantCount(def));
  info({ id: type, species: def.name, status: 'growing ...' });
  desc.textContent = '';
  const t0 = performance.now();
  disposeCurrent = () => {
    treeJob++;
  };
  const loaded = loadingPlate(TREE_TYPES[type]);
  void TreeLibrary.load(
    TreeLibrary.speciesOf([type], season).map(treeOverride),
    shell.renderer,
    undefined,
    undefined,
    shell.quality.fineTrees,
    (state.country || undefined) as Country | undefined,
  ).then((lib) => {
    if (job !== treeJob) return lib.dispose();
    loaded();
    const count = variantCount(def);
    const n = state.grid;
    const mean = (def.scale[0] + def.scale[1]) / 2;
    const lv = lib.variant(def.name, state.variant % count)!;
    const spacing = state.spacing || Math.max(3, lv.info.radius * 2.6 * mean);
    const fixed = state.seed < 0;
    const instances: ScatterInstance[] = [];
    for (let i = 0; i < n * n; i++) {
      const p = placeTree('asset-debug', Math.max(0, state.seed) + i, type);
      instances.push({
        asset: type,
        variant: fixed ? (state.variant + i) % count : p.variant,
        x: ((i % n) - (n - 1) / 2) * spacing,
        y: 0,
        z: (Math.floor(i / n) - (n - 1) / 2) * spacing,
        rotY: fixed ? 0 : p.rotY,
        scale: fixed ? mean : p.scale,
        tiltX: 0,
        tiltZ: 0,
        tree: p.pose,
      });
    }
    const chunk: ScatterChunk = { instances, colliders: [], breakables: [] };
    const empty: ScatterChunk = {
      instances: [],
      colliders: [],
      breakables: [],
    };
    const at = (cx: number, cz: number) =>
      cx === 0 && cz === 0 ? chunk : empty;
    const half = spacing * n + 100;
    const world = {
      road: {
        query: (_x: number, _z: number, out: RoadQuery) =>
          Object.assign(out, { found: true, distance: 0, halfWidth: 0 }),
      },
      scatter: { chunkSize: 4 * half, cachedChunk: at, chunk: at },
      map: { bounds: { minX: -half, maxX: half, minZ: -half, maxZ: half } },
      analytic: { height: () => 0 },
    } as unknown as World;
    const q = shell.quality;
    // (counted before the renderer takes the shapes: `TreeLibrary.release`)
    const tris = lv.levels.map((g) => triCount(g).toLocaleString()).join(' / ');
    const mine = createTrees(
      world,
      lib,
      {
        lodScale: q.treeLodScale,
        maxDistance: q.viewDistance,
        forestDistance: q.forestDistance,
        shadowDistance: q.treeShadowDistance,
        shadowExtent: TREE_SHADOW_EXTENT,
      },
      shell.renderer,
    );
    trees = mine;
    holder.add(mine.group);
    showLeaves();
    const height = lv.info.height * mean;
    // (After the async load: a shared camera link, applied meanwhile, still wins.)
    if (reframe && !state.cam) {
      // The whole stand in view from a person's height off the ground, a little above the tree's middle.
      const d =
        Math.max(height, spacing * (n - 1) + lv.info.radius * mean * 2) * 1.5;
      controls.target.set(0, height * 0.45, 0);
      camera.position.set(
        d * 0.7,
        Math.min(height * 0.5, 1.6 + d * 0.15),
        d * 0.7,
      );
    }
    mine.updateNow(camera);
    mine.checkPrepass(shell.renderer, scene, camera);
    info({
      id: type,
      species: def.name,
      season,
      variant: fixed
        ? `${state.variant % count} / ${count}`
        : `hashed (${count})`,
      'height (mean size)': `${height.toFixed(1)} m`,
      'crown radius': `${(lv.info.radius * mean).toFixed(1)} m`,
      'tris LOD0 / LOD1': tris,
      sprites: lv.spriteCount.toLocaleString(),
      'load ms': (performance.now() - t0).toFixed(0),
      generated: `${lib.stats.variants - lib.stats.cached} (cached ${lib.stats.cached})`,
    });
    desc.textContent =
      "Drawn by the game's tree renderer: orbit out for its levels; F6 cycles the debug views (levels, lighting only, normals). Spec: .claude/reference/trees/Species.md.";
    disposeCurrent = () => {
      mine.dispose();
      lib.dispose();
      if (trees === mine) trees = null;
    };
  });
}

/** Leaf sprites on / off (the `Leaves` toggle). */
function showLeaves(): void {
  for (const part of ['near', 'prepass', 'far'] as const)
    trees?.setPartVisible(part, state.leaves);
}

function wireCopy(m: Material): Material {
  const c = m.clone();
  (c as MeshStandardMaterial).wireframe = true;
  return c;
}

function triCount(g: BufferGeometry): number {
  return (g.index ? g.index.count : g.getAttribute('position').count) / 3;
}

const q = new Quaternion();
const up = new Vector3(0, 1, 0);
shell.onFrame((dt) => {
  if (state.turntable) {
    q.setFromAxisAngle(up, dt * 0.5);
    // (WebGPU's trees stand in the world, not in their group: the camera goes round them)
    if (trees && isGpu(shell.renderer))
      camera.position
        .sub(controls.target)
        .applyQuaternion(q.invert())
        .add(controls.target);
    else holder.quaternion.multiply(q);
  }
  trees?.update(camera);
  trees?.place(camera, [shell.env.sun]);
  // The spectators' shader turns their heads to a "car": here the camera (within 60 m).
  worldUniforms.wsWatch.value.set(
    camera.position.x,
    camera.position.z,
    state.watch && state.asset === 'spectator' ? 1 : 0,
    60,
  );
});
// F6: the tree debug views (off -> levels -> lighting only -> normals), as in the game.
window.addEventListener('keydown', (e) => {
  if (e.code === 'F6' && trees) {
    e.preventDefault();
    trees.cycleDebug();
  }
});

// The park, yard, village and forest props' models are chunks of their own (`loadSimready`), as are most pack trees' and the
// vehicles only some maps have (`loadVehicles`).
const propsLoaded = loadingPlate('asset models');
void Promise.all([
  loadSimready('park', 'yard', 'village', 'forest'),
  loadTreePacks(...LAZY_PACK_KINDS),
  loadVehicles(...VEHICLE_GROUPS),
]).then(() => {
  propsLoaded();
  rebuild(true);
  // A shared camera link wins over the automatic framing.
  shell.applyCameraLink(state);
});
