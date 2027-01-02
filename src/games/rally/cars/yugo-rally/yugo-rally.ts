import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { BonnetNumber } from '../shared/rally-badge';
import type { CarDef } from '../shared/types';
import { yugoRallyLivery } from './livery';
import { profile } from './profile';

/** Wheelbase 2.15 m (published); engine and gearbox ahead of the driver: ~58 % of the weight in front (estimate). */
const AXLE_F = 0.9;
const AXLE_R = AXLE_F - 2.15;

const BODY = {
  length: 3.5,
  width: 1.69,
  height: 1.36,
  comHeight: 0.45,
  wheelRadius: 0.29,
};

const FRONT: AxleDef = {
  z: AXLE_F,
  track: 1.455,
  spring: 33000,
  bump: 2400,
  rebound: 3750,
  travel: 0.15,
  antiRoll: 8500,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1,
  forceHeight: 0.32,
};

const REAR: AxleDef = {
  z: AXLE_R,
  track: 1.465,
  spring: 25000,
  bump: 1950,
  rebound: 3050,
  travel: 0.15,
  antiRoll: 6500,
  handbrakeTorque: 1800,
  steer: 0,
  grip: 1.05,
  forceHeight: 0.32,
};

/** The Uno Turbo's (front 240 x 20 mm vented; the rear size is an estimate), with sport pads and ABS. */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.24,
    thickness: 0.02,
    pad: 'sport',
    clamp: 10200,
  },
  rear: {
    type: 'solid',
    diameter: 0.227,
    thickness: 0.011,
    pad: 'sport',
    clamp: 3900,
  },
};

const BONNET_NUMBER: BonnetNumber = {
  z: 0.86,
  height: 0.2,
  color: '#141517',
  disc: '#f4f2ec',
  ring: '#141517',
};

/**
 * Zastava Yugo Rally (`yugo_rally`) - the Yugo Koral 45 built up into a wide-arch rally car: engine, final drive and
 * brakes follow a real rally Yugo's sale sheet (1.4, 143 hp, 153 Nm, 12/53, Uno Turbo brakes, LSD), with a big wing. The body is a CC BY model with our rally kit on it
 * (scripts/car-model/yugo-rally/build.py -> model.source.json).
 */
