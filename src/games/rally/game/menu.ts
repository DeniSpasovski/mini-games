import { sourceListHtml } from '../../../shared/about';
import { ALL_CARS, carName, CARS, DEFAULT_CAR } from '../cars';
import {
  clampCarNumber,
  MAX_CAR_NUMBER,
  MIN_CAR_NUMBER,
  rallyName,
  type RallyBadge,
} from '../cars/shared/rally-badge';
import {
  customColor,
  customLivery,
  liveryName,
  liveryOrder,
  validLivery,
} from '../cars/shared/livery';
import type { CarDef } from '../cars/shared/types';
import {
  loadQuality,
  gpuName,
  isIntegratedGpu,
  needsAutoQuality,
  qualityForFrameMs,
  QUALITY,
  saveAutoQuality,
  saveQuality,
  type QualityName,
  type QualitySettings,
} from '../engine/quality';
import { glOf } from '../engine/gpu/switch';
import { ALL_STAGES, DEFAULT_STAGE, MAPS, STAGES, stagesOf } from '../maps';
import { MONTH_NAMES, seasonMonth, stageSeason } from '../maps/shared/climate';
import {
  slotHour,
  stageHumidity,
  stageTemps,
} from '../maps/shared/day-temperature';
import { SEASON_LABELS, SEASONS, seasonParam, type Season } from '../season';
import type { SourceLink, StageInfo } from '../maps/shared/types';
import { peakPower } from '../physics/drivetrain';
import {
  applySetup,
  compliance,
  SETUP_COLORS,
  SETUP_FOR_TYRE,
  SETUP_IDS,
  SETUP_NAMES,
  setupCharacter,
} from '../physics/car-setup';
import { carGripRating, carTyreLabel } from '../physics/car-tyres';
import {
  applyGearing,
  GEARING_IDS,
  GEARING_NAMES,
  gearTopSpeeds,
  isGearingId,
  hasGearings,
  topSpeed,
} from '../physics/gearing';
import { SURFACES } from '../physics/surfaces';
import { loadStageRise } from '../tools/stage-card';
import {
  GRIP_LABELS,
  isTyreId,
  tyreChoices,
  TYRES,
  wetTyre,
  type TyreId,
} from '../physics/tyres';
import type { CarPhysicsDef, GearingId, SetupId } from '../physics/types';
import { isTestCar, isTestStage, TEST_NOTE } from '../release';
import { portalUrl } from '../../../shared/portal-link';
import { paramNumber, paramOneOf } from '../../../shared/url-params';
import gameManifest from '../game.json';
import {
  DISPLAY_MODES,
  isHdrDisplay,
  loadDisplayMode,
  saveDisplayMode,
} from '../engine/display';
import { CAR_SILHOUETTES } from './car-silhouettes';
import { CAMERA_MODES, type CameraMode } from './camera-rig';
import { isTouchDevice } from './touch-controls';
import {
  PAD_STEER_LABELS,
  PAD_STEER_MODES,
  type PadSteerMode,
} from './pad-steering';
import {
  activateFocused,
  focusables,
  GamepadMenuNav,
  watchMenuTick,
  moveFocus,
  type NavAction,
  type NavDir,
} from '../../../shared/pad-nav';
import { MenuMusic, MUSIC_CREDITS } from './menu-music';
import { MenuTick } from '../../../shared/menu-tick';
import {
  loadSettings,
  saveSettings,
  type BloomLevel,
  type MotionBlurLevel,
  type ObjectDistance,
  FRAME_LIMIT,
  type FrameRateLimit,
  type RenderScale,
  type RallySettings,
} from './settings';
import {
  SEASON_ICONS,
  SETUP_ICONS,
  TIME_ICONS,
  WEATHER_ICONS,
} from './menu-icons';
import {
  isRaining,
  WEATHER_LABELS,
  offeredWeathers,
  WEATHER_LOOKS,
  weatherLook,
  weatherParam,
  type Weather,
} from '../weather';
import { Showroom } from './showroom';
import { replayUrl } from './replay/debug-export';
import { confirmButton, nameForm, storageLine } from './replay/manage-ui';
import { clearGenCache, setGenCacheEnabled } from '../world/gen-cache';
import {
  deleteReplay,
  isNamed,
  listReplays,
  renameReplay,
  REPLAYS_ENABLED,
  type ReplayMeta,
} from './replay/store';

import {
  formatDelta,
  formatTime,
  isOldRun,
  loadTimes,
  oldRunLabel,
  runConditions,
  bestSectorTimes,
  sectorTimes,
  timesVersion,
  type RunRecord,
} from './stage';
import {
  formatHour,
  slotFor,
  TIMES_OF_DAY,
  timeOfDay,
  type TimeOfDay,
  type TimeOfDayId,
} from './time-of-day';

/** Auto saves listed per stage on Stage times (the rest: a count; "Delete auto saves" clears them all). */
const AUTO_SHOWN = 8;

/** Game version (game.json, semver 0.x.y), shown in the menu + About. */
const VERSION = gameManifest.version;

const CAR_IDS = CARS.map((c) => c.id);

const KEY_DIRS: Record<string, NavDir> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

/** Third-party models of the background cars and trucks (parked, traffic) - not drivable cars. */
const NPC_CARS: SourceLink[] = [
  {
    label: 'Generic passenger car pack (Comrade1280, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5',
    note: 'parked cars and pickups - CC BY 4.0',
  },
  {
    label: 'Low Poly Vehicle Mini Pack 7 (Vladek, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/low-poly-vehicle-mini-pack-7-c8fce59e51874a4182dc20a66cbc6c74',
    note: 'parked vans and trucks - CC BY 4.0',
  },
  {
    label: 'Generic civil service vehicles pack (Comrade1280, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/generic-civil-service-vehicles-pack-8ff2a13f30914932a70c7950cfa58465',
    note: 'police car and ambulance of the USA maps - CC BY 4.0',
  },
  {
    label: 'Mercedes Vito Ambulanta (solid3DDD, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/mercedes-vito-ambulanta-c72f3a8962d847949e607e12fb18600f',
    note: 'European ambulance, lettering made generic - CC BY 4.0',
  },
  {
    label:
      'Fire engine/Fire truck low poly game asset (Have a name, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/fire-enginefire-truck-low-poly-game-asset-2f663c7477374d30af9f80c528fff55c',
    note: 'fire engine of the Macedonian maps - CC BY 4.0',
  },
  {
    label: 'Fire Truck (amongus, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/fire-truck-4a0d8c5bfca643d2aaa9b113ff752c26',
    note: 'fire truck of the USA map - CC BY 4.0',
  },
  {
    label: 'Old tractor - Ferguson TE20 (Fredrik Johansen, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/old-tractor-ferguson-te20-604cb70b362846ba8a3e835bff65ae7b',
    note: 'old tractor in the villages, simplified and painted red - CC BY 4.0',
  },
  {
    label: 'Low Poly Truck (FS 3D Studio, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/low-poly-truck-d61a2ac0a706462ebf82459907f21573',
    note: 'parked tractor units, trailers and box trucks, recoloured - CC BY 4.0',
  },
  {
    label: 'Dump Truck (ElectroNick, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/dump-truck-781c616da8f44982a59cb3fc3fa67f98',
    note: 'parked dump trucks, recoloured - CC BY 4.0',
  },
];

const PLANTS: SourceLink[] = [
  {
    label:
      'Oak, maple, birch, fir, bush, lilac and pine packs (LOLIPOP, Sketchfab)',
    url: 'https://sketchfab.com/lolipop_1707',
    note: 'the leaf and needle sprays of the generated trees, and catalog model trees and shrubs - CC BY 4.0',
  },
  {
    label: 'High Detail Elm Tree Collection (Jagobo, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/high-detail-elm-tree-collection-0fee36ee370244688c91ab430f87b039',
    note: 'catalog elms, converted and simplified - CC BY 4.0',
  },
  {
    label: 'Rigged & Animated Weeping Willows (Jagobo, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/rigged-animated-weeping-willows-c315c039042240dbbc0c2704f7cec83c',
    note: 'catalog weeping willows, converted and simplified - CC BY 4.0',
  },
  {
    label: 'Realistic Wheat (Graphetta, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/realistic-wheat-50270968690441d3ad9d2a8924c7338b',
    note: 'wheat fields, green in spring - CC BY 4.0',
  },
  {
    label: 'Corn! Corn! Corn! (Tiia Tuulia, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/corn-corn-corn-10187bc37c9e42ef8770b28452ee7cd3',
    note: 'corn fields, dry in autumn - CC BY 4.0',
  },
  {
    label: 'Reed Plants Pack (Nicholas-3D, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/reed-plants-pack-bc77ea5218e44f2dbc23b2a4aef0c898',
    note: 'reeds on the canal banks - CC BY 4.0',
  },
  {
    label: 'Ground Cover Foliage Showcase (Nicholas-3D, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/ground-cover-foliage-showcase-ae35b4f7856644f58860b1f0c889848a',
    note: 'cattails among the reeds - CC BY 4.0',
  },
];

const PROPS: SourceLink[] = [
  {
    label: 'Hay bales (Abby Crawford, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/hay-bales-9a9f28d0e59a43e49d860912c47b8767',
    note: 'straw of the hay bales - CC BY 4.0',
  },
  {
    label: 'SimReady Assets (NVIDIA)',
    url: 'https://huggingface.co/datasets/nvidia/simready-assets',
    note: 'service park and yard props (tool chest, tyre racks, jacks, axle stands, flood light, bins, pallets, drums, IBC tank ...) - CC BY 4.0',
  },
  {
    label: 'Poly Haven models',
    url: 'https://polyhaven.com/models',
    note: 'service park table and chairs, generator, jerrycans, underpass wall lamps, power poles, village benches, bins, utility cabinets, picnic tables; the grass, nettles, dandelions, ferns and reeds by the roads; the rock bands - CC0',
  },
];

const NIGHT_SKY: SourceLink[] = [
  {
    label: 'Yale Bright Star Catalogue (NASA HEASARC)',
    url: 'https://heasarc.gsfc.nasa.gov/W3Browse/star-catalog/bsc5p.html',
    note: 'the stars of the night sky - public domain',
  },
  {
    label: 'CGI Moon Kit (NASA Scientific Visualization Studio)',
    url: 'https://svs.gsfc.nasa.gov/4720/',
    note: 'the moon - NASA, public domain',
  },
  {
    label:
      'Deep Star Maps 2020 (NASA/Goddard Scientific Visualization Studio; Gaia DR2: ESA/Gaia/DPAC)',
    url: 'https://svs.gsfc.nasa.gov/4851/',
    note: 'the Milky Way',
  },
];

const BUILT_WITH: SourceLink[] = [
  { label: 'three.js', url: 'https://threejs.org/', note: 'rendering, MIT' },
  { label: 'Rsbuild', url: 'https://rsbuild.rs/', note: 'build tooling, MIT' },
  {
    label: 'Barlow / Barlow Condensed',
    url: 'https://github.com/jpt/barlow',
    note: 'UI fonts, SIL Open Font License 1.1',
  },
];

/** The spectators, the other people's base bodies and the crew's helmet (THIRD-PARTY.md). */
const PEOPLE_CREDITS: SourceLink[] = [
  {
    label: 'MakeHuman and its community asset packs',
    url: 'https://static.makehumancommunity.org/',
    note: 'the people at the stages and parks - CC0; some clothes CC BY (Mindfront, punkduck, Elvaerwyn, culturalibre, janexx)',
  },
  {
    label: 'Male Base Mesh (Low Poly) (FormForge3D, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/male-base-mesh-low-poly-fece8bfaefdb42cb9fc2a9492ffa18c7',
    note: 'crews in their seats (men), dressed in code - CC BY 4.0',
  },
  {
    label: 'Female Base Mesh (Low Poly) (FormForge3D, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/female-base-mesh-low-poly-b80022fb9db94c9e83cae5361931b3c9',
    note: 'crews in their seats (women), dressed in code - CC BY 4.0',
  },
  {
    label: 'Racing helmet (MizuCorp, Sketchfab)',
    url: 'https://sketchfab.com/3d-models/racing-helmet-b92c1426837e47778db2487f2c2d7121',
    note: "driver's and co-driver's helmets, simplified and painted - CC BY 4.0",
  },
];

/** Research behind the suspension model (PHYSICS.md "Dampers and bump stop"). Read only, nothing copied. */
const SUSPENSION_RESEARCH: SourceLink[] = [
  {
    label: 'Implementing racing games (Game Developer)',
    url: 'https://www.gamedeveloper.com/design/implementing-racing-games-an-intro-to-different-approaches-and-their-game-design-trade-offs',
    note: 'arcade vs simulation suspension',
  },
  {
    label:
      'Rendering and simulation in an offroad driving game (Game Developer)',
    url: 'https://www.gamedeveloper.com/programming/rendering-and-simulation-in-offroad-driving-game',
    note: 'raycast wheels on rough ground',
  },
  {
    label: 'Passive suspension and asymmetric damping (arXiv 2605.05235)',
    url: 'https://arxiv.org/abs/2605.05235',
    note: 'rebound vs bump damping',
  },
];

/** Research behind the brake model (PHYSICS.md "Brakes"). Read only, nothing copied. */
const BRAKE_RESEARCH: SourceLink[] = [
  {
    label: 'Brembo: World Rally Championship brakes',
    url: 'https://www.brembo.com/en/motorsport/wrc',
    note: 'rally disc sizes, temperatures',
  },
  {
    label: 'Skoda Motorsport: Fabia R5 brakes',
    url: 'https://www.skoda-motorsport.com/en/6-interesting-facts-about-fabia-r5-brakes-rally-technology/',
    note: 'tarmac and gravel kits',
  },
  {
    label: 'DBA: motorsport rotor temperature bulletin',
    url: 'https://dba.com.au/wp-content/uploads/2022/10/Technical_Bulletin_DBA_MotorSport_Important_Information.pdf',
    note: 'disc and pad temperatures',
  },
  {
    label: 'High temperature fade of brake friction materials',
    url: 'https://koreascience.or.kr/article/CFKO200111921184854.page',
    note: 'friction loss at extreme braking temperatures',
  },
  {
    label: 'Wikipedia: Brake fade',
    url: 'https://en.wikipedia.org/wiki/Brake_fade',
    note: 'why hot pads lose bite',
  },
  {
    label: 'Counterman: drum brakes',
    url: 'https://www.counterman.com/drum-brakes-the-beat-goes-on/',
    note: 'how drum brakes work and where they are used',
  },
];

