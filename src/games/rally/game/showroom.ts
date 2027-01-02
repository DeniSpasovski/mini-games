import { surroundOff } from '../engine/car-reflections';
import {
  BufferAttribute,
  type BufferGeometry,
  CircleGeometry,
  Color,
  Group,
  HalfFloatType,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Raycaster,
  Scene,
  type Texture,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { getAssetMeta } from '../assets/catalog';
import { isTreeType } from '../trees/species';
import { getCar } from '../cars';
import { CarModel } from '../cars/shared/car-model';
import { liveryInfo } from '../cars/shared/livery';
import type { RallyBadge } from '../cars/shared/rally-badge';
import { createDepthOfField } from '../engine/depth-of-field';
import { ContactShadow } from './contact-shadow';
import { Environment } from '../engine/environment';
import type { TyreId } from '../physics/tyres';
import { MAT_THICKNESS } from './service-mat';
import { loadStageScape, type StageScape } from './stage-scape';
import { SetupPark } from './setup-park';
import { SpareWheels } from './spare-wheels';
import {
  carSize,
  setupShot,
  shotPosition,
  teamForPaint,
  type CarSize,
  type SetupShot,
  type ShotPose,
} from './setup-park-layout';
import { FrameLimit } from '../engine/frame-limit';
import type { QualitySettings } from '../engine/quality';
import { maxAnisotropy } from '../engine/gpu/switch';
import {
  bindCameraAspect,
  createRenderer,
  disposeRenderer,
  onContextLoss,
} from '../engine/renderer';
import {
  groundDecoded,
  groundFirst,
  groundRest,
} from '../engine/ground-textures';
import { setTextureAnisotropy } from '../engine/textures';
import { getStage, loadStage, STAGES } from '../maps';
import { mapSeason, stageSeason } from '../maps/shared/climate';
import { mapInSeason } from '../maps/shared/season-map';
import { SEASONS, type Season } from '../season';
import type { EnvironmentDef, MapDef, StageDef } from '../maps/shared/types';
import { testMap } from '../maps/test/map';
import { AerialTerrain } from '../world/aerial-terrain';
import { AerialTrees } from '../world/aerial-trees';
import { InstanceStreamer } from '../world/instance-streamer';
import { roadMeshJob } from '../world/road-mesh';
import {
  getTerrainMaterial,
  setGroundMoisture,
  setGroundTint,
} from '../world/terrain-material';
import { RENDER_MARGIN, World } from '../world/world';
import {
  cardMesh,
  cardPoint,
  LARGE_MAP_AREA,
  loadStageCard,
  loadStageCardData,
  loadStageCardThumb,
  stageCardHash,
  STAGE_CARD_VERSION,
  stageBox,
  stageOverlay,
  stagePoints,
  type StageCard,
  type StageCardData,
} from '../tools/stage-card';

/**
 * Car screens (welcome, car select, setup): the car's screen shift (fraction of the width, + = right) - the same on all
 * of them, so the car doesn't move when the screen changes.
 */
const CAR_SHIFT = 0.07;
/** Orbit distance of the turntable car on every car screen: leaves room for the spec card docked on the right. */
const CAR_DIST_SCALE = 1.05;
const CAR_ENV = { ...testMap.environment, fogDensity: 0.02, sunElevation: 24 };
/** Setup screen: less haze, so the service park behind the car reads. */
const SETUP_ENV = { ...CAR_ENV, fogDensity: 0.006, sunElevation: 26 };
/** How high the car is jacked for a tyre change (m), and a wheel change: seconds, how far the wheels come off (m). */
const STAND_LIFT = 0.16;
/** Higher for the gearbox: a mechanic lies under the car. */
const GEAR_LIFT = 0.3;
/** The camera's height round a car in its stage (m). */
const SCAPE_EYE = 1.25;
/** Stage scapes kept in memory: the one shown and the last one looked at. */
const SCAPES_KEPT = 2;
/** A stage looked at this long gets its scape fetched (ms): not every stage flicked past. */
const SCAPE_DWELL = 600;
const SWAP_TIME = 0.7;
const SWAP_OUT = 0.34;

/** The setup screen's state: its scene, and the camera and car easing towards what is being changed. */
interface SetupState {
  key: string;
  car: CarSize;
  park: SetupPark;
  shot: SetupShot;
  pose: ShotPose;
  /** Jacked up: wanted, and how far it is now (m). */
  stands: boolean;
  lift: number;
  /** Seconds into a wheel change, or -1. */
  swap: number;
  /** Seconds on the screen (the wide shot drifts a little). */
  time: number;
  /** The body's underside at each stand spot, over the car's root (m), once the model is in. */
  sills?: number[];
  /** The player is turning the car: the camera holds the whole park, `spin` rad round from it. */
  free: boolean;
  spin: number;
}
/** How high the setup screen's stands hold the car (m). */
const standLift = (shot: SetupShot, stands: boolean): number =>
  !stands ? 0 : shot === 'gear' ? GEAR_LIFT : STAND_LIFT;
/** Map view: camera height angle over the stage (rad), ~36 deg. */
const ORBIT_ELEVATION = Math.atan2(0.7, 0.95);
/**
 * Live map card (fallback for a large map without a baked stage card, stage-card.ts): thinned scatter, trees as
 * green circles, baked at runtime into a top-down texture on a coarse mesh. Quads in that mesh, texture long side.
 */
const CARD_QUADS = 34000;
const CARD_TEXTURE = 2048;

/** The stage the car select stands in, and when: its scape (stage-scape.ts) is lit as the stage is then. */
export interface Place {
  stage: string;
  season: Season;
  /** Missing = the stage has no time of day. */
  hour?: number;
}

/** The turntable's ground: the stages' own scanned gravel (the terrain material, every vertex pure gravel). */
function gravelPad(): BufferGeometry {
  // (flat in the geometry: the terrain shader takes object normals as world normals)
  const geo = new CircleGeometry(120, 48).rotateX(-Math.PI / 2);
  const count = geo.getAttribute('position').count;
  const splat = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) splat[i * 4 + 3] = 1;
  geo.setAttribute('splat', new BufferAttribute(splat, 4));
  geo.setAttribute(
    'ground',
    new BufferAttribute(new Float32Array(count * 2), 2),
  );
  return geo;
}

/**
 * Aerial preview of one map (built once per map, kept while the menu is open).
 * `step()` builds it time-sliced: the terrain first (then the view can be shown,
 * with the stage ribbon), then roads, trees and buildings fill in.
 */
