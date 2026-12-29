import { JUNCTION_ASPHALT } from '../world/junctions';
import {
  ROAD_WEAR_FRAGMENT,
  ROAD_NOISE,
  ROAD_WEAR_FRAGMENT_PARS,
  ROAD_WEAR_NORMAL,
  ROAD_WEAR_ROUGHNESS,
  ROAD_WEAR_VERTEX,
  ROAD_WEAR_VERTEX_PARS,
} from '../world/road-wear';
import {
  ROAD_LITTER_DEFINES,
  ROAD_LITTER_GLSL,
  addRoadLitterUniforms,
  roadLitterData,
} from '../world/road-litter';
import { GROUND_LAYER, GROUND_MEAN, GROUND_SCAN } from './ground-textures';
import {
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Material,
  RepeatWrapping,
  RGBAFormat,
  ShaderChunk,
  SRGBColorSpace,
  Texture,
  Vector2,
  type MeshStandardMaterial,
} from 'three';
import type { MapDef } from '../maps/shared/types';
import { mapPaving, pavingTile, type PavingId } from './paving';
import { loadQuality } from './quality';
import { getTexture } from './textures';
import { freePicture } from './free-arrays';
import { gpuMaterial } from './gpu/switch';
import { type Surfacing, SURFACINGS } from '../world/v2/props';

/**
 * Baked asphalt for the paved roads: a colour map plus a normal map with the roughness packed in its alpha, per road
 * type and per size (`./asphalt/<id>.<size>.{color,normal,rough}.webp`, drawn by `scripts/asphalt/bake.mjs`; a map's
 * paving set can have its own, `./asphalt/<set>/<id>...`, engine/paving.ts `pavingTile`).
 * High loads the 1024 px set, Medium and Low their own 512 px set. The road material (`world/road-mesh.ts`
 * `getRoadMaterial`) takes the maps from here; until a set has loaded it is a plain dark surface, and a set that
 * fails to load falls back to the procedural tile of the same id (`engine/textures.ts`).
 */
export type RoadSurfaceId =
  | 'road_tarmac'
  | 'road_tarmac_kerbed'
  | 'road_tarmac_junction'
  | 'road_tarmac_plain_junction'
  | 'road_tarmac_lines'
  | 'road_tarmac_new'
  | 'road_tarmac_new_junction'
  | 'road_tarmac_new_plain'
  | 'road_tarmac_plain'
  | 'road_tarmac_plain_kerbed'
  | 'road_city'
  | 'road_street'
  | 'road_street4'
  | 'road_parkway'
  | 'road_motorway'
  | 'junction_asphalt';

/** Metres per tile along the road: the baked tiles' `len` (scripts/asphalt/gen.js presets) and `texLength` (world/road-mesh.ts). */
export const ROAD_SURFACE_LEN: Record<RoadSurfaceId, number> = {
  road_tarmac: 7,
  road_tarmac_kerbed: 7,
  road_tarmac_junction: 7,
  road_tarmac_plain_junction: 7,
  road_tarmac_lines: 7,
  road_tarmac_new: 7,
  road_tarmac_new_junction: 7,
  road_tarmac_new_plain: 7,
  road_tarmac_plain: 7,
  road_tarmac_plain_kerbed: 7,
  road_city: 8,
  road_street: 8,
  road_street4: 12,
  road_parkway: 12,
  road_motorway: 12,
  junction_asphalt: 8,
};

/**
 * Tiles laid in metres on the network's own paving (uv = metres / 8, world/v2/mesh-base.ts `TEX`), not edge to edge: the
 * metres one covers across, and where across it the way's centre line lies (m from u = 0, the right pavement edge).
 */
const METRES: Partial<
  Record<RoadSurfaceId, { across: number; centre: number }>
> = {
  road_motorway: { across: 12, centre: 5.7 },
};

/**
 * Roads with repair patches drawn by the shader (so they never repeat): the parkway and motorway, dark and square-cut.
 * The number scales their count (`rsPatch` in `applyRoadSurface`). The country roads' wear is meshes (world/stage-wear.ts).
 */
