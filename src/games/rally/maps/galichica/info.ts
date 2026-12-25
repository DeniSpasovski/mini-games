import { ASPHALT_04_SOURCE, type MapInfo } from '../shared/types';
import data from './route.json';
import { galichicaStages } from './stages';

/** Weathered limestone (the karst's grey-white blocks and chips), mean colour for the ground depth's stone. */
const LIMESTONE = '#96928a';

/** Height of the park entrance (west start, on the hillside above Lake Ohrid): world y = 0 there (map.ts). */
export const BASE_HEIGHT = 882;

/** The top pasture: more limestone from 1,400 m, the plateau of karst by 1,520 m (the pass is at 1,570 m). */
export const TOP_PASTURE = {
  from: 1400 - BASE_HEIGHT,
  to: 1520 - BASE_HEIGHT,
  stone: 0.25,
};

/**
 * Light part of the Galichica map (menus, stage select, URL defaults): the map and its three stages. ./map.ts spreads
 * it into the full `MapDef` and is loaded on demand (`loadStage`, ../index.ts).
 */
export const galichicaInfo: MapInfo = {
  id: 'galichica',
  name: 'Galichica',
  stages: galichicaStages,
  seed: 4310,
  geo: { lat: data.meta.origin[0], lon: data.meta.origin[1] },
  credits: data.meta.sources,
  sources: [
    {
      label: 'Galichica National Park',
      url: 'https://nationalparksmacedonia.com/en/parks/galicica',
      note: 'the national park the stages run through (karst mountain between the two lakes, beech woods) - reference only',
    },
    {
      label: 'OpenStreetMap',
      url: 'https://www.openstreetmap.org/copyright',
      note: 'the pass road (R2332) and the lakeside roads at its ends, the side roads and tracks near the stage, Lake Ohrid (relation 2905270) and Lake Prespa (relation 2905510), woods and land use, buildings - (c) OpenStreetMap contributors, ODbL',
    },
    {
      label: 'Overpass API',
      url: 'https://overpass-api.de/',
      note: 'how the OpenStreetMap data was downloaded',
    },
    {
      label: 'AWS Terrain Tiles (Terrarium)',
      url: 'https://registry.opendata.aws/terrain-tiles/',
      note: 'elevation of the map and of the far horizon (the whole Ohrid - Prespa basin) - SRTM / EU-DEM derived, see the tile attributions',
    },
    {
      label: 'ESA WorldCover 10 m 2021 v200',
      url: 'https://esa-worldcover.org/',
      note: 'land cover (oak, beech and pasture belts by altitude) - contains modified Copernicus Sentinel data (2021), CC BY 4.0',
    },
    ASPHALT_04_SOURCE,
  ],
  stageNumber: 4,
  bounds: { minX: -6000, maxX: 5600, minZ: -3000, maxZ: 2600 },
  environment: {
    // (the beech forest is denser than Rattler's woods: fewer flecks; dark feet round the trunks)
    canopyGaps: 0.8,
    trunkShade: 0.9,
    sunElevation: 34,
    // Morning sun from the south-east (azimuth from +Z towards +X; +Z = south).
    sunAzimuth: 40,
    // Early October, 09:00: clear dry mountain air, long views over both lakes.
    timeOfDay: 9,
    months: { spring: 5, summer: 7, autumn: 10 },
    // The night sky over the national park's pass: a dark mountain sky (~Bortle 3), Ohrid and Struga glowing low over
    // the lake to the north, Resen to the north-east, Pogradec to the south-west (engine/night-sky/). Town centres.
    nightSky: {
      lat: data.meta.origin[0],
      lon: data.meta.origin[1],
      sqm: 21.3,
      towns: [
        { name: 'Ohrid', lat: 41.117, lon: 20.802, pop: 45000 },
        { name: 'Struga', lat: 41.178, lon: 20.676, pop: 30000 },
        { name: 'Resen', lat: 41.089, lon: 21.012, pop: 9000 },
        { name: 'Pogradec', lat: 40.902, lon: 20.652, pop: 20000 },
        { name: 'Korca', lat: 40.618, lon: 20.781, pop: 50000 },
        { name: 'Bitola', lat: 41.031, lon: 21.334, pop: 70000 },
      ],
    },
    cloudCoverage: 0.15,
    // Crisp alpine air: a deep blue sky, little haze, blue distance.
    turbidity: 2,
    rayleigh: 2.2,
    skyBrightness: 0.3,
    fogColor: 'sky',
    fogBrightness: 0.55,
    fogDensity: 0.00022,
    exposure: 0.92,
    grade: {
      warmth: 0.05,
      contrast: 1.15,
      saturation: 1.1,
      vibrance: 0.2,
      // Shade leans blue-green instead of lavender.
      shadowTint: { color: '#2f6f6a', amount: 0.08 },
      vignette: 0.15,
    },
    // Summer: warmer, golden highlights.
    grades: {
      summer: {
        warmth: 0.1,
        highlightTint: { color: '#ffe2b8', amount: 0.06 },
      },
    },
    // Evening: golden light on the pass, a soft violet haze.
    goldenHour: {
      turbidity: 3,
      rayleigh: 3,
      skyBrightness: 0.45,
      fogColor: '#a39aa6',
      exposure: 1.25,
      grade: {
        warmth: 0.18,
        tint: 0.1,
        contrast: 1.12,
        saturation: 1.1,
        vibrance: 0.2,
        shadowTint: { color: '#2f6f6a', amount: 0.06 },
        highlightTint: { color: '#ffd09a', amount: 0.08 },
        vignette: 0.18,
      },
    },
    // Karst pasture: dry tawny grass in summer, fresh green in spring, ochre in autumn. Dark tints (a tint's brightness
    // scales the grass) and little of the dry-straw wash (`moisture`): at full strength it bleaches the steep sunny slopes to beige.
    // (`depth`: karst turf in tussocks with limestone and red soil showing between them out in the open, beech
    // litter between them in the woods)
    groundTint: {
      grass: '#857838',
      amount: 0.75,
      moisture: 0.4,
      depth: 1,
      bare: { soil: 0.3, stone: 0.5, colour: LIMESTONE, high: TOP_PASTURE },
    },
    groundTints: {
      spring: {
        grass: '#6f8f3c',
        amount: 0.7,
        variety: 1,
        moisture: 0.5,
        depth: 0.8,
        bare: { soil: 0.3, stone: 0.5, colour: LIMESTONE, high: TOP_PASTURE },
      },
      autumn: {
        grass: '#80602c',
        amount: 0.75,
        moisture: 0.4,
        depth: 1,
        bare: { soil: 0.3, stone: 0.5, colour: LIMESTONE, high: TOP_PASTURE },
      },
    },
  },
  route: data.route,
  surfaces: ['tarmac'],
};
