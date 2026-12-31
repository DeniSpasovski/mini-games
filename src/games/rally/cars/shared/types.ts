import type { CornerSuspensionDef } from './corner-suspension';
import type { SuspensionStyle } from './suspension-mesh';
import type { CarPhysicsDef } from '../../physics/types';
import type { SourceLink } from '../../maps/shared/types';
import type { AtlasLayout } from './atlas-painter';
import type { CarPaint, CrewLivery, LiveryDesign, LiveryInfo } from './livery';
import type { BufferGeometry } from 'three';
import type { TyreFamily } from '../../physics/tyres';
import type { CarPartGeometry } from './car-parts';

/**
 * A car = physics definition + procedural model parameters.
 * Model space: y = 0 is flat ground at static ride height, z = 0 is the centre
 * of mass (same Z origin as physics), +Z forward, +X left.
 */
export interface CarDef {
  id: string;
  name: string;
  /** e.g. "Group N AWD", shown in menus. */
  className: string;
  description: string;
  /** The short road its README pictures are taken on (car viewer backdrop, `scripts/rally/screenshots.mjs`). */
  pictureRoad: 'gravel' | 'tarmac';
  /** External resources used (models, references; shown on the About screen). Keep public/models/CREDITS.md in sync. */
  sources?: SourceLink[];
  physics: CarPhysicsDef;
  model: CarModelDef;
  /** Where the hood and bumper cameras sit on this car's model. */
  cameras: CarCamerasDef;
  sound: CarSoundDef;
  /** Night headlights (game/headlights.ts); omitted = the default modern halogen. */
  headlights?: CarHeadlightsDef;
}

/** The in-car cameras in model space (m): y = up from the ground, z = towards the nose (`cam=` in the car viewer). */
export interface CarCamerasDef {
  /**
   * Hood camera, [y, z]: ahead of the cockpit at the foot of the windscreen, about 0.18 m over the bonnet. Check it in
   * the car viewer (`view=hood`); tests/rally/car-cameras.test.ts keeps the bodywork out of it.
   */
  hood: [number, number];
  /** Bumper camera, [y, z]: just ahead of the nose. */
  bumper: [number, number];
}

/** How a car's headlights look at night: old halogens are dim, warm and wide; modern LEDs bright, white and tight. */
export interface CarHeadlightsDef {
  /** Strength of the low beam, 1 = the default (0.5 old dim lamps .. 1.7 matrix LED). */
  power: number;
  /** Beam colour (sRGB hex number). */
  color: number;
  /** Half angle of the main low beam (rad): small = tight reach, large = wide and short. */
  angle: number;
  /** Edge softness of the main beam, 0 = sharp cut-off .. 1 = soft. */
  penumbra: number;
  /** Strength of the wide verge spill relative to the main beam. */
  spill: number;
}

/** Cylinder layout = firing pattern (game/engine-sound.ts). `v8` is cross-plane (American burble), `v8flat` flat-plane (BMW M / Ferrari howl); `flat4` has unequal headers. */
export type EngineLayout =
  'i2' | 'i4' | 'i5' | 'i6' | 'v8' | 'v8flat' | 'flat4' | 'flat6';

/** A car's exhaust as the engine synth models it (game/engine-dsp.ts). Lengths in metres. */
export interface ExhaustDef {
  /** Primary (header) pipe per cylinder: port to collector or turbine. */
  header: number;
  /** Collector / turbine outlet to the tip (per bank on a dual system). */
  tail: number;
  /**
   * How the banks meet: `single` (one pipe from the collector or the one turbo), `xpipe` (a crossover mixes the banks,
   * smoothing a cross-plane V8), `dual` (true dual: each bank its own pipe and tip, the V8 burble left in).
   */
  layout: 'single' | 'xpipe' | 'dual';
  /** 0 = open race pipe .. 1 = heavy road silencer (soaks up the highs and the pipe resonances). */
  muffler: number;
  /** Tips under the rear bumper or in the sills ahead of the rear wheels. */
  exit: 'rear' | 'side';
}

