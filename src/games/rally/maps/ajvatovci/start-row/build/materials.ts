import { named } from '../../../../world/named-materials';
import {
  DoubleSide,
  FrontSide,
  MeshStandardMaterial,
  ShaderChunk,
  type DataArrayTexture,
  type Material,
} from 'three';
import { gpuMaterial } from '../../../../engine/gpu/switch';
import { getTexture, type TextureId } from '../../../../engine/textures';
import { textureArray } from '../../../../engine/texture-array';
import { addWorldUniforms } from '../../../../engine/world-shading';

/**
 * Materials of the start row. Every material is a MeshStandardMaterial with vertex colours (the
 * geometry carries each building's paint), so a handful of materials - and draw calls - cover the
 * whole row. `tile` is the size in metres one texture repeat covers; the geometry helpers bake UVs
 * as metres / tile.
 */
interface MatDef {
  map?: TextureId;
  /** Metres one repeat of the texture covers (u, v). */
  tile: [number, number];
  roughness: number;
  metalness?: number;
  /**
   * Ground decal layer: pulled towards the camera so it never z-fights what is under it. 1 = ground
   * (yards, lawn), 2 = on top of that (patches, patio), 3 = painted markings.
   */
  decal?: 1 | 2 | 3;
  alphaTest?: number;
  doubleSided?: boolean;
  envMapIntensity?: number;
  /** Does it cast shadows (ground decals and glass do not). */
  shadow?: boolean;
  /** Thinner than a texel of the far shadow map: a dotted line there, so it casts into the near one only. */
  thin?: boolean;
  flatShading?: boolean;
  /** < 1: see-through (clear glass). */
  opacity?: number;
  /** Not in the shared texture array: for landmarks that build with their own (kit.ts `own`). */
  own?: boolean;
  /** Alpha-blended (mesh fences: thin lines that mip down to a faint haze instead of vanishing). */
  blend?: boolean;
}

