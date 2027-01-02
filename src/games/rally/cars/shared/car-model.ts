import { gpuCopy, gpuMaterial } from '../../engine/gpu/switch';
import { castSolid } from './car-shadow';
import { dirtyCar, wetCar } from '../../engine/world-shading';
import { SHADOW_ONLY_LAYER } from '../../engine/layers';
import type { MotionSpin, MotionWheel } from '../../engine/motion-blur';
import { CornerSuspension } from './corner-suspension';
import {
  AxesHelper,
  BackSide,
  Box3,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Path,
  Quaternion,
  Ray,
  RepeatWrapping,
  Shape,
  SRGBColorSpace,
  SphereGeometry,
  Vector2,
  Vector3,
  type ColorRepresentation,
  Material,
  Object3D,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { autoHull, type Vehicle } from '../../physics/vehicle';
import type { CarPartGeometry } from './car-parts';
import {
  cutWheel,
  fitSeats,
  fitWheel,
  hasImportedModel,
  loadImportedCar,
  splitRecolor,
} from './car-gltf';
import {
  joinPieceGeometry,
  joinPieces,
  joinPlainParts,
  type Piece,
} from './join-parts';
import { cutWipers, turnWipers, wiperSweep, type Wiper } from './wipers';
import {
  crewLivery,
  liveryInfo,
  type CrewLivery,
  type LiveryInfo,
} from './livery';
import { paintParams, type PaintFinish } from './paint-finish';
import { buildProfileParts } from './profile-body';
import { wheelAt, wheelAxis } from './cockpit';
import { axleRadius, tyreSizeFor, type Axle } from '../../physics/car-tyres';
import type { TyreId } from '../../physics/tyres';
import {
  buildBrakeGeometries,
  hasWheelModel,
  loadRimUnits,
  rimColorFor,
  RIM_UNIT_BARREL,
  wheelModelFor,
} from './stl-wheel';
import { BAKED_DUST_GAIN, buildTyre, rimLip, rimRadius } from './tyre-mesh';
import { dustyTyre, type DustyTyre } from './tyre-tread';
import { tyreLodShares, type TyreLodShares } from './tyre-lod';
import { LampHalos, type LampUnit } from './lamp-halo';
import {
  splitBootLamp,
  splitCentreLamp,
  splitLampPieces,
  splitLampTriangles,
  weld,
} from './lamp-islands';
import {
  AMBER_LENS,
  RED_LENS,
  paintLens,
  paintLensGlow,
  type LensTint,
} from './lens-paint';
import {
  bulbScatter,
  unlitZone,
  headLampOf,
  type LampNight,
  paintReverseRunning,
  partMaterial,
} from './part-materials';
import {
  badgeMaterial,
  bonnetNumberMaterial,
  buildBadgeGeometry,
  buildBonnetNumberGeometry,
  type BadgeTarget,
  type RallyBadge,
} from './rally-badge';
import type { CarAtlas, CarDef, Cockpit } from './types';
import { carEnv } from '../../engine/world-shading';

/**
 * Car model built from CarDef.model.
 *
 *  root (physics body frame: origin = centre of mass)
 *   ├─ body   (model space: y = 0 ground at static ride height), offset -comHeight
 *   │    the imported GLB (`gltf`) once loaded; until then / if it fails the hand-built body (`custom`: atlas paint +
 *   │    parts per material) or the boxy side-outline extrusion (`profile`, profile-body.ts: livery via the atlas layout, glass, lamps)
 *   └─ wheels: 3 InstancedMeshes x 4 instances (tyre, rim+disc, caliper); STL wheels
 *      (model.wheelModel, stl-wheel.ts) add a 4th for the brake disc
 *
 * ~16 draw calls per car. Materials marked "shared" are module-level and
 * reused by every car; only the paint is per car.
 */
export interface CarModelOptions {
  /** Livery number (cars/shared/livery.ts; 0 = the car's default). */
  livery?: number;
  /** Rally door plates (number + rally name) on both front doors; none if omitted. */
  badge?: RallyBadge;
  /** Fitted tyre compound (tread, rim size, compound ring); none = plain default-size tyre (tool pages). */
  tyre?: TyreId | null;
  /** Skip the GLB and show the fallback body (car viewer `fallback=1`). */
  fallback?: boolean;
  /** The body's shadow is cast no finer than this (m, car-shadow.ts `coarse`). */
  shadowCell?: number;
}

/** A brake disc mesh whose rim set has no disc any more (shared, never disposed: draws nothing). */
const NO_DISC = new BufferGeometry();
/**
 * How far the steering wheel turns at full lock (rad): less than a rally car's real lock (about one and a half turns),
 * so that the driver can turn it with both hands kept on the rim.
 */
const STEERING_LOCK = (90 * Math.PI) / 180;

// --- shared materials ------------------------------------------------------------
// Decal-type materials (they sit a few mm above the body) get a depth bias.
const decal = {
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -2,
};
/** A car window's material, on any body (the hand-built ones flag it, an imported part is named). */
const isGlass = (m: Material): boolean =>
  !!m.userData.carGlass || /^(vent)?glass(:2s)?$/.test(m.name);

const glassMat = new MeshStandardMaterial({
  color: 0x1c2630,
  metalness: 0.3,
  roughness: 0.04,
  envMapIntensity: 1.8,
  transparent: true,
  opacity: 0.45,
  // Writes depth: the glass draws before the dust (game/dust.ts renderOrder 2), so dust behind a window or
  // drifting into the cabin is hidden instead of blending over the glass.
  depthWrite: true,
  ...decal,
});
glassMat.userData.carGlass = true;
/** Opaque glass: the boxy fallback's greenhouse lies over the painted body, so see-through glass would show paint. */
const solidGlassMat = new MeshStandardMaterial({
  color: 0x1c2630,
  metalness: 0.3,
  roughness: 0.04,
  envMapIntensity: 1.8,
});
solidGlassMat.userData.carGlass = true;
const interiorMat = new MeshStandardMaterial({
  color: 0x2a2c30,
  roughness: 0.9,
});
const cageMat = new MeshStandardMaterial({
  color: 0xd6d8db,
  roughness: 0.45,
  metalness: 0.2,
});
const liningMat = new MeshStandardMaterial({
  color: 0x303236,
  roughness: 0.95,
  side: BackSide,
});
const trimMat = new MeshStandardMaterial({
  color: 0x151515,
  roughness: 0.8,
  side: DoubleSide,
  ...decal,
});
const carbonMat = new MeshStandardMaterial({
  color: 0x1b1d22,
  roughness: 0.36,
  metalness: 0.35,
  side: DoubleSide,
  ...decal,
});
const lightMat = new MeshStandardMaterial({
  color: 0xffffff,
  emissive: 0xfff2d6,
  emissiveIntensity: 0.6,
  metalness: 0.8,
  roughness: 0.12,
  ...decal,
});
markHeadLamp(lightMat, 5);
// Unlit lamp lenses: deep glossy colour, a little glow (ribbed lens geometry gives the sparkle).
const tailMat = new MeshStandardMaterial({
  color: 0x720709,
  emissive: 0xff1a10,
  emissiveIntensity: 0.14,
  metalness: 0.1,
  roughness: 0.16,
  ...decal,
});
const amberMat = new MeshStandardMaterial({
  color: 0xb85806,
  emissive: 0xff8a10,
  emissiveIntensity: 0.12,
  metalness: 0.1,
  roughness: 0.18,
  ...decal,
});
const chromeMat = new MeshStandardMaterial({
  color: 0xdfe3e8,
  metalness: 1,
  roughness: 0.2,
  envMapIntensity: 1.4,
});
/** Clear lamp glass over a chrome reflector. */
const lensMat = new MeshStandardMaterial({
  color: 0xdde4ea,
  metalness: 0,
  roughness: 0.06,
  envMapIntensity: 1.8,
  transparent: true,
  opacity: 0.38,
  depthWrite: false,
});
/** Mark a lamp material as a headlight: its emissive intensity goes from today's value to `on` with the lights on (`CarModel.setLamps`). */
function markHeadLamp<M extends Material & { emissiveIntensity: number }>(
  m: M,
  on: number,
): M {
  m.userData.headLamp = { off: m.emissiveIntensity, on };
  return m;
}

/** Mark a lamp material as a brake light: its emissive intensity goes from today's value to `on` when braking. */
function markBrakeLamp<M extends Material & { emissiveIntensity: number }>(
  m: M,
  on: number,
  night?: LampNight,
): M {
  m.userData.brakeLamp = { off: m.emissiveIntensity, on, night };
  return m;
}

/**
 * A painted lens section (lens-paint.ts) on a canvas of its own, for parts whose UVs run 0..1 across each section
 * (`skinLens` with `fit`). Painted on first use: materials are made before there is a document in tests.
 */
function lensTile(
  draw: (g: CanvasRenderingContext2D, size: number, pitch: number) => void,
): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  draw(c.getContext('2d')!, 256, 256 / 9);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.flipY = false;
  t.anisotropy = 4;
  return t;
}
/**
 * Tinted lamps: a painted reflector (a bowl in each section) under a thin glossy tinted lens - reads as translucent
 * plastic with depth. With `emissive` it lights: hot round the bulb, dim towards the walls.
 */
const tintedReflector = (tint: LensTint, emissive = 0x000000, glow = 0) =>
  new MeshStandardMaterial({
    emissive,
    emissiveIntensity: glow,
    metalness: 0.45,
    roughness: 0.32,
    envMapIntensity: 1.1,
    userData: { lensTint: tint },
  });
/** Paints the reflectors' sheets (needs a canvas, so not at module load). */
function paintReflectors(): void {
  for (const m of [redReflectorMat, amberReflectorMat]) {
    if (m.map) continue;
    const tint = m.userData.lensTint as LensTint;
    m.map = lensTile((g, s, p) => paintLens(g, 0, 0, s, s, tint, p));
    if (m.emissive.getHex())
      m.emissiveMap = lensTile((g, s, p) => paintLensGlow(g, 0, 0, s, s, p));
  }
}
const tintedLens = (color: number, opacity: number) =>
  new MeshStandardMaterial({
    color,
    metalness: 0,
    roughness: 0.03,
    envMapIntensity: 2,
    transparent: true,
    opacity,
    depthWrite: false,
  });
// A pure red glow: any green or blue in it turns salmon pink under the tone mapping. The amber is never lit.
const redReflectorMat = tintedReflector(RED_LENS, 0xff0400, 0.009);
const amberReflectorMat = tintedReflector(AMBER_LENS);
const redLensMat = tintedLens(0x8a0a14, 0.24);
// Brake lamps: glow off / with the brake pedal down (CarModel.setBrake).
// With the lights on they glow at their night levels (AgX turns a bright red salmon) and get a halo and core.
markBrakeLamp(tailMat, 3, { idle: 0.3, on: 0.65 });
markBrakeLamp(redReflectorMat, 1.1, { idle: 0.3, on: 0.75 });
markBrakeLamp(redLensMat, 2.7, { idle: 0.2, on: 0.5 });
const amberLensMat = tintedLens(0xd88214, 0.24);
const discMat = new MeshStandardMaterial({
  color: 0x5a5d61,
  roughness: 0.6,
  metalness: 0.45,
});
const caliperMat = new MeshStandardMaterial({
  color: 0xc81e1e,
  roughness: 0.45,
  metalness: 0.3,
});
/**
 * Rim paint. `vertexColors` = a rim whose GLB carries its own colours (two-tone, `COLOR_0`): they show as they are, and
 * the material is double-sided because such a rim is a thin dished shell that is also seen from inside. `satin` = the
 * duller `rim.finish`, `painted` = plain paint, no metal.
 */
export function createRimMaterial(
  color: ColorRepresentation,
  vertexColors = false,
  satin = false,
  painted = false,
): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: vertexColors ? 0xffffff : color,
    metalness: painted ? 0.05 : satin ? 0.4 : 0.75,
    roughness: painted ? 0.42 : satin ? 0.65 : 0.32,
    envMapIntensity: painted ? 0.8 : satin ? 0.5 : 1,
    vertexColors,
    // Both sides: many rim models have one-sided barrels / spoke shells that vanish from behind (see-through rims).
    side: DoubleSide,
  });
}

const suspensionMat = new MeshStandardMaterial({
  color: 0xffffff,
  roughness: 0.55,
  metalness: 0.5,
});
const uprightMat = new MeshStandardMaterial({
  color: 0x2c2f33,
  roughness: 0.5,
  metalness: 0.6,
});
/** Link instances per wheel: 2 lower + 2 upper wishbone legs + 1 damper (last, coloured). */
const LINKS = 5;
let meshMat: MeshStandardMaterial | undefined;

/** Black grille mesh (diamond holes); UVs of mesh parts are in metres. */
function getMeshMaterial(): MeshStandardMaterial {
  if (meshMat) return meshMat;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#3a3d42';
  ctx.fillRect(0, 0, 32, 32);
  ctx.fillStyle = '#050505';
  ctx.beginPath();
  ctx.moveTo(16, 3);
  ctx.lineTo(29, 16);
  ctx.lineTo(16, 29);
  ctx.lineTo(3, 16);
  ctx.closePath();
  ctx.fill();
  const tex = new CanvasTexture(c);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(36, 36);
  tex.anisotropy = 4;
  meshMat = new MeshStandardMaterial({
    map: tex,
    roughness: 0.7,
    metalness: 0.4,
    side: DoubleSide,
    ...decal,
  });
  return meshMat;
}

