import {
  Color,
  MathUtils,
  type Mesh,
  type Object3D,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
  type Matrix4,
} from 'three';
import { urlParam } from '../engine/url-param';
import { drawnBy, StatsOverlay } from '../../../shared/stats-overlay';
import { seconds, track, type EventParams } from '../../../shared/analytics';
import gameManifest from '../game.json';
import { CarModel } from '../cars/shared/car-model';
import { CrowdSound } from '../world/crowd-sound';
import type { SceneSound } from './scene-audio';
import type { SoundEvents } from './event-audio';
import { CARS, getCar } from '../cars';
import { rallyName } from '../cars/shared/rally-badge';
import type { CarDef } from '../cars/shared/types';
import { DAY_LIGHT, Environment } from '../engine/environment';
import { LIGHTS_MIN_NEED } from '../engine/night';
import { setHeadBeam, setLampGlow } from '../engine/night-glow';
import { LampPools } from '../world/lamp-pools';
import { setStructureNight } from '../world/v2/mesh';
import {
  createPostFx,
  type PhotoLens,
  type PostEffects,
  postFxFromUrl,
} from '../engine/post-fx';
import { SunGlare } from '../engine/sun-glare';
import type { QualitySettings } from '../engine/quality';
import { realFx } from '../engine/real-fx';
import { glOf, gpuBackend, isGpu, maxAnisotropy } from '../engine/gpu/switch';
import {
  bakeCropCards,
  setCropAntialias,
  setCropPrepass,
} from '../engine/crops';
import { plantSheetsReady } from '../engine/grass';
import { setVineAntialias } from '../engine/vines';
import {
  bindCameraAspect,
  createRenderer,
  fixRenderSize,
  onContextLoss,
} from '../engine/renderer';
import { plainDepthMaterial } from '../engine/materials';
import { sliceBudget } from '../engine/slices';
import { setClockTime } from '../engine/stage-sign-textures';
import {
  holdWorldClock,
  runWorldClock,
  stepWorldClock,
} from '../engine/world-clock';
import { setTextureAnisotropy } from '../engine/textures';
import { SURFACES, type SurfaceId } from '../physics/surfaces';
import { applySetup } from '../physics/car-setup';
import { applyGearing, hasGearings } from '../physics/gearing';
import { carGripRating } from '../physics/car-tyres';
import { brakeLevel } from '../physics/brakes';
import { TYRES, wetTyre, type TyreId } from '../physics/tyres';
import type { GearingId, SetupId } from '../physics/types';
import { PHYSICS_HZ, Vehicle } from '../physics/vehicle';
import { isTestCar, isTestStage, TEST_NOTE } from '../release';
import { Breakables, breakableOf } from '../world/breakables';
import { moveBoard } from '../world/stage-sign-mesh';
import { PeopleAnimator } from '../world/people-anim';
import { FarRoads } from '../world/far-roads';
import { DistanceCull } from '../world/distance-cull';
import {
  freesArrays,
  setFreeArrays,
  uploadShapes,
} from '../engine/free-arrays';
import { shrinkVertices } from '../engine/small-vertices';
import { setSmallPictures } from '../engine/small-pictures';
import { FrameLimit } from '../engine/frame-limit';
import {
  batchRoad,
  releaseStaticRoad,
  skipIdleBatches,
} from '../world/static-batch';
import { prefetchTextures, rememberTextures } from '../engine/texture-prefetch';
import { isTouchDevice } from './touch-controls';
import { warmLevels } from '../world/people-warm';
import { assetIds, InstanceStreamer } from '../world/instance-streamer';
import { createTrees, type Trees } from '../trees/draw';
import { TreeLibrary } from '../trees/load';
import { treeUniforms } from '../trees/materials';
import { TreeStatsOverlay } from '../trees/overlay';
import { PerfPanel } from './perf-panel';
import {
  benchPath,
  checkBudget,
  compareReports,
  gpuName,
  summarize,
  waitForGpu,
  writeReport,
  type BenchRun,
  type SpikeFrame,
  type TreeBenchReport,
} from './tree-bench';
import { buildRoadMeshSliced, type NetFromWorker } from '../world/road-mesh';
import { landmarksOf } from '../world/landmarks';
import { SkyGrid } from '../world/sky-grid';
import { TerrainJobs, type TerrainScope } from '../world/terrain-jobs';
import { chunksRound, PlacedChunks } from '../world/placed-chunks';
import { TerrainRenderer } from '../world/terrain-renderer';
import { setTerrainDetail, setTerrainRelief } from '../world/terrain-material';
import type { GpuGrass } from '../engine/gpu/grass';
import { GrassField } from '../world/gpu-grass-field';
import { setGpuGrass, type ScatterInstance } from '../world/scatter';
import { shaderGrass } from '../world/shader-grass';
import { CanopyShadows } from '../world/canopy-shadows';
import { TrunkShade } from '../world/trunk-shade';
import { CarSurround } from '../world/car-surround';
import { canopyTone, FarForest, forestColor } from '../world/far-forest';
import { FarShadow } from '../world/far-shadow';
import { TerrainLight } from '../world/terrain-light';
import { Horizon } from '../world/horizon';
import {
  DRY_ZONES,
  setCanopyLocalMap,
  setCanopyGaps,
  setCanopyShadows,
  setTrunkShade,
  setTrunkShadeMap,
  setDryZones,
  sunGapAt,
  setForest,
  setCarDirt,
  setCarWipers,
  setNearShadowFade,
  enableSkyGrid,
  setTerrainLight,
  type DryZone,
  rainHits,
  worldUniforms,
} from '../engine/world-shading';
import { World } from '../world/world';
import {
  GenCache,
  globalGenCache,
  setGenCacheEnabled,
} from '../world/gen-cache';
import { CarAudio } from './audio';
import { CarCrew } from './car-crew';
import { Autopilot, finishStopControls } from './autopilot';
import { ContactShadow } from './contact-shadow';
import { GROUND_AO_STRENGTH, GroundAO } from '../engine/ground-ao';
import {
  carLights,
  Headlights,
  headlightMount,
  TailLight,
  tailLightMount,
} from './headlights';
import { CameraRig } from './camera-rig';
import { createParticles, type Particles } from './dust';
import { emitSandBurst, emitSandKick } from './sand-burst';
import { GravelStones } from './gravel-stones';
import { nearestZones, Rain, RAIN_DROPS, roofZones } from './rain';
import { LampReflections } from './lamp-reflections';
import { CROWN_DRY, sprayShare, weatherLook, weatherParam } from '../weather';
import { TyreDust } from './tyre-dust';
import { WiperMotor } from '../cars/shared/wipers';
import { TyreMarks } from './tyre-marks';
import { Hud } from './hud';
import { InputController, type InputAction } from './input';
import { PAD_STEER_LABELS } from './pad-steering';
import { AutoScale, keepAuto, lastAuto, msFromGap, RELIEF } from './auto-scale';
import {
  BLOOM_MIX,
  MOTION_SHUTTER,
  OBJECT_DISTANCE,
  FRAME_LIMIT,
  RENDER_SCALE,
  type RallySettings,
  saveSettings,
} from './settings';
import {
  bestKey,
  formatDelta,
  loadTimes,
  recordTime,
  type RunRecord,
  formatTime,
  PENALTY_CUT,
  PENALTY_MISSED_GATE,
  PENALTY_RESET,
  PENALTY_RESET_FLIPPED,
  FLIPPED_UP_Y,
  StageTimer,
  type StageEvent,
  carTimesVersion,
  timesVersion,
} from './stage';
import { infoOf, stageInfo } from '../maps';
import { seasonMonth, stageSeason } from '../maps/shared/climate';
import { roadsNear } from '../maps/shared/near-roads';
import { mapInSeason } from '../maps/shared/season-map';
import { stageClimate } from '../maps/shared/day-temperature';
import { seasonParam, type Season } from '../season';
import { slotFor } from './time-of-day';
import type { MapDef, StageDef } from '../maps/shared/types';
import { trackTemp } from '../physics/tyre-temp';
import type { TyreGaugeState } from './tyre-gauge';
import { ForceLines, Telemetry } from './telemetry';
import { encodeReplay } from './replay/codec';
import {
  DEFAULT_STRIDE,
  REPLAY_FORMAT,
  type ReplayHeader,
} from './replay/format';
import { ReplayRecorder } from './replay/recorder';
import { ReplaySession, tvCamerasFor } from './replay/session';
import { REPLAYS_ENABLED, saveReplay } from './replay/store';
import { ReplayConsole } from './replay/debug-export';
import {
  EXPORT_FPS,
  type ExportSize,
  type ExportStatus,
  type ExportWriter,
} from './replay/export';
import { AudioTape, renderAudioTape } from './replay/audio-tape';
import { PhotoMode } from './photo/photo-mode';
import { paramNumber } from '../../../shared/url-params';

export interface GameOptions {
  /** The full map (`loadStage`, maps/index.ts: the baked data is loaded on demand). */
  map: MapDef;
  /** The stage driven on it (default: the map's first). */
  stage?: StageDef;
  carId: string;
  /** Livery number (cars/shared/livery.ts). */
  livery: number;
  /** Fitted tyre compound (the stage's recommended one unless the player picked another). */
  tyre: TyreId;
  /** Suspension set-up preset of the car (the recommended one for the tyre unless the player picked another). */
  setup: SetupId;
  /** Gearing preset (physics/gearing.ts); cars with fixed gearing ignore it. */
  gearing: GearingId;
  /** "start" | flat-area name (e.g. "pad") | metres along the road. */
  spawn: string;
  quality: QualitySettings;
  /** Player options (volume, gearbox, assists, camera). */
  settings: RallySettings;
}

const STEP = 1 / PHYSICS_HZ;
/** The sun's shadow map cross-fades into the far one over this band (m, `placeShadows`). */
const NEAR_FADE = 30;
/** The far shadow map is read from this far (m) before the sun's starts fading: both are there over the band. */
const SHADOW_OVERLAP = 35;
/** Trees farther than this from the stage road (m) are only ever impostors (trees/draw.ts `fakeFrom`). */
const FAKE_TREES_FROM = 250;
/** Free drive builds the side roads that did not load with the stage when the camera is this close (m). */
const FAR_ROADS_FREE = 1200;
/** A gantry clock is redrawn only while the camera is this close to it (m): each redraw uploads a texture. */
const CLOCK_NEAR = 400;

/** Terrain LOD bands at lodScale 1 (m): 1 m grid / 2 m / 4 m / 8 m beyond. */
const TERRAIN_LODS = [160, 520, 1100];
/** The load goes on once the ground is there this far out (m), with the low-detail ground under what is still to come. */
const OPEN_GROUND = 420;
/** Extra half-angle (rad) around the camera view for scatter view culling (`InstanceStreamer.setView`). */
const VIEW_MARGIN = (25 * Math.PI) / 180;
/** Liveries, shirts and models that load mid-stage take this much of a frame (ms, engine/slices.ts). */
const DRIVE_SLICE_MS = 2;
const MAX_STEPS = 10;
/**
 * Longest frame the game simulates (s): what MAX_STEPS physics steps cover. A slower frame (a hitch) runs in slow
 * motion as a whole, so the camera, effects and audio never get ahead of the car (the car seemed to jump back).
 */
const MAX_FRAME = MAX_STEPS * STEP;

/**
 * Owns everything in a play session. Frame order:
 *   input -> fixed-step physics + stage timing -> interpolate car model ->
 *   camera -> streaming (terrain / scatter) -> effects / audio / HUD -> render
 */
/** Render scale as a viewport of the post target while effects draw into it, not a canvas resize; `?scalevp=0`: never. */
const SCALE_VIEWPORT =
  typeof location === 'undefined' ||
  new URLSearchParams(location.search).get('scalevp') !== '0';
/** Road network maps: the baked terrain light leaves out hills nearer than this (m; world/terrain-light.ts). */
const TERRAIN_LIGHT_SKIP_NEAR = 150;
/** The baked terrain light fades in by this much a frame once done (~1.5 s at 60 fps; world/terrain-light.ts). */
const TERRAIN_LIGHT_FADE = 1 / 90;
/** Sun glare (medium and high); `?glare=0` to compare without. */
const GLARE =
  typeof location === 'undefined' ||
  new URLSearchParams(location.search).get('glare') !== '0';
/**
 * Daylight: the exposure opens up under trees only while the camera is among them; above the crowns (a free or photo
 * camera high over a forest) the lift fades out between these heights above the ground (m).
 */
const UNDER_TREES_HEIGHT: [number, number] = [25, 45];
/** Road spray on hard ground (lit like the dust). */
const SPRAY_COLOR = 0xd4d9de;
/** Take photo renders its frame with this long edge (px; 4K UHD), at most PHOTO_MAX_UPSCALE x the screen's resolution. */
const PHOTO_LONG_EDGE = 3840;
const PHOTO_MAX_UPSCALE = 3;
/**
 * Motion blur images across the shutter: enough that the fastest thing in view (a wheel's rim) moves about a pixel
 * from one image to the next, or its fine detail (spokes, the sidewall print) shows as separate copies. `perFrame`
 * are drawn each frame, so the picture gets smoother over the next frames (`PostFx.render`).
 */
const PHOTO_BLUR = {
  /** While framing the shot. */
  preview: { stepPx: 1, max: 512, perFrame: 16 },
  /** Take photo (up to 4K). */
  picture: { stepPx: 1.25, max: 768, perFrame: 8 },
  min: 8,
};
/**
 * Replay export: seconds of run-up before the section; frames held still before it while the streaming catches up
 * (until this many quiet frames in a row, at most the cap).
 */
const EXPORT_RUN_UP = 1.5;
const EXPORT_SETTLE_QUIET = 8;
const EXPORT_SETTLE_MAX = 600;
/**
 * The wipers: a wipe now and then above this much dust raised (loose-ground m/s, `TyreDust.dusting`), fast past this
 * rain (mm/h: light rain ~2, heavy ~8).
 */
const DUSTY = 4;
const RAIN_FAST_WIPE = 5;
/**
 * The sky light by place (world/sky-grid.ts): not on low (phones), nor on a GPU with the fewest varyings WebGL 2 allows
 * (15: the grid's two more do not fit); `?skygrid=off` to compare.
 */
const skyGridOn = (q: QualitySettings, r: WebGLRenderer): boolean => {
  if (q.name === 'low' || urlParam('skygrid') === 'off') return false;
  if (isGpu(r)) return true;
  const gl = r.getContext();
  return gl.getParameter(gl.MAX_VARYING_VECTORS) > 15;
};

/** The replay keeps recording this long after the finish line (s): the car braking to a stop on the run-off. */
const REPLAY_TAIL = 6;
/** After the finish: the crew switches the engine off once the car has stood still this long (s). */
const ENGINE_OFF_DELAY = 1;

export class RallyGame {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(62, 1, 0.1, 3000);
  readonly renderer: WebGLRenderer;
  readonly world: World;
  readonly car: CarDef;
  vehicle!: Vehicle;
  model!: CarModel;
  env!: Environment;
  terrain!: TerrainRenderer;
  /** Terrain samples built in a worker (its own World of the stage, built while this load runs). */
  private terrainJobs?: TerrainJobs;
  /** What stands on the map's chunks, placed by workers (null on phones: a World more in memory while it loads). */
  private placed: PlacedChunks | null = null;
  /** The roads the stage loads with, made in the terrain worker from the start of the load. */
  private roadNetwork?: NetFromWorker;
  /** WebGPU: the grass, placed and culled on the GPU (engine/gpu/grass.ts). */
  grass?: GpuGrass;
  /** The far shadow map past the sun's (world/far-shadow.ts); null on quality presets without one. */
  far: FarShadow | null = null;
  /** Hides road-group meshes beyond the terrain view distance (world/distance-cull.ts). */
  roadCull!: DistanceCull;
  private farRoads!: FarRoads;
  contactShadow!: ContactShadow;
  /** Medium / High: the sky light shut out round what stands on the ground (engine/ground-ao.ts). */
  groundAO?: GroundAO;
  /** Night only (`env.night`): the car's lights. */
  private headlights?: Headlights;
  private tailLight?: TailLight;
  /** Lights on: where the dust's red tint comes from (car space), the model's own tail lamps once known (`onTaillamps`). */
  private tailTintAt?: { x: number; y: number; z: number };
  /** Lit lamps mirrored in a wet road (lamp-reflections.ts). */
  private lampReflections?: LampReflections;
  /** Rain drops on the lens (the perf panel's switch). */
  lensDrops = true;
  /** High quality at night / dusk: glow around lamps and reflectors. */
  /** High quality post effects (bloom, AO); `__rally.post.set({ ... })` from the console. */
  post?: PostEffects;
  /** Glare towards the sun (medium and high, by day); `__rally.glare.enabled = false` from the console. */
  glare?: SunGlare;
  private readonly lampColor = new Color();
  private lampPos = new Vector3();
  private lampDir = new Vector3();
  private lampUp = new Vector3();
  private readonly tailColor = new Color();
  private readonly tailPos = new Vector3();
  streamer!: InstanceStreamer;
  /** Season of the stage: its own, or `?season=spring|summer|autumn` (leaf colours, ground, temperatures). */
  readonly season: Season;
  /** L-system trees (trees/): their variants and the renderer drawing them. */
  treeLibrary!: TreeLibrary;
  trees!: Trees;
  private treeStats!: TreeStatsOverlay;
  /** Stage load time (init), ms. */
  loadMs = 0;
  /** Marker posts the car knocks over (drawn by the streamer). */
  breakables!: Breakables;
  /** Fans, marshals and photographers turning to follow the car. */
  people!: PeopleAnimator;
  stage!: StageTimer;
  readonly input = new InputController();
  rig!: CameraRig;
  hud!: Hud;
  dust!: Particles;
  /** Ruts / skid marks behind the wheels. */
  tyreMarks!: TyreMarks;
  /** Dust building up on the tyres over the run. */
  readonly tyreDust = new TyreDust();
  /** The car's wipers: a wipe now and then while it raises dust, steadily in the rain (cars/shared/wipers.ts). */
  readonly wipers = new WiperMotor();
  /** Small dark stones flung from loose surfaces (bounce on the terrain). */
  gravel!: GravelStones;
  /** Big faint dust that hangs over the road for a while (medium / high quality). */
  haze?: Particles;
  /** Water thrown up by the wheels in fords and canals. */
  splash!: Particles;
  /** Falling rain around the camera (rain weathers only, `weather.ts`). */
  rain?: Rain;
  private gravelAcc = [0, 0, 0, 0];
  private splashAcc = [0, 0, 0, 0];
  private sprayAcc = [0, 0, 0, 0];
  private veilAcc = 0;
  private camWas = new Vector3();
  private camSpeed = new Vector3();
  private rainHitAcc = 0;
  private roofs: DryZone[] = [];
  private nearRoofs: DryZone[] = [];
  private roofAt = new Vector2(Infinity, Infinity);
  private sprayColor = new Color();
  private sprayPos = new Vector3();
  /** Far tree shadows, filled in as the streamer generates scatter (world/canopy-shadows.ts). */
  private canopy!: CanopyShadows;
  /** Trunk feet around the camera (world/trunk-shade.ts; `environment.trunkShade`), null = off. */
  private trunks: TrunkShade | null = null;
  /** The canopy shell and far trees (world/far-forest.ts); the perf panel moves their forest distance. */
  farForest!: FarForest;
  /** What the car reflects besides the sky: trees, far forest, terrain round it (world/car-surround.ts). */
  private surround?: CarSurround;
  /** The spectators round the camera, for the sound (world/crowd-sound.ts). */
  private crowd?: CrowdSound;
  private readonly camRight = new Vector3();
  /** Hill shadows past the shadow maps and sky light in valleys, baked in the background (world/terrain-light.ts). */
  private terrainLight?: TerrainLight;
  /** The sky light by place (medium and high; `?skygrid=off`). */
  private skyGrid?: SkyGrid;
  private hazeAcc = 0;
  private crew?: CarCrew;
  private readonly dirtBox = new Vector3();
  private readonly dirtWheel = new Vector4();
  audio: CarAudio;
  /** The run's weather as the sound was built for it (a replay export builds the same synth again). */
  private readonly soundWeather: { rain: number; wet: number };
  telemetry!: Telemetry;
  forceLines = new ForceLines();
  stats: StatsOverlay;
  paused = false;
  /** Load phase durations (ms), filled by init(). */
  loadTimings: Record<string, number> = {};
  /** What this load read from / wrote to the disk cache of generated data (world/gen-cache.ts). */
  readonly genCache: GenCache;
  /** Both disk caches' numbers (console: `__rally.genCacheStats`). */
  get genCacheStats(): Record<string, unknown> {
    return { stage: this.genCache.stats, global: globalGenCache().stats };
  }
  /** F8: road-following AI drives (soak tests, screenshots). */
  autopilot?: Autopilot;
  /** Debug: the perf panel (` key / `?perf=1`, game/perf-panel.ts) while it exists. */
  perf?: PerfPanel;
  /** Scene parts the perf panel switches. */
  roadGroup?: Object3D;
  horizonGroup?: Object3D;
  private horizon?: Horizon;
  /** Called on pause / finish so the page can show menus. */
  onPauseChange?: (paused: boolean) => void;
  onFinish?: (
    time: number,
    delta: number | undefined,
    run: RunRecord,
    leaderboard: RunRecord[],
  ) => void;