/** How the car sounds; game/audio.ts synthesises it from these (no samples). Levels are 0..1. */
export interface CarSoundDef {
  layout: EngineLayout;
  /** Litres: bigger = deeper, heavier, louder. */
  displacement: number;
  /** 0 = road silencer (soft, dull) .. 1 = open race exhaust (loud, raspy). */
  exhaust: number;
  /** Induction roar on throttle (carburettors, individual throttle bodies, an airbox under the bonnet). */
  intake: number;
  /**
   * Turbo whistle + spool; `antiLag` = rally anti-lag bangs off throttle. `bov` = what the boosted air does on a lift:
   * `flutter` (no blow-off valve: compressor surge, "stu-tu-tu"), `recirc` (a road car's valve returns it to the
   * intake: near silent), `vent` (an atmospheric dump valve: a short "pssh").
   */
  turbo?: {
    antiLag: boolean;
    bov: 'flutter' | 'recirc' | 'vent';
    /** How loud the whistle is outside the car (default 1; in the cabin always 1). */
    whistle?: number;
  };
  /** Exhaust system (game/engine-dsp.ts): its pipe lengths set the resonances, the silencer the tone. */
  pipes: ExhaustDef;
  /** The cabin the hood camera sits in: `stripped` (rally / race shell: loud floor, gearbox and stones) or `road` (deadened). */
  cabin: 'stripped' | 'road';
  /** Engine behind the seats (Fiat 126p, Porsche 911, Norma): exhaust and intake both at the back. */
  rearEngine?: boolean;
  /** Overrun crackle and pops on a lift from high rpm. */
  pops: number;
  /** Straight-cut gear whine (rises with road speed). */
  gearWhine: number;
  /** Sequential = a clunk and an ignition cut on every shift; manual = a soft clutch shift. */
  gearbox: 'sequential' | 'manual';
  /** Lumpy idle of a race camshaft. */
  cam: number;
  /** Cylinder-to-cylinder variation (default 0.05): a tired engine is rougher. */
  roughness?: number;
  /** Misfires (0 = none .. 1 = constant): the engine skips firings and spits through the carburettor, most at idle and on a low-rpm tip-in. */
  sputter?: number;
  /** Electric car: this is all it plays, the combustion fields stay unused (`electricSound()` fills them in). */
  motor?: MotorSoundDef;
}

/** How an electric drive sounds (game/motor-sound.ts). */
export interface MotorSoundDef {
  /** Magnet pole pairs: the motor hums at multiples of 6 x this per turn. */
  polePairs: number;
  /** Tooth rates of the reduction gears (cycles per motor turn): output stage, the motor's pinion. */
  gears: [number, number];
  /** 0 = well insulated road car .. 1 = bare race shell. */
  level: number;
}

/**
 * Boxy profile of an imported car (`cars/<car>/profile.ts`, baked by scripts/car-model/side-profile.mjs): its side
 * outline extruded to `width` with the glass and lamps tagged (cars/shared/profile-body.ts). The car's fallback body
 * and a city-map street car (assets/builders/vehicles.ts).
 */
export interface CarProfile {
  /** Body width (m), the extrusion depth. */
  width: number;
  /** Front / rear axle z and the wheel radius (m) the arches are cut for. */
  axles: [number, number];
  wheel: number;
  /** Closed outline in model (z, y), flat [z0, y0, z1, y1, ...], counter-clockwise. */
  outline: number[];
  /** Greenhouse outline (z, y), same format: extruded a little wider than the body, 2 cm proud of the screens. */
  glass: number[];
  /** Left head / tail lamp box [x0, x1, y0, y1] seen from the front / rear (mirrored to the right side). */
  lamps: { front: number[]; rear: number[] };
}