/** Amber lens parts (`partMaterial` names) next to a red lamp: the red halo is cut over them (`LampHalos` `covers`). */
const AMBER_LENSES = new Set(['amber', 'amberweave', 'koralamber']);
/** Extra emissive intensity of a tail lamp with the lights on (night), up to its full brake glow. */
const TAIL_NIGHT_GLOW = 1;
/**
 * Tail lamps by day with the lights on (rain / fog, `setLamps` `day`): the running light glows at the lamp's own brake
 * level (`on`, tuned for a clear day) and the brake pedal takes it `TAIL_DAY_BRAKE` times higher, so both read as lit
 * bulbs against a bright sky and the brake stands out.
 */
const TAIL_DAY_GLOW = 1;
const TAIL_DAY_BRAKE = 1.8;
/**
 * Day brake level cap: a red pushed past it turns salmon / orange under AgX; a brighter lamp scales running + brake down
 * alike. A lamp with a glow map (darker than its plain emissive) counts at `TAIL_DAY_MAP` of its level.
 */
const TAIL_DAY_MAX = 1.1;
const TAIL_DAY_MAP = 0.6;
/** A lamp whose running light is its hot spots alone (`idleGlow` map, a small lit area) drives them this much harder by day. */
const DAY_SPOT = 1.8;
const _dayRed = new Color();
/**
 * By day the glow's green / blue are scaled by this: a white-emissive lamp sheet pushed bright would turn salmon under
 * the tone mapping (AgX desaturates bright reds); a real red lens stays deep red.
 */
const TAIL_DAY_RED = 0.2;
/** Halo strength round the red tail lamps (`LampHalos`): running light at night, brake pedal at night / by day (rain / fog). */
const HALO_IDLE = 0.045;
const HALO_BRAKE_NIGHT = 0.15;
const HALO_IDLE_DAY = 0.08;
const HALO_BRAKE_DAY = 0.24;
/** Halo strength round the head lamps with the lights fully on (night). */
const HALO_HEAD = 1.1;
/** The tail glow's tightness by day (`LampHalos.setSharp`). */
const HALO_SHARP_DAY = 2;
/** Share of the headlamp glare by day (lights on in rain / fog). */
const HEAD_DAY_GLARE = 0.5;
/** How far (m) a chrome piece's centre may sit outside the profile's lamp box and still be a head lamp bowl (`gltf.headBowls`). */
const BOWL_SLACK = 0.03;
/** A piece is a listed bulb (`gltf.headBulbs`) when its centre is this close (m) and it is no bigger than `BULB_SIZE`. */
const BULB_NEAR = 0.025;
/** How far (m) a lit reflector bowl's glow spreads from its bulbs (`bulbScatter`). */
const SCATTER_RADIUS = 0.07;
/** A lit lamp part's added bulb glow (`gltf.headScatter`), as a share of its own full glow. */
const SCATTER_ADD = 0.12;
const BULB_SIZE = 0.105;
/** A head lamp sheet piece whose centre is this far (m) behind the lamps' front is a side repeater / mirror lamp (`splitHeadExtras`). */
const EXTRA_BEHIND = 0.4;
/** A head lamp sheet piece wholly this far (m) below the main lamp is a fog lamp (`splitHeadExtras`). */
const EXTRA_BELOW = 0.02;
/** Halo colour of a car without its own `headlights` def (`DEFAULT_HEADLIGHTS` in game/headlights.ts). */
const HEAD_HALO_COLOR = 0xfff1cf;

/** Where a car's head lamps are, in car-root space: x = half their spacing, y = their height, z = their front face. */
export interface HeadlampMount {
  x: number;
  y: number;
  z: number;
  /** One lamp's lit face as a disc of the same area, m radius (head lamps; `Headlights.sync`). */
  lens?: number;
  /** Head lamps: the lit units on the +x side (mirrored), each lighting the road through its own lens (`Headlights.sync`). */
  units?: LampUnit[];
}
/** Halo of a reversing lens (`LampHalos` `reverse`) by day and at night. */
const HALO_REVERSE_DAY = 0.1;
const HALO_REVERSE_NIGHT = 0.2;
/** White glow of a red lamp piece in reverse gear (`gltf.bootLamps`, `centreReverse`): it shines through the red cover over it. */
const BOOT_REVERSE = 8;
/** Livery brightness (linear) inside a recess (CarModel.recessMaterial). */
const RECESS_SHADE = 0.12;

/** Imported-model parts that never cast a shadow (hidden by the body's own shadow or too small to show). */
const NO_SHADOW_PARTS = new Set([
  'cabin',
  'interior',
  'interiorgrey',
  'leather',
  'cage',
  'cagedark',
  'glass',
  'gap',
  'lamphousing',
  'headled',
  'tailled',
  'tailbowl',
  'brakebowl',
  'tailred',
  'tailgloss',
  'lampfilter',
  'lampflutes',
  'prismshade',
  'prismglass',
  'lampgloss',
  'runningled',
  'brakeled',
  'redhousing',
  'brakestrip',
  'brakestripred',
  'reverselamp',
  'clearribs',
  'reverseribs',
  'runningribs',
  'lampclear',
  'lampred',
  'lenscover',
  'redcover',
  'brakecover',
  'brakered',
  'headlight',
  'tailc',
  'headchrome',
  'headbowl',
  'fogbowl',
  'headbulb',
  'lensclear',
  'amber',
  'amberdeep',
  'reflector',
  'tailweave',
  'lensweave',
  'amberweave',
  'clearweave',
  'smokedred',
]);

/** How far a wheel drops below its standing height when the car is on stands (m). */
const STAND_DROOP = 0.07;

