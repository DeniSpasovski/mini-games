import { deriveSetups } from '../../physics/car-setup';
import { bodyHull } from '../../physics/hull';
import type { BrakeSet } from '../../physics/brakes';
import type { AxleDef } from '../../physics/types';
import type { CarDef } from '../shared/types';
import { profile } from './profile';
import { citroenC4Livery } from './livery';

/** Citroen C4 WRC (2007): wheelbase 2.615 m between the model's hubs; the front axle sits at z = 1.2 (centre of mass behind it). */
const AXLE_F = 1.2;
const AXLE_R = AXLE_F - 2.615;

/** Body dimensions (also what the hull is fitted from); wheel radius = tyre overall radius. */
const BODY = {
  length: 4.25,
  width: 1.92,
  height: 1.48,
  comHeight: 0.5,
  wheelRadius: 0.336,
};

// Hubs of the model: x +-0.808 on both axles (the wheels are the game's own, centred on them).
const FRONT: AxleDef = {
  z: AXLE_F,
  track: 1.616,
  spring: 34000,
  bump: 2400,
  rebound: 4320,
  travel: 0.26,
  antiRoll: 9000,
  handbrakeTorque: 0,
  steer: 1,
  grip: 1,
  forceHeight: 0.3,
};

const REAR: AxleDef = {
  z: AXLE_R,
  track: 1.616,
  spring: 29000,
  bump: 2100,
  rebound: 3780,
  travel: 0.26,
  antiRoll: 6000,
  handbrakeTorque: 2800,
  steer: 0,
  grip: 1,
  forceHeight: 0.3,
};

/** C4 WRC brakes: 355 / 300 mm vented discs on tarmac, the 300 mm kit with the gravel wheels (est. from same-era WRC cars; PHYSICS.md "Brakes"). */
const BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.355,
    thickness: 0.032,
    pad: 'rally',
    clamp: 12650,
  },
  rear: {
    type: 'vented',
    diameter: 0.3,
    thickness: 0.028,
    pad: 'rally',
    clamp: 5000,
  },
};

const GRAVEL_BRAKES: BrakeSet = {
  front: {
    type: 'vented',
    diameter: 0.3,
    thickness: 0.028,
    pad: 'rally',
    clamp: 12500,
  },
  rear: {
    type: 'vented',
    diameter: 0.3,
    thickness: 0.028,
    pad: 'rally',
    clamp: 4850,
  },
};

/**
 * Citroen C4 WRC (`citroen_c4`) - a 2007 World Rally Car: the imported CC BY "Citroen C4 WRC Red Bull 2007" body with its own
 * cockpit (seats, dash, cage - visible through the glass) and own rim, converted by glb-to-parts-stl.py + stl-to-glb.mjs
 * (model.source.json) and painted at runtime (livery.ts). Released (release.ts).
 */
