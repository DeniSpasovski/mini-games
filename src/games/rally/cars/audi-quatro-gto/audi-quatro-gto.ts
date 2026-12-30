import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { audiQuatroGtoLivery, GTO_WHITE } from './livery';
import { profile } from './profile';
import { buildTurbofanWheel } from './wheels';

/** Wheelbase 2.537 m (published); the engine hangs ahead of the front axle: ~53 % of the weight in front (estimate). */
const AXLE_F = 1.192;
const AXLE_R = AXLE_F - 2.537;

/** Track slick (PHYSICS.md "Tyre grade"), as on the game's GT cars. */
const SLICK = 0.83;

/** Published 4481 x 1999 x 1222 mm (also what the hull is fitted from); wheel radius = tyre overall radius. */
const BODY = {
  length: 4.48,
  width: 1.99,
  height: 1.22,
  comHeight: 0.42,
  wheelRadius: 0.31,
};

const FRONT: AxleDef = {
  z: AXLE_F,
  track: 1.64,
  spring: 84000,
  bump: 3800,
  rebound: 6840,
  travel: 0.13,
  antiRoll: 22000,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1.1,
  forceHeight: 0.28,
};

const REAR: AxleDef = {
  z: AXLE_R,
  track: 1.64,
  spring: 76000,
  bump: 3450,
  rebound: 6210,
  travel: 0.13,
  antiRoll: 18000,
  handbrakeTorque: 3000,
  steer: 0,
  grip: 1.15,
  forceHeight: 0.28,
};

/** Four-piston calipers on ventilated iron discs, cooled by the turbofan covers (sizes estimated, PHYSICS.md "Brakes"). */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.355,
    thickness: 0.032,
    pad: 'race',
    clamp: 15000,
    ducted: true,
  },
  rear: {
    type: 'vented',
    diameter: 0.33,
    thickness: 0.028,
    pad: 'race',
    clamp: 8200,
    ducted: true,
  },
};

/** Between the two louvred plates, as on the race car. */
const BONNET_NUMBER = { z: 1.13, height: 0.32, color: '#141518' };

/**
 * Audi Quattro GTO (`audi_quatro_gto`) - the 1989 90 quattro IMSA GTO: a silhouette racer with a five-cylinder turbo and
 * permanent four-wheel drive. The model is our own, built in code from published dimensions and photos
 * (scripts/car-model/audi-quatro-gto/build.py -> model.source.json).
 */