export const yugoRally: CarDef = {
  id: 'yugo_rally',
  name: 'Zastava Yugo Rally',
  className: 'Historic rally · FWD',
  pictureRoad: 'gravel',
  description:
    'The little Yugo Koral with everything on it: wide arches full of mesh vents, a big wing, a roll cage and a 141 hp 1.4 that wants to be revved.',
  sources: [
    {
      label: '"Yugo Koral 55" by 3DDomino (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/yugo-koral-55-1e2dcf759a4f47f9b2832af5e3c9b85d',
      note: 'body shell, glass and lamps, with our own rally kit and cabin added; CC BY 4.0',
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
  cameras: { hood: [1.11, 0.62], bumper: [0.52, 1.7] },
  sound: {
    layout: 'i4',
    displacement: 1.4,
    exhaust: 0.9,
    intake: 0.9,
    pops: 0.6,
    gearWhine: 0.6,
    gearbox: 'manual',
    cam: 0.45,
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
    mass: 770,
    ...BODY,
    inertiaScale: 0.9,
    wheelWidth: 0.19,
    tyres: {
      size: { width: 0.185, aspect: 55, rim: 15 },
      byCompound: {
        tarmac: { width: 0.2, aspect: 50, rim: 15 },
        gravel: { width: 0.165, aspect: 65, rim: 15 },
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
        soft: { front: 26000, rear: 20000, travel: 0.2, ride: 0.03 },
        medium: { front: 33000, rear: 25000, travel: 0.15, ride: 0 },
        stiff: { front: 44500, rear: 34500, travel: 0.11, ride: -0.025 },
      },
    ),
    engine: {
      // A forged, naturally aspirated 1.4: 153 Nm and 143 hp (at 7000 rpm). The shape of the curve is an estimate.
      torqueCurve: [
        [1500, 92],
        [2500, 114],
        [3500, 131],
        [4500, 145],
        [5500, 153],
        [6500, 149],
        [7000, 143.5],
        [7500, 133],
        [8000, 115],
      ],
      idleRpm: 1100,
      redlineRpm: 7800,
      inertia: 0.09,
      engineBrake: 38,
      launchRpm: 5400,
    },
    gearbox: {
      // 12/53 final drive; the close ratios are an estimate of the "sport short" set.
      ratios: [2.75, 1.86, 1.42, 1.17, 1],
      reverse: 3.2,
      finalDrive: 53 / 12,
      shiftTime: 0.12,
      efficiency: 0.9,
      upshiftRpm: 7500,
      downshiftRpm: 5000,
    },
    drivetrain: {
      frontSplit: 1,
      centerLock: 0,
      frontDiffLock: 380,
      rearDiffLock: 0,
    },
    brakes: BRAKES,
    dragArea: 0.92,
    downforceArea: 0.5,
    // Fitted to yugo_rally.glb (tests/rally/hull-fit.test.ts prints the model's underside per zone).
    hull: bodyHull(BODY, -0.11, [
      { x: [0, 0.5], z: 1.42, r: 0.22, bottom: 0.16 },
      { x: [0, 0.6], z: -0.1, r: 0.22, bottom: 0.155 },
      { x: [0, 0.5], z: -1.6, r: 0.22, bottom: 0.175 },
    ]),
  },
  model: {
    paints: [
      {
        name: 'Red, blue and gold',
        base: '#eeebe4',
        finish: 'metallic',
        design: 'own',
        bonnetNumber: BONNET_NUMBER,
      },
      {
        name: 'Blue and teal shards',
        base: '#f0efeb',
        finish: 'metallic',
        design: 'shards',
        rim: '#e4e5e7',
        bonnetNumber: BONNET_NUMBER,
      },
      { name: 'Pearl white', base: '#eeebe4', finish: 'metallic' },
      { name: 'Signal red', base: '#b01c1c' },
      { name: 'Yellow', base: '#e0a81c' },
      { name: 'Light blue', base: '#5c8db8' },
      { name: 'Dark blue', base: '#1b2b4f', finish: 'metallic' },
    ],
    rim: { color: '#93764a', spokes: 14, style: 'spoke', caliper: '#c0141c' },
    wheelModel: 'fiesta_wheel.glb',
    glass: { color: 0x2a343c, opacity: 0.4 },
    // Our own cabin (kit.py: seats, dash, steering wheel, cage).
    cockpit: {
      seat: { x: 0.335, cushion: 0.4, back: [-0.505, 0.45, -0.625, 0.95] },
      wheel: { at: [0.335, 0.775, 0.09], r: 0.17, tilt: 24 },
      roof: 1.27,
      floor: 0.235,
    },
    // Fallback body if the GLB can't load: profile.ts.
    profile,
    doorBadge: { z: 0.06, y: 0.63 },
    wipers: {
      parts: [],
      build: true,
      arms: [
        {
          pivot: [0.36, 0.9, 0.55],
          axis: [0.06, 0.78, 0.62],
          blade: [
            [0.31, 0.52],
            [-0.13, 0.55],
          ],
          sweep: 95,
        },
        {
          pivot: [-0.12, 0.905, 0.575],
          axis: [-0.02, 0.78, 0.625],
          blade: [
            [-0.17, 0.55],
            [-0.58, 0.45],
          ],
          sweep: 95,
        },
      ],
    },
    cornerSuspension: {
      style: 'koral',
      front: 'strut',
      rear: 'strut',
      topY: { front: 0.22, rear: 0.22 },
      topIn: { front: 0.14, rear: 0.14 },
      driven: [],
    },
    suspensionStyle: 'koral',
    gltf: {
      file: 'yugo_rally.glb',
      credit:
        'Body: "Yugo Koral 55" by 3DDomino, sketchfab.com/3d-models/yugo-koral-55-1e2dcf759a4f47f9b2832af5e3c9b85d, CC BY 4.0 (converted, rally kit added, repainted); wheel rim: "Ford Fiesta WRC" by kevin, sketchfab.com/3d-models/ford-fiesta-wrc-8b3f0c6876c74c0480ca04e698582db3, CC BY 4.0 (converted)',
      autoFit: false,
      atlas: yugoRallyLivery,
      // Rear lamps painted section by section (deep fluted lenses) instead of the model's plain weave.
      lampParts: {
        tailweave: 'koraltail',
        amberweave: 'koralamber',
        reverselamp: 'koralreverse',
      },
      headBowls: [0.42, 0.66, 0.48, 0.65],
      headBulbs: [
        [0.5735, 0.5635, 1.428, 0.03],
        [0.4945, 0.5635, 1.428, 0.03],
      ],
      bulbGlares: true,
      headScatter: ['headchrome'],
      scatterLevel: 0.6,
    },
  },
};
