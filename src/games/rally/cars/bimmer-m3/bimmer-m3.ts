import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { profile } from './profile';
import { bimmerM3Atlas } from './livery';

// RWD V8 coupe: drivetrain and suspension numbers are the car's own; the wheelbase, body size and tyres follow this mesh.
/** Body dimensions (also what the hull is fitted from); wheel radius = tyre overall radius. */
const BODY = {
  length: 4.61,
  width: 1.98,
  height: 1.4,
  comHeight: 0.48,
  // Reference radius (the model's hubs). Road tyres 245/40 R18 front, 265/40 R18 rear; 205/65 R16 gravel.
  wheelRadius: 0.33,
};

/** Summer road tyre against a rally competition tyre (PHYSICS.md "Tyre types"). */
const ROAD_TYRE = 0.82;
/** Mass of the car these suspension numbers were tuned on (kg); the E92 M3 weighs 1,680 kg. */
const TUNED_MASS = 1180;
const MASS = 1680;
/** Springs, dampers and bars x the mass ratio: the same ride frequency, damping ratio and roll angle at the real weight. */
const scale = (n: number): number => Math.round((n * MASS) / TUNED_MASS);

// Track 1.66 (Bimmer 1.64): the old wheel assembly is cut out of the mesh, so the 0.235 m tyre sits inside the flares (centre 0.83).
const FRONT: AxleDef = {
  z: 1.361,
  track: 1.66,
  spring: scale(78000),
  bump: scale(3680),
  rebound: scale(6620),
  travel: 0.14,
  antiRoll: scale(23833),
  handbrakeTorque: 0,
  steer: 1,
  grip: 1.1, // street tyres (245 / 40 R18); front grip keeps the RWD car turning at speed against its rear bias; surface-independent, so above ~1.14 the road-tyre M3 out-corners the Fabia on gravel (car-setup.test.ts)
  forceHeight: 0.3,
};

const REAR: AxleDef = {
  z: -1.361,
  track: 1.66,
  spring: scale(70000),
  bump: scale(3402),
  rebound: scale(6120),
  travel: 0.14,
  antiRoll: scale(15312),
  handbrakeTorque: 3000,
  steer: 0,
  // Rear bias: at 1.05 the RWD V8 spun on gravel under full throttle; 1.15 still did (tests/rally/car-setup.test.ts
  // "straight-line launch"). The tyre size factors act on both axles, so they do not replace this bias.
  grip: 1.3,
  forceHeight: 0.3,
};

/** E92 M3 brakes: 360 x 30 / 350 x 24 mm vented discs (PHYSICS.md "Brakes"). */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.36,
    thickness: 0.03,
    pad: 'sport',
    clamp: scale(12800), // pedal force tuned for ~36 m from 100 km/h on road tyres at 1,680 kg, ~64 % of it on the front axle
  },
  rear: {
    type: 'vented',
    diameter: 0.35,
    thickness: 0.024,
    pad: 'sport',
    clamp: scale(7500),
  },
};

/**
 * Bimmer M3 (`bimmer_m3`) - an E46 coupe (tuning / lowered street version) from a CC BY 1:33 single-shell print model,
 * labelled by segment-stl.py and converted by stl-to-glb.mjs (settings: model.source.json). Wears the M3 ALMS livery
 * (livery.ts), fitted to this body (DETAILS.md). Released (release.ts).
 */
