import { electricSound } from '../../game/motor-sound';
import type { BrakeSet } from '../../physics/brakes';
import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { rimacNeveraLivery } from './livery';
import { profile } from './profile';

/** Wheelbase 2.740 m between the model's hubs; the battery sits low in the middle, 48 % of the weight on the front. */
const AXLE_F = 1.425;
const AXLE_R = AXLE_F - 2.74;

/** Road-legal track tyre (as on the measured runs) against a rally competition tyre (PHYSICS.md "Tyre grade"). */
const CUP_TYRE = 0.94;

/** Body dimensions (also what the hull is fitted from); wheel radius = front tyre overall radius (275/35 R20). */
const BODY = {
  length: 4.72,
  width: 1.98,
  height: 1.2,
  comHeight: 0.44,
  wheelRadius: 0.35,
};

// Hubs of the model: front x +-0.855, rear x +-0.8355 (the wheels are the game's own, with the model's rim, centred on them).
const FRONT: AxleDef = {
  z: AXLE_F,
  track: 1.71,
  spring: 60000,
  bump: 4500,
  rebound: 7100,
  travel: 0.18,
  antiRoll: 15000,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1.06,
  forceHeight: 0.34,
};

const REAR: AxleDef = {
  z: AXLE_R,
  track: 1.671,
  spring: 64000,
  bump: 4800,
  rebound: 7500,
  travel: 0.18,
  antiRoll: 12000,
  handbrakeTorque: 3200,
  steer: 0,
  grip: 1.14,
  forceHeight: 0.34,
};

/** 390 mm vented carbon-ceramic discs all round (PHYSICS.md "Brakes"); lifting off slows the car through the motors first. */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.39,
    thickness: 0.038,
    pad: 'ceramic',
    clamp: 27800,
  },
  rear: {
    type: 'vented',
    diameter: 0.39,
    thickness: 0.034,
    pad: 'ceramic',
    clamp: 16700,
  },
};

/**
 * Rimac Nevera (`rimac_nevera`) - the electric hypercar from Croatia, the game's first electric car: a CC BY Sketchfab model
 * kept as it is (own cockpit, lamps and rim, flat paint), mapped to game parts by material (model.source.json).
 */
