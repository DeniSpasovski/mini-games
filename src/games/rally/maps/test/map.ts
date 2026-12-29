import type { MapDef, StageTemps } from '../shared/types';
import { TEST_PARK, testLotPad } from './service-park';

/**
 * Air and road temperature (°C, `[air, road]`) by season and time of day: hardcoded for the stage, researched (the
 * matrix of every stage is in rally DETAILS.md "Temperatures", source figures in PHYSICS.md "Climate"). Valid at the stage start (its lowest
 * point; higher up the car is colder, `AIR_LAPSE`). The road is the stage's first surface; a time of day is a slot of game/time-of-day.ts (the stage's own slot at its own hour).
 */
const TEMPS: StageTemps = {
  spring: {
    early: [5, 7],
    midday: [12, 20],
    afternoon: [14, 19],
    evening: [13, 14],
    night: [3, 3],
  },
  summer: {
    early: [11, 15],
    midday: [18, 30],
    afternoon: [20, 27],
    evening: [19, 21],
    night: [9, 9],
  },
  autumn: {
    early: [3, 5],
    midday: [10, 15],
    afternoon: [12, 15],
    evening: [11, 12],
    night: [1, 1],
  },
};

/**
 * "Test map" - a short (~1.5 km) classic forest gravel stage for physics work.
 *
 * Layout (sketch with +Z drawn as "north"; procedural, so orientation doesn't matter):
 *   start (south-west) -> fast sweepers -> S-bends -> hairpin (east)
 *   -> crest jump -> long right-hander -> finish (north-east)
 * A flat gravel test pad sits next to the start (spawn with ?spawn=pad).
 */
export const testMap: MapDef = {
  id: 'test',
  name: 'Forest Rally',
  country: 'mk',
  stages: [
    {
      id: 'test',
      name: 'Forest Rally',
      year: 2026,
      temps: TEMPS,
      /** Recommended tyre (pre-selected on the car screen; see ../../PHYSICS.md). */
      tyre: 'gravel',
      description:
        'Short forest gravel stage with fast sweepers, S-bends, a hairpin, a crest jump and a flat pad for testing cars.',
      // The road runs 160 m before the start line (a straight run-up with the parc fermé beside it).
      timing: { start: 160, finishFromEnd: 175, splits: 2 },
      // Its gravel runs on past the road edge (a wide shoulder): the split boards stand further out than elsewhere.
      boardGap: 1,
      cornerFans: { every: 40, chance: 0.6, from: 180 },
      servicePark: TEST_PARK,
    },
  ],
  seed: 1337,
  bounds: { minX: -420, maxX: 360, minZ: -580, maxZ: 420 },
  terrain: {
    baseHeight: 0,
    layers: [
      { scale: 420, amplitude: 20, octaves: 3 },
      { scale: 140, amplitude: 5, octaves: 3, ridged: true },
      { scale: 35, amplitude: 1.2, octaves: 2 },
    ],
    edgeRise: 18,
    flatAreas: [
      {
        name: 'pad',
        x: -320,
        z: -390,
        radius: 42,
        blend: 25,
        surface: 'gravel',
      },
    ],
    pads: [testLotPad()],
  },
  road: {
    width: 7,
    shoulder: 1.6,
    ditch: 0.35,
    crown: 0.06,
    smoothing: 90,
    maxGrade: 0.11,
    surface: 'gravel',
    points: [
      [-262, -520],
      [-262, -400],
      [-262, -340],
      [-262, -280],
      [-250, -205],
      [-215, -145],
      [-150, -105],
      [-80, -100],
      [-30, -122],
      [20, -152],
      [68, -158],
      [100, -136],
      [112, -105],
      [100, -76],
      [68, -62],
      [28, -58],
      [-12, -38],
      { x: -26, z: -8, dy: 0 },
      { x: -32, z: 6, dy: 1.7 },
      { x: -36, z: 22, dy: 0 },
      [-34, 80],
      [6, 132],
      [70, 152],
      [140, 140],
      [200, 168],
      [232, 228],
      [212, 292],
      [160, 322],
      [100, 334],
      [40, 342],
      [-10, 344],
      // Run-off after the finish: the car auto-brakes to a stop here.
      [-70, 340],
      [-130, 328],
      [-185, 312],
    ],
  },
  scatter: [
    {
      asset: 'pine_tree',
      density: 11,
      minRoadDist: 4.5,
      maxSlope: 0.45,
      mask: { scale: 170, threshold: -0.25 },
      scale: [0.8, 1.35],
      tilt: 3,
      sink: 0.3,
    },
    {
      asset: 'birch_tree',
      density: 3,
      minRoadDist: 3.5,
      maxSlope: 0.35,
      mask: { scale: 170, threshold: 0.1, invert: true },
      scale: [0.8, 1.2],
      tilt: 4,
      sink: 0.2,
    },
    {
      asset: 'bush',
      density: 7,
      minRoadDist: 2.2,
      maxSlope: 0.5,
      scale: [0.7, 1.4],
      sink: 0.15,
    },
    {
      asset: 'rock_boulder',
      density: 0.9,
      minRoadDist: 3.5,
      scale: [0.6, 1.8],
      alignToGround: true,
      sink: 0.35,
    },
    {
      asset: 'rock_small',
      density: 4,
      minRoadDist: 1.6,
      scale: [0.6, 1.5],
      alignToGround: true,
      sink: 0.08,
    },
    {
      asset: 'grass_tuft',
      density: 320,
      detail: true,
      minRoadDist: 1.4,
      maxSlope: 0.35,
      scale: [0.7, 1.4],
    },
  ],
  roadside: [
    {
      asset: 'marker_post',
      every: 50,
      side: 'both',
      offset: 1.4,
      alongRoad: true,
    },
    {
      asset: 'chevron_sign',
      every: 9,
      maxRadius: 38,
      side: 'outside',
      offset: 3.2,
      faceRoad: true,
    },
    {
      asset: 'hay_bale',
      every: 14,
      maxRadius: 30,
      side: 'outside',
      offset: 2.2,
      count: 2,
      spread: 3,
    },
    // Crowds at the hairpin and the jump.
    {
      asset: 'spectator',
      at: [748, 782, 965],
      side: 'outside',
      offset: 9,
      count: 9,
      spread: 14,
      depth: 3,
      faceRoad: true,
    },
    {
      asset: 'tape_post',
      at: [748, 782, 965],
      side: 'outside',
      offset: 6,
      count: 6,
      spread: 16,
    },
  ],
  // Start / finish gantries, lines and split boards come from `stage` (world/stage-signs.ts).
  props: [],
  environment: {
    sunElevation: 32,
    // A dark country sky (~Bortle 3) without towns, at the latitude of the Macedonian stages (engine/night-sky/).
    nightSky: { lat: 42, lon: 21.5, sqm: 21.4, towns: [] },
    sunAzimuth: 215,
    // Same sun height as above (31.6 deg), so the time of day picker works here too.
    timeOfDay: 15.8,
    groundTints: {
      spring: { grass: '#7ab648', amount: 0.5 },
      autumn: { grass: '#8d7440', amount: 0.6 },
    },
    turbidity: 4,
    rayleigh: 1.2,
    fogColor: '#a3b3c4',
    fogDensity: 0.0013,
    exposure: 0.8,
  },
};