interface MapView {
  id: string;
  group: Group;
  /** Terrain / roads / scatter. Large maps: hidden, only drawn into the card. */
  detail: Group;
  /** Stage ribbon, start / finish poles, floor (+ the card mesh on large maps). */
  overlay: Group;
  /** Orbit centre and size (m): the stage's bounding box + margin (`stageBox`), not the whole map. */
  center: Vector3;
  size: number;
  card?: MapCard;
  /** The view can be shown. */
  ready: () => boolean;
  /** Time-sliced build, yields true after each finished part; null when complete. */
  build: Iterator<boolean | void> | null;
  /** Large maps: free the detail meshes once the final card is baked. */
  freeDetail: () => void;
  dispose: () => void;
  /** Baked-card view of a map that has no card (yet): build it live when it is wanted. */
  missing?: boolean;
  /** Baked cards: show the image of this season (loaded on first use); a no-op while the card is loading. */
  setSeason?: (season: Season) => void;
  /** Stage line points the orbit keeps in view (`fitDistance`); empty = fit the bounding sphere (`size`). */
  fit: Vector3[];
  /** Cached orbit distance for one view shape (fov / aspect / shift). */
  fitCache?: { key: string; d: number };
}

/** Stage view: the orbit centre sits this fraction of the screen height above the middle (more sky room below). */
const MAP_LIFT = 0.06;
/** Margin around the stage line in the stage view (x its projected extent). */
const FIT_MARGIN = 1.15;
/** Orbit angles sampled for the (constant) zoom: the stage fits at every angle. */
const FIT_ANGLES = 24;

/** Every `n`-th point of a line (and the last one), so the fit stays cheap. */
function thin(points: Vector3[], max = 160): Vector3[] {
  const n = Math.max(1, Math.ceil(points.length / max));
  const out = points.filter((_, i) => i % n === 0);
  if (points.length && out[out.length - 1] !== points[points.length - 1])
    out.push(points[points.length - 1]);
  return out;
}

/** Large maps: the detail meshes rendered top-down into a texture on a coarse mesh. */
interface MapCard {
  mesh: Mesh;
  target: WebGLRenderTarget;
  /** World rect covered by the texture. */
  x0: number;
  z0: number;
  w: number;
  h: number;
  minY: number;
  baked: boolean;
}

/** Continue a view's build for up to `budgetMs`: 0 = nothing new, 1 = a part finished, 2 = all done. */
function step(v: MapView, budgetMs: number): number {
  const t0 = performance.now();
  let added = 0;
  while (v.build && performance.now() - t0 < budgetMs) {
    const r = v.build.next();
    if (r.done) {
      v.build = null;
      return 2;
    }
    if (r.value) added = 1;
  }
  return added;
}

/**
 * 3D backdrop for the main menu, lit by the game's sky / sun / IBL:
 *  - car mode: the selected car on a slow turntable on a gravel pad
 *  - map mode: slow aerial orbit over the selected stage (real terrain, road,
 *    scatter; the stage highlighted with start / finish poles)
 * One renderer for the whole menu; dispose() before the stage is built.
 */
export class Showroom {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(30, 1, 0.1, 3000);
  readonly renderer: WebGLRenderer;
  /**
   * Fixed horizontal screen shift of the subject (fraction of the width, + = right; car / setup screens), or null =
   * centred in the screen area right of the menu panel (`panelRight`, the stage view).
   */
  private fixedShift: number | null = CAR_SHIFT;
  /**
   * One at a time (menu.ts): the parts of the screen height covered above and below (menu bar, description card), as fractions; the
   * subject is centred in what is left, with no sideways shift. null = beside the panel.
   */
  freeArea: { top: number; bottom: number } | null = null;
  private env: Environment;
  /** Car screens: shallow depth of field on the turntable car (off on low quality). */
  private dof?: ReturnType<typeof createDepthOfField>;
  private ground: Mesh;
  private model?: CarModel;
  /** The stages' soft patch under the car (contact-shadow.ts). */
  private contact?: ContactShadow;
  /** The setup screen, while it is up. */
  private setup?: SetupState;
  private livery = 0;
  /** Tyre fitted to the turntable car (the stage's pick, set by the menu). */
  private tyre: TyreId | null = null;
  /** Ride height offset of the car's suspension preset (m): shown now (eases towards the target) and wanted. */
  private ride = 0;
  private rideTarget = 0;
  private key = '';
  /** "Loading model" spinner over the car area while a car's GLB downloads (styles: menu.css `.car-loading`). */
  private loadCue: HTMLElement;
  private angle = 0.7;
  /** The player has turned the car themselves (`turn`): it no longer turns on its own. */
  private held = false;
  private running = true;
  private target = new Vector3(0, 0.75, 0);
  private scapeTarget = new Vector3(0, 0.7, 0);
  private pad = new Group();
  /** The car and its soft patch: level on the gravel, or as the road of the scape lies. */
  private stand = new Group();
  /** The stage round the car (car select), shown once `scape` is loaded; until then the gravel. */
  private place?: Place;
  private scape?: StageScape;
  private scapeTimer = 0;
  /** The last scapes asked for, newest last. */
  private scapes = new Map<string, Promise<StageScape | null>>();
  /** The menu's own limit follows the option too. */
  readonly frameLimit = new FrameLimit();
  private uploadTarget = new WebGLRenderTarget(64, 64);
  private uploadCam = new PerspectiveCamera(30, 1, 2, 3000);
  private bakeCam = new OrthographicCamera();
  private maps = new Map<string, MapView>();
  private preloaded = false;
  /** `warmMap` started; its map's view, until its programs are compiled. */
  private warmStarted = false;
  private warming?: MapView;
  /** Season of the map views (the stage screen's pick); undefined = each map's own. */
  private season?: Season;
  /** Displayed map (undefined = car mode). */
  private mapView?: MapView;
  /** Requested map, shown once its terrain is built. */
  private wanted?: MapView;

