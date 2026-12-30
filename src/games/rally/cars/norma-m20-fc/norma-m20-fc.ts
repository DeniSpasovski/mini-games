import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { profile } from './profile';
import { buildNormaWheel } from './wheels';
import { NORMA_RED, normaM20FcLivery } from './livery';

/** Wheelbase 2.735 m (the maker's drawing); mid engine, ~42 % of the weight on the front axle. */
const AXLE_F = 1.586;
const AXLE_R = AXLE_F - 2.735;

/** Ultra-soft hill-climb slick (PHYSICS.md "Tyre grade"): ~1.6 g at 60 km/h, before the downforce builds. */
const SLICK = 1.0;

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
  spring: 60000,
  bump: 2250,
  rebound: 4020,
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
  spring: 84000,
  bump: 3140,
  rebound: 5560,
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
    clamp: 8370,
    ducted: true,
  },
  rear: {
    type: 'vented',
    diameter: 0.28,
    thickness: 0.018,
    pad: 'race',
    clamp: 7020,
    ducted: true,
  },
};

/**
 * Norma M20 FC (`norma_m20_fc`) - open sports prototype in hill-climb trim (class E2-SC): a Honda race V8, ~750 hp on 600 kg. The model is our own,
 * built in code from the maker's drawings and photos (scripts/car-model/norma-m20-fc/build.py -> model.source.json).
 */
export const normaM20Fc: CarDef = {
  id: 'norma_m20_fc',
  name: 'Norma M20 FC',
  className: 'E2-SC prototype · RWD',
  pictureRoad: 'tarmac',
  description:
    'Open carbon sports prototype in hill-climb trim: a Honda race V8 with about 750 hp behind the driver, a six-speed paddle-shift sequential box, ultra-soft slicks and a high-downforce wing package on 600 kg. More than 1,200 hp per tonne: feed the power in.',
  // Night headlights: one projector under a clear cover in each front wing.
  headlights: {
    power: 1.1,
    color: 0xf2f4ff,
    angle: 0.36,
    penumbra: 0.4,
    spill: 0.18,
  },
  cameras: { hood: [0.9, 0.98], bumper: [0.35, 2.6] },
  // Flat-plane race V8 on an open exhaust, sequential race box.
  sound: {
    layout: 'v8flat',
    displacement: 4.0,
    exhaust: 1,
    intake: 0.9,
    pops: 0.5,
    gearWhine: 0.9,
    gearbox: 'sequential',
    cam: 0.8,
    // One short pipe straight out of the engine bay, no silencer; engine and air box behind the seat.
    pipes: {
      header: 0.6,
      tail: 0.8,
      layout: 'single',
      muffler: 0,
      exit: 'rear',
    },
    cabin: 'stripped',
    rearEngine: true,
  },
  physics: {
    mass: 600,
    ...BODY,
    // The V8 and gearbox hang behind the cockpit and the wing package sits on the tail: more of the mass is toward the ends.
    // (Below ~1.1 the car loops under full throttle on loose ground, car-setup.test.ts.)
    inertiaScale: 1.2,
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
    // Low at every setting (a prototype's floor runs a few centimetres off the road); stiff carries the wing's load at
    // 250 km/h with the floor just clear.
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        soft: { front: 36500, rear: 50500, travel: 0.09, ride: 0.02 },
        medium: { front: 47500, rear: 66000, travel: 0.08, ride: 0.01 },
        stiff: { front: 60000, rear: 84000, travel: 0.07, ride: 0.01 },
      },
    ),
    engine: {
      // Naturally aspirated 4.0 l race V8: ~555 Nm at 8500, ~560 kW (750 hp) at 10000.
      torqueCurve: [
        [2000, 330],
        [4000, 420],
        [6000, 500],
        [7500, 545],
        [8500, 555],
        [9500, 548],
        [10000, 535],
        [10500, 505],
        [10800, 480],
      ],
      idleRpm: 1500,
      redlineRpm: 10800,
      inertia: 0.11,
      engineBrake: 55,
      launchRpm: 6500,
    },
    gearbox: {
      ratios: [2.75, 2.06, 1.63, 1.36, 1.2, 1.095],
      reverse: 3.0,
      finalDrive: 4.1,
      shiftTime: 0.06,
      efficiency: 0.92,
      upshiftRpm: 10400,
      downshiftRpm: 7200,
    },
    gearings: {
      short: { finalDrive: 4.6 },
      medium: { finalDrive: 4.1 },
      long: { finalDrive: 3.7 },
    },
    drivetrain: {
      frontSplit: 0,
      centerLock: 0,
      frontDiffLock: 0,
      rearDiffLock: 180,
    },
    brakes: BRAKES,
    // High-downforce hill-climb package: big multi-element wing, dive planes, tunnels under the floor. ~570 kg at
    // 200 km/h, a little under a closed LMP2 of 2011 (PHYSICS.md "Downforce"; none published for this car).
    dragArea: 1.0,
    downforceArea: 3.0,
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
    paints: [
      {
        name: 'Red and yellow',
        base: NORMA_RED,
        design: 'own',
        finish: 'candy',
        bonnetNumber: { z: 1.9, height: 0.22, color: '#f2f1ec' },
      },
      { name: 'Racing blue', base: '#1f5fc4' },
      { name: 'White', base: '#eceeec' },
      { name: 'Red', base: '#b0121a' },
      { name: 'Yellow', base: '#f0c01a' },
      { name: 'Black', base: '#121315' },
    ],
    rim: {
      color: '#17181a',
      spokes: 10,
      style: 'spoke',
      caliper: '#4a4d53',
      finish: 'satin',
    },
    // 13 in centre-lock racing wheels (wheels.ts).
    wheels: buildNormaWheel,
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
    // On the side pod between the open channel behind the front wheel and the outlet ahead of the rear wheel, below the crease
    // along its shoulder: over the red side and the black panel under it, clear of the engine cover's gap.
    doorBadge: { z: 0.03, y: 0.272, over: ['trim'] },
    gltf: {
      file: 'norma_m20_fc.glb',
      credit: "own model, built in code from the maker's drawings and photos",
      autoFit: false,
      atlas: normaM20FcLivery,
      // The cover over each lamp pocket is clear, and the projector lens under it is the bulb.
      lampParts: { lenscover: 'lensclear' },
      headBulbs: [[0.69, 0.482, 2.272]],
      // Two round lamps a side: the inner one is the reversing lamp.
      reverseLamps: 0.65,
    },
  },
};