/** Research behind the tyre types and the tyre temperature model (PHYSICS.md "Tyre types", "Tyre temperature"). Read only, nothing copied. */
const TYRE_RESEARCH: SourceLink[] = [
  {
    label: 'Tyre friction vs temperature (rig test, PMC)',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9459800/',
    note: 'grip curve, warm-up under sliding',
  },
  {
    label: 'Izze Racing: tyre temperature white paper',
    url: 'https://www.izzeracing.com/ewExternalFiles/Izze_Racing_White_Paper_Tire_Temperature.pdf',
    note: 'grip vs temperature shape',
  },
  {
    label: 'Rubber friction and temperature (arXiv 2602.22078)',
    url: 'https://arxiv.org/pdf/2602.22078',
    note: 'glass transition, peak grip temperature',
  },
  {
    label: 'Pirelli press: tarmac rally tyres on wet and dry asphalt',
    url: 'https://press.pirelli.com/p-zero-ra-wrc-shows-reliability-on-wet-and-dry-asphalt/',
    note: 'tarmac tyre temperatures',
  },
  {
    label: 'Pirelli press: gravel rally tyres in Finland',
    url: 'https://press.pirelli.com/scorpion-kx-soft-stars-on-opening-day-of-rally-finland/',
    note: 'gravel tyre temperatures',
  },
];

/**
 * Main menu flow:  welcome -> (options) / map select -> car select -> start; the car screen has an optional
 * "Setup car" screen (tyres + suspension + gearing, defaults = the stage recommendation, see PHYSICS.md / README
 * "Setup screen").
 * Mouse, keyboard (arrows, Enter, Esc = back) or gamepad (d-pad / stick,
 * A confirm, B back - see pad-nav.ts). The selected car turns on a
 * 3D showroom behind the panel. Resolves with the chosen stage.
 */
export interface MenuResult {
  /** Stage id. */
  stage: string;
  car: string;
  livery: number;
  tyre: TyreId;
  setup: SetupId;
  gearing: GearingId;
  /** Hour of day picked on the stage screen (`?tod=`); missing = the stage's own. */
  tod?: number;
  /** Season picked on the stage screen (`?season=`); missing = the stage's own. */
  season?: Season;
  /** Weather picked on the stage screen (`?weather=`); missing = dry. */
  weather?: Weather;
}

type Screen =
  'welcome' | 'options' | 'about' | 'times' | 'map' | 'car' | 'setup';

export function runMenu(container: HTMLElement): Promise<MenuResult> {
  return new Promise((resolve) => {
    const menu = new MainMenu(container, loadQuality(), (r) => {
      menu.dispose();
      resolve(r);
    });
  });
}

class MainMenu {
  private root = document.createElement('div');
  private panel: HTMLDivElement;
  readonly showroom: Showroom;
  private screen: Screen = 'welcome';
  private settings: RallySettings;
  private mapIndex: number;
  private timesMap = 0;
  /** Time of day picked on the stage screen (not remembered); missing = each stage's own. */
  private time?: TimeOfDayId;
  /** Season picked on the stage screen (not remembered); missing = each stage's own. */
  private season?: Season;
  /** Weather picked on the stage screen (not remembered); starts from `?weather=` (the run just left), else dry. */
  private weather: Weather = weatherParam(
    new URLSearchParams(location.search).get('weather'),
  );
  /** `?season=` on the menu URL (the run just left): the season of every stage until one is picked. */
  private readonly urlSeason = paramOneOf(
    new URLSearchParams(location.search).get('season'),
    SEASONS,
    undefined,
  );
  /** `?tod=` on the menu URL (the run just left): the hour of every stage until a time is picked. */
  private readonly urlHour = paramNumber(
    new URLSearchParams(location.search).get('tod'),
    0,
    24,
    undefined,
  );
  private carIndex: number;
  /** Drivetrain filter on the car screen (not remembered: the menu opens on All). */
  private driveFilter: DriveFilter = 'all';
  /** The detail card (`.menu-side-card` / `.menu-times-card`) is minimized to its tab, kept while moving between screens. */
  private cardMin = false;
  /** Last own colour per car this visit, offered again when the player comes back to "Custom colour". */
  private readonly ownColour = new Map<string, string>();
  /** Repaint waiting for the colour picker to rest. */
  private paintWait = 0;
  /** Setup screen choices for one map + car (anything else resets to the stage recommendation, nothing is saved). */
  private pick: {
    map: string;
    car: string;
    tyre: TyreId;
    setup: SetupId;
    gearing: GearingId;
  } | null = null;
  /**
   * Setup screen: 0 = tyre row, 1 = suspension row, 2 = gearing row (cars that can change it) - up / down switch, left /
   * right change the choice.
   */
  private setupRow = 0;
  /** A landscape phone (PHONE_SCREEN): compact menus, Stage times one at a time too. */
  private readonly phone = window.matchMedia(PHONE_SCREEN);
  /** Wider than tall: stages and cars show one at a time, with a grid of all of them (`pickerScreen`). */
  private readonly landscape = window.matchMedia('(orientation: landscape)');
  /** The grid of all stages / cars is open over the view. */
  private grid = false;
  private onResize = () => this.frameSubject();
  private onLayoutChange = () => this.show(this.screen);
  private music: MenuMusic;
  private onKey = (e: KeyboardEvent) => this.key(e);
  private pad = new GamepadMenuNav(
    (a) => this.nav(a),
    undefined,
    () => this.toggleExtra(),
  );
  /** Y has moved the controller to the screen's extra controls (`extra`); `held` = the one to keep over a rebuild. */
  private inExtra = false;
  private held: { key: string; nth: number } | null = null;
  private tick = new MenuTick(760, 'triangle', () => this.settings.volume);

  constructor(
    container: HTMLElement,
    quality: QualitySettings,
    private done: (r: MenuResult) => void,
  ) {
    this.settings = loadSettings();
    this.mapIndex = Math.max(
      0,
      // The last picked stage (settings `map`: the stored name stays, the value is a stage id).
      STAGES.findIndex((m) => m.id === (this.settings.map || DEFAULT_STAGE)),
    );
    // The last picked car (settings `car`); a hidden or unknown id falls back to the default car.
    const saved = CARS.findIndex((c) => c.id === this.settings.car);
    this.carIndex =
      saved >= 0
        ? saved
        : Math.max(
            0,
            CARS.findIndex((c) => c.id === DEFAULT_CAR),
          );

    this.root.className = 'menu-root';
    this.root.innerHTML = `
      <div class="menu-bg"></div>
      <div class="menu-slab"></div>
      <div class="menu-panel"></div>
      <div class="menu-version">v${VERSION}</div>`;
    container.append(this.root);
    this.music = new MenuMusic(this.root, this.settings.musicVolume);
    this.panel = this.root.querySelector('.menu-panel')!;
    const bg = this.root.querySelector<HTMLElement>('.menu-bg')!;
    // The 3D subject (car / stage) is centred in the screen area right of the panel.
    this.showroom = new Showroom(
      bg,
      quality,
      () =>
        this.panel.getBoundingClientRect().right -
        bg.getBoundingClientRect().left,
    );
    this.showroom.frameLimit.fps = FRAME_LIMIT[loadSettings().frameLimit];
    // The start screen car already wears the tyres + suspension it gets by default on the last picked stage.
    this.showSetupCar();
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('resize', this.onResize);
    this.phone.addEventListener('change', this.onLayoutChange);
    this.landscape.addEventListener('change', this.onLayoutChange);
    swipe(bg, (d) => this.oneAtATime() && !this.grid && this.flip(d));
    this.root.addEventListener('pointerdown', () => (this.inExtra = false));
    // Console handle: __rallyMenu.showroom
    (window as unknown as { __rallyMenu: MainMenu }).__rallyMenu = this;
    watchMenuTick(this.root, () => this.tick.play());
    this.show('welcome');
    if (import.meta.env.DEV) this.bakeCardsFromUrl();
  }

  /**
   * DEV: `?bakecard=<id>` / `?bakecards=1` (every large map) bakes the stage-select cards (tools/stage-card-bake.ts)
   * into maps/<id>/preview/, with the progress shown over the menu; `&season=all` (or one season) bakes the seasons'
   * pictures. Reload afterwards.
   */
  private bakeCardsFromUrl(): void {
    const q = new URLSearchParams(location.search);
    const one = q.get('bakecard');
    if (!one && !q.get('bakecards')) return;
    const ids = one ? [one] : ALL_STAGES.map((m) => m.id);
    const box = document.createElement('pre');
    box.className = 'menu-bake-log';
    Object.assign(box.style, {
      position: 'fixed',
      right: '12px',
      bottom: '12px',
      zIndex: '50',
      margin: '0',
      padding: '10px 12px',
      maxWidth: '50vw',
      background: 'rgba(0,0,0,0.75)',
      color: '#cfe',
      font: '12px/1.4 ui-monospace, Consolas, monospace',
      whiteSpace: 'pre-wrap',
    } satisfies Partial<CSSStyleDeclaration>);
    this.root.append(box);
    const log = (s: string) => {
      console.info(`[stage card] ${s}`);
      box.textContent = `${box.textContent}${s}\n`;
    };
    // `&season=spring|summer|autumn|all` (default: each stage's own season).
    const raw = q.get('season');
    const seasons =
      raw === 'all' ? raw : raw ? seasonParam(raw, 'summer') : undefined;
    log(`baking ${ids.join(', ')}...`);
    this.showroom
      .bakeStageCards(ids, seasons, log)
      .then(() => log('done - reload the page (without ?bakecard) to see them'))
      .catch((e: unknown) => log(`FAILED: ${String(e)}`));
  }

  /** The selected stage (the menu's "map" screen is the stage select). */
  private get map(): StageInfo {
    return STAGES[this.mapIndex];
  }

  private get car(): CarDef {
    return CARS[this.carIndex];
  }

  private get picked(): boolean {
    return this.pick?.map === this.map.id && this.pick.car === this.car.id;
  }

  /** How wet the selected stage is in the picked weather (0 dry ... 1 soaked). */
  private get wet(): number {
    return weatherLook(this.weather, this.map.weather).wet;
  }

  /** The tyres offered: no near-slicks in the rain. */
  private get tyreChoices(): readonly TyreId[] {
    return tyreChoices(
      isRaining(this.weather),
      offeredWeathers().some((w) => WEATHER_LOOKS[w].wet > 0),
    );
  }

  /**
   * The stage recommended tyre / set-up (the set-up follows the tyre: gravel soft ... tarmac stiff), its wet tyre in the
   * wet.
   */
  private get recTyre(): TyreId {
    return wetTyre(this.map.tyre, this.wet);
  }

  private get recSetup(): SetupId {
    return SETUP_FOR_TYRE[this.recTyre];
  }

  /** The picked tyre, or the recommended one (also when the pick is not offered in this weather). */
  private get tyre(): TyreId {
    return this.picked && this.tyreChoices.includes(this.pick!.tyre)
      ? this.pick!.tyre
      : this.recTyre;
  }

  private get setup(): SetupId {
    return this.picked ? this.pick!.setup : this.recSetup;
  }

  /** The stage's recommended gearing (medium unless the map asks for another, e.g. long on a fast stage). */
  private get recGearing(): GearingId {
    return this.map.gearing ?? 'medium';
  }

  private get gearing(): GearingId {
    return this.picked ? this.pick!.gearing : this.recGearing;
  }

  /** Anything off the stage recommendation (gearing only counts on cars that can change it). */
  private get custom(): boolean {
    return (
      this.tyre !== this.recTyre ||
      this.setup !== this.recSetup ||
      (hasGearings(this.car.physics) && this.gearing !== this.recGearing)
    );
  }

  /** Door plates: the player's number (options) + the selected stage's rally name. */
  private get badge(): RallyBadge {
    return {
      number: loadSettings().carNumber,
      rally: rallyName(this.map.name),
    };
  }

