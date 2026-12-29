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
  length: 4.52,
  width: 1.84,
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

// The road car's track.
const FRONT: AxleDef = {
  z: 1.361,
  track: 1.51,
  spring: scale(78000),
  bump: scale(3680),
  rebound: scale(6620),
  travel: 0.14,
  // Bars biased to the front: on the road car's track the loaded rear tyre gave up earlier under power (handling.test.ts).
  antiRoll: scale(31000),
  handbrakeTorque: 0,
  steer: 1,
  grip: 1.1, // street tyres (245 / 40 R18); front grip keeps the RWD car turning at speed against its rear bias; surface-independent, so above ~1.14 the road-tyre M3 out-corners the Fabia on gravel (car-setup.test.ts)
  forceHeight: 0.3,
};

const REAR: AxleDef = {
  z: -1.361,
  track: 1.525,
  spring: scale(70000),
  bump: scale(3402),
  rebound: scale(6120),
  travel: 0.14,
  antiRoll: scale(12250),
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
 * Bimmer M3 (`bimmer_m3`) - an E46 coupe from a CC BY Sketchfab model (MMC Works), labelled by glb-to-parts-stl.py and
 * converted by stl-to-glb.mjs (settings: model.source.json), with its own cabin, lamps and wheels. Wears the shared Bimmer
 * liveries (livery.ts), fitted to this body. Released (release.ts).
 */
export const bimmerM3: CarDef = {
  id: 'bimmer_m3',
  name: 'Bimmer M3',
  className: 'GT · RWD V8',
  pictureRoad: 'tarmac',
  description:
    'E46 coupe in race trim: V8 up front, all the power to the rear wheels.',
  sources: [
    {
      label: 'BMW M3 E46 by MMC Works (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/bmw-m3-e46-f1b00ff37d504629b10031da32bc7497',
      note: 'body, cabin and wheels, converted to the in-game model; CC BY 4.0',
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
  cameras: { hood: [1.13, 0.96], bumper: [0.5, 2.22] },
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
    // Fitted to bimmer_m3.glb (tests/rally/hull-fit.test.ts prints the model's underside per zone): the road car's
    // clearance, nose-down like the body: front bumper and sills about 0.145 m, rear bumper 0.23 m.
    hull: bodyHull(BODY, -0.105, [
      { x: [0, 0.5], z: 1.97, r: 0.16, bottom: 0.15 },
      { x: [0.68], z: 1.76, r: 0.2, bottom: 0.15 },
      { x: [0], z: 1.4, r: 0.22, bottom: 0.15 },
      { x: [0.66], z: 0.7, r: 0.22, bottom: 0.15 },
      { x: [0.66], z: 0, r: 0.22, bottom: 0.165 },
      { x: [0.66], z: -0.7, r: 0.22, bottom: 0.18 },
      { x: [0], z: -1.3, r: 0.22, bottom: 0.185 },
      { x: [0.66], z: -1.8, r: 0.22, bottom: 0.235 },
      { x: [0, 0.45], z: -2.15, r: 0.2, bottom: 0.265 },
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
    rim: { color: '#b8bcc2', spokes: 10, style: 'spoke', caliper: '#c8a040' },
    // The model's own wheel (scripts/car-model/bimmer-m3/rim.py), rescaled per tyre size (stl-wheel.ts); `rim` above is
    // the procedural fallback.
    wheelModel: 'bimmer_m3_wheel.glb',
    suspensionStyle: 'race',
    cornerSuspension: {
      style: 'race',
      front: 'strut',
      rear: 'wishbone',
      topY: { front: 0.25, rear: 0.32 },
      topIn: { front: 0.2, rear: 0.22 },
      driven: ['rear'],
    },
    // Fallback body if the GLB can't load (and the street car of the city maps): profile.ts.
    profile,
    // The model carries its own cabin: see-through glass shows it.
    glass: { color: 0x141c24, opacity: 0.55 },
    // Seats, steering wheel and roof as modelled (scripts/car-model/cockpit.py): where the crew sits.
    cockpit: {
      seat: { x: 0.37, cushion: 0.439, back: [-0.266, 0.612, -0.439, 1.014] },
      wheel: { at: [0.348, 0.894, 0.276], r: 0.183, tilt: 24.3 },
      roof: 1.299,
      floor: 0.321,
    },
    // Door plate by the rule (scripts/car-model/door-plate.py).
    doorBadge: { z: 0.246, y: 0.72, tilt: 1.1 },
    // The model's own wipers, measured on it: they sweep (cars/shared/wipers.ts).
    wipers: {
      parts: ['trim'],
      arms: [
        {
          pivot: [-0.02, 0.94, 0.96],
          axis: [-0.187, 0.852, 0.488],
          lines: [
            [
              [-0.016, 0.941],
              [-0.024, 0.978],
            ],
            [
              [-0.011, 0.978],
              [-0.151, 0.951],
              [-0.368, 0.886],
              [-0.454, 0.835],
            ],
            [
              [-0.65, 0.734],
              [-0.241, 0.892],
            ],
          ],
          blade: [
            [-0.241, 0.892],
            [-0.65, 0.734],
          ],
          sweep: 90,
        },
        {
          pivot: [0.493, 0.921, 0.897],
          axis: [0.001, 0.877, 0.482],
          lines: [
            [
              [0.489, 0.878],
              [0.496, 0.916],
            ],
            [
              [0.51, 0.91],
              [0.356, 0.932],
              [0.11, 0.947],
              [0.002, 0.921],
            ],
            [
              [-0.196, 0.905],
              [0.21, 0.907],
            ],
          ],
          blade: [
            [0.21, 0.907],
            [-0.196, 0.905],
          ],
          sweep: 80,
        },
      ],
    },
    gltf: {
      file: 'bimmer_m3.glb',
      credit:
        'Body + wheels: "BMW M3 E46" by MMC Works (Sketchfab, CC BY 4.0), converted, repainted, arches flared, bonnet raised',
      autoFit: false,
      // The shared Bimmer liveries, fitted to this mesh (livery.ts).
      atlas: bimmerM3Atlas,
      // Twin lamps: each chrome bowl glows out from its bulb, the angel eye rings light with it.
      headBowls: [0.32, 0.78, 0.548, 0.698],
      headBulbs: [
        [0.438, 0.625, 1.875],
        [0.588, 0.623, 1.815],
      ],
      bulbGlares: true,
    },
  },
};