export class CarModel {
  readonly root = new Group();
  readonly body = new Group();
  readonly livery: LiveryInfo;
  /** What the crew in the seats wears with that livery (game/car-crew.ts). */
  readonly crewLivery: CrewLivery;
  readonly debug = new Group();
  /** Resolves true when an imported glTF body replaced the procedural one. */
  readonly imported: Promise<boolean>;
  /** Resolves once the imported body / wheel model (if any) are in and the car is shown. */
  readonly ready: Promise<void> = Promise.resolve();
  private disposed = false;
  /** Painted body surfaces (body space) the door plates are projected onto; resolves after an import. */
  private paintTargets: Promise<BadgeTarget[]>;
  private dirtyBody = false;
  private badgeMeshes: Mesh[] = [];
  private badgeKey = '';
  private importedPaint: BadgeTarget[] = [];
  private owned: (Material | Texture | BufferGeometry)[] = [];
  /** This car's own copies of its brake-lamp materials (collected on the first setBrake / after the import). */
  private brakeLamps?: MeshStandardMaterial[];
  private headLamps: MeshStandardMaterial[] = [];
  private dusty: DustyTyre | null = null;
  /** This car's own see-through glass (a car with `model.glass`). */
  /** The see-through windows' materials, once the model has loaded (`setGlassDepth`). */
  private windows: Material[] = [];
  private glassDepth = true;
  /** Tyre level shares in use (tyre-lod.ts; full detail until `setTyreLod`). */
  private lod: TyreLodShares = FULL_TYRE;
  private tyreDust = { level: 0, color: new Color(0xb7a58a) };
  /** Glow round the red tail lamps (`collectLamps`), lit by `setBrake`. */
  private halos?: LampHalos;
  private reverseHalos?: LampHalos;
  /** The white reversing lens stays lit with the brake down (a lamp with a `reverseBrake` map). */
  private whiteUnderBrake = false;
  /** Reversing lamps behind red glass (`src:reverse:` parts): drawn before the glass while dark, after it while lit. */
  private glassReverse: Mesh[] = [];
  /** Meshes with a white reversing light that glows (`reverseHalo`). */
  private whiteLamps: Mesh[] = [];
  private haloBuild = 0;
  /** Glow round the head lamps (`collectLamps`), lit by `setLamps`. */
  private headHalos?: LampHalos;
  /** The glare of the fog lamps (`userData.fogLamp`): not in `headHalos`, whose lamps throw the beam. */
  private fogHalos?: LampHalos;
  private headBuild = 0;
  /** The modelled head lamps' position (once they are known), see `onHeadlamps`. */
  headlampMount: HeadlampMount | null = null;
  /** The imported model's own wipers once loaded (cars/shared/wipers.ts), and where they sweep (for the glass's dust). */
  private wipers: Wiper[] = [];
  wiperSweeps: Matrix4[] = [];
  private wiperAt = 0;
  private headlampListeners: ((m: HeadlampMount) => void)[] = [];
  /** The modelled tail lamps' position (z = their rearmost face), see `onTaillamps`. */
  taillampMount: HeadlampMount | null = null;
  private taillampListeners: ((m: HeadlampMount) => void)[] = [];
  /** Lights on (night): headlamps glow, tail lamps keep a steady glow under the brake light. */
  /** 0..1 lights level (`setLamps`). */
  private lampsOn = 0;
  /** Lights on by day (rain / fog): the tail lamps glow brighter than their night running light. */
  private lampsDay = false;
  private brakeLevel = 0;
  private reversing = false;
  /** Fitted compound (null = plain tyre). */
  private tyre: TyreId | null;
  /**
   * Instanced wheel meshes: one group for all four wheels, or one per axle on cars with their own rear sizes
   * (`physics.tyres.rear`). Geometries are owned here and replaced by `refreshWheels`.
   */
  private wheelGroups: WheelGroup[];
  /** Rims of the car's wheel GLBs in unit space once loaded (STL wheels), by file. */
  private stlRims = new Map<string, BufferGeometry>();
  private rimMat: MeshStandardMaterial;
  /** The livery's own wheel colour. */
  private liveryRim?: string;
  /** Rim material for a wheel GLB with its own vertex colours (two-tone rims): white, the colours come from the mesh. */
  private rimColoredMat?: MeshStandardMaterial;
  private calMat: MeshStandardMaterial;
  /** Caliper and disc as one draw (`brakes`), null = one each. */
  private brakeMat: MeshStandardMaterial | null = null;
  /** Ride height last set by `setRideHeight` (showroom pose; null = the vehicle drives the wheels). */
  private ride: number | null = null;
  /** On axle stands (`setStands`): how far the body is raised, and how far the wheels are slid off their hubs (m). */
  private standLift = 0;
  private wheelOut = 0;
  /** Optional suspension detail (model.suspension): hub uprights follow the wheel, links join them to the body. */
  private uprights?: InstancedMesh;
  private links?: InstancedMesh;
  private corners?: CornerSuspension;
  private hubQ = [
    new Quaternion(),
    new Quaternion(),
    new Quaternion(),
    new Quaternion(),
  ];
  private tmpA = new Vector3();
  private tmpB = new Vector3();
  private tmpC = new Vector3();
  private tmpD = new Vector3();
  private tmpE = new Vector3();
  private m = new Matrix4();
  private q = new Quaternion();
  private flip = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    Math.PI,
  );
  private tmpQ = new Quaternion();
  private tmpQ2 = new Quaternion();
  private rodScale = new Vector3(1, 1, 1);
  private one = new Vector3(1, 1, 1);
  readonly wheelPos: Vector3[];
  readonly wheelSteer = [0, 0, 0, 0];
  readonly wheelSpin = [0, 0, 0, 0];
  /** How fast each wheel turns (rad/s), from the vehicle: the motion blur's share of a turn per frame. */
  readonly wheelOmega = [0, 0, 0, 0];
  /**
   * Motion blur (engine/motion-blur.ts): the meshes that turn with the wheels, and each wheel's centre, axle (this
   * model's own space) and turn this frame (`setWheelTurn`).
   */
  readonly motionSpin: MotionSpin = {
    meshes: [] as Object3D[],
    wheels: [0, 1, 2, 3].map((): MotionWheel => ({
      centre: new Vector3(),
      axis: new Vector3(1, 0, 0),
      turn: 0,
    })),
  };
  /**
   * How far the steering wheel is turned (rad, about its column toward the dash: + = clockwise to the driver, a right
   * turn), set from the front wheels by `syncWheels`. The crew's hands follow it (game/car-crew.ts).
   */
  steeringAngle = 0;
  private steering?: {
    pivot: Object3D;
    base: Matrix4;
    at: Vector3;
    axis: Vector3;
  };

  constructor(
    readonly def: CarDef,
    opts: CarModelOptions = {},
  ) {
    const p = def.physics;
    this.root.name = `car ${def.id}`;
    this.body.position.y = -p.comHeight;
    this.root.add(this.body);

    const info = liveryInfo(def, opts.livery ?? 0);
    this.livery = info;
    this.crewLivery = crewLivery(def, info);
    const satin = def.model.paintFinish === 'satin';
    const plainMat = new MeshPhysicalMaterial({
      color: new Color(info.base),
      metalness: satin ? 0.1 : 0.25,
      roughness: satin ? 0.62 : 0.42,
      clearcoat: satin ? 0.25 : 1,
      clearcoatRoughness: satin ? 0.45 : 0.1,
    });
    plainMat.userData.carPaint = true;
    const carGlass = def.model.glass
      ? new MeshStandardMaterial({
          color: def.model.glass.color,
          metalness: 0.3,
          roughness: 0.04,
          envMapIntensity: 1.8,
          transparent: true,
          opacity: def.model.glass.opacity,
          depthWrite: true, // see glassMat
          ...decal,
        })
      : glassMat;
    carGlass.userData.carGlass = true;
    if (carGlass !== glassMat) this.owned.push(carGlass);
    const rimMat = createRimMaterial(
      def.model.rim.color,
      false,
      def.model.rim.finish === 'satin',
      def.model.rim.finish === 'painted',
    );
    // The car's `liveryParts` in a livery with a colour of their own.
    const partsMat = info.parts ? plainMat.clone() : plainMat;
    if (info.parts) partsMat.color.set(info.parts);
    this.owned.push(plainMat, partsMat, rimMat);
    this.rimMat = rimMat;

    const addParts = (g: CarPartGeometry) => [
      this.addMesh(g.plain, plainMat),
      this.named(this.addMesh(g.trim, trimMat), 'trim'),
      this.addMesh(g.carbon, carbonMat),
      this.addMesh(g.mesh, getMeshMaterial()),
      this.addMesh(g.glass, carGlass),
      this.addMesh(g.lights, lightMat),
      this.addMesh(g.tail, tailMat),
      this.addMesh(g.amber, amberMat),
      this.addMesh(g.interior, interiorMat, false),
      this.addMesh(g.cage, cageMat),
      this.addMesh(g.lining, liningMat, false),
      ...(g.chrome ? [this.addMesh(g.chrome, chromeMat)] : []),
      ...(g.headReflector
        ? [this.addMesh(g.headReflector, partMaterial('headchrome')!)]
        : []),
      ...(g.lens ? [this.addMesh(g.lens, lensMat, false)] : []),
      ...(g.redReflector
        ? [this.addMesh(g.redReflector, redReflectorMat)]
        : []),
      ...(g.amberReflector
        ? [this.addMesh(g.amberReflector, amberReflectorMat)]
        : []),
      ...(g.reverseLens
        ? [this.addMesh(g.reverseLens, partMaterial('reverselamp')!)]
        : []),
      ...(g.redLens ? [this.addMesh(g.redLens, redLensMat, false)] : []),
      ...(g.amberLens ? [this.addMesh(g.amberLens, amberLensMat, false)] : []),
    ];
    const custom = def.model.custom;
    if (custom) paintReflectors();
    let procedural: Mesh[];
    let proceduralPaint: Mesh[];
    if (custom) {
      // Hand-built body: its own painted shell (atlas texture) + parts.
      const built = custom.build(def);
      procedural = [
        this.addMesh(
          built.paint,
          this.atlasMaterial(
            custom.atlas,
            info,
            info.finish ?? def.model.paintFinish ?? 'gloss',
          ),
        ),
        ...addParts(built.parts),
      ];
      proceduralPaint = procedural.slice(0, 1);
    } else {
      // Side outline extruded to the body width (the GLB's stand-in if it fails to load), in the GLB's livery when
      // the atlas has a layout, else flat paint.
      const profile = def.model.profile;
      if (!profile)
        throw new Error(`[car] ${def.id}: needs model.custom or model.profile`);
      const atlas = def.model.gltf?.atlas;
      const parts = buildProfileParts(profile, atlas?.layout);
      procedural = [
        this.addMesh(
          parts.body,
          atlas?.layout
            ? this.atlasMaterial(
                atlas,
                info,
                info.finish ?? (def.model.gltf?.matte ? 'matte' : 'gloss'),
              )
            : plainMat,
        ),
        this.addMesh(parts.glass, solidGlassMat),
        this.addMesh(parts.head, lightMat),
        this.addMesh(parts.tail, tailMat),
      ];
      proceduralPaint = procedural.slice(0, 1);
    }
    const meshTargets = (meshes: Mesh[]): BadgeTarget[] =>
      meshes.map((m) => ({ geometry: m.geometry, matrix: m.matrix.clone() }));
    // Imported model (if present) replaces the procedural body once loaded. The procedural body is
    // only a fallback for a failed load: never show it while the real model is downloading.
    const willImport = hasImportedModel(def) && !opts.fallback;
    // A hand-built cockpit's steering wheel turns with the steering too.
    const ownCockpit = def.model.glass ? def.model.cockpit : undefined;
    if (custom && ownCockpit && !willImport) {
      this.body.updateWorldMatrix(true, false);
      const toBody = this.body.matrixWorld.clone().invert();
      const wheel = cutWheel(
        procedural.filter((m) => m.visible),
        ownCockpit,
        toBody,
      );
      this.steeringPivot(this.body, wheel, ownCockpit);
    }
    // A hand-built body's own wipers.
    if (custom && def.model.wipers && !willImport) {
      this.wipers = cutWipers(this.body, def.model.wipers);
      this.wiperSweeps = def.model.wipers.arms.map(wiperSweep);
    }
    if (willImport) for (const m of procedural) m.visible = false;
    else castSolid(this.body, opts.shadowCell);
    this.imported = willImport
      ? loadImportedCar(def)
          .then((obj) => {
            if (this.disposed) return false;
            const atlas = def.model.gltf?.atlas;
            const matte = def.model.gltf?.matte;
            const painted: Mesh[] = [];
            const ownLook = info.design === 'own' || info.design === 'team';
            if (atlas) {
              const mat = this.atlasMaterial(
                atlas,
                info,
                info.finish ??
                  (matte
                    ? 'matte'
                    : def.model.gltf?.metallic
                      ? 'metallic'
                      : 'gloss'),
              );
              // The livery goes on the body; named parts (glass, trim, lamps...) keep
              // their own materials, so the paint can never bleed onto them.
              let recess: MeshStandardMaterial | undefined;
              obj.traverse((o) => {
                const mesh = o as Mesh;
                if (!mesh.isMesh) return;
                const name = (mesh.material as Material).name;
                const part =
                  name === 'recess'
                    ? (recess ??= this.recessMaterial(
                        mat,
                        mesh.geometry.hasAttribute('color'),
                      ))
                    : !ownLook && def.model.gltf?.liveryParts?.includes(name)
                      ? partsMat
                      : partMaterial(name);
                // A car with its own glass tint (and a modelled cockpit) gets see-through windows.
                mesh.userData.partName = name;
                mesh.material =
                  name === 'glass' && def.model.glass
                    ? carGlass
                    : (part ?? mat);
                // The cockpit sits inside the body's shadow and glass / lamps are far below one shadow texel:
                // casting them only costs shadow-pass triangles.
                if (
                  NO_SHADOW_PARTS.has(name.replace(/:2s$/, '')) ||
                  name.startsWith('src:int:')
                )
                  mesh.castShadow = false;
                if (!part && mesh.visible) painted.push(mesh);
              });
            } else {
              obj.traverse((o) => {
                if ((o as Mesh).isMesh && o.visible) painted.push(o as Mesh);
              });
            }
            for (const r of def.model.gltf?.recolor ?? []) {
              if (r.design && r.design !== info.design) continue;
              const paintMat = new MeshPhysicalMaterial({
                color: new Color(ownLook || r.design ? r.color : info.base),
                metalness: 0.25,
                roughness: 0.42,
                clearcoat: 1,
                clearcoatRoughness: 0.1,
              });
              paintMat.userData.carPaint = true;
              this.owned.push(paintMat);
              const from: Mesh[] = [];
              obj.traverse((o) => {
                const m = o as Mesh;
                if (m.isMesh && (m.material as Material).name === r.part)
                  from.push(m);
              });
              for (const m of from) {
                const piece = splitRecolor(m, r);
                if (piece) piece.material = paintMat;
              }
            }
            // The steering wheel within the driver's reach, on its column (cockpit.wheel.pull / column).
            const cockpit = def.model.glass ? def.model.cockpit : undefined;
            if (cockpit) fitSeats(obj, cockpit);
            const fit = cockpit && fitWheel(obj, cockpit);
            if (fit) this.steeringPivot(obj, fit.wheel, cockpit);
            // The model's own wipers, on their spindles.
            const wipers = def.model.wipers;
            if (wipers) {
              this.wipers = cutWipers(obj, wipers, obj.matrix);
              for (const w of this.wipers) this.owned.push(...w.built);
              this.wiperSweeps = wipers.arms.map(wiperSweep);
              turnWipers(this.wipers, this.wiperAt);
            }
            const column = fit?.column;
            if (column) {
              const len = column.from.distanceTo(column.to);
              const tube = new CylinderGeometry(0.021, 0.026, len, 14, 1);
              this.owned.push(tube);
              const m = new Mesh(tube, interiorMat);
              m.name = 'steering column';
              m.castShadow = false;
              m.position.lerpVectors(column.from, column.to, 0.5);
              m.quaternion.setFromUnitVectors(
                new Vector3(0, 1, 0),
                column.to.clone().sub(column.from).normalize(),
              );
              m.updateMatrixWorld();
              obj.attach(m);
            }
            // Plate targets in body space (obj has no parent yet, so matrixWorld = obj -> body).
            obj.updateMatrixWorld(true);
            // Parts the plate is stuck over as well (a side moulding across the door, `doorBadge.over`).
            const over = def.model.doorBadge.over ?? [];
            if (over.length)
              obj.traverse((o) => {
                const m = o as Mesh;
                if (m.isMesh && over.includes(m.userData.partName as string))
                  painted.push(m);
              });
            this.importedPaint = painted.map((m) => ({
              geometry: m.geometry,
              matrix: m.matrixWorld.clone(),
            }));
            castSolid(obj, opts.shadowCell);
            this.body.add(obj);
            this.brakeLamps = undefined;
            this.setBrake(Math.max(0, this.brakeLevel), this.reversing); // keep the lamp state set before the import landed
            // (after the lamps took their pieces)
            this.owned.push(...joinPlainParts(obj));
            for (const o of [this.steering, ...(this.wipers ?? [])])
              if (o) this.owned.push(...joinPlainParts(o.pivot));
            for (const m of procedural) m.visible = false;
            return true;
          })
          .catch((e) => {
            console.warn(
              `[car] ${def.id}: imported model failed, using the fallback body`,
              e,
            );
            for (const m of procedural)
              m.visible = m.geometry.getAttribute('position').count > 0;
            return false;
          })
      : Promise.resolve(false);
    this.paintTargets = this.imported.then((ok) =>
      ok ? this.importedPaint : meshTargets(proceduralPaint),
    );
    if (opts.badge) this.setBadge(opts.badge);

    // Wheels: tyre (size + tread per compound) + rim + brakes, see buildWheelSet. A converted STL rim
    // (model.wheelModel) swaps in once loaded; its brake discs are built right away.
    this.tyre = opts.tyre ?? null;
    this.liveryRim = info.rim;
    rimMat.color.set(this.rimColor());
    const wheelModel = wheelModelFor(def.model, this.tyre);
    let wheelsLoaded: Promise<unknown> = Promise.resolve();
    this.calMat = caliperMat;
    const caliper = info.caliper ?? def.model.rim.caliper;
    if (caliper) {
      this.calMat = caliperMat.clone();
      this.calMat.color.set(caliper);
      this.owned.push(this.calMat);
    }
    let hasDiscs = false;
    const axles: Axle[] = p.tyres.rear ? ['front', 'rear'] : ['front'];
    this.wheelGroups = axles.map((axle) => {
      const wheel = buildWheelSet(def, this.tyre, new Map(), axle, true);
      const n = 4 / axles.length;
      const tireLow = wheel.tireLow!;
      const discs = hasWheelModel(wheelModel) && !!wheel.disc;
      if (discs) {
        hasDiscs = true;
        this.joinBrakes(wheel);
      }
      return {
        axle,
        geoms: wheel.disc
          ? [wheel.tire, tireLow, wheel.rim, wheel.caliper, wheel.disc]
          : [wheel.tire, tireLow, wheel.rim, wheel.caliper],
        tire: this.instanced(wheel.tire, this.tyreMaterials(), n),
        tireSharp: this.lowTyre(tireLow, 'sharp', n),
        tireBlur: this.lowTyre(tireLow, 'blur', n),
        rim: this.instanced(
          wheel.rim,
          wheel.rim.hasAttribute('color') ? this.rimColored() : rimMat,
          n,
        ),
        caliper: this.instanced(wheel.caliper, this.brakeMat ?? this.calMat, n),
        disc:
          discs && wheel.disc
            ? this.instanced(wheel.disc, discMat, n)
            : undefined,
      };
    });
    if (hasDiscs) {
      wheelsLoaded = loadRimUnits(def.model).then((units) => {
        if (this.disposed) {
          for (const u of units.values()) u.dispose();
          return;
        }
        this.owned.push(...units.values());
        this.stlRims = units;
        this.refreshWheels();
      });
    }
    if (def.model.suspension) {
      const up = buildSuspensionGeometries(p.wheelRadius, p.wheelWidth);
      this.owned.push(up.upright, up.link);
      this.uprights = this.instanced(up.upright, uprightMat);
      this.links = new InstancedMesh(up.link, suspensionMat, LINKS * 4);
      this.links.castShadow = true;
      this.links.frustumCulled = false;
      const c = new Color();
      const damper =
        typeof def.model.suspension === 'object'
          ? def.model.suspension.damper
          : 0xd4a017;
      for (let i = 0; i < LINKS * 4; i++)
        this.links.setColorAt(i, c.set(i % LINKS === 4 ? damper : 0x303338));
      this.root.add(this.links);
    }
    if (def.model.cornerSuspension) {
      const preset = p.setups![p.setup!];
      this.corners = new CornerSuspension(
        def.model.cornerSuspension,
        p,
        preset,
      );
      this.root.add(this.corners.group);
    }
    const restY = p.wheelRadius - p.comHeight;
    this.wheelPos = [
      new Vector3(p.front.track / 2, restY, p.front.z),
      new Vector3(-p.front.track / 2, restY, p.front.z),
      new Vector3(p.rear.track / 2, restY, p.rear.z),
      new Vector3(-p.rear.track / 2, restY, p.rear.z),
    ];
    this.syncWheels();

    // Show the car in one piece: while the imported body / wheel model download, hide the
    // wheels, brakes and suspension too, so they never float on their own in the scene.
    if (willImport || hasWheelModel(wheelModel)) {
      const parts = [...this.root.children];
      for (const o of parts) o.visible = false;
      this.ready = Promise.allSettled([this.imported, wheelsLoaded]).then(
        () => {
          if (this.disposed) return;
          for (const o of parts) o.visible = true;
          // Only the tyre level(s) in use.
          this.applyTyreLod();
        },
      );
    }

    this.debug.visible = false;
    this.root.add(this.debug);
    this.buildDebug();
    // Paint, glass and chrome reflect at their own envMapIntensity (engine/world-shading.ts `carEnv`).
    const flag = () =>
      this.root.traverse((o) => {
        const m = (o as Mesh).material;
        if (!m) return;
        for (const x of Array.isArray(m) ? m : [m]) {
          carEnv(x);
          if (x.transparent && isGlass(x) && !this.windows.includes(x)) {
            this.windows.push(x);
            x.depthWrite = this.glassDepth;
          }
        }
      });
    flag();
    void this.ready.then(flag);
  }

  /**
   * Rally door plates on both front doors (car number + rally name) and the livery's bonnet number; undefined removes them.
   * Built once the body is final (after an imported model loads).
   */
  setBadge(badge: RallyBadge | undefined): void {
    const key = badge ? `${badge.number}|${badge.rally}` : '';
    if (key === this.badgeKey) return;
    this.badgeKey = key;
    this.clearBadge();
    if (!badge) return;
    void this.paintTargets.then((targets) => {
      if (this.disposed || this.badgeKey !== key) return;
      this.clearBadge();
      const add = (
        mat: MeshStandardMaterial,
        geometries: BufferGeometry[],
        name: string,
        order = 0,
      ) => {
        carEnv(mat);
        const some = geometries.filter((g) => {
          const drawn = !!g.getAttribute('position')?.count;
          if (!drawn) g.dispose();
          return drawn;
        });
        if (!some.length) {
          mat.map?.dispose();
          mat.dispose();
          return;
        }
        // (both doors' plates are one draw)
        const mesh = new Mesh(some[0], mat);
        if (some.length > 1) {
          mesh.geometry = mergeGeometries(some)!;
          for (const g of some) g.dispose();
        }
        mesh.receiveShadow = true;
        mesh.name = name;
        mesh.renderOrder = order;
        this.body.add(mesh);
        this.badgeMeshes.push(mesh);
      };
      add(
        badgeMaterial(badge),
        ([1, -1] as const).map((s) => buildBadgeGeometry(targets, this.def, s)),
        'rally badge',
      );
      const bonnet = this.livery.bonnetNumber;
      if (bonnet) {
        const mat = bonnetNumberMaterial(
          bonnet,
          badge.number,
          this.livery.finish === 'matte',
        );
        if (this.dirtyBody) dirtyCar(mat); // see-through, so `setDirtyBody` leaves it out
        const g = buildBonnetNumberGeometry(targets, bonnet);
        // Before the windscreen it is seen through.
        add(mat, [g], 'bonnet number', -1);
      }
    });
  }

  private clearBadge(): void {
    for (const m of this.badgeMeshes) {
      const mat = m.material as MeshStandardMaterial;
      m.removeFromParent();
      m.geometry.dispose();
      mat.map?.dispose();
      mat.dispose();
    }
    this.badgeMeshes = [];
  }

  /** Paint material with the livery painted at runtime onto atlas UVs (imported / custom bodies). */
  private atlasMaterial(
    atlas: CarAtlas,
    info: LiveryInfo,
    finish: PaintFinish,
  ): MeshPhysicalMaterial {
    const matte = finish === 'matte';
    const canvas = document.createElement('canvas');
    canvas.width = atlas.width;
    canvas.height = atlas.height;
    atlas.paint(canvas.getContext('2d')!, info);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.flipY = false; // glTF UV convention
    map.anisotropy = 8;
    const mat = new MeshPhysicalMaterial({
      map,
      ...paintParams(finish, info.flip),
    });
    mat.userData.carPaint = true; // wears on a stage (engine/world-shading.ts `dirtyCar`)
    mat.userData.beads = finish === 'candy' || finish === 'pearl'; // its clear coat is thin, but the rain beads on it like on any glossy paint
    if (atlas.matteRect && !matte) {
      // Matte patch (wheel arches): rough + no clearcoat where the atlas says so.
      const [rx, ry, rw, rh] = atlas.matteRect;
      const maskTex = (body: number, patch: number) => {
        const c = document.createElement('canvas');
        c.width = atlas.width;
        c.height = atlas.height;
        const g = c.getContext('2d')!;
        g.fillStyle = `rgb(${body},${body},${body})`;
        g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = `rgb(${patch},${patch},${patch})`;
        g.fillRect(rx, ry, rw, rh);
        const t = new CanvasTexture(c);
        t.flipY = false;
        return t;
      };
      const bodyRoughness = mat.roughness;
      mat.roughness = 1;
      mat.roughnessMap = maskTex(Math.round(bodyRoughness * 255), 255);
      mat.clearcoatMap = maskTex(255, 0);
      this.owned.push(mat.roughnessMap, mat.clearcoatMap);
    }
    this.owned.push(map, mat);
    return mat;
  }

  /**
   * GLB material 'recess': the livery in shadow, for a deep slot / tunnel in the body (GT2 rear fender slot). The
   * lighting has no ambient occlusion, so a recess in the plain livery is lit like the outer skin; this one is darker,
   * matt and barely reflects the sky. With `shaded` the mesh says itself how dark each point is (COLOR_0): the gaps
   * between body panels, from full paint at the rounded edge to nearly none at the bottom (`glb-cut-gaps.mjs`).
   */
  private recessMaterial(
    livery: MeshPhysicalMaterial,
    shaded = false,
  ): MeshStandardMaterial {
    const m = new MeshPhysicalMaterial({
      map: livery.map,
      metalness: 0,
      roughness: 0.85,
      envMapIntensity: 0.3,
    });
    if (shaded) {
      m.vertexColors = true;
      m.color.setScalar(1 - livery.metalness);
      m.envMapIntensity = livery.envMapIntensity;
      m.specularIntensity = 0; // the shade does not dim reflections: the sky would show at the bottom
      // Light bounces between the walls: a white car's gap is grey inside, a dark car's nearly black.
      m.onBeforeCompile = (shader, renderer) => {
        Material.prototype.onBeforeCompile.call(m, shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          'diffuseColor.rgb *= vColor.rgb / (1.0 - (1.0 - vColor.rgb) * diffuseColor.rgb);',
        );
      };
      gpuMaterial(m, 'panel gap');
    } else m.color.setScalar(RECESS_SHADE);
    m.name = 'recess';
    this.owned.push(m);
    return m;
  }

  /** `mesh` under a part's name (as an imported model's parts are named: `model.wipers.parts` finds them). */
  private named(mesh: Mesh, name: string): Mesh {
    mesh.userData.partName = name;
    return mesh;
  }

  private addMesh(
    g: BufferGeometry,
    mat: Material | Material[],
    castShadow = true,
  ): Mesh {
    const mesh = new Mesh(g, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.visible = g.getAttribute('position').count > 0;
    this.body.add(mesh);
    this.owned.push(g);
    return mesh;
  }

  /** A low-poly tyre level (tyre-lod.ts), hidden until `setTyreLod` shows it. */
  private lowTyre(
    g: BufferGeometry,
    level: 'sharp' | 'blur',
    count: number,
  ): InstancedMesh {
    const im = this.instanced(g, this.lowTyreMaterials(level), count);
    im.visible = false;
    return im;
  }

  private lowTyreMaterials(level: 'sharp' | 'blur'): Material | Material[] {
    const d = this.dusty!;
    return d.low ? d.low[level] : d.materials;
  }

  private instanced(
    g: BufferGeometry,
    mat: Material | Material[],
    count = 4,
  ): InstancedMesh {
    const im = new InstancedMesh(g, mat, count);
    im.castShadow = true;
    im.receiveShadow = true;
    im.frustumCulled = false;
    this.root.add(im);
    return im;
  }

  private buildDebug(): void {
    const p = this.def.physics;
    const mat = new MeshBasicMaterial({ color: 0x00ffaa, wireframe: true });
    this.owned.push(mat);
    for (const [x, y, z, r] of p.hull ?? autoHull(p)) {
      const s = new Mesh(new SphereGeometry(r, 10, 6), mat);
      s.position.set(x, y, z);
      this.debug.add(s);
      this.owned.push(s.geometry);
    }
    const axes = new AxesHelper(0.8);
    this.debug.add(axes);
    this.owned.push(axes.geometry, axes.material as Material);
  }

  /**
   * The steering wheel's pieces (`wheel`, cut out of the cockpit model) onto a pivot in `parent` that turns about the
   * column with the steering (`syncWheels`). `parent`: the car body, or the imported model the pieces were cut from
   * (its own matrix places it in the body).
   */
  private steeringPivot(parent: Object3D, wheel: Mesh[], cp: Cockpit): void {
    if (!wheel.length) return;
    parent.updateMatrixWorld(true);
    const pivot = new Object3D();
    pivot.name = 'steering wheel';
    pivot.userData.moves = true;
    pivot.matrixAutoUpdate = false;
    // The pivot's own frame is the car body's: undo whatever places `parent` in it.
    const base =
      parent === this.body ? new Matrix4() : parent.matrix.clone().invert();
    pivot.matrix.copy(base);
    parent.add(pivot);
    pivot.updateMatrixWorld(true);
    for (const m of wheel) pivot.attach(m);
    const c = wheelAt(cp);
    this.steering = {
      pivot,
      base,
      at: c,
      axis: wheelAxis(cp),
    };
    this.syncSteering();
  }

  /** The steering wheel turned to `steeringAngle`. */
  private syncSteering(): void {
    const s = this.steering;
    if (!s) return;
    const m = s.pivot.matrix;
    m.copy(s.base)
      .multiply(this.m.makeTranslation(s.at.x, s.at.y, s.at.z))
      .multiply(this.m.makeRotationAxis(s.axis, this.steeringAngle))
      .multiply(this.m.makeTranslation(-s.at.x, -s.at.y, -s.at.z));
    s.pivot.matrixWorldNeedsUpdate = true;
  }

  // --- runtime ---------------------------------------------------------------------------

  /** Push wheelPos / wheelSteer / wheelSpin into the instanced wheel meshes. */
  syncWheels(): void {
    // The steering wheel: the front wheels' angle as a share of full lock, times the wheel's own lock.
    const p = this.def.physics;
    const lock = ((p.maxSteerDeg * Math.PI) / 180) * (p.front.steer || 1);
    const share = -(this.wheelSteer[0] + this.wheelSteer[1]) / 2 / lock;
    this.steeringAngle = Math.max(-1, Math.min(1, share)) * STEERING_LOCK;
    this.syncSteering();
    for (let i = 0; i < 4; i++) {
      const right = i % 2 === 1;
      this.q.setFromAxisAngle(Y_AXIS, this.wheelSteer[i]);
      if (right) this.q.multiply(this.flip);
      // Wheel i in its group: all four in one, or two per axle (front 0-1, rear 2-3).
      const g =
        this.wheelGroups.length > 1 && i >= 2
          ? this.wheelGroups[1]
          : this.wheelGroups[0];
      const k = this.wheelGroups.length > 1 ? i % 2 : i;
      this.m.compose(this.wheelPos[i], this.q, this.one);
      g.caliper.setMatrixAt(k, this.m);
      g.disc?.setMatrixAt(k, this.m);
      this.uprights?.setMatrixAt(i, this.m);
      this.hubQ[i].copy(this.q);
      if (this.links) this.syncLinks(i);
      this.tmpQ.setFromAxisAngle(
        X_AXIS,
        right ? -this.wheelSpin[i] : this.wheelSpin[i],
      );
      this.tmpQ2.copy(this.q).multiply(this.tmpQ);
      const at = this.wheelOut
        ? this.tmpE
            .copy(this.wheelPos[i])
            .setX(this.wheelPos[i].x + (right ? -1 : 1) * this.wheelOut)
        : this.wheelPos[i];
      this.m.compose(at, this.tmpQ2, this.one);
      g.tire.setMatrixAt(k, this.m);
      g.tireSharp.setMatrixAt(k, this.m);
      g.tireBlur.setMatrixAt(k, this.m);
      g.rim.setMatrixAt(k, this.m);
      const wheel = this.motionSpin.wheels[i];
      wheel.centre.copy(this.wheelPos[i]);
      wheel.axis.copy(X_AXIS).applyQuaternion(this.q);
    }
    const turning = this.motionSpin.meshes as Object3D[];
    turning.length = 0;
    for (const g of this.wheelGroups)
      turning.push(g.tire, g.tireSharp, g.tireBlur, g.rim);
    for (const g of this.wheelGroups)
      for (const im of [
        g.tire,
        g.tireSharp,
        g.tireBlur,
        g.rim,
        g.caliper,
        g.disc,
      ])
        if (im) im.instanceMatrix.needsUpdate = true;
    if (this.uprights) this.uprights.instanceMatrix.needsUpdate = true;
    if (this.links) this.links.instanceMatrix.needsUpdate = true;
    this.corners?.sync(this.wheelPos, this.hubQ);
  }

  /** Wishbones + damper from fixed body points to the (steered, bouncing) upright of wheel i. */
  private syncLinks(i: number): void {
    const p = this.def.physics;
    const sgn = i % 2 === 0 ? 1 : -1; // +x = left
    const hub = this.wheelPos[i];
    const restY = p.wheelRadius - p.comHeight;
    const inner = -p.wheelWidth / 2 + 0.015;
    const jy = p.wheelRadius * 0.36;
    const lower = this.tmpA.set(inner, -jy, 0).applyQuaternion(this.q).add(hub);
    const upper = this.tmpB.set(inner, jy, 0).applyQuaternion(this.q).add(hub);
    const pivot = this.tmpC;
    const links = this.links!;
    let k = i * LINKS;
    const rod = (a: Vector3, b: Vector3, r: number) => {
      const len = a.distanceTo(b) || 1e-4;
      this.tmpQ.setFromUnitVectors(
        Y_AXIS,
        this.tmpD.copy(b).sub(a).divideScalar(len),
      );
      this.m.compose(
        this.tmpE.copy(a).add(b).multiplyScalar(0.5),
        this.tmpQ,
        this.rodScale.set(r, len, r),
      );
      links.setMatrixAt(k++, this.m);
    };
    const x = sgn * (Math.abs(hub.x) * 0.38);
    for (const dz of [0.2, -0.2])
      rod(lower, pivot.set(x, restY - 0.1, hub.z + dz), 0.014);
    for (const dz of [0.17, -0.17])
      rod(upper, pivot.set(x, restY + 0.2, hub.z + dz), 0.011);
    rod(
      lower,
      pivot.set(sgn * Math.abs(hub.x) * 0.66, restY + 0.44, hub.z),
      0.02,
    );
  }

  /** Copy (interpolated) physics state onto the model. alpha = render interpolation factor. */
  updateFromVehicle(v: Vehicle, alpha = 1): void {
    this.root.position.lerpVectors(v.prev.position, v.position, alpha);
    this.root.quaternion.slerpQuaternions(
      v.prev.quaternion,
      v.quaternion,
      alpha,
    );
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      v.wheelLocalPosition(w, this.wheelPos[i]);
      this.wheelSteer[i] = w.steerAngle;
      this.wheelSpin[i] = w.spin;
      this.wheelOmega[i] = w.omega;
    }
    this.syncWheels();
  }

  /** The car has wipers that move (and are heard). */
  get hasWipers(): boolean {
    return this.wipers.length > 0;
  }

  /** The wipers `f` of the way through a wipe (0 parked, see `turnWipers`). */
  setWipers(f: number): void {
    if (f === this.wiperAt) return;
    this.wiperAt = f;
    turnWipers(this.wipers, f);
  }

  /** Motion blur: how far the wheels turn in a frame of `dt` s of driving (0 = they stand, as in a paused replay). */
  setWheelTurn(dt: number): void {
    // The right wheels are the left ones turned round: their own turn runs the other way (syncWheels).
    for (let i = 0; i < 4; i++)
      this.motionSpin.wheels[i].turn =
        (i % 2 === 1 ? -1 : 1) * this.wheelOmega[i] * dt;
  }

  /**
   * Seen from a seat, the windows leave the depth to the world behind them: the rain and the spray outside show through
   * them, and motion blur (engine/motion-blur.ts) reads how far away each pixel is. From outside they write it as
   * always (see `glassMat`).
   */
  setGlassDepth(write: boolean): void {
    if (write === this.glassDepth) return;
    this.glassDepth = write;
    for (const m of this.windows) m.depthWrite = write;
  }

  /**
   * Tyre detail for this frame (tyre-lod.ts): the car's speed (km/h) and the camera's distance from the car's centre
   * (m). Never called = full detail (car viewer, showroom).
   */
  setTyreLod(speedKmh: number, camDist: number): void {
    this.lod = this.dusty?.low ? tyreLodShares(speedKmh, camDist) : FULL_TYRE;
    this.applyTyreLod();
  }

  private applyTyreLod(): void {
    const lod = this.lod;
    this.dusty?.setLod(lod);
    for (const g of this.wheelGroups) {
      g.tire.visible = lod.full > 0;
      g.tireSharp.visible = lod.sharp > 0;
      g.tireBlur.visible = lod.blur > 0;
    }
  }

  triangleCount(): number {
    let n = 0;
    // What is drawn: nothing under a hidden group (a tyre level, the crew's other level of detail), no shadow-only copy.
    const shown = (o: Object3D): boolean => {
      for (let p: Object3D | null = o; p && p !== this.root; p = p.parent)
        if (!p.visible) return false;
      return true;
    };
    this.root.traverse((o) => {
      if (
        o instanceof Mesh &&
        !o.layers.isEnabled(SHADOW_ONLY_LAYER) &&
        shown(o)
      ) {
        const g = o.geometry as BufferGeometry;
        const tris =
          (g.index ? g.index.count : g.getAttribute('position').count) / 3;
        n += o instanceof InstancedMesh ? tris * o.count : tris;
      }
    });
    return n;
  }

  /**
   * Showroom pose at rest: the root sits at the set-up's centre-of-mass height (standard + `ride`, m) and the wheels
   * stay on the ground - so the body rises / sinks over them like the stage car with that suspension preset.
   */
  setRideHeight(ride: number): void {
    const p = this.def.physics;
    this.ride = ride;
    const r = (['front', 'rear'] as const).map((a) =>
      axleRadius(p, this.tyre, a),
    );
    this.root.position.y = p.comHeight + ride + this.tyreLift + this.standLift;
    // Off the ground the wheels hang on their droop.
    const hung = Math.max(0, this.standLift - STAND_DROOP);
    this.wheelPos.forEach(
      (w, i) => (w.y = r[i < 2 ? 0 : 1] + hung - this.root.position.y),
    );
    this.syncWheels();
  }

  /**
   * Showroom only (after `setRideHeight`): raise the body `lift` m as on axle stands, with every tyre and rim slid `out`
   * m off its hub (a wheel being changed).
   */
  setStands(lift: number, out = 0): void {
    this.standLift = lift;
    this.wheelOut = out;
    if (this.ride !== null) this.setRideHeight(this.ride);
  }

  /**
   * How much the fitted tyres lift the car at rest over the reference `wheelRadius` (m, mean of the axles: the small
   * pitch of a staggered car is left out) - poses without physics (showroom, car viewer) add it to the root height.
   */
  get tyreLift(): number {
    const p = this.def.physics;
    return (
      (axleRadius(p, this.tyre, 'front') + axleRadius(p, this.tyre, 'rear')) /
        2 -
      p.wheelRadius
    );
  }

  /** This car's tyre materials for the fitted compound (its own copies: the dust is per car); `fresh` rebuilds them. */
  private tyreMaterials(fresh = false): Material | Material[] {
    if (fresh || !this.dusty) {
      this.dusty?.dispose();
      this.dusty = dustyTyre(
        this.tyre,
        this.def.model.tyreDust ? BAKED_DUST_GAIN : undefined,
      );
      this.dusty.set(this.tyreDust.level, this.tyreDust.color);
    }
    return this.dusty.materials;
  }

  /** Road dust on the tyres (tyre-dust.ts: a few steps over a run), level 0..1, linear colour. */
  setTyreDust(level: number, color: Color): void {
    this.tyreDust.level = level;
    this.tyreDust.color.copy(color);
    this.dusty?.set(level, color);
  }

  /** Fit another compound: new tread, sidewall prints and (when the size differs) rim and tyre size on the same meshes. */
  setTyre(tyre: TyreId | null): void {
    if (tyre === this.tyre) return;
    this.tyre = tyre;
    this.refreshWheels(true);
    if (this.ride !== null) this.setRideHeight(this.ride);
  }

  /** The instanced wheel meshes by part (debug tools: the car viewer's "Wheels" section toggles them). */
  get wheelParts(): {
    tyres: InstancedMesh[];
    rims: InstancedMesh[];
    brakes: InstancedMesh[];
  } {
    const g = this.wheelGroups;
    return {
      tyres: g.map((w) => w.tire),
      rims: g.map((w) => w.rim),
      brakes: g.flatMap((w) => (w.disc ? [w.caliper, w.disc] : [w.caliper])),
    };
  }

  private rimColor(): string {
    return this.liveryRim ?? rimColorFor(this.def.model, this.tyre);
  }

  private rimColored(): MeshStandardMaterial {
    if (!this.rimColoredMat) {
      this.rimColoredMat = createRimMaterial(
        0xffffff,
        true,
        false,
        this.def.model.rim.finish === 'painted',
      );
      this.owned.push(this.rimColoredMat);
    }
    return this.rimColoredMat;
  }

  /** The disc onto the caliper of a wheel set, where the renderer can draw them as one (they turn together: neither spins). */
  private joinBrakes(w: WheelSet): void {
    const parts: Piece[] = [[w.caliper, this.calMat]];
    if (w.disc) parts.push([w.disc, discMat]);
    if (!this.brakeMat) {
      const joined = joinPieces(parts);
      if (!joined) return;
      this.brakeMat = joined.material;
      this.owned.push(joined.material);
      w.caliper = joined.geometry;
    } else w.caliper = joinPieceGeometry(parts);
    for (const [g] of parts) g.dispose();
    w.disc = undefined;
  }

  /**
   * Rebuild tyre / rim / brake geometry for the fitted compound and swap it in (old ones are disposed). `compound`: the
   * compound changed, so the tyre materials are rebuilt too (else they are kept: no program delete / recompile).
   */
  private refreshWheels(compound = false): void {
    this.rimMat.color.set(this.rimColor());
    const tyreMats = this.tyreMaterials(compound);
    this.dusty?.setLod(this.lod);
    for (const g of this.wheelGroups) {
      const w = buildWheelSet(this.def, this.tyre, this.stlRims, g.axle, true);
      if (this.brakeMat) this.joinBrakes(w);
      for (const old of g.geoms) old.dispose();
      g.geoms = [w.tire, w.tireLow!, w.rim, w.caliper];
      g.tire.geometry = w.tire;
      g.tire.material = tyreMats;
      g.tireSharp.geometry = w.tireLow!;
      g.tireSharp.material = this.lowTyreMaterials('sharp');
      g.tireBlur.geometry = w.tireLow!;
      g.tireBlur.material = this.lowTyreMaterials('blur');
      g.rim.geometry = w.rim;
      g.rim.material = w.rim.hasAttribute('color')
        ? this.rimColored()
        : this.rimMat;
      g.caliper.geometry = w.caliper;
      if (g.disc && w.disc) {
        g.disc.geometry = w.disc;
        g.geoms.push(w.disc);
      } else {
        w.disc?.dispose();
        // The old disc was disposed above: draw nothing rather than re-upload it.
        if (g.disc) g.disc.geometry = NO_DISC;
      }
    }
  }

  /** This car's own copies of its lamp materials (shared ones would light every car), then the lamp state as it is now. */
  private collectLamps(): void {
    const own = new Map<Material, MeshStandardMaterial>();
    this.root.updateWorldMatrix(true, true);
    this.splitCentreLamps();
    this.swapLampParts();
    this.splitHeadBulbs();
    this.splitHeadBowls();
    this.splitHeadExtras();
    const redLamps: Mesh[] = [];
    const headMeshes: Mesh[] = [];
    const fogMeshes: Mesh[] = [];
    const amberLenses: Mesh[] = [];
    this.glassReverse = [];
    this.whiteLamps = [];
    this.root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const m = mesh.material as MeshStandardMaterial;
      if (m && !Array.isArray(m) && mesh.visible && AMBER_LENSES.has(m.name))
        amberLenses.push(mesh);
      if (
        !m ||
        Array.isArray(m) ||
        !(m.userData.brakeLamp || m.userData.headLamp)
      )
        return;
      if (m.userData.brakeLamp?.night) {
        redLamps.push(mesh);
      }
      if (m.userData.reverseHalo && mesh.visible) this.whiteLamps.push(mesh);
      // Hidden procedural lamps (the fallback body while the model loads) get no halo.
      if (m.userData.headLamp && mesh.visible)
        (m.userData.fogLamp ? fogMeshes : headMeshes).push(mesh);
      if (m.userData.brakeOwner === this) {
        own.set(m, m);
        return;
      }
      let c = own.get(m);
      if (!c) {
        c = m.clone();
        // clone() drops per-material shader hooks (lampDepth's recessed lamps).
        gpuCopy(c, m);
        c.onBeforeCompile = m.onBeforeCompile;
        c.customProgramCacheKey = m.customProgramCacheKey;
        c.userData = { ...m.userData, brakeOwner: this };
        own.set(m, c);
        this.owned.push(c);
      }
      mesh.material = c;
      if (m.name.startsWith('src:reverse:')) this.glassReverse.push(mesh);
    });
    const all = [...new Set(own.values())];
    this.brakeLamps = all.filter((m) => m.userData.brakeLamp);
    this.headLamps = all.filter((m) => m.userData.headLamp);
    // A lamp lit by its bulb (`haloFrom`) glows where it is lit, not over the hidden stand-in lamp's whole box too.
    const bulbLit = redLamps.some(
      (m) => m.visible && (m.material as Material).userData.haloFrom,
    );
    this.addHalos(
      bulbLit ? redLamps.filter((m) => m.visible) : redLamps,
      amberLenses,
      bulbLit ? redLamps.filter((m) => !m.visible) : [],
    );
    this.addHeadHalos(headMeshes);
    this.fogHalos?.dispose();
    this.fogHalos = undefined;
    if (fogMeshes.length) {
      this.root.updateWorldMatrix(true, true);
      this.fogHalos = new LampHalos(
        fogMeshes,
        this.body.matrixWorld.clone().invert(),
        { front: true, color: this.def.headlights?.color ?? HEAD_HALO_COLOR },
      );
      this.body.add(this.fogHalos.group);
    }
    this.brakeLevel = -1;
    this.applyHeadLamps();
  }

  /** Calls `f` with the tail lamps' position whenever it is known or changes (the imported model's own lamps). Returns the unsubscribe. */
  onTaillamps(f: (m: HeadlampMount) => void): () => void {
    this.taillampListeners.push(f);
    if (this.taillampMount) f(this.taillampMount);
    return () => {
      this.taillampListeners = this.taillampListeners.filter((g) => g !== f);
    };
  }

  /** Calls `f` with the head lamps' position whenever it is known or changes (the imported model's own lamps). Returns the unsubscribe. */
  onHeadlamps(f: (m: HeadlampMount) => void): () => void {
    this.headlampListeners.push(f);
    if (this.headlampMount) f(this.headlampMount);
    return () => {
      this.headlampListeners = this.headlampListeners.filter((g) => g !== f);
    };
  }

  /** The glow in front of the head lamps and where they are (the beam starts there), once their glow maps have loaded. */
  private addHeadHalos(meshes: Mesh[]): void {
    this.headHalos?.dispose();
    this.headHalos = undefined;
    const build = this.headBuild + 1;
    this.headBuild = build;
    if (!meshes.length) return;
    const loads = meshes
      .map(
        (m) =>
          (m.material as Material).userData.lampLoaded as
            Promise<unknown> | undefined,
      )
      .filter((p) => p);
    const add = (): void => {
      if (this.disposed || build !== this.headBuild) return;
      this.root.updateWorldMatrix(true, true);
      this.headHalos = new LampHalos(
        meshes,
        this.body.matrixWorld.clone().invert(),
        {
          front: true,
          color: this.def.headlights?.color ?? HEAD_HALO_COLOR,
          bulbs: this.def.model.gltf?.bulbGlares
            ? this.def.model.gltf.headBulbs
            : undefined,
        },
      );
      this.body.add(this.headHalos.group);
      this.applyHeadLamps();
      const mount = this.headHalos.mount(this.body.matrix);
      if (mount) {
        this.headlampMount = mount;
        for (const f of this.headlampListeners) f(mount);
      }
    };
    if (loads.length)
      Promise.all(loads)
        .then(add)
        .catch(() => {});
    else add();
  }

  /**
   * The third brake light (a high-mount strip, a small bumper lamp) is part of its lamp mesh and shares its material, so it
   * would glow with the running lamps: its pieces move to a mesh of their own with a lamp material that lights only with
   * the brake pedal (`brakeOnly`). A car with `gltf.bootLamps` does the same with the inner half of a split tail lamp (on the
   * boot lid): it lights with the brake and white in reverse gear, while only the outer half is the running lamp.
   */
  /**
   * `gltf.lampParts`: lamp parts drawn with another part's material. `gltf.lampBody`: the body mesh's triangles behind a
   * head lamp's cover (the lamp's insides, modelled in the body) become the lamp's black inside instead of paint.
   */
  private swapLampParts(): void {
    const gltf = this.def.model.gltf;
    if (!gltf?.lampParts && !gltf?.lampBody) return;
    const cover: Vector3[] = [];
    const box = new Box3();
    const bodies: Mesh[] = [];
    const lamp = this.def.model.profile?.lamps.front;
    const inLamp = (v: Vector3): boolean =>
      !!lamp &&
      v.z > 0 &&
      Math.abs(v.x) > lamp[0] - BOWL_SLACK &&
      Math.abs(v.x) < lamp[1] + BOWL_SLACK &&
      v.y > lamp[2] - BOWL_SLACK &&
      v.y < lamp[3] + BOWL_SLACK;
    const toBody = this.body.matrixWorld.clone().invert();
    this.root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      const part = mesh.userData.partName as string;
      const to = gltf.lampParts?.[part];
      if (to) {
        mesh.material = partMaterial(to)!;
        mesh.userData.partName = to;
      }
      if (gltf.lampBody && part === 'body') bodies.push(mesh);
      // The cover: the lens part, and the cockpit glass part where the model drew some of the lens with it (in the lamp box).
      if (
        gltf.lampBody &&
        (part === 'lenscover' || (part === 'glass' && lamp))
      ) {
        const w = weld(mesh, toBody);
        const p = [new Vector3(), new Vector3(), new Vector3()];
        for (let t = 0; t < w.count; t++) {
          for (let c = 0; c < 3; c++) {
            const k = w.corner(t, c) * 3;
            p[c].set(w.xyz[k], w.xyz[k + 1], w.xyz[k + 2]);
          }
          if (part === 'glass' && !p.every(inLamp)) continue;
          for (const v of p) {
            cover.push(v.clone());
            box.expandByPoint(v);
          }
        }
      }
    });
    if (!cover.length) return;
    // A body triangle is inside the lamp when its cover is ahead of it: straight ahead, or ahead and out / up (the lamp
    // wraps round the corner of the car).
    const ray = new Ray();
    const hit = new Vector3();
    // How far behind its cover a lamp's inside reaches: without it a ray from the tail end of the car met the head lamp.
    const LAMP_DEPTH = 0.35;
    const dirs = [
      new Vector3(0, 0, 1),
      new Vector3(0.6, 0, 0.8),
      new Vector3(0, 0.6, 0.8),
    ];
    /** The ray from o along d meets the cover within LAMP_DEPTH. */
    const meets = (o: Vector3, d: Vector3): boolean => {
      ray.origin.copy(o);
      ray.direction.copy(d);
      for (let i = 0; i < cover.length; i += 3)
        if (
          ray.intersectTriangle(
            cover[i],
            cover[i + 1],
            cover[i + 2],
            false,
            hit,
          ) &&
          hit.distanceTo(o) < LAMP_DEPTH
        )
          return true;
      return false;
    };
    const dir = new Vector3();
    const ahead = (o: Vector3): boolean => {
      // Only near the lamp (the ray test is the real one): beside the cover, anywhere behind it.
      if (
        o.x < box.min.x ||
        o.x > box.max.x ||
        o.y < box.min.y ||
        o.y > box.max.y ||
        o.z > box.max.z
      )
        return false;
      return dirs.some((d) =>
        meets(o, dir.set(Math.sign(o.x) * d.x, d.y, d.z)),
      );
    };
    // The centre or two corners (pulled a little in) of the triangle: a big wall triangle reaches past the cover's edge,
    // while a body triangle with one corner tucked under the cover's rim stays body (else black teeth on the wing).
    // A face that does not face forward at all must also look at the cover along its own normal: one at the cover's rear
    // tip that faces up / out past the rim is outside the lamp (black teeth by the head lamp's rear corner), while the
    // lamp box's side walls under the cover face a little forward and stay black.
    const mid = new Vector3();
    const p = new Vector3();
    const n = new Vector3();
    const e = new Vector3();
    const behindCover = (a: Vector3, b: Vector3, c: Vector3): boolean => {
      mid.copy(a).add(b).add(c).divideScalar(3);
      if (
        !ahead(mid) &&
        [a, b, c].filter((v) => ahead(p.copy(v).lerp(mid, 0.1))).length < 2
      )
        return false;
      n.subVectors(b, a).cross(e.subVectors(c, a)).normalize();
      return n.z > 0.1 || meets(p.copy(mid).addScaledVector(n, 0.001), n);
    };
    for (const mesh of bodies) {
      const inside = splitLampTriangles(mesh, toBody, behindCover, 'lampbody');
      if (!inside) continue;
      if (inside !== mesh) this.owned.push(inside.geometry, mesh.geometry);
      inside.material = partMaterial('lampback')!;
      inside.userData.partName = 'lamphousing';
    }
  }

  /**
   * `gltf.headBowls`: the chrome reflector bowls of the head lamps get a lamp material, and the cockpit glass over them
   * (models that share one glass material) the clear lamp cover, so the lit bowl shows through it. With `gltf.headBulbs`
   * the bowls and the lamp housing keep their own look and glow white from the bulbs out (`bulbScatter`).
   */
  private splitHeadBowls(): void {
    const opt = this.def.model.gltf?.headBowls;
    const box = opt === true ? this.def.model.profile?.lamps.front : opt;
    if (!box) return;
    const [x0, x1, y0, y1] = box;
    const bulbs = this.def.model.gltf?.headBulbs;
    const scatter = new Set<string>(
      bulbs?.length
        ? (this.def.model.gltf?.headScatter ?? ['chrome', 'lamphousing'])
        : [],
    );
    const toBody = this.body.matrixWorld.clone().invert();
    const meshes: Mesh[] = [];
    this.root.traverse((o) => {
      const mesh = o as Mesh;
      const part = mesh.userData.partName;
      if (
        mesh.isMesh &&
        mesh.visible &&
        (part === 'chrome' || part === 'glass' || scatter.has(part)) &&
        !mesh.userData.bowlChecked
      )
        meshes.push(mesh);
    });
    const c = new Vector3();
    for (const mesh of meshes) {
      mesh.userData.bowlChecked = true;
      const lamp = splitLampPieces(
        mesh,
        toBody,
        (b) => {
          b.getCenter(c);
          const x = Math.abs(c.x);
          return (
            c.z > 0 &&
            x > x0 - BOWL_SLACK &&
            x < x1 + BOWL_SLACK &&
            c.y > y0 - BOWL_SLACK &&
            c.y < y1 + BOWL_SLACK
          );
        },
        'lamp',
      );
      if (!lamp) continue;
      if (lamp !== mesh) this.owned.push(lamp.geometry, mesh.geometry);
      lamp.userData.bowlChecked = true;
      const part = mesh.userData.partName as string;
      if (part === 'glass') lamp.material = partMaterial('lenscover')!;
      else if (!bulbs?.length || !scatter.has(part))
        lamp.material = partMaterial('headchrome')!;
      else {
        // The bowl glows out from its bulbs (both sides), in the mesh's own space.
        const toLocal = lamp.matrixWorld
          .clone()
          .invert()
          .multiply(this.body.matrixWorld);
        const pts = bulbs.flatMap(([x, y, z]) => [
          new Vector3(x, y, z).applyMatrix4(toLocal),
          new Vector3(-x, y, z).applyMatrix4(toLocal),
        ]);
        // The part keeps its own day look (chrome bowl, the housing's lens texture) and glows white with the lights on; a
        // part that is already a lit lamp (an LED ring, a lamp sheet) keeps its own glow and gains the bulbs' on top.
        const own = lamp.material as MeshStandardMaterial;
        // The radius in the mesh's own units (a model scaled at import).
        const r = SCATTER_RADIUS * toLocal.getMaxScaleOnAxis();
        const m = own.userData.headLamp
          ? bulbScatter(own.clone(), pts, r, SCATTER_ADD)
          : bulbScatter(headLampOf(own), pts, r);
        const level = this.def.model.gltf?.scatterLevel;
        if (level) (m.userData.headLamp as { on: number }).on *= level;
        this.owned.push(m);
        lamp.material = m;
      }
    }
  }

  /**
   * `gltf.headBulbs`: the model's pieces (chrome, lamp housing) round each listed bulb are the bulb / projector lens, lit
   * with the headlights; the rest of the lamp keeps its own material.
   */
  private splitHeadBulbs(): void {
    const bulbs = this.def.model.gltf?.headBulbs;
    if (!bulbs?.length) return;
    const toBody = this.body.matrixWorld.clone().invert();
    const meshes: Mesh[] = [];
    this.root.traverse((o) => {
      const mesh = o as Mesh;
      const part = mesh.userData.partName;
      if (
        mesh.isMesh &&
        mesh.visible &&
        (part === 'chrome' || part === 'lamphousing') &&
        !mesh.userData.bulbChecked
      )
        meshes.push(mesh);
    });
    const c = new Vector3();
    const size = new Vector3();
    for (const mesh of meshes) {
      mesh.userData.bulbChecked = true;
      const lit = splitLampPieces(
        mesh,
        toBody,
        (b) => {
          b.getCenter(c);
          const r = Math.max(...b.getSize(size).toArray());
          return (
            r < BULB_SIZE &&
            bulbs.some(
              ([x, y, z]) =>
                Math.hypot(Math.abs(c.x) - x, c.y - y, c.z - z) < BULB_NEAR,
            )
          );
        },
        'bulb',
      );
      if (!lit) continue;
      if (lit !== mesh) this.owned.push(lit.geometry, mesh.geometry);
      lit.userData.bulbChecked = lit.userData.extrasChecked = true;
      lit.material = partMaterial('headbulb')!;
    }
  }

  /**
   * Pieces of an imported model's head lamp sheets that are not the head lamps: side repeaters and mirror lamps (well behind
   * the lamps' front) and fog lamps (wholly below the main lamp) keep the sheet's day look but stay dark with the lights on.
   */
  private splitHeadExtras(): void {
    if (!this.def.model.gltf) return;
    const toBody = this.body.matrixWorld.clone().invert();
    const meshes: Mesh[] = [];
    this.root.traverse((o) => {
      const mesh = o as Mesh;
      const m = mesh.isMesh && (mesh.material as Material);
      if (
        m &&
        !Array.isArray(m) &&
        m.userData.headLamp &&
        !m.userData.fogLamp &&
        mesh.visible &&
        !mesh.userData.extrasChecked
      )
        meshes.push(mesh);
    });
    if (!meshes.length) return;
    // First pass: every piece's box, for the main lamp (the biggest piece) and the foremost lamp face.
    const boxes: Box3[] = [];
    for (const mesh of meshes)
      splitLampPieces(mesh, toBody, (b) => (boxes.push(b.clone()), false), '');
    const size = new Vector3();
    let main: Box3 | undefined;
    let mainArea = 0;
    let front = -Infinity;
    for (const b of boxes) {
      b.getSize(size);
      if (size.x * size.y > mainArea) [main, mainArea] = [b, size.x * size.y];
      front = Math.max(front, b.max.z);
    }
    if (!main) return;
    const bottom = main.min.y;
    const c = new Vector3();
    const off = this.def.model.gltf.headDark;
    const unlit = (mesh: Mesh, extra: Mesh | null): void => {
      if (!extra) return;
      if (extra !== mesh) this.owned.push(extra.geometry, mesh.geometry);
      extra.userData.extrasChecked = true;
      const dark = (mesh.material as MeshStandardMaterial).clone();
      dark.userData = { ...dark.userData };
      delete dark.userData.headLamp;
      this.owned.push(dark);
      extra.material = dark;
    };
    for (const mesh of meshes) {
      mesh.userData.extrasChecked = true;
      unlit(
        mesh,
        splitLampPieces(
          mesh,
          toBody,
          (b) =>
            b.getCenter(c).z < front - EXTRA_BEHIND ||
            b.max.y < bottom - EXTRA_BELOW,
          'extra',
        ),
      );
      // A lamp the game never lights (the high beam), part of the lamp sheet's own piece: its glow masked by position.
      if (off) {
        const own = mesh.material as MeshStandardMaterial;
        const m = own.clone();
        // (its own data as is: the lamp's glow mask and load promise, which a clone's JSON copy loses)
        m.userData = { ...own.userData };
        gpuCopy(m, own);
        m.onBeforeCompile = own.onBeforeCompile;
        m.customProgramCacheKey = own.customProgramCacheKey;
        const toBodyOf = toBody.clone().multiply(mesh.matrixWorld);
        this.owned.push(unlitZone(m, toBodyOf, off));
        mesh.material = m;
      }
    }
  }

  private splitCentreLamps(): void {
    const toBody = this.body.matrixWorld.clone().invert();
    const bootX = this.def.model.gltf?.bootLamps;
    const reverseX = this.def.model.gltf?.reverseLamps;
    const meshes: Mesh[] = [];
    this.root.traverse((o) => {
      const mesh = o as Mesh;
      const m = mesh.isMesh && (mesh.material as Material | Material[]);
      if (
        m &&
        !Array.isArray(m) &&
        m.userData.brakeLamp?.night &&
        !m.userData.brakeLamp.brakeOnly &&
        !mesh.userData.centreChecked
      )
        meshes.push(mesh);
    });
    for (const mesh of meshes) {
      mesh.userData.centreChecked = true;
      const white = reverseX && splitBootLamp(mesh, toBody, reverseX);
      if (white) {
        if (white !== mesh) this.owned.push(white.geometry, mesh.geometry);
        white.material = partMaterial('reverselamp')!;
      }
      const pieces = [splitCentreLamp(mesh, toBody)];
      if (bootX && pieces[0] !== mesh)
        pieces.push(splitBootLamp(mesh, toBody, bootX));
      for (const [i, part] of pieces.entries()) {
        if (!part) continue;
        if (part !== mesh) {
          this.owned.push(part.geometry, mesh.geometry);
          part.userData.centreChecked = true;
        }
        part.material = this.brakeOnlyMaterial(
          part.material as MeshStandardMaterial,
          i === 1 || !!this.def.model.gltf?.centreReverse,
        );
      }
    }
  }

  /** `m` as a lamp that lights only with the brake pedal; `reverse` = white in reverse gear too (a boot-lid lamp). */
  private brakeOnlyMaterial(
    m: MeshStandardMaterial,
    reverse: boolean,
  ): MeshStandardMaterial {
    const lamp = m.userData.brakeLamp as {
      night: LampNight;
      [k: string]: unknown;
    };
    const c = m.clone();
    gpuCopy(c, m);
    c.onBeforeCompile = m.onBeforeCompile;
    c.customProgramCacheKey = m.customProgramCacheKey;
    c.userData = {
      ...m.userData,
      brakeOwner: this,
      reverseHalo: reverse,
      brakeLamp: {
        ...lamp,
        off: 0,
        brakeOnly: true,
        night: { idle: 0, on: lamp.night.on },
        reverseGlow: undefined,
        reverseRunning: undefined,
        reverseBrake: undefined,
        reverseColor: reverse ? 0xffffff : undefined,
        reverseOn: reverse ? BOOT_REVERSE : undefined,
        idleGlow: undefined,
      },
    };
    this.owned.push(c);
    return c;
  }

  /** The glow round the red lamp meshes (own glow maps: once a lamp sheet has loaded). */
  private addHalos(
    redLamps: Mesh[],
    amberLenses: Mesh[],
    standIns: Mesh[],
  ): void {
    this.halos?.dispose();
    this.halos = undefined;
    this.reverseHalos?.dispose();
    this.reverseHalos = undefined;
    const build = this.haloBuild + 1;
    this.haloBuild = build;
    const loads = redLamps
      .map(
        (m) =>
          (m.material as Material).userData.lampLoaded as
            Promise<unknown> | undefined,
      )
      .filter((p) => p);
    const add = (): void => {
      if (this.disposed || build !== this.haloBuild) return;
      this.root.updateWorldMatrix(true, true);
      this.halos = new LampHalos(
        redLamps,
        this.body.matrixWorld.clone().invert(),
        { covers: amberLenses },
      );
      this.body.add(this.halos.group);
      const tail = this.halos.mount(this.body.matrix, true);
      // The light a tail lamp throws starts behind the body (the stand-in lamps' face), or it lights the bumper from inside.
      if (tail)
        for (const m of standIns) {
          const face = new Box3().setFromObject(m);
          face.applyMatrix4(this.root.matrixWorld.clone().invert());
          tail.z = Math.min(tail.z, face.min.z);
        }
      // No running lamp boxes (brake-only ones are left out): no mount, not the last build's.
      this.taillampMount = tail;
      if (tail) for (const f of this.taillampListeners) f(tail);
      const white = this.whiteLamps.filter((m) => {
        const { brakeLamp } = (m.material as Material).userData;
        return brakeLamp.reverseGlow || brakeLamp.reverseColor !== undefined;
      });
      if (white.length) {
        this.reverseHalos = new LampHalos(
          white,
          this.body.matrixWorld.clone().invert(),
          { reverse: true },
        );
        this.body.add(this.reverseHalos.group);
      }
      this.applyHalos(Math.max(0, this.brakeLevel));
    };
    if (loads.length)
      Promise.all(loads)
        .then(add)
        .catch(() => {});
    else add();
  }

  /** Halo strength for the brake level `l` (0..1) and the lights level (`lampsOn`). */
  private applyHalos(l: number): void {
    // A night glow; by day only in rain / fog (the wet air round a lit lamp), softer. A clear day has none.
    const night = this.lampsDay ? 0 : this.lampsOn;
    const gain = this.def.model.gltf?.tailHalo ?? 1;
    const idle = (this.lampsDay ? HALO_IDLE_DAY : HALO_IDLE * night) * gain;
    const brake =
      (this.lampsDay ? HALO_BRAKE_DAY : HALO_BRAKE_NIGHT * night) * gain;
    this.halos?.setSharp(this.lampsDay ? HALO_SHARP_DAY : 1);
    this.halos?.setLevel(idle + (brake - idle) * l, brake * l);
    const reverse =
      this.reversing && (l < 0.02 || this.whiteUnderBrake)
        ? HALO_REVERSE_DAY + (HALO_REVERSE_NIGHT - HALO_REVERSE_DAY) * night
        : 0;
    this.reverseHalos?.setLevel(
      reverse * (this.def.model.gltf?.reverseHalo ?? 1),
      0,
    );
  }

  private applyHeadLamps(): void {
    for (const m of this.headLamps) {
      const { off, on } = m.userData.headLamp as { off: number; on: number };
      m.emissiveIntensity = off + (on - off) * this.lampsOn;
    }
    // By day in rain / fog the headlamps still bloom in the wet air (a softer glare than at night).
    const glare =
      HALO_HEAD * this.lampsOn * (this.lampsDay ? HEAD_DAY_GLARE : 1);
    this.headHalos?.setLevel(glare, 0);
    this.fogHalos?.setLevel(glare, 0);
  }

  /** Lights on / off (night): headlamps glow, tail lamps stay lit (brake light still brighter). */
  /**
   * Rain on the body (engine/world-shading.ts `wetCar`): the paint (glossy or matte), the windows and the lamp lenses
   * bead the water. Before the first compile; once the model has loaded.
   */
  setWet(): void {
    void this.ready.then(() =>
      this.root.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        for (const m of [mesh.material].flat() as MeshPhysicalMaterial[])
          if (
            m &&
            (m.clearcoat >= 0.5 ||
              m.userData.carPaint ||
              m.userData.beads ||
              isGlass(m))
          )
            wetCar(m);
      }),
    );
  }

  /**
   * The body gets dirty on a stage (engine/world-shading.ts `dirtyCar`, the level via `setCarDirt`): its opaque paint,
   * plastics and trim, and a dust film on the windows (`dirtyCar` glass: any glass part, see-through too); not the
   * lamps, wheels or the crew (`userData.noDirt`). Before the first compile; once the model has loaded.
   */
  setDirtyBody(): void {
    this.dirtyBody = true;
    const walk = (o: Object3D, visit: (o: Object3D) => void): void => {
      if (o.userData.noDirt) return;
      visit(o);
      for (const c of o.children) walk(c, visit);
    };
    void this.ready.then(() =>
      walk(this.body, (o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh || (o as InstancedMesh).isInstancedMesh) return;
        if (mesh.userData.headLamp || mesh.userData.brakeLamp) return;
        const mats = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        for (const m of mats as MeshPhysicalMaterial[]) {
          if (!m || !(m as MeshStandardMaterial).isMeshStandardMaterial)
            continue;
          if (m.userData.brakeLamp || m.userData.headLamp) continue;
          if (m.emissiveMap || m.emissive.getHex() !== 0) continue;
          const glass = isGlass(m);
          if (!glass && (m.transparent || (m.transmission ?? 0) > 0)) continue;
          dirtyCar(m, glass);
        }
      }),
    );
  }

  setLamps(on: boolean | number, day = false): void {
    const level = Number(on);
    if (level === this.lampsOn && day === this.lampsDay) return;
    this.lampsOn = level;
    this.lampsDay = day;
    if (!this.brakeLamps) this.collectLamps();
    else {
      this.brakeLevel = -1; // the next setBrake rewrites the tail lamps
      this.applyHeadLamps();
    }
  }

  /**
   * Brake lights: 0 = off (the lamps' faint idle glow), 1 = brake pedal fully down (bright). The car's brake-lamp
   * materials (`userData.brakeLamp`) are cloned once per CarModel, so other cars (showroom, bench) never light up.
   * `reversing` (gear R): lamps with a `reverseGlow` map light their white reversing section full bright, unless the brake level is up
   * (the game passes the pedal that brakes in reverse): then only the red brake glow shows, or both with a `reverseBrake` map.
   */
  setBrake(level: number, reversing = false): void {
    if (!this.brakeLamps) this.collectLamps();
    const l = Math.max(0, Math.min(1, level));
    if (Math.abs(l - this.brakeLevel) < 0.02 && reversing === this.reversing)
      return;
    this.brakeLevel = l;
    this.reversing = reversing;
    for (const m of this.brakeLamps ?? []) {
      const {
        off,
        on,
        reverseGlow,
        reverseRunning,
        reverseBrake,
        reverseColor,
        reverseOn,
        idleGlow,
        night,
      } = m.userData.brakeLamp as {
        off: number;
        on: number;
        reverseGlow?: Texture;
        reverseRunning?: Texture;
        reverseBrake?: Texture;
        reverseColor?: number;
        reverseOn?: number;
        idleGlow?: Texture;
        night?: LampNight;
      };
      m.userData.brakeGlow ??= m.emissiveMap;
      m.userData.brakeEmissive ??= m.emissive.getHex();
      // Lights off = a dark lamp; with the lights on it moves to its night glow (`LampNight`), by how dark it is.
      const nightIdle =
        (night?.idle ?? off + Math.min(on - off, TAIL_NIGHT_GLOW)) *
        this.lampsOn;
      // Brake-only parts (no running glow at night: inner brake lamps, third brake light) stay dark by day too.
      const running = (night?.idle ?? 1) > 0;
      const dayScale = Math.min(
        1,
        TAIL_DAY_MAX /
          (on * TAIL_DAY_BRAKE * (m.userData.brakeGlow ? TAIL_DAY_MAP : 1)),
      );
      const idle =
        this.lampsDay && night?.day
          ? night.day.idle * this.lampsOn
          : this.lampsDay && running
            ? Math.max(
                nightIdle,
                on *
                  dayScale *
                  TAIL_DAY_GLOW *
                  this.lampsOn *
                  (idleGlow ? DAY_SPOT : 1),
              )
            : nightIdle;
      // The night brake level is tuned for the dark (AgX); a clear day keeps the lamp's own brake glow.
      const full = this.lampsDay
        ? (night?.day?.on ?? on * dayScale * TAIL_DAY_BRAKE)
        : on + ((night?.on ?? on) - on) * this.lampsOn;
      const lit = idle + (full - idle) * l;
      const reverseLamp = reversing && l < 0.02;
      const bothLit = reversing && !reverseLamp && !!reverseBrake;
      this.whiteUnderBrake ||= !!reverseBrake;
      m.emissive.setHex(
        reverseLamp && reverseColor !== undefined
          ? reverseColor
          : (m.userData.brakeEmissive as number),
      );
      if (this.lampsDay && !reverseLamp && !bothLit)
        m.emissive.multiply(_dayRed.setRGB(1, TAIL_DAY_RED, TAIL_DAY_RED));
      if (reverseLamp && (reverseGlow || reverseColor !== undefined)) {
        // Reversing without the brake pedal: the white section, and the running light if it is on. With the brake down the white one goes dark.
        const both = this.lampsOn > 0 ? reverseRunning : undefined;
        if (both) paintReverseRunning(m, idle / (reverseOn ?? on));
        m.emissiveMap =
          both ?? reverseGlow ?? (m.userData.brakeGlow as Texture | null);
        m.emissiveIntensity = reverseOn ?? on;
      } else if (bothLit) {
        m.emissiveMap = reverseBrake;
        m.emissiveIntensity = lit;
      } else {
        // `idleGlow` = the running lamp's part of the glow map: the rest (small reds) lights with the brake only.
        m.emissiveMap =
          idleGlow && l < 0.02
            ? idleGlow
            : (m.userData.brakeGlow as Texture | null);
        m.emissiveIntensity = lit;
      }
    }
    const through = reversing && l < 0.02;
    for (const mesh of this.glassReverse) mesh.renderOrder = through ? 1 : -1;
    this.applyHalos(l);
  }

  dispose(): void {
    this.disposed = true;
    this.dusty?.dispose();
    this.halos?.dispose();
    this.headHalos?.dispose();
    this.fogHalos?.dispose();
    this.headlampListeners = [];
    this.taillampListeners = [];
    this.reverseHalos?.dispose();
    for (const g of this.wheelGroups) for (const geo of g.geoms) geo.dispose();
    this.clearBadge();
    // The pieces cut out of the shared model (`splitBy`: steering wheel, recoloured parts): this car's own geometries.
    this.root.traverse((o) => {
      const g = (o as Mesh).geometry;
      if (g?.userData.split) g.dispose();
    });
    this.root.removeFromParent();
    for (const o of this.owned) o.dispose();
    for (const g of this.wheelGroups)
      for (const im of [
        g.tire,
        g.tireSharp,
        g.tireBlur,
        g.rim,
        g.caliper,
        g.disc,
      ])
        im?.dispose();
    this.uprights?.dispose();
    this.links?.dispose();
    this.corners?.dispose();
  }
}

