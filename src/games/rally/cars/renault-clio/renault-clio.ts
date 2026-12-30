import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { renaultClioLivery } from './livery';
import { profile } from './profile';

/** Wheelbase 2.472 m (published); engine and gearbox ahead of the driver: ~60 % of the weight in front (estimate). */
const AXLE_F = 0.99;
const AXLE_R = AXLE_F - 2.47;

const BODY = {
  length: 3.72, // over the splitter and the exhaust
  width: 1.75,
  height: 1.37,
  comHeight: 0.44,
  wheelRadius: 0.3,
};

const FRONT: AxleDef = {
  z: AXLE_F,
  track: 1.5,
  spring: 42000,
  bump: 3000,
  rebound: 4700,
  travel: 0.14,
  antiRoll: 12000,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1,
  forceHeight: 0.3,
};

const REAR: AxleDef = {
  z: AXLE_R,
  track: 1.45,
  spring: 30000,
  bump: 2300,
  rebound: 3600,
  travel: 0.14,
  antiRoll: 8000,
  handbrakeTorque: 2200,
  steer: 0,
  grip: 1.05,
  forceHeight: 0.3,
};

/** Sizes are estimates for a front-wheel-drive kit car of its weight. */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.3,
    thickness: 0.028,
    pad: 'sport',
    clamp: 14500,
  },
  rear: {
    type: 'solid',
    diameter: 0.238,
    thickness: 0.012,
    pad: 'sport',
    clamp: 5000,
  },
};

/**
 * Renault Clio (`renault_clio`) - the Clio as the 1995 two-litre kit car: 255 hp at 8400 rpm, 247 Nm, 960 kg, front-wheel
 * drive (published figures; gear ratios and the torque curve's shape are estimates). The body is built by
 * scripts/car-model/renault-clio/build.py.
 */
