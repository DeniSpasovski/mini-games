import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { BonnetNumber } from '../shared/rally-badge';
import type { CarDef } from '../shared/types';
import { citroenSaxoLivery } from './livery';
import { profile } from './profile';

/** Wheelbase 2.385 m (road car); ~62 % of the weight in front (estimate). */
const AXLE_F = 0.91;
const AXLE_R = AXLE_F - 2.385;

const BODY = {
  length: 3.74,
  width: 1.72,
  height: 1.33,
  comHeight: 0.43,
  wheelRadius: 0.305,
};

const FRONT: AxleDef = {
  z: AXLE_F,
  track: 1.47,
  spring: 42000,
  bump: 3100,
  rebound: 4800,
  travel: 0.14,
  antiRoll: 12000,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1.02,
  forceHeight: 0.31,
};

const REAR: AxleDef = {
  z: AXLE_R,
  track: 1.45,
  spring: 34000,
  bump: 2500,
  rebound: 3900,
  travel: 0.14,
  antiRoll: 9000,
  handbrakeTorque: 2000,
  steer: 0,
  grip: 1.08,
  forceHeight: 0.31,
};

/** Kit-car brakes (sizes are estimates): big vented fronts, small rears, racing pads, no ABS. */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.323,
    thickness: 0.028,
    pad: 'race',
    clamp: 13500,
  },
  rear: {
    type: 'solid',
    diameter: 0.247,
    thickness: 0.012,
    pad: 'race',
    clamp: 4600,
  },
};

const BONNET_NUMBER: BonnetNumber = {
  z: 0.95,
  height: 0.2,
  color: '#141517',
  disc: '#f4f2ec',
  ring: '#141517',
};

/**
 * Citroen Saxo (`citroen_saxo`): the front-drive 1.6 kit car (build: model.source.json).
 * Power and torque follow the works car (210 hp at 8,500 rpm, 190 Nm); gearing and brakes are estimates.
 */