const PATCHES: Partial<Record<RoadSurfaceId, number>> = {
  road_parkway: 0.45,
  road_motorway: 0.3,
};
/** The junction asphalt each stage road surface blends into at side road mouths (world/junctions.ts). */
export const JUNCTION_OF = JUNCTION_ASPHALT as Partial<
  Record<RoadSurfaceId, RoadSurfaceId>
>;
/** Strength of the 9 m / 3 m blotches (1 = default): a calmer tone where the real road is even. */
const TONE: Partial<Record<RoadSurfaceId, number>> = {
  road_tarmac_lines: 0.6,
  road_tarmac_new: 0.35,
  road_tarmac_new_junction: 0.35,
  road_tarmac_new_plain: 0.35,
  road_tarmac_plain: 0.6,
  road_tarmac_plain_kerbed: 0.6,
};

/**
 * Colour over the baked tile: the country roads' tiles are a pale blue-grey, as bright in the sun as the meadow beside
 * them; real asphalt is the darkest thing in a field and a little warm.
 */
const TINT: Partial<Record<RoadSurfaceId, readonly [number, number, number]>> =
  {
    ...Object.fromEntries(
      (
        [
          'road_tarmac',
          'road_tarmac_kerbed',
          'road_tarmac_junction',
          'road_tarmac_plain_junction',
          'road_tarmac_lines',
          'road_tarmac_plain',
          'road_tarmac_plain_kerbed',
        ] as const
      ).map((id) => [id, [0.78, 0.76, 0.73] as const]),
    ),
    // (a sun-bleached warm grey, as light as the roads beside it in photos)
    road_motorway: [1, 0.975, 0.935],
    // (the fresh tile is baked dark already: a touch warmer, not darker)
    road_tarmac_new: [0.96, 0.95, 0.93],
    road_tarmac_new_junction: [0.96, 0.95, 0.93],
    road_tarmac_new_plain: [0.96, 0.95, 0.93],
  };

let roadTone = 1;
/** `RoadDef.tone` of the map being built (set before its road materials are made: they are shared by the session). */
export function setRoadTone(tone: number): void {
  roadTone = tone;
}
/** The tone set by `setRoadTone` (part of a road material's cache key: world/road-mesh.ts). */
export function mapRoadTone(): number {
  return roadTone;
}

let roadCanopy = true;
/** `RoadDef.noCanopyShade` of the map being built (inverted): false = its paved road materials skip the baked tree shadows. */
export function setRoadCanopy(on: boolean): void {
  roadCanopy = on;
}
/** The flag set by `setRoadCanopy` (part of a road material's cache key: world/road-mesh.ts). */
export function mapRoadCanopy(): boolean {
  return roadCanopy;
}

/** Constants of the wear shader (world/road-wear.ts): the terrain's soil and gravel layers, dust / mud / rubber tones. */
export const WEAR_DEFINES = [
  `#define RW_SOIL_LAYER ${GROUND_LAYER.soil.toFixed(1)}`,
  `#define RW_SOIL_SCALE ${(1 / GROUND_SCAN.soil).toFixed(4)}`,
  `#define RW_SOIL_MEAN ${GROUND_MEAN.soil.toFixed(4)}`,
  `#define RW_GR_LAYER ${GROUND_LAYER.gravel.toFixed(1)}`,
  `#define RW_GR_SCALE ${(1 / GROUND_SCAN.gravel).toFixed(4)}`,
  `#define RW_GR_MEAN ${GROUND_MEAN.gravel.toFixed(4)}`,
  // linear luminance of the dust film and the mud (the soil scan normalised to 1)
  '#define RW_DUST 0.21',
  '#define RW_MUD 0.085',
  // darkening of a full rubber line
  '#define RW_RUB 0.6',
  ...Object.entries(ROAD_LITTER_DEFINES).map(([k, v]) => `#define ${k} ${v}`),
].join('\n');