export interface CarModelDef {
  /**
   * What the player can pick (menu order; the first is the default): the car's liveries, then plain colours - what this
   * model left the factory in, or the maker's classic colours on a race car. Saved and replayed by index: add at the end.
   */
  paints: readonly [CarPaint, ...CarPaint[]];
  rim: {
    color: string;
    spokes: number;
    /** 'spoke' = alloy rally wheel, 'steel' = pressed steel disc with hub cap. */
    style?: 'spoke' | 'steel';
    /** Brake caliper colour (default red); `false` = none (an old car whose wheel shows only the disc). */
    caliper?: string | false;
    /** 'satin' = duller alloy (lower metalness, rougher, less sky reflection), 'painted' = no metal; default polished. */
    finish?: 'polished' | 'satin' | 'painted';
  };
  /**
   * Window glass tint override (default: dark, 45% opaque). On an imported body it also replaces the opaque `glass`
   * part, so set it only when the model has a cockpit to see through the windows.
   */
  glass?: { color: number; opacity: number };
  /** The cockpit as modelled: with it (and see-through glass) the car gets its crew (game/car-crew.ts). */
  cockpit?: Cockpit;
  /** Paint finish: 'satin' = old weathered paint (rough, thin clearcoat). Default 'gloss'. */
  paintFinish?: 'gloss' | 'satin';
  /**
   * Car-specific rim + caliper geometry (axis X, outer face +X, see buildWheelGeometries). The returned `tire` is
   * ignored: every tyre comes from cars/shared/tyre-mesh.ts (size + tread per compound).
   */
  wheels?: (
    radius: number,
    width: number,
    /** Rim radius of the fitted tyre size. */
    barrel?: number,
  ) => { tire: BufferGeometry; rim: BufferGeometry; caliper: BufferGeometry };
  /**
   * Wheel GLB in public/models/cars/ (`rim` + `tyre` meshes in unit wheel space, made from STLs by
   * scripts/car-model/wheel-stl-to-glb.mjs, see cars/shared/stl-wheel.ts). Scaled to the physics wheel
   * size; replaces the procedural tyre + rim once loaded and adds a brake disc behind the open spokes.
   */
  wheelModel?: string;
  /**
   * Per-compound wheel: another wheel GLB (`model`) and / or rim colour for a tyre compound (the rest falls back to
   * `wheelModel` / `rim.color`) - e.g. the body's own alloy on tarmac, a black rim on gravel.
   */
  wheelByCompound?: Partial<
    Record<TyreFamily, { model?: string; rimColor?: string }>
  >;
  /** Road dust on the tyres' sidewalls and in the grooves (old road cars, see cars/shared/tyre-mesh.ts). */
  tyreDust?: boolean;
  /** Look of this car's coil-overs / struts on the setup screen (cars/shared/suspension-mesh.ts). */
  suspensionStyle: SuspensionStyle;
  /**
   * Rally door plate (car number + rally name, cars/shared/rally-badge.ts) - centre on the front door in
   * model space (m); the plate size is the same on every car (0.6 m wide). Placed by the rule in
   * scripts/car-model/door-plate.py: along the door between window line and sill, front edge under the mirror.
   */
  doorBadge: {
    z: number;
    y: number;
    /** Roll in the door plane, degrees, + = front edge down (a car whose lines slope). */ tilt?: number;
    /** Imported parts the plate also covers (material names, e.g. a `trim` moulding running across the door). */
    over?: string[];
  };
  /**
   * Hand-built body (see cars/zastava-101/body.ts). A car needs this or `profile`: it is the body when there is
   * no `gltf`, and the stand-in while / if the GLB fails.
   */
  custom?: CarCustomBody;
  /** Credit of a third-party part on a car without a `gltf` (car viewer; a `gltf` has its own). */
  credit?: string;
  /** Boxy side-outline extrusion: the fallback body of an imported car without a hand-built one. */
  profile?: CarProfile;
  /**
   * Optional imported model. Used instead of the `custom` / `profile` body when the file
   * exists in public/models/cars/ (see .claude/skills/rally-content "Imported models").
   * The procedural wheels are kept (they're driven by physics); GLB wheels are hidden.
   */
  gltf?: CarGltfDef;
  /** Draw hub uprights + wishbones + dampers behind the wheels (useful with open-arch imported bodies). */
  suspension?:
    boolean | { /** Damper colour (default gold). */ damper: string };
  /** Visible coil-overs + arms in empty wheel wells (cars/shared/corner-suspension.ts), sized per car. */
  cornerSuspension?: CornerSuspensionDef;
  /**
   * The imported model's own windscreen wipers, cut out of its parts at load so that they sweep (cars/shared/wipers.ts);
   * the windscreen's dust stays off the glass they sweep. Without it the wipers stay parked and the clear glass is a
   * generic pair of arcs.
   */
  wipers?: CarWipers;
}

/** The windscreen wipers of an imported model (cars/shared/wipers.ts). Body space, metres; measured on the model. */
export interface CarWipers {
  /** Material names of the parts the wipers are modelled in (`trim`). */
  parts: string[];
  /** How close to its lines a piece lies to be a wiper's (m; default 6 cm): less where nozzles sit under a blade. */
  reach?: number;
  /**
   * Our own arms and blades, built on the glass from `pivot` and `blade`, in place of the model's: for a model with
   * none, or whose own are fused into the scuttle (those the `lines` find are taken away).
   */
  build?: boolean;
  /**
   * The scuttle the wipers are modelled in one piece with, y = a + b·z + c·x² (body space): what of the pieces lies on
   * it (within 6 mm) stays.
   */
  scuttle?: [number, number, number];
  /** One to three (the glass shader takes three). */
  arms: WiperDef[];
}