  constructor(
    container: HTMLElement,
    private quality: QualitySettings,
    /** Right edge of the menu panel (CSS px from the canvas' left edge); 0 = no panel. */
    private panelRight: () => number = () => 0,
  ) {
    this.renderer = createRenderer(container, quality);
    // A lost context (engine/renderer.ts `onContextLoss`): the menu comes back by reloading.
    onContextLoss(
      this.renderer,
      () => {},
      () => location.reload(),
    );
    this.loadCue = document.createElement('div');
    this.loadCue.className = 'car-loading';
    this.loadCue.innerHTML = '<i></i><span>Loading model</span>';
    container.appendChild(this.loadCue);
    setTextureAnisotropy(Math.min(8, maxAnisotropy(this.renderer)));
    bindCameraAspect(this.renderer, this.camera);
    // Car screens: studio softboxes in the env map (paint highlights) and a shallow depth of field.
    this.env = new Environment(
      this.scene,
      this.renderer,
      CAR_ENV,
      { ...quality, shadowExtent: 6 },
      { studio: true, ownConditions: true },
    );
    if (quality.name !== 'low')
      this.dof = createDepthOfField(this.renderer, quality.antialias);
    if (import.meta.env.DEV)
      (globalThis as { __showroom?: Showroom }).__showroom = this;
    // The pad draws the gravel alone: a small copy of it first, the other scans when something needs them.
    // (WebGPU does not upload a scan again for a pad already on screen)
    groundFirst('gravel', (scan) => {
      if (this.running) this.renderer.initTexture(scan);
    });
    this.ground = new Mesh(gravelPad(), getTerrainMaterial());
    this.ground.receiveShadow = true;
    this.pad.add(this.ground, this.stand);
    this.scene.add(this.pad);
    this.env.update(this.target);
    this.dragToTurn(this.renderer.domElement);

    let last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      // (the graphics preset is picked by what the device can do, not by the limit)
      if (!this.probe && !this.frameLimit.due(now)) return;
      this.probe?.(now - last);
      this.frame(Math.min(0.1, (now - last) / 1000));
      last = now;
    };
    requestAnimationFrame(loop);
  }

  /**
   * Turn the car by `angle` (rad, positive = its near side goes right): the mouse or the right stick. From then on
   * it stays where it is put. On the setup screen the camera drops back to the whole park first, with everyone left
   * where they are. No effect on the stage views.
   */
  turn(angle: number): void {
    if (this.mapView || this.wanted || !angle) return;
    this.held = true;
    const s = this.setup;
    if (!s) {
      this.angle -= angle;
      return;
    }
    s.free = true;
    // (kept within half a turn, so the way back to a shot is the short one)
    s.spin = Math.atan2(Math.sin(s.spin - angle), Math.cos(s.spin - angle));
  }

  /** Dragging the picture with the mouse turns the car: a drag across the canvas is a full turn. */
  private dragToTurn(el: HTMLCanvasElement): void {
    let x: number | null = null;
    el.addEventListener('pointerdown', (e) => {
      // (touch is left to the screens: the car select swipes)
      if (e.button !== 0 || e.pointerType !== 'mouse') return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      x = e.clientX;
    });
    el.addEventListener('pointermove', (e) => {
      if (x === null) return;
      this.turn(((e.clientX - x) / (el.clientWidth || 1)) * Math.PI * 2);
      x = e.clientX;
    });
    const up = () => (x = null);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  /**
   * Measures the menu's frame time for ~2.5 s (after a 1 s warm-up for model / terrain loading) and calls `done` with the
   * median in ms. Hidden tab = start over. Runs once; a second call is ignored while one is running.
   */
  measureFrameTime(done: (medianMs: number) => void): void {
    if (this.probe) return;
    const WARMUP = 1000;
    const SPAN = 2500;
    let t = 0;
    const samples: number[] = [];
    this.probe = (ms) => {
      if (document.hidden || ms > 1000) {
        t = 0;
        samples.length = 0;
        return;
      }
      t += ms;
      if (t < WARMUP) return;
      samples.push(ms);
      if (t < WARMUP + SPAN) return;
      this.probe = undefined;
      samples.sort((a, b) => a - b);
      done(samples[samples.length >> 1]);
    };
  }

  private probe?: (ms: number) => void;

  /** Show a car (no-op if it's already shown). */
  setCar(carId: string, livery: number, badge?: RallyBadge): void {
    const key = `${carId}#${livery}`;
    if (key === this.key) {
      this.model?.setBadge(badge);
      return;
    }
    this.key = key;
    this.livery = livery;
    this.model?.dispose();
    const def = getCar(carId);
    const m = new CarModel(def, {
      livery,
      badge,
      tyre: this.tyre,
    });
    // Root = centre of mass; wheels at the set-up's static ride height (a new car starts on its set-up, no easing).
    this.ride = this.rideTarget;
    m.setRideHeight(this.ride);
    this.stand.add(m.root);
    this.model = m;
    this.contact?.mesh.removeFromParent();
    this.contact?.dispose();
    const { front, rear, wheelRadius: radius } = def.physics;
    this.contact = new ContactShadow(
      {
        wheels: [front, rear].map((a) => ({
          mount: { x: a.track / 2, z: a.z },
          radius,
        })),
      },
      () => 0,
    );
    // (the car stands still: the patch is laid once, on level ground, and tilts with the stand)
    this.stand.quaternion.identity();
    this.stand.updateMatrixWorld();
    this.contact.update(m.root);
    this.stand.add(this.contact.mesh);
    this.levelStand();
    // Loading cue until the real model replaces the grey placeholder.
    this.loadCue.classList.add('on');
    void m.ready.then(() => {
      if (this.model === m) this.loadCue.classList.remove('on');
    });
  }

  /** Fit a tyre compound on the turntable car (tread, rim size, compound ring); applies to later cars too. */
  setTyre(tyre: TyreId): void {
    const s = this.setup;
    const change = this.tyre !== null && tyre !== this.tyre;
    this.tyre = tyre;
    // Up on the stands the wheels come off, and go back on with the new rubber (`setupFrame`).
    if (s && change && s.lift > STAND_LIFT / 2) s.swap = 0;
    else {
      this.model?.setTyre(tyre);
      s?.park.carry(tyre);
    }
  }

  /** Ride height offset (m) of the chosen suspension preset: the shown car's body eases up / down over its wheels. */
  setRide(ride: number): void {
    this.rideTarget = ride;
  }

  /** Car mode (turntable): on the gravel, or in `place` (its scape is loaded first). */
  showCar(place?: Place): void {
    this.renderer.domElement.style.cursor = 'grab';
    this.wanted = undefined;
    this.leaveSetup();
    this.setPlace(place);
    this.display(undefined);
    this.fixedShift = CAR_SHIFT;
  }

  private setPlace(place?: Place): void {
    const was = this.place;
    const same =
      was?.stage === place?.stage &&
      was?.season === place?.season &&
      was?.hour === place?.hour;
    if (same) return;
    this.place = place;
    const old = this.scape;
    if (!place || was?.stage !== place.stage || was.season !== place.season) {
      this.scape = undefined;
      old?.group.removeFromParent();
      if (place)
        void this.loadScape(place).then((scape) => {
          if (this.place !== place || !scape || !this.running) return;
          this.scape = scape;
          this.pad.add(scape.group);
          // The car's near side to the camera, as on the gravel.
          this.levelStand();
          if (!this.mapView && !this.setup) this.carLook();
        });
    }
    this.levelStand();
    if (!this.mapView && !this.setup) this.carLook();
  }

  /**
   * The stage screen shows `place`: once the player stays on it, its scape is fetched, uploaded and its programs are
   * compiled, so the car select opens in it at once.
   */
  prepareScape(place: Place): void {
    clearTimeout(this.scapeTimer);
    this.scapeTimer = window.setTimeout(() => {
      void this.loadScape(place).then((scape) => {
        if (!scape || !this.running || scape === this.scape) return;
        scape.textures.forEach((t) => this.renderer.initTexture(t));
        void this.renderer.compileAsync(scape.group, this.camera, this.scene);
      });
    }, SCAPE_DWELL);
  }

  /** The scape of a stage in a season, from the last ones or fetched. */
  private loadScape(place: Place): Promise<StageScape | null> {
    const key = `${place.stage}#${place.season}`;
    let p = this.scapes.get(key);
    this.scapes.delete(key);
    p ??= loadStageScape(
      getStage(place.stage).map,
      place.stage,
      place.season,
      Math.min(8, maxAnisotropy(this.renderer)),
    );
    this.scapes.set(key, p);
    for (const [k, old] of this.scapes) {
      if (this.scapes.size <= SCAPES_KEPT) break;
      this.scapes.delete(k);
      void old.then((s) => s !== this.scape && s?.dispose());
    }
    return p;
  }

  /** The car as the ground under it lies, and what of the pad is drawn there. */
  private levelStand(): void {
    const scape = this.setup ? undefined : this.scape;
    this.ground.visible = !scape;
    if (this.scape) this.scape.group.visible = !!scape;
    if (scape) this.stand.quaternion.copy(scape.stand);
    else this.stand.quaternion.identity();
  }

  /** The light of the car screens: the studio over the gravel, or the stage's own day. */
  private carLook(): void {
    const { place, scape } = this;
    if (place && scape) {
      const env = mapInSeason(getStage(place.stage), place.season).environment;
      this.env.apply({ ...env, timeOfDay: place.hour }, false);
    } else {
      // (a map view leaves its own ground look on the shared material)
      setGroundTint(CAR_ENV.groundTint, mapSeason(CAR_ENV));
      setGroundMoisture(null);
      this.env.apply(CAR_ENV, true);
    }
    this.env.update(this.target);
    if (scape) this.env.sun.intensity *= scape.lit(this.env);
  }

  /**
   * Setup screen: the car (`setCar` first) in its service park (crew, kit and trucks above Low graphics), the camera on
   * `shot` and the car up on axle stands when `stands`. `spares`: the tyres of the spare wheels. Call again after every
   * change.
   */
  showSetup(
    carId: string,
    shot: SetupShot,
    stands: boolean,
    spares: Record<'recommended' | 'nearby', TyreId>,
  ): void {
    this.renderer.domElement.style.cursor = 'grab';
    this.wanted = undefined;
    this.display(undefined);
    // Right of the panel, like the stage screen: the camera frames the free part of the screen.
    this.fixedShift = null;
    const def = getCar(carId);
    const team = teamForPaint(liveryInfo(def, this.livery).base);
    const key = [carId, this.livery, spares.recommended, spares.nearby].join();
    let s = this.setup;
    if (s?.key !== key) {
      s?.park.dispose();
      const car = carSize(def.physics);
      const park = new SetupPark(
        car,
        team,
        this.quality.name !== 'low',
        Math.min(8, maxAnisotropy(this.renderer)),
        new SpareWheels(def, this.livery),
        spares,
      );
      if (this.tyre) park.carry(this.tyre);
      this.pad.add(park.group);
      // The mat lies where the tyres stand: the gravel round it sinks by its thickness, not the tyres into it.
      this.ground.position.y = -MAT_THICKNESS;
      this.setup = s = {
        key,
        car,
        park,
        shot,
        pose: setupShot(shot, car),
        stands,
        lift: standLift(shot, stands),
        swap: -1,
        time: 0,
        free: false,
        spin: 0,
      };
      this.levelStand();
      this.env.apply(SETUP_ENV, true);
      this.env.update(this.target);
    }
    // A tab or an option picked: back to the view that shows it.
    s.free = false;
    s.shot = shot;
    s.stands = stands;
    s.park.setShot(shot);
  }

  private leaveSetup(): void {
    const s = this.setup;
    if (!s) return;
    this.setup = undefined;
    s.park.dispose();
    this.ground.position.y = 0;
    this.model?.setStands(0);
    if (this.tyre) this.model?.setTyre(this.tyre);
    // The turntable carries on from where the camera stands.
    this.angle = Math.atan2(this.camera.position.x, this.camera.position.z);
    this.camera.fov = 30;
    this.levelStand();
    this.carLook();
  }

  /**
   * Map mode: aerial view of `mapId`. Built on first use and cached (usually
   * already, by the background warm-up); otherwise the current view stays
   * until the map's terrain is built, then roads / trees / buildings fill in.
   */
  showMap(mapId: string): void {
    this.renderer.domElement.style.cursor = '';
    this.leaveSetup();
    this.fixedShift = null;
    this.preloadCards();
    this.wanted = this.getMap(mapId);
    if (this.wanted.ready()) this.display(this.wanted);
  }

  /**
   * Season of the map views: baked cards switch to that season's image (fetched when first shown), live views take its
   * ground tint. Applies to every map until changed.
   */
  setSeason(season: Season): void {
    if (season === this.season) return;
    this.season = season;
    for (const v of this.maps.values()) v.setSeason?.(season);
    if (this.mapView) this.applyMapLook(this.mapView);
  }

  /** The stage's environment in the shown season (ground tint). */
  private stageEnv(id: string): EnvironmentDef {
    const info = getStage(id);
    return mapInSeason(info, this.season ?? stageSeason(info)).environment;
  }

  private getMap(mapId: string): MapView {
    let view = this.maps.get(mapId);
    if (!view) {
      view = cardView(mapId, this.season);
      this.addView(view);
    }
    return view;
  }

  private addView(view: MapView): void {
    view.group.visible = false;
    this.maps.set(view.id, view);
    this.scene.add(view.group);
  }

  private liveMaps = new Map<string, { map: MapDef; stage: StageDef }>();
  private liveLoading = new Set<string>();

  /** A large map without a baked card: replace its (empty) card view with a live build. */
  private buildLive(old: MapView): MapView {
    console.warn(
      `[stage card] ${old.id}: no baked card - building the view live (bake it: /games/rally/?bakecard=${old.id})`,
    );
    const live = this.liveMaps.get(old.id);
    if (!live) {
      // The full map (baked data) is its own chunk: fetch it, keep the empty card view until it is here.
      if (!this.liveLoading.has(old.id)) {
        this.liveLoading.add(old.id);
        void loadStage(old.id).then((m) => this.liveMaps.set(old.id, m));
      }
      return old;
    }
    this.scene.remove(old.group);
    // (a live view draws the map's own ground)
    groundRest();
    const view = buildMapView(live.map, live.stage, this.quality);
    this.addView(view);
    if (this.wanted === old) this.wanted = view;
    return view;
  }

  /**
   * Start menu: get the stage screen ready while the player is still on it - every map's card starts loading (after
   * the turntable car) and the programs of the outdoor env map and of `mapId`'s view compile in the background. Else
   * the first stage view waited on all of it at once (seconds on a cold GPU shader cache); later ones were quick.
   */
  warmMap(mapId: string): void {
    if (this.warmStarted) return;
    this.warmStarted = true;
    const start = () => {
      if (!this.running) return;
      this.preloadCards();
      this.warming = this.getMap(mapId);
      void this.env.warmOutdoor();
    };
    const later = () => setTimeout(start, 300);
    if (this.model) void this.model.ready.then(later, later);
    else later();
  }

  /** Compile a map view's programs without drawing it (compile() only takes the visible objects). */
  private compileView(view: MapView): void {
    const shown = view.group.visible;
    view.group.visible = true;
    void this.renderer.compileAsync(this.scene, this.camera);
    view.group.visible = shown;
  }

  /** Start loading every map's baked card (cheap: two small files each, no map build). */
  private preloadCards(): void {
    if (this.preloaded) return;
    this.preloaded = true;
    for (const m of STAGES) this.getMap(m.id);
  }

  /**
   * DEV: bake the stage cards of `ids` (stage-card-bake.ts, saved into maps/<id>/preview/ by the dev server), one
   * after another, in `seasons` (default: each stage's own; 'all' = its own first, then the others). Stops the menu
   * loop - reload the page afterwards to see the new cards.
   */
  async bakeStageCards(
    ids: string[],
    seasons: Season | 'all' | undefined,
    log: (s: string) => void,
  ): Promise<void> {
    if (!import.meta.env.DEV) return; // the baker (and its chunk) never ships
    this.running = false;
    groundRest();
    await groundDecoded();
    const { bakeStageCard } = await import('../tools/stage-card-bake');
    for (const id of ids) {
      const own = mapSeason(getStage(id).environment);
      const list =
        seasons === 'all'
          ? [own, ...SEASONS.filter((s) => s !== own)]
          : [seasons ?? own];
      for (const season of list)
        log(await bakeStageCard(this.renderer, this.quality, id, season, log));
    }
  }

  /** The shown map's grass tint (the terrain material is shared: another map or season may have set it) and sky. */
  private applyMapLook(view: MapView): void {
    const env = this.stageEnv(view.id);
    setGroundTint(env.groundTint, mapSeason(env));
    setGroundMoisture(null);
    this.env.apply({ ...env, fogDensity: 0.25 / view.size }, false);
    this.env.update(view.center);
  }

  private display(view: MapView | undefined): void {
    if (view === this.mapView) return;
    if (this.mapView) this.mapView.group.visible = false;
    this.mapView = view;
    this.pad.visible = !view;
    if (view) {
      view.group.visible = true;
      this.applyMapLook(view);
    } else this.carLook();
  }

  private frame(dt: number): void {
    const c = this.renderer.domElement;
    const w = c.width || 1;
    const h = c.height || 1;
    // Only the requested map is built (a big budget until its terrain shows - the menu doesn't need 60 fps then).
    // No background warm-up: large maps load a baked stage card (stage-card.ts), small ones build in ~0.1 s.
    let wanted = this.wanted;
    if (wanted?.missing) wanted = this.buildLive(wanted);
    if (wanted?.build) {
      const r = step(wanted, wanted.ready() ? 8 : 30);
      if (r) this.finished(wanted, r === 2, true);
    }
    if (wanted?.ready()) this.display(wanted);
    if (this.warming?.ready()) {
      if (this.warming !== this.mapView) this.compileView(this.warming);
      this.warming = undefined;
    }

    this.loadCue.classList.toggle('map', !!this.mapView);
    if (this.mapView) {
      this.mapFrame(dt, this.mapView, w, h);
      return;
    }
    if (this.model && this.ride !== this.rideTarget) {
      // Ease to the new set-up's ride height (~0.25 s), then snap.
      const d = this.rideTarget - this.ride;
      this.ride =
        Math.abs(d) < 5e-4
          ? this.rideTarget
          : this.ride + d * Math.min(1, dt * 10);
      this.model.setRideHeight(this.ride);
    }
    const cw = this.renderer.domElement.clientWidth;
    this.loadCue.style.left = `${(0.5 + (w > h ? this.shift() : 0)) * cw}px`;
    // Back off on narrow windows so the car still fits beside the panel.
    const narrow = Math.max(1, 1.7 / (w / h));
    const cam = this.camera;
    if (this.setup) this.setupFrame(dt, this.setup, narrow);
    else {
      if (!this.held) this.angle += dt * 0.18;
      const dist = 8.2 * narrow * CAR_DIST_SCALE;
      this.scape?.light(this.env, dist);
      // (round the car as it faces: along the stage's road there)
      const at = this.angle + (this.scape?.heading ?? 0);
      // (lower in a scape: the place behind the car fills the picture, not the road)
      const low = !!this.scape;
      cam.position.set(
        Math.sin(at) * dist,
        low ? SCAPE_EYE : 1.9,
        Math.cos(at) * dist,
      );
      if (low) cam.lookAt(this.scapeTarget);
      else cam.lookAt(this.target);
    }
    this.render(w, h, 0.1, 3000);
  }

  /** The setup screen's camera, jacks and wheel change, each a step nearer to what is wanted. */
  private setupFrame(dt: number, s: SetupState, narrow: number): void {
    s.time += dt;
    const want = setupShot(s.free ? 'park' : s.shot, s.car);
    const k = 1 - Math.exp(-3.5 * dt);
    const pose = s.pose;
    const ease = (a: number, b: number) => a + (b - a) * k;
    pose.look = [0, 1, 2].map((i) =>
      ease(pose.look[i], want.look[i]),
    ) as ShotPose['look'];
    const turn = want.yaw - pose.yaw;
    pose.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
    pose.dist = ease(pose.dist, want.dist);
    pose.height = ease(pose.height, want.height);
    pose.fov = ease(pose.fov, want.fov);
    if (!s.free) s.spin *= 1 - k;
    const drift =
      s.shot === 'park' && !this.held ? Math.sin(s.time * 0.16) * 0.05 : 0;
    const cam = this.camera;
    cam.fov = pose.fov;
    cam.position.set(
      ...shotPosition({
        ...pose,
        yaw: pose.yaw + s.spin + drift,
        dist: pose.dist * narrow,
      }),
    );
    cam.lookAt(...pose.look);
    s.park.setView(cam.position.x, cam.position.z);

    const model = this.model;
    if (!model) return;
    const lift = standLift(s.shot, s.stands);
    s.lift =
      Math.abs(lift - s.lift) < 1e-3
        ? lift
        : s.lift + (lift - s.lift) * (1 - Math.exp(-6 * dt));
    let out = 0;
    if (s.swap >= 0) {
      s.swap += dt;
      out = Math.sin(Math.PI * Math.min(1, s.swap / SWAP_TIME)) * SWAP_OUT;
      if (s.swap >= SWAP_TIME / 2 && this.tyre) {
        model.setTyre(this.tyre);
        s.park.carry(this.tyre);
      }
      if (s.swap >= SWAP_TIME) s.swap = -1;
    }
    model.setStands(s.lift, out);
    if (!s.sills && !this.loadCue.classList.contains('on')) {
      s.sills = this.measureSills(model, s);
      s.park.clearCar(model.root, s.lift, GEAR_LIFT);
    }
    // (from the root, so a stand follows the spring set's ride height and the tyre's size)
    s.park.setStands(
      s.park.standSpots.map((_, i) => {
        if (s.lift <= 0.02) return 0;
        const height = s.sills
          ? model.root.position.y + s.sills[i]
          : 0.18 + s.lift;
        return Math.min(0.5, Math.max(0.1, height));
      }),
    );
  }

  /** Where the body is over each stand spot: a ray up from under the car. */
  private measureSills(model: CarModel, s: SetupState): number[] {
    const ray = new Raycaster();
    ray.camera = this.camera;
    const up = new Vector3(0, 1, 0);
    model.root.updateMatrixWorld(true);
    return s.park.standSpots.map(([x, z]) => {
      ray.set(new Vector3(x, 0.02, z), up);
      const hit = ray.intersectObject(model.root, true)[0];
      const height = hit ? hit.point.y : 0.18 + s.lift;
      return height - model.root.position.y;
    });
  }

  private mapFrame(dt: number, v: MapView, w: number, h: number): void {
    this.angle += dt * 0.05;
    this.aim(this.camera, v, w / h);
    this.render(w, h, 2, v.size * 4);
  }

  /** Aerial orbit camera for a map view. */
  /**
   * Screen shift of the subject (fraction of the width): the centre of the area right of the menu panel - panel
   * width / 2 of the canvas width (the 440 px panel: 0.17 at 1280 px, 0.11 at 1920 px). Phones (panel over most of
   * the screen): none.
   */
  private shift(): number {
    if (this.freeArea) return 0;
    if (this.fixedShift !== null) return this.fixedShift;
    const width = this.renderer.domElement.clientWidth || 1;
    const panel = this.panelRight();
    return panel > width * 0.6 ? 0 : panel / (2 * width);
  }

  private aim(cam: PerspectiveCamera, v: MapView, aspect: number): void {
    const d = this.fitDistance(v, cam.fov, aspect);
    const flat = d * Math.cos(ORBIT_ELEVATION);
    cam.position.set(
      v.center.x + Math.sin(this.angle) * flat,
      v.center.y + d * Math.sin(ORBIT_ELEVATION),
      v.center.z + Math.cos(this.angle) * flat,
    );
    cam.lookAt(v.center);
  }

  /**
   * Orbit distance (constant while it turns): the closest at which the whole stage line (+ FIT_MARGIN) is in view at
   * every sampled orbit angle - vertically, and horizontally in the room either side of the orbit centre (the
   * off-centre projection puts the centre `shift` of the width right, see `render`). Long thin stages come much
   * closer than with their bounding sphere (which is the fallback without fit points).
   */
  private fitDistance(v: MapView, fov: number, aspect: number): number {
    const t = Math.tan((fov * Math.PI) / 360);
    const shift = aspect > 1 ? this.shift() : 0;
    const tH = t * aspect * (1 - 2 * shift);
    // Lifted centre (MAP_LIFT, see `render`): less room above it, more below.
    const free = this.freeArea;
    const room = free ? 1 - free.top - free.bottom : 1;
    const tUp = t * (free ? room : 1 - 2 * MAP_LIFT);
    const tDown = t * (free ? room : 1 + 2 * MAP_LIFT);
    const key = `${fov}|${aspect.toFixed(3)}|${shift.toFixed(3)}|${room.toFixed(3)}|${v.fit.length}`;
    if (v.fitCache?.key === key) return v.fitCache.d;
    let d: number;
    if (!v.fit.length) {
      d = v.size / 2 / Math.sin(Math.atan(Math.min(tUp, tH)));
    } else {
      d = 0;
      const ce = Math.cos(ORBIT_ELEVATION);
      const se = Math.sin(ORBIT_ELEVATION);
      for (let k = 0; k < FIT_ANGLES; k++) {
        const a = (k / FIT_ANGLES) * Math.PI * 2;
        // Camera looks along f = -(sin a ce, se, cos a ce); right = f x up; camera up = right x f.
        const fx = -Math.sin(a) * ce;
        const fy = -se;
        const fz = -Math.cos(a) * ce;
        const rl = Math.hypot(fz, fx);
        const rx = -fz / rl;
        const rz = fx / rl;
        const ux = -rz * fy;
        const uy = rz * fx - rx * fz;
        const uz = rx * fy;
        for (const p of v.fit) {
          const px = p.x - v.center.x;
          const py = p.y - v.center.y;
          const pz = p.z - v.center.z;
          const x = Math.abs(px * rx + pz * rz) * FIT_MARGIN;
          const yc = (px * ux + py * uy + pz * uz) * FIT_MARGIN;
          const y = Math.abs(yc) / (yc > 0 ? tUp : tDown);
          const z = px * fx + py * fy + pz * fz;
          d = Math.max(d, Math.max(x / tH, y) - z);
        }
      }
    }
    v.fitCache = { key, d };
    return d;
  }

  /**
   * A part of a map view finished building. Map cards are re-baked (the requested
   * map after every part; background maps once, at the end - each bake swaps the
   * environment twice); other hidden views upload their new meshes.
   */
  private finished(v: MapView, all: boolean, wanted: boolean): void {
    if (v.card) {
      if (all || wanted || v === this.mapView) this.bake(v);
      if (all) v.freeDetail();
    } else if (v !== this.mapView) this.upload(v);
  }

  /**
   * Render a large map's detail meshes straight down into its card texture, lit
   * by the map's own environment (lighting is baked; the card mesh is unlit).
   */
  private bake(v: MapView): void {
    const card = v.card!;
    const env = this.stageEnv(v.id);
    const shown = v === this.mapView;
    const prevEnv = this.env.def;
    const prevStudio = this.env.studio;
    if (!shown) this.env.apply({ ...env, fogDensity: 0 }, false);
    setGroundTint(env.groundTint, mapSeason(env));
    setGroundMoisture(null);
    const fog = this.scene.fog;
    this.scene.fog = null;
    // Only v's detail: hide the car pad, sky, other maps and v's overlay.
    this.pad.visible = false;
    this.env.sky.visible = false;
    for (const m of this.maps.values()) m.group.visible = m === v;
    v.overlay.visible = false;
    v.detail.visible = true;

    const cam = this.bakeCam;
    cam.left = -card.w / 2;
    cam.right = card.w / 2;
    cam.top = card.h / 2;
    cam.bottom = -card.h / 2;
    cam.near = 1;
    cam.far = 6000;
    // Looking straight down, screen-up = -Z: texture v = 1 at z0 (AerialTerrain UVs).
    cam.up.set(0, 0, -1);
    cam.position.set(
      card.x0 + card.w / 2,
      card.minY + 5000,
      card.z0 + card.h / 2,
    );
    cam.lookAt(card.x0 + card.w / 2, card.minY, card.z0 + card.h / 2);
    cam.updateProjectionMatrix();
    this.renderer.setRenderTarget(card.target);
    this.renderer.render(this.scene, cam);
    this.renderer.setRenderTarget(null);
    card.baked = true;

    v.detail.visible = false;
    v.overlay.visible = true;
    for (const m of this.maps.values()) m.group.visible = m === this.mapView;
    this.pad.visible = !this.mapView;
    this.env.sky.visible = true;
    this.scene.fog = fog;
    if (!shown) this.env.apply(prevEnv, prevStudio);
    if (this.mapView) {
      const env = this.stageEnv(this.mapView.id);
      setGroundTint(env.groundTint, mapSeason(env));
    }
  }

  /**
   * Draw a hidden map view once into a small off-screen target, so its new
   * meshes are uploaded (and shaders compiled) during the warm-up instead of
   * on the first frame the stage is selected.
   */
  private upload(v: MapView): void {
    // Only `v`: hide what is on screen (the car pad or the shown map).
    const shown = this.mapView?.group ?? this.pad;
    shown.visible = false;
    v.group.visible = true;
    const cam = this.uploadCam;
    this.aim(cam, v, 1);
    cam.far = v.size * 4;
    cam.updateProjectionMatrix();
    this.renderer.setRenderTarget(this.uploadTarget);
    this.renderer.render(this.scene, cam);
    this.renderer.setRenderTarget(null);
    v.group.visible = false;
    shown.visible = true;
  }

  /** What the depth of field holds sharp. */
  private focus(): Vector3 {
    return this.setup
      ? this.focusPoint.set(...this.setup.pose.look)
      : this.target;
  }

  private focusPoint = new Vector3();

  private render(w: number, h: number, near: number, far: number): void {
    const cam = this.camera;
    cam.near = near;
    cam.far = far;
    // Off-centre projection: keep the subject right of the menu panel (also updates the projection).
    const shift = w > h ? this.shift() : 0;
    // Stage view: the subject a little above the middle (MAP_LIFT); setup: below the card top right, well below on a
    // short screen, where the card reaches half way down; the other car screens: vertically centred. One at a time:
    // centred between the bar and the card instead (`freeArea`).
    const free = this.freeArea;
    const short = this.renderer.domElement.clientHeight < 560;
    const lift = free
      ? (h * (free.bottom - free.top)) / 2
      : this.mapView
        ? h * MAP_LIFT
        : this.setup
          ? -h * (short ? 0.13 : 0.02)
          : 0;
    cam.setViewOffset(w, h, -w * shift, lift, w, h);
    // The car reflects this sky / studio alone (a stage driven before on this page left its surroundings on).
    surroundOff();
    this.env.follow(cam.position);
    if (this.dof && !this.mapView)
      this.dof.render(this.scene, cam, cam.position.distanceTo(this.focus()));
    else this.renderer.render(this.scene, cam);
  }

  dispose(): void {
    this.running = false;
    this.model?.dispose();
    this.contact?.dispose();
    this.setup?.park.dispose();
    for (const v of this.maps.values()) v.dispose();
    clearTimeout(this.scapeTimer);
    for (const p of this.scapes.values()) void p.then((s) => s?.dispose());
    this.ground.geometry.dispose();
    // (the stage that follows draws them all, on the same shared material)
    groundRest();
    this.env.dispose();
    this.dof?.dispose();
    this.uploadTarget.dispose();
    disposeRenderer(this.renderer);
  }
}