  private show(screen: Screen): void {
    // Re-rendering a list / setup screen after a pick keeps its scroll position.
    const entering = this.screen !== screen;
    const keepScroll =
      !entering && ['setup', 'map', 'car', 'times'].includes(screen)
        ? this.panel.scrollTop
        : 0;
    this.held = !entering && this.inExtra ? this.holdExtra() : null;
    if (entering) this.inExtra = this.grid = false;
    this.cardSize.disconnect();
    this.showroom.freeArea = null;
    this.screen = screen;
    this.root.classList.toggle('phone', this.phone.matches);
    this.root.classList.toggle('one', this.oneAtATime());
    this.root.classList.toggle('grid-open', this.oneAtATime() && this.grid);
    this.panel.dataset.screen = screen;
    this.root.dataset.screen = screen;
    this.panel.replaceChildren();
    this.root
      .querySelectorAll(
        '.menu-times-card, .menu-side-card, .menu-plate, .setup-part, .menu-flip',
      )
      .forEach((el) => el.remove());
    if (screen === 'welcome') this.welcome();
    // The stage plate (S number, name, length, surface) once a stage is being picked (not on the welcome screen).
    if (screen === 'map' || screen === 'car' || screen === 'setup')
      this.root.append(this.stagePlate());
    if (screen === 'options')
      this.panel.append(
        buildOptions({
          heading: header('Options'),
          tractionControl: !this.car.physics.noTractionControl,
          abs: !this.car.physics.noAbs,
          menuMusic: true,
          onBack: () => this.show('welcome'),
          // Car number -> door plates on the showroom car; the music volume applies live.
          onChange: (s) => {
            this.music.setVolume(s.musicVolume);
            this.showroom.frameLimit.fps = FRAME_LIMIT[s.frameLimit];
            this.showroom.setCar(this.car.id, this.livery, this.badge);
          },
        }),
      );
    if (screen === 'about') this.about();
    if (screen === 'times') this.timesScreen();
    if (screen === 'map') this.mapSelect();
    if (screen === 'car') this.carSelect();
    if (screen === 'setup') this.setupSelect();
    // Stage select shows the map from the air, everything else the car.
    // The setup screen drives the showroom itself (parts bench, see setupSelect).
    if (screen === 'map') this.showMap(this.map);
    else if (screen !== 'setup' && screen !== 'times') this.showroom.showCar();
    if (this.oneAtATime()) this.pickerScreen();
    // While the player is on the start menu, get the stage screen's map view ready.
    if (screen === 'welcome') this.showroom.warmMap(this.map.id);
    // First visit with no quality chosen: measure the picking screens, the stage then starts on the result.
    if ((screen === 'map' || screen === 'car') && needsAutoQuality())
      this.showroom.measureFrameTime((ms) => {
        const q = qualityForFrameMs(
          ms,
          isIntegratedGpu(gpuName(glOf(this.showroom.renderer))),
        );
        saveAutoQuality(q);
        // High also draws objects Far and renders for HDR, unless the player already set either.
        if (q === 'high') {
          if (loadSettings().objectDistance === 'normal')
            saveSettings({ objectDistance: 'far' });
          if (loadDisplayMode() === 'auto') saveDisplayMode('hdr');
        }
      });
    this.focusDefault();
    this.panel.scrollTop = keepScroll;
    this.focusExtra();
    // Coming back to a list: the remembered car / stage may be below the fold.
    if (screen === 'car' && entering) this.reveal('.menu-car.selected');
    if (screen === 'times' && entering) this.reveal('.menu-card.selected');
    // Select stage: the picked stage (and, on phones, its description under it) stays in view.
    if (screen === 'map') {
      this.reveal('.menu-card.selected');
      this.panel
        .querySelector('.menu-cards .menu-specs')
        ?.scrollIntoView({ block: 'nearest' });
    }
  }

  /** Options start on the first setting, setup on its active row, every other screen on its primary button. */
  private focusDefault(): void {
    this.panel
      .querySelector<HTMLElement>(
        this.screen === 'options'
          ? OPTIONS_FOCUS
          : this.screen === 'setup'
            ? '.setup-tune.active .setup-tune-main'
            : '[data-primary]',
      )
      ?.focus({ preventScroll: true });
  }

  /** The controls the d-pad doesn't walk: the card beside the list, on Setup the button row. Y goes there and back. */
  private extra(): HTMLElement | null {
    if (this.screen === 'map' || this.screen === 'car')
      return this.root.querySelector('.menu-side-card');
    if (this.screen === 'times')
      return this.root.querySelector('.menu-times-card');
    if (this.screen === 'setup')
      return this.panel.querySelector('.menu-buttons');
    return null;
  }

  private toggleExtra(): void {
    const box = this.extra();
    if (!box) return;
    if (this.inExtra && box.contains(document.activeElement)) {
      this.tick.play();
      return this.leaveExtra();
    }
    if (box.classList.contains('min'))
      box.querySelector<HTMLElement>('.menu-card-min')?.click();
    const first = this.firstExtra(box);
    if (!first) return;
    this.tick.play();
    this.inExtra = true;
    first.focus();
  }

  /** Setup car on the car card, Start stage in the setup buttons, a replay on Stage times, else the first control. */
  private firstExtra(box: HTMLElement): HTMLElement | undefined {
    const items = focusables(box).filter(
      (el) => !el.classList.contains('menu-card-min'),
    );
    return (
      items.find((el) =>
        el.matches('[data-a="setup"], [data-primary], .menu-replay'),
      ) ?? items[0]
    );
  }

  private leaveExtra(): void {
    this.inExtra = false;
    this.focusDefault();
  }