export const citroenSaxo: CarDef = {
  id: 'citroen_saxo',
  name: 'Citroen Saxo',
  className: 'Kit car · FWD',
  pictureRoad: 'tarmac',
  description:
    'A small hatch with wide arches, a roll cage and a 1.6 that lives above 7,000 rpm. Front-wheel drive and very little weight.',
  sources: [
    {
      label: '"Citroen Saxo Race 1996-2004", uploaded by Merc_TV (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/citroen-saxo-race-1996-2004-4b5c440854be4053af333c2d47be0124',
      note: 'body and cockpit, converted and repainted; CC BY 4.0 as listed by the uploader, original author not confirmed',
    },
    {
      label: '"Ford Fiesta WRC" by kevin (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/ford-fiesta-wrc-8b3f0c6876c74c0480ca04e698582db3',
      note: 'wheel rim, converted to the in-game model; CC BY 4.0',
    },
  ],
  headlights: {
    power: 1,
    color: 0xf3f5ff,
    angle: 0.55,
    penumbra: 0.7,
    spill: 0.34,
  },
  cameras: { hood: [1.13, 0.46], bumper: [0.5, 1.74] },
  sound: {
    layout: 'i4',
    displacement: 1.6,
    exhaust: 0.9,
    intake: 0.9,
    pops: 0.6,
    gearWhine: 0.6,
    gearbox: 'sequential',
    cam: 0.8,
    roughness: 0.12,
    pipes: {
      header: 0.35,
      tail: 2.7,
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
    wheelWidth: 0.2,
    tyres: {
      size: { width: 0.205, aspect: 50, rim: 16 },
      byCompound: {
        gravel: { width: 0.185, aspect: 65, rim: 15 },
      },
    },
    wheelInertia: 1,
    maxSteerDeg: 33,
    front: FRONT,
    rear: REAR,
    setup: 'medium',
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        // Travel ends just before the tyres reach the wheel wells.
        soft: { front: 31000, rear: 25000, travel: 0.19, ride: 0.035 },
        medium: { front: 42000, rear: 34000, travel: 0.14, ride: 0 },
        stiff: { front: 55000, rear: 45000, travel: 0.1, ride: -0.025 },
      },
    ),
    engine: {
      // A kit-car 1.6 16v: about 210 hp at 8,500 rpm. The shape of the curve is an estimate.
      torqueCurve: [
        [2000, 105],
        [3500, 135],
        [5000, 164],
        [6000, 178],
        [7000, 190],
        [8000, 180],
        [8500, 176],
        [9000, 160],
        [9500, 135],
      ],
      idleRpm: 1500,
      redlineRpm: 9200,
      inertia: 0.08,
      engineBrake: 45,
      launchRpm: 6500,
    },
    gearbox: {
      // Close-ratio six-speed (estimate).
      ratios: [2.92, 2.14, 1.71, 1.43, 1.23, 1.08],
      reverse: 3.2,
      finalDrive: 4.93,
      shiftTime: 0.07,
      efficiency: 0.9,
      upshiftRpm: 8800,
      downshiftRpm: 6200,
    },
    drivetrain: {
      frontSplit: 1,
      centerLock: 0,
      frontDiffLock: 200,
      rearDiffLock: 0,
    },
    brakes: BRAKES,
    dragArea: 0.72,
    downforceArea: 0.3,
    // Fitted to citroen_saxo.glb (tests/rally/hull-fit.test.ts prints the model's underside per zone).
    hull: bodyHull(BODY, -0.2, [
      { x: [0, 0.55], z: 1.42, r: 0.22, bottom: 0.125 },
      { x: [0, 0.6], z: -0.28, r: 0.22, bottom: 0.12 },
      { x: [0, 0.55], z: -1.84, r: 0.22, bottom: 0.185 },
    ]),
  },
  model: {
    paints: [
      {
        name: 'Hill climb red',
        base: '#c3151c',
        design: 'own',
        rim: '#f2f2ef',
        bonnetNumber: BONNET_NUMBER,
      },
      {
        name: 'Blue and orange',
        base: '#17345f',
        finish: 'metallic',
        design: 'shards',
        rim: '#6b7076',
        bonnetNumber: BONNET_NUMBER,
      },
      {
        name: 'White and red',
        base: '#efeee9',
        finish: 'metallic',
        design: 'split',
        bonnetNumber: BONNET_NUMBER,
      },
      { name: 'Pearl white', base: '#efeee9', finish: 'metallic' },
      { name: 'Signal red', base: '#b01c1c' },
      { name: 'Yellow', base: '#e0a81c' },
      { name: 'Dark blue', base: '#1b2b4f', finish: 'metallic' },
    ],
    rim: { color: '#e6e7e9', spokes: 14, style: 'spoke', caliper: '#c0141c' },
    wheelModel: 'fiesta_wheel.glb',
    glass: { color: 0x2a343c, opacity: 0.4 },
    cockpit: {
      seat: { x: 0.33, cushion: 0.4, back: [-0.4, 0.45, -0.52, 0.95] },
      wheel: { at: [0.334, 0.807, 0.05], r: 0.165, tilt: 21 },
      roof: 1.28,
      floor: 0.24,
    },
    // Fallback body if the GLB can't load: profile.ts.
    profile,
    doorBadge: { z: 0.15, y: 0.606, tilt: 2.4 },
    cornerSuspension: {
      style: 'saxo',
      front: 'strut',
      rear: 'strut',
      topY: { front: 0.22, rear: 0.22 },
      topIn: { front: 0.14, rear: 0.14 },
      driven: ['front'],
    },
    suspensionStyle: 'saxo',
    gltf: {
      file: 'citroen_saxo.glb',
      credit:
        'Body: "Citroen Saxo Race 1996-2004", uploaded by Merc_TV, sketchfab.com/3d-models/citroen-saxo-race-1996-2004-4b5c440854be4053af333c2d47be0124, CC BY 4.0 as listed there, original author not confirmed (converted, repainted); wheel rim: "Ford Fiesta WRC" by kevin, sketchfab.com/3d-models/ford-fiesta-wrc-8b3f0c6876c74c0480ca04e698582db3, CC BY 4.0 (converted)',
      autoFit: false,
      atlas: citroenSaxoLivery,
      headScatter: ['headchrome'],
      scatterLevel: 0.6,
    },
  },
};