  private acc = 0;
  private last = 0;
  private running = false;
  private renderPos = new Vector3();
  /** Banks / walls beside the car for the audio's early reflections (probeSoundWalls), probed a few times a second. */
  private readonly soundWalls = { left: Infinity, right: Infinity };
  private soundWallsAt = 0;
  private readonly soundSide = new Vector3();
  private renderFwd = new Vector3();
  private renderUp = new Vector3();
  private camDir = new Vector3();
  private emitAcc = [0, 0, 0, 0];
  private dustColor = new Color();
  private gravelColor = new Color();
  private splashColor = new Color('#d6dedb');
  private puddleColor = new Color();
  private lastCount = -1;
  /** For the sound since its last frame: what happened, the hardest hit of the physics steps. */
  private soundEvents: SoundEvents = {};
  private impact = 0;
  private finishPilot?: Autopilot;
  /** How long the car has stood still after the finish (s). */
  private stoppedFor = 0;
  private lastFov = 0;
  private freeDrive: boolean;
  /** Records every run (game/replay/recorder.ts): the replay and the physics trace. */
  readonly recorder = new ReplayRecorder(
    PHYSICS_HZ,
    DEFAULT_STRIDE,
    REPLAYS_ENABLED,
  );
  /** The replay being watched (the car is posed from it; the physics does not step). */
  watching?: ReplaySession;
  /** Console / debug API (`__rally.replay`, game/replay/debug-export.ts). */
  readonly replay = new ReplayConsole(this);
  /** The finished run's replay file (encoded REPLAY_TAIL s after the finish). */
  lastReplay?: Promise<Uint8Array>;
  private replayHeader?: ReplayHeader;
  private finishedAtFrame = -1;
  /** Photo mode (game/photo/): open over the pause menu or a replay; the game stands still. */
  photo?: PhotoMode;
  /** Photo mode's post pass on a page without the High effects (made on open, gone on close). */
  private photoPost?: PostEffects;
  /** Render scale before photo mode (it draws at full resolution). */
  private photoScale = 1;
  /** A picture asked for: taken right after the next frame's render. */
  private photoShot?: (b: Blob | null) => void;
  /** Pixel ratio to put back after a picture's high resolution frame (0 = none pending). */
  private photoRatio = 0;
  /** Size of the last picture (px). */
  photoSize = { width: 0, height: 0 };
  /** How much of the picture being taken is drawn, 0..1 (motion blur takes several frames; photo-ui.ts shows it). */
  photoProgress = 0;
  /** The lens of the picture being drawn (held with the camera until all its images are in). */
  private photoLens?: PhotoLens;
  /** What the motion blur's images so far were drawn with (camera, shutter); a change starts them over. */
  private readonly photoView: number[] = [];
  /**
   * The WebGL context was lost (`lost`: the game has stopped) and is back (`restore`): the page reloads the stage
   * (engine/renderer.ts `onContextLoss`).
   */
  onContextLoss?: (phase: 'lost' | 'restore') => void;
  /** Called when a replay opens / closes (the page swaps its overlays). */
  onReplayChange?: (on: boolean) => void;
  /** Called when the finished run's replay is encoded (and saved, ranked runs). */
  onReplayReady?: (file: Uint8Array, saved: boolean) => void;

  constructor(
    private container: HTMLElement,
    readonly opts: GameOptions,
  ) {
    const low = opts.quality.name === 'low';
    setFreeArrays(!gpuBackend() && (low || isTouchDevice()));
    setSmallPictures(!gpuBackend() && low);
    this.renderer = createRenderer(container, opts.quality);
    if (skyGridOn(opts.quality, this.renderer)) {
      enableSkyGrid();
      // three counts a vertex shader's textures against the fragment shader's limit: leave room for the grid's one.
      if (!isGpu(this.renderer)) this.renderer.capabilities.maxTextures++;
    }
    setCropAntialias(opts.quality.antialias);
    setVineAntialias(opts.quality.antialias);
    void bakeCropCards(this.renderer);
    setTextureAnisotropy(Math.min(8, maxAnisotropy(this.renderer)));
    bindCameraAspect(this.renderer, this.camera);
    onContextLoss(
      this.renderer,
      () => {
        this.stop();
        this.onContextLoss?.('lost');
      },
      () => this.onContextLoss?.('restore'),
    );
    const stage = opts.stage ?? opts.map.stages[0];
    this.season = seasonParam(
      urlParam('season'),
      stageSeason({ season: stage.season, environment: opts.map.environment }),
    );
    // Any spawn other than the stage start (pad, ?spawn=<metres>) is free drive: no clock, no splits, no thinned woods.
    this.freeDrive = opts.spawn !== 'start';
    const gpuGrass = !!gpuBackend()?.canCompute(this.renderer);
    setGpuGrass(gpuGrass);
    // (before this page's own world: the worker builds its one meanwhile, then the roads the stage loads with)
    const scope: TerrainScope = {
      map: opts.map.id,
      stage: stage.id,
      season: this.season,
      gpuGrass,
      shaderGrass: shaderGrass(),
      roadsWithin: this.freeDrive ? undefined : opts.quality.roadsWithin,
    };
    this.terrainJobs = new TerrainJobs(scope);
    if (opts.map.network)
      this.roadNetwork = {
        network: this.terrainJobs.network(),
        landmarks: landmarksOf(opts.map).some((l) => l.inWorker)
          ? this.terrainJobs.landmarks()
          : undefined,
      };
    // (the crowd dresses for the hour and weather of the run)
    this.world = new World(
      roadsNear(mapInSeason(opts.map, this.season), scope.roadsWithin),
      stage,
      !this.freeDrive,
      {
        hour: paramNumber(
          urlParam('tod'),
          0,
          24,
          opts.map.environment.timeOfDay,
        ),
        weather: weatherParam(urlParam('weather')),
        season: this.season,
      },
    );
    // (once the network is there: before, a second worker takes the processor from what the page waits for)
    void Promise.resolve(this.roadNetwork?.network).then(() => {
      if (isTouchDevice()) return;
      this.placed = new PlacedChunks({ ...scope, everyTree: this.freeDrive });
      const { scatter } = this.world;
      const { x, z } = this.world.spawn(opts.spawn).position;
      this.placed.load(
        chunksRound(
          x,
          z,
          opts.quality.viewDistance,
          scatter.chunkSize,
          this.world.map.bounds,
        ),
      );
      scatter.placed = this.placed;
    });
    // The stage's generated chunks from an earlier visit of this build: read while the load's first phases run. Free
    // drive where the woods are thinned generates its scatter (it keeps every tree; the cached chunks are thinned).
    setGenCacheEnabled(opts.settings.stageCache);
    // (WebGL's grass cards are part of the scattered chunks; nothing grows on the roads there are)
    this.genCache = new GenCache(
      `${opts.map.id}|${this.world.stageDef.id}|${this.season}${shaderGrass() ? '' : '|cards'}${this.world.map.network?.within ? `|near${opts.quality.roadsWithin}` : ''}`,
    );
    this.world.heightfield.cache = this.genCache;
    if (!(this.freeDrive && this.world.scatter.marksDeep))
      this.world.scatter.cache = this.genCache;
    this.car = getCar(opts.carId);
    const look = weatherLook(weatherParam(urlParam('weather')), stage.weather);
    this.soundWeather = { rain: look.rain, wet: look.wet };
    this.audio = new CarAudio(this.car, this.soundWeather);
    this.stats = new StatsOverlay(this.renderer, container, false);
  }