  /** The focused control of the side card, by what it is (a rebuild may add or drop controls before it). */
  private holdExtra(): { key: string; nth: number } | null {
    const box = this.extra();
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || !box?.contains(el)) return null;
    const key = controlKey(el);
    const same = focusables(box).filter((c) => controlKey(c) === key);
    return { key, nth: Math.max(0, same.indexOf(el)) };
  }

  /** A pick rebuilt the screen: the controller stays on that control of the side card, else on its first one. */
  private focusExtra(): void {
    const box = this.extra();
    if (!this.inExtra || !box || box.contains(document.activeElement)) return;
    const same = this.held
      ? focusables(box).filter((c) => controlKey(c) === this.held!.key)
      : [];
    const el =
      same[Math.min(this.held?.nth ?? 0, same.length - 1)] ??
      this.firstExtra(box);
    el?.focus();
  }

  /** The controller inside the side card (`toggleExtra`). */
  private extraNav(box: HTMLElement, a: NavAction): void {
    if (a === 'back') return this.leaveExtra();
    if (a === 'confirm') return activateFocused(box);
    if (a === 'start') {
      if (this.screen === 'setup') return this.start();
      this.panel.querySelector<HTMLElement>('[data-primary]')?.click();
      return;
    }
    this.tick.play();
    moveFocus(box, a);
  }

  /** Scroll the picked row of a list into view; the first row brings the title above it back too. */
  private reveal(selector: string): void {
    const el = this.panel.querySelector(selector);
    if (el && !el.previousElementSibling) this.panel.scrollTop = 0;
    else el?.scrollIntoView({ block: 'nearest' });
  }

  private welcome(): void {
    // Inside the portal: a way back to the other games (PWA has no back button).
    const portal = portalUrl();
    this.panel.innerHTML = `
      <div class="menu-brand">
        <div class="menu-title">Gravel<span>Rally</span></div>
        <div class="menu-tagline">Point-to-point · against the clock</div>
      </div>
      <div class="menu-list">
        <button class="menu-btn big" data-primary data-a="start">Start rally<kbd>Enter</kbd></button>
        <button class="menu-btn" data-a="times">Stage times</button>
        <button class="menu-btn" data-a="options">Options</button>
        <button class="menu-btn" data-a="about">About</button>
        ${portal ? `<a class="menu-btn" href="${portal}">‹ All games</a>` : ''}
      </div>
      ${stepPips(0, 'Stage · Car · Go')}
      <div class="menu-foot">↑↓ select · Enter confirm · Esc back<br>Gamepad: D-pad select · A confirm · B back · Y side panel</div>`;
    this.panel
      .querySelector('[data-a="start"]')!
      .addEventListener('click', () => this.show('map'));
    this.panel
      .querySelector('[data-a="times"]')!
      .addEventListener('click', () => this.show('times'));
    this.panel
      .querySelector('[data-a="options"]')!
      .addEventListener('click', () => this.show('options'));
    this.panel
      .querySelector('[data-a="about"]')!
      .addEventListener('click', () => this.show('about'));
  }

  /** The stage plate bottom right of the pre-drive screens (the loading screen has the same one). */
  private stagePlate(): HTMLElement {
    const plate = div('menu-plate');
    plate.innerHTML = stagePlateHtml(this.map);
    return plate;
  }

  private about(): void {
    const links = (sources: SourceLink[] | undefined, none: string) =>
      sourceListHtml(sources, none, 'menu-none');
    const body = div('menu-about');
    body.innerHTML = `
      <p class="menu-credit">This game was made using AI agents under direction of Deni S.</p>
      <p class="menu-credit">Version ${VERSION}</p>
      <p>Gravel Rally is a point-to-point rally game: one stage, one car, the clock. Beat your split times and
      climb the stage leaderboard. Custom raycast-vehicle physics at 240 Hz, streamed terrain, procedural
      forests, props, cars and liveries - and real-world stages baked from open map data.</p>
      <p class="menu-keys"><b>W/S</b> throttle / brake · <b>A/D</b> steer · <b>Space</b> handbrake ·
      <b>R</b> reset · <b>C</b> camera · <b>Esc</b> pause</p>
      <h2>Contributors</h2>
      <ul>
        <li><a href="https://github.com/DeniSpasovski" target="_blank" rel="noopener">Deni Spasovski</a><small>Agent Orchestrator</small></li>
        <li><a href="https://github.com/hyphyphyph" target="_blank" rel="noopener">Derek McTavish</a><small>Contributor: foliage and rendering improvements</small></li>
      </ul>
      <h2>Built with</h2>
      ${links(BUILT_WITH, '')}
      <h2>Maps</h2>
      ${MAPS.map((m) => `<h3>${m.name}</h3>${links([...(m.sources ?? []), ...m.stages.flatMap((st) => st.sources ?? [])], 'Fully procedural - no external data.')}`).join('')}
      <h2>Cars</h2>
      ${CARS.map((c) => `<h3>${c.name}</h3>${links(c.sources, 'Procedural model - no external sources.')}`).join('')}
      <h3>NPC cars</h3>
      ${links(NPC_CARS, '')}
      <h2>People</h2>
      ${links(PEOPLE_CREDITS, '')}
      <h2>Plants</h2>
      <p>Trees, bushes and grass are generated in code.</p>
      ${links(PLANTS, '')}
      <h2>Props</h2>
      ${links(PROPS, '')}
      <h2>Night sky</h2>
      ${links(NIGHT_SKY, '')}
      <h2>Physics</h2>
      <h3>Tyres</h3>
      ${links(TYRE_RESEARCH, '')}
      <h3>Suspension</h3>
      <p>Each wheel has a spring, a damper that is firmer on rebound than on bump, an anti-roll bar and a progressive
      bump stop, with Soft / Medium / Stiff set-ups per car.</p>
      ${links(SUSPENSION_RESEARCH, '')}
      <h3>Brakes</h3>
      <p>Every wheel has a disc or drum of its real size; the pads lose bite when cold and fade when the disc gets too hot.</p>
      ${links(BRAKE_RESEARCH, '')}
      ${MUSIC_CREDITS.length ? `<h2>Music</h2>${links(MUSIC_CREDITS, '')}` : ''}`;
    if (this.phone.matches) foldSections(body);
    this.panel.append(
      header('About'),
      body,
      buttons(['Back', () => this.show('welcome'), true]),
    );
  }

  /** Main-menu "Stage times": stage list on the left, the saved runs of the selected stage over its map on the right (current versions first, older ones dimmed below). */
  private timesScreen(): void {
    const m = STAGES[this.timesMap];
    const cur = timesVersion(m.id);
    const times = loadTimes(m.id, CAR_IDS);
    const rows = times.filter((r) => !isOldRun(r, cur));
    const older = times.filter((r) => isOldRun(r, cur));
    const wx = showsWeather(times);
    const row = (r: RunRecord, i: number) => {
      const old = isOldRun(r, cur);
      return `<tr${old ? ' class="old"' : ''}${r.date ? ` data-date="${r.date}"` : ''}><td>${old ? oldRunLabel(r, cur) : i + 1}</td><td>${formatTime(r.time)}${r.penalty ? ` <span class="pen">(+${r.penalty}s)</span>` : ''}</td><td>${carName(r.car)}<small class="when">${runConditions(r, m.environment.timeOfDay)}</small></td>${wx ? weatherCell(r, m.environment.timeOfDay) : ''}<td class="set">${isTyreId(r.tyre) ? TYRES[r.tyre].name : '–'}</td><td>${!old && i ? `+${(r.time - rows[0].time).toFixed(2)}` : ''}</td></tr>`;
    };
    const card = div('menu-times-card');
    card.innerHTML = `<h2>${m.name}</h2>
      <div class="menu-board">${
        times.length
          ? `<table><thead><tr><th>#</th><th>Time</th><th>Car</th>${wx ? '<th class="wx">Weather</th>' : ''}<th>Tyres</th><th>Gap</th></tr></thead>${rows
              .slice(0, 10)
              .map(row)
              .join('')}${
              older.length
                ? `<tr class="divider"><td colspan="${wx ? 6 : 5}">Older versions · set before a physics update</td></tr>${older
                    .slice(0, Math.max(3, 10 - rows.length))
                    .map(row)
                    .join('')}`
                : ''
            }</table>`
          : '<p class="menu-none">No time set yet - drive this stage!</p>'
      }</div>`;
    this.root.append(card);
    void this.addReplays(card, m).then(() => this.focusExtra());
    const list = this.stageList(this.timesMap, false, (i) => {
      this.timesMap = i;
      this.grid = false;
      this.show('times');
      if (this.phone.matches) return;
      this.panel
        .querySelectorAll<HTMLElement>('.menu-card')
        .item(i)
        ?.focus({ preventScroll: true });
    });
    this.panel.append(
      header('Stage times', 'Your own best times, saved on this device'),
      list,
      buttons(['Back', () => this.show('welcome'), true]),
    );
    // The results start level with the first stage card (phones lay them out in CSS).
    if (!this.phone.matches) card.style.top = `${this.topIn(list)}px`;
    this.showMap(m);
  }

  /**
   * Stage times: a watch chip on every run with a saved replay (game/replay/store.ts) and the stage's replays under the
   * table: named saves first, then the newest auto saves; each can be named / renamed and deleted (asks once). On top
   * the storage line with "Delete auto saves" (all stages), a notice past REPLAY_SOFT_LIMIT. A replay opens the stage in
   * its car and conditions (`?replay=<id>`, pages/play.ts).
   */
  private async addReplays(card: HTMLElement, m: StageInfo): Promise<void> {
    if (!REPLAYS_ENABLED) return;
    const [list, storage] = await Promise.all([
      listReplays(m.id),
      storageLine(() => this.redrawTimes()),
    ]);
    if (!card.isConnected || (!list.length && !storage)) return;
    const byDate = new Map<number, ReplayMeta>(list.map((r) => [r.date, r]));
    card.querySelectorAll<HTMLElement>('tr[data-date]').forEach((tr) => {
      const r = byDate.get(Number(tr.dataset.date));
      if (r) tr.lastElementChild?.append(this.watchChip(r, ''));
    });
    const sec = div('menu-replays');
    sec.append(
      Object.assign(document.createElement('h3'), {
        textContent: 'Replays on this device',
      }),
    );
    if (storage) sec.append(storage);
    const named = list.filter(isNamed);
    const auto = list.filter((r) => !isNamed(r));
    const group = (title: string, rows: ReplayMeta[], more = 0) => {
      if (!rows.length) return;
      sec.append(
        Object.assign(document.createElement('h4'), { textContent: title }),
      );
      const ul = document.createElement('ul');
      for (const r of rows) ul.append(this.replayRow(r));
      sec.append(ul);
      if (more)
        sec.append(
          Object.assign(document.createElement('p'), {
            className: 'menu-replays-more',
            textContent: `+ ${more} older auto saves on this stage`,
          }),
        );
    };
    group(`Named · ${named.length}`, named);
    group(
      `Auto saves · ${auto.length}`,
      auto.slice(0, AUTO_SHOWN),
      Math.max(0, auto.length - AUTO_SHOWN),
    );
    card.append(sec);
  }

  private redrawTimes(): void {
    if (this.screen === 'times') this.show('times');
  }

  private watchChip(r: ReplayMeta, label: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = 'menu-replay';
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" fill="currentColor"/></svg>`;
    b.append(label);
    b.title = 'Watch replay';
    b.addEventListener('click', () => {
      location.href = replayUrl(r.id);
    });
    return b;
  }

  /** One saved replay: watch, name (named saves) + car / date / size, rename, delete (asks once). */
  private replayRow(r: ReplayMeta): HTMLLIElement {
    const li = document.createElement('li');
    li.classList.toggle('named', isNamed(r));
    const when = new Date(r.date).toLocaleString(undefined, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
    const info = document.createElement('span');
    info.className = 'menu-replay-info';
    const facts = `${carName(r.car)} · ${when}`;
    if (isNamed(r)) {
      const name = document.createElement('b');
      name.textContent = r.name!;
      const small = document.createElement('small');
      small.textContent = facts;
      info.append(name, small);
    } else info.textContent = facts;
    const rename = document.createElement('button');
    rename.type = 'button';
    rename.className = 'menu-replay-act';
    rename.textContent = isNamed(r) ? 'Rename' : 'Name';
    rename.title = isNamed(r)
      ? 'Rename this replay (clear the name to make it an auto save)'
      : 'Name this replay: a named save is never deleted with the auto saves';
    rename.addEventListener('click', () => {
      info.replaceWith(
        nameForm(
          r.name ?? '',
          async (raw) => {
            await renameReplay(r.id, raw);
            this.redrawTimes();
          },
          () => this.redrawTimes(),
        ),
      );
      rename.remove();
    });
    const cross = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    cross.setAttribute('viewBox', '0 0 24 24');
    cross.innerHTML =
      '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" fill="none"/>';
    li.append(
      this.watchChip(r, r.time !== undefined ? formatTime(r.time) : 'run'),
      info,
      rename,
      confirmButton(
        'menu-replay-del',
        cross,
        'Delete?',
        async () => {
          await deleteReplay(r.id);
          this.redrawTimes();
        },
        'Delete this replay',
      ),
    );
    return li;
  }

  /** One stage card (route, description, tags, best time) of the stage list; `showBest` off on the Stage times screen. */
  private stageCard(m: StageInfo, selected: boolean, showBest: boolean) {
    const b = document.createElement('button');
    b.className = 'menu-card';
    b.classList.toggle('selected', selected);
    const times = loadTimes(m.id, CAR_IDS);
    const cur = timesVersion(m.id);
    const best = times.find((r) => !isOldRun(r, cur));
    const oldBest = times[0] && isOldRun(times[0], cur) ? times[0] : undefined;
    b.innerHTML = `
      ${routeSvg(m)}
      <div class="menu-card-body">
        <div class="menu-card-title">${m.name}${testBadge(isTestStage(m.id))}</div>
        <div class="menu-tags">
          <span>${(stageLength(m) / 1000).toFixed(1)} km · ${m.timing.splits} splits</span>
          <span>${[...new Set(m.surfaces)].map((s) => s.replace(/_/g, ' + ')).join(' → ')}</span>
        </div>
        ${showBest ? `<div class="menu-best">${best ? `Best ${formatTime(best.time)} · ${carName(best.car)}` : oldBest ? `<span class="old">Older best ${formatTime(oldBest.time)} · ${oldRunLabel(oldBest, cur)}</span>` : 'No time set yet'}</div>` : ''}
      </div>`;
    return b;
  }

  /** The stage cards of Select stage and Stage times; `onPick` gets the clicked stage's index. */
  private stageList(
    selected: number,
    showBest: boolean,
    onPick: (i: number) => void,
  ): HTMLElement {
    const list = div('menu-cards');
    STAGES.forEach((m, i) => {
      const b = this.stageCard(m, i === selected, showBest);
      b.addEventListener('click', () => onPick(i));
      list.append(b);
    });
    return list;
  }

  private mapSelect(): void {
    this.panel.append(header('Select stage', '', 1));
    const list = this.stageList(this.mapIndex, true, (i) => {
      if (this.mapIndex === i && !this.oneAtATime()) return this.show('car');
      this.mapIndex = i;
      this.grid = false;
      this.show('map');
    });
    this.panel.append(list);
    // The description's card: along the foot, or beside the list in a tall window (`sideCard`).
    const details = this.stageDetails();
    if (!this.sideCard(details, list))
      list.children[this.mapIndex]?.after(details);
    this.panel.append(
      buttons(
        ['Back', () => this.show('welcome')],
        ['Next: choose car ›', () => this.show('car'), true],
      ),
    );
  }

  /** The selected stage's description, recommended set-up, time of day and its air / road temperature (Select stage). */
  private stageDetails(): HTMLElement {
    const m = this.map;
    const hour = this.hourFor(m);
    const card = div('menu-specs');
    card.innerHTML = `
      <p>${m.description}</p>
      ${isTestStage(m.id) ? `<p class="menu-test-note">${TEST_NOTE}</p>` : ''}
      <dl>
        <dt>Recommended</dt><dd>${TYRES[this.recTyre].name} tyres · ${SETUP_NAMES[this.recSetup]} suspension</dd>
      </dl>`;
    const seasonRow = pickerRow(
      'Season',
      SEASONS.map((id) => ({ id, label: SEASON_LABELS[id] })),
      this.seasonFor(m),
      SEASON_ICONS,
    );
    // Dropdowns left, what they give right (month, time, temperature); the right side drops below when the card is narrow.
    const picks = div('menu-when-pick');
    picks.append(seasonRow.row);
    // Only dry in this build (`WEATHERS_LIST` in release.ts): no Weather row.
    const weathers = offeredWeathers();
    const weatherRow = pickerRow(
      'Weather',
      weathers.map((id) => ({ id, label: WEATHER_LABELS[id] })),
      this.weather,
      WEATHER_ICONS,
    );
    // The temperatures follow the weather (set once they are shown).
    let showTemps = () => {};
    weatherRow.select.addEventListener('change', (e) => {
      this.weather = (e.target as HTMLSelectElement).value as Weather;
      showTemps();
    });
    const weatherRows = weathers.length > 1 ? [weatherRow.row] : [];
    const info = document.createElement('dl');
    info.innerHTML = `<dt>Month</dt><dd></dd>`;
    // The month the stage is driven in that season (`EnvironmentDef.months`).
    const showMonth = () => {
      info.querySelector('dd')!.textContent =
        MONTH_NAMES[seasonMonth(m.environment, this.seasonFor(m)) - 1];
    };
    showMonth();
    const when = div('menu-when');
    when.append(picks, info);
    card.append(when);
    // Without a time of day (the test map) the season only changes the picture, the leaves and the month.
    const onSeason = (e: Event) => {
      this.season = (e.target as HTMLSelectElement).value as Season;
      this.showroom.setSeason(this.season);
      showMonth();
    };
    if (hour === undefined) {
      seasonRow.select.addEventListener('change', onSeason);
      picks.append(...weatherRows);
      return card;
    }
    const timeRow = pickerRow(
      'Time of day',
      TIMES_OF_DAY,
      slotFor(hour).id,
      TIME_ICONS,
      '← → keys',
    );
    info.insertAdjacentHTML(
      'beforeend',
      `<dt>Time</dt><dd></dd><dt>Temperature</dt><dd></dd><dt>Humidity</dt><dd></dd><dt hidden>At the top</dt><dd hidden></dd>`,
    );
    const [, clock, temp, humid, top] = info.querySelectorAll('dd');
    const topLabel = info.querySelector('dt[hidden]') as HTMLElement;
    // The table is for the stage start; a long climb is colder (`stageTemps` `rise`), shown once the card's route is loaded.
    let rise = 0;
    const climbs = () => rise >= MIN_RISE;
    const show = (h: number) => {
      const t = stageTemps(m, h, this.seasonFor(m), 0, this.weather);
      clock.textContent = formatHour(h);
      temp.textContent = `air ${Math.round(t.air)}°C / road ${Math.round(t.road)}°C`;
      humid.textContent = `${Math.round(stageHumidity(m, h, this.seasonFor(m), 0, this.weather))} %`;
      topLabel.hidden = top.hidden = !climbs();
      if (!climbs()) return;
      const u = stageTemps(m, h, this.seasonFor(m), rise, this.weather);
      top.textContent = `air ${Math.round(u.air)}°C / road ${Math.round(u.road)}°C`;
    };
    show(hour);
    showTemps = () => show(this.hourFor(m) ?? hour);
    void loadStageRise(m.map, m.id).then(
      (r) => {
        rise = r;
        show(this.hourFor(m) ?? hour);
      },
      () => {},
    );
    // The list needs no redraw: only the stage's description card knows the season and the time.
    seasonRow.select.addEventListener('change', (e) => {
      onSeason(e);
      show(this.hourFor(m) ?? hour);
    });
    timeRow.select.addEventListener('change', (e) => {
      this.time = (e.target as HTMLSelectElement).value as TimeOfDayId;
      show(this.hourFor(m) ?? hour);
    });
    picks.append(timeRow.row, ...weatherRows);
    return card;
  }

  /** The stage from the air (its card) in the season it will run in. */
  private showMap(m: StageInfo): void {
    this.showroom.setSeason(this.seasonFor(m));
    this.showroom.showMap(m.id);
  }

  /** Season the stage runs in: the picked one, else `?season=`, else its own. */
  private seasonFor(m: StageInfo): Season {
    return this.season ?? this.urlSeason ?? stageSeason(m);
  }

  /** The hour a slot means on a stage: the stage's own slot keeps the stage's exact default hour. */
  private slotHour(m: StageInfo, t: TimeOfDay): number {
    return slotHour(m, t);
  }

  /** Hour the stage runs at: the picked time, else `?tod=`, else its own; missing = the stage has no time of day. */
  private hourFor(m: StageInfo): number | undefined {
    const own = m.environment.timeOfDay;
    if (own === undefined) return undefined;
    if (!this.time) return this.urlHour ?? own;
    return this.slotHour(m, timeOfDay(this.time));
  }

  /** Left / right on Select stage's list (tall windows): the previous / next time of day (wraps). */
  private stepTime(d: number): void {
    const hour = this.hourFor(this.map);
    if (hour === undefined) return;
    const n = TIMES_OF_DAY.length;
    const at = TIMES_OF_DAY.findIndex((t) => t.id === slotFor(hour).id);
    this.time = TIMES_OF_DAY[(at + d + n) % n].id;
    this.show('map');
  }

  /**
   * Description card of Select stage / Select car (`.menu-side-card`): it docks beside the list (left aligned, minimizable, the map / car stays full size behind it) with its top
   * level with `align` (the header height depends on the font) on screens >= `SIDE_CARD_MIN_WIDTH` px wide, above the
   * buttons on narrow ones. One at a time: along the foot of the screen, always open (CSS). Always returns true.
   */
  private sideCard(card: HTMLElement, align: HTMLElement): boolean {
    card.classList.add('menu-side-card');
    this.root.append(card);
    if (this.oneAtATime()) return true;
    card.prepend(this.minimizer(card, 'Details'));
    // Narrow windows: the card covers the map / car above the buttons (CSS), no alignment needed.
    if (window.innerWidth < SIDE_CARD_MIN_WIDTH) return true;
    const top = this.topIn(align);
    card.style.top = `${top}px`;
    // The bottom 120 px stay free for the stage plate (hidden on short screens, where the card may run down).
    const reserve = window.innerHeight < SHORT_SCREEN_HEIGHT ? 24 : 120;
    card.style.maxHeight = `calc(100% - ${top + reserve}px)`;
    return true;
  }

  /** Tab at the top of a detail card that minimizes it to just the tab (and back), so the map / car behind it shows in full. */
  private minimizer(card: HTMLElement, label: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = 'menu-card-min';
    b.textContent = label;
    const apply = () => {
      card.classList.toggle('min', this.cardMin);
      b.setAttribute('aria-expanded', String(!this.cardMin));
      b.title = this.cardMin ? 'Show details' : 'Minimize details';
    };
    apply();
    b.addEventListener('click', () => {
      this.cardMin = !this.cardMin;
      apply();
    });
    return b;
  }

  /** Top of `el` inside the menu as if the panel were not scrolled (it keeps its scroll while the screen is rebuilt). */
  private topIn(el: HTMLElement): number {
    return (
      el.getBoundingClientRect().top -
      this.root.getBoundingClientRect().top +
      this.panel.scrollTop
    );
  }

  private carSelect(): void {
    const car = this.car;
    this.showSetupCar();
    this.panel.append(header('Select car', this.map.name, 2));
    const filter = div('menu-seg menu-filter');
    for (const f of DRIVE_FILTERS) {
      const b = document.createElement('button');
      b.textContent = f.label;
      b.dataset.filter = f.id;
      b.classList.toggle('on', f.id === this.driveFilter);
      b.addEventListener('click', () => this.setDriveFilter(f.id, true));
      filter.append(b);
    }
    this.panel.append(filter);
    const list = div('menu-list compact');
    const times = loadTimes(this.map.id, CAR_IDS);
    CARS.forEach((c, i) => {
      if (!this.inFilter(c)) return;
      const b = document.createElement('button');
      b.className = 'menu-btn menu-car';
      b.classList.toggle('selected', i === this.carIndex);
      const best = times.find((r) => r.car === c.id);
      const stale = best && isOldRun(best, timesVersion(this.map.id));
      b.innerHTML = `${silhouette(c.id)}<span><b>${c.name}${testBadge(isTestCar(c.id))}</b><small>${c.className}</small></span>
        <span class="menu-car-best${stale ? ' old' : ''}">${best ? formatTime(best.time) : ''}</span>`;
      b.addEventListener('click', () => {
        this.grid = false;
        this.selectCar(i);
      });
      list.append(b);
    });

    const p = car.physics;
    const pk = peakPower(p.engine);
    const specs = div('menu-specs');
    specs.innerHTML = `
      <p>${car.description}</p>
      ${isTestCar(car.id) ? `<p class="menu-test-note">${TEST_NOTE}</p>` : ''}
      <dl>
        <dt>Drive</dt><dd>${driveLabel(p.drivetrain.frontSplit)}</dd>
        <dt>Power</dt><dd>${Math.round(pk.kw * 1.341)} hp</dd>
        <dt>Weight</dt><dd>${p.mass} kg</dd>
        <dt>Power / weight</dt><dd>${Math.round((pk.kw * 1341) / p.mass)} hp/t</dd>
      </dl>
      ${this.setupSummary()}
      <div class="menu-livery">
        <button class="menu-btn small" data-a="setup">Setup car</button>
      </div>`;
    specs.querySelector('.menu-livery')!.prepend(this.liveryPicker());
    specs
      .querySelector('[data-a="setup"]')!
      .addEventListener('click', () => this.show('setup'));

    // The description's card: along the foot, or beside the list in a tall window (`sideCard`).
    const beside = this.sideCard(specs, filter);
    this.panel.append(
      list,
      ...(beside ? [] : [specs]),
      buttons(
        ['Back', () => this.show('map')],
        ['Start stage ›', () => this.start(), true],
      ),
    );
  }

  /** The screen shows one stage / car at a time: the pickers wherever the window is wider than tall, Stage times on phones. */
  private oneAtATime(): boolean {
    if (this.screen === 'times') return this.phone.matches;
    return (
      (this.screen === 'map' || this.screen === 'car') && this.landscape.matches
    );
  }

  /**
   * One at a time: the list becomes a grid that the "All stages / All cars" button opens over the view (a tap on a tile picks it
   * and closes the grid); with it closed, arrows and a swipe on the 3D view step through them one at a time, and the
   * description card runs along the foot under its name. Layout: `.one` in menu.css.
   */
  private pickerScreen(): void {
    const car = this.screen === 'car';
    const toggle = document.createElement('button');
    toggle.className = 'menu-btn menu-grid-toggle';
    toggle.textContent = this.grid ? 'Close' : car ? 'All cars' : 'All stages';
    toggle.setAttribute('aria-expanded', String(this.grid));
    toggle.addEventListener('click', () => this.toggleGrid());
    this.panel.append(toggle);
    for (const [d, label, name] of [
      [-1, '‹', 'prev'],
      [1, '›', 'next'],
    ] as const) {
      const b = document.createElement('button');
      b.className = `menu-btn menu-flip ${name}`;
      b.textContent = label;
      b.setAttribute('aria-label', name === 'prev' ? 'Previous' : 'Next');
      b.addEventListener('click', () => this.flip(d));
      this.root.append(b);
    }
    const card = this.root.querySelector<HTMLElement>('.menu-side-card');
    if (card) {
      card.prepend(this.cardHead());
      this.cardSize.observe(card);
    }
    this.frameSubject();
  }

  /** Name line of the description card along the foot: what the list row says. */
  private cardHead(): HTMLElement {
    const head = div('menu-card-head');
    const times = loadTimes(this.map.id, CAR_IDS);
    if (this.screen === 'car') {
      const best = times.find((r) => r.car === this.car.id);
      const stale = best && isOldRun(best, timesVersion(this.map.id));
      head.innerHTML = `<b>${this.car.name}${testBadge(isTestCar(this.car.id))}</b><small>${this.car.className}</small>${best ? `<span class="menu-car-best${stale ? ' old' : ''}">Best ${formatTime(best.time)}</span>` : ''}`;
      return head;
    }
    const card = this.panel.querySelector('.menu-card.selected')!;
    head.innerHTML = `<b>${card.querySelector('.menu-card-title')!.innerHTML}</b><small>${[...card.querySelectorAll('.menu-tags span')].map((t) => t.textContent).join(' · ')}</small>${card.querySelector('.menu-best')?.outerHTML ?? ''}`;
    return head;
  }

  private toggleGrid(): void {
    this.grid = !this.grid;
    this.show(this.screen);
    const picked = this.panel.querySelector<HTMLElement>(
      '.menu-card.selected, .menu-car.selected',
    );
    if (!this.grid) return;
    picked?.focus({ preventScroll: true });
    picked?.scrollIntoView({ block: 'nearest' });
  }

  /** The previous / next stage or car (wraps). */
  private flip(d: number): void {
    if (this.screen === 'car') return this.stepCar(d);
    const n = STAGES.length;
    if (this.screen === 'map') this.mapIndex = (this.mapIndex + d + n) % n;
    else this.timesMap = (this.timesMap + d + n) % n;
    this.show(this.screen);
  }

  private readonly cardSize = new ResizeObserver(() => this.frameSubject());

  /** One at a time: the car / map is framed between the top bar and the description card, the arrows level with it. */
  private frameSubject(): void {
    if (!this.oneAtATime()) return;
    const card = this.root.querySelector<HTMLElement>('.menu-side-card');
    const bar = this.root.querySelector<HTMLElement>('.menu-slab')!;
    const h = this.root.clientHeight || 1;
    if (!card || this.grid) return;
    const rootTop = this.root.getBoundingClientRect().top;
    const top = bar.offsetHeight;
    const bottom = card.getBoundingClientRect().top - rootTop;
    this.showroom.freeArea = { top: top / h, bottom: (h - bottom) / h };
    this.root.style.setProperty('--menu-flip-y', `${(top + bottom) / 2}px`);
  }

  /** The picked car's livery number (cars/shared/livery.ts), remembered per car. */
  private get livery(): number {
    return validLivery(this.car, this.settings.liveries[this.car.id] ?? 0);
  }

  /**
   * Livery row: a dropdown with the car's liveries, its plain colours and "Custom colour" (arrows step through the same
   * list; `#7` = the player's number is on its bonnet), and a swatch of the body colour that is a colour picker on "Custom colour".
   */
  private liveryPicker(): HTMLElement {
    const { paints } = this.car.model;
    const own = customColor(this.livery);
    const options = (graphics: boolean) =>
      paints
        .map((p, i) =>
          !!p.design === graphics
            ? `<option value="${i}"${i === this.livery ? ' selected' : ''}>${p.name}${p.bonnetNumber ? ` #${this.badge.number}` : ''}</option>`
            : '',
        )
        .join('');
    const group = (label: string, list: string) =>
      list && `<optgroup label="${label}">${list}</optgroup>`;
    const el = div('menu-paint');
    el.innerHTML = `
      <button class="menu-btn small" data-a="livery-" title="← key">‹</button>
      <div class="menu-select">
        ${
          own
            ? `<input type="color" class="menu-swatch" value="${own}" aria-label="Pick your colour" title="Pick your colour">`
            : `<i class="menu-swatch" style="background:${paints[this.livery].base}"></i>`
        }
        <select aria-label="Livery">
          ${group('Liveries', options(true))}
          ${group('Colours', options(false))}
          <option value="custom"${own ? ' selected' : ''}>Custom colour</option>
        </select>
      </div>
      <button class="menu-btn small" data-a="livery+" title="→ key">›</button>`;
    el.querySelector('[data-a="livery-"]')!.addEventListener('click', () =>
      this.stepLivery(-1),
    );
    el.querySelector('[data-a="livery+"]')!.addEventListener('click', () =>
      this.stepLivery(1),
    );
    const select = el.querySelector('select')!;
    select.addEventListener('change', () => {
      this.setLivery(
        select.value === 'custom' ? this.ownLivery() : Number(select.value),
      );
      // The screen was rebuilt: keep the keyboard on the dropdown.
      this.root
        .querySelector<HTMLElement>('.menu-paint select')
        ?.focus({ preventScroll: true });
    });
    const picker = el.querySelector('input');
    const repaint = (): void => {
      this.saveLivery(customLivery(picker!.value));
      this.showSetupCar();
    };
    // Fires all the time while the player drags in the picker: repaint the car once they rest, and leave the screen (and
    // the open picker) alone. Closing the picker repaints at once, before the player can start or change car.
    picker?.addEventListener('input', () => {
      clearTimeout(this.paintWait);
      this.paintWait = window.setTimeout(repaint, 150);
    });
    picker?.addEventListener('change', repaint);
    return el;
  }

  /** The showroom car as it will run: its livery, the picked tyre compound and the suspension preset's ride height. */
  private showSetupCar(): void {
    const car = this.car;
    this.showroom.setTyre(this.tyre);
    this.showroom.setRide(car.physics.setups[this.setup].ride);
    this.showroom.setCar(car.id, this.livery, this.badge);
  }

  /** One line on the car screen: what the stage will run with (recommended unless the setup screen changed it). */
  private setupSummary(): string {
    const custom = this.custom;
    const size = carTyreLabel(this.car.physics, this.tyre);
    const gear = hasGearings(this.car.physics)
      ? ` · ${GEARING_NAMES[this.gearing]} gearing`
      : '';
    return `<div class="menu-setup-line ${custom ? 'custom' : ''}">${TYRES[this.tyre].name} tyres ${size} · ${SETUP_NAMES[this.setup]} suspension${gear} <em>${custom ? 'custom' : 'recommended'}</em></div>`;
  }

  /**
   * Optional setup screen ("tuner slab"): the menu slab with one slanted row per setting - tyres, suspension, gearing.
   * Up / down pick the row, left / right (or the row's arrows) change it; the active row opens a detail block
   * (description, ratings, recommended chip). The car stays whole on the right; the part window above it shows the
   * active row's pick live (a transparent DOM window onto the showroom canvas, see Showroom.showSetup), gearing its
   * speed-per-gear chart. Cars with fixed gearing show "Standard" with no arrows. Most players skip it: every row starts
   * on the stage recommendation.
   */
  private setupSelect(): void {
    const map = this.map;
    const car = this.car;
    const p = applySetup(car.physics, this.setup);
    const fixed = !hasGearings(car.physics);
    this.panel.append(header('Setup car', `${car.name} · ${map.name}`));
    // The car beside the slab re-renders with the chosen tyre and suspension (ride height) on every pick.
    this.showSetupCar();
    // The road surfaces the stage uses, in driving order.
    const surfaces = [...new Set(map.surfaces)];
    const reco = '<em class="menu-reco">Recommended</em>';
    const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
    /** `n` slanted pips, `on` of them lit; `cls` = rating colour `r0`..`r3`, `n` = neutral amount (rebound, pull), or `at` (amber: which option is picked). */
    const pips = (on: number, n: number, cls: string) =>
      `<span class="setup-pips ${cls}">${Array.from({ length: n }, (_, i) => `<i${(cls === 'at' ? i === on - 1 : i < on) ? ' class="on"' : ''}></i>`).join('')}</span>`;

    type Tune = {
      key: string;
      icon: keyof typeof SETUP_ICONS;
      value: string;
      /** Index of the pick among the row's options, and how many there are (no arrows when 1). */
      at: number;
      count: number;
      step: (d: number) => void;
      detail: string;
      /** The part window: a 3D studio key, or HTML (gearing chart). */
      view: { key: string } | { html: string };
      caption: string;
    };

    const tyre = TYRES[this.tyre];
    const choices = this.tyreChoices;
    const tyreTune: Tune = {
      key: 'Tyres',
      icon: 'tyre',
      value: `<i class="menu-tyre-dot" style="background:${hex(tyre.color)}"></i>${tyre.name}`,
      at: choices.indexOf(this.tyre),
      count: choices.length,
      step: (d) => {
        const n = choices.length;
        this.setSetup(
          { tyre: choices[(choices.indexOf(this.tyre) + d + n) % n] },
          0,
        );
      },
      detail: `<p>${carTyreLabel(car.physics, this.tyre)} · ${tyre.blurb}</p>
        <dl>${surfaces
          .map((s) => {
            const r = carGripRating(p, this.tyre, s, this.wet);
            return `<dt>${SURFACES[s].name}</dt><dd>${pips(r + 1, 4, `r${r}`)}${GRIP_LABELS[r]}</dd>`;
          })
          .join('')}</dl>${this.tyre === this.recTyre ? reco : ''}`,
      view: { key: `tyre:${this.tyre}` },
      caption: `<b>${tyre.name}</b><small>${carTyreLabel(car.physics, this.tyre)}</small>`,
    };

    const preset = car.physics.setups[this.setup];
    const rebound = Math.min(
      5,
      Math.max(1, Math.round(preset.front.rebound / 1600)),
    );
    // Ride height vs the car's standard one (+ = more ground clearance, higher centre of mass).
    const rideMm = Math.round(preset.ride * 1000);
    const ride =
      rideMm === 0
        ? 'standard'
        : `${rideMm > 0 ? '+' : '−'}${Math.abs(rideMm)} mm`;
    const suspTune: Tune = {
      key: 'Suspension',
      icon: 'susp',
      value: `<i class="menu-tyre-dot spring" style="background:${hex(SETUP_COLORS[this.setup])}"></i>${SETUP_NAMES[this.setup]}`,
      at: SETUP_IDS.indexOf(this.setup),
      count: SETUP_IDS.length,
      step: (d) => {
        const n = SETUP_IDS.length;
        this.setSetup(
          { setup: SETUP_IDS[(SETUP_IDS.indexOf(this.setup) + d + n) % n] },
          1,
        );
      },
      detail: `<p>${setupCharacter(compliance(p))}</p>
        <dl>
          <dt>Travel</dt><dd>${Math.round(preset.travel * 1000)} mm</dd>
          <dt>Ride height</dt><dd>${ride}</dd>
          <dt>Spring</dt><dd>${Math.round(preset.front.spring / 1000)} / ${Math.round(preset.rear.spring / 1000)} N/mm</dd>
          <dt>Rebound</dt><dd>${pips(rebound, 5, 'n')}</dd>
        </dl>${this.rangeBar().outerHTML}${this.setup === this.recSetup ? reco : ''}`,
      view: { key: `susp:${this.setup}` },
      caption: `<b>${SETUP_NAMES[this.setup]}</b><small>Travel ${Math.round(preset.travel * 1000)} mm · ride ${ride}</small>`,
    };

    // One speed scale for every gearing: the longest preset's top-gear redline speed.
    const scale = Math.max(
      ...GEARING_IDS.map((id) =>
        Math.max(...gearTopSpeeds(applyGearing(car.physics, id), this.tyre)),
      ),
    );
    const gid: GearingId = fixed ? 'medium' : this.gearing;
    const d = applyGearing(car.physics, gid);
    // Wheel torque vs medium, kept modest: the close-ratio boxes make the real 0-100 gap small.
    const pull = Math.min(
      5,
      Math.max(
        1,
        Math.round(
          3 + (d.gearbox.finalDrive / car.physics.gearbox.finalDrive - 1) * 5,
        ),
      ),
    );
    const gearName = fixed ? 'Standard' : GEARING_NAMES[gid];
    const gearTune: Tune = {
      key: 'Gearing',
      icon: 'gear',
      value: gearName,
      at: fixed ? 0 : GEARING_IDS.indexOf(gid),
      count: fixed ? 1 : GEARING_IDS.length,
      step: (k) => {
        const n = GEARING_IDS.length;
        this.setSetup(
          {
            gearing:
              GEARING_IDS[(GEARING_IDS.indexOf(this.gearing) + k + n) % n],
          },
          2,
        );
      },
      detail: `<p>${d.engine.electric ? 'One fixed gear: the motors pull from standstill to top speed.' : fixed ? 'No configuration available - road car gearbox.' : gid === 'short' ? 'Harder pull, lower top speed.' : gid === 'long' ? 'Higher top speed, softer pull.' : 'Standard final drive.'}</p>
        <dl>
          <dt>Top speed</dt><dd>${Math.round(topSpeed(d, this.tyre) * 3.6)} km/h</dd>
          <dt>Final drive</dt><dd>${d.gearbox.finalDrive.toFixed(2)}</dd>
          <dt>Pull</dt><dd>${pips(pull, 5, 'n')}</dd>
        </dl>${!fixed && gid === this.recGearing ? reco : ''}`,
      view: { html: gearChart(d, scale, this.tyre) },
      caption: `<b>${gearName} gearing</b><small>Speed at the redline per gear, km/h</small>`,
    };

    const tunes = [tyreTune, suspTune, gearTune];
    const active = tunes[this.setupRow] ?? tyreTune;
    const list = div('setup-tunes');
    tunes.forEach((t, row) => {
      const on = row === this.setupRow;
      const el = div(`setup-tune${on ? ' active' : ''}`);
      const arrows = t.count > 1;
      el.innerHTML = `<button class="menu-card setup-tune-main${on ? ' selected' : ''}">
          <span class="ic">${SETUP_ICONS[t.icon]}</span><span class="tx"><span class="k">${t.key}</span><span class="v">${t.value}</span></span>
        </button>${arrows ? '<button class="setup-arrow" data-d="-1" aria-label="Previous">‹</button><button class="setup-arrow" data-d="1" aria-label="Next">›</button>' : ''}`;
      // Click / Enter / A on a row makes it active; on the active row it steps to the next option.
      el.querySelector('.setup-tune-main')!.addEventListener('click', () => {
        if (this.setupRow === row) return arrows && t.step(1);
        this.setupRow = row;
        this.show('setup');
      });
      el.querySelectorAll<HTMLElement>('.setup-arrow').forEach((b) =>
        b.addEventListener('click', () => t.step(Number(b.dataset.d))),
      );
      list.append(el);
      if (on) {
        const det = div('setup-detail');
        det.innerHTML = `${t.count > 1 ? pips(t.at + 1, t.count, 'at') : ''}${t.detail}`;
        list.append(det);
      }
    });

    this.panel.append(
      list,
      buttons(
        [
          'Reset',
          () => {
            this.pick = null;
            this.show('setup');
          },
        ],
        ['Back', () => this.show('car')],
        ['Start stage ›', () => this.start(), true],
      ),
    );

    // The part window over the right of the screen (where the car screen has its spec card).
    const part = div('setup-part');
    part.innerHTML =
      'key' in active.view
        ? `<div class="setup-view" data-view="${active.view.key}"></div>`
        : `<div class="setup-view gear-view">${active.view.html}</div>`;
    const cap = div('setup-part-caption');
    cap.innerHTML = active.caption;
    part.append(cap);
    this.root.append(part);
    // The window exists now: point the showroom's studio at it (it changes on every re-render).
    this.showroom.showSetup(
      car.id,
      [...part.querySelectorAll<HTMLElement>('[data-view]')].map((el) => ({
        key: el.dataset.view!,
        el,
      })),
    );
  }

  /** "Adjustment range": where on soft ... stiff this car three presets can reach (rally car wide, road / race car narrow). */
  private rangeBar(): HTMLElement {
    const c = (id: SetupId) => compliance(applySetup(this.car.physics, id));
    const left = 100 * (1 - c('soft'));
    const right = 100 * (1 - c('stiff'));
    const el = div('menu-range');
    el.title =
      'How far this car can be set up between soft (gravel) and stiff (tarmac)';
    el.innerHTML = `<span>soft</span><div><i style="left:${left}%;width:${Math.max(4, right - left)}%"></i></div><span>stiff</span>`;
    return el;
  }

  private setSetup(
    patch: { tyre?: TyreId; setup?: SetupId; gearing?: GearingId },
    row: number,
  ): void {
    this.pick = {
      map: this.map.id,
      car: this.car.id,
      tyre: patch.tyre ?? this.tyre,
      setup: patch.setup ?? this.setup,
      gearing: patch.gearing ?? this.gearing,
    };
    this.setupRow = row;
    this.show('setup');
  }

  private inFilter(c: CarDef): boolean {
    return (
      this.driveFilter === 'all' ||
      driveGroup(c.physics.drivetrain.frontSplit) === this.driveFilter
    );
  }

  /** Indices into CARS of the cars the drivetrain filter shows. */
  private visibleCars(): number[] {
    return CARS.flatMap((c, i) => (this.inFilter(c) ? [i] : []));
  }

  private setDriveFilter(f: DriveFilter, keepFocus: boolean): void {
    this.driveFilter = f;
    const vis = this.visibleCars();
    // The picked car stays when it matches, else the first car of the group.
    if (vis.length && !vis.includes(this.carIndex)) this.carIndex = vis[0];
    this.show('car');
    if (keepFocus)
      this.panel
        .querySelector<HTMLElement>(`.menu-filter [data-filter="${f}"]`)
        ?.focus();
  }

  /** Step through the visible cars (wraps); `i` is a CARS index only when the filter shows it. */
  private stepCar(d: number): void {
    const vis = this.visibleCars();
    if (!vis.length) return;
    const at = vis.indexOf(this.carIndex);
    this.selectCar(vis[(at + d + vis.length) % vis.length]);
  }

  private selectCar(i: number): void {
    this.carIndex = (i + CARS.length) % CARS.length;
    this.show('car');
    this.reveal('.menu-car.selected');
  }

  /** The car's own colour: the last one picked, else a start from the paint it wears. */
  private ownLivery(): number {
    return customLivery(
      this.ownColour.get(this.car.id) ??
        customColor(this.livery) ??
        this.car.model.paints[this.livery].base,
    );
  }

  /** Remember the car's livery (at once: the menu may be left without starting a stage). */
  private saveLivery(n: number): void {
    clearTimeout(this.paintWait);
    // Keep the own colour the car wore until now too (it may come from an earlier visit).
    const own = customColor(n) ?? customColor(this.livery);
    if (own) this.ownColour.set(this.car.id, own);
    const liveries = { ...this.settings.liveries, [this.car.id]: n };
    this.settings = { ...this.settings, liveries };
    saveSettings({ liveries });
  }

  private setLivery(n: number): void {
    this.saveLivery(n);
    this.show('car');
  }

  /** Step through the dropdown's list (wraps; the custom colour is the last entry). */
  private stepLivery(d: number): void {
    const order = liveryOrder(this.car);
    const n = order.length;
    const at = customColor(this.livery) ? n : order.indexOf(this.livery);
    this.setLivery(order[(at + d + n + 1) % (n + 1)] ?? this.ownLivery());
  }

  private start(): void {
    const hour = this.hourFor(this.map);
    const season = this.seasonFor(this.map);
    const r: MenuResult = {
      stage: this.map.id,
      car: this.car.id,
      livery: this.livery,
      tyre: this.tyre,
      setup: this.setup,
      gearing: this.gearing,
      tod: hour === this.map.environment.timeOfDay ? undefined : hour,
      season: season === stageSeason(this.map) ? undefined : season,
      weather: this.weather === 'dry' ? undefined : this.weather,
    };
    saveSettings({ map: r.stage, car: r.car });
    this.done(r);
  }

  private key(e: KeyboardEvent): void {
    if (e.code === 'Escape' || e.code === 'Backspace') return this.nav('back');
    const dir = KEY_DIRS[e.code];
    if (dir) {
      // A focused slider keeps its own arrow-key handling.
      const slider =
        document.activeElement instanceof HTMLInputElement &&
        (dir === 'left' || dir === 'right');
      // A focused dropdown (time of day) keeps all its arrows.
      if (slider || document.activeElement instanceof HTMLSelectElement) return;
      e.preventDefault();
      return this.nav(dir);
    }
    const focusedButton =
      document.activeElement instanceof HTMLButtonElement ||
      document.activeElement instanceof HTMLSelectElement ||
      document.activeElement instanceof HTMLAnchorElement ||
      document.activeElement?.matches('input[type="color"]');
    if (e.code === 'Enter' && !focusedButton)
      this.panel.querySelector<HTMLElement>('[data-primary]')?.click();
  }

  /** Menu navigation shared by the keyboard and the gamepad. */
  private nav(a: NavAction): void {
    const box = this.inExtra ? this.extra() : null;
    if (box?.contains(document.activeElement)) return this.extraNav(box, a);
    const s = this.screen;
    if (this.oneAtATime() && this.pickerNav(a)) return;
    if (a === 'back') {
      if (s === 'options' || s === 'about' || s === 'map' || s === 'times')
        this.show('welcome');
      if (s === 'car') this.show('map');
      if (s === 'setup') this.show('car');
      return;
    }
    const up = a === 'up';
    if (a !== 'confirm' && a !== 'start') this.tick.play();
    if (s === 'map' && (up || a === 'down')) {
      this.mapIndex =
        (this.mapIndex + (up ? -1 : 1) + STAGES.length) % STAGES.length;
      this.show('map');
    } else if (s === 'car' && this.filterNav(a)) {
      // handled by the filter row
    } else if (s === 'car' && (up || a === 'down')) {
      if (up && this.visibleCars()[0] === this.carIndex) this.focusFilter();
      else this.stepCar(up ? -1 : 1);
    } else if (s === 'setup' && (up || a === 'down')) {
      // The gearing row is only selectable when the car can change it.
      const rows = hasGearings(this.car.physics) ? 3 : 2;
      this.setupRow = (this.setupRow + (up ? -1 : 1) + rows) % rows;
      this.show('setup');
      this.panel
        .querySelector('.setup-tune.active')
        ?.scrollIntoView({ block: 'nearest' });
    } else if (s === 'setup' && (a === 'left' || a === 'right')) {
      const d = a === 'left' ? -1 : 1;
      if (this.setupRow === 0) {
        const choices = this.tyreChoices;
        const n = choices.length;
        const k = (choices.indexOf(this.tyre) + d + n) % n;
        this.setSetup({ tyre: choices[k] }, 0);
      } else if (this.setupRow === 2) {
        const n = GEARING_IDS.length;
        const k = (GEARING_IDS.indexOf(this.gearing) + d + n) % n;
        this.setSetup({ gearing: GEARING_IDS[k] }, 2);
      } else {
        const n = SETUP_IDS.length;
        const k = (SETUP_IDS.indexOf(this.setup) + d + n) % n;
        this.setSetup({ setup: SETUP_IDS[k] }, 1);
      }
    } else if (s === 'times' && (up || a === 'down')) {
      this.timesMap =
        (this.timesMap + (up ? -1 : 1) + STAGES.length) % STAGES.length;
      this.show('times');
      this.reveal('.menu-card.selected');
    } else if (s === 'map' && (a === 'left' || a === 'right')) {
      this.stepTime(a === 'left' ? -1 : 1);
    } else if (s === 'car' && (a === 'left' || a === 'right')) {
      this.stepLivery(a === 'left' ? -1 : 1);
    } else if (s === 'setup' && a === 'start') {
      // The focus is on a setting row here: Start would step it instead.
      this.start();
    } else if (a === 'confirm' || a === 'start') {
      activateFocused(this.panel);
    } else {
      moveFocus(this.panel, a);
    }
  }

  /**
   * Keys / controller on the one-at-a-time screens: left / right step, down goes into the description card (as Y),
   * up to the top bar. In the open grid the d-pad walks the tiles and the bar. False = the usual handling.
   */
  private pickerNav(a: NavAction): boolean {
    if (a === 'confirm' || a === 'start') return false;
    if (this.grid) {
      this.tick.play();
      if (a === 'back') this.toggleGrid();
      else moveFocus(this.panel, a);
      return true;
    }
    if (a === 'back') return false;
    const el = document.activeElement;
    const inBar =
      el instanceof HTMLElement &&
      this.panel.contains(el) &&
      !el.hasAttribute('data-primary');
    if (inBar) {
      this.tick.play();
      if (a === 'down') this.focusDefault();
      else if (a !== 'up') moveFocus(this.panel, a);
      return true;
    }
    if (a === 'left' || a === 'right') {
      this.tick.play();
      this.flip(a === 'left' ? -1 : 1);
    } else if (a === 'down') this.toggleExtra();
    else {
      this.tick.play();
      this.panel.querySelector<HTMLElement>('.menu-grid-toggle')?.focus();
    }
    return true;
  }

  private focusFilter(): void {
    this.panel.querySelector<HTMLElement>('.menu-filter button.on')?.focus();
  }

  /** With the filter row focused: left / right change the filter, down returns to the car list. */
  private filterNav(a: NavAction): boolean {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || !el.closest('.menu-filter'))
      return false;
    if (a === 'left' || a === 'right') {
      const n = DRIVE_FILTERS.length;
      const at = DRIVE_FILTERS.findIndex((f) => f.id === this.driveFilter);
      const d = a === 'left' ? -1 : 1;
      this.setDriveFilter(DRIVE_FILTERS[(at + d + n) % n].id, true);
      return true;
    }
    if (a === 'down') {
      el.blur();
      return true;
    }
    return a === 'up';
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
    this.phone.removeEventListener('change', this.onLayoutChange);
    this.landscape.removeEventListener('change', this.onLayoutChange);
    this.cardSize.disconnect();
    this.pad.dispose();
    this.music.dispose();
    this.showroom.dispose();
    this.root.remove();
  }
}