export const renaultClio: CarDef = {
  id: 'renault_clio',
  name: 'Renault Clio',
  className: 'Kit car · FWD',
  pictureRoad: 'tarmac',
  description:
    'The two-litre kit car: wide arches, a deep front bumper and a naturally aspirated 2.0 that revs past 8000 through the front wheels.',
  sources: [
    {
      label: '"Renault Clio WiIlliams" by Nieve5677 (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/renault-clio-wiilliams-7bf1d649376f4fe59e1e2a61a1cff95e',
      note: 'body, glass and lamps (converted, our own kit added), CC BY as listed, origin not confirmed',
    },
    {
      label: '"Citroen Saxo Race 1996-2004" by Merc_TV (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/citroen-saxo-race-1996-2004-4b5c440854be4053af333c2d47be0124',
      note: 'cabin and roll cage, CC BY as listed, origin not confirmed',
    },
  ],
  headlights: {
    power: 1,
    color: 0xfff1cf,
    angle: 0.55,
    penumbra: 0.7,
    spill: 0.34,
  },
  cameras: { hood: [1.12, 0.66], bumper: [0.46, 1.69] },
  sound: {
    layout: 'i4',
    displacement: 2,
    exhaust: 0.95,
    intake: 1,
    pops: 0.5,
    gearWhine: 0.8,
    gearbox: 'sequential',
    cam: 0.6,
    roughness: 0.14,
    pipes: {
      header: 0.4,
      tail: 2.9,
      layout: 'single',
      muffler: 0.2,
      exit: 'rear',
    },
    cabin: 'stripped',
  },
  physics: {
    mass: 960,
    ...BODY,
    inertiaScale: 0.9,
    wheelWidth: 0.205,
    tyres: {
      size: { width: 0.205, aspect: 40, rim: 17 },
      byCompound: {
        tarmac: { width: 0.21, aspect: 43, rim: 17 },
        gravel: { width: 0.175, aspect: 65, rim: 15 },
      },
    },
    wheelInertia: 1.1,
    maxSteerDeg: 32,
    front: FRONT,
    rear: REAR,
    setup: 'medium',
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        soft: { front: 33000, rear: 24000, travel: 0.19, ride: 0.035 },
        medium: { front: 42000, rear: 30000, travel: 0.14, ride: 0 },
        stiff: { front: 56000, rear: 41000, travel: 0.1, ride: -0.02 },
      },
    ),
    engine: {
      // F7R 2.0 16V, naturally aspirated: 247 Nm at 5800 rpm and 255 hp at 8400 (published).
      torqueCurve: [
        [1500, 140],
        [2500, 172],
        [3500, 200],
        [4500, 228],
        [5800, 247],
        [7000, 237],
        [8400, 216],
        [9000, 190],
      ],
      idleRpm: 1200,
      redlineRpm: 8900,
      inertia: 0.1,
      engineBrake: 50,
      launchRpm: 6000,
    },
    gearbox: {
      ratios: [2.92, 2.17, 1.73, 1.44, 1.23, 1.08],
      reverse: 3.1,
      finalDrive: 4.6,
      shiftTime: 0.08,
      efficiency: 0.9,
      upshiftRpm: 8500,
      downshiftRpm: 6000,
    },
    drivetrain: {
      frontSplit: 1,
      centerLock: 0,
      frontDiffLock: 200,
      rearDiffLock: 0,
    },
    brakes: BRAKES,
    dragArea: 0.82,
    downforceArea: 0.4,
    // Fitted to renault_clio.glb (tests/rally/hull-fit.test.ts prints the model's underside per zone).
    hull: bodyHull(BODY, -0.19, [
      { x: [0, 0.55], z: 1.45, r: 0.22, bottom: 0.146 },
      { x: [0, 0.6], z: -0.1, r: 0.22, bottom: 0.14 },
      { x: [0, 0.5], z: -1.75, r: 0.22, bottom: 0.17 },
    ]),
  },
  model: {
    paints: [
      {
        name: 'Silver, blue and yellow',
        base: '#a3a9b1',
        finish: 'metallic',
        design: 'own',
      },
      {
        name: 'Sports blue',
        base: '#17418f',
        finish: 'metallic',
        rim: '#b8974e',
      },
      { name: 'Glacier white', base: '#eeebe4' },
      { name: 'Signal red', base: '#b01c1c' },
      { name: 'Sun yellow', base: '#e8b51a' },
      { name: 'Black', base: '#121315', finish: 'metallic' },
    ],
    rim: { color: '#e6e8ea', spokes: 16, style: 'spoke', caliper: '#c0141c' },
    wheelModel: 'renault_clio_wheel.glb',
    glass: { color: 0x26323b, opacity: 0.55 },
    // The race interior in the shell (seats, dash, steering wheel, cage).
    cockpit: {
      seat: { x: 0.35, cushion: 0.35, back: [-0.5, 0.55, -0.62, 1.0] },
      wheel: { at: [0.351, 0.815, 0.052], r: 0.169, tilt: 21 },
      roof: 1.3,
      floor: 0.19,
    },
    // Fallback body if the GLB can't load: profile.ts.
    profile,
    doorBadge: { z: 0.2, y: 0.58, tilt: 2.2 },
    wipers: {
      parts: [],
      build: true,
      arms: [
        {
          pivot: [0.37, 0.895, 0.745],
          axis: [0, 0.853, 0.522],
          blade: [
            [0.33, 0.69],
            [-0.08, 0.7],
          ],
          sweep: 95,
        },
        {
          pivot: [-0.13, 0.895, 0.755],
          axis: [0, 0.853, 0.522],
          blade: [
            [-0.18, 0.71],
            [-0.58, 0.65],
          ],
          sweep: 95,
        },
      ],
    },
    cornerSuspension: {
      style: 'road',
      front: 'strut',
      rear: 'axle',
      topY: { front: 0.22, rear: 0.22 },
      topIn: { front: 0.14, rear: 0.14 },
      driven: ['front'],
    },
    suspensionStyle: 'maxi',
    gltf: {
      file: 'renault_clio.glb',
      credit:
        'Body: "Renault Clio WiIlliams" by Nieve5677 (sketchfab.com/3d-models/renault-clio-wiilliams-7bf1d649376f4fe59e1e2a61a1cff95e) and cabin: "Citroen Saxo race" by Merc_TV (sketchfab.com/3d-models/citroen-saxo-race-1996-2004-4b5c440854be4053af333c2d47be0124), both listed CC BY, origin not confirmed; kit and wheels our own',
      autoFit: false,
      atlas: renaultClioLivery,
      // The main reflector of each lamp: the night glare sits on it.
      headBulbs: [[0.527, 0.597, 1.486]],
      bulbGlares: true,
    },
  },
};