export const MATS = {
  /** Painted render walls. */
  render: { map: 'lot_render', tile: [4, 4], roughness: 0.93 },
  /** Insulated sandwich-panel cladding. */
  panel: { map: 'lot_panel', tile: [4, 4], roughness: 0.55, metalness: 0.12 },
  /** Trapezoid steel sheeting (walls, hipped roofs). */
  sheet: { map: 'lot_sheet', tile: [2, 2], roughness: 0.5, metalness: 0.3 },
  /** Roller door slats. */
  roller: {
    map: 'lot_roller_door',
    tile: [1, 0.9],
    roughness: 0.45,
    metalness: 0.35,
  },
  /** Window / curtain-wall glazing; UVs 0..1 per pane. */
  glass: {
    map: 'lot_glass',
    tile: [1, 1],
    roughness: 0.06,
    metalness: 0.55,
    envMapIntensity: 4,
    shadow: false,
  },
  /**
   * `glass` laid flat on a far wall face (no hole): pulled towards the camera like a decal - a few cm off the wall
   * are under one step of the depth buffer hundreds of metres off, and the panes flickered through the wall.
   */
  farGlass: {
    map: 'lot_glass',
    tile: [1, 1],
    roughness: 0.06,
    metalness: 0.55,
    envMapIntensity: 4,
    shadow: false,
    decal: 2,
  },
  /** Clear balustrade glass. */
  railGlass: {
    tile: [1, 1],
    roughness: 0.04,
    metalness: 0.1,
    opacity: 0.22,
    envMapIntensity: 3,
    shadow: false,
  },
  /** Flat roofs. */
  roofing: { map: 'lot_roofing', tile: [4, 4], roughness: 0.9 },
  /** Solar panels; UVs 0..1 per panel. */
  solar: {
    map: 'lot_solar',
    tile: [1, 1],
    roughness: 0.22,
    metalness: 0.5,
    envMapIntensity: 3,
  },
  /** Fascia sign; UVs 0..1. */
  sign: { map: 'lot_sign_mileks', tile: [1, 1], roughness: 0.6 },
  /** Ilinden station name board (maps/ajvatovci/station); UVs 0..1. */
  stationSign: { map: 'lot_sign_station', tile: [1, 1], roughness: 0.55 },
  /** The boards of Ginovci's market (top half) and post office (maps/petralica/ginovci); UVs 0..1. */
  villageSigns: { map: 'lot_sign_village', tile: [1, 1], roughness: 0.55 },
  /** Red-white striped barrier. */
  barrier: { map: 'lot_barrier', tile: [1, 1], roughness: 0.8 },
  /** Wire mesh fence (alpha-tested). */
  fence: {
    map: 'lot_fence',
    tile: [0.5, 0.5],
    roughness: 0.6,
    metalness: 0.6,
    blend: true,
    doubleSided: true,
    shadow: false,
  },
  /** A building site's knitted shade net (alpha-tested: its pinholes), dyed by the vertex colour. */
  shadeNet: {
    map: 'lot_shade_net',
    tile: [1, 1],
    roughness: 0.9,
    alphaTest: 0.5,
    doubleSided: true,
  },
  /** Plain painted surfaces (trim, frames, posts): vertex colour only. */
  paint: { tile: [1, 1], roughness: 0.75 },
  /** Bare metal (frames, rails, poles, pipes). */
  metal: { tile: [1, 1], roughness: 0.4, metalness: 0.75 },
  /** Power lines. */
  wire: { tile: [1, 1], roughness: 0.4, metalness: 0.75, thin: true },
  /** A rusty round bollard (cylinder UVs 0..1: round, up). */
  rustPost: {
    map: 'lot_rust_post',
    tile: [1, 1],
    roughness: 0.85,
    metalness: 0.25,
  },
  /** Foliage and soil (flat shaded, vertex colour). */
  leaf: { tile: [1, 1], roughness: 1, flatShading: true },
  /** Yard asphalt. */
  asphalt: {
    map: 'lot_asphalt',
    tile: [5, 5],
    roughness: 0.96,
    decal: 1,
    shadow: false,
  },
  /** Loose gravel (construction sites). */
  gravel: {
    map: 'gravel',
    tile: [4, 4],
    roughness: 1,
    decal: 1,
    shadow: false,
  },
  /** Dumped sand / crushed stone (the scans of maps/shared/piles.ts): heaps that cast shadows. */
  sand: {
    map: 'facade_sand',
    tile: [1.8, 1.8],
    roughness: 1,
    envMapIntensity: 0.7,
  },
  aggregate: {
    map: 'facade_aggregate',
    tile: [2.6, 2.6],
    roughness: 1,
    envMapIntensity: 0.7,
  },
  /** Sand / crushed stone spilled over the ground round a heap (decals; sand a layer up: it lies over the stone's). */
  sandSpill: {
    map: 'facade_sand',
    tile: [1.8, 1.8],
    roughness: 1,
    decal: 2,
    shadow: false,
  },
  stoneSpill: {
    map: 'facade_aggregate',
    tile: [2.6, 2.6],
    roughness: 1,
    decal: 1,
    shadow: false,
  },
  /**
   * The same stone as a see-through layer over the land's gravel (the Vodno pull-off): the vertex colour's alpha says how
   * much of it shows.
   */
  gritTint: {
    map: 'facade_aggregate',
    tile: [2.6, 2.6],
    roughness: 1,
    decal: 1,
    shadow: false,
    blend: true,
  },
  /** Wet earth and washed stones laid on the stage road (Petralica's brook): over its own polygon offset (-3 / -6). */
  creekEarth: {
    map: 'facade_aggregate',
    tile: [2.6, 2.6],
    roughness: 1,
    decal: 2,
    shadow: false,
    blend: true,
  },
  creekStone: {
    map: 'facade_limestone',
    tile: [1.2, 1.2],
    roughness: 0.8,
    envMapIntensity: 0.6,
    // (and over the water between them)
    decal: 3,
  },
  /** Concrete block paving (yards, sidewalks). */
  pavers: {
    map: 'lot_pavers',
    tile: [3.2, 3.2],
    roughness: 0.9,
    decal: 1,
    shadow: false,
  },
  /** Concrete slabs (aprons, kerbs, patios). */
  concrete: {
    map: 'lot_concrete',
    tile: [4, 4],
    roughness: 0.92,
    decal: 1,
    shadow: false,
  },
  /** A patch of paving or slabs laid over a yard (its own layer so it never fights the yard under it). */
  patchConcrete: {
    map: 'lot_concrete',
    tile: [4, 4],
    roughness: 0.92,
    decal: 2,
    shadow: false,
  },
  /** Asphalt laid over another ground decal (the hilltop gate apron over the gravel car park). */
  patchAsphalt: {
    map: 'lot_asphalt',
    tile: [5, 5],
    roughness: 0.96,
    decal: 2,
    shadow: false,
  },
  patchPavers: {
    map: 'lot_pavers',
    tile: [3.2, 3.2],
    roughness: 0.9,
    decal: 2,
    shadow: false,
  },
  /** Lawn. */
  lawn: {
    map: 'grass',
    tile: [3, 3],
    roughness: 1,
    decal: 1,
    shadow: false,
  },
  /** Grass that fades out (alpha in the vertex colour) into the land's own. */
  lawnSoft: {
    map: 'grass',
    tile: [3, 3],
    roughness: 1,
    decal: 1,
    shadow: false,
    blend: true,
  },
  /** Painted road markings / parking bays: vertex colour on a decal. */
  marking: { tile: [1, 1], roughness: 0.7, decal: 3, shadow: false },
  /** A worn left-or-right lane arrow (u across, v along; one 1.8 x 4 m repeat). */
  arrowLeftRight: {
    map: 'road_arrow_left_right',
    tile: [1.8, 4],
    roughness: 0.8,
    alphaTest: 0.02,
    decal: 3,
    blend: true,
    shadow: false,
  },
  /** Hilltop church (maps/ajvatovci/hilltop): rough-cut limestone walls. */
  ashlar: { map: 'lot_ashlar', tile: [2, 2], roughness: 0.92 },
  /** Dry-stone grey limestone (Vodno's walls; a Poly Haven scan, so its landmark waits for the facade photos). */
  drystone: { map: 'facade_drystone', tile: [3.2, 3.2], roughness: 0.95 },
  /** Layered limestone (the Vodno rock cuts' scan): the trail start's stone posts and flat stones; half the sky's sheen. */
  limestone: {
    map: 'facade_limestone',
    tile: [1.2, 1.2],
    roughness: 0.95,
    envMapIntensity: 0.6,
  },
  /** Pine bark (the trees' scan, browned by the vertex colour): roots across the Vodno trail; u round, v along. */
  bark: {
    map: 'facade_bark',
    tile: [0.5, 1],
    roughness: 0.95,
    envMapIntensity: 0.6,
  },
  /** Weathered timber boards (the Vodno gazebos: walls, beams, rails, tables); boards run along u. */
  timber: { map: 'facade_timber', tile: [3.2, 3.2], roughness: 0.9 },
  /** The same turned a quarter way: grain up a post. */
  timberPost: { map: 'facade_timber_v', tile: [3.2, 3.2], roughness: 0.9 },
  /** Hilltop bell tower: rubble stone masonry. */
  rubble: { map: 'lot_rubble', tile: [2, 2], roughness: 0.95 },
  /** Low concrete walls (the hilltop courtyard wall). */
  wall: { map: 'lot_concrete', tile: [4, 4], roughness: 0.92 },
  /** Spun-concrete power poles (maps/petralica/ginovci/poles.ts): u round the pole, v up it. */
  castPole: {
    map: 'facade_cast_pole',
    tile: [1.2, 2.4],
    roughness: 0.95,
    envMapIntensity: 0.7,
    own: true,
  },
  /** Clay roof tiles: u along the eaves, v up the slope. */
  tiles: { map: 'lot_roof_tiles', tile: [2, 2], roughness: 0.8 },
  /** Bitumen shingles (the Vodno hairpin's pavilion): u along the eaves, v up the slope. */
  shingles: { map: 'lot_shingles', tile: [2, 2], roughness: 0.95 },
  /** Interlocking pantiles (the Glasbach village, the Vodno inn), tinted per roof; UVs as `tiles`. */
  pantiles: { map: 'lot_pantiles', tile: [2, 2], roughness: 0.75 },
  /** Terracotta brick infill (the Vodno crossroad hotel). */
  brick: { map: 'lot_brick', tile: [2, 2], roughness: 0.9 },
  /** Face brick tinted per building (the Jackie apartment blocks and towers at Kew Gardens). */
  paleBrick: { map: 'lot_brick_pale', tile: [2, 2], roughness: 0.9 },
} satisfies Record<string, MatDef>;