type OptionsTab = 'game' | 'graphics';
const OPTIONS_TABS: readonly [OptionsTab, string][] = [
  ['game', 'Game'],
  ['graphics', 'Graphics'],
];
/** The tab the options form opens on: the one last shown on this page. */
let optionsTab: OptionsTab = 'game';

/** What takes the focus when the options open: the picked choice of the shown tab's first setting. */
export const OPTIONS_FOCUS =
  '.menu-tab-panel:not([hidden]) .menu-opt button.on';

/**
 * Options form (Game / Graphics tabs), shared by the main menu and the pause menu. Every change is
 * saved immediately; `onChange` lets a running game apply it live. Graphics
 * changes call `onQuality` (the game needs a reload to rebuild the renderer).
 */
export function buildOptions(opts: {
  /** The screen's title, on one line with the tabs. */
  heading: HTMLElement;
  /** false = the selected car has no traction control: the option is hidden. */
  tractionControl?: boolean;
  /** false = the selected car has no ABS: the option is hidden. */
  abs?: boolean;
  /** true = show the menu music slider (main menu only, the race has no music). */
  menuMusic?: boolean;
  onBack: () => void;
  onChange?: (s: RallySettings) => void;
  onQuality?: (q: QualityName) => void;
}): HTMLElement {
  const el = div('menu-options');
  let s = loadSettings();
  const quality = loadQuality().name;
  const set = (patch: Partial<RallySettings>) => {
    s = saveSettings(patch);
    opts.onChange?.(s);
  };

  const head = div('menu-opt-head');
  const tabs = div('menu-tabs');
  tabs.setAttribute('role', 'tablist');
  head.append(opts.heading, tabs);
  el.append(head);
  const panels = {} as Record<OptionsTab, HTMLElement>;
  const showTab = (tab: OptionsTab) => {
    optionsTab = tab;
    for (const b of tabs.querySelectorAll<HTMLElement>('button')) {
      const on = b.dataset.tab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    }
    for (const [id] of OPTIONS_TABS) panels[id].hidden = id !== tab;
  };
  for (const [id, label] of OPTIONS_TABS) {
    const b = document.createElement('button');
    b.textContent = label;
    b.dataset.tab = id;
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => showTab(id));
    tabs.append(b);
    panels[id] = div('menu-tab-panel');
    panels[id].setAttribute('role', 'tabpanel');
    el.append(panels[id]);
  }
  showTab(optionsTab);

  const row = (
    tab: OptionsTab,
    label: string,
    control: HTMLElement,
    note = '',
  ) => {
    const r = div('menu-opt');
    r.innerHTML = `<span>${label}${note ? `<small>${note}</small>` : ''}</span>`;
    r.append(control);
    panels[tab].append(r);
  };
  const choice = <T extends string | boolean>(
    values: [T, string][],
    current: T,
    onPick: (v: T) => void,
  ) => {
    const g = div('menu-seg');
    for (const [v, label] of values) {
      const b = document.createElement('button');
      b.textContent = label;
      b.classList.toggle('on', v === current);
      b.addEventListener('click', () => {
        g.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
        onPick(v);
      });
      g.append(b);
    }
    return g;
  };

  row(
    'graphics',
    'Quality',
    choice(
      (Object.keys(QUALITY) as QualityName[]).map((q) => [q, cap(q)]),
      quality,
      (q) => {
        saveQuality(q);
        // High comes with Far object distance and HDR display (both stay changeable below).
        if (q === 'high') {
          set({ objectDistance: 'far' });
          saveDisplayMode('hdr');
          showOn(distanceRow, 'Far');
          showOn(displayRow, 'HDR');
        }
        opts.onQuality?.(q);
      },
    ),
    opts.onQuality ? 'reloads the stage' : '',
  );
  const showOn = (g: HTMLElement | undefined, label: string) =>
    g
      ?.querySelectorAll('button')
      .forEach((b) => b.classList.toggle('on', b.textContent === label));
  let distanceRow: HTMLElement | undefined;
  let displayRow: HTMLElement | undefined;
  row(
    'graphics',
    'Object distance',
    (distanceRow = choice(
      [
        ['normal', 'Normal'],
        ['far', 'Far'],
        ['max', 'Max'],
      ] as [ObjectDistance, string][],
      s.objectDistance,
      (v) => set({ objectDistance: v }),
    )),
    'trees and props appear further out · Max costs GPU',
  );
  row(
    'graphics',
    'Render scale',
    choice(
      [
        ['auto', 'Auto'],
        ['100', '100%'],
        ['85', '85%'],
        ['70', '70%'],
        ['50', '50%'],
      ] as [RenderScale, string][],
      s.renderScale,
      (v) => set({ renderScale: v }),
    ),
    'fewer pixels, more fps · Auto aims for 60',
  );
  row(
    'graphics',
    'Frame rate limit',
    choice(
      [
        ['off', 'Off'],
        ['30', '30'],
        ['60', '60'],
        ['120', '120'],
      ] as [FrameRateLimit, string][],
      s.frameLimit,
      (v) => set({ frameLimit: v }),
    ),
    'fps · a limit saves heat and battery',
  );
  row(
    'graphics',
    'Display',
    (displayRow = choice(
      DISPLAY_MODES.map((m): [typeof m, string] => [
        m,
        m === 'auto' ? 'Auto' : m.toUpperCase(),
      ]),
      loadDisplayMode(),
      (m) => saveDisplayMode(m),
    )),
    `fixes a washed-out HDR screen · auto = ${isHdrDisplay() ? 'HDR' : 'SDR'}`,
  );
  row(
    'graphics',
    'Bloom',
    choice(
      [
        ['off', 'Off'],
        ['soft', 'Soft'],
        ['strong', 'Strong'],
      ] as [BloomLevel, string][],
      s.bloom,
      (v) => set({ bloom: v }),
    ),
    'sun and sky glow · High quality only',
  );
  row(
    'graphics',
    'Ambient occlusion',
    choice(
      [
        [false, 'Off'],
        [true, 'On'],
      ],
      s.ambientOcclusion,
      (v) => set({ ambientOcclusion: v }),
    ),
    'contact shadows · High only · costs GPU',
  );
  row(
    'graphics',
    'Motion blur',
    choice(
      [
        ['off', 'Off'],
        ['low', 'Low'],
        ['high', 'High'],
      ] as [MotionBlurLevel, string][],
      s.motionBlur,
      (v) => set({ motionBlur: v }),
    ),
    'speed streaks · High only · costs GPU',
  );
  row(
    'graphics',
    'Stage cache',
    choice(
      [
        [false, 'Off'],
        [true, 'On'],
      ],
      s.stageCache,
      (v) => {
        set({ stageCache: v });
        if (v) setGenCacheEnabled(true);
        else clearGenCache();
      },
    ),
    'faster reloads · up to ~300 MB · Off deletes',
  );
  row(
    'game',
    'Gearbox',
    choice(
      [
        [true, 'Automatic'],
        [false, 'Manual'],
      ],
      s.automatic,
      (v) => set({ automatic: v }),
    ),
    'G in game · Q/E shift',
  );
  if (opts.tractionControl !== false)
    row(
      'game',
      'Traction assist',
      choice(
        [
          [true, 'On'],
          [false, 'Off'],
        ],
        s.traction,
        (v) => set({ traction: v }),
      ),
      'T in game',
    );
  if (opts.abs !== false)
    row(
      'game',
      'ABS',
      choice(
        [
          [true, 'On'],
          [false, 'Off'],
        ],
        s.abs,
        (v) => set({ abs: v }),
      ),
      'B in game',
    );
  const num = div('menu-number');
  const numLabel = document.createElement('b');
  const step = (d: number) => {
    const n = clampCarNumber(s.carNumber + d);
    if (n !== s.carNumber) set({ carNumber: n });
    numLabel.textContent = String(n);
  };
  const numBtn = (label: string, d: number, title: string) => {
    const b = document.createElement('button');
    b.className = 'menu-btn small';
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', () => step(d));
    return b;
  };
  numLabel.textContent = String(s.carNumber);
  num.append(
    numBtn('‹', -1, `down to ${MIN_CAR_NUMBER}`),
    numLabel,
    numBtn('›', 1, `up to ${MAX_CAR_NUMBER}`),
  );
  row('game', 'Car number', num, 'on the doors and some bonnets');
  row(
    'game',
    'Camera',
    choice(
      CAMERA_MODES.map((m): [CameraMode, string] => [m, cameraLabel(m)]),
      s.camera,
      (v) => set({ camera: v }),
    ),
    'C in game',
  );
  row(
    'game',
    'Pad steering',
    choice(
      PAD_STEER_MODES.map((m): [PadSteerMode, string] => [
        m,
        PAD_STEER_LABELS[m],
      ]),
      s.padSteering,
      (v) => set({ padSteering: v }),
    ),
    'controller · touch stick',
  );
  if (isTouchDevice())
    row(
      'game',
      'Touch steering',
      choice(
        [
          ['stick', 'Stick'],
          ['buttons', 'Buttons'],
        ],
        s.touchSteering,
        (v) => set({ touchSteering: v }),
      ),
      'stick floats under the left thumb',
    );
  const vol = document.createElement('input');
  vol.type = 'range';
  vol.min = '0';
  vol.max = '100';
  vol.value = String(Math.round(s.volume * 100));
  vol.addEventListener('input', () => set({ volume: Number(vol.value) / 100 }));
  row('game', 'Volume', vol, 'M mutes in game');
  if (opts.menuMusic) {
    const music = document.createElement('input');
    music.type = 'range';
    music.min = '0';
    music.max = '100';
    music.value = String(Math.round(s.musicVolume * 100));
    music.addEventListener('input', () =>
      set({ musicVolume: Number(music.value) / 100 }),
    );
    row('game', 'Menu music', music, 'main menu only · 0 = off');
  }
  el.append(buttons(['Back', opts.onBack, true]));
  return el;
}