export const rimacNevera: CarDef = {
  id: 'rimac_nevera',
  name: 'Rimac Nevera',
  className: 'Electric hypercar · AWD',
  pictureRoad: 'tarmac',
  description:
    'Croatian electric hypercar: a motor on each wheel, 1,900 hp and no gears. All the torque is there from standstill and lifting off brakes hard, so be gentle with the pedal both ways.',
  sources: [
    {
      label: '"2020 | Rimac Nevera" by kevin (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/2020-rimac-nevera-dce6df46393244f2a8408df7ec15dad6',
      note: 'imported body, cockpit, lamps and rim (converted + repainted), CC BY 4.0',
    },
  ],
  // Night headlights: LED projectors.
  headlights: {
    power: 1.7,
    color: 0xeef4ff,
    angle: 0.36,
    penumbra: 0.3,
    spill: 0.2,
  },
  cameras: { hood: [1.0, 1.05], bumper: [0.55, 2.57] },
  // Pitches measured on Rimac's onboard record run (speed on screen): magnets ~21 and 11, gears 7.1 and 15.5 Hz per km/h.
  sound: electricSound(
    { polePairs: 5, gears: [9.9, 21.5], level: 0.8 },
    'road',
  ),
  physics: {
    mass: 2300, // kerb weight (Rimac's data sheet)
    ...BODY,
    inertiaScale: 0.95,
    wheelWidth: 0.275,
    // 275/35 R20 front, 315/35 R20 rear on tarmac; the mixed and gravel compounds run a taller sidewall, gravel narrower too.
    tyres: {
      size: { width: 0.275, aspect: 35, rim: 20, grade: CUP_TYRE },
      byCompound: {
        mixed: { width: 0.265, aspect: 40, rim: 19 },
        gravel: { width: 0.245, aspect: 50, rim: 18 },
      },
      rear: {
        size: { width: 0.315, aspect: 35, rim: 20, grade: CUP_TYRE },
        byCompound: {
          mixed: { width: 0.285, aspect: 40, rim: 19 },
          gravel: { width: 0.255, aspect: 50, rim: 18 },
        },
      },
    },
    wheelInertia: 2.2,
    maxSteerDeg: 32,
    front: FRONT,
    rear: REAR,
    setup: 'soft',
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        soft: { front: 60000, rear: 64000, travel: 0.18, ride: 0.04 },
        medium: { front: 80000, rear: 85000, travel: 0.16, ride: 0.02 },
        stiff: { front: 104000, rear: 110000, travel: 0.13, ride: 0 },
      },
    ),
    engine: {
      // Four motors as one, published peaks: 2 x 280 Nm / 220 kW in front, 2 x 900 Nm / 480 kW behind, so torque falls once the
      // rear pair is at full power (~5000 rpm) and the car reaches its 1408 kW at 7500. Above that the fall is fitted to Rimac's
      // measured runs (0-200 / 300 / 400 km/h), which need less than full power at high speed.
      torqueCurve: [
        [0, 2360],
        [5000, 2360],
        [6000, 2117],
        [7500, 1793],
        [9000, 1379],
        [11000, 1024],
        [13000, 793],
        [15000, 637],
        [17200, 530],
        [17800, 0],
      ],
      idleRpm: 0,
      redlineRpm: 17800,
      inertia: 0.05,
      engineBrake: 0,
      launchRpm: 0,
      electric: { regen: 450, regenPower: 300, regenFront: 0.5 },
    },
    // One fixed reduction (5.5 front and 5.75 rear in an engineering analysis, not from Rimac); the motors run out at 412 km/h.
    gearbox: {
      ratios: [1],
      reverse: 1,
      finalDrive: 5.7,
      shiftTime: 0,
      efficiency: 0.95,
      upshiftRpm: Infinity,
      downshiftRpm: 0,
    },
    // A motor per wheel: nothing joins the axles, the torque control of each pair works like a mild limited-slip differential.
    // The front pair has 24 % of the peak torque, but torque vectoring holds each wheel at its own grip: where grip is the
    // limit (every launch and corner exit) the rear is cut and the front carries more, so one fixed split has to sit higher.
    drivetrain: {
      frontSplit: 0.37,
      centerLock: 0,
      frontDiffLock: 120,
      rearDiffLock: 240,
    },
    brakes: BRAKES,
    dragArea: 0.62,
    downforceArea: 0.35,
    // Fitted to rimac_nevera.glb (tests/rally/hull-fit.test.ts prints the model's underside per zone).
    hull: bodyHull(BODY, 0.14, [
      { x: [0, 0.5], z: 2.2, r: 0.16, bottom: 0.1 },
      { x: [0.72], z: 1.85, r: 0.22, bottom: 0.1 },
      { x: [0.72], z: 0.9, r: 0.22, bottom: 0.1 },
      { x: [0.72], z: 0, r: 0.22, bottom: 0.1 },
      { x: [0.72], z: -0.7, r: 0.22, bottom: 0.1 },
      { x: [0], z: -0.4, r: 0.22, bottom: 0.1 },
      { x: [0, 0.45], z: -1.9, r: 0.2, bottom: 0.155 },
    ]),
  },
  model: {
    paints: [
      {
        name: 'Pearl teal',
        base: '#00625c',
        finish: 'pearl',
        flip: '#0046b0',
      },
      { name: 'Dark blue', base: '#14284f', finish: 'metallic' },
      { name: 'Silver', base: '#a3a7ab', finish: 'metallic' },
      {
        name: 'White',
        base: '#e9e8e2',
        parts: '#101113',
        rim: '#141517',
        caliper: '#b3141c',
      },
      { name: 'Graphite', base: '#3c3f44', finish: 'metallic' },
      { name: 'Dark red', base: '#7d1118', finish: 'metallic' },
      { name: 'Black', base: '#101216', finish: 'metallic' },
      {
        name: 'Bronze and carbon',
        base: '#825443',
        finish: 'pearl',
        flip: '#4a2c26',
        lower: '#17130f',
        rim: '#141517',
        caliper: '#c8562a',
      },
    ],
    // The model's own rim (rimac_nevera_wheel.glb), de-cambered and centred on the hub.
    rim: { color: '#2a2c30', spokes: 5, style: 'spoke', caliper: '#8d9196' },
    wheelModel: 'rimac_nevera_wheel.glb',
    suspensionStyle: 'ev',
    cornerSuspension: {
      style: 'ev',
      front: 'wishbone',
      rear: 'wishbone',
      // Shallow wheel wells: the coil-over is clamped on top of the upright and its top mount sits just outboard of the well's
      // inner wall, or most of it hides behind the wall.
      topY: { front: 0.4, rear: 0.4 },
      topIn: { front: 0.14, rear: 0.14 },
      damperOn: 'upright',
      driven: ['front', 'rear'],
    },
    // The model carries its own cockpit: see-through glass shows it.
    glass: { color: 0x141c24, opacity: 0.5 },
    // Seats, steering wheel and roof as modelled (scripts/car-model/cockpit.py): where the crew sits.
    cockpit: {
      seat: { x: 0.38, cushion: 0.25, back: [-0.14, 0.45, -0.34, 0.95] },
      wheel: { at: [0.38, 0.731, 0.365], r: 0.165, tilt: 12.3, pull: 0.05 },
      roof: 1.11,
      floor: 0.19,
    },
    // Fallback body if the GLB can't load (and the street car of the city maps): profile.ts.
    profile,
    // Door plate by the rule (scripts/car-model/door-plate.py), moved back and down by eye: under the door's crease.
    doorBadge: { z: 0.28, y: 0.49, tilt: 3 },
    gltf: {
      file: 'rimac_nevera.glb',
      credit:
        '"2020 | Rimac Nevera" by kevin, sketchfab.com/3d-models/2020-rimac-nevera-dce6df46393244f2a8408df7ec15dad6, CC BY 4.0 (converted + repainted)',
      autoFit: false,
      atlas: rimacNeveraLivery,
      // The three projector lenses under the LED strip (measured on the model), a glare on each.
      headBulbs: [
        [0.724, 0.567, 2.056],
        [0.771, 0.572, 2.035],
        [0.788, 0.606, 1.932],
      ],
      bulbGlares: true,
    },
  },
};
