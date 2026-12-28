import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { subie22bLivery } from './livery';
import { profile } from './profile';

/** Body dimensions (also what the hull is fitted from); wheel radius = tyre overall radius (235/40 R17, the real size). */
const BODY = {
  length: 4.43,
  width: 1.77,
  height: 1.4,
  comHeight: 0.5,
  wheelRadius: 0.31,
};

// Wheelbase 2.54 m (the real car's 2.52 m, the model scaled to it), COM ~57 % over the front axle. Track 1.52 m = the model's wheel
// centres (the real car runs 1.48 / 1.50 m).
const FRONT: AxleDef = {
  z: 1.08,
  track: 1.52,
  spring: 38000,
  bump: 2600,
  rebound: 4680,
  travel: 0.22,
  antiRoll: 9000,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1,
  forceHeight: 0.3,
};

const REAR: AxleDef = {
  z: -1.46,
  track: 1.52,
  spring: 33000,
  bump: 2300,
  rebound: 4140,
  travel: 0.22,
  antiRoll: 6500,
  handbrakeTorque: 2600,
  steer: 0,
  grip: 1.02,
  forceHeight: 0.3,
};

/** 22B brakes: 294 x 24 / 290 x 18 mm vented discs (PHYSICS.md "Brakes"). */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.294,
    thickness: 0.024,
    pad: 'sport',
    clamp: 15850,
  },
  rear: {
    type: 'vented',
    diameter: 0.29,
    thickness: 0.018,
    pad: 'sport',
    clamp: 5350,
  },
};

/**
 * Subaru WRX STI 22B (`subie_22b`) - a 1998 blue coupe: 2.2 l turbo flat-four, five-speed box,
 * permanent AWD, 1,270 kg. Body: a CC BY Sketchfab 22B, split by material and converted by stl-to-glb.mjs (settings:
 * model.source.json); the raw download stays out of git.
 */
