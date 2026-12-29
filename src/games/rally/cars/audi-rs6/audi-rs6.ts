import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { profile } from './profile';
import { audiRs6Livery } from './livery';

/** RS6 Avant: wheelbase 2.928 m between the model's hubs; the front axle sits at z = 1.26 (front-engine AWD, ~57 % of the weight on the front). */
const AXLE_F = 1.26;
const AXLE_R = AXLE_F - 2.928;

/** Summer road tyre against a rally competition tyre (PHYSICS.md "Tyre types"). */
const ROAD_TYRE = 0.82;

/** Body dimensions (also what the hull is fitted from); wheel radius = front tyre overall radius (285/35 R21). */
const BODY = {
  length: 4.99,
  width: 1.95,
  height: 1.49,
  comHeight: 0.56,
  wheelRadius: 0.3665,
};

// Hubs of the model: front x +-0.823, rear x +-0.813 (the wheels are the game's own, with the model's rim, centred on them).
const FRONT: AxleDef = {
  z: AXLE_F,
  track: 1.646,
  spring: 56000,
  bump: 4200,
  rebound: 6700,
  travel: 0.2,
  antiRoll: 15000,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1.05,
  forceHeight: 0.4,
};

const REAR: AxleDef = {
  z: AXLE_R,
  track: 1.626,
  spring: 50000,
  bump: 3800,
  rebound: 6000,
  travel: 0.2,
  antiRoll: 9000,
  handbrakeTorque: 2800,
  steer: 0,
  grip: 1.1,
  forceHeight: 0.4,
};

/** RS6 brakes: 400 mm vented front, 370 mm vented rear steel discs, sport pads, ~34 m from 100 km/h on tarmac (PHYSICS.md "Brakes"). */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.4,
    thickness: 0.038,
    pad: 'sport',
    clamp: 22000,
  },
  rear: {
    type: 'vented',
    diameter: 0.37,
    thickness: 0.03,
    pad: 'sport',
    clamp: 11800,
  },
};

/**
 * Audi RS6 (`audi_rs6`) - the C8 RS6 Avant: a CC BY Sketchfab model kept as it is (own cockpit, lamps and rim, flat paint),
 * mapped to game parts by material (model.source.json).
 */