/**
 * Sector chips of the run just driven (empty when it kept no splits). Each chip is green / red, with its gap, against
 * the fastest the same sector was driven by any other run in the selected scope (all cars / this car); `setScope`
 * re-colours them when the leaderboard toggle changes. No colour for a sector nobody else drove.
 */
export function buildSectors(
  board: RunRecord[],
  run: RunRecord,
): HTMLElement & { setScope: (carOnly: boolean) => void } {
  const el = div('menu-sectors') as unknown as HTMLElement & {
    setScope: (carOnly: boolean) => void;
  };
  const mine = sectorTimes(run);
  el.setScope = (carOnly) => {
    const best = bestSectorTimes(board, run, carOnly);
    el.innerHTML = mine
      .map((t, i) => {
        const r = best[i];
        if (r === undefined)
          return `<div><span>S${i + 1}</span>${t.toFixed(2)}</div>`;
        const d = t - r;
        return `<div class="${d <= 0 ? 'good' : 'bad'}"><span>S${i + 1}</span>${t.toFixed(2)}<b>${formatDelta(d)}</b></div>`;
      })
      .join('');
  };
  el.setScope(false);
  return el;
}

const MAX_ROWS = 10;
/** Below this width the Select stage / car description card covers the map instead of sitting right of the list. */
const SIDE_CARD_MIN_WIDTH = 800;
/** Below this height (landscape phones) the stage plate is hidden on the stage / car screens (menu.css, same value). */
const SHORT_SCREEN_HEIGHT = 560;
/** A phone held sideways: compact menus. */
const PHONE_SCREEN = `(max-height: ${SHORT_SCREEN_HEIGHT - 1}px) and (orientation: landscape)`;
/** A drag this long (CSS px) on the 3D view steps to the next stage / car. */
const SWIPE_PX = 40;
/** A stage that climbs less than this (m) shows no second, colder temperature on Select stage. */
const MIN_RISE = 50;