/** Instanced wheel meshes for one axle (or all four wheels) and the geometries on them. */
interface WheelGroup {
  axle: Axle;
  geoms: BufferGeometry[];
  /** The full tyre, and the low-poly tyre with sharp and smeared tread (tyre-lod.ts; one geometry, two materials). */
  tire: InstancedMesh;
  tireSharp: InstancedMesh;
  tireBlur: InstancedMesh;
  rim: InstancedMesh;
  caliper: InstancedMesh;
  /** Brake discs of STL wheels (static like the calipers: they are round). */
  disc?: InstancedMesh;
}

export interface WheelSet {
  tire: BufferGeometry;
  /** The low-poly tyre (tyre-lod.ts), when asked for. */
  tireLow?: BufferGeometry;
  rim: BufferGeometry;
  caliper: BufferGeometry;
  /** Brake disc (STL wheels only). */
  disc?: BufferGeometry;
}

/**
 * Tyre + rim + brakes for one axle of a car on a compound (wheel space: axis X, outer face +X). The tyre SIZE sets the
 * overall radius, width, rim diameter and sidewall height (so the rim visibly switches between compounds on cars with
 * a `tyres.byCompound`, and the rear differs on cars with `tyres.rear`). Rims: the compound's wheel GLB rim scaled to the size (`stlRims`,
 * unit space by file, empty while they load), a car's own `model.wheels` rim (Zastava), else the procedural rim.
 */