export interface WiperDef {
  /** A point on the spindle's axis (the middle of the pivot's cap). */
  pivot: [number, number, number];
  /** The spindle's axis: the windscreen's normal at the wiper, out of the glass. */
  axis: [number, number, number];
  /**
   * Parked, seen from above (x, z): lines along the wiper's pieces (arm, blade, caps), and the blade's two ends. Every
   * piece of the parts lying wholly within `reach` of a wiper's lines is that wiper's.
   */
  lines?: [number, number][][];
  blade: [[number, number], [number, number]];
  /** How far the blade sweeps up the glass (degrees). */
  sweep: number;
  /** Parked in the middle of its sweep, swinging half of it each way (a single wiper upright in the middle). */
  centre?: boolean;
}

/** A painted piece cut out of a named part of the GLB (e.g. wing end plates out of the trim), see splitRecolor() in car-gltf.ts. */
export interface CarGltfRecolor {
  /** Material name of the part the triangles come from (`trim`). */
  part: string;
  /** Triangle centroids inside this box (model space, m: x0, x1, y0, y1, z0, z1) move to the coloured piece. */
  box: [number, number, number, number, number, number];
  /** Box test on |x| (a pair of mirrored pieces). */
  absX?: boolean;
  /** Paint colour (CSS), glossy like the body paint. */
  color: string;
  /** Only in this design; in any other the piece keeps its part's own material (default: see `recolor`). */
  design?: LiveryDesign;
}

export interface CarGltfDef {
  /**
   * Split tail lamps (part on the wing, part on the boot lid): lamp pieces inboard of |x| = this (m) are the boot-lid half,
   * dark as a running lamp, lit with the brake and white in reverse gear (CarModel.splitCentreLamps).
   */
  bootLamps?: number;
  /** Tail lamps inboard of |x| = this (m) are the reversing lamps: white lenses, lit in reverse gear only. */
  reverseLamps?: number;
  /** Scales the tail lamps' halo (a big flat lamp, such as the 190E's, needs more than the default 1 to read as lit by day). */
  tailHalo?: number;
  /** Strength of the white glow round the reversing lens (default 1). */
  reverseHalo?: number;
  /** The centre lamp (`splitCentreLamp`) has red and white LEDs: red with the brake, white in reverse gear (Mustang GT3, in its diffuser). */
  centreReverse?: boolean;
  /**
   * The head lamps are the model's chrome bowls (no separate bulb): chrome pieces in front of the centre of mass and inside
   * this [|x|0, |x|1, y0, y1] box (true = the profile's front lamp box) light up with the headlights (CarModel.splitHeadBowls); with `headBulbs` they glow from the bulbs out.
   */
  headBowls?: true | [number, number, number, number];
  /** Parts of the head lamp sheets inside this [|x|0, |x|1, y0, y1] box (body space) are lamps the game never lights (a high beam): they keep their day look with the lights on (CarModel.splitHeadExtras). */
  headDark?: [number, number, number, number];
  /**
   * The head lamps' bulbs / projector lenses ([|x|, y, z] centres, left side, mirrored): the model's pieces there light up
   * (CarModel.splitHeadBulbs). A 4th value is the lens's radius (m) where it is measured (the beam's near field, `LampHalos.mount`).
   */
  headBulbs?: ([number, number, number] | [number, number, number, number])[];
  /** Parts inside the `headBowls` box that glow from the `headBulbs` (default the chrome bowls and the lamp housing). */
  headScatter?: string[];
  /** How bright the `headScatter` parts glow (1 = default; a big open reflector needs less to show its shading). */
  scatterLevel?: number;
  /** One head lamp glare on each listed bulb (`headBulbs`) instead of one in the middle of each lamp (twin-bowl lamps). */
  bulbGlares?: boolean;
  /** Lamp parts drawn with another part's material instead (a drawn reflector map as plain chrome). */
  lampParts?: Record<string, string>;
  /** Body pieces wholly inside a head lamp cover are the lamp's housing (dark), not paint. */
  lampBody?: boolean;
  /** Cut-outs painted another colour in the car's own livery, the body colour in any other (wing end plates ...). */
  recolor?: CarGltfRecolor[];
  /** Parts in the colours of the car's own livery (wing blades ...): any other livery paints them in its body colour. */
  liveryParts?: string[];
  /** File name inside public/models/cars/, e.g. "skoda_rally.glb". */
  file: string;
  /** Attribution (CC-BY etc.) shown in the car viewer / menu. */
  credit: string;
  /** Extra yaw (rad) if the model's front isn't +Z. */
  rotationY?: number;
  /** Uniform scale; default = fit model length to physics.length (auto-fit only). */
  scale?: number;
  /** Fine offset after auto-fit (m, model space). */
  offset?: [number, number, number];
  /** Regex (case-insensitive) of node names to hide - default hides wheels / tyres / brakes. */
  hideNodes?: string;
  /**
   * false = the file is already in car model space (metres, y = 0 ground, z = 0 centre of mass,
   * +Z forward) - e.g. made by scripts/car-model/stl-to-glb.mjs - so it is not auto-fitted.
   */
  autoFit?: boolean;
  /** Livery painted at runtime onto the model's atlas UVs (replaces the file's materials). */
  atlas?: CarAtlas;
  /** Satin paint instead of glossy clearcoat (atlas models only). */
  matte?: boolean;
  /** Metallic paint (pearl / mica): more metal, glossier clearcoat, so the sky and ground show in the panels (atlas models only). */
  metallic?: boolean;
}