export const bimmerM3: CarDef = {
  id: 'bimmer_m3',
  name: 'Bimmer M3',
  className: 'GT · RWD V8',
  pictureRoad: 'tarmac',
  description:
    'Lowered E46 coupe in race trim: V8 up front, all the power to the rear wheels.',
  sources: [
    {
      label: 'BMW E46 Coupe - Tuning - Model by Doomas3D (MakerWorld)',
      url: 'https://makerworld.com/en/models/2056872-bmw-e46-coupe-tuning-model',
      note: 'STL body + its own rim, converted to the in-game model; CC BY 4.0',
    },
    {
      label: 'Top Gear - E46 M3 GTR would be the ultimate track day toy',
      url: 'https://www.topgear.com/car-news/motorsport/e46-m3-gtr-would-be-ultimate-track-day-toy',
      note: 'model + livery reference (the road-going / race E46 M3 GTR)',
    },
    {
      label: 'BMW M - BMW M3 GTR and Need for Speed Most Wanted',
      url: 'https://www.bmw-m.com/en/topics/magazine-article-pool/bmw-m3-gtr-need-for-speed-most-wanted.html',
      note: 'model + livery reference (the blue / silver Most Wanted GTR scheme)',
    },
    {
      label:
        'BimmerLife - The M3 GTR took the American Le Mans Series by storm 25 years ago',
      url: 'https://bimmerlife.com/2026/08/11/the-m3-gtr-took-the-american-le-mans-series-by-storm-25-years-ago/',
      note: 'livery reference',
    },
  ],
  // Night headlights: 80s halogen.
  headlights: {
    power: 0.8,
    color: 0xffe5b8,
    angle: 0.45,
    penumbra: 0.7,
    spill: 0.22,
  },
  cameras: { hood: [1.11, 0.93], bumper: [0.53, 2.23] },
  // Flat-plane race V8 (P60 / P65 style, ~4 l: a high howl, not a burble), open race exhaust, individual throttle bodies, sequential race box.
  sound: {
    layout: 'v8flat',
    displacement: 4,
    exhaust: 0.9,
    intake: 0.75,
    pops: 0.6,
    gearWhine: 0.6,
    gearbox: 'sequential',
    cam: 0.3,
    roughness: 0.03,
    pipes: {
      header: 0.75,
      tail: 1.6,
      layout: 'dual',
      muffler: 0.15,
      exit: 'side',
    },
    cabin: 'stripped',
  },
  physics: {
    mass: MASS, // E92 M3 coupe curb weight (BMW USA)
    ...BODY,
    inertiaScale: 0.9,
    hardBumpStop: true,
    wheelWidth: 0.235,
    // Staggered like the V8 road M3 whose engine it has (E92: 245/40 R18 on 8.5J front, 265/40 R18 on 9.5J rear);
    // gravel runs one size.
    tyres: {
      size: { width: 0.245, aspect: 40, rim: 18, grade: ROAD_TYRE },
      byCompound: { gravel: { width: 0.205, aspect: 65, rim: 16 } },
      rear: {
        size: { width: 0.265, aspect: 40, rim: 18, grade: ROAD_TYRE },
        byCompound: { gravel: { width: 0.205, aspect: 65, rim: 16 } },
      },
    },
    wheelInertia: 1.6,
    maxSteerDeg: 30,
    front: FRONT,
    rear: REAR,
    setup: 'stiff',
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        soft: {
          front: scale(47000),
          rear: scale(42000),
          travel: 0.17,
          ride: 0.035,
        },
        medium: {
          front: scale(62000),
          rear: scale(55000),
          travel: 0.16,
          ride: 0.015,
        },
        stiff: {
          front: scale(78000),
          rear: scale(70000),
          travel: 0.14,
          ride: 0,
        },
      },
    ),
    engine: {
      torqueCurve: [
        [1000, 220],
        [2000, 300],
        [3000, 370],
        [4000, 420],
        [5000, 450],
        [6000, 445],
        [7000, 420],
        [7600, 395],
        [8200, 340],
      ],
      idleRpm: 1000,
      redlineRpm: 8000,
      inertia: 0.2,
      engineBrake: 75,
      launchRpm: 4500,
    },
    gearbox: {
      // Closer than the E92's 6-speed (4.055 ... 0.872, 3.846 final): with its short 1st and wide steps the RWD V8
      // spins up on loose gravel at full throttle even with TC (car-setup.test.ts "straight-line launch").
      ratios: [2.9, 2.05, 1.6, 1.3, 1.1, 0.95],
      reverse: 3.2,
      finalDrive: 4.2, // 6th gear tops out at the redline: ~256 km/h (setup screen)
      shiftTime: 0.1,
      efficiency: 0.9,
      upshiftRpm: 7700,
      downshiftRpm: 4800,
    },
    gearings: {
      short: { finalDrive: 4.8 },
      medium: { finalDrive: 4.2 },
      long: { finalDrive: 3.8 },
    },
    drivetrain: {
      frontSplit: 0,
      centerLock: 0,
      frontDiffLock: 0,
      rearDiffLock: 260,
    },
    brakes: BRAKES,
    dragArea: 0.8,
    downforceArea: 0.22,
    // Fitted to bimmer_m3.glb (tests/rally/hull-fit.test.ts prints the model's underside per zone): splitter / front
    // bumper 0.16 m, floor + sills 0.142 m, rear bumper 0.22 - 0.28 m above the ground at standard ride height (the body is
    // raised 7 cm over the lowered street pose: model.source.json `offset` - at 7 cm floor the autopilot beached on the test map,
    // and the wheels should sit low in the arches).
    hull: bodyHull(BODY, -0.105, [
      { x: [0, 0.5], z: 2.05, r: 0.16, bottom: 0.105 },
      { x: [0.72], z: 1.8, r: 0.22, bottom: 0.105 },
      { x: [0], z: 1.4, r: 0.22, bottom: 0.095 },
      { x: [0.72], z: 0.7, r: 0.22, bottom: 0.095 },
      { x: [0.72], z: 0, r: 0.22, bottom: 0.095 },
      { x: [0.72], z: -0.7, r: 0.22, bottom: 0.095 },
      { x: [0], z: -1.3, r: 0.22, bottom: 0.095 },
      { x: [0.72], z: -1.8, r: 0.22, bottom: 0.17 },
      { x: [0, 0.45], z: -2.2, r: 0.2, bottom: 0.185 },
    ]),
  },
  model: {
    paints: [
      { name: 'White and blue flag', base: '#e9e6dd', design: 'flag' },
      { name: 'Pixel blocks', base: '#ece4d8', design: 'blocks' },
      { name: 'Tricolour stripes', base: '#eeede8', design: 'tricolour' },
      { name: 'Alpine white', base: '#eceeec', finish: 'gloss' },
      { name: 'Light blue', base: '#1c7cc7', finish: 'gloss' },
      { name: 'Imola red', base: '#a3141c', finish: 'gloss' },
      { name: 'Phoenix yellow', base: '#c9a62c', finish: 'metallic' },
      { name: 'Titanium silver', base: '#9fa3a6', finish: 'metallic' },
      { name: 'Carbon black', base: '#15182a', finish: 'metallic' },
      { name: 'Mystic blue', base: '#2a4a78', finish: 'metallic' },
      { name: 'Oxford green', base: '#1c3a30', finish: 'metallic' },
    ],
    rim: { color: '#b8bcc2', spokes: 16, style: 'spoke', caliper: '#c8a040' },
    // The model's own 8-spoke rim with a lathed lip + barrel (stl-wheel-extract.py, `wheelRim` in model.source.json),
    // rescaled per tyre size (stl-wheel.ts); `rim` above is the procedural fallback.
    wheelModel: 'bimmer_m3_wheel.glb',
    suspensionStyle: 'race',
    cornerSuspension: {
      style: 'race',
      front: 'strut',
      rear: 'wishbone',
      topY: { front: 0.4, rear: 0.36 },
      topIn: { front: 0.2, rear: 0.22 },
      driven: ['rear'],
    },
    // Fallback body if the GLB can't load (and the street car of the city maps): profile.ts.
    profile,
    // Door plate by the rule (scripts/car-model/door-plate.py).
    doorBadge: { z: 0.27, y: 0.61, tilt: 1.9 },
    // The print model's wipers are fused into its scuttle: they go (the scuttle stays) and ours take their place
    // (cars/shared/wipers.ts `build`): the E46's pair, both parked toward the passenger side.
    wipers: {
      parts: ['trim'],
      build: true,
      scuttle: [1.4726, -0.6282, -0.2106],
      arms: [
        {
          pivot: [-0.01, 0.915, 0.9],
          axis: [-0.117, 0.845, 0.521],
          lines: [
            [
              [-0.76, 0.762],
              [-0.65, 0.803],
              [-0.55, 0.84],
              [-0.45, 0.864],
              [-0.35, 0.873],
              [-0.25, 0.882],
              [-0.1, 0.886],
              [0, 0.89],
            ],
          ],
          blade: [
            [-0.17, 0.83],
            [-0.6, 0.755],
          ],
          sweep: 90,
        },
        {
          pivot: [0.52, 0.895, 0.86],
          axis: [0.039, 0.848, 0.528],
          lines: [
            [
              [-0.1, 0.886],
              [0, 0.88],
              [0.2, 0.866],
              [0.4, 0.84],
              [0.56, 0.835],
            ],
          ],
          blade: [
            [0.42, 0.79],
            [-0.12, 0.815],
          ],
          sweep: 80,
        },
      ],
    },
    // No `suspension`: the mesh models its own arms / hubs inside closed wheel wells.
    gltf: {
      file: 'bimmer_m3.glb',
      credit:
        'Body + rims: "BMW E46 Coupe - Tuning - Model" by Doomas3D (MakerWorld, CC BY 4.0), converted + repainted',
      autoFit: false,
      // M3 ALMS livery (fitted to this mesh) + the matte black arch patch.
      atlas: bimmerM3Atlas,
      // Twin round bowls in one lamp sheet: each lit from its own bulb.
      headBowls: [0.38, 0.74, 0.54, 0.67],
      headBulbs: [
        [0.47, 0.605, 1.975],
        [0.65, 0.6, 1.89],
      ],
      headScatter: ['twinlamp'],
      bulbGlares: true,
    },
  },
};