/** True when a results table gets a Weather column: this build offers more than dry, or one of the runs had it. */
const showsWeather = (runs: readonly RunRecord[]): boolean =>
  offeredWeathers().length > 1 ||
  runs.some((r) => (r.weather ?? 'dry') !== 'dry');

/** The Weather cell of a run (a dry night = the moon); `lines` = table rows it stands beside. */
function weatherCell(
  r: RunRecord,
  ownHour: number | undefined,
  lines = 1,
): string {
  const w = r.weather ?? 'dry';
  const hour = r.hour ?? ownHour;
  const night = hour !== undefined && slotFor(hour).id === 'night';
  const icon = w === 'dry' && night ? TIME_ICONS.night : WEATHER_ICONS[w];
  const name = WEATHER_LABELS[w];
  return `<td class="wx${w === 'dry' ? ' dry' : ''}"${lines > 1 ? ` rowspan="${lines}"` : ''} title="${name}"><span role="img" aria-label="${name}">${icon}</span></td>`;
}

/** Livery name of a saved run (empty for a car that is gone). */
function runLivery(r: RunRecord): string {
  const car = ALL_CARS.find((c) => c.id === r.car);
  return car ? liveryName(car, r.livery) : '';
}

/**
 * Stage results, 10 rows at most (current runs first, older versions fill the rest), toggle
 * "All cars" / "<this car>". `run` is highlighted; if it's outside the top 10 its row is
 * appended under a gap.
 */