export const audiQuatroGto: CarDef = {
  id: 'audi_quatro_gto',
  name: 'Audi Quattro GTO',
  className: 'IMSA GTO · AWD turbo',
  pictureRoad: 'tarmac',
  description:
    'Audi 90 quattro IMSA GTO (1989): a tubular race chassis under wide composite bodywork, a 2.2 five-cylinder turbo with 720 hp, permanent four-wheel drive and a side-exit exhaust. The boost arrives late, then all at once.',
  sources: [
    {
      label: '"Mitsubishi Lancer Evolution 6" by vecarz (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/mitsubishi-lancer-evolution-6-wwwvecarzcom-c3d5dcd8ff724bc88c46760d92fc5188',
      note: 'gravel wheel rim, converted and repainted; CC BY 4.0',
    },
  ],
  // The road car's glass lamps (the race car mostly ran with covers over them).
  headlights: {
    power: 1.05,
    color: 0xfff1d8,
    angle: 0.37,
    penumbra: 0.45,
    spill: 0.2,
  },
  cameras: { hood: [1, 0.92], bumper: [0.5, 2.14] },
  // Five cylinders, one big turbo, a short open pipe out of the passenger door.
  sound: {
    layout: 'i5',
    displacement: 2.2,
    exhaust: 1,
    intake: 0.5,
    turbo: { antiLag: false, bov: 'flutter' },
    pops: 0.6,
    gearWhine: 0.6,
    gearbox: 'manual',
    cam: 0.5,
    // Open and short: from the turbo at the front straight out through the right door.
    pipes: {
      header: 0.45,
      tail: 1.8,
      layout: 'single',
      muffler: 0,
      exit: 'side',
    },
    cabin: 'stripped',
  },
  physics: {
    mass: 1207,
    ...BODY,
    inertiaScale: 0.95,
    wheelWidth: 0.285,
    // 14 in wide wheels: slicks as wide as the arches take; narrower wheels on the rally compounds.
    tyres: {
      size: { width: 0.32, aspect: 25, rim: 18, grade: SLICK },
      byCompound: {
        mixed: { width: 0.265, aspect: 41, rim: 16 },
        gravel: { width: 0.24, aspect: 50, rim: 15 },
      },
    },
    wheelInertia: 1.7,
    maxSteerDeg: 30,
    front: FRONT,
    rear: REAR,
    setup: 'stiff',
    // The lip runs 5 cm off the road: the softer set-ups lift it for rough ground.
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        soft: { front: 50000, rear: 45000, travel: 0.16, ride: 0.045 },
        medium: { front: 66000, rear: 60000, travel: 0.145, ride: 0.03 },
        stiff: { front: 84000, rear: 76000, travel: 0.13, ride: 0.015 },
      },
    ),
    engine: {
      // Published: 720 Nm at 6000, 530 kW (720 hp) at 7500. Little below 3500, where the turbo wakes up (estimate).
      torqueCurve: [
        [1000, 150],
        [2000, 220],
        [3000, 340],
        [4000, 540],
        [5000, 680],
        [6000, 720],
        [7000, 700],
        [7500, 675],
        [8000, 620],
      ],
      idleRpm: 1200,
      redlineRpm: 7900,
      inertia: 0.2,
      engineBrake: 65,
      launchRpm: 5500,
    },
    gearbox: {
      // Six-speed manual with one gear blanked off: five are used (ratios estimated for ~300 km/h in fifth).
      ratios: [2.6, 1.84, 1.41, 1.13, 0.93],
      reverse: 2.8,
      finalDrive: 3.1,
      shiftTime: 0.18,
      efficiency: 0.88,
      upshiftRpm: 7600,
      downshiftRpm: 5000,
    },
    gearings: {
      short: { finalDrive: 3.8 },
      medium: { finalDrive: 3.1 },
      long: { finalDrive: 2.75 },
    },
    drivetrain: {
      frontSplit: 0.45,
      centerLock: 140,
      frontDiffLock: 80,
      rearDiffLock: 200,
    },
    brakes: BRAKES,
    // Rear wing and flat floor: between the GT2 and the GT3 (estimate, none published).
    dragArea: 0.95,
    downforceArea: 1.6,
    // Fitted to audi_quatro_gto.glb (tests/rally/hull-fit.test.ts prints the model's underside per zone).
    hull: bodyHull(BODY, -0.18, [
      { x: [0, 0.55], z: 1.86, r: 0.18, bottom: 0.05 },
      { x: [0.8], z: 1.62, r: 0.18, bottom: 0.05 },
      { x: [0], z: 1.2, r: 0.22, bottom: 0.06 },
      { x: [0.75], z: 0.6, r: 0.22, bottom: 0.05 },
      { x: [0, 0.75], z: -0.1, r: 0.22, bottom: 0.05 },
      { x: [0.75], z: -0.8, r: 0.22, bottom: 0.05 },
      { x: [0], z: -1.3, r: 0.22, bottom: 0.06 },
      { x: [0, 0.6], z: -1.92, r: 0.2, bottom: 0.115 },
      { x: [0, 0.6], z: -2.18, r: 0.2, bottom: 0.18 },
    ]),
  },
  model: {
    paints: [
      {
        name: 'White, red and grey',
        base: GTO_WHITE,
        design: 'own',
        bonnetNumber: BONNET_NUMBER,
      },
      {
        name: 'White and yellow',
        base: '#dcdcd7',
        design: 'bars',
        finish: 'matte',
        bonnetNumber: BONNET_NUMBER,
      },
      // Paints of the Audi 80 of 1990 to 1995, with their factory codes.
      { name: 'Alpine white', base: '#eceeec' }, // L90E
      { name: 'Brilliant black', base: '#101113' }, // LY9B
      { name: 'Tornado red', base: '#a90f18' }, // LY3D
      { name: 'Laser red', base: '#c5161d' }, // LY3H
      { name: 'Toucan yellow', base: '#efb01f' }, // LY1H
      { name: 'Crystal silver', base: '#9da1a4', finish: 'metallic' }, // LY7T
      { name: 'Titanium grey', base: '#575a5e', finish: 'metallic' }, // LY7P
      { name: 'Amethyst grey', base: '#37353d', finish: 'metallic' }, // LZ4V
      { name: 'Indigo blue', base: '#1c2b45', finish: 'metallic' }, // LZ5U
      { name: 'Pearl blue', base: '#143f94', finish: 'metallic' }, // LZ5M
      { name: 'Teal green', base: '#0f4a4c', finish: 'metallic' }, // LZ6P
      { name: 'Ragusa green', base: '#173a32', finish: 'metallic' }, // LY6P
    ],
    rim: {
      color: '#e2e1dc',
      spokes: 12,
      style: 'spoke',
      caliper: '#4a4d53',
      finish: 'painted',
    },
    // Wide rims behind white turbofan covers (wheels.ts).
    wheels: buildTurbofanWheel,
    wheelByCompound: { gravel: { model: 'lancer_evo_6_wheel.glb' } },
    suspensionStyle: 'gto',
    glass: { color: 0x141c24, opacity: 0.5 },
    // One seat on the left (scripts/car-model/audi-quatro-gto/hard.py: seat, steering wheel, cage).
    cockpit: {
      solo: true,
      seat: { x: 0.36, cushion: 0.3, back: [-0.308, 0.3, -0.488, 0.86] },
      wheel: { at: [0.36, 0.68, 0.152], r: 0.165, tilt: 20 },
      roof: 1.17,
      floor: 0.09,
    },
    // Fallback body if the GLB can't load (and the street car of the city maps): profile.ts.
    profile,
    doorBadge: { z: 0.23, y: 0.555 },
    // The model's own long race wiper on a double arm, parked upright near the middle (hard.py `wiper`).
    wipers: {
      parts: ['rubber'],
      arms: [
        {
          pivot: [0.04, 0.83, 0.792],
          axis: [0, 0.862, 0.507],
          lines: [
            [
              [0.04, 0.82],
              [0.04, 0.792],
              [-0.05, 0.262],
            ],
          ],
          blade: [
            [0.02, 0.675],
            [-0.05, 0.262],
          ],
          sweep: 96,
          centre: true,
        },
      ],
    },
    gltf: {
      file: 'audi_quatro_gto.glb',
      credit:
        'own model, built in code from published dimensions and photos; gravel wheel: "Mitsubishi Lancer Evolution 6" by vecarz, sketchfab.com/3d-models/mitsubishi-lancer-evolution-6-wwwvecarzcom-c3d5dcd8ff724bc88c46760d92fc5188, CC BY 4.0 (converted + repainted)',
      autoFit: false,
      atlas: audiQuatroGtoLivery,
    },
  },
};
