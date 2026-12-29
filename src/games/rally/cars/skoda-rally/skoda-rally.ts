import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { profile } from './profile';
import { skodaRallyLivery } from './livery';

/** Fabia R5 (2015-19): wheelbase 2.47 m (the model's 2.475), hubs at the tyre radius. */
const AXLE_F = 1.15;
const AXLE_R = AXLE_F - 2.475;

/** Body dimensions (also what the hull is fitted from); wheel radius = tyre overall radius. */
const BODY = {
  length: 4.0,
  width: 1.82,
  height: 1.46,
  comHeight: 0.52,
  wheelRadius: 0.321,
};

const FRONT: AxleDef = {
  z: AXLE_F,
  track: 1.58,
  spring: 34000,
  bump: 2400,
  rebound: 4320,
  travel: 0.26,
  antiRoll: 9000,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1,
  forceHeight: 0.3,
};

const REAR: AxleDef = {
  z: AXLE_R,
  track: 1.58,
  spring: 29000,
  bump: 2100,
  rebound: 3780,
  travel: 0.26,
  antiRoll: 6000,
  handbrakeTorque: 2800,
  steer: 0,
  grip: 1,
  forceHeight: 0.3,
};

/** Fabia R5 brakes: 355 / 300 mm vented discs on tarmac, the 300 mm kit on the 15 in gravel wheels (PHYSICS.md "Brakes"). */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.355,
    thickness: 0.032,
    pad: 'rally',
    clamp: 12000,
  },
  rear: {
    type: 'vented',
    diameter: 0.3,
    thickness: 0.028,
    pad: 'rally',
    clamp: 4750,
  },
};

const GRAVEL_BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.3,
    thickness: 0.028,
    pad: 'rally',
    clamp: 11950,
  },
  rear: {
    type: 'vented',
    diameter: 0.3,
    thickness: 0.028,
    pad: 'rally',
    clamp: 4650,
  },
};

/**
 * Skoda Rally - a Rally2-class hatch: the imported CC BY Fabia R5 body (`gltf`, DETAILS.md) with a
 * hand-built fallback body from public dimensions and press photos (blueprint.ts / body.ts /
 * paint.ts) for when the GLB is missing. Physics = an R5 package on the model's own 2.47 m
 * wheelbase.
 */
