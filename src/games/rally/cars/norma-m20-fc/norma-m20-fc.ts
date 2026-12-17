import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { profile } from './profile';
import { NORMA_RED, normaM20FcLivery } from './livery';

/** Wheelbase 2.735 m (the maker's drawing); mid engine, ~42 % of the weight on the front axle. */
const AXLE_F = 1.586;
const AXLE_R = AXLE_F - 2.735;

/** Track slick against a rally competition tyre (PHYSICS.md "Tyre types"). */
const SLICK = 1.12;

/** Body dimensions (also what the hull is fitted from); wheel radius = front tyre overall radius. */
const BODY = {
  length: 4.7,
  width: 1.87,
  height: 1.07,
  comHeight: 0.3,
  // 13 in wheels: front slick 575 mm tall, rear 600 mm.
  wheelRadius: 0.2875,
};

const FRONT: AxleDef = {
  z: AXLE_F,
  track: 1.61,
  spring: 43000,
  bump: 1900,
  rebound: 3400,
  travel: 0.07,
  antiRoll: 14000,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1.15,
  forceHeight: 0.2,
};

const REAR: AxleDef = {
  z: AXLE_R,
  track: 1.56,
  spring: 60000,
  bump: 2650,
  rebound: 4700,
  travel: 0.07,
  antiRoll: 9000,
  handbrakeTorque: 1800,
  steer: 0,
  grip: 1.5,
  forceHeight: 0.2,
};

/** Four-piston calipers on floating steel discs, 280 x 18 mm at both ends, race pads (PHYSICS.md "Brakes"). */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.28,
    thickness: 0.018,
    pad: 'race',
    clamp: 6200,
    ducted: true,
  },
  rear: {
    type: 'vented',
    diameter: 0.28,
    thickness: 0.018,
    pad: 'race',
    clamp: 5200,
    ducted: true,
  },
};

/**
 * Norma M20 FC (`norma_m20_fc`) - open two-litre sports prototype (class CN) as raced in hill climbs. The model is our own,
 * built in code from the maker's drawings and photos (scripts/car-model/norma-m20-fc/build.py -> model.source.json).
 */