export const citroenC4: CarDef = {
  id: 'citroen_c4',
  name: 'Citroen C4 WRC',
  className: 'WRC · AWD turbo',
  pictureRoad: 'gravel',
  description:
    '2007 World Rally Car: 2.0 turbo, 6-speed sequential, active centre diff. A long-wheelbase hatch that is calm on gravel and fast through the sweepers.',
  sources: [
    {
      label: '"Citroen C4 WRC Red Bull 2007" by Max (Sketchfab)',
      url: 'https://sketchfab.com/3d-models/citroen-c4-wrc-red-bull-2007-97d128fb4b2a4558a02d65af542486dc',
      note: 'imported body, cockpit and rim (converted + repainted, sponsor and manufacturer marks removed), CC BY 4.0',
    },
    {
      label: 'WRC.com - Citroen C4 WRC',
      url: 'https://www.wrc.com/en/misc/citroen-c4-wrc',
      note: 'specification reference',
    },
    {
      label: 'Racecar Engineering - Citroen C4 WRC',
      url: 'https://www.racecar-engineering.com/articles/citroen-c4-wrc-4/',
      note: 'specification reference',
    },
  ],
  // Night headlights: rally lamps with driving lights.
  headlights: {
    power: 1.2,
    color: 0xfff4e0,
    angle: 0.38,
    penumbra: 0.45,
    spill: 0.2,
  },
  cameras: { hood: [1.15, 1.17], bumper: [0.55, 2.16] },
  // 2.0 turbo four, open rally exhaust, anti-lag, sequential box.
  sound: {
    layout: 'i4',
    displacement: 2,
    exhaust: 0.9,
    intake: 0.4,
    turbo: { antiLag: true, bov: 'flutter' },
    pops: 0.6,
    gearWhine: 0.9,
    gearbox: 'sequential',
    cam: 0.3,
    pipes: {
      header: 0.35,
      tail: 3.4,
      layout: 'single',
      muffler: 0.35,
      exit: 'rear',
    },
    cabin: 'stripped',
  },
  physics: {
    mass: 1230, // WRC minimum weight (2007 rules)
    ...BODY,
    inertiaScale: 1,
    wheelWidth: 0.235,
    tyres: {
      size: { width: 0.235, aspect: 45, rim: 18 },
      byCompound: { gravel: { width: 0.215, aspect: 65, rim: 15 } },
    },
    wheelInertia: 1.4,
    maxSteerDeg: 30,
    front: FRONT,
    rear: REAR,
    setup: 'soft',
    setups: deriveSetups(
      { front: FRONT, rear: REAR },
      {
        soft: { front: 34000, rear: 29000, travel: 0.26, ride: 0.03 },
        medium: { front: 59000, rear: 48000, travel: 0.2, ride: 0 },
        stiff: { front: 98000, rear: 79000, travel: 0.15, ride: -0.02 },
      },
    ),
    engine: {
      // 2.0 turbo, 34 mm restrictor: 550 Nm at 4000, 235 kW (315 hp) at 5500.
      torqueCurve: [
        [1000, 220],
        [2000, 360],
        [3000, 490],
        [4000, 550],
        [4500, 510],
        [5000, 460],
        [5500, 410],
        [6000, 320],
        [6500, 200],
      ],
      idleRpm: 950,
      redlineRpm: 6200,
      inertia: 0.2,
      engineBrake: 70,
      launchRpm: 4200,
    },
    gearbox: {
      // 6-speed sequential.
      ratios: [3.2, 2.35, 1.82, 1.47, 1.22, 1.05],
      reverse: 3.3,
      finalDrive: 4.6,
      shiftTime: 0.1,
      efficiency: 0.88,
      upshiftRpm: 5900,
      downshiftRpm: 3600,
    },
    gearings: {
      short: { finalDrive: 5.2 },
      medium: { finalDrive: 4.6 },
      long: { finalDrive: 3.7 },
    },
    drivetrain: {
      frontSplit: 0.42,
      centerLock: 120,
      frontDiffLock: 80,
      rearDiffLock: 200,
    },
    brakes: BRAKES,
    gravelBrakes: GRAVEL_BRAKES,
    dragArea: 0.8,
    downforceArea: 0.2,
    // Fitted to the imported body (tests/rally/hull-fit.test.ts, which measures the GLB): front bumper 0.227, sills and floor
    // 0.194 between the axles, rear bumper 0.259; the body spans z -2.13 .. 2.13.
    hull: bodyHull(BODY, 0, [
      { x: [0, 0.6], z: 1.9, r: 0.16, bottom: 0.235 },
      { x: [0.85], z: 1.65, r: 0.2, bottom: 0.235 },
      { x: [0.5, 0.85], z: 0.7, r: 0.25, bottom: 0.2 },
      { x: [0.5], z: -0.1, r: 0.25, bottom: 0.2 },
      { x: [0.5], z: -0.8, r: 0.25, bottom: 0.2 },
      { x: [0], z: 0.2, r: 0.22, bottom: 0.2 },
      { x: [0, 0.5], z: -1.85, r: 0.2, bottom: 0.265 },
    ]),
  },
  model: {
    paints: [
      { name: 'Red, blue and white', base: '#a90810', design: 'own' },
      { name: 'Banquise white', base: '#eceeec' },
      { name: 'Lucifer red', base: '#9c1016', finish: 'metallic' },
      { name: 'Aluminium grey', base: '#83888d', finish: 'metallic' },
      { name: 'Oriental blue', base: '#22396e', finish: 'metallic' },
      { name: 'Obsidian black', base: '#121315', finish: 'metallic' },
      {
        name: 'Red and blue, white roof',
        base: '#c80d14',
        design: 'blend',
        parts: '#e6e6e2',
      },
      {
        name: 'White, grey and red',
        base: '#e4e4e1',
        design: 'sweep',
        parts: '#c4101a',
        rim: '#35373a',
      },
    ],
    rim: { color: '#c9ccd1', spokes: 15, style: 'spoke', caliper: '#d63a2f' },
    // The model's own rim, de-cambered and centred on the hub (scripts/car-model/glb-rim-extract.py --side +x), rescaled per tyre
    // size (stl-wheel.ts).
    wheelModel: 'citroen_c4_wheel.glb',
    suspensionStyle: 'wrcgold',
    cornerSuspension: {
      style: 'wrcgold',
      front: 'strut',
      rear: 'strut',
      topY: { front: 0.46, rear: 0.44 },
      topIn: { front: 0.2, rear: 0.2 },
      driven: ['front', 'rear'],
    },
    // The model carries its own cockpit: see-through glass shows it.
    glass: { color: 0x141c24, opacity: 0.6 },
    // Seats, steering wheel and roof as modelled (scripts/car-model/cockpit.py): where the crew sits.
    cockpit: {
      seat: { x: 0.42, cushion: 0.555, back: [-0.41, 0.65, -0.51, 1.0] },
      wheel: {
        at: [0.407, 0.847, 0.3],
        r: 0.128,
        tilt: 14.6,
        pull: 0.16,
        column: true,
      },
      roof: 1.44,
      floor: 0.19,
    },
    // Fallback body if the GLB can't load (and the street car of the city maps): profile.ts.
    profile,
    // Door plate by the rule (scripts/car-model/door-plate.py).
    doorBadge: { z: 0.25, y: 0.71, tilt: 0.6 },
    // The model's own wipers, measured on it: they sweep (cars/shared/wipers.ts).
    wipers: {
      parts: ['trim'],
      reach: 0.03,
      arms: [
        {
          pivot: [0, 0.983, 1.215],
          axis: [0, 0.875, 0.485],
          lines: [
            [
              [-0.364, 1.155],
              [-0.231, 1.184],
              [0.019, 1.221],
            ],
            [
              [-0.13, 1.16],
              [-0.356, 1.152],
              [-0.581, 1.143],
            ],
            [
              [0, 1.215],
              [0.019, 1.221],
            ],
          ],
          blade: [
            [-0.13, 1.16],
            [-0.581, 1.143],
          ],
          sweep: 100,
        },
        {
          pivot: [0.57, 0.998, 1.14],
          axis: [0.113, 0.852, 0.511],
          lines: [
            [
              [0.195, 1.111],
              [0.33, 1.128],
              [0.581, 1.141],
            ],
            [
              [0.427, 1.09],
              [0.202, 1.108],
              [-0.023, 1.12],
            ],
            [
              [0.57, 1.14],
              [0.581, 1.141],
            ],
          ],
          blade: [
            [0.427, 1.09],
            [-0.023, 1.12],
          ],
          sweep: 85,
        },
      ],
    },
    // No procedural suspension: the model carries its own arms and dampers (trim).
    gltf: {
      file: 'citroen_c4.glb',
      credit:
        '"Citroen C4 WRC Red Bull 2007" by Max, sketchfab.com/3d-models/citroen-c4-wrc-red-bull-2007-97d128fb4b2a4558a02d65af542486dc, CC BY 4.0 (converted + repainted)',
      autoFit: false,
      matte: false,
      atlas: citroenC4Livery,
      liveryParts: ['flagblue', 'flagwhite', 'flagred'],
      // The rear wing's end plates.
      recolor: [
        {
          part: 'trim',
          box: [0.57, 0.63, 1.25, 1.49, -2.1, -1.7],
          absX: true,
          color: '#c4101a',
          design: 'sweep',
        },
        {
          // The band at the top of the windscreen.
          part: 'trim',
          box: [0, 0.6, 1.28, 1.41, 0.24, 0.6],
          absX: true,
          color: '#12338f',
          design: 'blend',
        },
      ],
      // The lamp wraps from beside the grille round the corner (the profile box is only its outer end).
      headBowls: [0.2, 0.85, 0.6, 0.95],
      // The two halogen bulbs in the bowls (measured on the model). The third bowl, at the lamp's outer tip, is the turn
      // signal: dark with the lights on.
      headBulbs: [
        [0.515, 0.735, 1.8],
        [0.645, 0.735, 1.76],
      ],
    },
  },
};