/**
 * Large maps: scatter thinned for the aerial view (Petralica ~190k trees ->
 * ~85k circles over the whole map) - the skipped instances are never generated;
 * rocks (not drawn up there) are dropped. `grow` = tree circle radius factor so
 * woods still cover the same ground.
 */
function previewMap(map: MapDef): { map: MapDef; grow: number } {
  const b = map.bounds;
  const k = Math.min(
    1,
    LARGE_MAP_AREA / ((b.maxX - b.minX) * (b.maxZ - b.minZ)),
  );
  const scatter = map.scatter
    .filter(
      (r) =>
        !r.detail &&
        (isTreeType(r.asset) || getAssetMeta(r.asset).category !== 'rocks'),
    )
    .map((r) => ({
      ...r,
      density: r.density * k,
      rows: r.rows && { ...r.rows, keep: (r.rows.keep ?? 0.93) * k },
    }));
  return { map: { ...map, scatter }, grow: Math.min(3, 1 / Math.sqrt(k)) };
}

/**
 * Map view from the map's baked stage card (stage-card.ts): nothing to build, `ready()` once the two files are loaded
 * and decoded. Marked `missing` when the map has no card yet (the menu then builds it live).
 */
function cardView(mapId: string, wantSeason?: Season): MapView {
  const map = getStage(mapId);
  const group = new Group();
  const detail = new Group();
  const overlay = new Group();
  group.add(detail, overlay);
  let loaded = false;
  let mesh: Mesh | undefined;
  let marks: ReturnType<typeof stageOverlay> | undefined;
  let data: StageCardData | undefined;
  /** The season shown / being fetched, and every season's image fetched so far. */
  let shown: Season | undefined;
  const images = new Map<Season, Texture>();
  /** The small copies shown so far (stage-card.ts `thumb`). */
  const smalls: Texture[] = [];
  /** Floor colour of a season's image (the card's faded edge). */
  const floorOf = (season: Season) =>
    new Color(data!.seasons?.[season]?.floor ?? data!.floor);
  const apply = (texture: Texture, season: Season) => {
    if (!mesh) return;
    (mesh.material as MeshBasicMaterial).map = texture;
    (mesh.material as MeshBasicMaterial).needsUpdate = true;
    marks?.setFloor(floorOf(season));
  };
  const show = (season: Season) => {
    shown = season;
    if (!data) return;
    const had = images.get(season);
    if (had) return apply(had, season);
    const d = data;
    void loadStageCardThumb(d, season).then((t) => {
      if (!t) return;
      smalls.push(t.texture);
      if (shown === season && !images.has(season) && t.season === season)
        apply(t.texture, season);
    });
    void loadStageCard(map.map, mapId, season, data).then((c) => {
      // A season that was not baked comes back as the card's own image (already held).
      const dup = images.get(c.season);
      if (dup) c.texture.dispose();
      else images.set(c.season, c.texture);
      if (shown === season) apply(dup ?? c.texture, c.season);
    });
  };
  const view: MapView = {
    id: mapId,
    group,
    detail,
    overlay,
    center: new Vector3(),
    size: 1,
    ready: () => loaded,
    fit: [],
    build: null,
    freeDetail: () => {},
    setSeason: show,
    dispose: () => {
      mesh?.geometry.dispose();
      for (const t of images.values()) t.dispose();
      for (const t of smalls) t.dispose();
      (mesh?.material as MeshBasicMaterial | undefined)?.dispose();
      marks?.dispose();
    },
  };
  /** Mesh, route and floor from the card's data, with the picture at hand (the small copy first). */
  const build = (card: StageCard) => {
    const d = card.data;
    // Relief exaggeration around the card's lowest point (flat maps read better with some).
    const relief = map.previewRelief ?? 1;
    const base = d.grid.min;
    const ex = (y: number) => base + (y - base) * relief;
    mesh = cardMesh(card, relief, base);
    overlay.add(mesh);
    const points: Vector3[] = [];
    for (let i = 0; i < d.stage.length; i += 3)
      points.push(new Vector3(d.stage[i], ex(d.stage[i + 1]), d.stage[i + 2]));
    view.center.set(d.center[0], ex(d.center[1]), d.center[2]);
    view.size = d.size;
    view.fit = thin(points);
    marks = stageOverlay({
      points,
      size: d.size,
      floor: {
        ...cardPoint(d.rect, 0.5, 0.5),
        y: base - 5,
        radius: Math.max(d.rect.w, d.rect.h) * 4,
        color: floorOf(card.season),
      },
    });
    overlay.add(marks.group);
    loaded = true;
    // A season picked while this one was loading.
    const picked = shown && shown !== card.season && images.get(shown);
    if (picked) apply(picked, shown!);
  };
  void loadStageCardData(map.map, mapId)
    .then(async (d) => {
      data = d;
      if (import.meta.env.DEV && d.version !== STAGE_CARD_VERSION)
        console.warn(
          `[stage card] ${mapId}: out of date (baker changed) - re-bake: /games/rally/?bakecard=${mapId}`,
        );
      // Dev only: the data hash needs the full map (its own chunk), so check it apart from showing the card.
      if (import.meta.env.DEV)
        void loadStage(mapId).then(({ map: full, stage }) => {
          const own = d.season ?? mapSeason(full.environment);
          const stale = [
            own,
            ...(Object.keys(d.seasons ?? {}) as Season[]),
          ].filter(
            (s) =>
              (s === own ? d.hash : d.seasons?.[s]?.hash) !==
              stageCardHash(mapInSeason(full, s), stage),
          );
          if (stale.length)
            console.warn(
              `[stage card] ${mapId}: out of date (map changed: ${stale.join(', ')}) - re-bake: /games/rally/?bakecard=${mapId}&season=<season>`,
            );
        });
      // The small copy from the JSON right away, the full image over it once fetched and decoded.
      const want = shown ?? wantSeason;
      const small = await loadStageCardThumb(d, want);
      if (small) {
        smalls.push(small.texture);
        shown ??= small.season;
        build({ data: d, ...small });
      }
      const card = await loadStageCard(map.map, mapId, want, d);
      const held = images.get(card.season);
      if (held) card.texture.dispose();
      else images.set(card.season, card.texture);
      const texture = held ?? card.texture;
      if (!mesh) build({ ...card, texture });
      else if (shown === want || shown === card.season)
        apply(texture, card.season);
      if (shown === undefined || shown === want) shown = card.season;
    })
    .catch(() => {
      // No full image: the small copy stays up; a card with nothing to show is built live.
      if (!loaded) view.missing = true;
      else if (import.meta.env.DEV)
        console.warn(`[stage card] ${mapId}: the full image did not load`);
    });
  return view;
}