export const isRoadSurface = (id: string): id is RoadSurfaceId =>
  Object.prototype.hasOwnProperty.call(ROAD_SURFACE_LEN, id);

interface Surface {
  map: Texture;
  normal: DataTexture;
}

// (by file: `pavingTile`)
const surfaces = new Map<string, Surface>();
const pending = new Map<string, Promise<Surface | undefined>>();

/** 1024 px set on High, the 512 px set on Medium / Low. */
const tileSize = () => (loadQuality().name === 'high' ? 1024 : 512);

function image(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`road surface: ${url}`));
    img.src = url;
  });
}

function pixels(img: HTMLImageElement): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height).data;
}

async function loadSurface(
  id: RoadSurfaceId,
  file: string,
): Promise<Surface | undefined> {
  const size = tileSize();
  try {
    const urls = await Promise.all(
      (['color', 'normal', 'rough'] as const).map(async (part) => {
        const m = await import(`./asphalt/${file}.${size}.${part}.webp`);
        return (m.default ?? m) as string;
      }),
    );
    const [color, normal, rough] = await Promise.all(urls.map(image));
    const aniso = size === 1024 ? 16 : 8;
    const map = new Texture(color);
    map.colorSpace = SRGBColorSpace;
    map.wrapS = map.wrapT = RepeatWrapping;
    map.minFilter = LinearMipmapLinearFilter;
    map.anisotropy = aniso;
    const metres = METRES[id];
    if (metres) {
      map.repeat.set(8 / metres.across, 8 / ROAD_SURFACE_LEN[id]);
      map.offset.x = metres.centre / metres.across;
    }
    map.needsUpdate = true;
    // Normal xyz + roughness (the rough map's green) in one RGBA texture: one sampler. Rows bottom-up for a DataTexture.
    const n = pixels(normal);
    const r = pixels(rough);
    const out = new Uint8Array(n.length);
    const row = size * 4;
    for (let y = 0; y < size; y++) {
      const src = (size - 1 - y) * row;
      for (let x = 0; x < row; x += 4) {
        const s = src + x;
        const d = y * row + x;
        out[d] = n[s];
        out[d + 1] = n[s + 1];
        out[d + 2] = n[s + 2];
        out[d + 3] = r[s + 1];
      }
    }
    const nt = new DataTexture(out, size, size, RGBAFormat);
    nt.wrapS = nt.wrapT = RepeatWrapping;
    nt.minFilter = LinearMipmapLinearFilter;
    nt.magFilter = LinearFilter;
    nt.generateMipmaps = true;
    nt.anisotropy = aniso;
    nt.repeat.copy(map.repeat);
    nt.offset.copy(map.offset);
    nt.needsUpdate = true;
    return { map, normal: nt };
  } catch (e) {
    console.warn(e);
    return undefined;
  }
}

const layered = new Map<string, DataArrayTexture>();

/**
 * A junction set and the normal map of the road that blends into it as three layers of one array (0 junction colour,
 * still sRGB encoded: the shader decodes it; 1 junction normal + roughness; 2 the road's), rows bottom-up as the sets'
 * own textures sample: one sampler, not three. The stage road's shader sits on the 16 texture units a fragment program
 * may have, the headlights' shadow map at night included.
 */
function junctionLayers(
  id: string,
  s: Surface,
  road: string,
  roadSet: Surface,
): DataArrayTexture {
  const key = `${road}:${id}`;
  let t = layered.get(key);
  if (t) return t;
  const normal = s.normal.image;
  const color = pixels(s.map.image as HTMLImageElement);
  const size = normal.width;
  const data = new Uint8Array(size * size * 4 * 3);
  const row = size * 4;
  for (let y = 0; y < size; y++)
    data.set(color.subarray((size - 1 - y) * row, (size - y) * row), y * row);
  data.set(normal.data as Uint8Array, size * row);
  data.set(roadSet.normal.image.data as Uint8Array, 2 * size * row);
  t = new DataArrayTexture(data, size, size, 3);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = s.map.anisotropy;
  t.needsUpdate = true;
  freePicture(t);
  layered.set(key, t);
  return t;
}