export type MatKey = keyof typeof MATS;

const cache = new Map<MatKey, Material>();

/** The shared material for `key` (created on first use; needs the DOM for its texture). */
export const lotMaterial = named('lot', (key: MatKey): Material => {
  let m = cache.get(key);
  if (m) return m;
  const def: MatDef = MATS[key];
  m = new MeshStandardMaterial({
    map: def.map ? getTexture(def.map) : null,
    vertexColors: true,
    roughness: def.roughness,
    metalness: def.metalness ?? 0,
    envMapIntensity: def.envMapIntensity ?? 1,
    alphaTest: def.alphaTest ?? 0,
    side: def.doubleSided ? DoubleSide : FrontSide,
    flatShading: def.flatShading ?? false,
    transparent: def.opacity !== undefined || !!def.blend,
    opacity: def.opacity ?? 1,
    depthWrite: def.opacity === undefined && !def.blend,
    polygonOffset: !!def.decal,
    polygonOffsetFactor: -2 * (def.decal ?? 0),
    polygonOffsetUnits: -4 * (def.decal ?? 0),
  });
  m.name = `lot_${key}`;
  cache.set(key, m);
  return m;
});

/**
 * Material groups: the keys of a group share ONE material (and one mesh per tile) - their textures are
 * layers of one texture array and roughness / metalness / env strength ride on a per-vertex `lotMat`
 * attribute. Cuts the row's ~20 materials per tile to a handful of draw calls. Keys outside a group
 * keep their own material: signs (wide textures), glass (casts no shadow; in 'solid' the panes shadow their
 * own frames), fence, leaf (flat shaded), markings.
 */