export const subie22b: CarDef = {
  id: 'subie_22b',
  name: 'Subaru WRX STI 22B',
  className: 'Group A · AWD',
  pictureRoad: 'gravel',
  description:
    'Wide-arched 90s turbo coupe: flat-four boxer rumble, grippy AWD, a little heavy on the nose.',
  sources: [
    {
      label: '"1998 Subaru Impreza 22B STi" by 007 (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/1998-subaru-impreza-22b-sti-62ce498bf3204ccbb875c8682ccd87b2',
      note: 'body, cockpit, lamps + wheel, converted to the in-game model; CC BY 4.0',
    },
    {
      label: 'STI - Impreza 22B',
      url: 'https://www.sti.jp/en/roadcars/1998/impreza-22b.html',
      note: 'specs reference (2.2 l, 280 PS, 5-speed AWD), looked at only',
    },
  ],
  // Night headlights: rally lamps with driving lights.
  headlights: {
    power: 1.0,
    color: 0xfff0d0,
    angle: 0.4,
    penumbra: 0.5,
    spill: 0.2,
  },
  cameras: { hood: [1.1, 0.8], bumper: [0.55, 2.02] },
  // 2.2 l boxer four with a turbo and a free-flowing exhaust: lumpy, unequal-length headers.
  sound: {
    layout: 'flat4',
    displacement: 2.2,
    exhaust: 0.8,
    intake: 0.4,
    turbo: { antiLag: false, bov: 'recirc' },
    pops: 0.35,
    gearWhine: 0.4,
    gearbox: 'manual',
    cam: 0.25,
    pipes: {
      header: 0.6,
      tail: 3.4,
      layout: 'single',
      muffler: 0.55,
      exit: 'rear',
    },
    cabin: 'road',
  },
  physics: {
    mass: 1270,
    ...BODY,
    inertiaScale: 0.9,
    hardBumpStop: true,
    wheelWidth: 0.235,
    tyres: {
      size: { width: 0.235, aspect: 40, rim: 17 },
      byCompound: { gravel: { width: 0.215, aspect: 55, rim: 16 } },
    },
    wheelInertia: 1.5,
    maxSteerDeg: 32,
    front: FRONT,
    rear: REAR,
    setup: 'medium',
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        soft: { front: 30000, rear: 26000, travel: 0.24, ride: 0.03 },
        medium: { front: 38000, rear: 33000, travel: 0.22, ride: 0.01 },
        stiff: { front: 56000, rear: 48000, travel: 0.18, ride: -0.01 },
      },
    ),
    engine: {
      // 280 PS (206 kW) at 6000 rpm, 363 Nm at 3200: turbo lag below ~2500, flat top.
      torqueCurve: [
        [1000, 130],
        [2000, 235],
        [3000, 360],
        [3200, 363],
        [4000, 358],
        [4500, 350],
        [5500, 335],
        [6000, 328],
        [6800, 285],
        [7400, 240],
      ],
      idleRpm: 900,
      redlineRpm: 7400,
      inertia: 0.2,
      engineBrake: 60,
      launchRpm: 4000,
    },
    gearbox: {
      ratios: [3.454, 2.062, 1.448, 1.088, 0.825],
      reverse: 3.416,
      finalDrive: 4.44,
      shiftTime: 0.2,
      efficiency: 0.9,
      upshiftRpm: 7000,
      downshiftRpm: 4200,
    },
    gearings: {
      short: { finalDrive: 4.9 },
      medium: { finalDrive: 4.44 },
      long: { finalDrive: 3.9 },
    },
    drivetrain: {
      // Viscous centre diff with a rear bias (35 / 65), limited-slip rear.
      frontSplit: 0.38,
      centerLock: 130,
      frontDiffLock: 50,
      rearDiffLock: 160,
    },
    brakes: BRAKES,
    dragArea: 0.78,
    downforceArea: 0.08,
    // Fitted to subie_22b.glb (tests/rally/hull-fit.test.ts prints the model's underside): flat floor and sills 0.13 - 0.14 m,
    // nose lip 0.135 m, tail 0.145 m.
    hull: bodyHull(BODY, -0.19, [
      { x: [0, 0.55], z: 1.85, r: 0.16, bottom: 0.135 },
      { x: [0], z: 1.2, r: 0.22, bottom: 0.13 },
      { x: [0.5], z: 0.6, r: 0.25, bottom: 0.13 },
      { x: [0.5], z: 0, r: 0.25, bottom: 0.13 },
      { x: [0.5], z: -0.8, r: 0.25, bottom: 0.13 },
      { x: [0], z: -1.4, r: 0.22, bottom: 0.13 },
      { x: [0, 0.5], z: -2.2, r: 0.2, bottom: 0.18 },
    ]),
  },
  model: {
    paints: [
      { name: 'Yellow crescent', base: '#1a56c0', design: 'swoosh' },
      { name: 'Sonic blue', base: '#1a56c0', finish: 'metallic' },
      { name: 'Feather white', base: '#eaebe8', finish: 'gloss' },
      { name: 'Light silver', base: '#8f9396', finish: 'metallic' },
      { name: 'Black mica', base: '#15171b', finish: 'metallic' },
    ],
    rim: {
      color: '#d8b24a',
      spokes: 6,
      style: 'spoke',
      caliper: '#c8102e',
      finish: 'satin',
    },
    // The model's own gold alloy (subie_22b_wheel.glb), de-cambered and centred on the hub, scaled to each compound's tyre.
    wheelModel: 'subie_22b_wheel.glb',
    // The model's cockpit shows through the windows.
    glass: { color: 0x141c24, opacity: 0.4 },
    // Seats, steering wheel and roof as modelled (scripts/car-model/cockpit.py): where the crew sits.
    cockpit: {
      rhd: true,
      seat: { x: 0.36, cushion: 0.39, back: [-0.45, 0.5, -0.57, 1.0] },
      wheel: { at: [-0.356, 0.81, 0.179], r: 0.174, tilt: 24.1, pull: 0.08 },
      roof: 1.32,
      floor: 0.22,
    },
    suspensionStyle: 'sti',
    cornerSuspension: {
      style: 'sti',
      front: 'strut',
      rear: 'strut',
      topY: { front: 0.42, rear: 0.36 },
      topIn: { front: 0.2, rear: 0.2 },
      driven: ['front', 'rear'],
    },
    // Fallback body if the GLB can't load: profile.ts.
    profile,
    // Door plate by the rule (scripts/car-model/door-plate.py).
    doorBadge: { z: 0.18, y: 0.6, tilt: 0.4 },
    // The model's own wipers, measured on it: they sweep (cars/shared/wipers.ts).
    wipers: {
      parts: ['trim'],
      arms: [
        {
          pivot: [-0.68, 0.875, 0.745],
          axis: [-0.193, 0.808, 0.557],
          lines: [
            [
              [-0.663, 0.734],
              [-0.464, 0.811],
            ],
            [
              [-0.232, 0.793],
              [-0.477, 0.809],
            ],
            [
              [-0.142, 0.783],
              [-0.202, 0.774],
              [-0.288, 0.749],
            ],
            [
              [-0.099, 0.776],
              [-0.144, 0.778],
              [-0.188, 0.765],
            ],
            [
              [0.172, 0.777],
              [-0.061, 0.772],
              [-0.296, 0.753],
            ],
            [
              [-0.197, 0.78],
              [-0.059, 0.79],
              [0.075, 0.786],
            ],
            [
              [0.068, 0.778],
              [0.023, 0.785],
              [-0.023, 0.777],
            ],
            [
              [0.166, 0.776],
              [0.074, 0.788],
              [0.017, 0.79],
            ],
            [
              [-0.056, 0.788],
              [-0.133, 0.79],
              [-0.236, 0.789],
            ],
            [
              [-0.68, 0.745],
              [-0.663, 0.734],
            ],
          ],
          blade: [
            [-0.296, 0.753],
            [0.172, 0.777],
          ],
          sweep: 65,
        },
        {
          pivot: [-0.15, 0.86, 0.865],
          axis: [-0.055, 0.788, 0.614],
          lines: [
            [
              [0.037, 0.866],
              [-0.154, 0.861],
            ],
            [
              [0.027, 0.86],
              [0.334, 0.82],
            ],
            [
              [0.333, 0.829],
              [0.467, 0.743],
            ],
            [
              [0.238, 0.796],
              [0.324, 0.783],
              [0.384, 0.771],
            ],
            [
              [0.423, 0.75],
              [0.38, 0.767],
              [0.335, 0.771],
            ],
            [
              [0.329, 0.781],
              [0.463, 0.747],
              [0.59, 0.704],
            ],
            [
              [0.678, 0.658],
              [0.457, 0.733],
              [0.23, 0.797],
            ],
            [
              [0.579, 0.693],
              [0.539, 0.715],
              [0.495, 0.727],
            ],
            [
              [0.671, 0.657],
              [0.588, 0.699],
              [0.535, 0.722],
            ],
            [
              [-0.15, 0.865],
              [-0.154, 0.861],
            ],
          ],
          blade: [
            [0.23, 0.797],
            [0.678, 0.658],
          ],
          sweep: 90,
        },
      ],
    },
    gltf: {
      file: 'subie_22b.glb',
      credit:
        '"1998 Subaru Impreza 22B STi" by 007, sketchfab.com/3d-models/1998-subaru-impreza-22b-sti-62ce498bf3204ccbb875c8682ccd87b2, CC BY 4.0 (converted + repainted)',
      autoFit: false,
      atlas: subie22bLivery,
      metallic: true,
    },
  },
};
