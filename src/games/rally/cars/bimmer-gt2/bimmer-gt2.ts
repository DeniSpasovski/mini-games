import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { profile } from './profile';
import { bimmerGt2Livery } from './livery';

// RWD V8 GT2 racer: the wheelbase, body size and tyres follow this mesh; engine and mass follow the E92 M3 GT2 (ALMS) race car:
// 357 kW (485 hp), 1,150 kg (BMW M, see README) - the torque curve peaks at 485 hp at ~7600 rpm.
/** Body dimensions (also what the hull is fitted from); wheel radius = tyre overall radius. */
/** Track slick on public-road tarmac (PHYSICS.md "Tyre grade"): ~1.4 g before the downforce builds. */
const SLICK = 0.83;

const BODY = {
  length: 4.67,
  width: 1.98,
  height: 1.26,
  comHeight: 0.46,
  // Reference radius (the model's hubs); the slicks are 30/66-18 front, 31/71-18 rear (rear 2.5 cm taller).
  wheelRadius: 0.334,
};

const FRONT: AxleDef = {
  z: 1.368,
  track: 1.6,
  spring: 92000,
  bump: 4200,
  rebound: 7560,
  travel: 0.13,
  antiRoll: 26000,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1.15,
  forceHeight: 0.3,
};

const REAR: AxleDef = {
  z: -1.368,
  track: 1.66,
  spring: 84000,
  bump: 3900,
  rebound: 7020,
  travel: 0.13,
  antiRoll: 17000,
  // x 1.076 with the taller rear slick (same brake force at the road, same balance).
  handbrakeTorque: 3000,
  steer: 0,
  grip: 1.6,
  forceHeight: 0.3,
};

/** GT2 brakes: 380 / 332 mm ducted iron discs, race pads (PHYSICS.md "Brakes"). */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.38,
    thickness: 0.032,
    pad: 'race',
    clamp: 11850,
    ducted: true,
  },
  rear: {
    type: 'vented',
    diameter: 0.332,
    thickness: 0.028,
    pad: 'race',
    clamp: 12500,
    ducted: true,
  },
};

/** On the white bonnet of the race liveries. */
const BONNET_NUMBER = { z: 1.45, height: 0.3, color: '#141518' };

/**
 * Bimmer GT2 (`bimmer_gt2`) - a wide-body E92 M3 racing prototype (splitter, big wing, diffuser) from a CC BY Sketchfab
 * model, split by material and converted by stl-to-glb.mjs (settings: model.source.json). Clean base livery (livery.ts).
 * Released (release.ts).
 */