export const skodaRally: CarDef = {
  id: 'skoda_rally',
  name: 'Skoda Rally',
  className: 'R5 · AWD turbo',
  pictureRoad: 'gravel',
  description:
    'Fabia R5 (2015-19): 1.6 turbo with the 32 mm restrictor, 5-speed sequential, mechanical diffs, wide arches, roof scoop and wing. The Rally2 class before it was called Rally2.',
  sources: [
    {
      label: '"Skoda Fabia R5 Rally Car" by SenturyUK (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/skoda-fabia-r5-rally-car-fe062f0fd05e43a6a32a88a1aa39ef14',
      note: 'imported body (converted + repainted), CC BY 4.0',
    },
    {
      label: 'Skoda Motorsport - Fabia R5',
      url: 'https://www.skoda-motorsport.com/en/skoda-fabia-r5/',
      note: 'press photos + dimensions used as shape reference (no model, no logos)',
    },
  ],
  // Night headlights: rally lamps with driving lights.
  headlights: {
    power: 1.15,
    color: 0xfff3dc,
    angle: 0.38,
    penumbra: 0.45,
    spill: 0.2,
  },
  cameras: { hood: [1.11, 1.03], bumper: [0.57, 2.03] },
  // 1.6 turbo four, open rally exhaust, anti-lag, straight-cut sequential box. The pipe length and the quiet whistle
  // follow the bands of a rally car recorded from the roadside (strong 250-800 Hz from behind, little above 5 kHz).
  sound: {
    layout: 'i4',
    displacement: 1.6,
    exhaust: 0.85,
    intake: 0.4,
    turbo: { antiLag: true, bov: 'flutter', whistle: 0.25 },
    pops: 0.5,
    gearWhine: 0.9,
    gearbox: 'sequential',
    cam: 0.3,
    pipes: {
      header: 0.35,
      tail: 3.5,
      layout: 'single',
      muffler: 0.35,
      exit: 'rear',
    },
    cabin: 'stripped',
  },
  physics: {
    mass: 1230, // R5 minimum weight
    ...BODY,
    inertiaScale: 0.9,
    wheelWidth: 0.23,
    tyres: {
      size: { width: 0.205, aspect: 65, rim: 15 },
      byCompound: { tarmac: { width: 0.235, aspect: 40, rim: 18 } },
    },
    wheelInertia: 1.4,
    maxSteerDeg: 30,
    front: FRONT,
    rear: REAR,
    setup: 'soft',
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        soft: { front: 34000, rear: 29000, travel: 0.26, ride: 0.03 },
        medium: { front: 59000, rear: 48000, travel: 0.2, ride: 0 },
        stiff: { front: 98000, rear: 79000, travel: 0.15, ride: -0.02 },
      },
    ),
    engine: {
      // R5 level (1.6 turbo, 32 mm restrictor: ~400 Nm, ~280 hp at 5500). At the old 350 Nm the 450 Nm Bimmer M3 launched
      // harder on gravel (0-100 4.8 vs 5.2 s) and won the test map. 1.2x (420 Nm) is faster still, but
      // the limit driver then lands a 150 km/h crest on Jackie (~1.88 km) badly and spins.
      torqueCurve: [
        [1000, 184],
        [2000, 276],
        [3000, 368],
        [4000, 402],
        [5000, 391],
        [5500, 368],
        [6000, 328],
        [6700, 259],
      ],
      idleRpm: 950,
      redlineRpm: 6600,
      inertia: 0.22,
      engineBrake: 70,
      launchRpm: 4200,
    },
    gearbox: {
      ratios: [3.2, 2.2, 1.65, 1.3, 1.05],
      reverse: 3.3,
      finalDrive: 4.6,
      shiftTime: 0.12,
      efficiency: 0.88,
      upshiftRpm: 6300,
      downshiftRpm: 3900,
    },
    gearings: {
      short: { finalDrive: 5.2 },
      medium: { finalDrive: 4.6 },
      long: { finalDrive: 3.7 },
    },
    drivetrain: {
      // Mechanical diffs. A stiffer fixed-split centre (lock 220, split 0.45) was tried and made the
      // autopilot fail the Jackie stage (integration-tests/rally/stage-jackie.test.ts) - kept the proven numbers.
      frontSplit: 0.42,
      centerLock: 120,
      frontDiffLock: 80,
      rearDiffLock: 200,
    },
    brakes: BRAKES,
    gravelBrakes: GRAVEL_BRAKES,
    dragArea: 0.75,
    downforceArea: 0.1,
    // Fitted to the imported body (tests/rally/hull-fit.test.ts, which measures the GLB): splitter 0.12, flat floor 0.13 -
    // 0.15 between the axles, rear valance 0.20; the body spans z -1.99 .. 2.00 (COM-centred).
    hull: bodyHull(BODY, 0, [
      { x: [0, 0.6], z: 1.85, r: 0.16, bottom: 0.125 },
      { x: [0], z: 1.2, r: 0.22, bottom: 0.14 },
      { x: [0.5], z: 0.6, r: 0.25, bottom: 0.14 },
      { x: [0.5], z: 0, r: 0.25, bottom: 0.14 },
      { x: [0.5], z: -0.8, r: 0.25, bottom: 0.15 },
      { x: [0], z: -1.3, r: 0.22, bottom: 0.15 },
      { x: [0, 0.5], z: -1.8, r: 0.2, bottom: 0.2 },
    ]),
  },
  model: {
    paints: [
      { name: 'White and green', base: '#e9e6dd', design: 'own' },
      { name: 'Candy white', base: '#eceeed', finish: 'gloss' },
      { name: 'Rallye green', base: '#1c9a45', finish: 'metallic' },
      { name: 'Race blue', base: '#1a55b5', finish: 'metallic' },
      { name: 'Corrida red', base: '#b8141c', finish: 'gloss' },
      { name: 'Sprint yellow', base: '#f3c614', finish: 'gloss' },
      { name: 'Black magic', base: '#121316', finish: 'metallic' },
    ],
    rim: { color: '#e9e6dd', spokes: 16, style: 'spoke', caliper: '#a07a3c' },
    // The model's own rim (front-left, exported by the recipe in DETAILS.md), rescaled per tyre size (stl-wheel.ts).
    wheelModel: 'skoda_rally_wheel.glb',
    suspensionStyle: 'rally',
    glass: { color: 0x141c24, opacity: 0.6 },
    // Seats, steering wheel and roof as modelled (scripts/car-model/cockpit.py): where the crew sits.
    cockpit: {
      seat: { x: 0.33, cushion: 0.32, back: [-0.42, 0.55, -0.56, 1.0] },
      wheel: { at: [0.315, 0.848, 0.14], r: 0.161, tilt: 16.8 },
      roof: 1.36,
      floor: 0.25,
    },
    // Fallback body if the GLB can't load (and the street car of the city maps): profile.ts.
    profile,
    // Door plate by the rule (scripts/car-model/door-plate.py), tilt flattened by eye (the rule gives 2.4 deg).
    doorBadge: { z: 0.31, y: 0.64, tilt: 1 },
    // The model's wipers, measured on it: they sweep (cars/shared/wipers.ts).
    wipers: {
      parts: ['trim'],
      arms: [
        {
          pivot: [0.202, 0.914, 1.076],
          axis: [0.059, 0.799, 0.598],
          lines: [
            [
              [0.202, 1.076],
              [0.036, 1.075],
              [-0.255, 0.998],
              [-0.475, 0.849],
            ],
            [
              [-0.599, 0.759],
              [-0.289, 0.957],
            ],
          ],
          blade: [
            [-0.599, 0.759],
            [-0.289, 0.957],
          ],
          sweep: 98,
        },
        {
          pivot: [0.613, 0.929, 0.905],
          axis: [0.182, 0.829, 0.529],
          lines: [
            [
              [0.613, 0.905],
              [0.463, 0.956],
              [0.13, 0.992],
              [0.076, 0.968],
            ],
            [
              [-0.15, 0.988],
              [0.43, 0.926],
            ],
          ],
          blade: [
            [-0.15, 0.988],
            [0.43, 0.926],
          ],
          sweep: 85,
        },
      ],
    },
    // No procedural suspension: the imported model carries its own springs, dampers and arms (trim).
    // Imported body:
    // "Skoda Fabia R5 Rally Car" by SenturyUK, CC BY 4.0, converted by glb-to-parts-stl.py + stl-to-glb.mjs
    // (model.source.json) and painted at runtime (livery.ts).
    gltf: {
      file: 'skoda_rally.glb',
      credit:
        'Body: "Skoda Fabia R5 Rally Car" by SenturyUK, sketchfab.com/3d-models/skoda-fabia-r5-rally-car-fe062f0fd05e43a6a32a88a1aa39ef14, CC BY 4.0 (converted + repainted)',
      autoFit: false,
      matte: true,
      atlas: skodaRallyLivery,
      // The bulbs in the low and high beam bowls (measured on the model).
      headBowls: true,
      headBulbs: [
        [0.465, 0.625, 1.735],
        [0.605, 0.635, 1.61],
        [0.625, 0.59, 1.61],
      ],
      // One glare on each light, not one between them.
      bulbGlares: true,
      // Softer than the default: the red running light around the lens stays readable in reverse.
      reverseHalo: 0.4,
    },
  },
};
