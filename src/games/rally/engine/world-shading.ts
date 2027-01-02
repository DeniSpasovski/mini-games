import {
  Color,
  Material,
  MathUtils,
  Matrix3,
  Matrix4,
  ShaderChunk,
  Vector2,
  Vector3,
  Vector4,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import {
  LOD_FADE_FRAGMENT,
  LOD_FADE_PARS_FRAGMENT,
  LOD_FADE_PARS_VERTEX,
  LOD_FADE_VERTEX,
} from '../world/lod-fade';
import { gpuMaterial } from './gpu/switch';
import { gradeColor, gradeUniforms, type ResolvedGrade } from './grade';
import { PUDDLE_GLSL } from '../puddles';
import {
  CAR_SURROUND_DIFFUSE,
  CAR_SURROUND_PARS,
  carSurroundUniforms,
} from './car-reflections';
import {
  GRID_TILES,
  PROBE_CELL,
  PROBE_HIGH,
  PROBE_LOW,
  TILE_PROBES,
} from '../world/sky-bake';

/**
 * World shading shared by every material of the rally pages, installed once when this module is imported
 * (`engine/environment.ts` imports it):
 *
 * - **Cloud shadows:** the sun's direct light is dimmed under drifting clouds (world-space noise from the `macro`
 *   texture, projected along the sun onto a cloud layer). Every lit material (standard / physical / lambert).
 * - **Sun shadows:** three's lookup in the sun's shadow map is blended with the far shadow map (world/far-shadow.ts)
 *   by how much the sun's covers the fragment (`wsNearWeight`: its box edge and `wsNear` from the camera).
 * - **Canopy shadows:** ground materials (`defines.RALLY_GROUND`: terrain, roads, grass cards) lose the sun under a
 *   baked top-down tree-shadow texture (world/canopy-shadows.ts) - only where neither shadow map reaches; not on a map's
 *   paved roads with `RoadDef.noCanopyShade` (define `RALLY_NO_CANOPY`).
 * - **Height fog + sun glow:** `FogExp2` whose density falls off with height above the focus point (valleys hazier,
 *   hill tops and aerial views clearer) and a fog colour that warms towards the sun. Every material with `fog`
 *   (incl. the dust).
 * - **Wind:** vertex sway for materials with `defines.RALLY_WIND` (= sway per metre² of height above the asset
 *   origin; foliage materials in `engine/materials.ts`), phase from the instance position.
 * - **Flags:** cloth materials with `defines.RALLY_FLAG` fly downwind and ripple (`FLAG_VERTEX`).
 * - **Level fades:** materials with `defines.RALLY_LOD_FADE` dither between detail levels (world/lod-fade.ts).
 * - **Leaf translucency:** materials with `defines.RALLY_FOLIAGE` glow a little when the sun is behind them.
 * - **Wet surfaces (rain):** `setWet`. Every lit standard / physical material gets a water film: porous (rough,
 *   non-metal) surfaces darken, roughness drops and bumps flatten under the film, most on surfaces facing up (water
 *   runs off walls); lambert foliage darkens a little. The method of Lagarde ("Water drop 3b - physically based wet
 *   surfaces").
 *
 * How: ShaderChunk overrides (fog, begin_vertex, lights) that read the `ws*` uniforms below, and a default
 * `Material.onBeforeCompile` that hands those uniforms (shared objects) to every program. Materials with their own
 * `onBeforeCompile` (terrain, lamps) call `addWorldUniforms(shader)`; ShaderMaterials (dust) merge `worldUniforms`
 * and include `WORLD_SHADING_DECL`. A program that never gets the uniforms reads 0 = everything off, i.e. plain
 * three.js shading - so pages that never call `setWorldShading` look exactly as before.
 */

/** Shared uniform objects (same references in every program). */
/** How many roofed zones the wet shading sees at once (the nearest to the camera). */
export const DRY_ZONES = 12;
/** Directions round the car the puddles know the height of the trees in (`wsTreeLine`). */
export const TREE_LINE = 32;
/** Daylight reaches this far into a tunnel from its portal before the roof's dark is full (m). */
export const PORTAL_LIGHT = 8;

/** Level rays `Headlights.clip` casts for walls in the beam, and their spacing (rad): +-1 rad, past the spill's width (0.85). */
export const HEAD_WALL_RAYS = 21;
export const HEAD_WALL_STEP = 0.1;
/** Lamp units a car's head lamps light from, both sides together (`Headlights.sync`, `wsLowBeam`). */
export const HEAD_UNITS = 8;

export const worldUniforms = {
  wsTime: { value: 0 },
  /** What sitting fans watch (engine/people-skin-material.ts): xy car x / z, z on (0 / 1), w range (m). */
  wsWatch: { value: new Vector4(0, 0, 0, 0) },
  wsSunDir: { value: new Vector3(0, 1, 0) },
  /** x strength (0 = off), y coverage 0..1, z noise frequency (1/m), w cloud layer height above the ground (m). */
  wsCloud: { value: new Vector4(0, 0.4, 1 / 1000, 1200) },
  /** Sun through gaps in a cloud deck: x times the dimmed sun (0 = none), y the noise level they open under, z from how far (m). */
  wsSunGaps: { value: new Vector3(0, 0.34, 0) },
  /** xy cloud drift (m/s), z foliage sway strength (0 = still), w sway frequency (rad/s). */
  wsWind: { value: new Vector4(4.2, 4.2, 0, 1.3) },
  /** xyz sun glow added to the fog colour towards the sun (linear, 0 = off), w height falloff (1/m, 0 = off). */
  wsFog: { value: new Vector4(0, 0, 0, 0) },
  /** Height (m) where the fog has the map's `fogDensity`: the focus point (car / orbit target), `setFogBase`. */
  wsFogBase: { value: 0 },
  wsMacro: { value: null as Texture | null },
  /** Canopy shadow texture (world/canopy-shadows.ts) and its ground mapping: x0, z0, 1/width, 1/depth. */
  wsCanopy: { value: null as Texture | null },
  wsCanopyMap: { value: new Vector4(0, 0, 0, 0) },
  /** The finer canopy window following the camera (world/canopy-shadows.ts) and its ground mapping. */
  wsCanopyLocal: { value: null as Texture | null },
  wsCanopyLocalMap: { value: new Vector4(0, 0, 0, 0) },
  /** Forest floor (`GroundTint.shade`, 0 = off): the share of the sky light the crowns shut out over the ground under them. */
  wsCanopyAO: { value: 0 },
  /** Trunk feet (world/trunk-shade.ts; in the local canopy texture's lower half): ground mapping, strength (0 = off). */
  wsTrunkMap: { value: new Vector4(0, 0, 0, 0) },
  wsTrunkK: { value: 0 },
  /** Sun flecks in the baked tree shadows (`environment.canopyGaps`, 0 = solid crowns; `wsCanopyDark`). */
  wsCanopyGaps: { value: 0 },
  /**
   * Ground occlusion (engine/ground-ao.ts, `GROUND_AO`): R the sky a point on the ground sees past what stands round it,
   * G the ground's height; its box (x0, z0, 1 / size) and strength (w, 0 = off).
   */
  wsGroundAO: { value: null as Texture | null },
  wsGroundAOMap: { value: new Vector4(0, 0, 0, 0) },
  /**
   * Daylight (`setSkyVis`, `SKY_VIS`): the sky light a stand of trees shuts out round a point. x on (0 = off), y the
   * share it cuts off a face turned sideways / down, z off a face turned up, w the share of the sky a crown's leaves get.
   */
  wsSkyVis: { value: new Vector4(0, 0, 0, 0) },
  /** Daylight (`setSkyVis`): the share of the sun a leaf gets in its own crown's shade, 1 = the per-map look's. */
  wsLeafSun: { value: 1 },
  /** Daylight (`setSkyVis`): the share of the light through the leaves (`FOLIAGE_TERM`) a sunlit leaf passes, 1 = the per-map look's. */
  wsLeafThru: { value: 1 },
  /** Daylight (`setSkyVis`): the share of the sun on leaves, near cards to the far forest (`SUN_TERMS`), 1 = the per-map look's. */
  wsLeafLit: { value: 1 },
  /** Baked terrain light (world/terrain-light.ts: R the shadow line, G sky in view, B its penumbra), its ground mapping and strengths. */
  wsTerrain: { value: null as Texture | null },
  wsTerrainMap: { value: new Vector4(0, 0, 0, 0) },
  /** x the hill shadows', y the sky light's strength (0 = off), z the heights' base (m). */
  wsTerrainK: { value: new Vector3(0, 0, 0) },
  /** Shadow-map box on the ground: centre x, z, half extent (m), canopy shadow strength (0 = off). */
  wsShadowBox: { value: new Vector4(0, 0, 60, 0) },
  /**
   * The sun's shadow map fades out between these distances from the camera (m; y = 0: only at its box's edge), so it
   * is gone before trees stop casting into it; z: how much closer the far map fades in (`setNearShadowFade`).
   */
  wsNear: { value: new Vector3(0, 0, 0) },
  /**
   * The far shadow map (engine/far-shadow.ts, `setFarShadow`): x strength (0 = off), y texel size (uv), z normal
   * offset (m), w depth bias; its world -> [0, 1] matrix and depth texture.
   */
  wsFar: { value: new Vector4(0, 0, 0, 0) },
  /** Where the far map has its crowns (a disc on the ground): centre x, z, fade-out start / end radius (m). */
  wsFarDisc: { value: new Vector4(0, 0, 0, 1e9) },
  wsFarMatrix: { value: new Matrix4() },
  wsFarShadow: { value: null as Texture | null },
  /**
   * The far forest painted on the ground (`setForest`): canopy colour (linear) and the distance (m) where the trees
   * end; the ground under the canopy texture turns this colour over the last quarter before it (w = 0: off).
   */
  wsForest: { value: new Vector4(0, 0, 0, 0) },
  /** The car's low beam in world space (`engine/night-glow.ts`): colour x strength (black = lights off), lamp position, aim. */
  wsHead: { value: new Color(0, 0, 0) },
  wsHeadPos: { value: new Vector3() },
  wsHeadDir: { value: new Vector3(0, 0, 1) },
  /** The car's up in world space (`setHeadBeam`): the low beam's cut-off follows the car's pitch and roll (`wsLowBeam`). */
  wsCarUp: { value: new Vector3(0, 1, 0) },
  /**
   * The car's head lamps (`Headlights.sync`): the centred beams' light, from it back to the lamp faces, from it to the
   * right-hand lamp (half their spacing) and one lamp's lens radius (m), for the beam's near field (`wsLowBeam`).
   */
  wsHeadCentre: { value: new Vector3(0, -1e6, 0) },
  wsHeadBack: { value: new Vector3() },
  wsHeadSide: { value: new Vector3() },
  wsHeadLens: { value: 0.08 },
  /**
   * Each lit unit of the lamps (a bulb's bowl, a projector lens, a whole lamp: `HeadlampMount.units`, both sides), from
   * the centred beams' light to its face, and its lens: half width and half height (m), 1 = round (radius = x); how many.
   */
  wsHeadUnit: {
    value: Array.from({ length: HEAD_UNITS }, () => new Vector3()),
  },
  wsHeadUnitLens: {
    value: Array.from({ length: HEAD_UNITS }, () => new Vector3()),
  },
  wsHeadUnits: { value: 0 },
  /** The car's low beam cut-off softness (sine of the angle): a projector cuts sharp, an old reflector soft. */
  wsHeadSoft: { value: 0.012 },
  /**
   * The car's own body (`Headlights.sync`): world to the car's own space, and its box there. A lamp lights nothing of its
   * own car (its housing faces forward, the bonnet and bumper sit behind or below its lens). Empty box = none.
   */
  wsHeadToCar: { value: new Matrix4() },
  wsHeadBodyMin: { value: new Vector3(1, 1, 1) },
  wsHeadBodyMax: { value: new Vector3(-1, -1, -1) },
  /**
   * Walls in the beam (`Headlights.clip`): the lamps' centre, the car's level forward and +x side, and per level ray (fanned
   * HEAD_WALL_STEP rad apart from the car's -x side to its +x side) 1 / the distance to the wall (0 = none) and the wall's
   * top and lower edge (a guard rail's is open below) above the lamps (m); per gap between two rays 1 when both hit one wall (its face runs from hit to hit), else 0.
   */
  wsHeadO: { value: new Vector3() },
  wsHeadF: { value: new Vector3(0, 0, 1) },
  wsHeadR: { value: new Vector3(1, 0, 0) },
  wsHeadInv: { value: new Array<number>(HEAD_WALL_RAYS).fill(0) },
  wsHeadTop: {
    value: Array.from({ length: HEAD_WALL_RAYS }, () => new Vector2()),
  },
  wsHeadJoin: { value: new Array<number>(HEAD_WALL_RAYS - 1).fill(0) },
  /** 0..1: how much the street lamps glow (`Environment.lightNeed`). */
  wsLamp: { value: 0 },
  /** The share of the env map's diffuse light that is cut (0 = all of it used; `setEnvDiffuse`). Reflections keep it all. */
  wsEnvCut: { value: 0 },
  /**
   * x how wet the world is 0..1 (0 = dry, off), y rain rate (mm/h; 0 = not raining), z the world height (m) the wet
   * ends at when w = 1 (fog: damp only below its top).
   */
  wsWet: { value: new Vector4(0, 0, 0, 0) },
  /** 0 = no puddles drawn (the perf panel's switch; the wheels still meet them). */
  wsPuddles: { value: 1 },
  /** Fog layer (an inversion, `setFogLayer`): top (world y, m), density inside (1/m), falloff above the top (1/m), on. */
  wsFogLayer: { value: new Vector4(0, 0, 0.05, 0) },
  /** The layer's colour (linear). */
  wsFogLayerColor: { value: new Color(0.6, 0.62, 0.64) },
  /**
   * Aerial perspective (`setHaze`): rgb the haze's light (linear, before tone mapping: what a fully hazed hill shows),
   * w = 1 on (the fog then works before tone mapping, `HAZE_FRAGMENT`), 0 = the plain display-space fog.
   */
  wsHaze: { value: new Vector4(0, 0, 0, 0) },
  /** Plant colour (`setPlants`): the share of its colour a plant keeps at four brightnesses, and x the exposure (0 = off). */
  wsPlantKeep: { value: new Vector4(1, 1, 1, 1) },
  wsPlant: { value: 0 },
  /** Plant colour: how much brighter plants in the shade are drawn (1 = as lit; `EnvironmentDef.plantLight`). */
  wsPlantLight: { value: 1 },
  /**
   * Daylight (`setSkyHaze`): the haze's light varies round the view like the sky's horizon, rgb x cos(azimuth from
   * the sun) added to `wsHaze.rgb`, w = 1 on; `wsHazeLobe` x cos^12 is the glow round a low sun.
   */
  wsHazeSun: { value: new Vector4(0, 0, 0, 0) },
  wsHazeLobe: { value: new Color(0, 0, 0) },
  /** xyz how much more each channel is dimmed than the mean (blue most: far land turns blue), w the haze's tail (see `HAZE_FRAGMENT`). */
  wsAerial: { value: new Vector4(0.87, 1.0, 1.2, 1.2) },
  /** Dirt on the player's car (`setCarDirt`): rgb the dust's colour (linear), w how dirty (0 = clean). */
  wsCarDirt: { value: new Vector4(0, 0, 0, 0) },
  /** World to the car's model space (y = 0 ground, +z forward), for `RALLY_CAR_DIRT` materials. */
  wsCarInv: { value: new Matrix4() },
  /** The car's half length, height and half width (m). */
  wsCarBox: { value: new Vector3(2, 1.4, 0.9) },
  /** The car's front and rear axle z (model space), wheel radius (m) and paint wear in w (0 = new; `CAR_DIRT`). */
  wsCarWheel: { value: new Vector4(1.3, -1.2, 0.32, 0) },
  // Where the car's wipers sweep, up to three (cars/shared/wipers.ts wiperSweep); a sweep of 0 (column 0's w) = none.
  wsCarWipe: { value: [new Matrix4(), new Matrix4(), new Matrix4()] },
  /**
   * What stands round the car, for the puddles to mirror (world/car-surround.ts): how high it covers the sky (rad) in
   * TREE_LINE directions, four a vector, and its colour against the sky's (`w` = on).
   */
  wsTreeLine: {
    value: Array.from({ length: TREE_LINE / 4 }, () => new Vector4()),
  },
  wsTreeTone: { value: new Vector4(0, 0, 0, 0) },
  /**
   * Dry zones under a roof (tunnels, bridge decks; `setDryZones`): capsules in x / z, a (x, z) to b (x, z) in `wsDryA`,
   * radius and the roof's height (world y; dry below it) in `wsDryB` xy, the sky light the roof takes off in `wsDryB` z
   * (a tunnel; 0 = only dry) and its portal ends in `wsDryB` w (`DryZone.ends`). `wsDryN` of them are set.
   */
  wsDryA: { value: Array.from({ length: DRY_ZONES }, () => new Vector4()) },
  wsDryB: { value: Array.from({ length: DRY_ZONES }, () => new Vector4()) },
  wsDryN: { value: 0 },
  // The sky's light probe (`setSkyProbe`).
  wsProbe: { value: Array.from({ length: 9 }, () => new Vector3()) },
  /** Times the probe's light, the sky grid's changes included: the sun a fog layer scatters (`Environment.scatterFog`). */
  wsProbeGain: { value: 1 },
  /** What hills, woods and buildings change in it, by place (world/sky-grid.ts): centre x, z, base height, reach (m). */
  wsSkyGrid: { value: null as Texture | null },
  wsSkyGridAt: { value: new Vector4(0, 0, 0, 0) },
  // Colour grade (engine/grade.ts), declared in the tone-mapping chunk.
  ...gradeUniforms,
};
// Dev: tweak live from the console (`__worldShading.wsCloud.value.x = 1`).
(globalThis as { __worldShading?: typeof worldUniforms }).__worldShading =
  worldUniforms;

/** Every drop that hits the road near the camera drawn by the road's own shader (WebGPU; off on Low): set before a stage's materials are made. */
export const rainHits = { on: true };

/** The share of the sky wet gravel reflects (dry: `GRAVEL_SPEC`): broken stones show it in small bits, not as one pale sheet. */
export const WET_GRAVEL_SPEC = 0.65;

/** The sky's light probe (engine/sky-probe.ts): its SH times its intensity. */
export function setSkyProbe(sh: readonly Vector3[], intensity: number): void {
  sh.forEach((c, i) =>
    worldUniforms.wsProbe.value[i].copy(c).multiplyScalar(intensity),
  );
}

/** The sky grid's window (world/sky-grid.ts), the camera (x, z) and the heights' base (z), and how far it lights (m, 0 = off). */
export function setSkyGrid(
  texture: Texture | null,
  at: Vector3,
  reach: number,
): void {
  worldUniforms.wsSkyGrid.value = texture;
  worldUniforms.wsSkyGridAt.value.set(at.x, at.y, at.z, reach);
}

/**
 * Compile the sky grid into the lit programs: before the first of them compiles, and only on a page that draws with it
 * (two more varyings: phones on low keep the plain shaders).
 */
export function enableSkyGrid(): void {
  const chunks = ShaderChunk as Record<string, string>;
  const on = '#define WS_SKY_GRID_ON\n';
  if (!chunks.common.startsWith(on)) chunks.common = on + chunks.common;
}

/** Has `enableSkyGrid` run (engine/gpu/lights.ts asks)? */
export const skyGridCompiled = (): boolean =>
  ShaderChunk.common.startsWith('#define WS_SKY_GRID_ON');

/**
 * The sky grid per vertex (its probes stand 8 m apart: nothing finer to see per pixel). `vWsSkyA`: the change of the
 * constant term and how much the grid counts here (0: the older cuts by hill and stand apply); `vWsSkyB`: of the
 * direction, grey, as (y, z, x). Lit materials only: the vertex shaders of three's lit materials define their name.
 */
const SKY_GRID_LIT =
  '( defined( WS_SKY_GRID_ON ) && NUM_LIGHT_PROBE_GRIDS > 0 && ( defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG ) || defined( TOON ) ) )';
const SKY_GRID_PARS_VERTEX = /* glsl */ `
#if ${SKY_GRID_LIT}
uniform highp sampler3D wsSkyGrid;
uniform vec4 wsSkyGridAt;
varying vec4 vWsSkyA;
varying vec3 vWsSkyB;
#endif
`;
const SKY_GRID_VERTEX = /* glsl */ `
#if ${SKY_GRID_LIT}
	vWsSkyA = vec4( 0.0 );
	vWsSkyB = vec3( 0.0 );
	if ( wsSkyGridAt.w > 0.0 ) {
		vec3 wsSp = transpose( mat3( viewMatrix ) ) * ( mvPosition.xyz - viewMatrix[ 3 ].xyz );
		float wsSk = 1.0 - smoothstep( 0.75, 1.0, length( wsSp.xz - wsSkyGridAt.xy ) / wsSkyGridAt.w );
		if ( wsSk > 0.0 ) {
			vec2 wsSu = ( wsSp.xz / ${PROBE_CELL}.0 + 0.5 ) / ${GRID_TILES * TILE_PROBES}.0;
			// (the ground's height is in both layers)
			float wsSg = wsSkyGridAt.z + textureLod( wsSkyGrid, vec3( wsSu, 0.125 ), 0.0 ).a;
			float wsSl = clamp( ( wsSp.y - wsSg - ${PROBE_LOW} ) / ${(PROBE_HIGH - PROBE_LOW).toFixed(1)}, 0.0, 1.0 );
			vec4 wsSb = textureLod( wsSkyGrid, vec3( wsSu, 0.625 + 0.25 * wsSl ), 0.0 );
			vWsSkyA = vec4( textureLod( wsSkyGrid, vec3( wsSu, 0.125 + 0.25 * wsSl ), 0.0 ).rgb, wsSb.a ) * wsSk;
			vWsSkyB = wsSb.xyz * wsSk;
		}
	}
#endif
`;

/** Irradiance of a spherical harmonics sky from direction `normal` (in three's chunks until r187; the trees use it too). */
const SH_IRRADIANCE = /* glsl */ `
vec3 shGetIrradianceAt( in vec3 normal, in vec3 sh[ 9 ] ) {
	float x = normal.x, y = normal.y, z = normal.z;
	vec3 r = sh[ 0 ] * 0.886227;
	r += sh[ 1 ] * 2.0 * 0.511664 * y;
	r += sh[ 2 ] * 2.0 * 0.511664 * z;
	r += sh[ 3 ] * 2.0 * 0.511664 * x;
	r += sh[ 4 ] * 2.0 * 0.429043 * x * y;
	r += sh[ 5 ] * 2.0 * 0.429043 * y * z;
	r += sh[ 6 ] * ( 0.743125 * z * z - 0.247708 );
	r += sh[ 7 ] * 2.0 * 0.429043 * x * z;
	r += sh[ 8 ] * 0.429043 * ( x * x - y * y );
	return r;
}
`;
/** `SkyProbe` in the scene (it counts as a probe grid): the daylight look, `USE_LIGHT_PROBES`. */
const SKY_PROBE_PARS = /* glsl */ `
#if NUM_LIGHT_PROBE_GRIDS > 0
#define USE_LIGHT_PROBES
uniform vec3 wsProbe[ 9 ];
uniform float wsProbeGain;
#ifdef WS_SKY_GRID_ON
varying vec4 vWsSkyA;
varying vec3 vWsSkyB;
#define WS_SKY_GRID vWsSkyA.a
#endif
vec3 wsProbeIrradiance( const in vec3 normal ) {
	vec3 n = transformNormalByInverseViewMatrix( normal, viewMatrix );
	vec3 e = shGetIrradianceAt( n, wsProbe );
	#ifdef WS_SKY_GRID_ON
		// (the grid's two bands of it; never black)
		e = max( e + 0.886227 * vWsSkyA.rgb + 1.023328 * dot( vWsSkyB, n.yzx ), 0.04 * e );
	#endif
	return e * wsProbeGain;
}
#endif
#ifndef WS_SKY_GRID
#define WS_SKY_GRID 0.0
#endif
`;

/** Give a program the world uniforms (for materials that replace `onBeforeCompile`). */
export function addWorldUniforms(
  shader: WebGLProgramParametersWithUniforms,
): void {
  Object.assign(shader.uniforms, worldUniforms);
}

/**
 * Grass / crop cards lit like the ground under them: their normals point up, and three would turn them down on a
 * card's back face (dark backs). No specular either: the camera sees an up-facing card at a grazing angle, where the
 * Fresnel sky reflection whitens it like a sheet of glass (worst on tall cards: reeds, corn). `key` names the
 * program (one per material kind); `more` edits its shaders further (same edit for every material of that key).
 *
 * On a lambert material the card is vertex-lit as well (`WS_CARD_LAMBERT`): a field is card over card, and every
 * covered pixel pays for the whole light model, so the terms that change slowly over the ground (clouds, the hills'
 * baked light, canopy, far forest, the sky's light; `CARD_VERTEX`) are worked out at its vertices; the shadow maps and
 * the fog stay per pixel (`CARD_PARS_FRAGMENT`).
 */
export function groundLitCard(
  m: Material,
  key: string,
  more?: (shader: WebGLProgramParametersWithUniforms) => void,
): void {
  const lambert = (m as Material & { isMeshLambertMaterial?: boolean })
    .isMeshLambertMaterial;
  gpuMaterial(m, 'card');
  m.onBeforeCompile = (shader) => {
    addWorldUniforms(shader);
    more?.(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n\tnormal = normalize( vNormal );',
    );
    // (the turf lies on its ground like a carpet)
    if (key !== 'turf-shell')
      shader.fragmentShader = `#define WS_LAMP_PLANT\n${shader.fragmentShader}`;
    if (!lambert) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        '#include <lights_fragment_end>\n\treflectedLight.directSpecular = vec3( 0.0 );\n\treflectedLight.indirectSpecular = vec3( 0.0 );',
      );
      return;
    }
    // The env map's blurred level (three defines it for fragment shaders only).
    const env = shader as { envMapPMREM?: boolean; envMapMaxLod?: number };
    shader.vertexShader =
      '#define WS_CARD_LAMBERT\n' +
      (env.envMapPMREM
        ? `#define WS_CARD_ENV_LOD ${env.envMapMaxLod}.0\n`
        : '') +
      shader.vertexShader
        .replace('#include <common>', `#include <common>\n${CARD_PARS_VERTEX}`)
        .replace(
          '#include <fog_vertex>',
          `${CARD_VERTEX}\t#include <fog_vertex>`,
        );
    shader.fragmentShader =
      '#define WS_CARD_LAMBERT\n' +
      shader.fragmentShader
        .replace(
          '#include <lights_lambert_pars_fragment>',
          `#include <lights_lambert_pars_fragment>\n${CARD_PARS_FRAGMENT}`,
        )
        .replace(
          '#include <shadowmap_pars_fragment>',
          `#include <shadowmap_pars_fragment>\n${CARD_SHADOW_FRAGMENT}`,
        )
        .replace(
          '#include <lights_fragment_maps>',
          '\tirradiance += vWsCardSky;',
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse *= WS_CARD_SKY;`,
        );
  };
  m.customProgramCacheKey = () => `ground-lit-card|${key}`;
}

export interface WorldShadingSettings {
  sunDir: Vector3;
  sunColor: Color;
  /** 0..1 how dark cloud shadows get (0 = off). */
  cloudShadow: number;
  cloudCoverage: number;
  /** Patches of sun under a cloud deck: times the scene's sun, their noise level, only far out (`WeatherLook.gaps`). */
  sunGaps?: { times: number; level: number; far: boolean } | null;
  /** Cloud drift speed multiplier. */
  cloudSpeed: number;
  /** Foliage sway multiplier (0 = still). */
  wind: number;
  /** Fog sun glow (multiplies the sun colour, 0 = off). */
  fogSunGlow: number;
  /** Fog height falloff (1/m, 0 = flat fog). */
  fogFalloff: number;
  macro: Texture;
}

/** The clouds' drift (m/s, world x / z): their shadows on the ground, and the clouds in the sky (`skyDrift`). */
export const CLOUD_WIND = [4.2, 2.4] as const;

/** Far gaps in a deck fade in over this many metres. */
export const GAP_FADE = 450;

/** How open a cloud deck is where its noise is `n`, for ground `far` m from the camera: the land and the sky dome ask the same. */
const GAP_GLSL = /* glsl */ `float wsGap( float n, float far ) {
	return ( 1.0 - smoothstep( wsSunGaps.y - 0.06, wsSunGaps.y + 0.04, n ) ) * smoothstep( wsSunGaps.z, wsSunGaps.z + ${GAP_FADE}.0, far );
}`;

/**
 * The cloud deck along a view ray (WebGPU: `skyDeck` in engine/gpu/world.ts): x how open it is, y how thick. The clouds
 * over the camera at the height whose shadows fall on the land, so a gap stands above the patch of sun it makes, their
 * edges broken up by finer billows (`deckNoise`, engine/environment.ts). The gaps close towards the horizon: seen from the
 * side, a deck's own thickness hides them.
 */
export const SKY_GAP = /* glsl */ `
uniform sampler2D wsMacro;
uniform vec4 wsCloud;
uniform vec3 wsSunGaps;
uniform vec4 wsWind;
uniform vec3 wsSunDir;
uniform float wsTime;
${GAP_GLSL}
vec2 skyDeck( vec3 dir ) {
	vec2 reach = dir.xz / max( dir.y, 0.02 ) * wsCloud.w;
	vec2 at = cameraPosition.xz + reach - wsWind.xy * wsTime;
	vec2 p = at * ( wsSunGaps.x > 0.0 ? wsCloud.z : 1.0 / 2200.0 );
	float n = texture2D( wsMacro, p ).r * 0.7 + texture2D( wsMacro, p * 3.7 + 0.37 ).r * 0.3;
	float near = smoothstep( 0.08, 0.3, dir.y );
	n += near * ( 0.16 * ( deckNoise( at / 300.0 ) - 0.5 ) + 0.1 * ( deckNoise( at / 140.0 + 3.1 ) - 0.5 ) + 0.06 * ( deckNoise( at / 70.0 + 1.7 ) - 0.5 ) );
	return vec2(
		wsGap( n, length( reach - wsSunDir.xz / max( wsSunDir.y, 0.2 ) * wsCloud.w ) ) * smoothstep( 0.06, 0.42, dir.y ),
		smoothstep( 0.3, 0.72, n )
	);
}`;

/** The cloud noise's own pixels (`sunGapAt`), read once from its canvas. */
let macroPixels: { of: Texture; data: Uint8ClampedArray; size: number } | null =
  null;

/** How much of a gap in the clouds the sun shines through at a place (0..1): the land's `wsCloudShadow` on the CPU. */
export function sunGapAt(x: number, z: number): number {
  const u = worldUniforms;
  const gaps = u.wsSunGaps.value;
  const map = u.wsMacro.value;
  // (far gaps never reach the car)
  if (gaps.x <= 0 || gaps.z > 0 || !map) return 0;
  if (macroPixels?.of !== map) {
    const canvas = map.image as HTMLCanvasElement | undefined;
    const data = canvas
      ?.getContext?.('2d')
      ?.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!canvas || !data) return 0;
    macroPixels = { of: map, data, size: canvas.width };
  }
  const { data, size } = macroPixels;
  const at = (s: number, t: number) => {
    // (a canvas starts at the top, a texture at the bottom)
    const px = s * size - 0.5;
    const py = (1 - t) * size - 0.5;
    const i = Math.floor(px);
    const j = Math.floor(py);
    const wrap = (n: number) => ((n % size) + size) % size;
    const red = (a: number, b: number) =>
      data[(wrap(b) * size + wrap(a)) * 4] / 255;
    const row = (b: number) => MathUtils.lerp(red(i, b), red(i + 1, b), px - i);
    return MathUtils.lerp(row(j), row(j + 1), py - j);
  };
  const sun = u.wsSunDir.value;
  const cloud = u.wsCloud.value;
  const up = cloud.w / Math.max(sun.y, 0.2);
  const px = (x + sun.x * up - u.wsWind.value.x * u.wsTime.value) * cloud.z;
  const pz = (z + sun.z * up - u.wsWind.value.y * u.wsTime.value) * cloud.z;
  const n = 0.7 * at(px, pz) + 0.3 * at(px * 3.7 + 0.37, pz * 3.7 + 0.37);
  return 1 - MathUtils.smoothstep(n, gaps.y - 0.06, gaps.y + 0.04);
}

/** The uniforms of `SKY_GAP`, shared with the land. */
export const skyGapUniforms = () => ({
  wsMacro: worldUniforms.wsMacro,
  wsCloud: worldUniforms.wsCloud,
  wsSunGaps: worldUniforms.wsSunGaps,
  wsWind: worldUniforms.wsWind,
  wsSunDir: worldUniforms.wsSunDir,
  wsTime: worldUniforms.wsTime,
});

export function setWorldShading(s: WorldShadingSettings): void {
  const u = worldUniforms;
  u.wsSunDir.value.copy(s.sunDir).normalize();
  u.wsCloud.value.x = s.cloudShadow;
  u.wsCloud.value.y = s.cloudCoverage;
  const gaps = s.sunGaps;
  // (from -GAP_FADE on = everywhere)
  u.wsSunGaps.value.set(
    gaps?.times ?? 0,
    gaps?.level ?? 0,
    gaps?.far ? 350 : -GAP_FADE,
  );
  // The gaps of a deck are bigger than a fair day's cloud shadows, and small enough for several in one view.
  u.wsCloud.value.z = 1 / (gaps ? (gaps.far ? 2200 : 1400) : 1000);
  u.wsWind.value.x = CLOUD_WIND[0] * s.cloudSpeed;
  u.wsWind.value.y = CLOUD_WIND[1] * s.cloudSpeed;
  u.wsWind.value.z = s.wind;
  const glow = s.fogSunGlow;
  u.wsFog.value.set(
    s.sunColor.r * glow,
    s.sunColor.g * glow,
    s.sunColor.b * glow,
    s.fogFalloff,
  );
  u.wsMacro.value = s.macro;
}

/** Baked canopy shadows (null = off) and how dark they get. */
export function setCanopyShadows(
  texture: Texture | null,
  map: { x0: number; z0: number; invW: number; invD: number },
  strength: number,
  local?: {
    texture: Texture;
    map: { x0: number; z0: number; invW: number; invD: number };
  },
): void {
  const u = worldUniforms;
  u.wsCanopy.value = texture;
  u.wsCanopyMap.value.set(map.x0, map.z0, map.invW, map.invD);
  u.wsCanopyLocal.value = local?.texture ?? null;
  if (local) setCanopyLocalMap(local.map);
  u.wsShadowBox.value.w = texture ? strength : 0;
}

/** Trunk feet strength (world/trunk-shade.ts; 0 = off). */
export function setTrunkShade(strength: number): void {
  worldUniforms.wsTrunkK.value = strength;
}

/** Where the trunk-feet window is on the ground (after it moved). */
export function setTrunkShadeMap(map: {
  x0: number;
  z0: number;
  invW: number;
  invD: number;
}): void {
  worldUniforms.wsTrunkMap.value.set(map.x0, map.z0, map.invW, map.invD);
}

/** Sun flecks in the baked tree shadows (`environment.canopyGaps`; 0 = solid crowns). */
export function setCanopyGaps(gaps: number): void {
  worldUniforms.wsCanopyGaps.value = gaps;
}

/** Where the local canopy window is on the ground (call after it moved: `CanopyShadows.update`). */
export function setCanopyLocalMap(map: {
  x0: number;
  z0: number;
  invW: number;
  invD: number;
}): void {
  worldUniforms.wsCanopyLocalMap.value.set(map.x0, map.z0, map.invW, map.invD);
}

/** The baked terrain light (null = off), its ground mapping and strength (0..1, faded in once baked). */
export function setTerrainLight(
  texture: Texture | null,
  map: { x0: number; z0: number; invW: number; invD: number; baseY: number },
  strength: number,
): void {
  const u = worldUniforms;
  u.wsTerrain.value = texture;
  u.wsTerrainMap.value.set(map.x0, map.z0, map.invW, map.invD);
  u.wsTerrainK.value.set(
    texture ? strength : 0,
    texture ? 0.8 * strength : 0,
    map.baseY,
  );
}

/** The sun's shadow map fades out from `start` to `end` m from the camera (0, 0 = only at its box's edge). */
export function setNearShadowFade(
  start: number,
  end: number,
  overlap: number,
): void {
  worldUniforms.wsNear.value.set(start, end, overlap);
}

/**
 * The far shadow map (engine/far-shadow.ts; null = off): depth texture, world -> [0, 1] matrix, strength, texel size
 * (uv), normal offset (m) and depth bias.
 */
export function setFarShadow(
  texture: Texture | null,
  matrix?: Matrix4,
  o: { strength: number; texel: number; normalOffset: number; bias: number } = {
    strength: 0,
    texel: 0,
    normalOffset: 0,
    bias: 0,
  },
): void {
  const u = worldUniforms;
  u.wsFarShadow.value = texture;
  if (matrix) u.wsFarMatrix.value.copy(matrix);
  u.wsFar.value.set(texture ? o.strength : 0, o.texel, o.normalOffset, o.bias);
}

/** The far forest on the ground: canopy colour (linear) and where the trees end (m; 0 = off). */
export function setForest(color: Color, distance: number): void {
  worldUniforms.wsForest.value.set(color.r, color.g, color.b, distance);
}

/** The ground disc where the far shadow map has its crowns (it fades out towards `end`, m). */
export function setFarShadowDisc(
  x: number,
  z: number,
  start: number,
  end: number,
): void {
  worldUniforms.wsFarDisc.value.set(x, z, start, end);
}

/** Where the sun's shadow map is (canopy shadows fade in outside it; call every frame). */
export function setShadowBox(x: number, z: number, halfExtent: number): void {
  const b = worldUniforms.wsShadowBox.value;
  b.x = x;
  b.y = z;
  b.z = halfExtent;
}

/** How much of the env map's diffuse light the world takes (1 = all; the sky against the sun, `DAY_LIGHT` in engine/environment.ts). */
export function setEnvDiffuse(share: number): void {
  worldUniforms.wsEnvCut.value = 1 - share;
}

/**
 * Daylight: the sky's light on everything but the ground (which has its own terms) dimmed by the stand of trees
 * round it (`SKY_VIS`); `cut` = [sideways / down, up] at a closed stand, `leaves` the share a crown's foliage gets,
 * `leafSun` the share of the sun a leaf gets in its own crown's shade, `leafThru` the share of the light through the
 * leaves (both `FOLIAGE_TERM`), `leafLit` the share of the sun on leaves, near cards to the far forest (`SUN_TERMS`).
 */
export function setSkyVis(
  cut: readonly [number, number] | null,
  leaves = 1,
  leafSun = 1,
  leafThru = 1,
  leafLit = 1,
): void {
  const v = worldUniforms.wsSkyVis.value;
  if (cut) v.set(1, cut[0], cut[1], leaves);
  else v.x = 0;
  worldUniforms.wsLeafSun.value = cut ? leafSun : 1;
  worldUniforms.wsLeafThru.value = cut ? leafThru : 1;
  worldUniforms.wsLeafLit.value = cut ? leafLit : 1;
}

/** Height where the fog has its nominal density (the ground at the focus point; call every frame). */
export function setFogBase(height: number): void {
  worldUniforms.wsFogBase.value = height;
}

/**
 * How wet the surfaces are (0..1, 0 = dry) and the rain rate (mm/h, 0 = none falling); `weather.ts`. `below`: only
 * under this world height (m; fog leaves the ground damp under its top).
 */
export function setWet(wet: number, rain: number, below?: number): void {
  wetShading(wet > 0);
  worldUniforms.wsWet.value.set(
    wet,
    rain,
    below ?? 0,
    below === undefined ? 0 : 1,
  );
}

/** A stretch under a roof where no rain falls: a capsule from (ax, az) to (bx, bz), dry below world height `top`. */
export interface DryZone {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  radius: number;
  top: number;
  /** Share of the sky light the roof takes off below it (a tunnel's dark; 0 or unset = dry only, a bridge deck). */
  shade?: number;
  /** Portal ends (1 = at a, 2 = at b, 3 = both): the dark eases in over `PORTAL_LIGHT` m from a portal. */
  ends?: number;
}

/** The roofed zones near the camera: dry in the rain, darker under a tunnel (at most `DRY_ZONES`: pass the nearest). */
export function setDryZones(zones: readonly DryZone[]): void {
  const u = worldUniforms;
  const n = Math.min(DRY_ZONES, zones.length);
  for (let i = 0; i < n; i++) {
    const z = zones[i];
    u.wsDryA.value[i].set(z.ax, z.az, z.bx, z.bz);
    u.wsDryB.value[i].set(z.radius, z.top, z.shade ?? 0, z.ends ?? 0);
  }
  u.wsDryN.value = n;
}

/**
 * A fog layer (null = none): dense fog up to `top` (world y, m) that thins out above it over ~`1 / falloff` m, the
 * visibility inside setting its density (2 % contrast: 3.9 / visibility). Optical depth through it is exact along each
 * ray (`wsLayerDepth`), so from above the valley is a flat white sea and the hill around is sharp. `layerTau` is the
 * same on the CPU.
 */
export function setFogLayer(
  layer: { top: number; visibility: number; falloff?: number } | null,
  color?: Color,
): void {
  const u = worldUniforms;
  if (!layer) {
    u.wsFogLayer.value.w = 0;
    return;
  }
  u.wsFogLayer.value.set(
    layer.top,
    3.9 / layer.visibility,
    layer.falloff ?? 0.05,
    1,
  );
  if (color) u.wsFogLayerColor.value.copy(color);
}

/**
 * Aerial perspective before tone mapping (null = off: the display-space fog). `display` is the fog colour as the map
 * gives it (linear, the colour a fully fogged hill shows on screen); the haze gets the light that tone maps to it at
 * `exposure` (`inverseAces`), so the far horizon looks as before while everything nearer keeps its own light and shade.
 */
export function setHaze(display: Color | null, exposure = 1): void {
  const h = worldUniforms.wsHaze.value;
  if (!display) {
    h.w = 0;
    return;
  }
  inverseAces(display, exposure, _haze);
  h.set(_haze.r, _haze.g, _haze.b, 1);
  worldUniforms.wsHazeSun.value.w = 0;
}

/**
 * Daylight: the haze lit by the physical sky (engine/atmosphere.ts `horizonFit`, scene light, no tone-mapping
 * inverse): a + b cos(azimuth from the sun) + d cos^12, so far land fades into the horizon of the sky behind it.
 */
export function setSkyHaze(
  a: readonly number[],
  b: readonly number[],
  d: readonly number[],
): void {
  worldUniforms.wsHaze.value.set(a[0], a[1], a[2], 1);
  worldUniforms.wsHazeSun.value.set(b[0], b[1], b[2], 1);
  worldUniforms.wsHazeLobe.value.setRGB(d[0], d[1], d[2]);
}
const _haze = new Color();

/**
 * Tail of the haze's optical depth (see `HAZE_FRAGMENT`) and how much more blue is dimmed than red; `weights` (daylight:
 * the atmosphere's extinction per channel, engine/atmosphere.ts) replaces the fixed red / blue ones.
 */
export function setAerial(
  tail: number,
  blue = 1.2,
  weights?: readonly number[],
): void {
  const a = worldUniforms.wsAerial.value;
  // Weights that keep the mean (luminance) dimming as the plain fog's.
  const w = weights ?? [0.87, 1, blue];
  const l = 0.2126 * w[0] + 0.7152 * w[1] + 0.0722 * w[2];
  a.set(w[0] / l, w[1] / l, w[2] / l, tail);
}

const ACES_IN = new Matrix3().set(
  0.59719,
  0.35458,
  0.04823,
  0.076,
  0.90834,
  0.01566,
  0.0284,
  0.13383,
  0.83777,
);
const ACES_OUT = new Matrix3().set(
  1.60475,
  -0.53108,
  -0.07367,
  -0.10208,
  1.10813,
  -0.00605,
  -0.00327,
  -0.07276,
  1.07602,
);
export const ACES_IN_INV = ACES_IN.clone().invert();
export const ACES_OUT_INV = ACES_OUT.clone().invert();

/** three's ACES filmic curve at `exposure` (no grade): scene light -> linear display. */
export function aces(c: Color, exposure: number, out: Color): Color {
  const v = new Vector3(c.r, c.g, c.b)
    .multiplyScalar(exposure / 0.6)
    .applyMatrix3(ACES_IN);
  const f = (x: number) =>
    (x * (x + 0.0245786) - 0.000090537) /
    (x * (0.983729 * x + 0.432951) + 0.238081);
  v.set(f(v.x), f(v.y), f(v.z)).applyMatrix3(ACES_OUT);
  return out.setRGB(
    MathUtils.clamp(v.x, 0, 1),
    MathUtils.clamp(v.y, 0, 1),
    MathUtils.clamp(v.z, 0, 1),
  );
}

/** `setPlants`: a mid-green summer leaf (linear), and the exposed brightnesses `wsPlantKeep` is worked out at (log2). */
const PLANT_LEAF = new Color('#505e2b');
export const PLANT_FROM = -6.5;
export const PLANT_STEP = 2;
/** A plant keeps at least this share of its colour: with less, shaded and backlit leaves turn grey-olive. */
const PLANT_KEEP_MIN = 0.6;
/** The leaf's strength of colour, 1 - its weakest channel / its brightness: a paler plant gives up less (`HAZE_FRAGMENT`). */
export const PLANT_LEAF_COLOUR =
  1 -
  Math.min(PLANT_LEAF.r, PLANT_LEAF.g, PLANT_LEAF.b) /
    (0.2126 * PLANT_LEAF.r + 0.7152 * PLANT_LEAF.g + 0.0722 * PLANT_LEAF.b);

/**
 * Plant colour. Tone mapping and the map's grade push dark greens far past the leaf's own colour (its blue is crushed
 * to nothing): leaves painted at a saturation of ~0.5 showed at ~0.8, on drive videos they are ~0.35. So plants (and
 * only plants: `WS_PLANT`) give up some colour before the tone mapping, as much as it takes for a mid-green leaf to
 * reach the screen at the saturation `target` (0..1, HSV), under this grade, at each brightness. Null / 1 = off.
 * `light`: how much brighter plants in the shade are drawn.
 */
export function setPlants(
  target: number | null,
  grade: ResolvedGrade,
  light = 1,
): void {
  const u = worldUniforms;
  plantsOn = target !== null && target < 1;
  if (target === null || !plantsOn) {
    u.wsPlant.value = 0;
    return;
  }
  const g = PLANT_LEAF;
  const l = 0.2126 * g.r + 0.7152 * g.g + 0.0722 * g.b;
  const c = new Color();
  const shown = (at: number, keep: number) => {
    c.setRGB(l + (g.r - l) * keep, l + (g.g - l) * keep, l + (g.b - l) * keep);
    aces(c, at / l, c);
    c.setRGB(...gradeColor([c.r, c.g, c.b], grade)).convertLinearToSRGB();
    const max = Math.max(c.r, c.g, c.b);
    return max > 0 ? 1 - Math.min(c.r, c.g, c.b) / max : 0;
  };
  const keep = [0, 1, 2, 3].map((i) => {
    const at = 2 ** (PLANT_FROM + PLANT_STEP * i);
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 12; k++) {
      const mid = (lo + hi) / 2;
      if (shown(at, mid) > target) hi = mid;
      else lo = mid;
    }
    return Math.max(PLANT_KEEP_MIN, lo);
  });
  u.wsPlantKeep.value.fromArray(keep);
  u.wsPlantLight.value = light;
}
let plantsOn = false;

/** The exposure the picture is shown at (`setPlants` works in exposed brightness). */
export function setPlantExposure(exposure: number): void {
  worldUniforms.wsPlant.value = plantsOn ? exposure : 0;
}

const _acesV = new Vector3();

/** The scene light that `aces` turns into `c` (each channel kept below the curve's shoulder). */
export function inverseAces(c: Color, exposure: number, out: Color): Color {
  const v = _acesV
    .set(
      MathUtils.clamp(c.r, 0, 0.96),
      MathUtils.clamp(c.g, 0, 0.96),
      MathUtils.clamp(c.b, 0, 0.96),
    )
    .applyMatrix3(ACES_OUT_INV);
  // y = (x^2 + 0.0245786 x - 0.000090537) / (0.983729 x^2 + 0.432951 x + 0.238081), solved for x >= 0.
  const fi = (y: number) => {
    const a = 1 - 0.983729 * y;
    const b = 0.0245786 - 0.432951 * y;
    const k = -0.000090537 - 0.238081 * y;
    const d = Math.max(0, b * b - 4 * a * k);
    return Math.max(0, (-b + Math.sqrt(d)) / (2 * a));
  };
  v.set(fi(v.x), fi(v.y), fi(v.z))
    .applyMatrix3(ACES_IN_INV)
    .multiplyScalar(0.6 / exposure);
  return out.setRGB(Math.max(0, v.x), Math.max(0, v.y), Math.max(0, v.z));
}

/** Optical depth along a straight ray from height `h0` to `h1` (m) of length `len` through a fog layer (see `setFogLayer`). */
export function layerTau(
  h0: number,
  h1: number,
  len: number,
  top: number,
  density: number,
  falloff: number,
): number {
  const F = (h: number) =>
    h <= top
      ? density * h
      : density * top +
        (density / falloff) * (1 - Math.exp(-falloff * (h - top)));
  if (Math.abs(h1 - h0) < 0.01) {
    const h = h0;
    return (
      len * (h <= top ? density : density * Math.exp(-falloff * (h - top)))
    );
  }
  return (len * (F(h1) - F(h0))) / (h1 - h0);
}

/** Seconds, drives cloud drift and foliage sway (call every frame). */
export function setWorldTime(seconds: number): void {
  worldUniforms.wsTime.value = seconds;
}

// --- GLSL ------------------------------------------------------------------------------------------------------

/** Uniform declarations, guarded so several chunks of one stage can include them (custom shaders too). */
export const WORLD_SHADING_DECL = /* glsl */ `
#ifndef WS_DECL
#define WS_DECL
// What \`setPlants\` colours: leaves, grass and crops, and the green on the land.
#if defined( RALLY_TURF ) || defined( HZ_LAND )
#define WS_PLANT
#define WS_PLANT_LAND
#elif defined( RALLY_FOLIAGE ) || defined( RALLY_LEAVES )
#define WS_PLANT
#endif
#ifdef RALLY_CAR_WET
varying vec3 wsObjPos;
varying vec3 wsObjX;
varying vec3 wsObjZ;
#endif
uniform float wsTime;
uniform vec3 wsSunDir;
uniform vec4 wsCloud;
uniform vec3 wsSunGaps;
uniform vec4 wsWind;
uniform vec4 wsFog;
uniform float wsFogBase;
uniform vec4 wsFogLayer;
uniform vec3 wsFogLayerColor;
uniform vec4 wsHaze;
#ifdef WS_PLANT
uniform vec4 wsPlantKeep;
uniform float wsPlant;
uniform float wsPlantLight;
#endif
uniform vec4 wsHazeSun;
uniform vec3 wsHazeLobe;
uniform vec4 wsAerial;
// (every wet material asks whether it is the car: \`wsWetRuns\`)
uniform mat4 wsCarInv;
uniform vec3 wsCarBox;
#ifdef RALLY_CAR_DIRT
uniform vec4 wsCarDirt;
uniform vec4 wsCarWheel;
#ifdef RALLY_CAR_GLASS
uniform mat4 wsCarWipe[ 3 ];
/** How surely \`p\` (car body space) is on glass a wiper sweeps (\`wiperSweep\` in cars/shared/wipers.ts packs \`w\`). */
float wsWiped( vec3 p, mat4 w ) {
	if ( w[ 0 ].w <= 0.0 ) return 0.0;
	vec3 v = p - w[ 0 ].xyz;
	v -= w[ 1 ].xyz * dot( v, w[ 1 ].xyz );
	float r = length( v );
	// The blade's angle parked at this radius (its ends at 0 and w[ 3 ].w), and how far past it the point is.
	float a = atan( dot( v, w[ 3 ].xyz ), dot( v, w[ 2 ].xyz ) ) - w[ 3 ].w * clamp( ( r - w[ 1 ].w ) / ( w[ 2 ].w - w[ 1 ].w ), 0.0, 1.0 );
	float e = 0.015 / max( r, 0.05 );
	return smoothstep( w[ 1 ].w - 0.03, w[ 1 ].w, r ) * ( 1.0 - smoothstep( w[ 2 ].w, w[ 2 ].w + 0.03, r ) ) * smoothstep( - e, e, a ) * ( 1.0 - smoothstep( w[ 0 ].w - e, w[ 0 ].w + e, a ) );
}
#endif
float wsDirtH( vec2 i ) {
	return fract( sin( dot( i, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}
float wsDirtN( vec2 p ) {
	vec2 i = floor( p );
	vec2 f = p - i;
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( wsDirtH( i ), wsDirtH( i + vec2( 1.0, 0.0 ) ), f.x ), mix( wsDirtH( i + vec2( 0.0, 1.0 ) ), wsDirtH( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
/** Three turned octaves of \`wsDirtN\` (one octave alone shows its square grid as blocks). */
float wsDirtF( vec2 p ) {
	const mat2 R = mat2( 0.8, -0.6, 0.6, 0.8 );
	float a = wsDirtN( p );
	p = R * p * 2.03 + 17.3;
	a += 0.5 * wsDirtN( p );
	p = R * p * 2.01 + 31.7;
	a += 0.25 * wsDirtN( p );
	return a / 1.75;
}
/**
 * Round spots, one in a share \`density\` of the cells of p (cell 1): stone chips, dried drops. \`size\` the largest radius
 * in cells, \`aa\` the cells per pixel (no derivatives here: this chunk is in the vertex shader too). Where a cell is
 * under about a pixel the spots blur into their mean cover instead of flickering.
 */
float wsDirtSpots( vec2 p, float density, float size, float aa ) {
	vec2 i = floor( p );
	float h = wsDirtH( i + 0.37 );
	float mean = density * 2.0 * size * size;
	if ( h >= density ) return 0.6 * mean * smoothstep( 0.3, 0.9, aa );
	vec2 c = 0.5 + ( 0.5 - size ) * ( vec2( wsDirtH( i + 3.7 ), wsDirtH( i + 9.1 ) ) * 2.0 - 1.0 );
	float r = size * ( 0.45 + 0.55 * fract( h * 7.13 ) );
	vec2 d = p - i - c;
	float e = length( d ) * ( 0.85 + 0.3 * wsDirtH( i + floor( atan( d.y, d.x ) * 1.6 ) ) );
	float spot = 1.0 - smoothstep( r - 0.6 * aa, r + 0.6 * aa, e );
	return mix( spot, 0.6 * mean, smoothstep( 0.3, 0.9, aa ) );
}
#endif
float wsLayerF( float h ) {
	return h <= wsFogLayer.x ? wsFogLayer.y * h : wsFogLayer.y * wsFogLayer.x + wsFogLayer.y / wsFogLayer.z * ( 1.0 - exp( - wsFogLayer.z * ( h - wsFogLayer.x ) ) );
}
/** Optical depth through the fog layer along a ray from height h0 to h1 of length len (\`layerTau\` on the CPU). */
float wsLayerDepth( float h0, float h1, float len ) {
	if ( abs( h1 - h0 ) < 0.01 ) return len * ( h0 <= wsFogLayer.x ? wsFogLayer.y : wsFogLayer.y * exp( - wsFogLayer.z * ( h0 - wsFogLayer.x ) ) );
	return len * ( wsLayerF( h1 ) - wsLayerF( h0 ) ) / ( h1 - h0 );
}
#endif
`;

/** World position of a view-space position (inverse of the camera's view matrix, rigid). */
const WORLD_FROM_VIEW = /* glsl */ `transpose( mat3( viewMatrix ) ) * ( %v - viewMatrix[ 3 ].xyz )`;

const FOG_PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
${WORLD_SHADING_DECL}
	varying float vFogDepth;
	varying vec3 vFogWorld;
#endif
`;

const FOG_VERTEX = /* glsl */ `
#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	vFogWorld = ${WORLD_FROM_VIEW.replace('%v', 'mvPosition.xyz')};
#endif
#ifdef RALLY_CAR_WET
	wsObjPos = transformed;
	wsObjX = normalize( normalMatrix * vec3( 1.0, 0.0, 0.0 ) );
	wsObjZ = normalize( normalMatrix * vec3( 0.0, 0.0, 1.0 ) );
#endif
`;

const FOG_PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
${WORLD_SHADING_DECL}
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vFogWorld;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif
`;

/**
 * The fog's density along this pixel's ray (the map's FogExp2 density, its mean over the height falloff) and the ray.
 * Shared by the display-space fog (`FOG_FRAGMENT`) and the aerial perspective before tone mapping (`HAZE_FRAGMENT`).
 */
const FOG_DENSITY = /* glsl */ `
	vec3 wsFogRay = vFogWorld - cameraPosition;
	#ifdef FOG_EXP2
		float wsFogDensity = fogDensity;
		if ( wsFog.w > 0.0 ) {
			// Density ~ exp( -k ( h - base ) ): its mean along the camera -> point ray, capped (deep valleys).
			float kdh = wsFog.w * wsFogRay.y;
			float wsMean = exp( - wsFog.w * ( cameraPosition.y - wsFogBase ) ) * ( abs( kdh ) > 1e-3 ? ( 1.0 - exp( - kdh ) ) / kdh : 1.0 );
			wsFogDensity *= min( wsMean, 2.5 );
		}
		float fogFactor = 1.0 - exp( - wsFogDensity * wsFogDensity * vFogDepth * vFogDepth );
	#else
		float wsFogDensity = 0.0;
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
`;

/**
 * The fog layer (`setFogLayer`) over a pixel, in scene light before tone mapping like the sky's own (environment.ts
 * `SKY_FOG_LAYER`): the world fades into the same white, with and without post effects. Once per pixel, in whichever of
 * the tone mapping and fog chunks comes first.
 */
const FOG_LAYER_FRAGMENT = /* glsl */ `
#ifndef WS_LAYER_DONE
	#define WS_LAYER_DONE
	if ( wsFogLayer.w > 0.0 ) {
		float wsTau = wsLayerDepth( cameraPosition.y, vFogWorld.y, length( vFogWorld - cameraPosition ) );
		#ifdef RALLY_ADDITIVE
			gl_FragColor.rgb *= exp( - wsTau );
		#else
			gl_FragColor.rgb = mix( gl_FragColor.rgb, wsFogLayerColor, 1.0 - exp( - wsTau ) );
		#endif
	}
#endif
`;

/**
 * Aerial perspective, before tone mapping (`wsHaze.w` on, day): the scene's light is dimmed along the ray and the
 * haze's own light added (both in scene light, so a far ridge keeps its lit and its shaded side under the haze instead
 * of being mixed into one display colour). The optical depth grows like the FogExp2 fog near the camera, (d x)^2, and
 * only linearly past ~1 / (d s) (\`wsAerial.w\` = s): far ridges stay readable in layers instead of all turning to the
 * fog colour past a few km. Blue is dimmed most (\`wsAerial.xyz\`): far land goes blue, the haze brightest towards the
 * sun (the map's sun glow). Additive light (lamp pools) only dims. Also in a linear target that is tone mapped later (post-fx.ts
 * with the lamps lit by day: rain, dusk): the display fog colour there came out whiter than the sky behind it.
 */
const HAZE_FRAGMENT = /* glsl */ `
#ifdef WS_PLANT
	// Plant colour (\`setPlants\`), on the plant's own light, before the haze in front of it.
	if ( wsPlant > 0.0 ) {
		float wsPl = dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
		// Leaves in the shade glow with the light that comes through the leaves above; sunlit ones are bright already.
		#ifndef WS_PLANT_LAND
			float wsPg = mix( wsPlantLight, 1.0, smoothstep( 0.08, 0.5, wsPl * wsPlant ) );
			gl_FragColor.rgb *= wsPg;
			wsPl *= wsPg;
		#endif
		float wsPx = clamp( ( log2( max( wsPl * wsPlant, 1e-5 ) ) - ( ${PLANT_FROM.toFixed(1)} ) ) / ${PLANT_STEP.toFixed(1)}, 0.0, 3.0 );
		float wsPk = wsPx < 1.0 ? mix( wsPlantKeep.x, wsPlantKeep.y, wsPx )
			: wsPx < 2.0 ? mix( wsPlantKeep.y, wsPlantKeep.z, wsPx - 1.0 ) : mix( wsPlantKeep.z, wsPlantKeep.w, wsPx - 2.0 );
		// A plant paler than the leaf stops at the same colour as the leaf, else silvery bushes in the sun turn milky white.
		float wsPc = 1.0 - min( gl_FragColor.r, min( gl_FragColor.g, gl_FragColor.b ) ) / max( wsPl, 1e-5 );
		wsPk = min( 1.0, wsPk * max( 1.0, ${PLANT_LEAF_COLOUR.toFixed(3)} / max( wsPc, 1e-3 ) ) );
		// Greens and straw, not autumn's reds; on the land only what is green (soil, rock and gravel stay as they are).
		float wsPr = gl_FragColor.r / max( gl_FragColor.g, 1e-5 );
		#ifdef WS_PLANT_LAND
			float wsPw = 1.0 - smoothstep( 0.9, 1.1, wsPr );
		#else
			float wsPw = 1.0 - smoothstep( 1.15, 1.7, wsPr );
		#endif
		gl_FragColor.rgb = mix( vec3( wsPl ), gl_FragColor.rgb, mix( 1.0, wsPk, wsPw ) );
	}
#endif
#if defined( USE_FOG ) && defined( FOG_EXP2 )
	// (near pixels skipped: their optical depth stays under ~1e-3, invisible, even at the height falloff's 2.5x cap)
	if ( wsHaze.w > 0.5 && fogDensity * vFogDepth > 0.012 ) {
		${FOG_DENSITY}
		float wsX = wsFogDensity * vFogDepth;
		float wsTauH = wsX * wsX / ( 1.0 + wsX / wsAerial.w );
		vec3 wsT = exp( - wsTauH * wsAerial.xyz );
		#ifdef RALLY_ADDITIVE
			gl_FragColor.rgb *= wsT;
		#else
			vec3 wsHz = wsHaze.rgb;
			if ( wsHazeSun.w > 0.5 ) {
				// The sky's horizon round the view (\`setSkyHaze\`).
				float wsC = dot( normalize( wsFogRay.xz + vec2( 1e-4 ) ), normalize( wsSunDir.xz + vec2( 1e-4 ) ) );
				float wsL = max( wsC, 0.0 );
				wsL *= wsL;
				wsL *= wsL;
				wsHz = max( wsHz + wsHazeSun.rgb * wsC + wsHazeLobe * ( wsL * wsL * wsL ), vec3( 0.0 ) );
			} else if ( wsFog.x + wsFog.y + wsFog.z > 0.0 ) {
				float wsSunAmt = max( dot( normalize( wsFogRay ), wsSunDir ), 0.0 );
				wsSunAmt *= wsSunAmt;
				wsSunAmt *= wsSunAmt;
				wsHz += wsFog.xyz * ( wsSunAmt * wsSunAmt * wsSunAmt ) * dot( wsHaze.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) * 1.6;
			}
			gl_FragColor.rgb = gl_FragColor.rgb * wsT + wsHz * ( 1.0 - wsT );
		#endif
	}
#endif
#ifdef USE_FOG
	${FOG_LAYER_FRAGMENT}
#endif
`;

const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
	bool wsDisplayFog = true;
	#if defined( FOG_EXP2 )
		// Done before tone mapping (\`HAZE_FRAGMENT\`).
		wsDisplayFog = wsHaze.w < 0.5;
	#endif
	if ( wsDisplayFog ) {
		${FOG_DENSITY}
		vec3 wsFogCol = fogColor;
		if ( wsFog.x + wsFog.y + wsFog.z > 0.0 ) {
			float wsSunAmt = max( dot( normalize( wsFogRay ), wsSunDir ), 0.0 );
			// A lobe ~20 deg wide: wider, a low sun ahead whitens the whole horizon.
			wsSunAmt *= wsSunAmt;
			wsSunAmt *= wsSunAmt;
			wsFogCol += wsFog.xyz * ( wsSunAmt * wsSunAmt * wsSunAmt );
		}
		// Light added over the scene (\`defines.RALLY_ADDITIVE\`, lamp pools) fades into the fog: mixed towards the fog colour
		// it would add the fog's grey over its whole quad, a bright square in thick fog.
		#ifdef RALLY_ADDITIVE
			gl_FragColor.rgb *= 1.0 - fogFactor;
		#else
			gl_FragColor.rgb = mix( gl_FragColor.rgb, wsFogCol, fogFactor );
		#endif
	}
	${FOG_LAYER_FRAGMENT}
#endif
`;

/**
 * Flag cloth (`defines.RALLY_FLAG` = wavelength scale, 1 = a 3.6 m flag): the cloth is turned about its pole to fly
 * downwind (the clouds' drift, veering a little with the gusts) and ripples with waves that travel down it and grow
 * towards the free end, with the foliage's wind clock, gusts and strength (`wsWind.z`, 0 = still). Declares `wsFm`
 * (the instance's world matrix) and the named yaw (to turn by).
 */
const FLAG_THETA = (v: string): string => /* glsl */ `
		mat4 wsFm = modelMatrix;
		#ifdef USE_INSTANCING
			wsFm = modelMatrix * instanceMatrix;
		#endif
		float ${v} = 0.0;
		vec2 wsFa = ( wsFm * vec4( 1.0, 0.0, 0.0, 0.0 ) ).xz;
		if ( wsWind.z > 0.0 && dot( wsFa, wsFa ) > 1e-6 ) {
			float wsFv = 0.25 * sin( wsTime * 0.17 + dot( wsFm[ 3 ].xz, vec2( 0.011, 0.007 ) ) );
			${v} = atan( wsFa.y, wsFa.x ) - ( atan( wsWind.y, wsWind.x ) + wsFv );
		}`;

const FLAG_VERTEX = /* glsl */ `
#ifdef RALLY_FLAG
	{
		${FLAG_THETA('wsFth')}
		if ( wsWind.z > 0.0 ) {
			float wsX = max( position.x - 0.05, 0.0 );
			float wsK = 1.0 / float( RALLY_FLAG );
			float wsGu = 0.6 + 0.4 * sin( wsTime * 0.31 + dot( wsFm[ 3 ].xz, vec2( 0.011, 0.007 ) ) );
			float wsT = wsTime * wsWind.w * 2.2;
			float wsAmp = 0.09 * wsWind.z * wsGu * wsX;
			transformed.z += wsAmp * ( sin( 5.5 * wsK * wsX - wsT ) + 0.4 * sin( 10.0 * wsK * wsX - 1.7 * wsT + 1.3 ) );
			transformed.y += 0.5 * wsAmp * cos( 4.0 * wsK * wsX - 0.9 * wsT + 0.7 );
			transformed.x -= 0.18 * wsAmp * ( 0.5 + 0.5 * sin( 5.5 * wsK * wsX - wsT ) );
			float wsC = cos( wsFth );
			float wsS = sin( wsFth );
			transformed.xz = vec2( wsC * transformed.x + wsS * transformed.z, - wsS * transformed.x + wsC * transformed.z );
		}
	}
#endif
`;

/** The cloth's normals turn with it (appended to `beginnormal_vertex`). */
const FLAG_NORMAL = /* glsl */ `
#ifdef RALLY_FLAG
	{
		${FLAG_THETA('wsFthN')}
		float wsCn = cos( wsFthN );
		float wsSn = sin( wsFthN );
		objectNormal.xz = vec2( wsCn * objectNormal.x + wsSn * objectNormal.z, - wsSn * objectNormal.x + wsCn * objectNormal.z );
	}
#endif
`;

const BEGIN_VERTEX_BASE = /* glsl */ `
vec3 transformed = vec3( position );
#ifdef USE_ALPHAHASH
	vPosition = vec3( position );
#endif
#ifdef RALLY_WIND
	vec3 wsBase = vec3( 0.0 );
	#ifdef USE_INSTANCING
		wsBase = instanceMatrix[ 3 ].xyz;
	#endif
	wsBase = ( modelMatrix * vec4( wsBase, 1.0 ) ).xyz;
	// RALLY_WIND_FAR: no sway past this distance from the camera (m), fading out over its last 40 %.
	#ifdef RALLY_WIND_FAR
		float wsStill = smoothstep( 0.6 * float( RALLY_WIND_FAR ), float( RALLY_WIND_FAR ), distance( wsBase, cameraPosition ) );
	#else
		float wsStill = 0.0;
	#endif
	if ( wsWind.z > 0.0 && wsStill < 1.0 ) {
		float wsH = max( position.y, 0.0 );
		float wsPh = wsTime * wsWind.w + dot( wsBase.xz, vec2( 0.071, 0.093 ) );
		// Slow gust envelope * two sways, bend grows with height^2 (roots stay put).
		float wsGust = 0.65 + 0.35 * sin( wsTime * 0.31 + dot( wsBase.xz, vec2( 0.011, 0.007 ) ) );
		vec2 wsSway = vec2( sin( wsPh ) + 0.35 * sin( wsPh * 2.7 + 1.3 ), 0.6 * cos( wsPh * 0.83 + 0.4 ) );
		transformed.xz += wsSway * ( float( RALLY_WIND ) * wsWind.z * wsGust * wsH * wsH * ( 1.0 - wsStill ) );
	}
#endif
${FLAG_VERTEX}`;
const BEGIN_VERTEX = BEGIN_VERTEX_BASE + LOD_FADE_VERTEX;

/**
 * The light terms that change slowly over the ground (clouds, the hills' baked light, the baked canopy): every lit
 * fragment shader has them (`LIGHTS_PARS`), and the vertex shader of the vertex-lit cards (`CARD_PARS_VERTEX`).
 */
const SMOOTH_PARS = /* glsl */ `
uniform sampler2D wsMacro;
uniform sampler2D wsCanopy;
uniform vec4 wsCanopyMap;
uniform sampler2D wsCanopyLocal;
uniform vec4 wsCanopyLocalMap;
uniform float wsCanopyAO;
uniform float wsCanopyGaps;
uniform vec4 wsTrunkMap;
uniform float wsTrunkK;
uniform vec4 wsSkyVis;
uniform float wsLeafSun;
uniform float wsLeafThru;
uniform float wsLeafLit;
uniform vec4 wsShadowBox;
uniform vec4 wsForest;
uniform sampler2D wsTerrain;
uniform vec4 wsTerrainMap;
uniform vec3 wsTerrainK;
/** Baked terrain light at a world position (world/terrain-light.ts): x the sun past the hills at its height, y the sky in view; 1 = clear. */
vec2 wsTerrainLight( vec3 wp ) {
	if ( wsTerrainK.x <= 0.0 ) return vec2( 1.0 );
	// (it has no mips, and a level 0 lookup may sit in a branch)
	vec3 t = textureLod( wsTerrain, ( wp.xz - wsTerrainMap.xy ) * wsTerrainMap.zw, 0.0 ).rgb;
	// The sun past the hills at this point's own height (a crown over a shaded slope can stand in the sun).
	float sun = clamp( ( wp.y - wsTerrainK.z - t.r ) / t.b + 0.5, 0.0, 1.0 );
	return mix( vec2( 1.0 ), vec2( sun, t.g ), wsTerrainK.xy );
}
${GAP_GLSL}
/** Sun visibility under the clouds at a world position, 1 = clear; over 1 where a gap in a deck lets the full sun through. */
float wsCloudShadow( vec3 wp ) {
	if ( wsCloud.x <= 0.0 && wsSunGaps.x <= 0.0 ) return 1.0;
	// Follow the sun ray up to the cloud layer, then drift with the wind.
	vec2 p = wp.xz + wsSunDir.xz / max( wsSunDir.y, 0.2 ) * wsCloud.w - wsWind.xy * wsTime;
	float n = texture2D( wsMacro, p * wsCloud.z ).r * 0.7 + texture2D( wsMacro, p * wsCloud.z * 3.7 + 0.37 ).r * 0.3;
	float t = 0.72 - wsCloud.y * 0.4;
	float sun = 1.0 - wsCloud.x * smoothstep( t - 0.05, t + 0.07, n );
	if ( wsSunGaps.x > 0.0 ) sun = mix( sun, wsSunGaps.x, wsGap( n, length( wp.xz - cameraPosition.xz ) ) );
	return sun;
}
/** How dark the baked tree shadows are at a world position (0 = no shadow; the canopy strength x the baked shade). */
float wsCanopyDark( vec3 wp ) {
	if ( wsShadowBox.w <= 0.0 ) return 0.0;
	float d = texture2D( wsCanopy, ( wp.xz - wsCanopyMap.xy ) * wsCanopyMap.zw ).r;
	float str = wsShadowBox.w;
	// The finer window around the camera (blended out over its outer fifth).
	if ( wsCanopyLocalMap.z > 0.0 ) {
		vec2 lu = ( wp.xz - wsCanopyLocalMap.xy ) * wsCanopyLocalMap.zw;
		float lw = 1.0 - smoothstep( 0.38, 0.48, max( abs( lu.x - 0.5 ), abs( lu.y - 0.5 ) ) );
		if ( lw > 0.0 ) {
			d = mix( d, texture2D( wsCanopyLocal, vec2( lu.x, lu.y * 0.5 ) ).r, lw );
			str = mix( str, min( str * 1.4, 0.9 ), lw );
		}
	}
	// Sun flecks: small scattered gaps between the leaves (~0.5 m) the 1.5 m texels cannot hold.
	if ( wsCanopyGaps > 0.0 && d > 0.0 ) {
		float wsG = texture2D( wsMacro, wp.xz * 0.5 + 0.29 ).r;
		d *= 1.0 - 0.8 * wsCanopyGaps * smoothstep( 0.72, 0.8, wsG );
	}
	return str * d;
}
/** Trunk feet (0..1 x the strength; world/trunk-shade.ts): the ring of shut-out sky round a tree's trunk. */
float wsTrunkAt( vec2 xz ) {
	if ( wsTrunkK <= 0.0 ) return 0.0;
	vec2 tu = ( xz - wsTrunkMap.xy ) * wsTrunkMap.zw;
	if ( tu.x <= 0.0 || tu.y <= 0.0 || tu.x >= 1.0 || tu.y >= 1.0 ) return 0.0;
	// (the lower half of the local canopy texture, world/canopy-shadows.ts \`writeTrunks\`)
	return wsTrunkK * texture2D( wsCanopyLocal, vec2( tu.x, 0.5 + 0.5 * clamp( tu.y, 0.002, 0.998 ) ) ).r;
}
/** Where tree crowns stand over the ground (0..1; G of the baked canopy textures: under the crowns, not their shadow): leaf litter. */
float wsCanopyCover( vec2 xz ) {
	float d = texture2D( wsCanopy, ( xz - wsCanopyMap.xy ) * wsCanopyMap.zw ).g;
	if ( wsCanopyLocalMap.z > 0.0 ) {
		vec2 lu = ( xz - wsCanopyLocalMap.xy ) * wsCanopyLocalMap.zw;
		float lw = 1.0 - smoothstep( 0.38, 0.48, max( abs( lu.x - 0.5 ), abs( lu.y - 0.5 ) ) );
		if ( lw > 0.0 ) d = mix( d, texture2D( wsCanopyLocal, vec2( lu.x, lu.y * 0.5 ) ).g, lw );
	}
	return d;
}
/** Hash 0..1 of a lattice point (sin-free: the same on every GPU at map-sized coordinates). */
float wsFloorHash( vec2 p ) {
	vec3 q = fract( p.xyx * 0.1031 );
	q += dot( q, q.yzx + 33.33 );
	return fract( ( q.x + q.y ) * q.z );
}
/** Value noise 0..1 on a 1 m lattice (the forest floor's crown edges). */
float wsFloorNoise( vec2 p ) {
	vec2 i = floor( p );
	vec2 f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix(
		mix( wsFloorHash( i ), wsFloorHash( i + vec2( 1.0, 0.0 ) ), f.x ),
		mix( wsFloorHash( i + vec2( 0.0, 1.0 ) ), wsFloorHash( i + 1.0 ), f.x ),
		f.y
	);
}
/**
 * The forest floor's crown cover (\`GroundTint.shade\` maps): \`wsCanopyCover\` looked up ~1.7 m off by a noise warp
 * (~3 m swirls) and its rim pushed in and out by ~1 m blots, so a lone tree's humus / shade has a ragged edge, not a
 * disc; a closed stand's inside (cover ~1 all round) is unchanged.
 */
float wsFloorCover( vec2 xz ) {
	vec2 warp = vec2( wsFloorNoise( xz * 0.33 ), wsFloorNoise( xz * 0.33 + 19.1 ) ) - 0.5;
	float c = wsCanopyCover( xz + warp * 3.4 );
	float n = wsFloorNoise( xz * 1.1 + 7.3 );
	return clamp( c + ( n - 0.5 ) * 1.2 * ( 1.0 - c ) * smoothstep( 0.0, 0.25, c ), 0.0, 1.0 );
}
`;

/**
 * The sun a particle stands in (game/dust.ts, per sprite in its vertex shader, after \`WORLD_SHADING_DECL\`): under the
 * clouds, past the hills and out of the baked tree shadows, 1 = clear. Dust in the forest's shade lights only by the
 * sky; where a gap lets the sun through, it glows.
 */
export const PARTICLE_SUN = /* glsl */ `
${SMOOTH_PARS}
float wsParticleSun( vec3 wp ) {
	return wsCloudShadow( wp ) * wsTerrainLight( wp ).x * ( 1.0 - wsCanopyDark( wp ) );
}
`;

/** What a vertex-lit card (`groundLitCard` on a lambert material) hands its fragments. */
const CARD_VARYINGS = /* glsl */ `
#ifdef WS_CARD_LAMBERT
	// x the sun under the clouds and past the hills, y the sky the terrain leaves in view, z the baked canopy shade,
	// w the far forest's share of the colour.
	varying vec4 vWsCard;
	// The sky light the crowns shut out (forest-floor maps).
	varying float vWsCardAO;
	// The env map's diffuse light on the card's normal (one normal a card: the same on all of it).
	varying vec3 vWsCardSky;
#endif
`;

/** Vertex shader of a vertex-lit card: declarations (after `common`) and the terms themselves (end of `main`). */
const CARD_PARS_VERTEX =
  SMOOTH_PARS +
  CARD_VARYINGS +
  /* glsl */ `
#ifdef WS_CARD_ENV_LOD
	uniform samplerCube envMap;
	uniform mat3 envMapRotation;
	uniform float envMapIntensity;
	uniform float wsEnvCut;
#endif
`;
const CARD_VERTEX = /* glsl */ `
	{
		vec4 wsCardP = vec4( transformed, 1.0 );
		#ifdef USE_INSTANCING
			wsCardP = instanceMatrix * wsCardP;
		#endif
		vec3 wsCardWP = ( modelMatrix * wsCardP ).xyz;
		vec2 wsCardTL = wsTerrainLight( wsCardWP );
		vWsCard = vec4( wsCloudShadow( wsCardWP ) * wsCardTL.x, wsCardTL.y, 0.0, 0.0 );
		vWsCardAO = 0.0;
		vWsCardSky = vec3( 0.0 );
		#ifdef WS_CARD_ENV_LOD
			// (three's getIBLIrradiance with the world's share of it, as \`install\` patches it)
			vWsCardSky = PI * textureLod( envMap, envMapRotation * inverseTransformDirection( transformedNormal, viewMatrix ), WS_CARD_ENV_LOD ).rgb * envMapIntensity * ( 1.0 - wsEnvCut );
		#endif
		#ifdef RALLY_GROUND
			vWsCard.z = wsCanopyDark( wsCardWP );
			if ( wsForest.w > 0.0 && wsShadowBox.w > 0.0 ) {
				float wsFd = texture2D( wsCanopy, ( wsCardWP.xz - wsCanopyMap.xy ) * wsCanopyMap.zw ).r;
				vWsCard.w = clamp( wsFd * 1.5, 0.0, 1.0 ) * smoothstep( wsForest.w * 0.75, wsForest.w, length( wsCardWP.xz - cameraPosition.xz ) );
			}
			if ( wsCanopyAO > 0.0 ) vWsCardAO = wsCanopyAO * smoothstep( 0.05, 0.7, wsFloorCover( wsCardWP.xz ) );
			vWsCardAO = max( vWsCardAO, wsTrunkAt( wsCardWP.xz ) );
		#endif
	}
`;

/**
 * Fragment shader of a vertex-lit card. Its sun: the diffuse light less the share a rough surface reflects off its
 * top (Schlick, F0 0.04), as the physical material does. Its shadow lookup: one filtered tap of the sun's map instead
 * of three's five (the stalks break a shadow's edge up far more than the wider filter softens it).
 */
const CARD_PARS_FRAGMENT = /* glsl */ `
void RE_Direct_Card( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float wsFr = 1.0 - saturate( dot( geometryViewDir, normalize( directLight.direction + geometryViewDir ) ) );
	float wsFr2 = wsFr * wsFr;
	reflectedLight.directDiffuse += saturate( dot( geometryNormal, directLight.direction ) ) * directLight.color * BRDF_Lambert( material.diffuseColor ) * ( 0.96 - 0.96 * wsFr2 * wsFr2 * wsFr );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Card
// The share of the sky's light that surface reflection leaves the diffuse (roughness 0.9; a wet card: \`WET_LAMBERT\`).
#define WS_CARD_SKY 0.95
`;
const CARD_SHADOW_FRAGMENT = /* glsl */ `
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
	float wsCardShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
		shadowCoord.xyz /= shadowCoord.w;
		#ifdef USE_REVERSED_DEPTH_BUFFER
			shadowCoord.z -= shadowBias;
		#else
			shadowCoord.z += shadowBias;
		#endif
		bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
		float shadow = inFrustum && shadowCoord.z <= 1.0 ? texture( shadowMap, shadowCoord.xyz ) : 1.0;
		return mix( 1.0, shadow, shadowIntensity );
	}
	#define getShadow wsCardShadow
#endif
`;

/**
 * A real low beam's vertical pattern on the car's head lamps (spot lights reaching past 20 m; the tail lamps' red spill
 * reaches 5): a spot light is a flat cone, so a wall a few metres ahead was lit as hard as the road at 60 m, high above
 * the lamps too, and the road just ahead of the bumper took the full beam at a tenth of the distance. A real low beam
 * (UN ECE R112 / R149 test points) has a sharp cut-off just under the lamps' height: above it only a few percent
 * (B50L, the oncoming driver's eyes, under ~2% of the hot spot), and it is aimed at the road far ahead, so the light
 * falls off steeply towards the bumper. Up close the light comes from the car's own lit units (bowls, projectors, whole
 * lamps), each through a lens of its shape (`Headlights.sync`), not one point; the cut-off's softness is the car's own. Angles are the ray's sine above the car's horizontal plane (`wsCarUp`).
 */
export const LOW_BEAM = {
  cut: -0.01,
  /** No light below / above these sines (smoothstep from, to): a lamp lights the road from a few metres ahead (~-15
   * deg) and nothing far over its own height, so not its own car's bumper or bonnet. */
  floor: [-0.4, -0.22],
  ceiling: [0.12, 0.3],
  /** Above the cut-off, as a share of the light just under it: `glare` far up (ECE zone III: ~2% of the hot spot) plus
   * `stray` right at the cut-off fading by e over `strayFade` (sine): ~11% at the line, ~5% a degree up. */
  glare: 0.012,
  stray: 0.1,
  strayFade: 0.02,
  /** Below the cut-off the intensity goes as (hot / (sine down + hot + cut))^fall, 1 at the cut-off, x gain. Measured
   * low beams: ~20k cd at 0.6 deg down, ~8k at 2, ~2.5k at 4, ~800 at 8. */
  hot: 0.015,
  fall: 1.3,
  gain: 3.5,
  /** Light on a surface (m): never more than the beam gives straight ahead at this distance. */
  clamp: 4,
};
/**
 * A lamp's light runs almost flat along the ground: there a relief of a few degrees turns half the pixels away from it, black
 * next to twice as bright. A pixel's ground has faces both ways, so the relief changes the lamp's light by this share at most.
 * (The 5 m tail lamps keep three's own light: they shine down from above their patch.)
 */
export const LAMP_RELIEF = 0.4;
/**
 * Rough ground turned just past a lamp still has faces in its light: its shading ends over about this cosine, not in a line.
 * (Level gravel far off, which the light barely grazes, gets more of it too.)
 */
export const LAMP_EDGE = 0.05;
/**
 * A plant's normal is the ground's (its sun is the meadow's), which a lamp's level light only grazes: its stems and leaves
 * stand upright and take it on their sides. This cosine, seen from the lamp's side, less what the ones before them take.
 */
export const LAMP_PLANT = 0.16;
/** ... and the share of it that comes through them, seen from the far side. */
export const LAMP_THROUGH = 0.2;
const LOW_BEAM_PARS = /* glsl */ `
uniform vec3 wsCarUp;
uniform vec3 wsHeadCentre;
uniform vec3 wsHeadBack;
uniform vec3 wsHeadSide;
uniform float wsHeadLens;
uniform vec3 wsHeadUnit[ ${HEAD_UNITS} ];
uniform vec3 wsHeadUnitLens[ ${HEAD_UNITS} ];
uniform int wsHeadUnits;
uniform float wsHeadSoft;
uniform mat4 wsHeadToCar;
uniform vec3 wsHeadBodyMin;
uniform vec3 wsHeadBodyMax;
uniform vec3 wsHeadO;
uniform vec3 wsHeadF;
uniform vec3 wsHeadR;
uniform float wsHeadInv[ ${HEAD_WALL_RAYS} ];
uniform vec2 wsHeadTop[ ${HEAD_WALL_RAYS} ];
uniform float wsHeadJoin[ ${HEAD_WALL_RAYS - 1} ];
#if NUM_SPOT_LIGHTS > 0
// The beam's vertical shape at sine e above the car's horizontal (soft = the cut-off's softness). Brightest just under the
// cut-off and falling off steadily below it, as a measured pattern does: the light reaches out along the road instead
// of pooling at the bumper and ending in a rim. Above it the light fades over a degree or two (stray light, the
// asphalt's bounce) to the few percent a low beam lets go up there, not straight to black. A lamp lights nothing far
// above or below its own height (its housing and reflector): not the car's own bonnet or bumper, and the road only
// from a few metres ahead.
float wsBeamShape( const in float e, const in float soft ) {
	float below = ${LOW_BEAM.gain.toFixed(2)} * pow( ${LOW_BEAM.hot.toFixed(3)} / ( max( - e, ${(-LOW_BEAM.cut).toFixed(3)} ) + ${(LOW_BEAM.hot + LOW_BEAM.cut).toFixed(3)} ), ${LOW_BEAM.fall.toFixed(2)} );
	float above = smoothstep( ${LOW_BEAM.cut.toFixed(3)} - soft, ${LOW_BEAM.cut.toFixed(3)} + soft, e );
	float tail = ${LOW_BEAM.gain.toFixed(2)} * ( ${LOW_BEAM.glare.toFixed(3)} + ${LOW_BEAM.stray.toFixed(3)} * exp( - max( e - ${LOW_BEAM.cut.toFixed(3)}, 0.0 ) / ${LOW_BEAM.strayFade.toFixed(3)} ) );
	return mix( below, tail, above ) * smoothstep( ${LOW_BEAM.floor[0].toFixed(2)}, ${LOW_BEAM.floor[1].toFixed(2)}, e ) * ( 1.0 - smoothstep( ${LOW_BEAM.ceiling[0].toFixed(2)}, ${LOW_BEAM.ceiling[1].toFixed(2)}, e ) );
}
// One lit unit's light at p: from the nearest point of its lens (c = its centre; lens = half width, half height, 1 = round
// of radius x; rx / ry = the car's right and up), through the beam's cone, a lens of that area softening it right at the face.
float wsUnitLight( const in SpotLight s, const in vec3 c, const in vec3 lens, const in vec3 p, const in vec3 rx, const in vec3 ry, const in float soft ) {
	vec3 v = p - c;
	vec2 uv = vec2( dot( v, rx ), dot( v, ry ) );
	if ( lens.z > 0.5 ) uv *= min( 1.0, lens.x / max( length( uv ), 1e-5 ) );
	else uv = clamp( uv, - lens.xy, lens.xy );
	vec3 L = c + rx * uv.x + ry * uv.y - p;
	float d = max( length( L ), 1e-4 );
	// Only what is clear of the lens (the car's own lamp glass, which can stand a few cm proud of the lit parts, and the
	// bumper beside it stay dark).
	// (the beam's shape seen from this unit's centre, where its bulb / reflector sends the light from: up close the
	// centred light's angles are far off the real lamp's, and the lens's edge sends nothing down onto the bumper)
	return smoothstep( 0.08, 0.25, dot( v, - s.direction ) ) * getSpotAttenuation( s.coneCos, s.penumbraCos, dot( L / d, s.direction ) ) * getDistanceAttenuation( d, s.distance, s.decay ) * d * d / ( d * d + lens.x * lens.y )
		* wsBeamShape( dot( normalize( v ), ry ), soft );
}
// The direction to a lamp, turned towards or away from the normal until that gets the cosine k.
vec3 wsLampTurn( const in vec3 l, const in vec3 n, const in float k ) {
	vec3 t = l - n * dot( n, l );
	return n * k + t * sqrt( max( 1.0 - k * k, 0.0 ) / max( dot( t, t ), 1e-6 ) );
}
// Seen from the lamp's side a plant shows its lit half, from the other side its dark one.
float wsLampPlant( const in vec3 l, const in vec3 toEye ) {
	vec3 up = viewMatrix[ 1 ].xyz;
	vec3 a = l - up * dot( l, up );
	vec3 b = toEye - up * dot( toEye, up );
	float same = 0.5 + 0.5 * dot( a, b ) * inversesqrt( max( dot( a, a ) * dot( b, b ), 1e-8 ) );
	return ${LAMP_PLANT.toFixed(2)} * mix( ${LAMP_THROUGH.toFixed(2)}, 1.0, same * same );
}
vec3 wsLampRelief( const in vec3 l, const in vec3 n, const in vec3 level ) {
	float d = dot( n, l );
	float f = dot( level, l );
	float lit = 0.5 * ( f + sqrt( f * f + ${(LAMP_EDGE * LAMP_EDGE).toFixed(6)} ) );
	float off = ( d - f ) / ( ${LAMP_RELIEF.toFixed(2)} * lit );
	return wsLampTurn( l, n, lit + ( d - f ) / sqrt( 1.0 + off * off ) );
}
void wsLowBeam( const in SpotLight s, const in vec3 p, inout IncidentLight l ) {
	if ( s.distance < 20.0 ) return;
	// Past the beam's reach or behind the lamps (3 m: the lit units stand off the light's point) nothing is lit: most of the
	// picture, at night.
	vec3 off = p - s.position;
	float reach = s.distance + 3.0;
	if ( dot( off, off ) > reach * reach || dot( off, s.direction ) > 3.0 ) {
		l.color = vec3( 0.0 );
		l.visible = false;
		return;
	}
	// Nothing of the car's own body (a few cm round its box).
	vec3 pc = ( wsHeadToCar * vec4( transpose( mat3( viewMatrix ) ) * ( p - viewMatrix[ 3 ].xyz ), 1.0 ) ).xyz;
	vec3 out3 = max( wsHeadBodyMin - pc, pc - wsHeadBodyMax );
	float own = 1.0 - smoothstep( 0.03, 0.08, max( out3.x, max( out3.y, out3.z ) ) );
	if ( own > 0.999 ) {
		l.color = vec3( 0.0 );
		l.visible = false;
		return;
	}
	// three lights it as one point (1 / r^2). Up close the light comes from the car's own lit units, each through its lens
	// (a disc of radius a gives I / ( d^2 + a^2 ) on its axis), blending to one beam by 3 m. Far off it is the same as before.
	vec3 up = dot( wsCarUp, wsCarUp ) > 0.25 ? wsCarUp : vec3( 0.0, 1.0, 0.0 );
	vec3 upV = normalize( ( viewMatrix * vec4( up, 0.0 ) ).xyz );
	vec3 back = ( viewMatrix * vec4( wsHeadBack, 0.0 ) ).xyz;
	vec3 cv = ( viewMatrix * vec4( wsHeadCentre, 1.0 ) ).xyz;
	vec3 sideV = ( viewMatrix * vec4( wsHeadSide, 0.0 ) ).xyz;
	vec3 so = s.position - cv;
	// Far out one beam from the light's own lamp face (the centred ones: between the lamps, one pool on the road).
	vec3 lc = s.position - p + back;
	float dc = length( lc );
	float w = getSpotAttenuation( s.coneCos, s.penumbraCos, dot( lc / dc, s.direction ) ) * getDistanceAttenuation( dc, s.distance, s.decay ) * dc * dc / ( dc * dc + wsHeadLens * wsHeadLens );
	if ( dc < 15.0 && dot( so, so ) < 0.04 ) {
		// The centred beams out to ~15 m: one beam from each lamp, overlapping in the middle (each lamp's pool starts at its
		// own side; further out they are one).
		vec3 l1 = lc + sideV;
		vec3 l2 = lc - sideV;
		float d1 = length( l1 );
		float d2 = length( l2 );
		float w2 = 0.5 * ( getSpotAttenuation( s.coneCos, s.penumbraCos, dot( l1 / d1, s.direction ) ) * getDistanceAttenuation( d1, s.distance, s.decay ) * d1 * d1 / ( d1 * d1 + wsHeadLens * wsHeadLens )
			+ getSpotAttenuation( s.coneCos, s.penumbraCos, dot( l2 / d2, s.direction ) ) * getDistanceAttenuation( d2, s.distance, s.decay ) * d2 * d2 / ( d2 * d2 + wsHeadLens * wsHeadLens ) );
		w = mix( w2, w, smoothstep( 8.0, 15.0, dc ) );
	}
	// The cut-off's softness: the car's own, plus the lens's size seen from up close (a wall a few metres off sees the
	// shield's edge through the whole lens, out of focus).
	float soft = wsHeadSoft + wsHeadLens / max( dc, 0.5 );
	w *= wsBeamShape( dot( - l.direction, upV ), soft );
	if ( dc < 3.0 && wsHeadUnits > 0 ) {
		// Closer, the light comes from the car's own lit units (the centred beams: all of them; a beam at one lamp: that
		// side's), each lighting through its lens: a wall at the bumper shows a patch per unit, in the lens's shape.
		bool centred = dot( so, so ) < 0.04;
		float sg = dot( so, sideV );
		vec3 rx = normalize( sideV - upV * dot( sideV, upV ) );
		float near = 0.0;
		float n = 0.0;
		for ( int i = 0; i < ${HEAD_UNITS}; i ++ ) {
			if ( i >= wsHeadUnits ) break;
			vec3 u = ( viewMatrix * vec4( wsHeadUnit[ i ], 0.0 ) ).xyz;
			if ( ! centred && dot( u, sideV ) * sg <= 0.0 ) continue;
			near += wsUnitLight( s, cv + u, wsHeadUnitLens[ i ], p, rx, upV, soft );
			n += 1.0;
		}
		if ( n > 0.0 ) w = mix( near / n, w, smoothstep( 1.5, 3.0, dc ) );
	}
	w *= 1.0 - own;
	l.color = s.color * w;
	l.visible = w > 0.0;
	if ( ! l.visible ) return;
	// Up close no surface gets more light than one ${LOW_BEAM.clamp} m ahead: the eye (or a camera) stops down for a wall at the bumper
	// instead of seeing it glow, and it stays under the night glow's threshold.
	float k = length( l.color ) / max( length( s.color ), 1e-6 );
	l.color *= min( 1.0, ${(1 / (LOW_BEAM.clamp * LOW_BEAM.clamp)).toFixed(4)} / max( k, 1e-6 ) );
	// A wall in the beam (\`Headlights.clip\`) keeps the light off what stands behind it, between the lines from the lamps over
	// its top and under its lower edge: a spot light lights through walls (only one beam casts a shadow, on High).
	vec3 rel = p - ( viewMatrix * vec4( wsHeadO, 1.0 ) ).xyz;
	float al = dot( rel, ( viewMatrix * vec4( wsHeadF, 0.0 ) ).xyz );
	float ac = dot( rel, ( viewMatrix * vec4( wsHeadR, 0.0 ) ).xyz );
	// Between two rays that hit one wall its face is the straight line from hit to hit (past the fan's edge, the edge pair's
	// line goes on: the lamps sit either side of the centre, so a point by a close wall can be wider of the centre than any
	// lamp's light reaches from its own lamp). A ray that misses, or hits another wall, blocks nothing beside it: no wall is
	// smeared over the open road next to it.
	float th = clamp( atan( ac, al ) / ${HEAD_WALL_STEP.toFixed(3)} + ${((HEAD_WALL_RAYS - 1) / 2).toFixed(1)}, 0.0, ${(HEAD_WALL_RAYS - 1).toFixed(1)} );
	int i = min( int( th ), ${HEAD_WALL_RAYS - 2} );
	if ( al > 0.0 && wsHeadJoin[ i ] > 0.5 ) {
		float a0 = ( float( i ) - ${((HEAD_WALL_RAYS - 1) / 2).toFixed(1)} ) * ${HEAD_WALL_STEP.toFixed(3)};
		vec2 h0 = vec2( cos( a0 ), sin( a0 ) ) / wsHeadInv[ i ];
		vec2 h1 = vec2( cos( a0 + ${HEAD_WALL_STEP.toFixed(3)} ), sin( a0 + ${HEAD_WALL_STEP.toFixed(3)} ) ) / wsHeadInv[ i + 1 ];
		vec2 e = h1 - h0;
		vec2 P = vec2( al, ac );
		float dist = length( P );
		// Along the line from the lamps to the point, where it meets the wall's face.
		float c = ( P.x * e.y - P.y * e.x ) / dist;
		float hit = abs( c ) > 1e-4 ? ( h0.x * e.y - h0.y * e.x ) / c : -1.0;
		if ( hit > 0.0 ) {
			// (by the place along the face, not by the angle: a rail that climbs with the road is a straight line)
			vec2 edge = mix( wsHeadTop[ i ], wsHeadTop[ i + 1 ], clamp( dot( P * hit / dist - h0, e ) / dot( e, e ), 0.0, 1.0 ) );
			float ht = dot( rel, ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
			// How far past the wall's line the point is, across the wall (not along the ray: at a shallow angle a few cm of the
			// sloped face, inside the collider's box, are metres along the ray). The wall's own face and top, within its
			// thickness, stay lit; a long gap between hits on a curving wall leaves the curve's bow (chord^2 / 8 R, R >= 75 m).
			vec2 n = normalize( vec2( e.y, - e.x ) );
			n *= sign( dot( n, h0 ) + 1e-6 );
			float past = dot( P - h0, n );
			float bow = min( 0.4, dot( e, e ) / 600.0 );
			float behind = smoothstep( 0.3 + bow, 0.65 + bow, past );
			float at = ht * hit / dist;
			l.color *= 1.0 - behind * smoothstep( edge.y - 0.05, edge.y + 0.05, at ) * ( 1.0 - smoothstep( edge.x - 0.05, edge.x + 0.05, at ) );
		}
	}
}
#endif
`;

const LIGHTS_PARS = /* glsl */ `
${SMOOTH_PARS}
${CARD_VARYINGS}
${LOW_BEAM_PARS}
uniform vec3 wsNear;
uniform vec4 wsFar;
uniform vec4 wsFarDisc;
uniform mat4 wsFarMatrix;
uniform sampler2D wsFarShadow;
uniform vec4 wsWet;
uniform float wsPuddles;
uniform vec4 wsTreeLine[ ${TREE_LINE / 4} ];
uniform vec4 wsTreeTone;
uniform vec4 wsDryA[ ${DRY_ZONES} ];
uniform vec4 wsDryB[ ${DRY_ZONES} ];
uniform int wsDryN;
uniform sampler2D wsGroundAO;
uniform vec4 wsGroundAOMap;
${PUDDLE_GLSL}
/** How wet rain running down an upright face leaves it, 0..1: streaks in the plan's noise, so they run straight down any face. */
float wsWetRuns( vec3 wp, float faceY, float far ) {
	vec3 c = abs( ( wsCarInv * vec4( wp, 1.0 ) ).xyz );
	if ( c.x < wsCarBox.z + 0.3 && c.y < wsCarBox.y + 0.3 && c.z < wsCarBox.x + 0.3 ) return 0.0;
	vec2 q = wp.xz * 4.5 + wp.y * vec2( 0.13, -0.09 );
	float run = smoothstep( 0.36, 0.64, 0.65 * wsVNoise( q ) + 0.35 * wsVNoise( q * 3.1 + 19.7 ) );
	return mix( 0.68, 1.0, mix( run, 0.5, smoothstep( 25.0, 70.0, far ) ) ) * smoothstep( -0.6, -0.15, faceY );
}
/** How much of the sky along dir the trees and the land round the car hide, 0..1 (\`treesAt\` in engine/gpu/wet.ts). */
float wsTreesAt( vec3 dir, float soft ) {
	// (the noise runs on a circle: it meets itself all the way round)
	vec2 h = dir.xz / max( length( dir.xz ), 1e-4 );
	float az = atan( h.y, h.x + 1e-6 ) * ${(TREE_LINE / (2 * Math.PI)).toFixed(6)} + ${TREE_LINE.toFixed(1)};
	int i = int( az ) % ${TREE_LINE};
	int j = ( i + 1 ) % ${TREE_LINE};
	float top = mix( wsTreeLine[ i / 4 ][ i % 4 ], wsTreeLine[ j / 4 ][ j % 4 ], fract( az ) );
	// (crowns: a ragged edge)
	top *= 0.75 + 0.5 * ( 0.65 * wsVNoise( h * 9.7 ) + 0.35 * wsVNoise( h * 32.0 ) );
	float el = asin( clamp( dir.y, -1.0, 1.0 ) );
	// (sky between the leaves, more of it towards the top)
	float leaf = smoothstep( 0.2, 0.75, wsVNoise( h * ( 46.0 + 46.0 * el ) ) );
	return ( 1.0 - smoothstep( top - soft, top + soft, el ) ) * mix( 1.0, 0.45 + 0.55 * leaf, smoothstep( 0.3, 0.9, el / max( top, 0.01 ) ) );
}
/**
 * The player's car in a wet road's mirror, along dir from wp (\`carAt\` in engine/gpu/wet.ts): x = how much of it hides the
 * sky (a box, soft at its edges), y = how bright that is against the sky (dark sills and tyres, paint above them).
 */
vec2 wsCarAt( vec3 wp, vec3 dir ) {
	vec3 o = ( wsCarInv * vec4( wp, 1.0 ) ).xyz;
	if ( dot( o.xz, o.xz ) > 100.0 ) return vec2( 0.0 );
	vec3 d = mat3( wsCarInv ) * dir;
	d += ( step( 0.0, d ) * 2.0 - 1.0 ) * 1e-4;
	vec3 size = vec3( wsCarBox.z, 0.5 * wsCarBox.y, wsCarBox.x );
	vec3 mid = ( o - vec3( 0.0, size.y, 0.0 ) ) / d;
	vec3 reach = size / abs( d );
	vec3 a = - mid - reach;
	vec3 b = reach - mid;
	float from = max( max( a.x, a.y ), max( a.z, 0.0 ) );
	float to = min( b.x, min( b.y, b.z ) );
	if ( to <= from ) return vec2( 0.0 );
	// (how far inside the ray passes: soft edges, and the cabin narrower than the body)
	vec3 p = o + d * ( 0.5 * ( from + to ) );
	vec3 e = size - abs( p - vec3( 0.0, size.y, 0.0 ) );
	float up = ( o.y + d.y * from ) / wsCarBox.y;
	float cabin = smoothstep( 0.5, 0.85, up );
	float inside = min( e.y, min( e.x - 0.15 * cabin, e.z - 0.9 * cabin ) );
	return vec2( smoothstep( 0.0, 0.45, inside ), mix( 0.12, 0.55, smoothstep( 0.08, 0.35, up ) ) * ( 1.0 - 0.5 * cabin ) );
}
/** 1 under a roof (a tunnel, a bridge deck: \`setDryZones\`), 0 out in the rain, soft over the last metre. */
float wsDryAt( vec3 wp ) {
	float dry = 0.0;
	for ( int i = 0; i < ${DRY_ZONES}; i++ ) {
		if ( i >= wsDryN ) break;
		vec2 a = wsDryA[ i ].xy;
		vec2 ab = wsDryA[ i ].zw - a;
		float t = clamp( dot( wp.xz - a, ab ) / max( dot( ab, ab ), 1e-4 ), 0.0, 1.0 );
		float d = length( wp.xz - a - ab * t );
		float r = wsDryB[ i ].x;
		if ( wp.y < wsDryB[ i ].y ) dry = max( dry, 1.0 - smoothstep( r - 1.0, r, d ) );
	}
	return dry;
}
/**
 * Share of the light a tunnel roof takes off at wp, eased in over PORTAL_LIGHT m from a portal: of the sky light
 * (\`DryZone.shade\`) at sun = 0, all of the sun's at sun = 1 (the shadow maps miss a bore out past the car).
 */
float wsRoofAt( vec3 wp, float sun ) {
	float roof = 0.0;
	for ( int i = 0; i < ${DRY_ZONES}; i++ ) {
		if ( i >= wsDryN ) break;
		vec4 b = wsDryB[ i ];
		if ( b.z <= 0.0 || wp.y >= b.y ) continue;
		vec2 a = wsDryA[ i ].xy;
		vec2 ab = wsDryA[ i ].zw - a;
		float len = max( length( ab ), 1e-3 );
		float s = dot( wp.xz - a, ab ) / len;
		float d = length( wp.xz - a - ab * clamp( s / len, 0.0, 1.0 ) );
		float w = 1.0 - smoothstep( b.x - 1.0, b.x, d );
		if ( mod( b.w, 2.0 ) > 0.5 ) w *= smoothstep( 0.0, ${PORTAL_LIGHT.toFixed(1)}, s );
		if ( b.w > 1.5 ) w *= smoothstep( 0.0, ${PORTAL_LIGHT.toFixed(1)}, len - s );
		roof = max( roof, w * mix( b.z, 1.0, sun ) );
	}
	return roof;
}
vec3 wsWorldPos( vec3 viewPos ) {
	return ${WORLD_FROM_VIEW.replace('%v', 'viewPos')};
}
/**
 * Weight of the sun's shadow map at a fragment (its shadow coordinate): 1 inside the box, 0 at its edge and past
 * wsNear from the camera (where trees stop casting into it). \`inner\` = 1: the same fade moved in by the overlap
 * (wsNear.z m, a fifth of the box): where the far map starts, so both draw over that band.
 */
float wsNearWeight( vec4 coord, vec3 wp, float inner ) {
	vec2 e = abs( coord.xy / coord.w - 0.5 ) * 2.0;
	float w = 1.0 - smoothstep( 0.82 - 0.2 * inner, 0.96 - 0.2 * inner, max( e.x, e.y ) );
	float shift = wsNear.z * inner;
	if ( wsNear.y > 0.0 ) w *= 1.0 - smoothstep( wsNear.x - shift, wsNear.y - shift, length( wp.xz - cameraPosition.xz ) );
	return w;
}
/**
 * Sun visibility in the far shadow map (engine/far-shadow.ts), 1 = clear; \`cover\` = how much of the fragment it
 * covers (fades out at its edge). A plain sampler2D (see world/far-shadow.ts): 2x2 texel compares, bilinear weights.
 */
float wsFarLit( vec2 uv, float z ) {
	return step( z, texture2D( wsFarShadow, uv ).r );
}
float wsFarSun( vec3 wp, vec3 wn, out float cover ) {
	cover = 0.0;
	if ( wsFar.x <= 0.0 ) return 1.0;
	vec4 c = wsFarMatrix * vec4( wp + wn * wsFar.z, 1.0 );
	vec2 e = abs( c.xy - 0.5 ) * 2.0;
	if ( c.z >= 1.0 ) return 1.0;
	cover = ( 1.0 - smoothstep( 0.86, 0.97, max( e.x, e.y ) ) )
		* ( 1.0 - smoothstep( wsFarDisc.z, wsFarDisc.w, length( wp.xz - wsFarDisc.xy ) ) );
	if ( cover <= 0.0 ) return 1.0;
	float z = c.z - wsFar.w;
	float t = wsFar.y;
	// The four texels around the lookup, bilinear weights (far pixels are small on screen: 4 reads are enough).
	vec2 p = c.xy / t - 0.5;
	vec2 f = fract( p );
	vec2 b = ( floor( p ) + 0.5 ) * t;
	float s = mix(
		mix( wsFarLit( b, z ), wsFarLit( b + vec2( t, 0.0 ), z ), f.x ),
		mix( wsFarLit( b + vec2( 0.0, t ), z ), wsFarLit( b + vec2( t, t ), z ), f.x ),
		f.y
	);
	return mix( 1.0, s, cover * wsFar.x );
}
/**
 * Sun visibility under the baked tree shadows, 1 = clear. \`cover\`: how much real shadow maps cover the fragment
 * (the baked shadows fill in only where they end).
 */
float wsCanopyShadow( vec3 wp, float cover ) {
	if ( wsShadowBox.w <= 0.0 ) return 1.0;
	float fade = 1.0 - cover;
	if ( fade <= 0.0 ) return 1.0;
	return 1.0 - fade * wsCanopyDark( wp );
}
`;

/**
 * Tree materials (TREE_FULL) look the far map up at their shadow lookup point, as the sun's map does (sprites: moved
 * out of their own crown towards the sun, trees/materials.ts `SPRITE_SHADOW_LOOKUP`) - at the fragment itself a crown
 * would sit inside its own far-map proxy and go dark.
 */
const TREE_SHADOW_WP_DECL = /* glsl */ `
#if defined( TREE_FULL ) && defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0 && ! defined( WS_TREE_SHADOW_WP )
#define WS_TREE_SHADOW_WP
varying vec3 wsShadowWP;
#endif
`;

/**
 * Inserted after `getDirectionalLightInfo` (before the shadow map term): clouds, the near / far shadow map weights
 * (`wsNearW` / `wsFarIn` / `wsFarV`, read by the shadow term, see `SUN_SHADOW`) and the canopy where neither map reaches.
 */
const SUN_TERMS = /* glsl */ `
		vec3 wsWP = wsWorldPos( geometryPosition );
		#ifdef WS_CARD_LAMBERT
			// A vertex-lit card: the clouds and the hills' shadow come from its vertices.
			directLight.color *= vWsCard.x;
		#else
			directLight.color *= wsCloudShadow( wsWP );
		#endif
		// No sun in a tunnel (past its portals' daylight).
		if ( wsDryN > 0 ) directLight.color *= 1.0 - wsRoofAt( wsWP, 1.0 );
		// The sun before the shadow map and how much of it the map lets through (foliage: light through the leaves).
		vec3 wsSunC = directLight.color;
		float wsSelfT = 1.0;
		#if defined( TREE_SPRITE ) && ! defined( TREE_SHADOW_PASS )
			// Its own crown's shade (trees/materials.ts SPRITE_SHADOW_LOOKUP): the maps only add the other casters'.
			wsSelfT = vTreeSelfT;
			#ifdef USE_LIGHT_PROBES
				// Daylight: the light that gets into the crown's shade takes only \`wsLeafSun\` of the sun (FOLIAGE_TERM).
				wsSelfT *= mix( wsLeafSun, 1.0, wsSelfT );
				// ... and a near card \`wsLeafLit\` of all its sun: the sun is matched on open ground, where the per-map look also
				// spread the sun disc from its env map; its leaves never took that, and at full sun the lit tips blew out pale.
				directLight.color *= wsLeafLit;
			#endif
			directLight.color *= wsSelfT;
		#elif defined( TREE_IMPOSTOR )
			// The same crown shade for an impostor, from its baked depth (trees/materials.ts IMPOSTOR_SELF_SHADE).
			wsSelfT = tiSelfT;
			#ifdef USE_LIGHT_PROBES
				wsSelfT *= mix( wsLeafSun, 1.0, wsSelfT );
				// The near cards' share of the sun, else a far tree is lighter than it turns up close (its bark: the wood's).
				directLight.color *= mix( 1.0, wsLeafLit, tiLeaf );
			#endif
			directLight.color *= wsSelfT;
		#elif defined( RALLY_LEAVES ) && defined( USE_LIGHT_PROBES )
			// The far forest past the impostors: the same share.
			directLight.color *= wsLeafLit;
		#endif
		float wsSunVis = 1.0;
		float wsNearW = 0.0;
		float wsFarIn = 1.0;
		float wsFarV = 1.0;
		float wsFarW = 0.0;
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
			wsNearW = wsNearWeight( vDirectionalShadowCoord[ i ], wsWP, 0.0 );
			wsFarIn = 1.0 - wsNearWeight( vDirectionalShadowCoord[ i ], wsWP, 1.0 );
			// Near the car the sun's map covers everything: no far lookup (most of the screen's pixels).
			if ( wsFarIn > 0.0 ) {
				#ifdef TREE_FULL
					wsFarV = wsFarSun( wsShadowWP, normalize( ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz ), wsFarW );
				#else
					wsFarV = wsFarSun( wsWP, normalize( ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz ), wsFarW );
				#endif
			}
		#endif
		// The hills' baked shadows, over the maps too: a ridge outside a map's box casts into neither, and a low sun's
		// shadow of it runs on for a kilometre (where a map shades the same spot, both are 0 there: no double shade).
		#ifndef WS_CARD_LAMBERT
		if ( wsTerrainK.x > 0.0 ) {
			float wsHill = wsTerrainLight( wsWP ).x;
			directLight.color *= wsHill;
			wsSunC *= wsHill;
		}
		#endif
		#if defined( RALLY_GROUND ) && defined( WS_CARD_LAMBERT )
			directLight.color *= 1.0 - ( 1.0 - max( wsNearW, wsFarW ) ) * vWsCard.z;
			material.diffuseColor = mix( material.diffuseColor, wsForest.rgb, vWsCard.w );
		#elif defined( RALLY_GROUND )
			// (a map's paved roads can go without them: \`RoadDef.noCanopyShade\`, no soft blotches on the tarmac past the maps)
			#ifndef RALLY_NO_CANOPY
			directLight.color *= wsCanopyShadow( wsWP, max( wsNearW, wsFarW ) );
			#endif
			// The far forest (no trees drawn there): the ground under the canopy takes the canopy's colour.
			if ( wsForest.w > 0.0 && wsShadowBox.w > 0.0 ) {
				float wsFd = texture2D( wsCanopy, ( wsWP.xz - wsCanopyMap.xy ) * wsCanopyMap.zw ).r;
				float wsFf = smoothstep( wsForest.w * 0.75, wsForest.w, length( wsWP.xz - cameraPosition.xz ) );
				float wsFk = clamp( wsFd * 1.5, 0.0, 1.0 ) * wsFf;
				material.diffuseColor = mix( material.diffuseColor, wsForest.rgb, wsFk );
				#ifdef STANDARD
					// three's physical path lights the diffuse contribution (diffuseColor is for its specular terms).
					material.diffuseContribution = mix( material.diffuseContribution, wsForest.rgb, wsFk );
				#endif
			}
		#endif`;

/**
 * The sun's shadow-map lookup in three's directional loop, replaced by `mix( wsFarV, <it>, wsNearW )`: the near map
 * inside its box, the far map past it, cross-faded over the band where the near one fades out (one shadow in both maps
 * is not doubled, and neither map's darker shade wins: no brightness step where they hand over; 1 where neither
 * reaches, the canopy takes over there).
 */
const SUN_SHADOW =
  'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )';

/** Inserted after the directional `RE_Direct` (after the shadow map; tree foliage adds the light through its leaves). */
const FOLIAGE_TERM = /* glsl */ `
		#ifdef RALLY_FOLIAGE
			#if defined( TREE_SPRITE ) || defined( TREE_IMPOSTOR )
				// Tree foliage (trees/materials.ts): a cheap wrap term for light through the leaves, weighted by the
				// atlas / impostor thickness map (thin leaves let light through: a crown against a low sun glows).
				float wsWrap = saturate( ( dot( - geometryNormal, directLight.direction ) + 0.5 ) / 1.5 );
				// ... and a narrow wrap on the sun's diffuse, so a clump turning from the sun darkens softly (its shaded side
				// still dark: the crown's light and shade masses are what give it depth).
				float wsLam = dot( geometryNormal, directLight.direction );
				reflectedLight.directDiffuse += directLight.color * BRDF_Lambert( material.diffuseColor ) * ( saturate( ( wsLam + 0.25 ) / 1.25 ) - saturate( wsLam ) );
				// Seen against the sun, light through the leaves goes on forward: a lobe round the sun's direction (a
				// leaf passes about as much light as it reflects, yellower: no blue gets through).
				float wsFwd = saturate( dot( - geometryViewDir, directLight.direction ) );
				wsFwd *= wsFwd;
				wsFwd *= wsFwd;
				// Daylight (\`wsLeafThru\`): tuned to the per-map look's sun, it whitened a back-lit card under the stronger one.
				float wsThru = float( RALLY_FOLIAGE );
				#ifdef USE_LIGHT_PROBES
					wsThru *= wsLeafThru;
				#endif
				reflectedLight.directDiffuse += directLight.color * material.diffuseColor * vec3( 1.0, 1.0, 0.3 ) * ( wsThru * ( wsWrap + 1.5 * wsFwd ) * ( 1.0 - tlThickness ) );
				// A leaf's waxy top catches the sun: a glint where its bent normal halves the view and the sun (F0 ~0.04,
				// glossy), which is most of what makes a sunlit clump read lighter than its shaded side.
				vec3 wsH = normalize( directLight.direction + geometryViewDir );
				float wsGlint = saturate( dot( geometryNormal, wsH ) );
				wsGlint *= wsGlint;
				wsGlint *= wsGlint;
				reflectedLight.directDiffuse += directLight.color * mix( vec3( 1.0 ), material.diffuseColor / max( material.diffuseColor.g, 1e-3 ), 0.7 ) * ( 0.06 * wsGlint * saturate( dot( geometryNormal, directLight.direction ) ) );
				// In the crown's shadow a leaf still gets the sun through and off the leaves round it (a leaf passes ~10 %
				// and reflects as much, green-yellow): more light again than the sky gives it, so a crown's underside is
				// not black. daylight (\`wsLeafSun\`): its sun is the per-map look's plus the fill the per-map look's env map
				// spread from the sun disc, so the light in the shade, tuned to the per-map look's sun, takes a share of it.
				#ifdef USE_LIGHT_PROBES
					wsSunC *= wsLeafSun;
				#endif
				reflectedLight.directDiffuse += wsSunC * ( ( 1.0 - wsSunVis * wsSelfT ) * 0.08 ) * material.diffuseColor * vec3( 1.0, 1.0, 0.3 );
			#else
				float wsBack = saturate( dot( - geometryViewDir, directLight.direction ) );
				reflectedLight.directDiffuse += directLight.color * material.diffuseColor * ( float( RALLY_FOLIAGE ) * wsBack * wsBack * wsBack );
			#endif
		#endif`;

/**
 * Wet surfaces, before three fills the physical material (prepended to `lights_physical_fragment`): a water film
 * darkens porous surfaces (rough non-metals: road, earth, wood; Lagarde's albedo^ darkening approximated as a scale
 * down to ~0.45) and takes their roughness down to the film's gloss, flattening bumps where water stands. A face up
 * holds the most water, a wall a thin film. The gloss per material is `defines.RALLY_WET` (the roughness a soaked face
 * up reaches: tarmac ~0.15, gravel ~0.4); without it 0.55, a damp sheen (earth, grass, walls, wood). Smooth paint and
 * metal keep their own.
 */
/**
 * Dirt on the car (`dirtyCar` materials, `setCarDirt`), in the car's own space so it rides with the body; before the wet
 * shading (rain darkens it):
 * - the dust the wheels throw: low on the body (sills, bumpers), in a fan of dried drops behind each wheel, up the tail
 *   where the air behind the car drops it, and in upright streaks on the flanks and the tail;
 * - a pale dry film on the flat tops (bonnet, roof, boot), thicker towards their back edges, where the air slows;
 * - on the windows (`RALLY_CAR_GLASS`) a dry film, thick on the rear screen, the windscreen clear in the wipers' arcs;
 * - wear of the paint (`wsCarWheel.w`, the livery's paint only: `RALLY_CAR_PAINT`): the gloss dulled where the gravel
 *   sandblasts (nose, low front, sills, behind the wheels), small stone chips through to the primer on the front faces,
 *   the lower doors and the arch lips, and rubbed scuffs on the bumper corners and arch lips. Nothing breaks off.
 * Dirt is matte: rough, no metal, and it dulls the clear coat.
 */
const CAR_DIRT = /* glsl */ `
#ifdef RALLY_CAR_DIRT
	float wsDirtA = 0.0;
	// How much of this pixel the wipers sweep (the windscreen's glass only), for the dust and the rain drops.
	float wsSwipe = 0.0;
	float wsChip = 0.0;
	float wsChipCore = 0.0;
	float wsDull = 0.0;
	float wsScuff = 0.0;
	#ifdef USE_FOG
	if ( wsCarDirt.w > 0.0 || wsCarWheel.w > 0.0 ) {
		vec3 wsCp = ( wsCarInv * vec4( vFogWorld, 1.0 ) ).xyz;
		vec3 wsCn = normalize( mat3( wsCarInv ) * ( transpose( mat3( viewMatrix ) ) * nonPerturbedNormal ) );
		float wsH = wsCp.y / wsCarBox.y;
		float wsRear = clamp( - wsCp.z / wsCarBox.x, 0.0, 1.0 );
		// The nearer wheel: its centre in the side view, how far behind it (+) and how far from its centre.
		float wsR = wsCarWheel.z;
		float wsAz = abs( wsCp.z - wsCarWheel.x ) < abs( wsCp.z - wsCarWheel.y ) ? wsCarWheel.x : wsCarWheel.y;
		vec2 wsWd = vec2( wsAz - wsCp.z, wsCp.y - wsR );
		float wsWr = length( wsWd );
		float wsOuter = smoothstep( wsCarBox.z - 0.4, wsCarBox.z - 0.12, abs( wsCp.x ) );
		float wsSideF = smoothstep( 0.3, 0.7, abs( wsCn.x ) );
		// Metres per pixel here, for the spots' blur.
		float wsPx = length( fwidth( wsCp ) );
		// Arch lip: the band just outside the tyre, over the top half of the wheel, on the outer skin.
		float wsLip = ( 1.0 - smoothstep( 0.05, 0.14, abs( wsWr - wsR - 0.1 ) ) ) * smoothstep( wsR * 0.45, wsR * 0.9, wsCp.y ) * wsOuter;
		// Behind the wheel: the fan the tyre throws back and up (sill and doors behind the front wheel, bumper corner behind the rear).
		float wsFan = smoothstep( wsR * 0.55, wsR * 1.05, wsWd.x ) * ( 1.0 - smoothstep( wsR + 0.25, wsR + 1.1, wsWr ) ) * smoothstep( wsR * 2.1, wsR * 1.3, wsCp.y ) * max( wsOuter * wsSideF, smoothstep( -0.3, -0.8, wsCn.z ) );
		#ifdef RALLY_CAR_GLASS
		// Some models' glass has its normals facing into the cabin: lit from inside, a dust film on it stayed dark. Turn
		// them out (away from the middle of the cabin).
		vec3 wsCabin = vec3( 0.0, 0.45 * wsCarBox.y, 0.5 * ( wsCarWheel.x + wsCarWheel.y ) );
		if ( dot( wsCn, wsCp - wsCabin ) < 0.0 ) {
			normal = - normal;
			wsCn = - wsCn;
		}
		// Which pane by where it is, not by its normal's sign (some models' glass faces inwards).
		float wsSideG = smoothstep( 0.45, 0.8, abs( wsCn.x ) );
		float wsSplit = 0.5 * ( wsCarWheel.x + wsCarWheel.y ) - 0.35;
		float wsBackG = ( 1.0 - wsSideG ) * step( wsCp.z, wsSplit );
		float wsFrontG = ( 1.0 - wsSideG ) * ( 1.0 - step( wsCp.z, wsSplit ) );
		float wsBase = wsCarBox.y * 0.64;
		vec2 wsWa = vec2( wsCp.x + 0.08 * wsCarBox.z, ( wsCp.y - wsBase ) * 1.8 );
		vec2 wsWb = vec2( wsCp.x - 0.55 * wsCarBox.z, ( wsCp.y - wsBase ) * 1.8 );
		// The car's own wipers where it has them, else two arcs from the scuttle.
		float wsSwept = wsCarWipe[ 0 ][ 0 ].w > 0.0
			? max( max( wsWiped( wsCp, wsCarWipe[ 0 ] ), wsWiped( wsCp, wsCarWipe[ 1 ] ) ), wsWiped( wsCp, wsCarWipe[ 2 ] ) )
			: max( 1.0 - smoothstep( 0.48, 0.56, length( wsWa ) ), 1.0 - smoothstep( 0.42, 0.5, length( wsWb ) ) ) * step( wsBase - 0.02, wsCp.y );
		wsSwipe = wsFrontG * wsSwept;
		if ( wsCarDirt.w > 0.0 ) {
			// Windows: a dry film everywhere, thick on the rear screen (the dust the air behind the car drops), on the side
			// windows more low down and towards the back, on the windscreen only outside the two wipers' arcs.
			float wsLv = wsCarDirt.w;
			float wsGrain = wsDirtF( vec2( wsCp.z + wsCp.x, wsCp.y + wsCp.x * 0.5 ) * 30.0 );
			float wsPatch = wsDirtF( wsCp.zy * 2.0 + wsCp.x * 1.7 );
			float wsG = 0.18
				+ wsBackG * ( 0.7 + 0.25 * wsPatch ) * ( 0.75 + 0.25 * ( 1.0 - smoothstep( 0.6, 0.9, wsH ) ) )
				+ wsSideG * ( 0.15 + 0.3 * ( 1.0 - smoothstep( 0.55, 0.8, wsH ) ) + 0.25 * smoothstep( 0.2, 1.0, wsRear ) )
				+ wsFrontG * ( 1.0 - wsSwept ) * 0.45;
			wsG *= wsLv * ( 0.75 + 0.5 * wsGrain ) * ( 1.0 - 0.85 * wsFrontG * wsSwept );
			wsDirtA = clamp( wsG, 0.0, 0.9 );
			vec3 wsDustC = mix( wsCarDirt.rgb, vec3( dot( wsCarDirt.rgb, vec3( 0.3, 0.59, 0.11 ) ) ), 0.35 ) * 1.5;
			diffuseColor.rgb = mix( diffuseColor.rgb, wsDustC, wsDirtA );
			diffuseColor.a = mix( diffuseColor.a, 1.0, wsDirtA );
			roughnessFactor = mix( roughnessFactor, 0.85, wsDirtA );
			metalnessFactor *= 1.0 - wsDirtA;
		}
		#else
		if ( wsCarDirt.w > 0.0 ) {
			float wsLv = wsCarDirt.w;
			float wsPatch = wsDirtF( wsCp.zy * 2.3 + wsCp.x * 1.7 );
			float wsGrain = wsDirtF( vec2( wsCp.z + wsCp.x, wsCp.y + wsCp.x * 0.5 ) * 38.0 );
			// Low band: ragged top edge, reaching higher with the dirt.
			float wsEdge = wsDirtF( vec2( wsCp.z * 6.0 + wsCp.x * 3.0, wsCp.y * 1.5 ) );
			float wsLow = 1.0 - smoothstep( 0.06, 0.26 + 0.34 * wsEdge * wsLv, wsH );
			float wsSide = abs( wsCn.x ) * ( 0.3 + 0.7 * smoothstep( 0.2, 1.0, wsRear + 0.3 ) );
			float wsBack = smoothstep( -0.25, -0.75, wsCn.z ) * smoothstep( 0.5, 0.95, wsRear ) * ( 0.4 + 0.45 * wsPatch );
			// Upright streaks: on the flanks along z, on the tail along x; fading out upwards.
			float wsU = abs( wsCn.x ) > abs( wsCn.z ) ? wsCp.z : wsCp.x;
			float wsRun = wsDirtN( vec2( wsU * 16.0 + 4.0 * wsDirtN( vec2( wsCp.y * 3.0, wsU * 2.0 ) ), wsCp.y * 1.3 ) );
			wsRun = smoothstep( 0.55, 0.85, wsRun ) * ( 1.0 - smoothstep( 0.25, 0.75, wsH ) ) * ( 1.0 - smoothstep( 0.35, 0.6, abs( wsCn.y ) ) );
			wsRun *= 0.35 + 0.65 * max( smoothstep( -0.3, -0.7, wsCn.z ), smoothstep( 0.0, 0.5, wsRear + 0.2 ) );
			// Dried drops behind the wheels: coarse and fine, thinning out away from the wheel.
			float wsDrops = wsDirtSpots( vec2( wsCp.z + wsCp.x, wsCp.y ) * 70.0, 0.55 * wsFan, 0.32, wsPx * 70.0 ) + 0.7 * wsDirtSpots( vec2( wsCp.z - wsCp.x, wsCp.y ) * 160.0 + 5.0, 0.6 * wsFan, 0.3, wsPx * 160.0 );
			wsDirtA = wsLow * ( 0.5 + 0.5 * wsPatch ) * ( 0.6 + 0.4 * wsSide ) + wsBack + wsFan * 0.35 * wsPatch + wsRun * ( 0.35 + 0.4 * wsLv ) + wsDrops;
			wsDirtA *= wsLv * ( 0.85 + 0.3 * wsGrain );
			wsDirtA = clamp( wsDirtA, 0.0, 0.92 );
			vec3 wsDirtC = wsCarDirt.rgb * ( 0.75 + 0.4 * wsPatch );
			diffuseColor.rgb = mix( diffuseColor.rgb, wsDirtC, wsDirtA );
			// Dry dust on the tops: paler than the thrown dirt, an even film with a fine grain, more towards the back
			// of each panel's run (the bonnet's front edge stays the cleanest).
			float wsUp = smoothstep( 0.55, 0.9, wsCn.y );
			float wsFilm = wsUp * ( 0.65 + 0.35 * wsGrain ) * ( 0.35 + 0.65 * smoothstep( 0.9, -0.6, wsCp.z / wsCarBox.x ) ) * ( 0.7 + 0.3 * wsPatch );
			wsFilm *= 0.38 * smoothstep( 0.0, 0.6, wsLv );
			vec3 wsDustC = mix( wsCarDirt.rgb, vec3( dot( wsCarDirt.rgb, vec3( 0.3, 0.59, 0.11 ) ) ), 0.35 ) * 1.6;
			diffuseColor.rgb = mix( diffuseColor.rgb, wsDustC, wsFilm );
			wsDirtA = max( wsDirtA, wsFilm );
			roughnessFactor = mix( roughnessFactor, 0.9, wsDirtA );
			metalnessFactor *= 1.0 - wsDirtA;
		}
		#endif
		#ifdef RALLY_CAR_PAINT
		if ( wsCarWheel.w > 0.0 ) {
			// Not on an atlas' matte patch (plastic arch extensions: roughness 1).
			float wsW = wsCarWheel.w * ( 1.0 - smoothstep( 0.93, 0.98, roughnessFactor ) );
			// Front faces: the bumper and everything low, up high only the leading edge (bonnet nose, not the whole bonnet).
			float wsLead = smoothstep( wsCarBox.x - 0.5, wsCarBox.x - 0.2, wsCp.z );
			float wsFront = smoothstep( 0.25, 0.75, wsCn.z ) * smoothstep( wsCarWheel.x - 0.3, wsCarWheel.x + 0.4, wsCp.z ) * max( 1.0 - smoothstep( 0.3, 0.5, wsH ), 0.8 * wsLead );
			float wsSill = wsOuter * wsSideF * ( 1.0 - smoothstep( 0.22, 0.42, wsH ) );
			float wsNear = max( wsFan * wsOuter * wsSideF, wsLip );
			// Sandblasted gloss: front faces (most low down), sills, round and behind the wheels.
			wsDull = wsW * clamp( wsFront + 0.7 * wsSill + 0.8 * wsNear, 0.0, 1.0 );
			// Chips: the plane the face looks along, 1-2 mm specks and rarer 3-5 mm ones.
			vec3 wsAn = abs( wsCn );
			vec2 wsPl = wsAn.z > max( wsAn.x, wsAn.y ) ? wsCp.xy : ( wsAn.x > wsAn.y ? wsCp.zy : wsCp.xz );
			float wsChipD = wsW * clamp( wsFront * ( 0.4 + 0.6 * ( 1.0 - smoothstep( 0.1, 0.35, wsH ) ) ) + 0.3 * wsSill + 0.6 * wsNear * ( 1.0 - smoothstep( 0.3, 0.5, wsH ) ), 0.0, 1.0 );
			float wsBig = wsDirtSpots( wsPl * 70.0 + 11.0, 0.07 * wsChipD, 0.28, wsPx * 70.0 );
			wsChip = max( wsDirtSpots( wsPl * 190.0, 0.28 * wsChipD, 0.3, wsPx * 190.0 ), wsBig );
			wsChipCore = wsDirtSpots( wsPl * 70.0 + 11.0, 0.07 * wsChipD, 0.1, wsPx * 70.0 );
			// Scuffs: rubbed paint along the bumper corners (front and back) and round the arch lips.
			float wsCorner = smoothstep( 0.15, 0.55, wsAn.x ) * smoothstep( 0.15, 0.5, wsAn.z ) * ( 1.0 - smoothstep( 0.3, 0.5, wsH ) )
				* max( smoothstep( wsCarWheel.x + wsR * 0.8, wsCarWheel.x + wsR * 1.6, wsCp.z ), smoothstep( wsCarWheel.y - wsR * 0.8, wsCarWheel.y - wsR * 1.6, wsCp.z ) );
			float wsAlong = wsLip > 0.0 ? atan( wsWd.y, wsWd.x ) * wsR * 3.0 : wsCp.z * 1.5 + wsCp.x;
			float wsAcross = wsLip > 0.0 ? wsWr * 45.0 : wsCp.y * 45.0;
			float wsRub = smoothstep( 0.5, 0.8, wsDirtF( vec2( wsAlong, wsAcross ) ) );
			wsScuff = wsW * wsRub * max( wsCorner, wsLip ) * 0.8;
			// Under the dirt.
			float wsUnder = 1.0 - 0.85 * wsDirtA;
			wsChip *= wsUnder;
			wsChipCore *= wsUnder;
			wsScuff *= wsUnder;
			vec3 wsPrimer = mix( vec3( 0.36, 0.36, 0.34 ), vec3( 0.05, 0.05, 0.055 ), wsChipCore );
			diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.82 + vec3( 0.035 ), wsScuff );
			diffuseColor.rgb = mix( diffuseColor.rgb, wsPrimer, wsChip );
			roughnessFactor = max( roughnessFactor, 0.6 * max( wsChip, wsScuff ) );
			roughnessFactor = mix( roughnessFactor, max( roughnessFactor, 0.6 ), 0.5 * wsDull );
			metalnessFactor *= 1.0 - max( wsChip, wsScuff );
		}
		#endif
	}
	#endif
#endif
`;

/** After three filled the physical material: dirt, chips, scuffs and the sandblasted gloss take the clear coat. */
const CAR_DIRT_END = /* glsl */ `
#if defined( RALLY_CAR_DIRT ) && defined( USE_CLEARCOAT )
	material.clearcoat *= ( 1.0 - 0.9 * wsDirtA ) * ( 1.0 - wsChip ) * ( 1.0 - 0.8 * wsScuff ) * ( 1.0 - 0.4 * wsDull );
	material.clearcoatRoughness = mix( material.clearcoatRoughness, 0.42, wsDull );
	material.clearcoatRoughness = mix( material.clearcoatRoughness, 0.8, max( wsDirtA, wsScuff ) );
#endif
`;

/**
 * What rain does to a plant's colour (`plantSoak` in engine/gpu/wet.ts): little to a waxy green leaf; straw and dead
 * leaves go dark and dull brown. The ground's plants (`WS_PLANTS`, their share of it) soak like the plants standing on it.
 */
const PLANT_SOAK = /* glsl */ `
	#define WS_STRAW smoothstep( 0.9, 1.25, diffuseColor.r / max( diffuseColor.g, 1e-4 ) )
	#define WS_PLANT_SOAKED( w ) ( mix( diffuseColor.rgb, vec3( 1.12, 0.98, 0.8 ) * dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.5 * WS_STRAW * ( w ) ) * ( 1.0 - mix( 0.18, 0.55, WS_STRAW ) * ( w ) ) )
`;

const WET_PHYSICAL = /* glsl */ `
	${PLANT_SOAK}
	float wsWetAmt = wsWet.x;
	float wsPd = 0.0;
	float wsPdDeep = 0.0;
	float wsSheet = 0.0;
	vec3 wsPw = wsWorldPos( - vViewPosition );
	if ( wsWet.w > 0.5 ) wsWetAmt *= 1.0 - smoothstep( wsWet.z - 15.0, wsWet.z + 5.0, wsPw.y );
	if ( wsWetAmt > 0.0 && wsDryN > 0 ) wsWetAmt *= 1.0 - wsDryAt( wsPw );
	if ( wsWetAmt > 0.0 ) {
		#ifdef RALLY_WET
			float wsGloss = float( RALLY_WET );
		#else
			float wsGloss = 0.55;
		#endif
		vec3 wsUpV = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
		vec3 wsFaceN = nonPerturbedNormal;
		#ifdef RALLY_CAR_GLASS
			// (some models' windows face the cabin: the side towards the eye holds the drops)
			wsFaceN = faceforward( wsFaceN, - vViewPosition, wsFaceN );
		#endif
		float wsUp = smoothstep( 0.1, 0.85, dot( wsFaceN, wsUpV ) );
		// Rain soaks what it falls on within minutes: a road or a wall is as dark in light rain as in a downpour (plants are not).
		// (a fog only dampens)
		float wsRained = smoothstep( 0.25, 0.45, wsWetAmt );
		float wsSoaked = min( wsWetAmt * ( 1.0 + 0.35 * wsRained ), 1.0 );
		#ifdef RALLY_WET
			float wsW = wsSoaked * mix( 0.3, 1.0, wsUp );
		#else
			float wsW = wsWetAmt * mix( 0.3, 1.0, wsUp );
		#endif
		float wsPorous = smoothstep( 0.35, 0.9, roughnessFactor ) * ( 1.0 - metalnessFactor );
		#ifndef RALLY_FOLIAGE
			// Rain runs down a wall, a barrier or a trunk (\`wetRuns\` in engine/gpu/wet.ts).
			if ( wsPorous > 0.0 && wsUp < 1.0 ) wsW = max( wsW, mix( wsPorous * wsSoaked * wsRained * wsWetRuns( wsPw, ( vec4( wsFaceN, 0.0 ) * viewMatrix ).y, length( vViewPosition ) ), wsW, wsUp ) );
		#endif
		#if defined( RALLY_FOLIAGE ) && ! defined( WS_PLANTS )
			#define WS_PLANTS 1.0
		#endif
		#ifdef WS_PLANTS
			// (blades stand every way: no film lies over them)
			float wsPlants = clamp( WS_PLANTS, 0.0, 1.0 );
			diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 - 0.55 * wsPorous * wsW ), WS_PLANT_SOAKED( wsW ), wsPlants );
		#else
			float wsPlants = 0.0;
			diffuseColor.rgb *= 1.0 - 0.55 * wsPorous * wsW;
		#endif
		roughnessFactor = mix( roughnessFactor, min( roughnessFactor, mix( 0.6, wsGloss, wsUp ) ), wsW * ( 1.0 - 0.6 * wsPlants ) );
		wsSheet = ( 1.0 - wsGloss ) * 0.8 * wsW * wsUp * ( 1.0 - 0.8 * wsPlants );
		normal = normalize( mix( normal, wsFaceN, wsSheet ) );
		#ifdef RALLY_CAR_WET
			// Water beading on the paint (\`wetCar\`): domed drops 2-6 mm on a ~1.4 cm grid in the car's own space (they ride
			// with it), fewer on the flanks; each a tiny lens with a sharp highlight. (The runs down the sides: WebGPU only.)
			vec2 wsBp = ( wsUp > 0.5 ? wsObjPos.xz : vec2( wsObjPos.z + wsObjPos.x, wsObjPos.y ) ) * 70.0;
			vec2 wsBi = floor( wsBp );
			vec2 wsBf = wsBp - wsBi;
			vec3 wsBead = vec3( 0.0 );
			for ( int j = -1; j <= 1; j++ ) for ( int i = -1; i <= 1; i++ ) {
				vec2 o = vec2( float( i ), float( j ) );
				vec2 c = wsBi + o;
				float h1 = fract( sin( dot( c, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
				float h2 = fract( sin( dot( c, vec2( 269.5, 183.3 ) ) ) * 43758.5453 );
				float h3 = fract( h1 * 17.13 + h2 * 3.7 );
				// Under the wipers only the few drops landed since the last wipe; upright windows hold more than paint.
				#if defined( RALLY_CAR_GLASS ) && defined( RALLY_CAR_DIRT )
					if ( h3 > mix( 0.3, 0.5, wsUp ) * wsWetAmt * ( 1.0 - 0.8 * wsSwipe ) ) continue;
				#else
					if ( h3 > mix( 0.16, 0.5, wsUp ) * wsW ) continue;
				#endif
				vec2 d = o + 0.15 + 0.7 * vec2( h1, h2 ) - wsBf;
				float r = 0.14 + 0.42 * h3;
				float l = length( d ) / r;
				if ( l < 1.0 && l < 1.0 - wsBead.z ) wsBead = vec3( - d / r, 1.0 - l );
			}
			if ( wsBead.z > 0.0 ) {
				float wsDome = smoothstep( 0.0, 0.25, wsBead.z );
				vec3 wsTilt = wsUp > 0.5 ? wsObjX * wsBead.x + wsObjZ * wsBead.y : wsObjZ * wsBead.x;
				normal = normalize( mix( normal, normalize( wsFaceN + 0.32 * wsTilt ), wsDome ) );
				roughnessFactor = mix( roughnessFactor, 0.03, wsDome );
				// The sky caught in the top of each drop: a small bright point (drops read as water, not dirt).
				float wsGlint = smoothstep( 0.55, 0.85, wsBead.z ) * smoothstep( -0.2, 0.4, wsBead.y ) * ( 1.0 - smoothstep( 2.0, 6.0, length( vViewPosition ) ) );
				#ifdef USE_FOG
					totalEmissiveRadiance += ( wsHaze.w > 0.5 ? wsHaze.rgb * 1.6 : fogColor * 0.35 ) * 0.35 * wsGlint;
				#endif
				#ifdef RALLY_CAR_GLASS
					// On a see-through window a drop shows by its rim and its glint (the pane's own thin tint would hide both),
					// lit through by the sky: from inside the car too, never a black ring.
					float wsRing = wsDome * ( 1.0 - wsBead.z );
					diffuseColor.a = max( diffuseColor.a, max( 0.75 * wsGlint, 0.45 * wsRing ) );
					#ifdef USE_FOG
						totalEmissiveRadiance += ( wsHaze.w > 0.5 ? wsHaze.rgb : fogColor * 0.35 ) * 0.6 * wsRing;
					#endif
				#endif
			}
		#endif
		#if defined( RALLY_PUDDLES ) || defined( WS_LOW_WATER )
			// Standing water (puddles.ts, the physics' field): a damp rim, a thin film at the shore, a clear dark mirror in
			// the middle that the rain's rings run over. Over gravel the water is muddy: it keeps the ground's colour.
			#if defined( GR_HOLES )
				// (a surveyed gravel stage: the water stands in its own holes and hollows, gravel-road.ts)
				vec3 wsPv = wsPuddles > 0.5 ? grHoleWater( grHole.x, wsWetAmt ) : vec3( 0.0 );
				#define WS_LEVEL_WATER
			#elif defined( WS_LOW_WATER )
				// (the terrain: a surveyed stage's low spots on the grass shoulder, terrain-material.ts)
				vec3 wsPv = wsPuddles > 0.5 ? wsLowWater( wsPw.xz, wsWetAmt ) : vec3( 0.0 );
				#define WS_LEVEL_WATER
			#else
				// (a paved road's slope: water runs off it; gravel holds it in its holes)
				vec3 wsFw = ( vec4( wsFaceN, 0.0 ) * viewMatrix ).xyz;
				float wsSlope = wsGloss < 0.3 ? length( wsFw.xz ) / max( wsFw.y, 0.1 ) : 0.0;
				vec3 wsPv = wsPuddles > 0.5 ? wsPuddle( wsPw.xz, wsWetAmt, wsSlope ) : vec3( 0.0 );
			#endif
			wsPd = wsPv.x * wsUp;
			wsPdDeep = wsPv.y * wsUp;
			float wsRim = wsPv.z * wsUp;
			diffuseColor.rgb *= 1.0 - 0.22 * wsPorous * wsRim;
			roughnessFactor = mix( roughnessFactor, min( roughnessFactor, wsGloss + 0.1 ), wsRim * 0.7 );
			if ( wsPd > 0.0 ) {
				float wsRate = clamp( wsWet.y / 8.0, 0.0, 1.0 );
				diffuseColor.rgb *= 1.0 - ( 0.3 + 0.3 * wsPdDeep ) * wsPd;
				#ifdef WS_LEVEL_WATER
					// (a hole or a hollow in the dirt: brown, silty water you cannot see the bottom through when deep)
					diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.095, 0.07, 0.045 ), wsPd * ( 0.6 + 0.35 * wsPdDeep ) );
				#endif
				#ifdef WS_LEVEL_WATER
					// (silt in suspension and a skin of fines: a duller mirror than a puddle on tarmac)
					roughnessFactor = mix( roughnessFactor, mix( 0.16, 0.06, wsPdDeep ) + 0.05 * wsRate, wsPd );
				#else
					roughnessFactor = mix( roughnessFactor, mix( 0.2, 0.06, wsPdDeep ) + 0.05 * wsRate, wsPd );
				#endif
				vec3 wsFlat = nonPerturbedNormal;
				#ifdef WS_LEVEL_WATER
					// (water in a hole lies level, not along the road's fall)
					wsFlat = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
				#endif
				float wsNear = 1.0 - smoothstep( 8.0, 26.0, length( vViewPosition ) );
				if ( wsRate > 0.0 && wsNear > 0.0 ) {
					vec2 wsRip = wsRipples( wsPw.xz, wsTime, wsRate * 0.9 ) * ( 0.17 * wsNear * ( 0.35 + 0.65 * wsPdDeep ) );
					wsFlat += ( viewMatrix * vec4( wsRip.x, 0.0, wsRip.y, 0.0 ) ).xyz;
				}
				normal = normalize( mix( normal, wsFlat, wsPd ) );
			}
		#endif
	}
`;

/**
 * A puddle mirrors the sky (appended to `lights_fragment_end`): water's Fresnel reflection of the sky along the reflected
 * ray (the environment map alone is too dim on the ground for it). The sky is the fog colour at the horizon, darker
 * and darker overhead, and the forest edge below it dark; a ring in the water bends the ray, so the bright band
 * wobbles. Muddy water over gravel mirrors less, the thin shore film less than the deep middle.
 */
const PUDDLE_SKY = /* glsl */ `
	#if defined( RALLY_WET ) && NUM_SPOT_LIGHTS > 0
		// At night: a wet road throws the lamps' light on, away from the driver (\`lampBack\` in engine/gpu/lights.ts).
		if ( wsHaze.w < 0.5 ) reflectedLight.directDiffuse *= ( 1.0 - 0.55 * wsSheet ) * ( 1.0 - 0.7 * wsPd );
	#endif
	#if ( defined( RALLY_PUDDLES ) || defined( WS_LOW_WATER ) ) && defined( USE_FOG )
		if ( wsPd > 0.0 ) {
			vec3 wsUpS = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
			float wsCos = saturate( dot( geometryNormal, geometryViewDir ) );
			float wsF = 0.02 + 0.98 * pow( 1.0 - wsCos, 5.0 );
			float wsElev = max( dot( reflect( - geometryViewDir, geometryNormal ), wsUpS ), 0.0 );
			vec3 wsSky = ( wsHaze.w > 0.5 ? wsHaze.rgb * 1.6 : fogColor * 0.35 ) * mix( 1.0, 0.3, smoothstep( 0.05, 0.8, wsElev ) ) * mix( 0.45, 1.0, smoothstep( 0.02, 0.2, wsElev ) );
			#ifdef RALLY_WET
				float wsClear = 1.0 - 0.5 * smoothstep( 0.2, 0.4, float( RALLY_WET ) );
			#else
				float wsClear = 1.0;
			#endif
			float wsMirror = 0.4;
			#ifdef WS_LEVEL_WATER
				// (brown silty water in a hole or a hollow: looking down into it, little of the overcast's sheet, the brown water and
				// a hint of the bottom; towards grazing the full Fresnel mirror of the sky and the tree line comes back)
				float wsGraze = smoothstep( 0.5, 0.92, 1.0 - wsCos );
				reflectedLight.indirectDiffuse *= 1.0 - 0.5 * wsPd;
				// (the forest's edge in the mirror: a ragged line of dark crowns low over the horizon, gaps between the trunks)
				vec3 wsRw = ( vec4( reflect( - geometryViewDir, geometryNormal ), 0.0 ) * viewMatrix ).xyz;
				float wsAz = atan( wsRw.z, wsRw.x ) * 7.0;
				float wsAi = floor( wsAz );
				float wsAf = smoothstep( 0.0, 1.0, wsAz - wsAi );
				float wsTop = 0.1 + 0.24 * mix( fract( sin( wsAi * 127.1 ) * 43758.5453 ), fract( sin( ( wsAi + 1.0 ) * 127.1 ) * 43758.5453 ), wsAf );
				float wsTree = 1.0 - smoothstep( wsTop - 0.025, wsTop + 0.025, wsElev );
				float wsGap = smoothstep( 0.55, 0.85, fract( sin( floor( wsAz * 6.0 ) * 311.7 ) * 43758.5453 ) );
				wsSky *= mix( 1.0, mix( 0.12, 0.45, wsGap ), wsTree );
				// (the environment map has no trees: its bright overcast stays only where the mirror shows open sky, and looking
				// down into the water little of it at all)
				reflectedLight.indirectSpecular *= 1.0 - wsPd * mix( 0.75, 0.9 * wsTree * ( 1.0 - 0.4 * wsGap ), wsGraze );
				wsMirror = mix( 0.4, 0.9, wsGraze );
			#endif
			reflectedLight.indirectSpecular += wsSky * wsF * wsPd * mix( 0.3, 0.75, wsPdDeep ) * wsClear * wsMirror;
		}
	#endif
	#if defined( STANDARD ) && ( defined( RALLY_PUDDLES ) || defined( WS_LOW_WATER ) ) && ! defined( WS_LEVEL_WATER )
		// What stands round the car, in the puddles and smeared in the film on a wet road.
		#ifdef RALLY_WET
			float wsTreeK = max( wsPd, wsSheet * clamp( ( 0.4 - float( RALLY_WET ) ) / 0.2, 0.0, 1.0 ) * 0.7 );
		#else
			float wsTreeK = wsPd;
		#endif
		if ( wsTreeK > 0.04 && wsTreeTone.w > 0.0 ) {
			vec3 wsRt = ( vec4( reflect( - geometryViewDir, geometryNormal ), 0.0 ) * viewMatrix ).xyz;
			vec3 wsStand = mix( vec3( 1.0 ), wsTreeTone.rgb, wsTreesAt( wsRt, mix( 0.22, 0.06, wsPd ) ) );
			vec2 wsCarM = wsCarAt( wsPw, wsRt );
			wsStand = mix( wsStand, vec3( wsCarM.y ), wsCarM.x );
			reflectedLight.indirectSpecular *= mix( vec3( 1.0 ), wsStand, wsTreeTone.w * wsTreeK );
		}
		#if defined( RALLY_WET ) && ! defined( GR_LAYER )
			// The sun on wet asphalt (not gravel): the stones' wet tops glitter, the water between them lies every way; not one white sheet.
			if ( wsHaze.w > 0.5 && wsSheet > 0.0 ) {
				float wsGrit = smoothstep( 0.52, 0.8, wsVNoise( wsPw.xz * 95.0 ) );
				float wsGlit = mix( 0.06 + 0.9 * wsGrit, 0.22, smoothstep( 5.0, 22.0, length( vViewPosition ) ) );
				reflectedLight.directSpecular *= mix( 1.0, wsGlit, clamp( 1.3 * wsSheet, 0.0, 1.0 ) * ( 1.0 - wsPd ) );
			}
		#endif
	#endif
`;

/**
 * Wet foliage and other lambert materials: a little darker (prepended to `lights_lambert_fragment`). A vertex-lit
 * card soaks like the plants of the ground it stands on (a face up holds the most water, a card's back the thin film).
 */
const WET_LAMBERT = /* glsl */ `
	${PLANT_SOAK}
	#ifdef WS_CARD_LAMBERT
		float wsCardWet = wsWet.x * ( gl_FrontFacing ? 1.0 : 0.3 );
		vec3 wsCardPw = wsWorldPos( - vViewPosition );
		if ( wsWet.w > 0.5 ) wsCardWet *= 1.0 - smoothstep( wsWet.z - 15.0, wsWet.z + 5.0, wsCardPw.y );
		if ( wsCardWet > 0.0 && wsDryN > 0 ) wsCardWet *= 1.0 - wsDryAt( wsCardPw );
		diffuseColor.rgb = WS_PLANT_SOAKED( wsCardWet );
		// (the water film is smoother: it reflects more of the sky away)
		#undef WS_CARD_SKY
		#define WS_CARD_SKY ( 0.95 - 0.1 * wsCardWet )
	#else
		diffuseColor.rgb *= 1.0 - mix( 0.18, 0.36, WS_STRAW ) * wsWet.x;
	#endif
`;

/**
 * Forest floor (in `lights_fragment_end`, `lightsEnd`): under a closed canopy the crowns hide most of
 * the sky, so the ground there lives on the sun flecks the shadow maps let through (`GroundTint.shade` via `setGroundTint`, 0 = off).
 * Not on road paving that sets `RALLY_NO_FLOOR_SHADE` (a `noCanopyShade` map: no dark pools on the lanes).
 */
const CANOPY_FLOOR = /* glsl */ `
// The share of the crowns' cut the sky grid's probes make themselves (they are too far apart for one crown's shade).
#define SKY_GRID_FLOOR 0.85
#ifdef RALLY_GROUND
	#ifdef WS_CARD_LAMBERT
		reflectedLight.indirectDiffuse *= 1.0 - vWsCardAO * ( 1.0 - SKY_GRID_FLOOR * WS_SKY_GRID );
	#elif ! defined( RALLY_NO_FLOOR_SHADE )
	if ( wsCanopyAO > 0.0 ) {
		float wsUnder = wsCanopyAO * smoothstep( 0.05, 0.7, wsFloorCover( wsWorldPos( geometryPosition ).xz ) );
		reflectedLight.indirectDiffuse *= 1.0 - wsUnder * ( 1.0 - SKY_GRID_FLOOR * WS_SKY_GRID );
		reflectedLight.indirectSpecular *= 1.0 - wsUnder;
	}
	// Trunk feet: the trunk and the litter piled against it shut out the sky; the soil there stays damp (a little off
	// the sun's share too).
	if ( wsTrunkK > 0.0 ) {
		float wsTk = wsTrunkAt( wsWorldPos( geometryPosition ).xz );
		reflectedLight.indirectDiffuse *= 1.0 - wsTk;
		reflectedLight.indirectSpecular *= 1.0 - wsTk;
		reflectedLight.directDiffuse *= 1.0 - 0.6 * wsTk;
	}
	#endif
#endif
`;

let installed = false;
let basePhysical = '';
let baseLambert = '';
let baseLightsEnd = '';

/**
 * The wet shading goes into the shaders only on a wet stage: a dry one compiles without it (a weather is fixed for a
 * page, and the programs compile at the first render after `Environment` sets it).
 */
/**
 * A car body material that beads the rain (`RALLY_CAR_WET` in the wet shading): paint, plastics and glass. Call once per
 * material; a dry stage never compiles the beads (they sit inside the wet shading).
 */
export function wetCar(m: Material): void {
  if (m.defines?.RALLY_CAR_WET !== undefined) return;
  m.defines = { ...m.defines, RALLY_CAR_WET: '' };
  m.needsUpdate = true;
}

/**
 * A body material of the player's car that gets dirty (`CAR_DIRT`, `setCarDirt`): paint, plastics and trim; the
 * livery's paint (`userData.carPaint`) wears too (chips, scuffs, dulled gloss); `glass` gets the windows' dust film
 * instead of the body's dirt. Call once per material, before its first compile.
 */
export function dirtyCar(m: Material, glass = false): void {
  if (m.defines?.RALLY_CAR_DIRT !== undefined) return;
  m.defines = { ...m.defines, RALLY_CAR_DIRT: '' };
  if (m.userData.carPaint) m.defines.RALLY_CAR_PAINT = '';
  if (glass) m.defines.RALLY_CAR_GLASS = '';
  m.needsUpdate = true;
}

/**
 * How dirty the car is (0 = clean, 1 = caked), the dust's colour (linear), the body's world matrix (model space: y = 0
 * ground, +z forward), its half length, height and half width, and its front / rear axle z, wheel radius and paint wear
 * (0..1). Once per frame.
 */
export function setCarDirt(
  level: number,
  color: Color,
  body: Matrix4,
  box: Vector3,
  wheels: Vector4,
): void {
  const u = worldUniforms;
  u.wsCarWheel.value.copy(wheels);
  u.wsCarDirt.value.set(color.r, color.g, color.b, level);
  u.wsCarInv.value.copy(body).invert();
  u.wsCarBox.value.copy(box);
}

/** Where the car's wipers sweep (`CarModel.wiperSweeps`; none: the windscreen's generic arcs). Once per frame. */
export function setCarWipers(sweeps: readonly Matrix4[]): void {
  const u = worldUniforms.wsCarWipe.value;
  for (let i = 0; i < u.length; i++) {
    if (sweeps[i]) u[i].copy(sweeps[i]);
    else u[i].elements[3] = 0;
  }
}

function wetShading(on: boolean): void {
  const chunks = ShaderChunk as Record<string, string>;
  chunks.lights_physical_fragment =
    CAR_DIRT + (on ? WET_PHYSICAL : '') + basePhysical + CAR_DIRT_END;
  chunks.lights_lambert_fragment = (on ? WET_LAMBERT : '') + baseLambert;
  chunks.lights_fragment_end = lightsEnd(on);
}

/**
 * Ground: the sky light the terrain round it leaves in view (valleys, the foot of a slope; `setTerrainLight`). A
 * constant chunk so every rebuild of `lights_fragment_end` (`wetShading`, each `setWet`) keeps it.
 */
/** Under a tunnel roof (\`wsRoofAt\`): the sky light drops, on the car too (its paint and glass mirror no sky in a bore). */
const ROOF_SKY = /* glsl */ `
	if ( wsDryN > 0 ) {
		float wsRoof = wsRoofAt( wsWorldPos( geometryPosition ), 0.0 );
		reflectedLight.indirectDiffuse *= 1.0 - wsRoof;
		reflectedLight.indirectSpecular *= 1.0 - wsRoof;
	}
`;

const TERRAIN_SKY = /* glsl */ `
#if defined( RALLY_GROUND ) && defined( WS_CARD_LAMBERT )
	reflectedLight.indirectDiffuse *= mix( vWsCard.y, 1.0, WS_SKY_GRID );
#elif defined( RALLY_GROUND )
	if ( WS_SKY_GRID < 0.999 ) reflectedLight.indirectDiffuse *= mix( wsTerrainLight( wsWorldPos( geometryPosition ) ).y, 1.0, WS_SKY_GRID );
#endif
`;

/**
 * Daylight (the only look with a light probe, so the per-map look never compiles it): everything but the ground
 * (`TERRAIN_SKY`, `CANOPY_FLOOR`) takes the sky the terrain leaves in view and loses the share a stand of trees round it
 * shuts out: the canopy cover averaged over ~24 m (one fetch of mip 3 of the 3 m canopy texture), more off a face turned
 * sideways or down (a crown's flank, a trunk) than off one turned up. A lone tree stays in the open sky. Leaves (tree
 * sprites, impostors, the far forest: \`RALLY_LEAVES\`) see the sky past the other leaves of their crown: \`wsSkyVis.w\` of it.
 */
const SKY_VIS = /* glsl */ `
#if defined( USE_LIGHT_PROBES ) && ! defined( RALLY_GROUND )
	if ( wsSkyVis.x > 0.0 ) {
		float wsVis = 1.0;
		// (where the sky grid is fully on it has the hills and the woods round this, by direction)
		if ( WS_SKY_GRID < 0.999 ) {
			vec3 wsVp = wsWorldPos( geometryPosition );
			wsVis = wsTerrainLight( wsVp ).y;
			if ( wsCanopyMap.z > 0.0 ) {
				vec2 wsVu = ( wsVp.xz - wsCanopyMap.xy ) * wsCanopyMap.zw;
				if ( wsVu.x > 0.0 && wsVu.y > 0.0 && wsVu.x < 1.0 && wsVu.y < 1.0 ) {
					float wsStand = smoothstep( 0.15, 0.85, textureLod( wsCanopy, wsVu, 3.0 ).g );
					float wsUp = saturate( inverseTransformDirection( geometryNormal, viewMatrix ).y );
					wsVis *= 1.0 - wsStand * mix( wsSkyVis.y, wsSkyVis.z, wsUp );
				}
			}
			wsVis = mix( wsVis, 1.0, WS_SKY_GRID );
		}
		#if defined( TREE_SPRITE ) || defined( TREE_IMPOSTOR ) || defined( RALLY_LEAVES )
			wsVis *= wsSkyVis.w;
		#endif
		reflectedLight.indirectDiffuse *= wsVis;
	}
#endif
`;

/**
 * Ground occlusion (engine/ground-ao.ts): the sky light the things standing round a point shut out. The ground reads its
 * own texel; anything else the texel a little out from its face (its own footprint is "inside" the object), fading out
 * over its first 0.6 m above the ground. Sky light only (the sun has its shadow maps); reflections half.
 */
const GROUND_AO = /* glsl */ `
	if ( wsGroundAOMap.w != 0.0 ) {
		vec3 wsAp = wsWorldPos( geometryPosition );
		#ifdef RALLY_GROUND
			vec2 wsAq = wsAp.xz;
		#else
			vec2 wsAq = wsAp.xz + inverseTransformDirection( geometryNormal, viewMatrix ).xz * 0.25;
		#endif
		vec2 wsAu = ( wsAq - wsGroundAOMap.xy ) * wsGroundAOMap.z;
		vec2 wsAe = abs( wsAu * 2.0 - 1.0 );
		float wsAf = 1.0 - smoothstep( 0.75, 0.95, max( wsAe.x, wsAe.y ) );
		if ( wsAf > 0.0 ) {
			vec2 wsAt = texture2D( wsGroundAO, wsAu ).rg;
			#ifndef RALLY_GROUND
				wsAf *= 1.0 - smoothstep( 0.05, 0.6, wsAp.y - wsAt.y );
			#endif
			float wsAv = mix( 1.0, wsAt.r, abs( wsGroundAOMap.w ) * wsAf );
			reflectedLight.indirectDiffuse *= wsAv;
			reflectedLight.indirectSpecular *= mix( 1.0, wsAv, 0.5 );
			// \`?groundao=-1\`: the occlusion alone, grey.
			if ( wsGroundAOMap.w < 0.0 ) {
				reflectedLight.directDiffuse = vec3( 0.0 );
				reflectedLight.directSpecular = vec3( 0.0 );
				reflectedLight.indirectSpecular = vec3( 0.0 );
				reflectedLight.indirectDiffuse = vec3( 0.25 * wsAv );
			}
		}
	}
`;

/** three's own `lights_fragment_end` + the ground's sky terms (terrain, then the forest floor), the sky the stands shut out, a tunnel roof's dark + the wet puddles' sky. */
function lightsEnd(wet: boolean): string {
  return (
    baseLightsEnd +
    TERRAIN_SKY +
    CANOPY_FLOOR +
    SKY_VIS +
    GROUND_AO +
    ROOF_SKY +
    CAR_SURROUND_DIFFUSE +
    (wet ? PUDDLE_SKY : '')
  );
}

function install(): void {
  if (installed) return;
  installed = true;
  const chunks = ShaderChunk as Record<string, string>;
  chunks.fog_pars_vertex = FOG_PARS_VERTEX + SKY_GRID_PARS_VERTEX;
  chunks.fog_vertex = FOG_VERTEX + SKY_GRID_VERTEX;
  chunks.fog_pars_fragment = FOG_PARS_FRAGMENT;
  chunks.fog_fragment = FOG_FRAGMENT;
  chunks.tonemapping_fragment = HAZE_FRAGMENT + chunks.tonemapping_fragment;
  chunks.begin_vertex = BEGIN_VERTEX;
  // Dithered fade between detail levels (world/lod-fade.ts): materials with `defines.RALLY_LOD_FADE`. Appended to the
  // shared chunks for every program (not per material) so the fade copies of any material, and their shadow pass, get
  // it without a hook of their own; programs without the define compile it out.
  chunks.uv_pars_vertex = chunks.uv_pars_vertex + LOD_FADE_PARS_VERTEX;
  chunks.uv_pars_fragment = chunks.uv_pars_fragment + LOD_FADE_PARS_FRAGMENT;
  chunks.alphatest_fragment = chunks.alphatest_fragment + LOD_FADE_FRAGMENT;
  basePhysical = chunks.lights_physical_fragment;
  chunks.lights_physical_fragment = CAR_DIRT + basePhysical + CAR_DIRT_END;
  baseLambert = chunks.lights_lambert_fragment;
  baseLightsEnd = chunks.lights_fragment_end;
  chunks.beginnormal_vertex = chunks.beginnormal_vertex + FLAG_NORMAL;
  chunks.common = WORLD_SHADING_DECL + chunks.common;
  chunks.lights_pars_begin =
    chunks.lights_pars_begin + TREE_SHADOW_WP_DECL + LIGHTS_PARS;
  // Tree materials: their shadow lookup point (worldpos_vertex; sprites move it out of their own crown) for the far map.
  chunks.shadowmap_pars_vertex =
    chunks.shadowmap_pars_vertex + TREE_SHADOW_WP_DECL;
  chunks.shadowmap_vertex =
    chunks.shadowmap_vertex +
    /* glsl */ `
#ifdef WS_TREE_SHADOW_WP
	wsShadowWP = worldPosition.xyz;
#endif
`;
  // Directional light loop only (the point / spot loops call RE_Direct too).
  const lights = chunks.lights_fragment_begin;
  const info = 'getDirectionalLightInfo( directionalLight, directLight );';
  const at = lights.indexOf(info);
  const direct = at < 0 ? -1 : lights.indexOf('RE_Direct( directLight', at);
  if (direct < 0)
    throw new Error(
      'world-shading: ShaderChunk.lights_fragment_begin changed (three upgrade?)',
    );
  const lineEnd = lights.indexOf('\n', direct);
  const shadow = lights.indexOf(SUN_SHADOW, at);
  if (shadow < 0 || shadow > direct)
    throw new Error(
      'world-shading: the directional shadow term changed (three upgrade?)',
    );
  chunks.lights_fragment_begin =
    lights.slice(0, at + info.length) +
    SUN_TERMS +
    lights.slice(at + info.length, shadow) +
    `( wsSunVis = mix( wsFarV, ${SUN_SHADOW}, wsNearW ) )` +
    lights.slice(shadow + SUN_SHADOW.length, lineEnd) +
    FOLIAGE_TERM +
    lights.slice(lineEnd);
  // Car head lamps: a low beam's cut-off and foreground fall-off (`wsLowBeam`).
  const spotInfo =
    'getSpotLightInfo( spotLight, geometryPosition, directLight );';
  if (!chunks.lights_fragment_begin.includes(spotInfo))
    throw new Error(
      'world-shading: the spot light loop changed (three upgrade?)',
    );
  chunks.lights_fragment_begin = chunks.lights_fragment_begin.replace(
    spotInfo,
    `${spotInfo}
		wsLowBeam( spotLight, geometryPosition, directLight );
		#if defined( WS_LAMP_PLANT )
		if ( directLight.visible && spotLight.distance >= 20.0 ) {
			directLight.color *= wsLampPlant( directLight.direction, geometryViewDir );
			directLight.direction = geometryNormal;
		}
		#elif defined( WS_LAMP_RELIEF )
		if ( directLight.visible && spotLight.distance >= 20.0 ) directLight.direction = wsLampRelief( directLight.direction, geometryNormal, nonPerturbedNormal );
		#endif`,
  );
  // ... and a spot light that lights nothing here skips the BRDF.
  const spotAt = chunks.lights_fragment_begin.indexOf(spotInfo);
  const spotDirect = chunks.lights_fragment_begin.indexOf(
    'RE_Direct( directLight',
    spotAt,
  );
  if (spotDirect < 0)
    throw new Error(
      'world-shading: the spot light loop changed (three upgrade?)',
    );
  chunks.lights_fragment_begin =
    chunks.lights_fragment_begin.slice(0, spotDirect) +
    'if ( directLight.visible ) ' +
    chunks.lights_fragment_begin.slice(spotDirect);
  // The probe in place of three's probe grid lookup.
  chunks.lights_pars_begin =
    SH_IRRADIANCE + SKY_PROBE_PARS + chunks.lights_pars_begin;
  chunks.lightprobes_pars_fragment = '';
  const grid = /#if NUM_LIGHT_PROBE_GRIDS > 0\n[\s\S]*?\n\t#endif/;
  if (!grid.test(chunks.lights_fragment_begin))
    throw new Error('world-shading: the probe grid changed (three upgrade?)');
  chunks.lights_fragment_begin = chunks.lights_fragment_begin.replace(
    grid,
    '#ifdef USE_LIGHT_PROBES\n\t\tirradiance += wsProbeIrradiance( geometryNormal );\n\t#endif',
  );
  // Since r188 the ambient and hemisphere lights also reflect in physical materials: the env map already carries the
  // sky's reflections here, so that term is left out (the look, and its cost in every pixel).
  const fill =
    'vec3 radiance = getAmbientLightIrradiance( ambientLightColor ) * RECIPROCAL_PI;';
  if (!chunks.lights_pars_begin.includes(fill))
    throw new Error(
      'world-shading: getIndirectLightRadiance changed (three upgrade?)',
    );
  chunks.lights_pars_begin = chunks.lights_pars_begin.replace(
    /vec3 getIndirectLightRadiance\([^)]*\) \{[\s\S]*?\n\}/,
    'vec3 getIndirectLightRadiance( const in vec3 lookupVec, const in vec3 lookupNormal, const in float roughness ) {\n\treturn vec3( 0.0 );\n}',
  );
  chunks.lights_fragment_end = lightsEnd(false);
  // Car reflections: the specular env lookup at the material's own `envMapIntensity` (see `carEnv`).
  let ibl = chunks.envmap_physical_pars_fragment;
  // The sky's diffuse light at its own strength (`setEnvDiffuse`), the reflections below at the scene's.
  const irradiance = 'return PI * envMapColor.rgb * envMapIntensity;';
  if (!ibl.includes(irradiance))
    throw new Error('world-shading: getIBLIrradiance changed (three upgrade?)');
  ibl =
    'uniform float wsEnvCut;\n' +
    ibl.replace(
      irradiance,
      'return PI * envMapColor.rgb * envMapIntensity * ( 1.0 - wsEnvCut );',
    );
  const radiance = 'return envMapColor.rgb * envMapIntensity;';
  const rAt = ibl.indexOf(radiance, ibl.indexOf('getIBLRadiance'));
  if (rAt < 0)
    throw new Error(
      'world-shading: ShaderChunk.envmap_physical_pars_fragment changed (three upgrade?)',
    );
  chunks.envmap_physical_pars_fragment =
    '#ifdef RALLY_CAR_ENV\n\tuniform float wsEnvSpec;\n' +
    CAR_SURROUND_PARS +
    '#endif\n' +
    ibl.slice(0, rAt) +
    // The car's surroundings over the sky (engine/car-reflections.ts).
    '#ifdef RALLY_CAR_ENV\n\t\t\treturn wsSurroundEnv( envMapColor.rgb, reflectVec, roughness ) * envMapIntensity * wsEnvSpec;\n\t\t\t#endif\n\t\t\t' +
    ibl.slice(rAt);
  // Default hook for every material without its own: share the world uniforms.
  Material.prototype.onBeforeCompile = function (
    this: Material,
    shader: WebGLProgramParametersWithUniforms,
  ) {
    Object.assign(shader.uniforms, worldUniforms);
    if (this.userData.carEnv) {
      const mat = this as Material & { envMapIntensity?: number };
      shader.fragmentShader = '#define RALLY_CAR_ENV\n' + shader.fragmentShader;
      Object.assign(shader.uniforms, carSurroundUniforms);
      shader.uniforms.wsEnvSpec = {
        get value() {
          return (mat.envMapIntensity ?? 1) / carEnvRef;
        },
      };
    }
  };
  const key = Material.prototype.customProgramCacheKey;
  Material.prototype.customProgramCacheKey = function (this: Material) {
    return key.call(this) + (this.userData.carEnv ? '|carEnv' : '');
  };
}

/**
 * The scene env map intensity at which a car material reflects at its own `envMapIntensity`. three.js draws every
 * material without its own env map at `scene.environmentIntensity` (day 0.3). By day 0.6: a value of 1 reflects the
 * sky 1.67x the world's strength, a sheen like a car on the street, not a studio mirror (0.3 washed paint out to
 * white). With the sun low and at night it eases back to 0.3 (`setCarEnvSun`): with little direct light the sky
 * reflection is what shows a car's shape, and dark paint went flat black without it.
 */
const CAR_ENV_DAY = 0.6;
const CAR_ENV_LOW = 0.3;
let carEnvRef = CAR_ENV_DAY;

/** How strongly a `carEnv` material reflects, x the scene's env map (`install` spells it out: map fingerprints hash its text). */
export const carEnvStrength = (m: { envMapIntensity?: number }): number =>
  (m.envMapIntensity ?? 1) / carEnvRef;

/** Sun elevation (deg) and night flag of the environment -> the car reflection strength (`CAR_ENV_DAY`). */
export function setCarEnvSun(elevation: number, night: boolean): void {
  carEnvRef = night
    ? CAR_ENV_LOW
    : MathUtils.lerp(
        CAR_ENV_LOW,
        CAR_ENV_DAY,
        MathUtils.smoothstep(elevation, 3, 18),
      );
}

/**
 * Car materials: reflections (the specular env lookup) at their own `envMapIntensity`, scaled with the scene's env
 * intensity (night, studio), while the diffuse sky light stays the scene's like on every other surface. Flag set in
 * `userData` (survives `clone()`); needs a recompile, so call before the first draw or it sets `needsUpdate`.
 */
export function carEnv(material: Material): void {
  if (material.userData.carEnv) return;
  material.userData.carEnv = true;
  material.needsUpdate = true;
}

install();