export function buildLeaderboard(
  board: RunRecord[],
  run: RunRecord,
  onScope?: (carOnly: boolean) => void,
  /** The stage's own hour of day: what runs saved without one were driven at. */
  ownHour?: number,
): HTMLElement {
  const el = div('menu-board');
  const wx = showsWeather(board);
  const cols = wx ? 8 : 7;
  let carOnly = false;
  const render = () => {
    const all = carOnly ? board.filter((r) => r.car === run.car) : board;
    const cur = run.ver ?? 1;
    const rows = all.filter((r) => !isOldRun(r, cur));
    const older = all.filter((r) => isOldRun(r, cur));
    const rank = rows.indexOf(run);
    const lead = rows[0]?.time ?? 0;
    // At most MAX_ROWS rows in all (a pinned out-of-range run counts); older versions only fill what is left.
    const shown = rows.slice(0, rank >= MAX_ROWS ? MAX_ROWS - 1 : MAX_ROWS);
    const olderShown = older.slice(
      0,
      MAX_ROWS - shown.length - (rank >= MAX_ROWS ? 1 : 0),
    );
    // Set-up columns: what the run was driven with ("–" = not recorded: older runs, or fixed gearing on the road car).
    const dash = '<span class="na">–</span>';
    const tyreCol = (r: RunRecord) =>
      isTyreId(r.tyre) ? TYRES[r.tyre].name : dash;
    const suspCol = (r: RunRecord) =>
      r.susp && r.susp in SETUP_NAMES ? SETUP_NAMES[r.susp as SetupId] : dash;
    const gearCol = (r: RunRecord) =>
      isGearingId(r.gear) ? GEARING_NAMES[r.gear] : dash;
    const row = (r: RunRecord, i: number) => {
      const sec = sectorTimes(r);
      const old = isOldRun(r, cur);
      const cls = r === run ? ' class="me"' : old ? ' class="old"' : '';
      return (
        `<tr${cls}><td rowspan="2">${old ? oldRunLabel(r, cur) : i + 1}</td><td>${formatTime(r.time)}${r.penalty ? ` <span class="pen">(+${r.penalty}s)</span>` : ''}</td>` +
        `<td>${r === run ? '<b>YOU</b> ' : ''}${carName(r.car)}${r.date ? ` <small>${runLivery(r)}</small>` : ''}</td>` +
        (wx ? weatherCell(r, ownHour, 2) : '') +
        `<td class="set">${tyreCol(r)}</td><td class="set">${suspCol(r)}</td><td class="set">${gearCol(r)}</td>` +
        `<td>${i && !old ? `+${(r.time - lead).toFixed(2)}` : ''}</td></tr>` +
        `<tr class="${r === run ? 'me ' : old ? 'old ' : ''}sec"><td colspan="${wx ? 2 : 6}"><span>${
          sec.length
            ? sec.map((t, k) => `S${k + 1} ${t.toFixed(2)}`).join(' · ')
            : 'no sector times'
        }</span><span class="when">${runConditions(r, ownHour)}</span></td>${wx ? '<td colspan="4"></td>' : ''}</tr>`
      );
    };
    el.innerHTML = `
      <div class="menu-seg">
        <button data-f="all" class="${carOnly ? '' : 'on'}">All cars</button>
        <button data-f="car" class="${carOnly ? 'on' : ''}">${carName(run.car)}</button>
      </div>
      <table><thead><tr><th>#</th><th>Time</th><th>Car</th>${wx ? '<th class="wx">Weather</th>' : ''}<th>Tyres</th><th>Suspension</th><th>Gearing</th><th>Gap</th></tr></thead>${shown
        .map(row)
        .join(
          '',
        )}${rank >= MAX_ROWS ? `<tr class="gap"><td colspan="${cols}">…</td></tr>${row(run, rank)}` : ''}${
        olderShown.length
          ? `<tr class="divider"><td colspan="${cols}">Older versions · set before a physics update</td></tr>${olderShown
              .map(row)
              .join('')}`
          : ''
      }</table>
      ${rank < 0 ? '<p class="menu-none">Practice run - not ranked.</p>' : ''}`;
  };
  el.addEventListener('click', (e) => {
    const f = (e.target as HTMLElement).dataset.f;
    if (!f) return;
    carOnly = f === 'car';
    render();
    onScope?.(carOnly);
    // Keep keyboard / gamepad focus on the toggle that was pressed.
    if (document.activeElement === document.body)
      el.querySelector<HTMLElement>(`[data-f="${f}"]`)?.focus();
  });
  render();
  return el;
}

// --- helpers ---------------------------------------------------------------------------

/** What a side-card control is, for finding it again after a rebuild. */
function controlKey(el: HTMLElement): string {
  const label = el instanceof HTMLButtonElement ? el.textContent : '';
  return [
    el.tagName,
    el.dataset.a,
    el.className,
    el.getAttribute('aria-label') ?? label,
  ].join('|');
}

/** A labelled dropdown row of the stage description card (Season, Time of day). */
function pickerRow(
  label: string,
  options: readonly { id: string; label: string }[],
  selected: string,
  icons: Record<string, string>,
  title = '',
): { row: HTMLLabelElement; select: HTMLSelectElement } {
  const row = document.createElement('label');
  row.className = 'menu-time';
  row.innerHTML = `<span>${label}</span>
    <div class="menu-select"><i>${icons[selected] ?? ''}</i><select${title ? ` title="${title}"` : ''}>${options
      .map(
        (o) =>
          `<option value="${o.id}"${o.id === selected ? ' selected' : ''}>${o.label}</option>`,
      )
      .join('')}</select></div>`;
  const select = row.querySelector('select')!;
  // The icon follows the picked option.
  select.addEventListener('change', () => {
    row.querySelector('.menu-select i')!.innerHTML = icons[select.value] ?? '';
  });
  return { row, select };
}

function div(className: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = className;
  return d;
}

/** A horizontal swipe (finger or pen; a mouse has the arrows) on `el`: `step` gets +1 for a swipe to the left (next), -1 to the right. */
function swipe(el: HTMLElement, step: (d: number) => void): void {
  let from: { x: number; y: number; id: number } | null = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    from = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });
  el.addEventListener('pointerup', (e) => {
    if (!from || from.id !== e.pointerId) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    from = null;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5)
      step(dx < 0 ? 1 : -1);
  });
  el.addEventListener('pointercancel', () => (from = null));
}

/** About on a phone: each `h2` section folds under its title, so the screen is not one long list of credits. */
function foldSections(body: HTMLElement): void {
  for (const h of body.querySelectorAll('h2')) {
    const fold = document.createElement('details');
    const title = document.createElement('summary');
    title.textContent = h.textContent;
    fold.append(title);
    while (h.nextSibling && (h.nextSibling as Element).tagName !== 'H2')
      fold.append(h.nextSibling);
    h.replaceWith(fold);
  }
}

/** Dev-server marker on a test-only car / map (release.ts) - published builds never list one. */
function testBadge(test: boolean): string {
  return test
    ? ` <span class="menu-test" title="${TEST_NOTE}">TEST</span>`
    : '';
}

function header(title: string, sub = '', step = 0): HTMLElement {
  const h = div('menu-header');
  h.innerHTML = `<h1>${title}</h1>${step ? stepPips(step, `Step ${step} / 3${sub ? ` · ${sub}` : ''}`) : sub ? `<div>${sub}</div>` : ''}`;
  return h;
}

/** Three slanted pips (Stage / Car / Go); `step` of them lit (0 = the first, for the welcome screen), then the label. */
function stepPips(step: number, label: string): string {
  const on = Math.max(1, step);
  return `<div class="menu-steps">${[1, 2, 3].map((n) => `<i${n <= on ? ' class="on"' : ''}></i>`).join('')}<span>${label}</span></div>`;
}

function buttons(
  ...items: [label: string, action: () => void, primary?: boolean][]
): HTMLElement {
  const row = div('menu-buttons');
  for (const [label, action, primary] of items) {
    const b = document.createElement('button');
    b.className = `menu-btn${primary ? ' primary' : ''}`;
    b.textContent = label;
    if (primary) b.dataset.primary = '';
    b.addEventListener('click', action);
    row.append(b);
  }
  return row;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function cameraLabel(m: CameraMode): string {
  return m === 'chase_far' ? 'Far' : cap(m);
}

type DriveFilter = 'all' | 'awd' | 'rwd' | 'fwd';

const DRIVE_FILTERS: { id: DriveFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'awd', label: 'AWD' },
  { id: 'rwd', label: 'RWD' },
  { id: 'fwd', label: 'FWD' },
];

/** Drivetrain group from the car's own front torque split. */
function driveGroup(frontSplit: number): Exclude<DriveFilter, 'all'> {
  if (frontSplit === 0) return 'rwd';
  if (frontSplit === 1) return 'fwd';
  return 'awd';
}

function driveLabel(frontSplit: number): string {
  if (frontSplit === 0) return 'RWD';
  if (frontSplit === 1) return 'FWD';
  return `AWD ${Math.round(frontSplit * 100)}/${Math.round((1 - frontSplit) * 100)}`;
}

const last = (a: number[]) => a[a.length - 1];

function roadXZ(m: StageInfo): { x: number; z: number }[] {
  return m.route.map(([x, z]) => ({ x, z }));
}

/** Road polyline lengths (control points; close enough to the spline for menus). */
function cumulative(m: StageInfo): number[] {
  const pts = roadXZ(m);
  const out = [0];
  for (let i = 1; i < pts.length; i++)
    out.push(
      out[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z),
    );
  return out;
}

/** Inside of a stage plate: S number (the stage's place on its map: only a map with several stages, Galichica, goes past S1), name, map, length and surface. */
export function stagePlateHtml(m: StageInfo): string {
  const map = MAPS.find((x) => x.id === m.map)?.name;
  const surfaces = [...new Set(m.surfaces)]
    .map((s) => s.replace(/_/g, ' + '))
    .join(' → ');
  return `<b class="n">S${stagesOf(m.map).findIndex((x) => x.id === m.id) + 1}</b>
    <div class="t"><b>${m.name}</b>
    <small>${map && !m.name.includes(map) ? `${map} · ` : ''}${(stageLength(m) / 1000).toFixed(1)} km · ${surfaces}</small></div>`;
}

function stageLength(m: StageInfo): number {
  const total = last(cumulative(m));
  return Math.max(0, total - m.timing.start - m.timing.finishFromEnd);
}

/** Road shown around a stage in its outline (m before the start / after the finish): the run-up and run-out. */
const ROUTE_MARGIN = 150;

/**
 * Small route outline (north up): the stage start -> finish highlighted, with ROUTE_MARGIN of road either side faint,
 * framed on that stretch only - a stage on part of a longer road (Galichica West / East) shows just its own part.
 */
function routeSvg(m: StageInfo): string {
  const pts = roadXZ(m);
  const acc = cumulative(m);
  const total = last(acc);
  const a = m.timing.start;
  const b = total - m.timing.finishFromEnd;
  const point = (d: number) => {
    let i = 1;
    while (i < acc.length - 1 && acc[i] < d) i++;
    const t = (d - acc[i - 1]) / (acc[i] - acc[i - 1] || 1);
    return {
      x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
      z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t,
    };
  };
  /** The road between two distances along it, end points interpolated. */
  const stretch = (lo: number, hi: number) => [
    point(lo),
    ...pts.filter((_, i) => acc[i] > lo && acc[i] < hi),
    point(hi),
  ];
  const shown = stretch(
    Math.max(0, a - ROUTE_MARGIN),
    Math.min(total, b + ROUTE_MARGIN),
  );
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of shown) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  const size = Math.max(maxX - minX, maxZ - minZ) * 1.12 || 1;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const f = (p: { x: number; z: number }) =>
    `${(((p.x - cx) / size + 0.5) * 100).toFixed(1)},${(((p.z - cz) / size + 0.5) * 100).toFixed(1)}`;
  const [sx, sy] = f(point(a)).split(',');
  const [fx, fy] = f(point(b)).split(',');
  return `<svg class="menu-route" viewBox="0 0 100 100" aria-hidden="true">
    <polyline points="${shown.map(f).join(' ')}" class="all"/>
    <polyline points="${stretch(a, b).map(f).join(' ')}" class="stage"/>
    <circle cx="${sx}" cy="${sy}" r="3.2" class="start"/>
    <circle cx="${fx}" cy="${fy}" r="3.2" class="finish"/>
  </svg>`;
}

/** The car from the side (car-silhouettes.ts), all cars at one scale. */
function silhouette(car: string): string {
  return `<svg class="menu-silhouette" viewBox="-264 -174 528 188" aria-hidden="true"><path d="${CAR_SILHOUETTES[car] ?? ''}"/></svg>`;
}

/**
 * Setup screen gearing chart: one bar per gear = the road speed at the redline in that gear, capped at the car's real
 * top speed (drag can stop it before the redline - the Zastava tops out at 160 km/h, not 5th gear's 199), shared scale
 * `scale` m/s across the row so short / medium / long compare at a glance; the top speed printed on the last bar.
 */
function gearChart(def: CarPhysicsDef, scale: number, tyre: TyreId): string {
  const top = topSpeed(def, tyre);
  const speeds = gearTopSpeeds(def, tyre).map((v) => Math.min(v, top));
  const n = speeds.length;
  const w = 220;
  const h = 100;
  const pad = 14;
  const bw = (w - pad * 2) / n - 6;
  const bars = speeds
    .map((v, i) => {
      const bh = Math.max(2, (v / scale) * (h - 30));
      const x = pad + i * ((w - pad * 2) / n) + 3;
      const y = h - 12 - bh;
      const top = i === n - 1;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1"${top ? ' class="top"' : ''}/><text x="${(x + bw / 2).toFixed(1)}" y="${h - 1}" text-anchor="middle">${i + 1}</text>${top ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" class="top">${Math.round(v * 3.6)}</text>` : ''}`;
    })
    .join('');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Speed at the redline per gear">${bars}</svg>`;
}