export function buildWheelSet(
  def: CarDef,
  tyre: TyreId | null,
  stlRims: ReadonlyMap<string, BufferGeometry>,
  axle: Axle = 'front',
  withLow = false,
): WheelSet {
  const p = def.physics;
  const size = tyreSizeFor(p, tyre, axle);
  const radius = axleRadius(p, tyre, axle);
  // The tyre leaves the rim at the rim's own flange (measured), so the two meet with no gap on any rim model.
  const tyreOn = (rim: BufferGeometry) => {
    const o = {
      radius,
      size,
      compound: tyre,
      dust: def.model.tyreDust,
      fit: rimLip(rim, size.width / 2) ?? undefined,
    };
    return {
      tire: buildTyre(o),
      tireLow: withLow ? buildTyre({ ...o, lod: 'low' }) : undefined,
    };
  };
  const barrel = rimRadius(size);
  const base = def.model.wheels
    ? def.model.wheels(radius, size.width, barrel)
    : buildWheelGeometries(
        radius,
        size.width,
        def.model.rim.spokes,
        def.model.rim.style,
        barrel,
      );
  base.tire.dispose();
  const file = wheelModelFor(def.model, tyre);
  if (!hasWheelModel(file))
    return { ...tyreOn(base.rim), rim: base.rim, caliper: base.caliper };
  // Converted STL rim: its barrel (0.62 of the unit radius) = the size's rim radius; brakes follow the rim.
  const scale = barrel / RIM_UNIT_BARREL;
  const brakes = buildBrakeGeometries(scale, size.width);
  base.caliper.dispose();
  if (def.model.rim.caliper === false) {
    brakes.caliper.dispose();
    brakes.caliper = new BoxGeometry(0.001, 0.001, 0.001);
  }
  let rim = base.rim;
  const stlRim = stlRims.get(file);
  if (stlRim) {
    base.rim.dispose();
    rim = stlRim.clone();
    rim.scale(size.width, scale, scale);
  }
  return {
    ...tyreOn(rim),
    rim,
    caliper: brakes.caliper,
    disc: brakes.disc,
  };
}