/** A body built by car-specific code (cars/shared/mesh-kit.ts). */
export interface CarCustomBody {
  /** Paint texture, drawn at runtime onto the `paint` geometry's UVs (px / atlas size, v down). */
  atlas: CarAtlas;
  /** DOM-free. `paint` = painted shell (atlas UVs); `parts` = everything else, per shared material. */
  build(def: CarDef): { paint: BufferGeometry; parts: CarPartGeometry };
}

/** A runtime-painted livery texture for a model with atlas UVs (imported or custom body). */
export interface CarAtlas {
  /** Canvas size (px). */
  width: number;
  height: number;
  /** Paint the whole atlas: `info.base` and the graphics of `info.design` over it. */
  paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void;
  /** The same picture in short steps (engine/slices.ts), for a car whose livery takes tens of ms to paint. */
  paintSteps?(
    ctx: CanvasRenderingContext2D,
    info: LiveryInfo,
  ): Generator<void, void>;
  /** What the crew wears with this livery: its colours and motif (default: a plain suit in the paint colour). */
  crew?(info: LiveryInfo): CrewLivery;
  /** Atlas px rect [x, y, w, h] painted black that renders matte (no clearcoat) - wheel arches. */
  matteRect?: [number, number, number, number];
  /** Box-projection layout of an STL car's atlas (model.source.json): lets the `profile` fallback wear the livery. */
  layout?: AtlasLayout;
}

/**
 * Where a crew sits in a car's own cockpit model, measured on it (scripts/car-model/cockpit.py prints the profiles):
 * model space, metres, y = 0 the ground, +Z the nose, +X the car's left. The two seats mirror each other.
 */
export interface Cockpit {
  /** Right-hand drive: the wheel (`wheel.at` x < 0) and the driver are on the car's right. */
  rhd?: boolean;
  seat: {
    /** Centre line of a seat from the car's (|x|), top of the cushion where one sits. */
    x: number;
    cushion: number;
    /** Front face of the backrest on the seat's centre line, low and high: [z, y, z, y]. */
    back: [number, number, number, number];
    /** How far both front seats are lowered in the car (m; a rally fit, for a crew in helmets under a low roof). */
    drop?: number;
    /** An imported model's parts that hold its seats: `drop` moves seat pieces of these alone, never the shell. */
    parts?: string[];
  };
  /**
   * Steering wheel: the centre of the rim, its radius (to the middle of the rim), how far it leans back (deg; 0 = upright).
   * `pull`: how far the wheel is brought back toward the driver on an extended boss (m, along its column), so that a
   * driver with their back in the seat reaches it; `column`: the model has no column behind the wheel, so one is added.
   */
  wheel: {
    at: [number, number, number];
    r: number;
    tilt: number;
    pull?: number;
    column?: boolean;
  };
  /** One seat only (a single-seater cockpit): no co-driver. */
  solo?: boolean;
  /** Lowest thing over the heads (headliner, roll cage), and the floor of the footwell. */
  roof: number;
  floor: number;
}