export type MatGroup = 'solid' | 'ground' | 'patch';
const GROUPS: Partial<Record<MatKey, MatGroup>> = {
  render: 'solid',
  panel: 'solid',
  sheet: 'solid',
  roller: 'solid',
  roofing: 'solid',
  solar: 'solid',
  barrier: 'solid',
  paint: 'solid',
  metal: 'solid',
  rustPost: 'solid',
  ashlar: 'solid',
  rubble: 'solid',
  drystone: 'solid',
  limestone: 'solid',
  bark: 'solid',
  timber: 'solid',
  timberPost: 'solid',
  wall: 'solid',
  tiles: 'solid',
  brick: 'solid',
  paleBrick: 'solid',
  sand: 'solid',
  aggregate: 'solid',
  sandSpill: 'patch',
  stoneSpill: 'ground',
  asphalt: 'ground',
  gravel: 'ground',
  pavers: 'ground',
  concrete: 'ground',
  lawn: 'ground',
  patchConcrete: 'patch',
  patchAsphalt: 'patch',
  patchPavers: 'patch',
  pantiles: 'solid',
  castPole: 'solid',
};
/** Decal layer of each group (same polygon offsets as the single materials). */
const GROUP_DECAL: Record<MatGroup, number> = { solid: 0, ground: 1, patch: 2 };
/** Side of a texture-array layer (px); every texture is resampled to it. */
const LAYER = 512;

export const groupOf = (key: MatKey): MatGroup | undefined => GROUPS[key];

let layers: TextureId[] | undefined;
const layerIds = (): TextureId[] =>
  (layers ??= layersOf(
    (Object.keys(GROUPS) as MatKey[]).filter((k) => !(MATS[k] as MatDef).own),
  ));

/** The textures of `keys`, each once: the layers of an array made for them. */
export const layersOf = (keys: MatKey[]): TextureId[] => [
  ...new Set(
    keys.map((k) => (MATS[k] as MatDef).map).filter((m): m is TextureId => !!m),
  ),
];

/**
 * Per-vertex material of a grouped key: texture layer (-1 = none; its place in `ids`, else in the shared array),
 * roughness, metalness, env strength.
 */