export const bimmerGt2: CarDef = {
  id: 'bimmer_gt2',
  name: 'Bimmer GT2',
  className: 'GT2 · RWD V8',
  pictureRoad: 'tarmac',
  description:
    'Wide-body GT2 racer: race V8 up front, a big wing and all the power to the rear wheels.',
  sources: [
    {
      label: 'E92 Barnfind - Model by Tushar Singh (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/e92-barnfind-550c4113c2a34b0693e9ee6e7773d840',
      note: 'body + lamps, converted to the in-game model; CC BY 4.0',
    },
    {
      label: 'BMW M - BMW M3 E92, E90 and E93',
      url: 'https://www.bmw-m.com/en/topics/magazine-article-pool/bmw-m3-e92-e90-and-e93.html',
      note: 'specs reference (M3 GT2: 485 hp, 1,150 kg; road V8 8,300 rpm redline)',
    },
    {
      label: 'Racecar Engineering - BMW M3 GT2',
      url: 'https://www.racecar-engineering.com/cars/bmw-m3-gt2/',
      note: 'GT2 race car reference (article, looked at only)',
    },
  ],
  // Night headlights: rally lamps with driving lights.
  headlights: {
    power: 1.25,
    color: 0xfff6e6,
    angle: 0.38,
    penumbra: 0.4,
    spill: 0.2,
  },
  cameras: { hood: [1.11, 0.88], bumper: [0.51, 2.3] },
  // Flat-plane race V8 (P60 / P65 style, ~4 l), open race exhaust, sequential race box.
  sound: {
    layout: 'v8flat',
    displacement: 4,
    exhaust: 1,
    intake: 0.8,
    pops: 0.85,
    gearWhine: 0.85,
    gearbox: 'sequential',
    cam: 0.45,
    roughness: 0.03,
    pipes: {
      header: 0.75,
      tail: 1.7,
      layout: 'dual',
      muffler: 0.25,
      exit: 'side',
    },
    cabin: 'stripped',
  },
  physics: {
    mass: 1150,
    ...BODY,
    inertiaScale: 0.9,
    hardBumpStop: true,
    wheelWidth: 0.28,
    // Staggered like the race car: slicks 30/66-18 front / 31/71-18 rear (width cm / overall diameter cm - rim) =
    // 300/34 R18 / 310/41 R18. Rally compounds keep the taller rear; gravel runs one width (a wide tyre ploughs).
    tyres: {
      size: { width: 0.3, aspect: 34, rim: 18, grade: SLICK },
      byCompound: {
        mixed: { width: 0.245, aspect: 42, rim: 18 },
        gravel: { width: 0.235, aspect: 50, rim: 17 },
      },
      rear: {
        size: { width: 0.31, aspect: 41, rim: 18, grade: SLICK },
        byCompound: {
          mixed: { width: 0.265, aspect: 48, rim: 18 },
          gravel: { width: 0.235, aspect: 60, rim: 17 },
        },
      },
    },
    wheelInertia: 1.8,
    maxSteerDeg: 30,
    front: FRONT,
    rear: REAR,
    setup: 'stiff',
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        soft: { front: 56000, rear: 51000, travel: 0.16, ride: 0.035 },
        medium: { front: 74000, rear: 67000, travel: 0.145, ride: 0.015 },
        stiff: { front: 92000, rear: 84000, travel: 0.13, ride: 0 },
      },
    ),
    engine: {
      torqueCurve: [
        // 525 Nm at 5000, 357 kW (485 hp) at 7600 (was 382 kW / 512 hp).
        [1000, 270],
        [2000, 360],
        [3000, 440],
        [4000, 495],
        [5000, 525],
        [6000, 515],
        [7000, 480],
        [7600, 449],
        [8300, 395],
      ],

      idleRpm: 1000,
      redlineRpm: 8300,
      inertia: 0.2,
      engineBrake: 80,
      launchRpm: 4500,
    },
    gearbox: {
      ratios: [2.9, 2.05, 1.6, 1.3, 1.1, 0.95],
      reverse: 3.2,
      // x 1.076 with the taller rear slicks: the gear speeds stay (no published GT2 ratios to match).
      finalDrive: 4.52,
      shiftTime: 0.1,
      efficiency: 0.9,
      upshiftRpm: 8000,
      downshiftRpm: 4800,
    },
    gearings: {
      short: { finalDrive: 5.16 },
      medium: { finalDrive: 4.52 },
      long: { finalDrive: 4.09 },
    },
    drivetrain: {
      frontSplit: 0,
      centerLock: 0,
      frontDiffLock: 0,
      rearDiffLock: 280,
    },
    brakes: BRAKES,
    // GT2 wing and splitter, less than a modern GT3 (no published figure: estimate), ~280 kg at 200 km/h.
    dragArea: 1.0,
    downforceArea: 1.5,
    // Fitted to bimmer_gt2.glb (tests/rally/hull-fit.test.ts prints the model's underside per zone): splitter / floor 9 cm, rear 13 cm
    // above the ground (body lifted 6 cm: model.source.json `offset`, ~9 cm of hull clearance for the test map's dips).
    hull: bodyHull(BODY, -0.075, [
      { x: [0, 0.5], z: 2.1, r: 0.16, bottom: 0.09 },
      { x: [0.72], z: 1.8, r: 0.22, bottom: 0.09 },
      { x: [0], z: 1.4, r: 0.22, bottom: 0.094 },
      { x: [0.72], z: 0.7, r: 0.22, bottom: 0.094 },
      { x: [0.72], z: 0, r: 0.22, bottom: 0.094 },
      { x: [0.72], z: -0.7, r: 0.22, bottom: 0.094 },
      { x: [0], z: -1.3, r: 0.22, bottom: 0.094 },
      { x: [0.72], z: -1.8, r: 0.22, bottom: 0.13 },
      { x: [0, 0.45], z: -2.22, r: 0.2, bottom: 0.13 },
    ]),
  },
  model: {
    paints: [
      {
        name: 'Pixel blocks',
        base: '#e9e6dd',
        design: 'blocks',
        bonnetNumber: BONNET_NUMBER,
      },
      {
        name: 'White and blue flag',
        base: '#e9e6dd',
        design: 'flag',
        bonnetNumber: BONNET_NUMBER,
      },
      {
        name: 'Tricolour stripes',
        base: '#eeede8',
        design: 'tricolour',
        bonnetNumber: { ...BONNET_NUMBER, x: -0.3 }, // on the white beside them
      },
      { name: 'Chamonix white', base: '#eae8de', finish: 'gloss' },
      { name: 'Polaris silver', base: '#a8abad', finish: 'metallic' },
      { name: 'Golf yellow', base: '#eeb01c', finish: 'gloss' },
      { name: 'Inka orange', base: '#e8601a', finish: 'gloss' },
      { name: 'Verona red', base: '#a81a1e', finish: 'gloss' },
      { name: 'Taiga green', base: '#2c6b3c', finish: 'metallic' },
      { name: 'Fjord blue', base: '#4f7fa8', finish: 'metallic' },
    ],
    rim: { color: '#b8bcc2', spokes: 10, style: 'spoke', caliper: '#c8a040' },
    // Tarmac: the body model's own BBS alloy (bimmer_gt2_wheel.glb); mixed / gravel: the Bimmer M3 rim, painted black.
    wheelModel: 'bimmer_m3_wheel.glb',
    wheelByCompound: {
      tarmac: { model: 'bimmer_gt2_wheel.glb' },
      mixed: { rimColor: '#16171a' },
      gravel: { rimColor: '#16171a' },
    },
    suspensionStyle: 'gt',
    cornerSuspension: {
      style: 'gt',
      front: 'wishbone',
      rear: 'wishbone',
      topY: { front: 0.36, rear: 0.45 },
      topIn: { front: 0.22, rear: 0.22 },
      driven: ['rear'],
    },
    // Fallback body if the GLB can't load (and the street car of the city maps): profile.ts.
    profile,
    // Our own race cabin (scripts/car-model/bimmer-gt2/cabin.mjs): see-through glass shows it, and the driver.
    glass: { color: 0x141c24, opacity: 0.55 },
    cockpit: {
      seat: { x: 0.37, cushion: 0.35, back: [-0.45, 0.5, -0.55, 0.92] },
      wheel: { at: [0.37, 0.79, 0.2], r: 0.16, tilt: 14 },
      solo: true,
      roof: 1.2,
      floor: 0.245,
    },
    // Door plate by the rule (scripts/car-model/door-plate.py), 5 cm lower by eye (the tall side skirt lifts the rule's sill).
    doorBadge: { z: 0.28, y: 0.58, tilt: 2.5 },
    // The model has no wipers: ours (cars/shared/wipers.ts `build`), one long race wiper, its spindle under the bonnet's
    // rear edge.
    wipers: {
      parts: [],
      build: true,
      arms: [
        {
          pivot: [-0.1, 0.905, 0.815],
          axis: [0.081, 0.861, 0.502],
          blade: [
            [0, 0.765],
            [0.46, 0.7],
          ],
          sweep: 120,
        },
      ],
    },
    // No `suspension`: the wheel wells are closed by the liner (model.source.json `wheels`).
    gltf: {
      // E92 tail lamps: the outer half on the wing is the running lamp, the inner half on the boot lid lights with the
      // brake and is the reversing lamp.
      bootLamps: 0.53,
      file: 'bimmer_gt2.glb',
      credit:
        'Body: "E92 Barnfind" by Tushar Singh (Sketchfab, CC BY 4.0), converted + repainted',
      autoFit: false,
      atlas: bimmerGt2Livery,
      // Twin angel-eye bowls, a projector in each lighting its bowl (the housing round them stays dark).
      headBowls: [0.42, 0.79, 0.51, 0.65],
      headBulbs: [
        [0.535, 0.575, 1.89],
        [0.675, 0.585, 1.78],
      ],
      headScatter: ['chrome'],
      bulbGlares: true,
    },
  },
};