const X_AXIS = new Vector3(1, 0, 0);
const FULL_TYRE: TyreLodShares = {
  full: 1,
  sharp: 0,
  blur: 0,
  letters: 'full',
  letterBias: 0,
};
const Y_AXIS = new Vector3(0, 1, 0);

// --- wheels ----------------------------------------------------------------------------------

/** Wheel geometry with its axis along X and the outer face towards +X. */
export function buildWheelGeometries(
  radius: number,
  width: number,
  spokes: number,
  style: 'spoke' | 'steel' = 'spoke',
  /** Rim barrel radius (default 0.66 x the tyre radius). */
  barrelRadius?: number,
): { tire: BufferGeometry; rim: BufferGeometry; caliper: BufferGeometry } {
  const R = radius;
  const W = width;
  const prof = [
    [R * 0.66, -W / 2],
    [R - 0.035, -W / 2],
    [R - 0.008, -W / 2 + 0.022],
    [R, -W / 2 + 0.05],
    [R, W / 2 - 0.05],
    [R - 0.008, W / 2 - 0.022],
    [R - 0.035, W / 2],
    [R * 0.66, W / 2],
  ].map(([x, y]) => new Vector2(x, y));
  const tire = new LatheGeometry(prof, 28);
  tire.rotateZ(-Math.PI / 2);

  const rimR = barrelRadius ?? R * 0.66;
  const parts: BufferGeometry[] = [];
  const barrel = new CylinderGeometry(rimR, rimR, W * 0.9, 20, 1, true);
  barrel.rotateZ(-Math.PI / 2);
  parts.push(barrel.toNonIndexed());
  const hub = new CylinderGeometry(rimR * 0.22, rimR * 0.26, 0.05, 12);
  hub.rotateZ(-Math.PI / 2);
  hub.translate(W * 0.3, 0, 0);
  parts.push(hub.toNonIndexed());
  if (style === 'steel') {
    // Pressed steel disc + domed hub cap, recessed slightly.
    // Ring of ventilation holes (real cut-outs: the dark disc behind shows through).
    const shape = new Shape();
    shape.absarc(0, 0, rimR * 0.98, 0, Math.PI * 2, false);
    const holes = Math.max(8, spokes || 12);
    for (let i = 0; i < holes; i++) {
      const a = (i / holes) * Math.PI * 2;
      const h = new Path();
      h.absarc(
        Math.cos(a) * rimR * 0.66,
        Math.sin(a) * rimR * 0.66,
        rimR * 0.075,
        0,
        Math.PI * 2,
        true,
      );
      shape.holes.push(h);
    }
    const disc = new ExtrudeGeometry(shape, {
      depth: 0.02,
      bevelEnabled: false,
      curveSegments: 8,
    });
    disc.rotateY(Math.PI / 2);
    disc.translate(W * 0.21, 0, 0);
    parts.push(disc.toNonIndexed());
    const cap = new CylinderGeometry(rimR * 0.4, rimR * 0.48, 0.05, 16);
    cap.rotateZ(-Math.PI / 2);
    cap.translate(W * 0.28, 0, 0);
    parts.push(cap.toNonIndexed());
  }
  for (let i = 0; i < (style === 'steel' ? 0 : spokes); i++) {
    const s = new BoxGeometry(0.025, rimR * 0.8, Math.min(0.05, 0.3 / spokes));
    s.translate(W * 0.3, rimR * 0.5, 0);
    s.rotateX((i / spokes) * Math.PI * 2);
    parts.push(s.toNonIndexed());
  }
  const lip = new CylinderGeometry(rimR * 1.02, rimR * 1.02, 0.02, 20, 1, true);
  lip.rotateZ(-Math.PI / 2);
  lip.translate(W * 0.36, 0, 0);
  parts.push(lip.toNonIndexed());
  const disc = new CylinderGeometry(rimR * 0.82, rimR * 0.82, 0.025, 22);
  disc.rotateZ(-Math.PI / 2);
  disc.translate(-0.02, 0, 0);
  parts.push(disc.toNonIndexed());
  const rim = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());

  // Steel-wheel cars run drums: no visible caliper through the wheel holes.
  const caliper =
    style === 'steel'
      ? new BoxGeometry(0.001, 0.001, 0.001)
      : new BoxGeometry(0.07, 0.11, 0.2);
  if (style !== 'steel') caliper.translate(0.01, rimR * 0.62, -rimR * 0.35);
  return { tire, rim, caliper };
}

/** Hub upright (in wheel space: axis X, outer +X) and a unit link rod (radius 1, length 1 along Y). */
export function buildSuspensionGeometries(
  radius: number,
  width: number,
): { upright: BufferGeometry; link: BufferGeometry } {
  const x = -width / 2 + 0.015;
  const parts: BufferGeometry[] = [];
  const knuckle = new BoxGeometry(0.045, radius * 0.9, 0.085);
  knuckle.translate(x, 0, 0);
  parts.push(knuckle);
  const stub = new CylinderGeometry(
    radius * 0.13,
    radius * 0.13,
    width * 0.7,
    10,
  );
  stub.rotateZ(-Math.PI / 2);
  stub.translate(-width * 0.05, 0, 0);
  parts.push(stub.toNonIndexed());
  const steerArm = new BoxGeometry(0.03, 0.03, 0.14);
  steerArm.translate(x, -radius * 0.12, -0.1);
  parts.push(steerArm);
  const upright = mergeGeometries(
    parts.map((g) => (g.index ? g.toNonIndexed() : g)),
    false,
  )!;
  parts.forEach((g) => g.dispose());
  return { upright, link: new CylinderGeometry(1, 1, 1, 6, 1) };
}