export function lotMatOf(
  key: MatKey,
  own?: TextureId[],
): [number, number, number, number] {
  const def: MatDef = MATS[key];
  const ids = own ?? layerIds();
  if (own && def.map && !own.includes(def.map))
    throw new Error(`lot material "${key}": not in the map's own texture set`);
  return [
    def.map ? ids.indexOf(def.map) : -1,
    def.roughness,
    def.metalness ?? 0,
    def.envMapIntensity ?? 1,
  ];
}

let array: DataArrayTexture | undefined;
/** Every grouped key's texture, resampled to LAYER x LAYER, as one sRGB texture array. */
const lotArray = (): DataArrayTexture =>
  (array ??= textureArray(layerIds(), LAYER));

const ownArrays = new Map<string, DataArrayTexture>();
/** An array of just these textures, one for all the groups that ask for the same. */
function ownArray(ids: TextureId[]): DataArrayTexture {
  const key = ids.join('+');
  let a = ownArrays.get(key);
  if (!a) ownArrays.set(key, (a = textureArray(ids, LAYER)));
  return a;
}

const groupCache = new Map<string, Material>();

/**
 * The shared material of a group (vertex colours x array layer; PBR values per vertex). `plain`: vertex colours only,
 * no texture array - for landmarks that use only untextured keys (building the array renders every lot texture).
 * `ids`: an array of just these textures in place of the shared one.
 */
export const groupMaterial = named(
  'lot group',
  (
    group: MatGroup,
    plain: boolean | undefined,
    ids: TextureId[] | undefined,
  ): Material => {
    const cacheKey = plain
      ? `${group}-plain`
      : ids
        ? `${group}-${ids.join('+')}`
        : group;
    const m = groupCache.get(cacheKey);
    if (m) return m;
    const decal = GROUP_DECAL[group];
    const mat = new MeshStandardMaterial({
      vertexColors: true,
      polygonOffset: decal > 0,
      polygonOffsetFactor: -2 * decal,
      polygonOffsetUnits: -4 * decal,
    });
    const maps = plain
      ? undefined
      : { value: ids ? ownArray(ids) : lotArray() };
    gpuMaterial(mat, 'lot', { maps });
    mat.onBeforeCompile = (shader) => {
      addWorldUniforms(shader);
      if (maps) shader.uniforms.lotMaps = maps;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute vec4 lotMat;\nvarying vec4 vLotMat;\nvarying vec2 vLotUv;',
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvLotMat = lotMat;\nvLotUv = uv;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          plain
            ? '#include <common>\nvarying vec4 vLotMat;\nvarying vec2 vLotUv;'
            : '#include <common>\nuniform mediump sampler2DArray lotMaps;\nvarying vec4 vLotMat;\nvarying vec2 vLotUv;',
        )
        .replace(
          '#include <map_fragment>',
          plain
            ? ''
            : // Sampled outside any branch (a layer change across a pixel quad keeps its derivatives).
              'vec4 lotTex = texture( lotMaps, vec3( vLotUv, max( floor( vLotMat.x + 0.5 ), 0.0 ) ) );\n' +
                'diffuseColor *= vLotMat.x < -0.5 ? vec4( 1.0 ) : lotTex;',
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = vLotMat.y;',
        )
        .replace(
          '#include <metalnessmap_fragment>',
          'float metalnessFactor = vLotMat.z;',
        )
        .replace(
          // The uniform carries scene.environmentIntensity (scene.environment lit materials): scale it, never replace it.
          '#include <envmap_physical_pars_fragment>',
          ShaderChunk.envmap_physical_pars_fragment
            .split('envMapIntensity')
            .join('( envMapIntensity * vLotMat.w )'),
        );
    };
    mat.customProgramCacheKey = () => (plain ? 'lot-plain-v1' : 'lot-array-v2');
    mat.name = `lot_${cacheKey}`;
    groupCache.set(cacheKey, mat);
    return mat;
  },
);

export const groupCastsShadow = (group: MatGroup): boolean => group === 'solid';

export const castsShadow = (key: MatKey): boolean => {
  const def: MatDef = MATS[key];
  return def.shadow ?? true;
};

/** Casts into the far shadow map too. */
export const castsFar = (key: MatKey): boolean =>
  castsShadow(key) && !(MATS[key] as MatDef).thin;

export const tileOf = (key: MatKey): [number, number] => MATS[key].tile;