  /** Build the world around the spawn point. Yields to the browser so the loading bar animates. */
  async init(report: (f: number, text: string) => void): Promise<void> {
    const map = this.world.map;
    const q = this.opts.quality;
    const loadStart = performance.now();
    // Textures and the people the first frame needs are made by workers while the rest loads.
    prefetchTextures(map.id, !!map.network);
    const objectScale =
      q.lodScale * OBJECT_DISTANCE[this.opts.settings.objectDistance];
    const spawnAt = this.world.spawn(this.opts.spawn).position;
    const people = warmLevels(
      this.world,
      spawnAt.x,
      spawnAt.z,
      objectScale,
      q.viewDistance,
    );
    // Phase timings (ms) for load-time tuning: __rally.loadTimings
    let phase = '';
    let t = performance.now();
    const progress = (f: number, text: string) => {
      const now = performance.now();
      if (phase)
        this.loadTimings[phase] = Math.round(
          (this.loadTimings[phase] ?? 0) + now - t,
        );
      phase = text.replace(/ (.*)$/, '');
      t = now;
      report(f, text);
    };
    progress(0.05, 'Sky & lighting');
    this.env = new Environment(this.scene, this.renderer, map.environment, q, {
      weather: this.world.stageDef.weather,
    });
    gpuBackend()?.useCarMap(
      this.renderer,
      q.name === 'high' &&
        !this.env.night &&
        realFx(location.search).carshadow > 0,
    );
    await frame();

    // Tree variants: generated in a worker (or read from the disk cache) and their impostors baked before any
    // scatter chunk is used (their colliders come from the same skeletons).
    progress(0.08, 'Trees');
    this.treeLibrary = await TreeLibrary.load(
      TreeLibrary.speciesOf(
        this.world.placedAssets(),
        this.season,
        seasonMonth(this.world.map.environment),
      ),
      this.renderer,
      (f) => progress(0.08 + 0.06 * f, 'Trees'),
      this.opts.quality.treePictureLayers,
      this.opts.quality.fineTrees,
      this.world.map.country,
      this.opts.quality.treePictureSkip,
    );
    // The page's copy of what the graphics card has goes, where memory is short (engine/free-arrays.ts).
    const freeArrays = freesArrays();
    if (freeArrays)
      this.treeLibrary.releaseLeaves(this.renderer, q.treePictureSkip);

    const spawn = this.world.spawn(this.opts.spawn);
    this.terrain = new TerrainRenderer(this.world, {
      viewDistance: q.viewDistance,
      lodDistances: TERRAIN_LODS.map((d) => d * q.lodScale) as [
        number,
        number,
        number,
      ],
      // Hills shade the valleys (both shadow maps): the low morning / evening sun on the passes.
      castShadow: true,
      jobs: this.terrainJobs,
    });
    this.terrain.cache = this.genCache;
    // (the worker samples the ground while the page builds the roads, once it has made what those wait for)
    void Promise.resolve(this.roadNetwork?.network).then(() =>
      this.terrain.request(spawn.position, OPEN_GROUND),
    );

    progress(0.15, 'Road');
    await paint();
    // The bar creeps towards the terrain step (the job's length is not known up front).
    let slices = 0;
    let painted = performance.now();
    const road = await buildRoadMeshSliced(
      this.world,
      () => {
        slices++;
        // (a frame's wait after every slice was a third of the step: the bar moves ten times a second)
        if (performance.now() - painted < 100) return breathe();
        progress(0.15 + 0.14 * (1 - 20 / (20 + slices)), 'Road');
        return frame().then(() => {
          painted = performance.now();
        });
      },
      true,
      this.roadNetwork,
    );
    this.roadNetwork = undefined;
    this.scene.add(road);
    this.roadGroup = road;
    // Whole-map static meshes (the stage road's chunks, path / building tiles, walls, rails ...): one multi-draw per
    // material instead of a draw per tile (world/static-batch.ts). Not the gantries / signs / cable cars (own
    // textures or moving parts).
    batchRoad(road);
    shrinkVertices(road);
    if (freeArrays) {
      releaseStaticRoad(road);
      uploadShapes(this.renderer, road);
    }
    // Whole-map meshes: nothing past the streamed terrain (no ground under them there).
    this.roadCull = new DistanceCull(road, q.viewDistance);
    // The roads a race does not come to are built in free drive, well before the car gets there; in a race only where they show (`raceReach`).
    this.farRoads = new FarRoads(
      this.world,
      // (on Low a race keeps to those loaded with it)
      this.freeDrive
        ? FAR_ROADS_FREE
        : q.roadsWithin
          ? 0
          : (this.world.map.network?.raceReach ?? 0),
      this.roadCull,
      this.terrainJobs,
    );
    road.add(this.farRoads.group);
    await frame();

    this.scene.add(this.terrain.group);
    // Far land beyond the streamed terrain (real maps): a backdrop drawn behind everything, ~2 draws.
    if (map.horizon) {
      const horizon = new Horizon(this.world, map.horizon);
      horizon.setCutoff(q.viewDistance);
      this.scene.add(horizon.group);
      this.horizonGroup = horizon.group;
      this.horizon = horizon;
    }
    // Terrain bump relief: medium / high only (derivative noise + cost on weak GPUs).
    setTerrainRelief(q.name === 'low' ? 0 : 1);
    // Second ground-scan taps + relief: a 45 m ring on high, 20 m on medium, none on low.
    setTerrainDetail(q.name === 'high' ? 45 : q.name === 'medium' ? 20 : 0);
    rainHits.on = q.name !== 'low';
    progress(0.3, 'Terrain');
    await this.genCache.wait();
    // (this stage's chunks are on the disk: nothing left to place)
    if (this.world.scatter.cache?.holds('s')) this.placed?.close();
    // Load everything near the start synchronously-ish (time sliced).
    for (let i = 0; i < 400; i++) {
      const done = this.terrain.update(spawn.position, 40);
      progress(
        0.3 + 0.45 * Math.min(1, i / 30),
        `Terrain (${this.terrain.chunkCount} chunks)`,
      );
      if (done || this.terrain.ready(OPEN_GROUND)) break;
      await frame();
    }

    progress(0.8, 'Vegetation & props');
    await paint();
    if (this.placed) await this.placeRest(this.placed);
    this.streamer = new InstanceStreamer(this.world, {
      freeArrays,
      lodScale: q.lodScale * OBJECT_DISTANCE[this.opts.settings.objectDistance],
      detailDensity: q.detailDensity,
      grassNear: q.grassNear,
      // Nothing past the streamed terrain (it would stand on nothing).
      maxDistance: q.viewDistance,
      // People close up are built ahead of the car, not all at load.
      prefetch: true,
      fade: true,
    });
    this.scene.add(this.streamer.group);
    const gpu = gpuBackend();
    if (gpu?.canCompute(this.renderer)) {
      this.grass = gpu.gpuGrass(
        this.renderer,
        new GrassField(this.world.scatter, this.world.gen),
        q,
        this.world.scatter.springGrass(),
        this.terrainJobs,
      );
    }
    await this.streamer.updateSliced(spawn.position, frame);
    // The map may end its trees sooner (MapDef.forestDistance: a flat closed forest); the far forest follows.
    const forestDistance = Math.min(
      q.forestDistance,
      map.forestDistance ?? Infinity,
    );
    this.trees = createTrees(
      this.world,
      this.treeLibrary,
      {
        lodScale:
          q.treeLodScale * OBJECT_DISTANCE[this.opts.settings.objectDistance],
        maxDistance: q.viewDistance,
        forestDistance,
        // Real tree shadows near the camera; the far shadow map's crowns, then the baked canopy shadows, take over.
        shadowDistance: q.treeShadowDistance,
        shadowExtent: q.shadowExtent,
        fakeFrom: FAKE_TREES_FROM,
      },
      this.renderer,
    );
    this.scene.add(this.trees.group);
    this.treeStats = new TreeStatsOverlay(
      this.container,
      this.trees,
      this.treeLibrary,
    );
    // F6: tree debug view (off -> levels -> lighting only -> normals) + tree stats (trees/Lod.md#debug-view).
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F6') {
        e.preventDefault();
        this.trees.cycleDebug();
      }
      // ` (backquote): the perf panel (FPS, frame steps, feature switches: game/perf-panel.ts).
      if (e.code === 'Backquote') {
        e.preventDefault();
        this.togglePerfPanel();
      }
    });
    this.canopy = new CanopyShadows(this.world, this.env.sunDir);
    this.canopy.renderer = this.renderer;
    // The canopy shell past the forest distance; with the trees (the tree benchmark hides both).
    this.farForest = new FarForest(
      this.world,
      this.treeLibrary,
      forestDistance,
      q.viewDistance,
      isGpu(this.renderer) ||
        this.renderer.extensions.has('EXT_color_buffer_float') ||
        this.renderer.extensions.has('EXT_color_buffer_half_float'),
      this.renderer,
    );
    this.farForest.renderer = this.renderer;
    this.surround = new CarSurround(this.world, this.farForest);
    // Off on low (the sky env alone, as before); `?surround=0..1` to compare.
    this.surround.strength = paramNumber(
      new URLSearchParams(location.search).get('surround'),
      0,
      1,
      q.name === 'low' ? 0 : 1,
    );
    this.trees.group.add(this.farForest.mesh);
    if (this.farForest.farTrees) this.trees.group.add(this.farForest.farTrees);
    // The land beyond: its woods in the stage's crown colour, inside the map the canopy map's.
    this.horizon?.setForest(
      canopyTone(this.treeLibrary, this.world),
      this.farForest.canopy,
    );
    this.updateCanopy();
    setCanopyShadows(
      this.canopy.texture,
      this.canopy.map,
      map.environment.canopyShadow ?? 0.6,
      { texture: this.canopy.local, map: this.canopy.localMap },
    );
    setCanopyGaps(map.environment.canopyGaps ?? 0);
    treeUniforms.tlGaps.value = map.environment.canopyGaps ?? 0;
    const trunkK = map.environment.trunkShade ?? 0;
    this.trunks =
      trunkK > 0
        ? new TrunkShade(this.world, (b) => this.canopy.writeTrunks(b))
        : null;
    setTrunkShade(this.trunks ? trunkK : 0);
    this.terrainLight = new TerrainLight(
      (x, z) => this.world.analytic.height(x, z),
      {
        bounds: map.bounds,
        sunDir: {
          x: this.env.sunDir.x,
          y: this.env.sunDir.y,
          z: this.env.sunDir.z,
        },
        // (a road network map: its cuts' banks are cast by the shadow maps; ridges further off still shade)
        skipNear: this.world.gen.net ? TERRAIN_LIGHT_SKIP_NEAR : 0,
      },
    );
    if (skyGridOn(q, this.renderer))
      this.skyGrid = new SkyGrid(
        this.renderer,
        this.world,
        this.env,
        this.terrainJobs!,
        canopyTone(this.treeLibrary, this.world),
        spawn.position,
      );
    if (q.farShadowSize > 0)
      this.far = new FarShadow(
        this.renderer,
        this.scene,
        this.world,
        this.env.sunDir,
        q.farShadowSize,
        q.farShadowExtent,
      );
    setForest(forestColor(this.treeLibrary), forestDistance);
    this.breakables = new Breakables(
      this.world.scatter,
      (x, z) => this.world.heightAt(x, z),
      this.world.signs.boards.flatMap((b) => b.stand ?? []),
    );
    await bakeCropCards(this.renderer); // field crop cards (baked once per page)
    await plantSheetsReady(assetIds(this.world)); // the grass / weed / reed atlases
    await this.streamer.ready; // the service park's team cars
    this.people = new PeopleAnimator(this.world.scatter.fixedInstances());
    await frame();

    progress(0.9, 'Car');
    await paint();
    this.vehicle = new Vehicle(
      applyGearing(
        applySetup(this.car.physics, this.opts.setup),
        this.opts.gearing,
      ),
      this.world,
    );
    // Rain and a wet road after it take grip (fog only dampens the look).
    this.vehicle.setWet(this.env.weatherLook.wet);
    this.vehicle.setTyre(this.opts.tyre);
    // A burst sand drum's spill grips like loose gravel (the Jackie's crash cushions).
    this.vehicle.sandAt = this.breakables.sandAt;
    // Tyre temperatures: the stage's predefined air and road for the season at the hour drawn (`?tod=`; `?air=<°C>` to
    // try other air). The table holds at the stage start; higher up the air and the road are colder.
    const air = new URLSearchParams(location.search).get('air');
    this.vehicle.setClimate(
      stageClimate(
        stageInfo(infoOf(map), this.world.stageDef),
        this.env.hour,
        this.season,
        paramNumber(air, -60, 70, undefined),
        this.env.weather,
      ),
      this.world.roadSpawn(this.world.stage.start).position.y,
    );
    // A fog layer's top is measured from the stage start.
    this.env.setStageBase(
      this.world.roadSpawn(this.world.stage.start).position.y,
    );
    this.model = new CarModel(this.car, {
      livery: this.opts.livery,
      tyre: this.opts.tyre,
      // (half a texel of Low's shadow map)
      shadowCell: q.name === 'low' ? q.shadowExtent / q.shadowMapSize : 0,
    });
    this.scene.add(this.model.root);
    const w = this.env.weatherLook;
    if (w.wet > 0) this.model.setWet();
    this.model.setDirtyBody();
    this.crew?.dispose();
    this.crew = new CarCrew(this.car, this.model.crewLivery);
    this.model.body.add(this.crew.group);
    // Rain / fog: lights switched on, a rain / fog day under BEAM_MIN_NEED (`carLights`).
    const lights = carLights(this.env.lightNeed, w);
    if (this.env.lightNeed >= LIGHTS_MIN_NEED) {
      // Lights on (night, and fading in through dusk / dawn): lamp glow, tail lamps, spot lights and the beam in
      // the air, all scaled by how dark it is (before the first compile).
      const need = this.env.lightNeed;
      this.model.setLamps(lights.lamps, lights.day);
      // A rain / fog day gets only the two unshadowed low beams: the spill, the shadow pass (~1 ms on high in every
      // lit shader) and the beam in the air show nothing by day.
      this.headlights = new Headlights(
        this.model.root,
        headlightMount(this.car.physics),
        q.name,
        this.car.headlights,
        need,
        lights,
      );
      // The red spill tints the road at night; by day (rain / fog) it never lights (the lamps show only in the wet
      // road's streaks), so no spot lights.
      if (!lights.day)
        this.tailLight = new TailLight(
          this.model.root,
          tailLightMount(this.car.physics),
          need,
          headlightMount(this.car.physics).x,
        );
      // (by day the red light on the spray is nothing beside the sky's)
      if (!lights.day) this.tailTintAt = tailLightMount(this.car.physics);
      // The beam, the red spill and the dust's tint start at the model's own lamps once they are known.
      this.model.onHeadlamps((m) => this.headlights?.moveTo(m));
      this.model.onTaillamps((m) => {
        if (this.tailTintAt) this.tailTintAt = { x: 0, y: m.y, z: m.z };
        this.tailLight?.moveTo(m);
        this.lampReflections?.moveTail(m);
      });
      // A wet road mirrors the lit lamps.
      if (w.wet > 0) {
        const { lamps } = lights;
        this.model.onHeadlamps((m) => {
          this.lampReflections?.dispose();
          this.lampReflections = new LampReflections(
            this.model.root,
            m,
            tailLightMount(this.car.physics),
            -this.car.physics.comHeight,
            w.wet,
          );
          this.lampReflections.setLevels(lamps, lamps, 0);
          if (this.model.taillampMount)
            this.lampReflections.moveTail(this.model.taillampMount);
        });
      }
    }
    if (q.name === 'high')
      this.post = createPostFx(
        this.renderer,
        this.scene,
        this.camera,
        q.antialias,
        postFxFromUrl(
          this.env.lightNeed >= LIGHTS_MIN_NEED ? this.env.lightNeed : 0,
          BLOOM_MIX[this.opts.settings.bloom],
          this.opts.settings.ambientOcclusion,
          MOTION_SHUTTER[this.opts.settings.motionBlur],
        ),
      );
    this.post?.setMotionRigid(this.model.root, this.model.motionSpin);
    this.post?.setSun?.(this.env.sun);
    if (q.name !== 'low' && GLARE)
      this.glare = new SunGlare(this.renderer, this.scene, this.camera);
    if (this.post) this.post.overlay = this.glare?.overlay ?? null;
    // Street lamps light up at dusk / night, not for a rainy / foggy day (their pools would draw orange smears on the road).
    const streetLamps = lights.day ? 0 : this.env.lightNeed;
    setLampGlow(streetLamps);
    // (the structures' bounce glow is daylight only)
    setStructureNight(this.env.lightNeed);
    if (streetLamps >= LIGHTS_MIN_NEED) {
      // Street lamps: light pools on the ground under the lamps (the lens glow is the `lamp_lens` material).
      this.scene.add(
        new LampPools(
          [...this.world.scatter.fixedInstances()].filter(
            (i) => i.asset === 'street_lamp',
          ),
          (x, z) => this.world.heightAt(x, z),
          streetLamps,
        ).mesh,
      );
    }
    if (q.name !== 'low' && GROUND_AO_STRENGTH !== 0)
      this.groundAO = new GroundAO(this.renderer, () => [
        this.trees?.group,
        this.model?.root,
        this.horizonGroup,
      ]);
    // Soft dark patch under the car: grounds it at any shadow resolution.
    this.contactShadow = new ContactShadow(this.vehicle, (x, z) =>
      this.world.heightAt(x, z),
    );
    this.scene.add(this.contactShadow.mesh);
    this.tyreMarks = new TyreMarks(this.vehicle);
    this.scene.add(this.tyreMarks.mesh);
    // Dust and spray fade into the ground (or the water over it) instead of being cut off.
    const floor = (x: number, z: number) => {
      const h = this.world.heightAt(x, z);
      const w = this.world.waterLevel(x, z);
      return w > h ? w : h;
    };
    this.dust = createParticles(q.particles, floor);
    this.dust.setGain(1.7);
    this.splash = createParticles(q.particles, floor);
    this.splash.setGain(1.7);
    this.gravel = new GravelStones(Math.round(q.particles / 6), (x, z) =>
      this.world.heightAt(x, z),
    );
    if (q.name !== 'low') {
      this.haze = createParticles(Math.round(q.particles / 4), floor);
      this.haze.hold = true;
      this.haze.setGain(1.7);
      this.scene.add(this.haze.points);
    }
    const rainRate = this.env.weatherLook.rain;
    // Tunnels and the ground under bridge decks stay dry; a tunnel is dark inside. In dry weather only the zones that
    // shade (a road-network map's bores): no zone for the shader to loop over where nothing would change.
    const roofs = roofZones(this.world);
    this.roofs =
      this.env.weatherLook.wet > 0 ? roofs : roofs.filter((z) => !!z.shade);
    if (rainRate > 0) {
      this.rain = new Rain(RAIN_DROPS[q.name], rainRate, new Color());
      this.scene.add(this.rain.mesh);
    }
    this.lightParticles();
    this.scene.add(
      this.dust.points,
      this.splash.points,
      this.gravel.points,
      this.forceLines.lines,
    );
    this.rig = new CameraRig(
      this.camera,
      (x, z) => this.world.heightAt(x, z),
      this.car,
    );
    this.hud = new Hud(
      this.container,
      `${this.world.stageDef.name} · ${this.car.name}`,
      isTestStage(this.world.stageDef.id) || isTestCar(this.car.id)
        ? [TEST_NOTE]
        : [],
    );
    this.hud.setFreeDrive(this.freeDrive);
    this.telemetry = new Telemetry(this.container);
    this.stage = new StageTimer(
      this.world,
      bestKey(this.world.stageDef.id, this.car.id, this.env.weather),
    );
    this.stage.on((e) => this.onStageEvent(e));
    this.input.onAction((a) => this.onAction(a));
    this.renderer.domElement.addEventListener('resized', () =>
      this.updateParticleScale(),
    );
    this.updateParticleScale();
    this.applySettings(this.opts.settings);
    this.placeAtSpawn();
    // Warm up so the first frames don't hitch: wait for the imported car (hidden until then, so compile()
    // would skip it), then render one frame with culling off - compile() covers neither the shadow pass nor
    // the buffer uploads, and a culled render uploads only what the spawn camera sees.
    progress(0.93, 'Car model');
    await this.model.ready;
    await paint();
    this.model.updateFromVehicle(this.vehicle, 1);
    // The chase camera at the start line (it only moves in frame()): the trees are batched for where it looks from.
    this.lightParticlesByLamps(0);
    this.renderPos.copy(this.model.root.position);
    this.renderFwd.set(0, 0, 1).applyQuaternion(this.model.root.quaternion);
    this.renderUp.set(0, 1, 0).applyQuaternion(this.model.root.quaternion);
    this.rig.update(
      0,
      this.vehicle,
      this.renderPos,
      this.renderFwd,
      this.renderUp,
    );
    this.placeShadows(
      this.model.root.position,
      this.camera.getWorldDirection(this.camDir),
    );
    // Every grass tile, a slice a frame (the loading bar keeps moving).
    while (this.grass?.fill(this.camera, 12, true)) await frame();
    this.placePlants(this.camera);
    progress(0.94, 'People');
    await people;
    progress(0.95, 'Batching');
    // Around the camera (as every frame streams), the people close up waited for.
    await this.streamer.loadView(this.camera.position, frame);
    this.streamer.prewarm();
    this.terrain.update(spawn.position, 40);
    this.trees.updateNow(this.camera, this.rig.steady);
    this.trees.prewarm(this.camera);
    this.placePlants(this.camera);
    // Every chunk the trees' first job generated, into the canopy map now (not grown in during the countdown).
    this.farForest.fillNow(this.camera.position);
    this.canopy.update(performance.now(), undefined, Infinity);
    if (this.trunks) {
      this.trunks.update(this.camera.position, performance.now(), Infinity);
      setTrunkShadeMap(this.trunks.map);
    }
    // The sky light by place fills in the worker while the shaders compile.
    const skyFilled = this.skyGrid?.fill(this.camera.position, frame);
    // Every caster's own shadow-pass material (as world/v2/mesh.ts): three's shared one switches program by draw order,
    // so one the warm-up missed compiled mid-stage (a 0.1-0.7 s stall).
    this.scene.traverse((o) => {
      const m = o as Mesh;
      if (
        m.isMesh &&
        m.castShadow &&
        !m.customDepthMaterial &&
        !Array.isArray(m.material)
      )
        m.customDepthMaterial = plainDepthMaterial(m.material);
    });
    progress(0.96, 'Compiling shaders');
    // For the target the frames draw into (High: the post effects' scene target, see `PostFx.sceneTarget`).
    const warmTarget = this.post?.sceneTarget ?? null;
    this.renderer.setRenderTarget(warmTarget);
    await this.renderer.compileAsync(this.scene, this.camera);
    await skyFilled;
    progress(0.98, 'First frame');
    const culled: Object3D[] = [];
    this.scene.traverse((o) => {
      if (o.frustumCulled) culled.push(o);
      o.frustumCulled = false;
    });
    this.renderer.setRenderTarget(warmTarget);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    // After the render above (it gave the shadow materials their maps), with nothing culled and the fade twins in.
    const at = this.model.root.position;
    this.groundAO?.warm(this.scene, at.x, at.y, at.z);
    if (!isGpu(this.renderer))
      this.trees.checkPrepass(this.renderer, this.scene, this.camera);
    // The wheat's depth prepass trusts the trees' check (same approach: one program, LESS-OR-EQUAL lit pass).
    setCropPrepass(this.trees.prepassOn);
    for (const fading of gpuBackend() ? [true, false] : []) {
      this.streamer.rehearseAll(fading);
      this.groundAO?.warm(this.scene, at.x, at.y, at.z);
      this.renderer.setRenderTarget(warmTarget);
      this.renderer.render(this.scene, this.camera);
      this.renderer.setRenderTarget(null);
    }
    for (const o of culled) o.frustumCulled = true;
    this.streamer.settle();
    this.trees.settle();
    this.placed?.close();
    // All the ground the worker has sampled by now; what is not there yet has the low-detail ground below.
    this.terrain.update(spawn.position, 400);
    for (let i = 0; i < 400 && !this.terrain.ready(OPEN_GROUND, true); i++) {
      await frame();
      this.terrain.update(spawn.position, 40);
    }
    sliceBudget.ms = DRIVE_SLICE_MS;
    if (!gpuBackend()) skipIdleBatches(this.renderer);
    // One real frame behind the loading screen: the settled batches' full instance buffers upload now, not in the
    // first frame of the stage, and the canvas shows the real scene (not the warm-up render) when the screen goes.
    this.frame(0);
    await gpuBackend()?.settled(this.renderer);
    rememberTextures(map.id);
    // What this load generated goes to the disk cache in idle time (nothing more is recorded while driving).
    void this.genCache.flush();
    void globalGenCache().flush();
    this.loadMs = performance.now() - loadStart;
    gpuBackend()?.compileInBackground(true);
    progress(1, 'Ready');
  }

  /** The load's last chunks: the page places the farthest while the worker does the others. */
  private async placeRest(placed: PlacedChunks): Promise<void> {
    let t0 = performance.now();
    for (let c = placed.help(); c; c = placed.help()) {
      this.world.scatter.chunk(c[0], c[1]);
      if (performance.now() - t0 < 40) continue;
      await frame();
      t0 = performance.now();
    }
    while (placed.busy) await frame();
  }

  /** The recorded surroundings this frame: the stage's background and the crowd round the camera. */
  private sceneSound(): SceneSound {
    const kind = this.world.map.ambience;
    this.crowd ??= new CrowdSound(this.world.scatter);
    const right = this.camRight.set(1, 0, 0);
    right.applyQuaternion(this.camera.quaternion).setY(0).normalize();
    const { x, z } = this.camera.position;
    const summer = this.season === 'summer';
    let ambience = kind;
    if (kind && kind !== 'city')
      if (this.env.night) ambience = summer ? 'crickets' : undefined;
      else if (kind === 'summer' && !summer) ambience = 'birds';
    return {
      ambience,
      crowd: this.crowd.at(x, z, right.x, right.z),
    };
  }

  /** Apply player options; safe to call while driving (pause-menu options). */
  applySettings(s: RallySettings): void {
    const old = this.opts.settings;
    this.opts.settings = s;
    this.audio.setVolume(s.volume);
    this.vehicle.drivetrain.automatic = s.automatic;
    this.vehicle.tractionControl = s.traction;
    this.vehicle.abs = s.abs;
    this.rig.mode = s.camera;
    this.input.pad.set(s.padSteering);
    this.frameLimit.fps = FRAME_LIMIT[s.frameLimit];
    // Render scale: fewer pixels on a sharp screen. Auto keeps its current step (`adaptScale`).
    this.autoScale = s.renderScale === 'auto';
    if (!this.autoScale) {
      this.auto = null;
      this.setRenderScale(RENDER_SCALE[s.renderScale]);
    } else if (!this.auto) {
      const was = lastAuto(this.fullPixels());
      const { name, minAutoScale } = this.opts.quality;
      this.auto = new AutoScale(
        was.scale,
        minAutoScale,
        was.relief,
        name === 'low' ? RELIEF.length - 1 : 0,
      );
      this.setRenderScale(this.auto.scale);
    }
    this.applyDistances();
    // Bloom / AO / motion blur (High only): only a change in the options, so a test link's `?bloom=` / `?ao=` keeps its pick.
    if (old.bloom !== s.bloom) this.post?.set({ day: BLOOM_MIX[s.bloom] });
    if (old.ambientOcclusion !== s.ambientOcclusion)
      this.post?.set({ ao: s.ambientOcclusion });
    if (old.motionBlur !== s.motionBlur)
      this.post?.set({ motion: MOTION_SHUTTER[s.motionBlur] });
    this.model.setBadge({
      number: s.carNumber,
      rally: rallyName(this.world.stageDef.name),
    });
  }

  /** Draw distance of objects and trees: the option, times what Auto took off it (`RELIEF`). Both re-bucket on their next update. */
  private applyDistances(): void {
    const { quality: q, settings } = this.opts;
    this.relief = this.auto?.relief ?? 0;
    const share =
      OBJECT_DISTANCE[settings.objectDistance] * RELIEF[this.relief];
    if (this.streamer.lodScale !== q.lodScale * share)
      this.streamer.setOptions({ lodScale: q.lodScale * share });
    if (this.trees.lodScale !== q.treeLodScale * share)
      this.trees.setOptions({ lodScale: q.treeLodScale * share });
    if (this.far) this.far.enabled = this.relief < RELIEF.length - 1;
  }
  private relief = 0;

  private frameLimit = new FrameLimit();
  /** Render scale applied to the pixel ratio (`applySettings`, `adaptScale`). */
  private renderScale = 1;
  /** `renderScale` is a viewport of the post target, not the canvas's size. */
  private scaledView = false;
  /** Render scale option Auto (`adaptScale`). */
  private autoScale = false;
  private auto: AutoScale | null = null;
  /** Auto render scale: GPU time queries in flight, smoothed GPU ms of a frame. */
  private gpuQueries: WebGLQuery[] = [];
  private gpuMs = 0;
  /** Where the browser times no graphics: when the last frame was, and the smoothed ms between them. */
  private lastFrameAt = Number.NaN;
  private gapMs = Number.NaN;
  private gpuNew = false;
  private gpuTimer:
    { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null | undefined;
  /** The WebGPU renderer's timer in place of `gpuTimer`, and its frames not read back yet. */
  private gpuClock?: ReturnType<
    NonNullable<ReturnType<typeof gpuBackend>>['gpuClock']
  >;
  private gpuWaiting = 0;
  /** The speed test (game/bench.ts) is told of every frame: when it began, the page's ms; and the graphics ms as they come in. */
  meter?: {
    frame(start: number, page: number): void;
    graphics(ms: number): void;
  };

  /** The render scale drawn at now. */
  get drawnScale(): number {
    return this.renderScale;
  }

  /** Render scale Auto lets go and `scale` stays (the speed test). */
  holdScale(scale: number): void {
    this.autoScale = false;
    this.auto = null;
    this.setRenderScale(scale);
  }

  /** Fewer pixels (the post effects and particles follow the 'resized' event). */
  private setRenderScale(scale: number): void {
    if (this.renderScale === scale) return;
    this.renderScale = scale;
    // WebGL only while an effect is on: turning the post target on for the scale alone compiled every shader again (a
    // 2-5 s freeze on the road).
    this.scaledView =
      SCALE_VIEWPORT && !!(this.post?.effects || this.post?.scalesAlone);
    this.post?.setScale(this.scaledView ? scale : 1);
    this.trees.setViewScale(this.scaledView ? scale : 1);
    const ratio =
      Math.min(window.devicePixelRatio, this.opts.quality.maxPixelRatio) *
      (this.scaledView ? 1 : scale);
    if (this.renderer.getPixelRatio() !== ratio) {
      this.renderer.setPixelRatio(ratio);
      this.renderer.domElement.dispatchEvent(new CustomEvent('resized'));
    }
    this.updateParticleScale();
  }

  /** WebGPU lists the grass and trees `camera` and the shadow maps see right before a frame is drawn. */
  private placePlants(camera: PerspectiveCamera, trees = true): void {
    if (!trees) return;
    this.trees.place(camera, [
      this.env.sun,
      ...(this.headlights?.spots.filter((l) => l.castShadow) ?? []),
    ]);
    this.farForest.place(camera);
  }

  /** GPU time of the frame's render (`adaptScale`); not while the perf panel or tree timer use the queries. */
  private gpuTimed(): boolean {
    if (!this.autoScale && !this.meter) return false;
    if (this.paused || this.perf || this.photo) return false;
    if (this.trees.debug || this.trees.measure) return false;
    const gpu = gpuBackend();
    if (gpu) {
      this.gpuClock ??= gpu.gpuClock(this.renderer);
      return this.gpuWaiting < 4;
    }
    this.gpuTimer ??=
      glOf(this.renderer)?.getExtension('EXT_disjoint_timer_query_webgl2') ??
      null;
    return !!this.gpuTimer && this.gpuQueries.length < 4;
  }

  /**
   * Render scale Auto (game/auto-scale.ts). Called before the frame renders: a resize clears the canvas, and one after the
   * render showed a black frame.
   */
  private adaptScale(now: number): void {
    const gl = glOf(this.renderer);
    const ext = this.gpuTimer;
    if (ext === null) return this.adaptScaleByRate(now);
    if (!this.gpuClock && !(gl && ext)) return;
    while (
      gl &&
      ext &&
      this.gpuQueries.length &&
      gl.getQueryParameter(this.gpuQueries[0], gl.QUERY_RESULT_AVAILABLE)
    ) {
      const q = this.gpuQueries.shift()!;
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        this.gpuTook(ms);
      }
      gl.deleteQuery(q);
    }
    // (a frame's time comes in some frames later: photo mode may have begun since)
    if (!this.gpuNew || !this.auto || this.photo || this.paused) return;
    this.gpuNew = false;
    this.takeAuto(now, this.gpuMs);
  }

  /** Auto's answer to a frame of `ms`. */
  private takeAuto(now: number, ms: number, keep = true): void {
    const auto = this.auto!;
    const scale = auto.next(now, ms, !keep);
    const eased = auto.relief !== this.relief;
    if (eased) this.applyDistances();
    else if (scale === this.renderScale) return;
    // (sharper again with room to spare: the next stage starts with a step of relief less)
    const spare =
      scale > this.renderScale && auto.roomy && auto.relief > 0 ? 1 : 0;
    this.setRenderScale(scale);
    if (keep) keepAuto(scale, auto.relief - spare, this.fullPixels());
  }

  /** `adaptScale` from how often frames come (Safari): each stage starts sharp again, as this only goes down. */
  private adaptScaleByRate(now: number): void {
    const gap = now - this.lastFrameAt;
    this.lastFrameAt = now;
    if (!(gap < 500) || !this.auto || this.photo || this.paused) {
      this.gapMs = Number.NaN;
      return;
    }
    this.gapMs = Number.isNaN(this.gapMs)
      ? gap
      : this.gapMs + (gap - this.gapMs) * 0.1;
    const wanted = 1000 / Math.min(60, this.frameLimit.fps || 60);
    this.takeAuto(now, msFromGap(this.gapMs, wanted), false);
  }

  /** The canvas's pixels at full render scale. */
  private fullPixels(): number {
    const { x: w, y: h } = this.renderer.getSize(new Vector2());
    const ratio = Math.min(
      window.devicePixelRatio,
      this.opts.quality.maxPixelRatio,
    );
    return Math.max(1, w * h * ratio * ratio);
  }

  private gpuTook(ms: number): void {
    this.gpuMs += (ms - this.gpuMs) * 0.1;
    this.gpuNew = true;
    this.meter?.graphics(ms);
  }

  private updateParticleScale(): void {
    this.lastFov = this.camera.fov;
    for (const p of [this.dust, this.splash, this.gravel, this.haze])
      p?.setViewport(
        this.renderer.domElement.height *
          (this.scaledView ? this.renderScale : 1),
        this.camera.fov,
      );
  }

  /** Dust / gravel lit by the map's sun (warm at a low sun, glowing when backlit) and sky. */
  private lightParticles(): void {
    const sun = this.env.sun.color
      .clone()
      .multiplyScalar(this.env.sun.intensity / DAY_LIGHT.sun);
    // Half sky colour, half white: dust in the shade stays dust-coloured, not blue. Night: only the moon's blue.
    // Rain: the light the grey sky really gives, or the spray stands out of the dark day like white smoke.
    const ambient = this.env.night
      ? this.env.hemi.color.clone().multiplyScalar(0.25)
      : this.env.weatherLook.rain > 0
        ? this.env.horizonLight(new Color()).multiplyScalar(1.1)
        : this.env.hemi.color
            .clone()
            .lerp(new Color(1, 1, 1), 0.5)
            .multiplyScalar(0.65);
    for (const p of [this.dust, this.splash, this.gravel, this.haze])
      p?.setLight(sun, ambient);
    // Drops show the grey of the sky and the rain-filled air around them, a little of the brighter sky overhead.
    this.rain?.setLight(
      this.env
        .horizonLight(new Color())
        .multiplyScalar(this.env.night ? 0.5 : 1.3),
    );
  }

  /**
   * Night: dust, spray and haze glow in the headlight beam and red behind the car, the road markers glow in the beam, and
   * the tail light's red spill follows the brake pedal (`brake` 0..1). The lamps follow the car, so this runs every frame.
   */
  private lightParticlesByLamps(brake: number): void {
    const root = this.model.root;
    root.updateMatrixWorld();
    const c = this.headlights?.color;
    this.headlights?.sync();
    this.headlights?.clip((x, z, r, out) =>
      this.world.queryColliders(x, z, r, out),
    );
    if (c) {
      this.lampPos.set(0, 0.7, 2).applyMatrix4(root.matrixWorld);
      this.lampDir.set(0, -0.02, 1).transformDirection(root.matrixWorld);
      this.lampColor.copy(c).multiplyScalar(this.env.lightNeed);
      for (const p of [this.dust, this.splash, this.gravel, this.haze])
        p?.setHeadlight(this.lampColor, this.lampPos, this.lampDir);
      // Reflectors and reflective boards in the beam.
      this.lampUp.set(0, 1, 0).transformDirection(root.matrixWorld);
      setHeadBeam(this.lampColor, this.lampPos, this.lampDir, this.lampUp);
    }
    this.lampReflections?.setBrake(brake);
    this.lampReflections?.update(
      this.camera.position,
      Math.min(1, this.vehicle.wheels[2].surface.loose),
      // (by day the bright road outshines them)
      1 -
        (this.env.night ? 1 : 0.35) *
          (1 - 0.85 * Math.min(1, sprayShare(Math.abs(this.vehicle.speed)))),
    );
    const at = this.tailTintAt;
    if (at) {
      this.tailLight?.setBrake(brake);
      this.tailPos.set(at.x, at.y, at.z).applyMatrix4(root.matrixWorld);
      this.tailColor.setRGB(1, 0.05, 0.03).multiplyScalar(
        this.env.lightNeed *
          (0.1 + 0.9 * brake) *
          // (the spray all round a car on a wet road is far more than the dust behind it: a hint of red in it)
          (1 - 0.75 * Math.min(1, this.env.weatherLook.wet * 1.4)),
      );
      for (const p of [this.dust, this.splash, this.gravel, this.haze])
        p?.setTaillight(this.tailColor, this.tailPos);
    }
  }

  /** Name of the stage surface the fitted tyre grips worst ("gravel"), or null when it is fine on all of them. */
  private wrongTyreSurface(): string | null {
    // The recommended tyre is the stage's own answer: never nag about it (it may be poor on part of the road).
    const wet = this.env.weatherLook.wet;
    if (this.opts.tyre === wetTyre(this.world.stageDef.tyre, wet)) return null;
    const road = this.world.map.road;
    let worst: SurfaceId | null = null;
    let worstRating = 2; // only "poor" (1) or "bad" (0) counts as wrong
    for (const s of new Set([
      road.surface,
      ...(road.sections ?? []).map((x) => x.surface),
    ])) {
      const r = carGripRating(this.vehicle.def, this.opts.tyre, s, wet);
      if (r < worstRating) {
        worst = s;
        worstRating = r;
      }
    }
    return worst ? SURFACES[worst].name.toLowerCase() : null;
  }

  placeAtSpawn(): void {
    const spawn = this.world.spawn(this.opts.spawn);
    this.vehicle.reset(spawn.position, spawn.heading);
    this.vehicle.resetTyreTemps();
    this.tyreMarks?.breakStrips();
    this.resetTyreDust();
    this.rig.snap();
    this.breakables.reset((inst) => this.drawBreakable(inst, null));
    this.people.reset((inst, m) => this.streamer.setMatrix(inst, m));
    if (this.freeDrive) {
      this.stage.freeDrive();
      this.hud.message('FREE DRIVE', 2, 'small');
    } else {
      this.stage.reset();
    }
    this.lastCount = -1;
    this.finishPilot = undefined;
    this.stoppedFor = 0;
    this.autopilot?.reset(0);
    // A restart inside the finished run's replay tail: keep that run's replay (encoded from its rows first).
    this.flushReplay();
    this.recorder.start();
    this.replayHeader = undefined;
    this.lastReplay = undefined;
    this.finishedAtFrame = -1;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.audio.setPaused(this.paused);
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      if (!this.frameLimit.due(now)) return;
      // rAF's timestamp can precede the performance.now() taken in start(): never step backwards.
      const dt = Math.min(MAX_FRAME, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      this.frame(dt);
    };
    requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    this.audio.setPaused(true);
  }

  setPaused(p: boolean): void {
    if (this.paused === p) return;
    // No pause menu over a finished run: the finish screen's buttons are the only way on. (Free drive's stage
    // phase is also 'finished', and it keeps the menu.)
    if (p && this.stage.phase === 'finished' && !this.freeDrive) return;
    this.paused = p;
    this.input.enabled = !p;
    this.audio.setPaused(p || !this.running);
    this.onPauseChange?.(p);
  }

  /** The page's loading bar for a restart (pages/play.ts): shown while the start's land, trees and props load. */
  restartLoad?: {
    begin(): void;
    progress(f: number, text: string): void;
    end(): void;
  };
  private restarting = false;

  /**
   * Back to the start. The car jumps to the line, so the land, trees and props there are not loaded yet: the stage
   * is held (loop stopped, countdown not running) behind the loading bar until the view is staged as at a load.
   */
  async restart(): Promise<void> {
    if (this.restarting) return;
    this.trackQuit('restart');
    this.opts.spawn = this.freeDrive ? this.opts.spawn : 'start';
    const hooks = this.restartLoad;
    if (!hooks || !this.running) {
      this.placeAtSpawn();
      this.setPaused(false);
      return;
    }
    this.restarting = true;
    hooks.begin();
    const loopWas = this.running;
    try {
      this.running = false;
      this.audio.setPaused(true);
      await paint();
      this.placeAtSpawn();
      this.setPaused(false);
      // The camera at the line (it only moves in frame()).
      this.frame(0);
      const spawn = this.world.spawn(this.opts.spawn);
      hooks.progress(0.05, 'Terrain');
      for (let i = 0; i < 400; i++) {
        const done = this.terrain.update(spawn.position, 40);
        hooks.progress(0.05 + 0.35 * Math.min(1, i / 30), 'Terrain');
        await frame();
        if (done) break;
      }
      this.roadCull.update(this.camera.position);
      hooks.progress(0.45, 'Vegetation & props');
      await this.streamer.loadView(this.camera.position, frame);
      hooks.progress(0.7, 'Trees');
      this.trees.updateNow(this.camera, this.rig.steady);
      this.farForest.fillNow(this.camera.position);
      this.canopy.update(performance.now(), undefined, Infinity);
      if (this.trunks) {
        this.trunks.update(this.camera.position, performance.now(), Infinity);
        setTrunkShadeMap(this.trunks.map);
      }
      await this.skyGrid?.fill(this.camera.position, frame);
      hooks.progress(0.9, 'First frame');
      await paint();
      this.frame(0);
      hooks.progress(1, 'Ready');
    } finally {
      this.restarting = false;
      if (loopWas) {
        this.running = false;
        this.start();
      }
      hooks.end();
    }
  }

  private gaugeState: TyreGaugeState = {
    temps: [0, 0, 0, 0],
    surfaces: [0, 0, 0, 0],
    window: TYRES.mixed.temp,
    brakes: [0, 0, 0, 0],
    discs: [0, 0, 0, 0],
    steer: 0,
    air: 0,
    track: 0,
  };

  /** HUD tyre temperatures (none without a climate / tyre). */
  private tyreGaugeState(): TyreGaugeState | undefined {
    const v = this.vehicle;
    if (!v.climate || !v.tyre) return undefined;
    const g = this.gaugeState;
    const temps = g.temps as number[];
    v.wheels.forEach((w, i) => {
      temps[i] = w.coreTemp;
      (g.surfaces as number[])[i] = w.surfaceTemp;
      (g.brakes as number[])[i] = brakeLevel(w.brakeTemp, w.brake);
      (g.discs as number[])[i] = w.brakeTemp;
    });
    g.window = TYRES[v.tyre].temp;
    g.steer = v.wheels[0].steerAngle;
    g.air = v.climate.air;
    g.track = trackTemp(v.climate, v.wheels[0].surface);
    return g;
  }

  /** Put the car back on the road (R / B button / touch + pause-menu button); costs a penalty while the stage runs. */
  resetToRoad(): void {
    const v = this.vehicle;
    if (this.paused || this.stage.phase === 'countdown') return;
    if (this.stage.phase === 'running') {
      // Back onto the stretch of stage around the progress (never a later leg).
      const along = this.stage.resetAlong(v.position.x, v.position.z);
      this.placeOnRoad(along);
      this.stage.rejoin(along);
      const penalty =
        v.up.y < FLIPPED_UP_Y ? PENALTY_RESET_FLIPPED : PENALTY_RESET;
      this.stage.addPenalty(penalty);
      this.hud.message(`RESET +${penalty}s`, 1.5, 'small bad');
    } else {
      const s = this.world.resetSpawn(
        v.position.x,
        v.position.z,
        this.stage.progress,
      );
      v.reset(s.position, s.heading);
      this.tyreMarks.breakStrips();
      this.rig.snap();
      this.recorder.markTeleport();
    }
  }

  private onAction(a: InputAction): void {
    const v = this.vehicle;
    // Photo mode owns the keys (game/photo/photo-ui.ts).
    if (this.photo) return;
    // Watching a replay: the replay UI owns the keys; only mute and telemetry pass.
    if (this.watching && a !== 'mute' && a !== 'telemetry') return;
    switch (a) {
      case 'pause':
        this.setPaused(!this.paused);
        break;
      case 'reset':
        this.resetToRoad();
        break;
      case 'camera':
        this.rig.next();
        saveSettings({ camera: this.rig.mode });
        break;
      case 'restart':
        // Input off = the results screen is up: it takes Enter itself (the focused button, else Drive again).
        if (
          this.input.enabled &&
          this.stage.phase === 'finished' &&
          !this.freeDrive
        )
          void this.restart();
        break;
      case 'shiftUp':
        v.drivetrain.automatic = false;
        v.drivetrain.shiftUp();
        break;
      case 'shiftDown':
        v.drivetrain.automatic = false;
        v.drivetrain.shiftDown();
        break;
      case 'toggleGearbox':
        v.drivetrain.automatic = !v.drivetrain.automatic;
        saveSettings({ automatic: v.drivetrain.automatic });
        this.hud.message(
          v.drivetrain.automatic ? 'AUTOMATIC' : 'MANUAL (Q/E)',
          1.2,
          'small',
        );
        break;
      case 'traction':
        if (this.car.physics.noTractionControl) {
          this.hud.message('NO TRACTION CONTROL', 1.2, 'small');
          break;
        }
        v.tractionControl = !v.tractionControl;
        saveSettings({ traction: v.tractionControl });
        this.hud.message(
          `TRACTION CONTROL ${v.tractionControl ? 'ON' : 'OFF'}`,
          1.2,
          'small',
        );
        break;
      case 'abs':
        if (this.car.physics.noAbs) {
          this.hud.message('NO ABS', 1.2, 'small');
          break;
        }
        v.abs = !v.abs;
        saveSettings({ abs: v.abs });
        this.hud.message(`ABS ${v.abs ? 'ON' : 'OFF'}`, 1.2, 'small');
        break;
      case 'telemetry':
        this.telemetry.toggle();
        break;
      case 'physicsDebug':
        this.forceLines.lines.visible = !this.forceLines.lines.visible;
        this.model.debug.visible = this.forceLines.lines.visible;
        break;
      case 'autopilot':
        if (this.autopilot) this.autopilot = undefined;
        else {
          this.autopilot = new Autopilot(this.world.stageRoad);
          this.autopilot.reset(this.stage.progress);
        }
        this.hud.message(
          this.autopilot ? 'AUTOPILOT' : 'AUTOPILOT OFF',
          1.2,
          'small',
        );
        break;
      case 'mute':
        this.hud.message(
          this.audio.toggleMute() ? 'MUTED' : 'SOUND ON',
          1,
          'small',
        );
        break;
    }
  }

  /** Put the car on the road centreline at `along`, facing the stage direction. */
  private placeOnRoad(along: number): void {
    const s = this.world.roadSpawn(along);
    this.vehicle.reset(s.position, s.heading);
    this.tyreMarks.breakStrips();
    this.autopilot?.reset(along);
    this.rig.snap();
    this.recorder.markTeleport();
  }

  /** Shared GA params of a ranked run (see src/shared/analytics.ts, DETAILS.md "Analytics"). */
  private runParams(): EventParams {
    return {
      game_level_name: this.world.stageDef.id,
      game_version: gameManifest.version,
      game_rally_car: this.car.id,
      game_rally_tyre: this.opts.tyre,
      game_rally_setup: this.opts.setup,
      game_rally_gearing: hasGearings(this.car.physics)
        ? this.opts.gearing
        : undefined,
      game_rally_times_version: timesVersion(this.world.stageDef.id),
      game_rally_season: this.season,
      game_rally_time_of_day:
        this.env.hour === undefined ? undefined : slotFor(this.env.hour).id,
    };
  }

  /**
   * GA `level_end` with game_success=false when a ranked run is left mid-stage (restart, menu,
   * portal, other spawn). Free drive is never tracked.
   */
  trackQuit(reason: string): void {
    if (this.freeDrive || this.stage.phase !== 'running') return;
    track('rally', 'level_end', {
      ...this.runParams(),
      game_success: false,
      game_reason: reason,
      game_time_s: seconds(this.stage.time),
      game_rally_progress_pct: Math.round(
        (100 * this.stage.progress) / this.world.stage.finish,
      ),
    });
  }

  private onStageEvent(e: StageEvent): void {
    if (e.type === 'go') {
      if (!this.freeDrive) track('rally', 'level_start', this.runParams());
      const wrong = this.wrongTyreSurface();
      if (wrong)
        this.hud.message(
          `GO!
${TYRES[this.opts.tyre].name} tyres on ${wrong}... hold on!`,
          2.5,
          'good',
        );
      else this.hud.message('GO!', 1, 'good');
    }
    if (e.type === 'cut') {
      this.placeOnRoad(e.along!);
      this.hud.message(
        `OFF STAGE +${PENALTY_CUT}s\nreset to the road`,
        2,
        'small bad',
      );
    }
    if (e.type === 'go' || e.type === 'split' || e.type === 'finish')
      this.soundEvents.beep = e.type;
    if (e.type === 'split' && e.missed) {
      this.hud.message(
        `MISSED SPLIT ${e.index! + 1}\n+${PENALTY_MISSED_GATE}s at the finish`,
        2.5,
        'small bad',
      );
    } else if (e.type === 'split') {
      const d =
        e.sectorDelta !== undefined ? `\n${formatDelta(e.sectorDelta)}` : '';
      this.hud.message(
        `SPLIT ${e.index! + 1}  ${formatTime(e.time!)}${d}`,
        2.5,
        // Gap and colour = this sector vs the best's sector (same as the HUD bar and chips), the time is the stage clock.
        `small ${e.sectorDelta !== undefined ? (e.sectorDelta <= 0 ? 'good' : 'bad') : ''}`,
      );
    }
    if (e.type === 'finish') {
      if (e.missedGates)
        this.hud.message(
          `FINISH\n${e.missedGates} missed ${e.missedGates > 1 ? 'gates' : 'gate'} +${e.missedGates * PENALTY_MISSED_GATE}s`,
          3.5,
          'small bad',
        );
      else this.hud.message('FINISH', 3, 'good');
      const run: RunRecord = {
        time: e.time!,
        car: this.car.id,
        livery: this.opts.livery,
        tyre: this.opts.tyre,
        susp: this.opts.setup,
        ...(hasGearings(this.car.physics) ? { gear: this.opts.gearing } : {}),
        splits: [...this.stage.splitTimes],
        ...(e.penalty ? { penalty: e.penalty } : {}),
        season: this.season,
        ...(this.env.hour !== undefined ? { hour: this.env.hour } : {}),
        ...(this.env.weather !== 'dry' ? { weather: this.env.weather } : {}),
        ver: timesVersion(this.world.stageDef.id),
        carVer: carTimesVersion(this.car.id),
        date: Date.now(),
      };
      // Free drive runs don't count.
      const ranked = !this.freeDrive;
      const board = ranked
        ? recordTime(
            this.world.stageDef.id,
            CARS.map((c) => c.id),
            run,
          )
        : loadTimes(
            this.world.stageDef.id,
            CARS.map((c) => c.id),
          );
      if (ranked) {
        const params = this.runParams();
        track('rally', 'level_end', {
          ...params,
          game_success: true,
          game_time_s: seconds(e.time!),
          game_rally_penalty_s: e.penalty || 0,
          game_rally_new_best: e.delta === undefined || e.delta < 0,
        });
        // GA4 score event: lower is better here (stage time in ms).
        track('rally', 'post_score', {
          ...params,
          game_score: Math.round(e.time! * 1000),
          game_character: this.car.id,
        });
      }
      this.replayHeader = this.makeReplayHeader(run);
      this.finishedAtFrame = this.recorder.frames;
      this.onFinish?.(e.time!, e.delta, run, board);
    }
  }

  /** The replay file header of this run (`run` = the finished run's record; none = a run still going). */
  private makeReplayHeader(run?: RunRecord): ReplayHeader {
    const st = this.world.stageDef;
    const ref = this.stage.referenceSectorTimes();
    return {
      format: REPLAY_FORMAT,
      game: gameManifest.version,
      stage: st.id,
      map: this.world.map.id,
      car: this.car.id,
      livery: this.opts.livery,
      tyre: this.opts.tyre,
      setup: this.opts.setup,
      gearing: this.opts.gearing,
      season: this.season,
      ...(this.env.hour !== undefined ? { hour: this.env.hour } : {}),
      ...(this.env.weather !== 'dry' ? { weather: this.env.weather } : {}),
      stageVer: timesVersion(st.id),
      carVer: carTimesVersion(this.car.id),
      date: run?.date ?? Date.now(),
      ...(run ? { time: run.time } : {}),
      ...(run?.penalty ? { penalty: run.penalty } : {}),
      splits: [...(run?.splits ?? this.stage.splitTimes)],
      ...(ref ? { refSectors: ref } : {}),
      stride: this.recorder.stride,
      hz: PHYSICS_HZ,
      frames: this.recorder.frames,
      ...(this.freeDrive ? { free: true } : {}),
    };
  }

  /**
   * A finished run still in its replay tail (restart, leaving the page): end the recording now and encode / save it.
   * Resolves when the save is done (or there was nothing to save).
   */
  flushReplay(): Promise<unknown> {
    if (this.replayHeader && !this.lastReplay) this.finishReplay();
    return this.lastReplay?.catch(() => undefined) ?? Promise.resolve();
  }

  /** The finished run's recording is complete: encode it, save it (ranked runs) and tell the page. */
  private finishReplay(): void {
    if (!REPLAYS_ENABLED) return;
    if (this.recorder.stopped && this.lastReplay) return;
    this.recorder.stopped = true;
    // Longer than the recording limit (recorder.ts MAX_SECONDS): no replay for this run.
    if (this.recorder.full) return;
    const header = this.replayHeader ?? this.makeReplayHeader();
    const rows = this.recorder.snapshot();
    const ranked = !this.freeDrive && !!this.replayHeader;
    const p = encodeReplay(header, rows).then(async (file) => {
      const saved = ranked ? await saveReplay(file) : false;
      this.onReplayReady?.(file, saved);
      return file;
    });
    p.catch((e) => console.warn('replay: not encoded', e));
    this.lastReplay = p;
    // The TV cameras, in slices while the results show: Watch replay opens at once.
    if (!this.freeDrive) void tvCamerasFor(this.world);
  }

  /** The current run as a replay file (still running: up to now; console `__rally.replay`). */
  async currentReplay(): Promise<Uint8Array> {
    if (this.lastReplay) return this.lastReplay;
    return encodeReplay(
      this.replayHeader ?? this.makeReplayHeader(),
      this.recorder.snapshot(),
    );
  }

  /**
   * Watch a replay (default: the run just finished; its recording ends here if the tail is still going). The stage and
   * car must be this page's: a replay of another stage or car opens by loading that stage (pages/play.ts).
   */
  async watchReplay(file?: Uint8Array): Promise<ReplaySession> {
    if (!REPLAYS_ENABLED) throw new Error('replays are off');
    if (!file && this.recorder.full)
      throw new Error('run longer than the replay limit');
    if (!file && this.replayHeader) this.finishReplay();
    const f = file ?? (await this.currentReplay());
    const session = await ReplaySession.open(
      f,
      this.world,
      this.camera,
      this.car,
    );
    const h = session.track.header;
    if (h.stage !== this.world.stageDef.id || h.car !== this.car.id)
      throw new Error(
        `replay of ${h.stage} / ${h.car}, this page drives ${this.world.stageDef.id} / ${this.car.id}`,
      );
    this.watching?.director.snap();
    this.watching = session;
    this.input.enabled = false;
    // The replay draws its own marks and dust from its start (no doubled marks over the run's).
    this.tyreMarks.clear();
    this.resetTyreDust();
    this.breakables.reset((inst) => this.drawBreakable(inst, null));
    this.hud.el.classList.add('replay');
    this.audio.setPaused(false);
    this.onReplayChange?.(true);
    return session;
  }

  /**
   * Open photo mode (game/photo/): over the pause menu or a replay (the replay pauses). The camera orbits the car with
   * its own lens; the HUD hides. `exitPhoto` puts the game's camera back.
   */
  enterPhoto(): PhotoMode {
    if (this.photo) return this.photo;
    if (this.watching) this.watching.playing = false;
    this.photo = new PhotoMode(this.camera, this.model.root, (x, z) =>
      this.world.heightAt(x, z),
    );
    if (!this.post)
      this.photoPost = createPostFx(
        this.renderer,
        this.scene,
        this.camera,
        this.opts.quality.antialias,
        {
          night: this.env.lightNeed >= LIGHTS_MIN_NEED ? this.env.lightNeed : 0,
        },
      );
    if (this.photoPost) this.photoPost.overlay = this.glare?.overlay ?? null;
    this.photoScale = this.renderScale;
    this.setRenderScale(1);
    this.env.heldTime = this.env.time;
    this.hud.el.classList.add('photo');
    return this.photo;
  }

  exitPhoto(): void {
    const p = this.photo;
    if (!p) return;
    this.photo = undefined;
    this.env.heldTime = undefined;
    // A picture still being drawn is dropped (it would be of the game's own view).
    this.photoShot?.(null);
    this.photoShot = undefined;
    this.photoLens = undefined;
    p.restore();
    this.updateParticleScale();
    this.post?.set({ photo: null });
    this.post?.releaseShutter();
    this.photoPost?.dispose();
    this.photoPost = undefined;
    // (before the scale: it sizes the canvas too)
    this.endPictureSize();
    this.setRenderScale(this.photoScale);
    this.hud.el.classList.remove('photo');
    if (this.watching) this.watching.director.snap();
  }

  /** The canvas back at the size it had before a picture, if one enlarged it. */
  private endPictureSize(): void {
    if (!this.photoRatio) return;
    this.renderer.setPixelRatio(this.photoRatio);
    this.photoRatio = 0;
    this.renderer.domElement.dispatchEvent(new CustomEvent('resized'));
  }

  /** Photo mode motion blur: the shutter time (s) when there is motion to blur, else 0. */
  private photoMotion(): number {
    const s = this.photo!.settings.shutter;
    if (s <= 0) return 0;
    const v = this.vehicle;
    const moving =
      v.velocity.lengthSq() > 0.01 ||
      v.angularVelocity.lengthSq() > 1e-4 ||
      v.wheels.some((w) => Math.abs(w.omega) > 0.5);
    return moving ? s : 0;
  }

  /**
   * Motion blur images across the shutter: the longest streak in px over the step size. The fastest points are a
   * wheel's rim (its own turning, plus the car's speed when the camera holds still) at the wheel nearest the camera,
   * and the car's turn over ~2.5 m.
   */
  private photoSamples(shutter: number): number {
    const v = this.vehicle;
    const cam = this.camera;
    const root = this.model.root;
    const h = this.renderer.domElement.height;
    const fpx = h / (2 * Math.tan((cam.fov * Math.PI) / 360));
    let d = cam.position.distanceTo(root.position);
    let rim = 0;
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      rim = Math.max(rim, Math.abs(w.omega) * w.radius);
      d = Math.min(
        d,
        cam.position.distanceTo(
          root.localToWorld(this.photoAxis.copy(this.model.wheelPos[i])),
        ),
      );
    }
    const car = v.velocity.length();
    const speed = Math.max(
      this.photo?.settings.follow === 'ground' ? car + rim : Math.max(car, rim),
      v.angularVelocity.length() * 2.5,
    );
    const px = ((speed * shutter) / Math.max(0.5, d)) * fpx;
    const q = this.photoShot ? PHOTO_BLUR.picture : PHOTO_BLUR.preview;
    return Math.max(PHOTO_BLUR.min, Math.min(q.max, Math.ceil(px / q.stepPx)));
  }

  /** True when the camera or the shutter changed since the last frame (the motion blur starts over). */
  private photoViewChanged(shutter: number): boolean {
    const cam = this.camera;
    const now = [
      ...cam.position.toArray(),
      ...cam.quaternion.toArray(),
      cam.fov,
      cam.aspect,
      shutter,
      this.photo?.settings.follow === 'ground' ? 1 : 0,
    ];
    const was = this.photoView;
    const changed =
      was.length !== now.length || now.some((x, i) => x !== was[i]);
    was.length = 0;
    was.push(...now);
    return changed;
  }

  private readonly photoBase = {
    pos: new Vector3(),
    quat: new Quaternion(),
    cam: new Vector3(),
    spin: [0, 0, 0, 0],
    saved: false,
  };
  private readonly photoQ = new Quaternion();
  private readonly photoAxis = new Vector3();

  /**
   * One image of the motion blur: the car moved `dt` s along its velocity, turned by its rotation and the wheels
   * spun; the camera pans with it when the car is to stay sharp. `null` puts everything back.
   */
  private posePhotoSample(dt: number | null): void {
    const b = this.photoBase;
    const root = this.model.root;
    const cam = this.camera;
    if (!b.saved) {
      b.pos.copy(root.position);
      b.quat.copy(root.quaternion);
      b.cam.copy(cam.position);
      for (let i = 0; i < 4; i++) b.spin[i] = this.model.wheelSpin[i];
      b.saved = true;
    }
    const v = this.vehicle;
    const t = dt ?? 0;
    root.position.copy(b.pos).addScaledVector(v.velocity, t);
    const w = v.angularVelocity.length();
    if (w > 1e-6 && t !== 0) {
      this.photoQ.setFromAxisAngle(
        this.photoAxis.copy(v.angularVelocity).divideScalar(w),
        w * t,
      );
      root.quaternion.copy(b.quat).premultiply(this.photoQ);
    } else root.quaternion.copy(b.quat);
    for (let i = 0; i < 4; i++)
      this.model.wheelSpin[i] = b.spin[i] + v.wheels[i].omega * t;
    this.model.syncWheels();
    cam.position.copy(b.cam);
    if (this.photo?.settings.follow === 'car')
      cam.position.addScaledVector(v.velocity, t);
    if (dt === null) b.saved = false;
  }

  /** The next frame as a JPEG, rendered at up to PHOTO_LONG_EDGE px (photo mode's Take photo). */
  takePhoto(): Promise<Blob | null> {
    return new Promise((resolve) => {
      const prev = this.photoShot;
      if (!prev) this.photoProgress = 0;
      this.photoShot = (b) => {
        prev?.(b);
        resolve(b);
      };
    });
  }

  /** The body's dirt (game/tyre-dust.ts `bodyDirt`) and where the body is, for its shading; after the model moved. */
  private updateCarDirt(): void {
    const p = this.car.physics;
    this.model.body.updateWorldMatrix(true, false);
    this.dirtBox.set(p.length / 2, p.height, p.width / 2);
    this.dirtWheel.set(p.front.z, p.rear.z, p.wheelRadius, this.tyreDust.wear);
    setCarWipers(this.model.wiperSweeps);
    setCarDirt(
      this.tyreDust.bodyDirt,
      this.tyreDust.bodyColor,
      this.model.body.matrixWorld,
      this.dirtBox,
      this.dirtWheel,
    );
  }

  /** Clean tyres (spawn, a replay's start). */
  private resetTyreDust(): void {
    this.tyreDust.reset();
    this.wipers.reset();
    this.model.setWipers(0);
    this.model.setTyreDust(0, this.tyreDust.color);
  }

  /** Back to the stage: the car stays where the replay left it, at rest. */
  exitReplay(): void {
    const r = this.watching;
    if (!r) return;
    this.watching = undefined;
    const v = this.vehicle;
    r.track.apply(r.duration, 0, v);
    v.velocity.set(0, 0, 0);
    v.angularVelocity.set(0, 0, 0);
    for (const w of v.wheels) w.omega = 0;
    v.holding = true;
    this.autopilot?.reset(this.stage.progress);
    this.tyreMarks.breakStrips();
    this.rig.snap();
    this.hud.el.classList.remove('replay', 'clean');
    this.audio.setPaused(this.paused || !this.running);
    this.onReplayChange?.(false);
  }

  /** A replay export is rendering (`exportReplay`): background work gets its full slice every frame. */
  private exporting = false;

  /**
   * Export a section (replay seconds `from`-`to`) of the replay being watched (game/replay/export.ts): the game loop
   * stops and every frame is rendered at a fixed 1 / EXPORT_FPS step at exactly `size`, with the current camera choice,
   * into the writer `open` makes for the canvas. Before the section the replay holds still until the ground, objects
   * and trees around the camera are loaded, then a short run-up (not in the file) lets the cameras and dust settle.
   * `onStatus` reports each step. Resolves with the writer's file, or null (cancelled, nothing to encode with, or the
   * writer saved it itself).
   */
  async exportReplay(opts: {
    from: number;
    to: number;
    size: ExportSize;
    open: (canvas: HTMLCanvasElement) => Promise<ExportWriter | null>;
    onStatus?: (s: ExportStatus) => void;
    signal?: AbortSignal;
  }): Promise<Blob | null> {
    const r = this.watching;
    if (!r) throw new Error('no replay open');
    const step = 1 / EXPORT_FPS;
    const from = Math.max(0, Math.min(r.duration, opts.from));
    const to = Math.max(from, Math.min(r.duration, opts.to));
    const total = Math.max(1, Math.round((to - from) * EXPORT_FPS));
    const wasRunning = this.running;
    const saved = {
      time: r.time,
      speed: r.speed,
      scale: this.renderScale,
      auto: this.autoScale,
    };
    const status = opts.onStatus ?? (() => {});
    const t0 = performance.now();
    const times: string[] = [];
    let lap = t0;
    const mark = (what: string) => {
      const now = performance.now();
      times.push(`${what} ${((now - lap) / 1000).toFixed(1)} s`);
      lap = now;
    };
    const yieldTask = () => new Promise<void>((res) => setTimeout(res, 0));
    // Wait for the GPU to finish what it was given (a 1-pixel read back): before the section nothing reads the canvas,
    // so the run-up piles up on the GPU and the first encoded frame would wait for all of it.
    const gl = glOf(this.renderer);
    const px = new Uint8Array(4);
    const gpuSync = () => {
      if (!gl) return;
      const fb = gl.getParameter(
        gl.FRAMEBUFFER_BINDING,
      ) as WebGLFramebuffer | null;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    };
    const aborted = () => !!opts.signal?.aborted;
    // A frame of the video: the world's clock turns with it, and nothing is missing while its shader compiles.
    const gpu = gpuBackend();
    const draw = (dt: number) => {
      stepWorldClock(step);
      this.frame(dt);
    };
    this.stop();
    this.exporting = true;
    holdWorldClock();
    gpu?.compileInBackground(false);
    this.autoScale = false;
    this.setRenderScale(1);
    fixRenderSize(this.renderer, { w: opts.size.w, h: opts.size.h });
    // Silent from here: the run-up's calls go to a tape that is thrown away.
    this.audio.setTape(new AudioTape());
    let out: ExportWriter | null = null;
    try {
      status({ phase: 'encoder' });
      await yieldTask();
      out = await opts.open(this.renderer.domElement);
      mark('encoder');
      if (!out || aborted()) {
        await out?.cancel();
        return null;
      }
      // Hold still before the section until the streaming has caught up (a few quiet frames in a row).
      const runUp = Math.round(Math.min(from, EXPORT_RUN_UP) * EXPORT_FPS);
      r.speed = 1;
      r.playing = false;
      r.seek(from - runUp * step);
      let quiet = 0;
      for (
        let i = 0;
        i < EXPORT_SETTLE_MAX && quiet < EXPORT_SETTLE_QUIET;
        i++
      ) {
        draw(0);
        const busy =
          this.terrain.pending > 0 ||
          this.streamer.busy ||
          this.trees.busy ||
          !!gpu?.compiling();
        quiet = busy ? 0 : quiet + 1;
        if (i % 4 === 3) {
          status({ phase: 'stage', left: this.terrain.pending });
          await yieldTask();
          if (aborted()) {
            await out.cancel();
            return null;
          }
        }
      }
      mark('loading');
      r.playing = true;
      for (let i = 0; i < runUp; i++) {
        draw(step);
        if (i % 8 === 7) {
          status({ phase: 'runup', done: (i + 1) / runUp });
          await yieldTask();
        }
      }
      // Once, before the section: let the GPU finish the run-up it was given, so frame 1 doesn't wait for it.
      gpuSync();
      await gpu?.settled(this.renderer);
      mark('run-up');
      const tape = new AudioTape();
      this.audio.setTape(tape);
      for (let i = 0; i < total; i++) {
        if (aborted()) {
          await out.cancel();
          return null;
        }
        r.playing = true;
        draw(step);
        tape.next();
        // Straight after the render: the canvas is cleared once the page composites it.
        await out.frame(i);
        status({ phase: 'frames', done: i + 1, total });
        if (i % 4 === 3) await yieldTask();
      }
      mark(`${total} frames`);
      this.audio.setTape(undefined);
      status({ phase: 'sound' });
      await yieldTask();
      const sound = await renderAudioTape(
        tape,
        this.car,
        this.soundWeather,
        EXPORT_FPS,
      );
      mark('sound');
      status({ phase: 'file' });
      await yieldTask();
      const file = await out.finish(sound);
      mark('file');
      console.info(
        `replay export ${opts.size.w}x${opts.size.h}, ${total} frames in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${times.join(', ')}`,
      );
      return file;
    } catch (e) {
      await out?.cancel().catch(() => {});
      throw e;
    } finally {
      this.audio.setTape(undefined);
      this.exporting = false;
      runWorldClock();
      gpu?.compileInBackground(true);
      fixRenderSize(this.renderer, null);
      this.autoScale = saved.auto;
      this.setRenderScale(saved.scale);
      r.speed = saved.speed;
      r.playing = false;
      r.seek(saved.time);
      if (wasRunning) this.start();
    }
  }

  /** Replay frame: pose the car at the replay's time; knocked-over posts, people and tyre marks follow it. */
  private replayStep(dt: number): void {
    const r = this.watching!;
    const v = this.vehicle;
    this.input.poll();
    r.advance(dt);
    if (r.jumped && r.wentBack) {
      this.breakables.reset((inst) => this.drawBreakable(inst, null));
      this.tyreMarks.clear();
      this.resetTyreDust();
    }
    const teleport = r.track.apply(r.time, r.dt, v);
    if (teleport || r.jumped) {
      this.tyreMarks.breakStrips();
      r.director.snap();
    }
    r.clock.update(r.time);
    this.audio.setPaused(!r.playing);
    if (r.dt > 0) this.knockPosts(r.dt);
    this.people.update(
      Math.abs(r.dt),
      v.position.x,
      v.position.z,
      v.velocity.x,
      v.velocity.z,
      (inst, m) => this.streamer.setMatrix(inst, m),
    );
  }

  /**
   * Dev helper: run N frames synchronously and report CPU+GPU ms per frame
   * (works even when the tab is in the background). Call from the console:
   *   await __rally.benchmark(120)
   */
  async benchmark(frames = 120): Promise<{
    msPerFrame: number;
    /** Slowest single frame (CPU side incl. streaming work), ms. */
    worstMs: number;
    calls: number;
    triangles: number;
  }> {
    const t0 = performance.now();
    let worst = 0;
    for (let i = 0; i < frames; i++) {
      const f0 = performance.now();
      // (WebGPU adds up what the frames of one task draw)
      if (i === frames - 1) this.renderer.info.reset();
      this.frame(1 / 60);
      worst = Math.max(worst, performance.now() - f0);
    }
    const drawn = drawnBy(this.renderer);
    await this.gpuDone();
    return {
      msPerFrame: (performance.now() - t0) / frames,
      worstMs: worst,
      ...drawn,
    };
  }

  /** One frame from start to finish with nothing else under way (ms): page and graphics card, not held to the screen's rate. */
  async frameAlone(): Promise<number> {
    const t0 = performance.now();
    this.frame(1 / 60);
    await this.gpuDone();
    return performance.now() - t0;
  }

  /** Until the graphics card is through with every frame so far (game/tree-bench.ts `waitForGpu`). */
  private async gpuDone(): Promise<void> {
    waitForGpu(glOf(this.renderer));
    await gpuBackend()?.settled(this.renderer);
  }

  /**
   * Tree benchmark (trees/Performance.md#benchmark): the camera flies a fixed path from the stage start along the
   * road (`step` m per frame), every frame finished on the GPU (`gpuDone`, so vsync does not hide the cost), first
   * with the trees, then (`withoutTrees`) the same path with them hidden; the difference is the trees' own cost.
   * Each run starts after a warm-up pass over the path. Writes the report to a JSON file and returns it:
   *   await __rally.treeBenchmark()
   */
  async treeBenchmark(
    opts: {
      frames?: number;
      step?: number;
      withoutTrees?: boolean;
      download?: boolean;
      gpuTimer?: boolean;
      /** An earlier report to compare with (the change in every figure lands in `comparison`). */
      compare?: TreeBenchReport;
      machine?: string;
    } = {},
  ): Promise<TreeBenchReport> {
    const frames = opts.frames ?? 1200;
    const step = opts.step ?? 0.5;
    const wasRunning = this.running;
    this.stop();
    const path = benchPath(this.world, frames, step);
    const yieldFrame = () => new Promise<void>((r) => setTimeout(r, 0));
    const runs: BenchRun[] = [];
    for (const trees of opts.withoutTrees === false ? [true] : [true, false]) {
      this.trees.group.visible = trees;
      // Warm-up: stream terrain, scatter and tree batches along the path.
      for (let i = 0; i < frames; i += 8) {
        this.benchFrame(path.poses[i], trees, 40);
        if (i % 64 === 0) await yieldFrame();
      }
      // Start settled at the first pose, as after a stage load (not with the batches of the path's far end).
      this.benchFrame(path.poses[0], trees, 40);
      if (trees) this.trees.updateNow(this.camera);
      await this.gpuDone();
      // Frame times with the GPU timer off: its queries stall the pipeline now and then (they would show as spikes).
      this.trees.measure = false;
      const times: number[] = [];
      const select: number[] = [];
      let active = 0;
      let activePeak = 0;
      const detail: SpikeFrame[] = [];
      for (let i = 0; i < frames; i++) {
        const t0 = performance.now();
        const programs = this.renderer.info.programs?.length ?? 0;
        this.benchFrame(path.poses[i], trees, 2.5);
        const t1 = performance.now();
        await this.gpuDone();
        times.push(performance.now() - t0);
        const c = this.trees.current;
        if (trees) {
          select.push(c.selectMs);
          active += c.active;
          activePeak = Math.max(activePeak, c.active);
        }
        detail.push({
          frame: i,
          ms: Math.round(times[times.length - 1] * 100) / 100,
          cpuMs: Math.round((t1 - t0) * 100) / 100,
          steps: { ...this.benchSteps },
          gpuWaitMs:
            Math.round((t0 + times[times.length - 1] - t1) * 100) / 100,
          treeCpuMs: trees ? Math.round((c.selectMs + c.jobMs) * 100) / 100 : 0,
          programs: (this.renderer.info.programs?.length ?? 0) - programs,
          allocs: trees ? c.allocs : 0,
          uploadBytes: trees ? c.uploadBytes : 0,
          repacks: trees ? c.repacks : 0,
          commit: trees && c.commit,
        });
        if (i % 60 === 59) await yieldFrame();
      }
      // Tree GPU time: a second pass over every 4th pose with the timer on.
      let gpu: number[] = [];
      let pass = { main: [] as number[], shadow: [] as number[] };
      if (trees && this.trees.timer?.available && opts.gpuTimer !== false) {
        this.trees.measure = true;
        this.trees.update(this.camera);
        this.trees.timer.takeSamples();
        for (let i = 0; i < frames; i += 4) {
          this.benchFrame(path.poses[i], trees, 2.5);
          await this.gpuDone();
          if (i % 120 === 0) await yieldFrame();
        }
        this.trees.update(this.camera);
        gpu = this.trees.timer.takeSamples();
        pass = this.trees.timer.takePassSamples();
        this.trees.measure = false;
      }
      const run = summarize(trees, times, gpu, select);
      const mean = (a: number[]) =>
        a.length
          ? Math.round((a.reduce((s, x) => s + x, 0) / a.length) * 100) / 100
          : NaN;
      run.spikes = detail.filter((d) => d.ms > run.avgMs * 3);
      if (trees) {
        run.active = Math.round(active / frames);
        run.activePeak = activePeak;
        run.treeMainGpuMs = mean(pass.main);
        run.treeShadowGpuMs = mean(pass.shadow);
      }
      runs.push(run);
    }
    this.trees.group.visible = true;
    this.trees.measure = false;
    const size = this.renderer.getDrawingBufferSize(new Vector2());
    const report: TreeBenchReport = {
      stage: this.world.map.id,
      quality: this.opts.quality.name,
      resolution: `${size.x}x${size.y}`,
      pixelRatio: this.renderer.getPixelRatio(),
      gpu: gpuName(this.renderer),
      date: new Date().toISOString(),
      path: { start: path.start, metres: frames * step, step },
      loadMs: Math.round(this.loadMs),
      treeLoad: { ...this.treeLibrary.stats },
      runs,
      treeCostMs:
        runs.length > 1
          ? Math.round((runs[0].avgMs - runs[1].avgMs) * 100) / 100
          : null,
      result: checkBudget(runs, this.treeLibrary.stats.totalMs),
      machine: [
        opts.machine,
        navigator.platform,
        `${navigator.hardwareConcurrency} threads`,
      ]
        .filter(Boolean)
        .join(', '),
      mitigations: this.trees.mitigations(),
    };
    if (opts.compare) report.comparison = compareReports(opts.compare, report);
    console.table(runs);
    console.log('tree benchmark', report);
    if (opts.download !== false) writeReport(report);
    this.placeAtSpawn();
    if (wasRunning) this.start();
    return report;
  }

  /** One benchmark frame: camera on the path, world streaming, render (no car / physics / effects). */
  /** ms per step of the last benchmark frame (where a spike frame's CPU time went). */
  benchSteps: Record<string, number> = {};

  private benchFrame(
    pose: { pos: Vector3; look: Vector3 },
    trees: boolean,
    terrainBudget: number,
  ): void {
    const steps = this.benchSteps;
    let t = performance.now();
    const lap = (k: string) => {
      const n = performance.now();
      steps[k] = Math.round((n - t) * 10) / 10;
      t = n;
    };
    const cam = this.camera;
    cam.position.copy(pose.pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(pose.look);
    cam.fov = 65;
    cam.updateProjectionMatrix();
    this.terrain.update(cam.position, terrainBudget);
    lap('terrain');
    this.roadCull.update(cam.position);
    this.streamer.update(cam.position);
    this.grass?.fill(cam, 1);
    lap('scatter');
    if (trees) this.trees.update(cam);
    lap('trees');
    const dir = cam.getWorldDirection(this.camDir);
    const halfFov = Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect);
    this.streamer.setView({
      yaw: Math.atan2(dir.z, dir.x),
      half: halfFov + VIEW_MARGIN,
    });
    this.placeShadows(cam.position, dir);
    this.env.follow(cam.position);
    this.updateCanopy();
    this.placePlants(cam, trees);
    lap('env');
    this.renderer.render(this.scene, cam);
    lap('render');
  }

  /** Smoothed time between frames and CPU time of a frame without its background work (ms; `frameSlack`). */
  private frameInterval = 1000 / 60;
  private frameWork = 6;
  /** This frame's time left for background work (ms), spent in order: terrain, objects, the tree job, the canopy. */
  private slack = 0;

  /**
   * Time the frame rate leaves for background work this frame (ms): 85 % of the time between frames less the frame's
   * own work, 0.5-8. Terrain, objects, the tree job and the canopy share it, so at 120+ fps their slices no longer
   * add up past the frame (a fixed 2.5 ms terrain slice was the most common cause of a slow frame); each still makes
   * a little progress, and the ground near the car is built whatever it costs (terrain-renderer `URGENT_MS`).
   */
  private frameSlack(dt: number): number {
    if (this.exporting) return 8;
    if (dt > 0) this.frameInterval += (dt * 1000 - this.frameInterval) * 0.1;
    return Math.min(
      8,
      Math.max(0.5, this.frameInterval * 0.85 - this.frameWork),
    );
  }

  private frame(dt: number): void {
    const t0 = performance.now();
    const v = this.vehicle;
    // --- input + physics --------------------------------------------------------
    const replay = this.watching;
    if (replay) this.replayStep(dt);
    else if (!this.paused) {
      const lat = v.velocity.dot(v.right);
      const lon = v.velocity.dot(v.forward);
      const slip =
        Math.hypot(lat, lon) > 2 ? Math.atan2(lat, Math.abs(lon)) : 0;
      const c = this.input.update(dt, {
        speed: lon,
        slipAngle: slip,
        maxSteer: (v.def.maxSteerDeg * Math.PI) / 180,
        frontTravel: v.frontTravel(),
        frontPeakAngle: v.frontPeakAngle(),
      });
      v.controls.throttle = c.throttle;
      v.controls.brake = c.brake;
      v.controls.steer = c.steer;
      v.controls.handbrake = c.handbrake;
      if (this.stage.phase === 'countdown') {
        // Held on the line: rev it, but don't roll.
        v.parked = true;
        const n = Math.ceil(this.stage.countdown);
        if (n !== this.lastCount && n > 0) {
          this.hud.message(String(n), 0.9);
          this.soundEvents.beep = 'count';
          this.lastCount = n;
        }
      }
      if (this.stage.phase !== 'countdown') v.parked = false;
      this.acc += dt;
      let steps = 0;
      while (this.acc >= STEP && steps < MAX_STEPS) {
        // AI drivers update at the physics rate (same as the headless tests).
        if (this.autopilot) this.autopilot.drive(v, v.controls);
        if (this.stage.phase === 'finished' && !this.freeDrive)
          this.finishStop(v);
        v.step(STEP);
        this.impact = Math.max(this.impact, v.impact);
        this.stage.update(
          STEP,
          v.position.x,
          v.position.z,
          v.forward.x,
          v.forward.z,
          v.speed,
        );
        this.recorder.step(v, this.stage);
        this.acc -= STEP;
        steps++;
      }
      // Slow-mo instead of a death spiral; keep the remainder (< 1 step) so the interpolated car never steps back.
      if (steps === MAX_STEPS) this.acc = Math.min(this.acc, STEP);
      // The replay records on past the finish while the car stops, then is encoded (after the physics).
      if (
        this.finishedAtFrame >= 0 &&
        !this.recorder.stopped &&
        this.recorder.frames - this.finishedAtFrame >
          (REPLAY_TAIL * PHYSICS_HZ) / this.recorder.stride
      )
        this.finishReplay();
      this.knockPosts(dt);
      this.people.update(
        dt,
        v.position.x,
        v.position.z,
        v.velocity.x,
        v.velocity.z,
        (inst, m) => this.streamer.setMatrix(inst, m),
      );
    } else this.input.poll();
    const tPhysics = performance.now();
    const alpha = this.paused || replay ? 1 : this.acc / STEP;
    // Effects and the camera run on replay time (slow motion, pause, scrubbing).
    const fdt = replay ? Math.max(0, replay.dt) : dt;

    // --- car model + camera -------------------------------------------------------------
    this.model.updateFromVehicle(v, alpha);
    this.contactShadow.update(this.model.root);
    this.updateCarDirt();
    // In reverse gear the throttle key brakes (see Vehicle.resolvePedals), so that is the brake lamp's pedal.
    const reversing = v.drivetrain.gear === -1;
    const brakePedal = reversing ? v.controls.throttle : v.controls.brake;
    this.model.setBrake(brakePedal, reversing);
    if (this.headlights || this.tailTintAt)
      this.lightParticlesByLamps(brakePedal);
    this.renderPos.copy(this.model.root.position);
    this.renderFwd.set(0, 0, 1).applyQuaternion(this.model.root.quaternion);
    this.renderUp.set(0, 1, 0).applyQuaternion(this.model.root.quaternion);
    // Paused: the camera freezes where it is (the rig would keep carrying it at the car's frozen velocity).
    // The camera holds still while a picture's motion blur is drawn (several frames).
    if (this.photo) {
      if (!this.photoShot) this.photo.update();
    } else if (replay)
      replay.director.update(
        replay.dt,
        v,
        this.renderPos,
        this.renderFwd,
        this.renderUp,
      );
    else if (!this.paused)
      this.rig.update(
        dt,
        v,
        this.renderPos,
        this.renderFwd,
        this.renderUp,
        this.input.look,
      );
    if (Math.abs(this.camera.fov - this.lastFov) > 0.5)
      this.updateParticleScale();
    // Tyre detail (tyre-lod.ts): full tread at rest / close, smeared tread at speed, cheap tyres far from the camera.
    // In a replay the wheels turn at the playback rate: paused (photo) = full detail, slow motion = less smear.
    // Photo mode: full detail (its own motion blur spins the real tread).
    const playback = this.photo ? 0 : replay ? (dt > 0 ? fdt / dt : 0) : 1;
    const camDistance = this.camera.position.distanceTo(this.renderPos);
    this.model.setTyreLod(v.speed * 3.6 * playback, camDistance);
    this.model.setWheelTurn(dt * playback);
    // From the hood or the bumper the crew is behind the camera: not drawn, and not built in full for it.
    const ahead =
      !this.photo &&
      !replay &&
      (this.rig.mode === 'hood' || this.rig.mode === 'bumper');
    this.model.setGlassDepth(
      !(ahead && (this.rain || (this.post && this.post.opts.motion > 0))),
    );
    this.rain?.setInside(ahead && this.rig.mode === 'hood');
    this.crew?.update(ahead ? Infinity : camDistance, dt * playback);
    this.crew?.steer(this.model.steeringAngle);
    this.crew?.drive(v.drivetrain.gear, v.controls.handbrake);
    if (this.crew) this.crew.group.visible = !ahead;

    // --- streaming ----------------------------------------------------------------------------
    const camPos = this.camera.position;
    const tCamera = performance.now();
    this.slack = this.frameSlack(dt);
    this.terrain.update(camPos, Math.min(2.5, this.slack));
    this.farRoads.update(camPos, Math.min(2, this.slack));
    this.roadCull.update(camPos);
    const tTerrain = performance.now();
    this.slack -= tTerrain - tCamera;
    this.streamer.update(camPos, Math.min(8, Math.max(1, this.slack)));
    // (a video waits for the grass: on this thread, not when the worker has it)
    if (this.exporting) this.grass?.fill(this.camera, 50, true);
    else this.grass?.fill(this.camera, Math.min(1, Math.max(0.2, this.slack)));
    const tObjects = performance.now();
    this.slack -= tObjects - tTerrain;
    this.trees.setJobBudget(Math.min(1.5, Math.max(0.3, this.slack)));
    this.trees.update(
      this.camera,
      this.photo
        ? this.camera.position
        : replay
          ? replay.director.rig.steady
          : this.rig.steady,
    );
    const tTrees = performance.now();
    const treeJob = this.trees.current.jobMs;
    this.slack -= treeJob;
    // Far scatter: draw only the instances inside the camera's horizontal view (+ margin for the repack step
    // and the streamer's focus lagging the camera). Looking steeply down: everything.
    const dir = this.camera.getWorldDirection(this.camDir);
    const flat = Math.hypot(dir.x, dir.z);
    const halfFov = Math.atan(
      Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect,
    );
    this.streamer.setView(
      flat > 0.4
        ? { yaw: Math.atan2(dir.z, dir.x), half: halfFov + VIEW_MARGIN }
        : null,
    );
    // Shadow box ahead of the camera (where the player looks), not centred on the car.
    this.placeShadows(this.renderPos, dir);
    if (gpuBackend()) this.groundAO?.rehearse(this.streamer.rehearsing);
    this.groundAO?.update(
      this.scene,
      this.renderPos.x,
      this.renderPos.y,
      this.renderPos.z,
    );
    this.env.follow(camPos);
    this.surround?.update(dt, this.renderPos, this.env);
    // The nearest roofed zones, looked up again only after the camera moved a few metres (a zone is ~12 m long).
    if (
      this.roofs.length &&
      Math.hypot(camPos.x - this.roofAt.x, camPos.z - this.roofAt.y) > 4
    ) {
      this.roofAt.set(camPos.x, camPos.z);
      setDryZones(
        nearestZones(this.roofs, camPos.x, camPos.z, DRY_ZONES, this.nearRoofs),
      );
    }
    if (this.env.weatherLook.wet > 0) {
      // Flying water smears as in a photo at 1/60 s, as the moving camera sees it, in the drops' own time (a slow or
      // frozen replay, photo mode). A respawn or a cut is not motion.
      const run = dt * playback;
      const way = camPos.distanceTo(this.camWas);
      if (run > 0 && way < 80 * run)
        this.camSpeed.subVectors(camPos, this.camWas).divideScalar(run);
      this.camWas.copy(camPos);
      this.splash.setShutter(1 / 60, this.camSpeed);
    }
    if (this.rain) {
      this.rain.update(camPos, dt);
      // No rain falls in a tunnel.
      const falling = !this.world.tunnelAt(camPos.x, camPos.y, camPos.z);
      this.rain.mesh.visible = falling && this.rain.enabled;
      if (!this.paused && this.rain.mesh.visible)
        this.emitRainHits(camPos, dir, fdt);
      if (this.post) {
        // Drops gather on the lens in the rain (the bumper view takes the most), dry off in a tunnel. From the hood view
        // they are on the windscreen (`CarModel.setWet`), where the wipers clear them.
        const view =
          this.rig.mode === 'bumper' ? 1 : this.rig.mode === 'hood' ? 0 : 0.35;
        const target =
          falling && this.lensDrops
            ? view * Math.min(1, this.env.weatherLook.rain / 8)
            : 0;
        const o = this.post.opts;
        const drops = o.drops + (target - o.drops) * Math.min(1, dt * 0.5);
        this.post.set({
          // Snaps to 0 once nearly dry: the drops pass (a full-screen pass) runs while it is above 0.
          drops: target === 0 && drops < 0.01 ? 0 : drops,
          dropSpeed: Math.min(1, Math.abs(this.vehicle.speed) / 25),
        });
      }
    }
    const tCanopy = performance.now();
    this.updateCanopy(this.slack);
    const canopyMs = performance.now() - tCanopy;

    // --- effects / audio / HUD ------------------------------------------------------------------
    if (replay ? replay.dt > 0 : !this.paused) {
      this.emitDust(fdt);
      this.tyreMarks.update();
      if (this.tyreDust.update(fdt, this.vehicle))
        this.model.setTyreDust(this.tyreDust.level, this.tyreDust.color);
      const rain = this.soundWeather.rain;
      const wipe =
        rain > RAIN_FAST_WIPE
          ? 3
          : rain > 0.05
            ? 2
            : this.tyreDust.dusting > DUSTY
              ? 1
              : 0;
      this.model.setWipers(this.wipers.update(fdt, wipe));
      if (this.model.hasWipers) this.soundEvents.wipe = this.wipers.stroke;
    }
    this.dust.update(fdt);
    this.splash.update(fdt, 0.9, -9.8);
    this.gravel.update(fdt, 0.35, -9.8);
    // The plume drifts off downwind (the clouds' drift direction, at the foliage's wind strength).
    const wind = worldUniforms.wsWind.value;
    const wl = Math.hypot(wind.x, wind.y);
    const breeze = wl > 0 ? (0.7 * wind.z) / wl : 0;
    this.haze?.update(fdt, 0.25, 0.03, wind.x * breeze, wind.y * breeze);
    this.forceLines.update(v);
    const slide = Math.max(
      ...v.wheels.map((w) => (w.contact ? w.slideSpeed : 0)),
    );
    const loose =
      v.wheels.reduce((s, w) => s + (w.contact ? w.surface.loose : 0), 0) / 4;
    // Braking lock-up: fraction of the ground speed a braked wheel is behind (0 = rolling, 1 = locked).
    let lock = 0;
    const gs = Math.abs(v.speed);
    if (gs > 2 && (v.controls.brake > 0.3 || v.controls.handbrake > 0.3))
      for (const w of v.wheels)
        if (w.contact)
          lock = Math.max(lock, 1 - (Math.abs(w.omega) * w.radius) / gs);
    const surfaces: Partial<Record<SurfaceId, number>> = {};
    for (const w of v.wheels)
      if (w.contact)
        surfaces[w.surface.id] = (surfaces[w.surface.id] ?? 0) + 0.25;
    this.audio.setListener(
      replay
        ? replay.director.shot === 'hood' || replay.director.shot === 'bumper'
          ? replay.director.shot
          : 'chase_far'
        : this.rig.mode,
    );
    this.audio.setWeather(this.env.weatherLook.rain, this.env.weatherLook.wet);
    this.audio.update({
      rpm: v.drivetrain.rpm,
      throttle: v.drivetrain.effectiveThrottle,
      pedal: v.controls.throttle,
      gear: v.drivetrain.gear,
      speed: gs,
      wheelHz: gs / (2 * Math.PI * v.wheels[0].radius),
      slide,
      loose,
      impact: Math.max(v.impact, this.impact),
      surfaces,
      lock,
      wheels: v.wheels.map((w) => ({
        left: w.isLeft,
        contact: w.contact,
        surface: w.surface.id,
        slide: w.slideSpeed,
        spin: Math.max(0, Math.abs(w.omega) * w.radius - gs),
        compression: w.compression,
        bumpStop: w.bumpStop,
      })),
      brake: v.controls.brake,
      view: {
        carPos: this.model.root.position,
        carQuat: this.model.root.quaternion,
        camPos: this.camera.position,
        camQuat: this.camera.quaternion,
      },
      walls: this.probeSoundWalls(dt),
      forest: this.surround?.blocked ?? 0,
      scene: this.sceneSound(),
      events: {
        ...this.soundEvents,
        // (a bounce has already moved the body off what it hit)
        scrape: v.touching(this.impact > 0 || v.impact > 0 ? 0.2 : 0.04),
      },
    });
    this.soundEvents = {};
    this.impact = 0;
    this.audio.setEnclosure(
      this.world.tunnelAt(v.position.x, v.position.y, v.position.z),
      gs,
    );
    // Gantry clocks run from GO whether or not the car has moved (a forgotten start shows); the
    // finish clock stops on the stage time (penalties included) once the car crosses the line.
    if (!this.freeDrive) {
      const st = this.world.stage;
      const cam = this.camera.position;
      // Straight-line distance: a gantry seen across a hairpin keeps running.
      const near = (along: number): boolean => {
        const g = this.world.road.at(along);
        return Math.hypot(g.x - cam.x, g.z - cam.z) < CLOCK_NEAR;
      };
      const time = replay ? replay.clock.time : this.stage.time;
      if (near(st.start)) setClockTime('start', time);
      if (near(st.finish)) setClockTime('finish', time);
    }
    this.hud.update(
      dt,
      {
        speedKmh: v.speed * 3.6,
        rpm: v.drivetrain.rpm,
        redline: v.def.engine.redlineRpm,
        gear: v.drivetrain.gear,
        electric: !!v.def.engine.electric,
        automatic: v.drivetrain.automatic,
        tc: v.tractionControl && !this.car.physics.noTractionControl,
        tcActive: v.tcFactor < 0.95,
        abs: v.abs && !this.car.physics.noAbs,
        absActive: v.absActive,
        hold: v.parked || v.holding,
        tyres: this.tyreGaugeState(),
      },
      replay ? replay.clock : this.stage,
    );
    const st = this.world.stage;
    const progress = replay ? replay.clock.progress : this.stage.progress;
    this.hud.setDistance(
      this.freeDrive
        ? 'free drive'
        : `${Math.max(0, Math.min(st.finish, progress) - st.start).toFixed(0)} / ${(st.finish - st.start).toFixed(0)} m`,
    );
    const pad = this.input.pad;
    this.telemetry.update(
      dt,
      v,
      this.input.device === 'gamepad' ||
        (this.input.device === 'touch' && this.input.touchStick !== null)
        ? `pad ${PAD_STEER_LABELS[pad.mode]}  stick ${this.input.stickX.toFixed(2).padStart(5)}  lock ${pad.limit.toFixed(2)}`
        : '',
    );

    const tFx = performance.now();
    if (this.autoScale || this.meter) this.adaptScale(performance.now());
    this.perf?.gpuBegin();
    const timed = this.gpuTimed();
    const gl = glOf(this.renderer);
    if (timed && gl) {
      const q = gl.createQuery()!;
      gl.beginQuery(this.gpuTimer!.TIME_ELAPSED_EXT, q);
      this.gpuQueries.push(q);
    } else if (timed) this.gpuClock!.begin();
    // Clear skies glare most; none at night or dusk.
    this.glare?.update(
      dt,
      this.env.sunDir,
      this.env.sun.color,
      this.env.night || this.env.lightNeed >= LIGHTS_MIN_NEED
        ? 0
        : 1 - 0.7 * (this.env.def.cloudCoverage ?? 0.4),
    );
    // Back to the screen's resolution after a picture (a resize clears the canvas, so not in the picture's frame).
    if (!this.photoShot) this.endPictureSize();
    // A picture: this one frame at up to PHOTO_LONG_EDGE px (the post targets follow the 'resized' event).
    if (this.photoShot && !this.photoRatio) {
      const r = this.renderer;
      const c = r.domElement;
      const gl = glOf(r);
      const max = Math.min(
        PHOTO_LONG_EDGE,
        gl ? (gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number) : 8192,
        gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : 8192,
      );
      const k = Math.min(PHOTO_MAX_UPSCALE, max / Math.max(c.width, c.height));
      if (k > 1.05) {
        this.photoRatio = r.getPixelRatio();
        r.setPixelRatio(this.photoRatio * k);
        c.dispatchEvent(new CustomEvent('resized'));
      }
    }
    if (this.photo) this.grass?.fill(this.camera, 1);
    this.placePlants(this.camera);
    const post = this.photo ? (this.post ?? this.photoPost) : this.post;
    if (this.photoShot && this.photo) this.photoLens ??= this.photo.lens;
    else this.photoLens = undefined;
    post?.set({
      photo: this.photo ? (this.photoLens ?? this.photo.lens) : null,
    });
    const blur = this.photo ? this.photoMotion() : 0;
    // Motion blur: a share of the shutter's images each frame; a picture waits for all of them.
    let whole = true;
    if (post && blur > 0) {
      const shot = !!this.photoShot;
      whole = post.render({
        samples: this.photoSamples(blur),
        perFrame: (shot ? PHOTO_BLUR.picture : PHOTO_BLUR.preview).perFrame,
        pose: (t) => this.posePhotoSample(t * blur),
        restart: this.photoViewChanged(blur),
      });
      this.posePhotoSample(null);
    } else {
      this.photoView.length = 0;
      if (post) post.dt = dt;
      if (post?.active) {
        whole = post.render();
        // (a picture at a new size starts with one sample a pixel)
        if (this.photoShot && post.settled === false) whole = false;
      } else this.renderer.render(this.scene, this.camera);
    }
    if (this.photoShot)
      this.photoProgress = blur > 0 && post ? post.shutterProgress : 1;
    if (this.photoShot && whole) {
      // Read the canvas in the same task as its render (no preserveDrawingBuffer needed).
      const done = this.photoShot;
      this.photoShot = undefined;
      const c = this.renderer.domElement;
      this.photoSize = { width: c.width, height: c.height };
      c.toBlob(done, 'image/jpeg', 0.95);
    }
    if (timed && gl) gl.endQuery(this.gpuTimer!.TIME_ELAPSED_EXT);
    else if (timed) {
      this.gpuWaiting++;
      void this.gpuClock!.end().then((t) => {
        this.gpuWaiting--;
        if (t) this.gpuTook(t.delta);
      });
    }
    this.perf?.gpuEnd();
    const tRender = performance.now();
    this.meter?.frame(t0, tRender - t0);
    // The frame's own work, its background work left out (that fills the time left over: frameSlack).
    this.frameWork +=
      (tRender -
        t0 -
        (tObjects - tCamera) -
        treeJob -
        canopyMs -
        this.frameWork) *
      0.1;
    this.perf?.frame({
      physics: tPhysics - t0,
      'car + camera': tCamera - tPhysics,
      terrain: tTerrain - tCamera,
      objects: tObjects - tTerrain,
      trees: tTrees - tObjects,
      'fx + hud': tFx - tTrees,
      render: tRender - tFx,
    });
    this.treeStats.update();
    this.stats.set(
      'chunk',
      `${this.terrain.chunkCount} (+${this.terrain.pending})  hf ${this.world.heightfield.cachedChunks}`,
    );
    if (this.stats.shown)
      this.stats.set(
        'inst',
        `${this.streamer.drawn} in ${this.streamer.meshCount} meshes, ${this.trees.drawn} trees in ${this.trees.meshCount}` +
          (this.trees.debug ? `, ${this.trees.flickering} flickering` : ''),
      );
    this.stats.set(
      'fx',
      `${this.dust.aliveCount} dust  ${this.gravel.aliveCount} gravel  ${this.haze?.aliveCount ?? 0} haze`,
    );
    this.stats.end();
  }

  /**
   * The sun's shadow map and the far one ahead of the camera, and where the sun's fades out: before a tree just past
   * `treeShadowDistance` (not in it) could shade the ground - its crown top's shadow reaches ~20 m at a high sun,
   * more at a low one (the far map's crowns cover that band). The far map is read from SHADOW_OVERLAP m closer, so the
   * two cross-fade over the whole NEAR_FADE band instead of handing over in one line.
   */
  private placeShadows(focus: Vector3, forward: Vector3): void {
    this.env.update(focus, forward);
    this.far?.update(focus, forward, this.env.sun.castShadow);
    const s = this.env.sunDir.y;
    const reach = Math.min(
      25,
      (18 * Math.sqrt(Math.max(0, 1 - s * s))) / Math.max(0.05, s),
    );
    const end = this.opts.quality.treeShadowDistance - reach;
    setNearShadowFade(end - NEAR_FADE, end, SHADOW_OVERLAP);
  }

  /**
   * Canopy shadows (global map + the local window around the camera). `slack` = the frame's time left for background
   * work (ms; `frameSlack`), none given = the canopy's own budgets.
   */
  private updateCanopy(slack?: number): void {
    const t0 = performance.now();
    const p = this.camera.position;
    if (slack === undefined) this.canopy.update(performance.now(), p);
    else
      this.canopy.update(
        performance.now(),
        p,
        Math.min(1, Math.max(0.2, slack)),
        Math.min(1.5, Math.max(0.3, slack)),
      );
    setCanopyLocalMap(this.canopy.localMap);
    if (this.trunks) {
      this.trunks.update(
        p,
        performance.now(),
        slack === undefined ? 1 : Math.min(1, Math.max(0.2, slack)),
      );
      setTrunkShadeMap(this.trunks.map);
    }
    // Daylight: the exposure opens up under trees (a no-op for the per-map look).
    const above = p.y - this.world.heightAt(p.x, p.z);
    const among = 1 - MathUtils.smoothstep(above, ...UNDER_TREES_HEIGHT);
    const cover = this.canopy.coverAt(p.x, p.z) * among;
    // (a gap's sun hardly gets through the crowns)
    this.env.adapt(cover, sunGapAt(p.x, p.z) * (1 - cover));
    this.farForest?.update(p);
    this.skyGrid?.update(p);
    const tl = this.terrainLight;
    if (tl && slack !== undefined && tl.strength < 1) {
      // Without a worker only in the time this frame has left over (it is the last background job): it never lengthens a
      // frame; a device without spare time keeps the plain shadow maps.
      const left = slack - (performance.now() - t0);
      if (!tl.done) {
        if (!this.terrainJobs?.light(tl) && left > 0.25)
          tl.step(Math.min(1.5, left));
      } else tl.strength = Math.min(1, tl.strength + TERRAIN_LIGHT_FADE);
      if (tl.done) setTerrainLight(tl.texture, tl.map, tl.strength);
    }
  }

  /** Show / hide the perf panel (created on first use; its switches stay applied while it exists). */
  togglePerfPanel(): void {
    this.perf ??= new PerfPanel(this, this.container);
    this.perf.toggle();
  }

  /** Breakables under the car fall over; those with `slow` (chevrons) also slow the car. */
  private knockPosts(dt: number): void {
    const v = this.vehicle;
    const hits = this.breakables.hit({
      position: v.position,
      quaternion: v.quaternion,
      velocity: v.velocity,
      length: v.def.length,
      width: v.def.width,
    });
    // Sturdy breakables (chevrons, sand drums) take a bit of speed off the car; a drum also bursts into sand.
    for (const inst of hits) {
      const b = breakableOf(inst);
      (this.soundEvents.knocked ??= []).push(
        b?.burst ? 'drum' : b?.slow ? 'board' : 'post',
      );
      if (b?.slow) v.velocity.multiplyScalar(b.slow);
      if (b?.burst === 'sand')
        emitSandBurst(
          this.dust,
          this.gravel,
          new Vector3(inst.x, inst.y + 0.5 * inst.scale, inst.z),
          v.velocity,
          this.opts.quality.particles / 2000,
        );
    }
    // A wheel running through spilled sand kicks it up and drags: 1.5 % of the speed per wheel and heap.
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      if (
        !w.contact ||
        !this.breakables.plough(i, w.contactPoint.x, w.contactPoint.z)
      )
        continue;
      v.velocity.multiplyScalar(0.985);
      emitSandKick(
        this.dust,
        this.gravel,
        w.contactPoint,
        v.velocity,
        this.opts.quality.particles / 2000,
      );
    }
    this.breakables.update(dt, (inst, m) => this.drawBreakable(inst, m));
  }

  /** A moved breakable's matrix (null = standing again): a split board's own mesh, else the streamed instance. */
  private drawBreakable(inst: ScatterInstance, m: Matrix4 | null): void {
    if (!moveBoard(inst, m)) this.streamer.setMatrix(inst, m);
  }

  /**
   * After the finish line the car brakes itself to a stop, keeping to the road;
   * auto-hold then keeps it parked, engine off, until the stage is restarted.
   */
  private finishStop(v: Vehicle): void {
    if (!this.finishPilot) {
      this.finishPilot = new Autopilot(this.world.stageRoad);
      this.finishPilot.reset(this.stage.progress);
    }
    finishStopControls(this.finishPilot, v, v.controls);
    this.stoppedFor = v.velocity.lengthSq() < 0.25 ? this.stoppedFor + STEP : 0;
    if (this.stoppedFor >= ENGINE_OFF_DELAY) v.drivetrain.stop();
  }

  /**
   * Distance (m) to ground rising 1.6 m above the car within 18 m on each side (a rock cut, bank or wall): the audio's
   * early reflections. Probed ~8 times a second, a few terrain lookups each, on ground the terrain already holds (a
   * trackside camera can be far from the car; building a height chunk takes tens of ms).
   */
  private probeSoundWalls(dt: number): { left: number; right: number } {
    this.soundWallsAt -= dt;
    if (this.soundWallsAt > 0) return this.soundWalls;
    this.soundWallsAt = 0.12;
    const p = this.model.root.position;
    const hf = this.world.heightfield;
    const ready = (x: number, z: number): boolean =>
      hf.hasChunk(Math.floor(x / hf.chunkSize), Math.floor(z / hf.chunkSize));
    this.soundWalls.left = this.soundWalls.right = Infinity;
    if (!ready(p.x, p.z)) return this.soundWalls;
    const base = this.world.heightAt(p.x, p.z);
    const side = this.soundSide
      .set(1, 0, 0)
      .applyQuaternion(this.model.root.quaternion);
    for (const sign of [1, -1]) {
      let wall = Infinity;
      let d0 = 0;
      let h0 = 0;
      for (const d of [2.5, 4, 6, 9, 13, 18]) {
        const x = p.x + side.x * d * sign;
        const z = p.z + side.z * d * sign;
        if (!ready(x, z)) break;
        const h = this.world.heightAt(x, z) - base;
        if (h > 1.6) {
          // Where it crosses 1.6 m, not the probe's step: the echo's delay must not jump with it.
          wall = Math.max(1.2, d0 + ((d - d0) * (1.6 - h0)) / (h - h0));
          break;
        }
        d0 = d;
        h0 = h;
      }
      if (sign > 0) this.soundWalls.left = wall;
      else this.soundWalls.right = wall;
    }
    return this.soundWalls;
  }

  private emitDust(dt: number): void {
    const v = this.vehicle;
    const quality = this.opts.quality.particles / 2000;
    const p = new Vector3();
    // A wet road throws spray instead of dust (`weather.ts`).
    const wet = this.env.weatherLook.wet;
    const dry = 1 - 0.95 * wet;
    if (wet > 0) this.emitVeil(wet, quality, dt);
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      if (!w.contact) {
        this.splashAcc[i] = 0; // (lands in a puddle: a new burst)
        continue;
      }
      this.emitSplash(w, i, quality, dt, p);
      if (wet > 0) this.emitSpray(i, wet, quality, dt);
      if (w.surface.dust <= 0) continue;
      const rate =
        dry *
        w.surface.dust *
        (w.contactSpeed * 1.6 + w.slideSpeed * 5) *
        quality *
        (i >= 2 ? 1 : 0.5);
      this.emitAcc[i] += rate * dt;
      this.dustColor.setHex(w.surface.dustColor);
      while (this.emitAcc[i] >= 1) {
        this.emitAcc[i] -= 1;
        // Spawn slightly behind the tyre and let the plume travel with the car for a
        // moment (exaggerated, like most rally games) so the chase cam sees it.
        p.copy(w.contactPoint).addScaledVector(
          v.forward,
          -0.4 - Math.random() * 0.6,
        );
        p.x += (Math.random() - 0.5) * 0.5;
        p.z += (Math.random() - 0.5) * 0.5;
        p.y += 0.2;
        const r = () => (Math.random() - 0.5) * 2;
        const carry = 0.55 + Math.random() * 0.25;
        this.dust.emit(
          p,
          v.velocity.x * carry + r() * 1.5 + v.right.x * r() * 1.5,
          0.6 + Math.random() * 1.6,
          v.velocity.z * carry + r() * 1.5 + v.right.z * r() * 1.5,
          0.8 + Math.random() * 0.8,
          3.2 + Math.random() * 3.2,
          2.2 + Math.random() * 2.4,
          this.dustColor,
          0.38 + w.surface.dust * 0.22,
        );
      }
      // Gravel spray: stones flung back and up from loose surfaces, most when sliding / spinning. Wet, the tread also
      // throws mud: more and bigger clumps at any speed (the rooster tail behind a rally car in the rain).
      if (w.surface.loose > 0.3) {
        this.gravelAcc[i] +=
          w.surface.loose *
          (w.slideSpeed * 10 + w.contactSpeed * (0.5 + 2.5 * wet)) *
          quality *
          (i >= 2 ? 1 : 0.4) *
          dt;
        while (this.gravelAcc[i] >= 1) {
          this.gravelAcc[i] -= 1;
          const r = () => (Math.random() - 0.5) * 2;
          const back = 1 + w.slideSpeed * 0.5 + Math.random() * 2;
          const side = r() * 1.8;
          p.copy(w.contactPoint).addScaledVector(v.forward, -0.3);
          p.y += 0.1;
          this.gravelColor
            .copy(this.dustColor)
            .multiplyScalar((0.45 + Math.random() * 0.2) * (1 - 0.35 * wet));
          this.gravel.emit(
            p,
            v.velocity.x * 0.55 - v.forward.x * back + v.right.x * side,
            1.2 + Math.random() * 2.8,
            v.velocity.z * 0.55 - v.forward.z * back + v.right.z * side,
            (0.05 + Math.random() * 0.07) * (1 + 0.6 * wet),
            0,
            0.8 + Math.random() * 0.6,
            this.gravelColor,
            0.95,
          );
        }
      }
    }
    // Hanging dust: the plume a fast car leaves over a dry loose road - it rolls up behind the car, spreads to the
    // verges and hangs for 15 - 25 s, drifting off downwind (the next car drives into it).
    const rearDust =
      (v.wheels[2].contact ? v.wheels[2].surface.dust : 0) +
      (v.wheels[3].contact ? v.wheels[3].surface.dust : 0);
    const speed = Math.abs(v.speed);
    if (this.haze && rearDust > 0 && speed > 5 && wet < 0.3) {
      const slide = Math.min(
        1,
        Math.max(v.wheels[2].slideSpeed, v.wheels[3].slideSpeed) / 8,
      );
      this.hazeAcc +=
        rearDust * 5 * Math.min(1, speed / 22) * (1 + slide) * quality * dt;
      this.dustColor.setHex(v.wheels[2].surface.dustColor);
      while (this.hazeAcc >= 1) {
        this.hazeAcc -= 1;
        const r = () => (Math.random() - 0.5) * 2;
        p.copy(v.position)
          .addScaledVector(v.forward, -2.5 - Math.random() * 4)
          .addScaledVector(v.right, r() * 1.4);
        p.y = this.world.heightAt(p.x, p.z) + 0.6 + Math.random() * 1.2;
        this.haze.emit(
          p,
          v.velocity.x * 0.2 + r() * 0.7,
          0.25 + Math.random() * 0.35,
          v.velocity.z * 0.2 + r() * 0.7,
          2.2 + Math.random() * 1.6,
          0.9 + Math.random() * 0.8,
          15 + Math.random() * 10,
          this.dustColor,
          (0.1 + Math.random() * 0.06) * dry,
        );
      }
    }
  }

  /** Spray off a wheel driving through water (ford, canal): thrown up and out, more the deeper and faster. */
  private emitSplash(
    w: Vehicle['wheels'][number],
    i: number,
    quality: number,
    dt: number,
    p: Vector3,
  ): void {
    // A river or ford: a sheet of water thrown up and out (a puddle on a wet road has its own, `emitPuddle`).
    const level = this.world.waterLevel(w.contactPoint.x, w.contactPoint.z);
    const depth = level - w.contactPoint.y;
    // (no open water here = NaN)
    if (!(depth >= w.puddle)) {
      this.emitPuddle(w, i, quality, dt, p);
      return;
    }
    const v = this.vehicle;
    const speed = Math.abs(v.speed);
    if (!(depth > 0.02) || speed < 1) {
      this.splashAcc[i] = 0;
      return;
    }
    this.soundEvents.splash = Math.max(
      this.soundEvents.splash ?? 0,
      Math.min(1, depth / 0.2) * Math.min(1, speed / 15),
    );
    this.splashAcc[i] +=
      Math.min(1, depth / 0.2) * (speed * 10 + w.slideSpeed * 6) * quality * dt;
    const out = w.isLeft ? 1 : -1; // (`right` is +X, the car's left)
    while (this.splashAcc[i] >= 1) {
      this.splashAcc[i] -= 1;
      const r = () => (Math.random() - 0.5) * 2;
      const side = out * (0.6 + Math.random()) * (1 + speed * 0.12);
      p.copy(w.contactPoint);
      p.y = level + 0.05;
      p.x += r() * 0.2;
      p.z += r() * 0.2;
      this.splash.emit(
        p,
        v.velocity.x * 0.45 + v.right.x * side + r() * 0.6,
        1 + Math.random() * (1 + speed * 0.2),
        v.velocity.z * 0.45 + v.right.z * side + r() * 0.6,
        0.35 + Math.random() * 0.35,
        2 + Math.random() * 1.5,
        0.7 + Math.random() * 0.5,
        this.splashColor,
        0.9,
      );
    }
  }

  /**
   * A wheel through a puddle (puddles.ts). The water lay still: the tyre throws it out to its sides and a little along, and
   * the car drives on, so two low wings of drops trail from the front wheels and fall behind it (never a cloud that flies
   * along). So much a metre driven, more where the water is deeper, a small burst as the wheel hits it.
   */
  private emitPuddle(
    w: Vehicle['wheels'][number],
    i: number,
    quality: number,
    dt: number,
    p: Vector3,
  ): void {
    const v = this.vehicle;
    const speed = Math.abs(v.speed);
    const force = Math.min(1, (speed - 2) / 20);
    if (force <= 0 || w.puddle <= 0) {
      this.splashAcc[i] = 0;
      return;
    }
    // (the rear wheels run in the track the front ones cleared)
    const share =
      (i < 2 ? 1 : 0.4) *
      force *
      quality *
      Math.min(1.2, Math.sqrt(w.puddle / 0.015));
    // (exactly 0 = the wheel was out of the water)
    if (this.splashAcc[i] === 0) this.splashAcc[i] = 20 * share;
    this.splashAcc[i] += share * 75 * Math.min(speed, 35) * dt;
    const color = this.puddleColor
      .copy(w.surface.loose > 0.2 ? this.sprayTint(i) : this.splashColor)
      .multiplyScalar(0.9);
    const r = Math.random;
    while (this.splashAcc[i] > 1) {
      this.splashAcc[i] -= 1;
      // (most of it to the outside, some under the car; `right` is +X, the car's left)
      const out = (w.isLeft ? 1 : -1) * (r() < 0.82 ? 1 : -0.6);
      // The flatter a drop leaves, the further out it goes.
      const flat = r();
      const side = out * (0.8 + speed * (0.08 + 0.26 * flat));
      const up = 0.6 + speed * (0.06 + 0.17 * r()) * (1.15 - 0.5 * flat);
      const along = v.speed * (0.08 + 0.34 * r());
      // (anywhere on the wheel's way since the last frame: no clumps at speed)
      p.copy(w.contactPoint)
        .addScaledVector(v.right, out * (0.1 + 0.08 * r()))
        .addScaledVector(v.forward, 0.15 - v.speed * dt * r());
      p.y += 0.03;
      const vx = v.forward.x * along + v.right.x * side;
      const vz = v.forward.z * along + v.right.z * side;
      const kind = r();
      if (kind < 0.74)
        // Loose drops (alpha over 1: a crisp edge).
        this.splash.emit(
          p,
          vx,
          up,
          vz,
          0.012 + 0.024 * r() * r(),
          0.03,
          0.45 + 0.5 * r(),
          color,
          2,
        );
      else if (kind < 0.91)
        // The thin sheet between them, soon torn.
        this.splash.emit(
          p,
          vx * 0.9,
          up * 0.85,
          vz * 0.9,
          0.1 + 0.12 * r(),
          1.5 + 1.5 * r(),
          0.3 + 0.3 * r(),
          color,
          (0.22 + 0.16 * r()) * (0.5 + 0.5 * force),
        );
      // The mist it leaves in the air.
      else
        this.dust.emit(
          p,
          vx * 0.6,
          up * 0.45,
          vz * 0.6,
          0.3 + 0.3 * r(),
          1.8 + r(),
          0.8 + 0.8 * r(),
          color,
          0.14 * force * force,
        );
    }
  }

  /**
   * Rain hitting the ground in front of the camera: tiny crowns that jump up and vanish in a fifth of a second, scattered
   * 2-14 m ahead (the streaks' own box), more in harder rain.
   */
  private emitRainHits(cam: Vector3, dir: Vector3, dt: number): void {
    const rate = this.env.weatherLook.rain;
    const quality = this.opts.quality.particles / 2000;
    this.rainHitAcc += rate * 40 * quality * dt;
    const p = this.sprayPos;
    const yaw = Math.atan2(dir.z, dir.x);
    while (this.rainHitAcc >= 1) {
      this.rainHitAcc -= 1;
      const a = yaw + (Math.random() - 0.5) * 1.6;
      const d = 2 + Math.random() * 12;
      p.set(cam.x + Math.cos(a) * d, 0, cam.z + Math.sin(a) * d);
      const ground = this.world.heightAt(p.x, p.z);
      // Not up on a bridge deck or under the camera's own roof line; fewer under the crowns.
      if (ground > cam.y - 0.3) continue;
      if (Math.random() < CROWN_DRY * this.canopy.coverAt(p.x, p.z, 1))
        continue;
      p.y = Math.max(ground, this.world.waterLevel(p.x, p.z)) + 0.02;
      const r = () => (Math.random() - 0.5) * 0.6;
      this.splash.emit(
        p,
        r(),
        0.6 + Math.random() * 0.8,
        r(),
        0.03 + Math.random() * 0.03,
        0.4,
        0.14 + Math.random() * 0.1,
        this.splashColor,
        0.55,
      );
    }
  }

  /** The spray's colour behind wheel `i`: grey-white on hard ground, the ground's own brown on loose. */
  private sprayTint(i: number): Color {
    const { surface } = this.vehicle.wheels[i];
    const muddy = Math.min(1, surface.loose + surface.dust * 0.5);
    return this.sprayColor
      .setHex(SPRAY_COLOR)
      .lerp(
        this.dustColor.setHex(surface.dustColor).multiplyScalar(0.85),
        0.75 * muddy,
      );
  }

  /** Wet road spray off wheel `i`: fine mist off the tread, and drops thrown back and up. */
  private emitSpray(i: number, wet: number, quality: number, dt: number): void {
    const v = this.vehicle;
    const w = v.wheels[i];
    // (loose ground holds more water than a road that drains, and the tread digs it up)
    const much = sprayShare(w.contactSpeed) * wet * (1 + 0.8 * w.surface.loose);
    if (much <= 0) return;
    this.sprayAcc[i] += much * 190 * quality * (i >= 2 ? 1 : 0.5) * dt;
    if (this.sprayAcc[i] < 1) return;
    const color = this.sprayTint(i);
    const p = this.sprayPos;
    const r = () => (Math.random() - 0.5) * 2;
    while (this.sprayAcc[i] >= 1) {
      this.sprayAcc[i] -= 1;
      p.copy(w.contactPoint).addScaledVector(
        v.forward,
        // (anywhere on its way since the last frame)
        -0.3 - Math.random() * 0.3 - v.speed * dt * Math.random(),
      );
      p.y += 0.1 + Math.random() * 0.3;
      const out = (w.isLeft ? 1 : -1) * (Math.random() * 2.4 - 0.7);
      // (the wake draws it along for a moment: it stays behind)
      const carry = 0.4 + Math.random() * 0.4;
      this.dust.emit(
        p,
        v.velocity.x * carry + v.right.x * out + r() * 0.6,
        0.6 + Math.random() * 2.4 * much,
        v.velocity.z * carry + v.right.z * out + r() * 0.6,
        0.4 + Math.random() * 0.4,
        2.6 + Math.random() * 1.6,
        0.6 + Math.random() * 0.7,
        color,
        0.06 + 0.05 * much,
      );
      if (i < 2) continue;
      const thrown = 0.25 + Math.random() * 0.45;
      this.splash.emit(
        p,
        v.velocity.x * thrown + v.right.x * out + r() * 0.8,
        1 + Math.random() * 4.5 * much,
        v.velocity.z * thrown + v.right.z * out + r() * 0.8,
        0.01 + Math.random() * 0.016,
        0.1,
        0.3 + Math.random() * 0.35,
        color,
        0.8,
      );
    }
  }

  /** The veil a fast car drags over a wet road: one wide cloud of thin mist in its wake, as high as its roof and more. */
  private emitVeil(wet: number, quality: number, dt: number): void {
    const v = this.vehicle;
    const at = v.wheels[2].contact ? 2 : 3;
    if (!v.wheels[at].contact) return;
    const much =
      sprayShare(Math.abs(v.speed)) *
      wet *
      (1 + 0.8 * v.wheels[at].surface.loose);
    if (much <= 0) return;
    this.veilAcc += much * 190 * quality * dt;
    if (this.veilAcc < 1) return;
    const color = this.sprayTint(at);
    const p = this.sprayPos;
    const r = () => (Math.random() - 0.5) * 2;
    while (this.veilAcc >= 1) {
      this.veilAcc -= 1;
      p.copy(v.position)
        .addScaledVector(
          v.forward,
          -2.3 - Math.random() * 0.8 - v.speed * dt * Math.random(),
        )
        .addScaledVector(v.right, r());
      p.y =
        this.world.heightAt(p.x, p.z) +
        0.25 +
        Math.random() * (0.5 + 0.6 * much);
      const carry = 0.3 + Math.random() * 0.4;
      this.dust.emit(
        p,
        v.velocity.x * carry + r() * 0.9,
        0.7 + Math.random() * 2.4 * much,
        v.velocity.z * carry + r() * 0.9,
        0.9 + Math.random() * 0.6,
        2.4 + Math.random() * 1.6,
        1 + Math.random() * 0.9,
        color,
        0.17 + 0.12 * much,
      );
    }
  }
}

/** Yield until the browser has painted (so a loading label shows before a long synchronous step). */
async function paint(): Promise<void> {
  await frame();
  await new Promise<void>((r) => setTimeout(r));
}

/** Let waiting input and worker messages in, without a frame's wait (a chain of timers waits 4 ms each). */
function breathe(): Promise<void> {
  return new Promise((r) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      r();
    };
    port2.postMessage(0);
  });
}

/** Yield to the browser (next frame, or a timer when the tab is hidden and rAF is paused). */
function frame(): Promise<void> {
  return new Promise((r) => {
    let done = false;
    const go = () => {
      if (!done) {
        done = true;
        r();
      }
    };
    requestAnimationFrame(go);
    setTimeout(go, 30);
  });
}
