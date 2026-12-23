import { ASPHALT_04_SOURCE, type MapInfo } from '../shared/types';
import data from './route.json';
import { ajvatovciStages } from './stages';

/**
 * Light part of the map (menus, stage select, URL defaults): everything the menus need without the baked data.
 * ./map.ts spreads it into the full `MapDef` and is loaded on demand (`loadMap`, ../index.ts).
 * `route` / `surfaces` are the menu's route outline and surface tags - tests/rally/map-registry.test.ts checks them
 * against the full map.
 */
export const ajvatovciInfo: MapInfo = {
  id: 'ajvatovci',
  name: 'Ajvatovci Hill',
  stages: ajvatovciStages,
  seed: 4207,
  geo: { lat: data.meta.origin[0], lon: data.meta.origin[1] },
  credits: [
    ...data.meta.sources,
    'Village trees: Meta and World Resources Institute, High Resolution Canopy Height Maps (CC BY 4.0), imagery (c) Maxar 2018-2020',
  ],
  sources: [
    {
      label: 'Google Maps route (start -> Ajvatovci Hill)',
      url: 'https://www.google.com/maps/dir/42.0001365,21.5777226/42.0085904,21.6141518',
      note: 'stage waypoints',
    },
    {
      label: 'OpenStreetMap',
      url: 'https://www.openstreetmap.org/copyright',
      note: 'route, roads, railways, canals, land use, buildings, power lines - (c) OpenStreetMap contributors, ODbL',
    },
    {
      label: 'High Resolution Canopy Height Maps (Meta / WRI)',
      url: 'https://registry.opendata.aws/dataforgood-fb-forests/',
      note: 'the trees of the village gardens where they stand - Meta and World Resources Institute, imagery (c) Maxar 2018-2020, CC BY 4.0',
    },
    {
      label: 'AWS Terrain Tiles (Terrarium)',
      url: 'https://registry.opendata.aws/terrain-tiles/',
      note: 'elevation - SRTM / EU-DEM derived',
    },
    {
      label: 'ESA WorldCover 10 m 2021 v200',
      url: 'https://esa-worldcover.org/',
      note: 'land cover - contains modified Copernicus Sentinel data (2021), CC BY 4.0',
    },
    {
      label: 'Microsoft Global ML Building Footprints',
      url: 'https://github.com/microsoft/GlobalMLBuildingFootprints',
      note: 'building footprints where OSM has none, ODbL',
    },
    {
      label: 'Microsoft ML Road Detections',
      url: 'https://github.com/microsoft/RoadDetections',
      note: 'tracks and lanes OpenStreetMap does not have, detected in Bing Maps imagery - (c) Microsoft, ODbL',
    },
    ASPHALT_04_SOURCE,
  ],
  stageNumber: 1,
  // Stage + free-drive background: Ilinden town / A2 (west, south-west) and Marino (south). The baked
  // detail heights / land cover / roads / buildings cover this box (scripts/realmap/ajvatovci.json).
  bounds: { minX: -4300, maxX: 4600, minZ: -3450, maxZ: 3500 },
  environment: {
    // The streams hold slow, silty, weedy water (the drains and the canal are dry ditches).
    waterMurk: 1,
    sunElevation: 40,
    // Afternoon sun from the south-west (azimuth from +Z towards +X; +Z = south).
    sunAzimuth: 315,
    // Hot June morning, 07:30: low sun (~22 deg) in the east. ?tod=<hours> to try.
    timeOfDay: 7.5,
    months: { spring: 4, summer: 6, autumn: 10 },
    // The night sky over the Skopje valley's east end: a rural sky (~Bortle 5) with Skopje's glow to the west, the
    // airport's to the south, Kumanovo's to the north-east (engine/night-sky/). Positions: town centres.
    nightSky: {
      lat: data.meta.origin[0],
      lon: data.meta.origin[1],
      sqm: 20.4,
      towns: [
        { name: 'Skopje', lat: 41.996, lon: 21.432, pop: 600000, radius: 9 },
        {
          name: 'Skopje airport',
          lat: 41.962,
          lon: 21.621,
          pop: 15000,
          radius: 1.2,
        },
        { name: 'Ilinden', lat: 41.994, lon: 21.581, pop: 8000, radius: 1.5 },
        { name: 'Petrovec', lat: 41.939, lon: 21.615, pop: 4000 },
        { name: 'Kumanovo', lat: 42.132, lon: 21.714, pop: 75000 },
        { name: 'Veles', lat: 41.716, lon: 21.775, pop: 43000 },
        { name: 'Sveti Nikole', lat: 41.865, lon: 21.943, pop: 13000 },
      ],
    },
    cloudCoverage: 0.25,
    // Golden farmland morning: light warm haze, pale blue sky above, warm light.
    turbidity: 4,
    rayleigh: 1.9,
    skyBrightness: 0.4,
    fogColor: '#d6cbb4',
    fogDensity: 0.00042,
    exposure: 0.92,
    grade: {
      warmth: 0.3,
      contrast: 1.1,
      saturation: 1.08,
      vibrance: 0.15,
      shadowTint: { color: '#2f6f6a', amount: 0.05 },
      highlightTint: { color: '#ffd08a', amount: 0.12 },
      vignette: 0.15,
    },
    // Summer: the meadows are straw by July (`moisture` low: no lush hollows, `straw`: drifts of dry stalks) over dusty
    // loam, wheat parcels the dull straw of the ground between the stalks (not yellow).
    // (`depth`: the field margins, ditch banks and hill pasture in tussocks with dry loam between them; the fields
    // themselves are the crop layer and stay as they are)
    groundTint: {
      grass: '#a89a5c',
      amount: 0.78,
      crop: '#a08f63',
      moisture: 0.4,
      straw: 0.6,
      depth: 0.8,
      bare: { soil: 0.75 },
    },
    groundTints: {
      spring: {
        grass: '#5fae2e',
        amount: 0.85,
        crop: '#6c9550',
        variety: 1,
        depth: 0.45,
        bare: { soil: 0.6 },
      },
      autumn: {
        grass: '#847636',
        amount: 0.85,
        crop: '#7e5f2e',
        depth: 0.6,
        bare: { soil: 0.7 },
      },
    },
  },
  route: data.route,
  surfaces: ['tarmac_gravel', 'tarmac_gravel'],
};
