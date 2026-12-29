import type { BonnetNumber } from '../shared/rally-badge';
import { deriveSetups } from '../../physics/car-setup';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { zastava101 } from '../zastava-101/zastava-101';
import { SEAT_DROP } from '../zastava-101/body';
import { buildZastavaRallyBody } from './body';
import { zastavaRallyAtlas } from './paint';

const FRONT: AxleDef = {
  z: 0.98,
  track: 1.455,
  spring: 34000,
  bump: 2500,
  rebound: 3900,
  travel: 0.15,
  antiRoll: 9000,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1,
  forceHeight: 0.32,
};

const REAR: AxleDef = {
  z: -1.37,
  track: 1.47,
  spring: 27000,
  bump: 2100,
  rebound: 3300,
  travel: 0.15,
  antiRoll: 6500,
  handbrakeTorque: 1900,
  steer: 0,
  grip: 1.05,
  forceHeight: 0.32,
};

/**
 * Competition brakes on the road car's layout: vented front discs, solid discs in place of the rear drums. Balance
 * towards the rear: with more front brake the short, light car locks its front wheels into downhill hairpins.
 */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.257,
    thickness: 0.022,
    pad: 'sport',
    clamp: 10000,
  },
  rear: {
    type: 'solid',
    diameter: 0.227,
    thickness: 0.011,
    pad: 'sport',
    clamp: 4200,
  },
};

const BONNET_NUMBER: BonnetNumber = {
  z: 1.1,
  height: 0.235,
  color: '#141517',
  disc: '#f4f2ec',
  ring: '#141517',
};

/**
 * Zastava 101 Rally Edition - the road car's shell (cars/zastava-101) as a two-door, 10 cm shorter, built up into a
 * wide-arch rally car: a boosted 1.4 turbo, close gears, a plated diff, 15" wheels and a big wing.
 */
export const zastavaRally: CarDef = {
  id: 'zastava_rally',
  name: 'Zastava 101 Rally Edition',
  className: 'Historic rally · FWD',
  pictureRoad: 'gravel',
  description:
    'The "Stojadin" in full war paint: two doors, wide arches, a big wing and a 1.4 turbo pulling at the front wheels.',
  headlights: {
    power: 1.1,
    color: 0xffe2b0,
    angle: 0.55,
    penumbra: 0.7,
    spill: 0.34,
  },
  cameras: { hood: [1.09, 0.66], bumper: [0.55, 1.75] },
  sound: {
    layout: 'i4',
    displacement: 1.4,
    turbo: { antiLag: false, bov: 'flutter' },
    exhaust: 0.85,
    intake: 0.7,
    pops: 0.6,
    gearWhine: 0.55,
    gearbox: 'manual',
    cam: 0.25,
    roughness: 0.1,
    pipes: {
      header: 0.35,
      tail: 3,
      layout: 'single',
      muffler: 0.3,
      exit: 'rear',
    },
    cabin: 'stripped',
  },
  physics: {
    noTractionControl: true,
    noAbs: true,
    mass: 810,
    length: 3.88,
    width: 1.7,
    height: 1.38,
    comHeight: 0.46,
    inertiaScale: 0.9,
    wheelRadius: 0.29,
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
        // Travel ends just before the tyres reach the arches (tests/rally/zastava-rally-body.test.ts).
        soft: { front: 27000, rear: 21000, travel: 0.2, ride: 0.03 },
        medium: { front: 34000, rear: 27000, travel: 0.15, ride: 0 },
        stiff: { front: 46000, rear: 37000, travel: 0.11, ride: -0.025 },
      },
    ),
    engine: {
      // The Fiat 1.4 turbo that fits these cars (1,372 cc, ~133 hp and ~205 Nm as standard) on more boost: ~170 hp at
      // 6000 rpm, little below 2500.
      torqueCurve: [
        [1500, 95],
        [2500, 155],
        [3000, 210],
        [3500, 235],
        [4500, 231],
        [5500, 215],
        [6000, 202],
        [6500, 181],
        [7000, 150],
      ],
      idleRpm: 950,
      redlineRpm: 6900,
      inertia: 0.11,
      engineBrake: 42,
      launchRpm: 4200,
    },
    gearbox: {
      ratios: [2.92, 1.95, 1.43, 1.13, 0.93],
      reverse: 3.2,
      finalDrive: 3.9,
      shiftTime: 0.12,
      efficiency: 0.9,
      upshiftRpm: 6500,
      downshiftRpm: 3900,
    },
    drivetrain: {
      frontSplit: 1,
      centerLock: 0,
      frontDiffLock: 380,
      rearDiffLock: 0,
    },
    // The road car's hull, out to the arches, the longer nose and the shorter tail.
    hull: [
      [0.55, 0.04, 1.4, 0.3],
      [-0.55, 0.04, 1.4, 0.3],
      [0.55, 0.04, -1.85, 0.3],
      [-0.55, 0.04, -1.85, 0.3],
      [0.55, 0.33, -0.3, 0.3],
      [-0.55, 0.33, -0.3, 0.3],
      [0.396, 0.62, -0.8, 0.3],
      [-0.396, 0.62, -0.8, 0.3],
      [0, 0.62, -0.09, 0.3],
      [0, 0.06, -0.3, 0.3],
      [0, 0.04, 1.4, 0.3],
      [0, 0.04, -1.85, 0.3],
    ],
    brakes: BRAKES,
    dragArea: 0.95,
    downforceArea: 0.45,
  },
  model: {
    paints: [
      {
        name: 'Rally stripes',
        base: '#eeebe4',
        finish: 'metallic',
        design: 'own',
        bonnetNumber: BONNET_NUMBER,
      },
      {
        name: 'Pearl white',
        base: '#eeebe4',
        finish: 'metallic',
      },
      { name: 'Signal red', base: '#b01c1c' },
      { name: 'English green', base: '#004225' },
      { name: 'Dark blue', base: '#1b2b4f', finish: 'metallic' },
      {
        name: 'Rally stripes on blue',
        base: '#151e45',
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
    ],
    rim: { color: '#b4924e', spokes: 14, style: 'spoke', caliper: '#c0141c' },
    wheelModel: 'fiesta_wheel.glb',
    credit:
      'Wheel rim: "Ford Fiesta WRC" by kevin, sketchfab.com/3d-models/ford-fiesta-wrc-8b3f0c6876c74c0480ca04e698582db3, CC BY 4.0 (converted)',
    custom: { atlas: zastavaRallyAtlas, build: buildZastavaRallyBody },
    doorBadge: { z: -0.07, y: 0.62 },
    wipers: zastava101.model.wipers,
    paintFinish: 'gloss',
    glass: { color: 0x2a343c, opacity: 0.4 },
    cockpit: {
      seat: {
        x: 0.34,
        cushion: 0.57,
        back: [-0.335, 0.6, -0.42, 1.0],
        drop: SEAT_DROP,
      },
      wheel: { at: [0.34, 0.9, 0.2], r: 0.19, tilt: 25.8 },
      roof: 1.28,
      floor: 0.36,
    },
    cornerSuspension: {
      style: 'retro',
      front: 'strut',
      rear: 'axle',
      topY: { front: 0.3, rear: 0.3 },
      topIn: { front: 0.2, rear: 0.2 },
      driven: [],
    },
    suspensionStyle: 'retro',
  },
};