function buildMapView(
  map: MapDef,
  stageDef: StageDef,
  quality: QualitySettings,
): MapView {
  const mapId = stageDef.id;
  const b = map.bounds;
  const large = (b.maxX - b.minX) * (b.maxZ - b.minZ) > LARGE_MAP_AREA;
  const preview = large ? previewMap(map) : undefined;
  const world = new World(preview?.map ?? map, stageDef);
  // Map extent (terrain floor) vs the stage: the orbit camera circles the STAGE (start -> finish bounding box),
  // not the map bounds - on maps where the stage uses a corner of the map (Ajvatovci) the view stays on it.
  const mapSize = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const stage = stageBox(world);
  const size = stage.size;
  const center = new Vector3(
    stage.x,
    world.heightAt(stage.x, stage.z),
    stage.z,
  );
  const group = new Group();
  const detail = new Group();
  const overlay = new Group();
  group.add(detail, overlay);

  // Map rect covered by the terrain (and the card texture).
  const x0 = b.minX - RENDER_MARGIN;
  const z0 = b.minZ - RENDER_MARGIN;
  const w = b.maxX - b.minX + 2 * RENDER_MARGIN;
  const h = b.maxZ - b.minZ + 2 * RENDER_MARGIN;
  // ~8 m cells (the old aerial LOD) on small maps, 512 cells along the long side at most.
  const terrain = new AerialTerrain(
    world,
    Math.min(512, Math.ceil(Math.max(w, h) / 8)),
  );
  const road = new Group();
  const streamer = new InstanceStreamer(world, {
    lodScale: Math.max(2.5, quality.lodScale * 3),
    detailDensity: 0,
    rebuildDistance: 25,
    budgetMs: 2,
  });
  const trees = preview && new AerialTrees(world, preview.grow);
  if (trees) {
    // Trees are green circles; buildings / props stay models.
    streamer.filter = (asset) => getAssetMeta(asset).category !== 'vegetation';
    detail.add(trees.mesh);
  }
  detail.add(terrain.mesh, road, streamer.group);

  let card: MapCard | undefined;
  let cardTerrain: AerialTerrain | undefined;
  if (large) {
    detail.visible = false;
    const long = Math.max(w, h);
    const tw = Math.round((CARD_TEXTURE * w) / long);
    const th = Math.round((CARD_TEXTURE * h) / long);
    const target = new WebGLRenderTarget(tw, th, {
      type: HalfFloatType,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
    });
    target.texture.anisotropy = 8;
    cardTerrain = new AerialTerrain(
      world,
      Math.floor(Math.sqrt((CARD_QUADS * long) / Math.min(w, h))),
      new MeshBasicMaterial({ map: target.texture }),
    );
    cardTerrain.mesh.receiveShadow = false;
    overlay.add(cardTerrain.mesh);
    card = {
      mesh: cardTerrain.mesh,
      target,
      x0,
      z0,
      w,
      h,
      minY: 0,
      baked: false,
    };
  }

  function* build(): Generator<boolean | void> {
    while (!terrain.update(0)) yield;
    if (cardTerrain) while (!cardTerrain.update(0)) yield;
    yield true;
    road.add(yield* roadMeshJob(world));
    yield true;
    if (trees) {
      yield* trees.job();
      yield true;
    }
    while (!streamer.commits) {
      streamer.update(center);
      yield;
    }
  }

  // Stage highlight (ribbon + start / finish poles) and the floor beyond the map, at its lowest point.
  let minY = Infinity;
  for (let i = 0; i <= 16; i++)
    for (let j = 0; j <= 16; j++)
      minY = Math.min(
        minY,
        world.analytic.height(
          b.minX + ((b.maxX - b.minX) * i) / 16,
          b.minZ + ((b.maxZ - b.minZ) * j) / 16,
        ),
      );
  if (card) card.minY = minY - 100;
  const line = stagePoints(world);
  const stageMarks = stageOverlay({
    points: line,
    size,
    floor: {
      x: cx,
      y: minY - 5,
      z: cz,
      radius: mapSize * 4,
      color: new Color(0x5a5c48),
    },
  });
  overlay.add(stageMarks.group);

  let detailFreed = false;
  const freeDetail = () => {
    if (detailFreed) return;
    detailFreed = true;
    group.remove(detail);
    terrain.dispose();
    trees?.dispose();
    streamer.dispose();
    road.traverse((o) => (o as Mesh).geometry?.dispose());
  };
  return {
    id: mapId,
    group,
    detail,
    overlay,
    center,
    size,
    card,
    ready: () => (card ? card.baked : terrain.done),
    fit: thin(line),
    build: build(),
    freeDetail,
    dispose: () => {
      freeDetail();
      if (card) {
        cardTerrain!.dispose();
        (card.mesh.material as MeshBasicMaterial).dispose();
        card.target.dispose();
      }
      stageMarks.dispose();
    },
  };
}
