import type { MapInfo } from '../shared/types';
import data from './route.json';
import { glasbachStages } from './stages';

/**
 * Light part of the map (menus, stage select, URL defaults). ./map.ts spreads it into the full `MapDef`, loaded on
 * demand (`loadMap`, ../index.ts). `route` = the stage road's control points (OpenStreetMap L 1027,
 * `scripts/realmap/network.py scripts/realmap/glasbach.json`).
 */
export const glasbachInfo: MapInfo = {
  id: 'glasbach',
  name: 'Glasbach',
  stages: glasbachStages,
  seed: 6127,
  geo: { lat: data.meta.origin[0], lon: data.meta.origin[1] },
  credits: [
    'Elevation and road cross slope: Thuringia DGM1 1 m from airborne laser scanning 2020-2025, (c) GDI-Th, CC BY 4.0; far horizon: AWS Terrain Tiles (Terrarium)',
    'Roads, buildings, land use: (c) OpenStreetMap contributors (ODbL)',
    'Land cover: ESA WorldCover 10 m 2021 v200 (CC BY 4.0); leaf type: Copernicus Sentinel-2 (2025)',
    'Buildings (storeys, use, heights, roofs): Thuringia cadastre (ALKIS) and 3D buildings (LoD2), (c) GDI-Th, CC BY 4.0',
    'Trees near the road (place, height): Thuringia airborne laser scanning point cloud (2022), (c) GDI-Th, CC BY 4.0',
  ],
  sources: [
    {
      label: 'OpenStreetMap',
      url: 'https://www.openstreetmap.org/copyright',
      note: 'the stage road, side roads and tracks, buildings, land use - (c) OpenStreetMap contributors, ODbL',
    },
    {
      label: 'AWS Terrain Tiles (Terrarium)',
      url: 'https://registry.opendata.aws/terrain-tiles/',
      note: 'the far horizon beyond the map',
    },
    {
      label: 'ESA WorldCover 10 m 2021 v200',
      url: 'https://esa-worldcover.org/',
      note: 'land cover - contains modified Copernicus Sentinel data (2021), CC BY 4.0',
    },
    {
      label: 'Copernicus Sentinel-2 L2A',
      url: 'https://registry.opendata.aws/sentinel-2-l2a-cogs/',
      note: 'which woods are beech and which are spruce, from a winter and a summer scene - contains modified Copernicus Sentinel data (2025)',
    },
    {
      label: 'Thuringia DGM1 (GDI-Th)',
      url: 'https://geoportal.thueringen.de/gdi-th/download-offene-geodaten/download-hoehendaten',
      note: "the 1 m ground and the point cloud from the state laser scan (2020-2025): terrain, the road's crests and dips and its cross slope, every tree within 110 m of the road and its height - (c) GDI-Th, CC BY 4.0",
    },
    {
      label: 'Geoportal Thüringen (GDI-Th)',
      url: 'https://www.geoportal-th.de/',
      note: 'cadastre buildings (ALKIS) and 3D buildings (LoD2): storeys, use, wall heights and roof shapes of the houses along the road - (c) GDI-Th, CC BY 4.0',
    },
  ],
  stageNumber: 1,
  bounds: { minX: -2100, maxX: 2100, minZ: -2300, maxZ: 2300 },
  environment: {
    sunElevation: 55,
    sunAzimuth: 230,
    // Race day in June: early afternoon, high sun from the south-west. ?tod=<hours> to try others.
    timeOfDay: 14,
    season: 'summer',
    months: { spring: 4, summer: 6, autumn: 10 },
    // The Thuringian Forest at night: a darkish rural sky (~Bortle 3-4), the spa towns in the valley below, Eisenach to
    // the north, Meiningen and Schmalkalden to the south-east. Town centres.
    nightSky: {
      lat: data.meta.origin[0],
      lon: data.meta.origin[1],
      sqm: 21.2,
      towns: [
        { name: 'Bad Liebenstein', lat: 50.815, lon: 10.354, pop: 7500 },
        { name: 'Bad Salzungen', lat: 50.811, lon: 10.234, pop: 20000 },
        { name: 'Ruhla', lat: 50.892, lon: 10.367, pop: 5000 },
        { name: 'Brotterode', lat: 50.829, lon: 10.443, pop: 2800 },
        { name: 'Schmalkalden', lat: 50.723, lon: 10.449, pop: 19000 },
        { name: 'Eisenach', lat: 50.975, lon: 10.319, pop: 42000 },
        { name: 'Meiningen', lat: 50.568, lon: 10.415, pop: 25000 },
      ],
    },
    turbidity: 3.5,
    rayleigh: 1.4,
    skyBrightness: 0.5,
    fogColor: 'sky',
    fogBrightness: 0.6,
    fogDensity: 0.0003,
    exposure: 0.9,
    fillSky: '#a3ad98',
    envDiffuse: 0.5,
    canopyShadow: 0.8,
    grade: {
      warmth: 0.03,
      contrast: 1.05,
      saturation: 1.02,
      vibrance: 0.06,
      vignette: 0.1,
    },
    // (June: lush green meadows, not yet cut for hay; beech floor of last year's brown leaves under the closed canopy)
    groundTint: {
      grass: '#5c8a34',
      amount: 0.72,
      shade: 0.55,
      // (tussocks and hummocks in the floor, as Rattler: not one flat sheet)
      depth: 1,
      litter: 0.35,
      variety: 0.5,
      crop: '#8e9a5a',
      sheen: 0.3,
    },
    groundTints: {
      spring: {
        grass: '#78a640',
        amount: 0.65,
        variety: 1,
        shade: 0.5,
        depth: 1,
        crop: '#7f9a4c',
      },
      autumn: {
        grass: '#7f7a3c',
        amount: 0.6,
        shade: 0.5,
        depth: 1,
        crop: '#9a8a55',
      },
    },
  },
  route: data.route,
  surfaces: ['tarmac'],
};