/** Load one set (once); resolves undefined when it could not be loaded. */
export function loadRoadSurface(
  id: RoadSurfaceId,
  /** The paving set whose own tile to take, if it has one. */
  paving: PavingId | undefined = mapPaving(),
): Promise<Surface | undefined> {
  const file = pavingTile(id, paving);
  let p = pending.get(file);
  if (!p) {
    p = loadSurface(id, file).then((s) => {
      if (s) surfaces.set(file, s);
      return s;
    });
    pending.set(file, p);
  }
  return p;
}

/** The sets a map draws: its stage road, the paved side roads, and the city street kinds. Others load on demand. */
export function roadSurfaceIds(map: MapDef): RoadSurfaceId[] {
  const ids = new Set<RoadSurfaceId>(['road_tarmac', 'road_tarmac_junction']);
  // (a network that paints the stage's lines lays each lined tile's plain twin: world/v2/props.ts `plain`)
  const lines = !!map.network?.stageOnNetwork;
  const add = (t?: string) => {
    if (t && isRoadSurface(t)) {
      ids.add(t);
      const j = JUNCTION_OF[t];
      if (j) ids.add(j);
      const plain = lines
        ? (SURFACINGS as Record<string, Surfacing | undefined>)[t]?.plain
        : undefined;
      if (plain) add(plain.tile);
    }
  };
  add(map.road.texture);
  for (const s of map.road.sections ?? []) add(s.texture);
  add(map.cityStreets?.asphalt);
  // (the network's motorway and its forks: world/v2/mesh-base.ts `BAKED`)
  if (
    map.network?.pack === 'mk-rural' &&
    map.network.data.edges.some((e) => e.kind === 'motorway')
  )
    for (const t of ['road_motorway', 'road_tarmac_new_junction']) add(t);
  if (map.cityStreets)
    for (const t of [
      'road_city',
      'road_street',
      'road_street4',
      'road_parkway',
      'junction_asphalt',
    ])
      add(t);
  return [...ids];
}

/** Fetch a map's road sets (behind the loading overlay), so the road never shows the placeholder. */
export async function preloadRoadSurfaces(map: MapDef): Promise<void> {
  await Promise.all(
    roadSurfaceIds(map).map((id) => loadRoadSurface(id, map.road.paving)),
  );
}

/**
 * Give a road material its baked maps (or the placeholder + an in-place upgrade when they are not loaded yet).
 * The tone shader multiplies the colour by blotches (9 m, 3 m) and streaks along the road that never repeat, so the
 * tile does not show along a long straight. Roads in `PATCHES` also get dark repair patches (one cell of road = 10 m,
 * at most two patches in a cell).
 * `wear` = the stage road's rally wear (world/road-wear.ts: cut dirt, rubber, mouth mud; the mesh brings
 * the `rwA` / `rwB` attributes).
 */
