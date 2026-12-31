import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { ABARTH_NAVY, abarth500Livery } from './livery';
import { profile } from './profile';

/** Wheelbase 2.309 m (the model's; the road car: 2.300 m); transverse engine ahead of the axle: ~61 % in front. */
const AXLE_F = 0.9;
const AXLE_R = AXLE_F - 2.309;

const BODY = {
  length: 3.66,
  width: 1.74,
  height: 1.52,
  comHeight: 0.47,
  wheelRadius: 0.31,
};

const FRONT: AxleDef = {
  z: AXLE_F,
  track: 1.48,
  spring: 46000,
  bump: 3300,
  rebound: 5200,
  travel: 0.125,
  antiRoll: 12000,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1,
  forceHeight: 0.32,
};

const REAR: AxleDef = {
  z: AXLE_R,
  track: 1.47,
  spring: 34000,
  bump: 2500,
  rebound: 3900,
  travel: 0.125,
  antiRoll: 9000,
  handbrakeTorque: 2200,
  steer: 0,
  grip: 1.05,
  forceHeight: 0.32,
};

/** Vented front discs with four-piston calipers and solid rears, competition pads; sizes are estimates. */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.3,
    thickness: 0.026,
    pad: 'sport',
    clamp: 15000,
  },
  rear: {
    type: 'solid',
    diameter: 0.24,
    thickness: 0.011,
    pad: 'sport',
    clamp: 5200,
  },
};

/**
 * Abarth 500 (`abarth_500`) - the road Abarth 500 made into a rally car after the Abarth 500 R3T: 1.4 turbo (180 hp,
 * 300 Nm), 6-speed sequential, plated differential, 1,080 kg. The body is a CC BY model with our rally kit on it
 * (scripts/car-model/abarth-500/build.py -> model.source.json).
 */