export const audiRs6: CarDef = {
  id: 'audi_rs6',
  name: 'Audi RS6',
  className: 'Performance estate · AWD V8',
  pictureRoad: 'tarmac',
  description:
    'A 600 hp estate: twin-turbo 4.0 litre V8, eight-speed automatic and permanent four-wheel drive. Very quick in a straight line, heavy to turn: brake early and let the quattro pull you out.',
  sources: [
    {
      label: '"Audi RS 6 Avant (C8)" by Mona x Supercars (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/audi-rs-6-avant-c8-99aa71f747b0453eb58334414d34397c',
      note: 'imported body, cockpit, lamps and rim (converted + repainted), CC BY 4.0',
    },
  ],
  // Night headlights: matrix LED.
  headlights: {
    power: 1.7,
    color: 0xeef4ff,
    angle: 0.36,
    penumbra: 0.3,
    spill: 0.22,
  },
  cameras: { hood: [1.17, 1], bumper: [0.61, 2.25] },
  // 4.0 litre twin-turbo V8 on a sports exhaust, eight-speed torque-converter automatic.
  sound: {
    layout: 'v8',
    displacement: 4,
    exhaust: 0.55,
    intake: 0.35,
    turbo: { antiLag: false, bov: 'recirc' },
    pops: 0.35,
    gearWhine: 0.1,
    gearbox: 'manual',
    cam: 0.1,
    roughness: 0.2, // the real one burbles a little at all revs
    pipes: {
      header: 0.3,
      tail: 4.6,
      layout: 'xpipe',
      muffler: 0.55,
      exit: 'rear',
    },
    cabin: 'road',
  },
  physics: {
    mass: 2075, // kerb weight, DIN
    ...BODY,
    inertiaScale: 1,
    wheelWidth: 0.285,
    // 285/35 R21 on tarmac; the mixed and gravel compounds run a taller sidewall.
    tyres: {
      size: { width: 0.285, aspect: 35, rim: 21, grade: ROAD_TYRE },
      byCompound: {
        mixed: { width: 0.275, aspect: 45, rim: 20 },
        gravel: { width: 0.245, aspect: 55, rim: 19 },
      },
    },
    wheelInertia: 2.4,
    maxSteerDeg: 30,
    front: FRONT,
    rear: REAR,
    setup: 'soft',
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        soft: { front: 56000, rear: 50000, travel: 0.2, ride: 0.02 },
        medium: { front: 74000, rear: 66000, travel: 0.17, ride: 0.005 },
        stiff: { front: 96000, rear: 86000, travel: 0.14, ride: -0.01 },
      },
    ),
    engine: {
      // 4.0 TFSI twin-turbo V8: 800 Nm from 2050 to 4500 rpm, 441 kW (600 hp) at 6000 - 6250.
      torqueCurve: [
        [1000, 420],
        [1500, 640],
        [2000, 780],
        [2500, 800],
        [4500, 800],
        [5000, 770],
        [5500, 735],
        [6000, 700],
        [6250, 675],
        [6800, 590],
        [7000, 520],
      ],
      idleRpm: 750,
      redlineRpm: 6800,
      inertia: 0.3,
      engineBrake: 70,
      launchRpm: 3600,
    },
    gearbox: {
      ratios: [4.714, 3.143, 2.106, 1.667, 1.285, 1.2, 1.1, 1.02],
      reverse: 3.317,
      finalDrive: 3.2,
      shiftTime: 0.15,
      efficiency: 0.88,
      upshiftRpm: 6400,
      downshiftRpm: 3400,
    },
    gearings: {
      short: { finalDrive: 3.6 },
      medium: { finalDrive: 3.2 },
      long: { finalDrive: 2.9 },
    },
    drivetrain: {
      // Torsen centre differential, 40 : 60 front : rear at rest.
      frontSplit: 0.4,
      centerLock: 160,
      frontDiffLock: 40,
      rearDiffLock: 120,
    },
    brakes: BRAKES,
    dragArea: 0.72,
    downforceArea: 0.05,
    hull: bodyHull(BODY, -0.28, [
      { x: [0, 0.5], z: 2.05, r: 0.16, bottom: 0.14 },
      { x: [0.72], z: 1.8, r: 0.22, bottom: 0.16 },
      { x: [0.72], z: 0.9, r: 0.22, bottom: 0.16 },
      { x: [0.72], z: 0, r: 0.22, bottom: 0.17 },
      { x: [0.72], z: -0.9, r: 0.22, bottom: 0.17 },
      { x: [0], z: -0.4, r: 0.22, bottom: 0.17 },
      { x: [0.72], z: -1.8, r: 0.22, bottom: 0.17 },
      { x: [0, 0.45], z: -2.35, r: 0.2, bottom: 0.2 },
    ]),
  },
  model: {
    paints: [
      { name: 'Dark grey', base: '#5c5f63', finish: 'metallic' },
      { name: 'Nardo grey', base: '#80858a' },
      { name: 'Glacier white', base: '#eceef0', finish: 'metallic' },
      { name: 'Florett silver', base: '#8f9397', finish: 'metallic' },
      { name: 'Tango red', base: '#9c141c', finish: 'metallic' },
      { name: 'Navarra blue', base: '#122a5e', finish: 'metallic' },
      { name: 'Mythos black', base: '#101216', finish: 'metallic' },
      { name: 'White and red', base: '#f1f2f3', design: 'own' },
      {
        name: 'White and yellow',
        base: '#dcdcd7',
        design: 'bars',
        rim: '#e4e4e0',
        finish: 'matte',
      },
    ],
    // The model's own rim (audi_rs6_wheel.glb), de-cambered and centred on the hub.
    rim: { color: '#9a9ea4', spokes: 5, style: 'spoke', caliper: '#b3201f' },
    wheelModel: 'audi_rs6_wheel.glb',
    suspensionStyle: 'estate',
    cornerSuspension: {
      style: 'road',
      front: 'wishbone',
      rear: 'wishbone',
      // The model's wheel wells are shallow (inner wall 0.23 m inboard of the hub): the coil-over is clamped on top of the upright and
      // its top mount sits just inside the wall, or most of it hides behind the wall.
      topY: { front: 0.52, rear: 0.5 },
      topIn: { front: 0.17, rear: 0.17 },
      damperOn: 'upright',
      driven: ['front', 'rear'],
    },
    // The model carries its own cockpit: see-through glass shows it.
    glass: { color: 0x141c24, opacity: 0.6 },
    // Seats, steering wheel and roof as modelled (scripts/car-model/cockpit.py): where the crew sits.
    cockpit: {
      seat: { x: 0.37, cushion: 0.43, back: [-0.27, 0.6, -0.51, 1.0] },
      wheel: { at: [0.38, 0.911, 0.177], r: 0.168, tilt: 24.2, pull: 0.04 },
      roof: 1.33,
      floor: 0.29,
    },
    // Fallback body if the GLB can't load (and the street car of the city maps): profile.ts.
    profile,
    // Door plate by the rule (scripts/car-model/door-plate.py), 5 cm forward by eye.
    doorBadge: { z: 0.2, y: 0.7, tilt: 2.6 },
    // The model's own wipers, measured on it: they sweep (cars/shared/wipers.ts).
    wipers: {
      parts: ['trim:2s'],
      arms: [
        {
          pivot: [0.15, 0.921, 0.975],
          axis: [0.06, 0.794, 0.605],
          lines: [
            [
              [0.065, 0.975],
              [0.122, 0.969],
              [0.185, 0.986],
            ],
            [
              [0.086, 0.957],
              [-0.114, 0.943],
            ],
            [
              [-0.066, 0.953],
              [-0.188, 0.919],
              [-0.41, 0.855],
            ],
            [
              [-0.519, 0.819],
              [-0.461, 0.833],
              [-0.408, 0.85],
            ],
            [
              [-0.253, 0.896],
              [-0.495, 0.817],
              [-0.735, 0.722],
            ],
            [
              [-0.73, 0.729],
              [-0.473, 0.82],
              [-0.256, 0.889],
            ],
            [
              [0.15, 0.975],
              [0.122, 0.969],
            ],
          ],
          blade: [
            [-0.253, 0.896],
            [-0.735, 0.722],
          ],
          sweep: 90,
        },
        {
          pivot: [0.65, 0.897, 0.875],
          axis: [0.192, 0.812, 0.551],
          lines: [
            [
              [0.535, 0.889],
              [0.602, 0.891],
              [0.679, 0.876],
            ],
            [
              [0.553, 0.867],
              [0.355, 0.866],
            ],
            [
              [0.359, 0.87],
              [0.264, 0.876],
              [0.173, 0.882],
            ],
            [
              [0.177, 0.888],
              [0.123, 0.885],
              [0.062, 0.879],
            ],
            [
              [0.401, 0.862],
              [0.08, 0.883],
              [-0.235, 0.906],
            ],
            [
              [0.395, 0.86],
              [0.046, 0.885],
              [-0.23, 0.902],
            ],
            [
              [0.65, 0.875],
              [0.679, 0.876],
            ],
          ],
          blade: [
            [0.401, 0.862],
            [-0.235, 0.906],
          ],
          sweep: 80,
        },
      ],
    },
    gltf: {
      // The three main light units of the lamp sheet (two top, the big bottom square; picked on the model): a glare on each.
      headBulbs: [
        [0.691, 0.71, 1.835],
        [0.772, 0.722, 1.778],
        [0.735, 0.653, 1.797],
      ],
      bulbGlares: true,
      file: 'audi_rs6.glb',
      credit:
        '"Audi RS 6 Avant (C8)" by Mona x Supercars, sketchfab.com/3d-models/audi-rs-6-avant-c8-99aa71f747b0453eb58334414d34397c, CC BY 4.0 (converted + repainted)',
      autoFit: false,
      atlas: audiRs6Livery,
    },
  },
};