export function applyRoadSurface(
  m: MeshStandardMaterial,
  id: RoadSurfaceId,
  junction: RoadSurfaceId | undefined = JUNCTION_OF[id],
  wear = false,
  /** A road section's own tone, over the map's (`setRoadTone`). */
  sectionTone = 1,
): void {
  // (the map's set as the material is made, not as its tiles arrive)
  const paving = mapPaving();
  const file = pavingTile(id);
  const jFile = junction && pavingTile(junction);
  const configure = (s: Surface | undefined, js?: Surface) => {
    if (!s) {
      // Not available: the procedural tile of the same id (engine/textures.ts).
      m.map = getTexture(id);
      m.bumpMap = m.map;
      m.bumpScale = 1.2;
      m.roughness = 0.86;
      m.color.setScalar(1);
      m.needsUpdate = true;
      return;
    }
    m.map = s.map;
    m.normalMap = s.normal;
    m.normalScale = new Vector2(1, 1);
    m.roughness = 1;
    const tint = TINT[id] ?? [1, 1, 1];
    const k =
      (id === 'road_tarmac_new' ||
      id === 'road_tarmac_new_junction' ||
      id === 'road_tarmac_new_plain'
        ? 1
        : roadTone) * sectionTone;
    m.color.setRGB(tint[0] * k, tint[1] * k, tint[2] * k);
    const scale = {
      value: new Vector2(METRES[id]?.across ?? 6, ROAD_SURFACE_LEN[id]),
    };
    const jLen = { value: junction ? ROAD_SURFACE_LEN[junction] : 1 };
    const patch = { value: PATCHES[id] ?? 0 };
    const tone = { value: TONE[id] ?? 1 };
    gpuMaterial(m, 'asphalt', {
      map: s.map,
      normal: s.normal,
      length: scale.value.y,
      width: scale.value.x,
      junction: js && {
        // (made when a shader asks for it: many roads never meet another surface)
        get set() {
          return junctionLayers(jFile!, js, file, s);
        },
        length: jLen.value,
      },
      patches: patch.value,
      tone: tone.value,
      wear: wear ? roadLitterData() : undefined,
    });
    m.onBeforeCompile = (shader, renderer) => {
      // World shading (canopy / cloud shadows) hooks the default `onBeforeCompile`: keep it.
      Material.prototype.onBeforeCompile.call(m, shader, renderer);
      shader.uniforms.rsScale = scale;
      shader.uniforms.rsPatch = patch;
      shader.uniforms.rsTone = tone;
      if (wear) {
        // (tGround and the litter's own: world/road-litter.ts)
        addRoadLitterUniforms(shader);
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>${ROAD_WEAR_VERTEX_PARS}`,
          )
          .replace(
            '#include <project_vertex>',
            `#include <project_vertex>${ROAD_WEAR_VERTEX}`,
          );
        shader.fragmentShader =
          `${WEAR_DEFINES}\n${shader.fragmentShader}`.replace(
            '#include <lights_pars_begin>',
            // (after the world shading's own functions: \`wsCanopyCover\`)
            `#include <lights_pars_begin>\n${ROAD_LITTER_GLSL}`,
          );
      }
      // Junction blend: the same asphalt laid by world XZ, mixed in by `jw` (colour, normal, roughness, tone), under
      // the road's own tint (`diffuse`): without it every mouth and edge it fades into was a paler strip.
      const j = !!js;
      if (js) {
        shader.uniforms.jSet = { value: junctionLayers(jFile!, js, file, s) };
        shader.uniforms.jLen = jLen;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            attribute float jw;
            varying float vJw;
            varying vec2 vJXZ;`,
          )
          .replace(
            '#include <project_vertex>',
            `#include <project_vertex>
            vJw = jw;
            vJXZ = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;`,
          );
      }
      const nSample = j
        ? 'mix( texture( jSet, vec3( vNormalMapUv, 2.0 ) ), texture( jSet, vec3( vJXZ / jLen, 1.0 ) ), vJw )'
        : 'texture2D( normalMap, vNormalMapUv )';
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec2 rsScale;
          uniform float rsPatch;
          uniform float rsTone;
          ${j ? 'uniform mediump sampler2DArray jSet; uniform float jLen; varying float vJw; varying vec2 vJXZ;' : ''}
          ${ROAD_NOISE}
          ${wear ? ROAD_WEAR_FRAGMENT_PARS : ''}`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          {
            vec2 rsM = vMapUv * rsScale;
            float rsT = 0.6 * rsNoise( rsM / 9.0 ) + 0.4 * rsNoise( rsM / 2.7 + 7.1 );
            float rsS = rsNoise( vec2( rsM.x * 1.6, rsM.y / 22.0 ) + 3.3 );
            float rsK = 0.5 * rsT - 0.25 + 0.22 * ( rsS - 0.5 );
            ${
              j
                ? `if ( vJw > 0.0 ) {
              diffuseColor.rgb = mix( diffuseColor.rgb, diffuse * sRGBTransferEOTF( texture( jSet, vec3( vJXZ / jLen, 0.0 ) ) ).rgb, vJw );
              float rsJ = 0.6 * rsNoise( vJXZ / 9.0 ) + 0.4 * rsNoise( vJXZ / 2.7 + 7.1 );
              rsK = mix( rsK, 0.5 * rsJ - 0.25, vJw );
            }`
                : ''
            }
            diffuseColor.rgb *= 1.03 + rsTone * rsK;
            // The slab's side (a skirt, world/road-slab.ts) darkens: the cut face of the asphalt layer, not more road. Keyed
            // on the drawn face's own slope (a skirt shares its top vertices with the road edge, so its vertex normals would
            // only shade the buried toe); no road gets this steep.
            {
              vec3 rsFn = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
              float rsUp = abs( dot( rsFn, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) ) );
              diffuseColor.rgb *= 1.0 - 0.4 * ( 1.0 - smoothstep( 0.7, 0.85, rsUp ) );
            }
            if ( rsPatch > 0.0 ) {
              float rsCi = floor( rsM.y / 10.0 );
              float rsFy = rsM.y - rsCi * 10.0;
              float rsCov = 0.0;
              for ( int k = 0; k < 2; k ++ ) {
                vec2 id = vec2( rsCi, float( k ) * 17.0 + 1.0 );
                if ( rsHash( id ) < rsPatch * ( k == 0 ? 1.0 : 0.35 ) ) {
                  // (square repairs: 0.8 - 2.8 m across, 1.2 - 6 m long)
                  float hl = 0.6 + 2.4 * rsHash( id + 3.7 );
                  float hw = 0.4 + 1.0 * rsHash( id + 7.3 );
                  float cy = hl + 0.2 + ( 9.6 - 2.0 * hl ) * rsHash( id + 11.9 );
                  float rsX = rsHash( id + 19.1 );
                  float cx = rsX < 0.5 ? 1.7 + 2.6 * step( 0.25, rsX ) + 0.5 * ( rsHash( id + 23.3 ) - 0.5 ) : 0.9 + 4.2 * rsHash( id + 29.9 );
                  vec2 q = vec2( ( rsM.x - cx ) / hw, ( rsFy - cy ) / hl );
                  q += 0.02 * ( vec2( rsNoise( rsM * 2.3 ), rsNoise( rsM * 2.3 + 9.0 ) ) - 0.5 );
                  float d = max( abs( q.x ), abs( q.y ) );
                  rsCov = max( rsCov, 1.0 - smoothstep( 0.95, 1.0, d ) );
                }
              }
              diffuseColor.rgb *= 1.0 - 0.35 * rsCov * ( 0.75 + 0.25 * rsNoise( rsM * 9.0 ) );
            }
            ${wear ? ROAD_WEAR_FRAGMENT : ''}
          }`,
        )
        // Roughness rides in the normal map's alpha.
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness * ${nSample}.a;${wear ? ROAD_WEAR_ROUGHNESS : ''}`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          ShaderChunk.normal_fragment_maps
            .split('texture2D( normalMap, vNormalMapUv )')
            .join(nSample) + (wear ? ROAD_WEAR_NORMAL : ''),
        );
    };
    // (the blended shader is different code: its own program)
    m.customProgramCacheKey = () =>
      Material.prototype.customProgramCacheKey.call(m) +
      (js ? ':junction' : '') +
      (wear ? ':wear' : '');
    m.needsUpdate = true;
  };
  const s = surfaces.get(file);
  const js = jFile ? surfaces.get(jFile) : undefined;
  if (s && (!junction || js)) return configure(s, js);
  // Placeholder until the set arrives: a plain dark asphalt grey.
  m.color.setRGB(0.1, 0.1, 0.1);
  m.roughness = 0.9;
  void Promise.all([
    loadRoadSurface(id, paving),
    junction ? loadRoadSurface(junction, paving) : undefined,
  ]).then(([a, b]) => configure(a, b));
}