export const normaM20Fc: CarDef = {
  id: 'norma_m20_fc',
  name: 'Norma M20 FC',
  className: 'CN prototype · RWD',
  description:
    'Open carbon sports prototype built for hill climbs and circuits: a 2.0 litre four behind the driver, a six-speed paddle-shift sequential box, slicks and a full-width wing on 570 kg.',
  // Night headlights: one projector under a clear cover in each front wing.
  headlights: {
    power: 1.1,
    color: 0xf2f4ff,
    angle: 0.36,
    penumbra: 0.4,
    spill: 0.18,
  },
  // 2.0 l naturally aspirated four on throttle bodies, open race exhaust, sequential race box.
  sound: {
    layout: 'i4',
    displacement: 2.0,
    exhaust: 1,
    intake: 0.9,
    pops: 0.5,
    gearWhine: 0.9,
    gearbox: 'sequential',
    cam: 0.8,
  },
  physics: {
    mass: 570,
    ...BODY,
    inertiaScale: 0.85,
    hardBumpStop: true,
    wheelWidth: 0.225,
    // Slicks 250/575-13 front, 270/600-13 rear; the rally compounds are 13 in sizes of the same height.
    tyres: {
      size: { width: 0.25, aspect: 49, rim: 13, grade: SLICK },
      byCompound: {
        mixed: { width: 0.205, aspect: 60, rim: 13 },
        gravel: { width: 0.18, aspect: 68, rim: 13 },
      },
      rear: {
        size: { width: 0.27, aspect: 50, rim: 13, grade: SLICK },
        byCompound: {
          mixed: { width: 0.225, aspect: 60, rim: 13 },
          gravel: { width: 0.185, aspect: 70, rim: 13 },
        },
      },
    },
    wheelInertia: 0.9,
    maxSteerDeg: 24,
    front: FRONT,
    rear: REAR,
    setup: 'stiff',
    // Low at every setting (a prototype's floor runs a few centimetres off the road).
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        soft: { front: 26000, rear: 36000, travel: 0.09, ride: 0.02 },
        medium: { front: 34000, rear: 47000, travel: 0.08, ride: 0.01 },
        stiff: { front: 43000, rear: 60000, travel: 0.07, ride: 0 },
      },
    ),
    engine: {
      // 2.0 l NA four in CN trim: ~240 Nm at 7000, ~194 kW (260 hp) at 8200.
      torqueCurve: [
        [1500, 130],
        [3000, 172],
        [4000, 192],
        [5000, 212],
        [6000, 230],
        [7000, 240],
        [7600, 237],
        [8200, 226],
        [8600, 208],
      ],
      idleRpm: 1200,
      redlineRpm: 8600,
      inertia: 0.09,
      engineBrake: 38,
      launchRpm: 5500,
    },
    gearbox: {
      ratios: [2.75, 2.06, 1.63, 1.36, 1.2, 1.095],
      reverse: 3.0,
      finalDrive: 3.4,
      shiftTime: 0.06,
      efficiency: 0.92,
      upshiftRpm: 8300,
      downshiftRpm: 5800,
    },
    gearings: {
      short: { finalDrive: 3.9 },
      medium: { finalDrive: 3.4 },
      long: { finalDrive: 3.0 },
    },
    drivetrain: {
      frontSplit: 0,
      centerLock: 0,
      frontDiffLock: 0,
      rearDiffLock: 180,
    },
    brakes: BRAKES,
    dragArea: 0.75,
    downforceArea: 0.75,
    // Fitted to norma_m20_fc.glb (tests/rally/hull-fit.test.ts prints the model's underside per zone).
    hull: bodyHull(BODY, 0.19, [
      { x: [0, 0.6], z: 2.3, r: 0.14, bottom: 0.076 },
      { x: [0.72], z: 2.1, r: 0.18, bottom: 0.076 },
      { x: [0, 0.4], z: 1.4, r: 0.2, bottom: 0.06 },
      { x: [0.72], z: 0.7, r: 0.2, bottom: 0.032 },
      { x: [0], z: 0.6, r: 0.2, bottom: 0.032 },
      { x: [0.72], z: -0.2, r: 0.2, bottom: 0.032 },
      { x: [0], z: -0.3, r: 0.2, bottom: 0.032 },
      { x: [0, 0.4], z: -1.2, r: 0.2, bottom: 0.032 },
      { x: [0.19, 0.5], z: -1.72, r: 0.2, bottom: 0.04 },
    ]),
  },
  model: {
    paint: NORMA_RED,
    rim: { color: '#17181a', spokes: 10, style: 'spoke', caliper: '#b8bcc2' },
    suspensionStyle: 'proto',
    // No drawn corner suspension: on this body its arms and joints poke through the deck and the channels beside the nose.
    // Open car, no glass in the model: this is the switch that seats the crew in its cockpit.
    glass: { color: 0x141c24, opacity: 0.6 },
    // One seat on the centre line, in front of the air box (scripts/car-model/norma-m20-fc/parts.py: seat, steering wheel, cage).
    cockpit: {
      solo: true,
      seat: { x: 0, cushion: 0.11, back: [0.316, 0.14, 0.131, 0.71] },
      wheel: { at: [0, 0.54, 0.726], r: 0.125, tilt: 14 },
      roof: 0.99,
      floor: 0.07,
    },
    // Fallback body if the GLB can't load (and the street car of the city maps): profile.ts.
    profile,
    doorBadge: { z: 0.55, y: 0.3 },
    gltf: {
      file: 'norma_m20_fc.glb',
      credit: "own model, built in code from the maker's drawings and photos",
      autoFit: false,
      atlas: normaM20FcLivery,
      // The cover over each lamp pocket is clear, and the projector lens under it is the bulb.
      lampParts: { lenscover: 'lensclear' },
      headBulbs: [[0.765, 0.486, 2.231]],
    },
  },
};