export const abarth500: CarDef = {
  id: 'abarth_500',
  name: 'Abarth 500',
  className: 'R3T · FWD',
  pictureRoad: 'gravel',
  description:
    'A very short, very busy front-wheel-drive rally car: four lamps on its nose, a 180 hp turbo 1.4 and a six-speed sequential.',
  sources: [
    {
      label: '"Fiat 500 Abarth" by attix84work (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/fiat-500-abarth-c14dac5368f94dc886dbdd78e0cd9644',
      note: 'body, glass, lamps and front seats (converted, badges removed, repainted), CC BY 4.0',
    },
    {
      label: '"Skoda Fabia R5 Rally Car" by SenturyUK (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/skoda-fabia-r5-rally-car-fe062f0fd05e43a6a32a88a1aa39ef14',
      note: 'wheel rim (converted), CC BY 4.0',
    },
    {
      label: 'Stellantis Media - Abarth unveils stunning new 500 rally car',
      url: 'https://www.media.stellantis.com/uk-en/abarth/press/abarth-unveils-stunning-new-500-rally-car',
      note: 'specification reference (Abarth 500 R3T)',
    },
  ],
  headlights: {
    power: 1.15,
    color: 0xf3f5ff,
    angle: 0.6,
    penumbra: 0.7,
    spill: 0.36,
  },
  cameras: { hood: [1.37, 0.6], bumper: [0.45, 1.76] },
  sound: {
    layout: 'i4',
    displacement: 1.4,
    exhaust: 0.85,
    intake: 0.5,
    turbo: { antiLag: true, bov: 'flutter' },
    pops: 0.55,
    gearWhine: 0.85,
    gearbox: 'sequential',
    cam: 0.3,
    roughness: 0.1,
    pipes: {
      header: 0.35,
      tail: 2.6,
      layout: 'single',
      muffler: 0.3,
      exit: 'rear',
    },
    cabin: 'stripped',
  },
  physics: {
    mass: 1080,
    ...BODY,
    inertiaScale: 0.9,
    wheelWidth: 0.195,
    tyres: {
      size: { width: 0.195, aspect: 55, rim: 16 },
      byCompound: {
        tarmac: { width: 0.205, aspect: 45, rim: 17 },
        gravel: { width: 0.185, aspect: 65, rim: 15 },
      },
    },
    wheelInertia: 1.05,
    maxSteerDeg: 33,
    front: FRONT,
    rear: REAR,
    setup: 'medium',
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        // Travel ends just before the tyres reach the road car's arches.
        soft: { front: 36000, rear: 27000, travel: 0.165, ride: 0.03 },
        medium: { front: 46000, rear: 34000, travel: 0.125, ride: 0 },
        stiff: { front: 62000, rear: 46000, travel: 0.09, ride: -0.025 },
      },
    ),
    engine: {
      // The R3T's 1.4 turbo: 300 Nm at 3000, 180 hp at 5500. The rest of the curve is an estimate.
      torqueCurve: [
        [1000, 120],
        [2000, 235],
        [3000, 300],
        [4000, 288],
        [5000, 252],
        [5500, 233],
        [6000, 206],
        [6600, 170],
      ],
      idleRpm: 950,
      redlineRpm: 6500,
      inertia: 0.14,
      engineBrake: 50,
      launchRpm: 3800,
    },
    gearbox: {
      // Six close gears; the ratios are an estimate.
      ratios: [3.0, 2.12, 1.66, 1.36, 1.14, 0.96],
      reverse: 3.2,
      finalDrive: 4.4,
      shiftTime: 0.07,
      efficiency: 0.9,
      upshiftRpm: 6100,
      downshiftRpm: 3800,
    },
    drivetrain: {
      frontSplit: 1,
      centerLock: 0,
      // The lock acts once per physics step: frontDiffLock / wheelInertia / 240 stays under 1 (2 = the wheels swing apart).
      frontDiffLock: 200,
      rearDiffLock: 0,
    },
    brakes: BRAKES,
    dragArea: 0.72,
    downforceArea: 0.2,
    // Fitted to abarth_500.glb (tests/rally/hull-fit.test.ts prints the model's underside per zone).
    hull: bodyHull(BODY, -0.16, [
      { x: [0, 0.5], z: 1.49, r: 0.22, bottom: 0.2 },
      { x: [0, 0.6], z: -0.25, r: 0.22, bottom: 0.21 },
      { x: [0, 0.5], z: -1.75, r: 0.22, bottom: 0.25 },
    ]),
  },
  model: {
    paints: [
      { name: 'White, green and red', base: '#efeee9', design: 'own' },
      {
        name: 'Blue and yellow',
        base: ABARTH_NAVY,
        finish: 'metallic',
        design: 'own',
      },
      { name: 'Pearl white', base: '#eeebe4', finish: 'metallic' },
      { name: 'Racing grey', base: '#7c8288' },
      { name: 'Red', base: '#b01c1c' },
      { name: 'Yellow', base: '#e0a81c' },
      { name: 'Black', base: '#17181b', finish: 'metallic' },
    ],
    rim: { color: '#e8e8e6', spokes: 14, style: 'spoke', caliper: '#c0141c' },
    wheelModel: 'skoda_rally_wheel.glb',
    glass: { color: 0x2a343c, opacity: 0.4 },
    // The road car's front seats with our harnesses and cage (rally.py).
    cockpit: {
      seat: { x: 0.35, cushion: 0.53, back: [-0.41, 0.6, -0.55, 0.98] },
      wheel: { at: [0.342, 1.046, 0.142], r: 0.128, tilt: 23 },
      roof: 1.44,
      floor: 0.3,
    },
    // Fallback body if the GLB can't load: profile.ts.
    profile,
    doorBadge: { z: 0.11, y: 0.75, tilt: 1.5 },
    cornerSuspension: {
      style: 'scorpion',
      front: 'strut',
      rear: 'strut',
      topY: { front: 0.24, rear: 0.24 },
      topIn: { front: 0.14, rear: 0.14 },
      driven: [],
    },
    suspensionStyle: 'scorpion',
    gltf: {
      file: 'abarth_500.glb',
      credit:
        'Body: "Fiat 500 Abarth" by attix84work, sketchfab.com/3d-models/fiat-500-abarth-c14dac5368f94dc886dbdd78e0cd9644, CC BY 4.0 (converted, badges removed, rally kit added, repainted); wheel rim: "Skoda Fabia R5 Rally Car" by SenturyUK, sketchfab.com/3d-models/skoda-fabia-r5-rally-car-fe062f0fd05e43a6a32a88a1aa39ef14, CC BY 4.0 (converted)',
      autoFit: false,
      atlas: abarth500Livery,
      headBowls: [0.44, 0.69, 0.56, 0.89],
      headBulbs: [
        [0.5475, 0.774, 1.366, 0.03],
        [0.631, 0.632, 1.385, 0.02],
        [0.092, 0.718, 1.61, 0.03],
        [0.262, 0.708, 1.6, 0.03],
      ],
      bulbGlares: true,
      headScatter: ['headchrome'],
      scatterLevel: 0.6,
    },
  },
};
