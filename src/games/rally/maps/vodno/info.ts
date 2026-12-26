import { shiftedRoute } from '../shared/real-map';
import type { MapInfo } from '../shared/types';
import { stageLineStages, stageShift } from './hairpin-shift';
import data from './route.json';
import stageRoute from './stage-route.json';
import { vodnoStages } from './stages';

/**
 * Light part of the Vodno map (menus, stage select, URL defaults): the map and its stage. ./map.ts spreads it into the
 * full `MapDef` and is loaded on demand (`loadStage`, ../index.ts).
 */
export const vodnoInfo: MapInfo = {
  id: 'vodno',
  name: 'Vodno Hillclimb',
  stages: stageLineStages(vodnoStages),
  seed: 5210,
  geo: { lat: data.meta.origin[0], lon: data.meta.origin[1] },
  credits: data.meta.sources,
  sources: [
    {
      label: 'OpenStreetMap',
      url: 'https://www.openstreetmap.org/copyright',
      note: 'the streets and roads of Vodno, Kisela Voda and Nerezi, every building footprint, the cable car line and its stations, the Millennium Cross and the antenna mast - (c) OpenStreetMap contributors, ODbL',
    },
    {
      label: 'Overpass API',
      url: 'https://overpass-api.de/',
      note: 'how the OpenStreetMap data was downloaded',
    },
    {
      label: 'Microsoft Global ML Building Footprints',
      url: 'https://github.com/microsoft/GlobalMLBuildingFootprints',
      note: 'the houses OpenStreetMap does not have yet - ODbL',
    },
    {
      label: 'Copernicus DEM GLO-30 (via OpenTopography)',
      url: 'https://doi.org/10.5069/G9028PQB',
      note: 'elevation of the mountain (the woods lowered by the canopy height) - (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA',
    },
    {
      label: 'AWS Terrain Tiles (Terrarium)',
      url: 'https://registry.opendata.aws/terrain-tiles/',
      note: 'elevation of the town at the start and of the far horizon (Skopje valley, Skopska Crna Gora, Sar Mountains) - SRTM / EU-DEM derived, see the tile attributions',
    },
    {
      label: 'ESA WorldCover 10 m 2021 v200',
      url: 'https://esa-worldcover.org/',
      note: 'land cover (woods, scrub, built-up land) - contains modified Copernicus Sentinel data (2021), CC BY 4.0',
    },
    {
      label: 'Copernicus Sentinel-2 L2A',
      url: 'https://registry.opendata.aws/sentinel-2-l2a-cogs/',
      note: 'which woods are pine and which are oak and hornbeam, from a winter and a summer scene, and where they are closed - contains modified Copernicus Sentinel data (2025)',
    },
    {
      label: 'High Resolution Canopy Height Maps (Meta / WRI)',
      url: 'https://registry.opendata.aws/dataforgood-fb-forests/',
      note: 'where the woods are closed or open, how tall they stand and every tree outside them - Meta and World Resources Institute, imagery (c) Maxar 2018-2020, CC BY 4.0',
    },
    {
      label: 'Millennium Cross (Wikipedia)',
      url: 'https://en.wikipedia.org/wiki/Millennium_Cross',
      note: 'height and look of the cross on Krstovar - reference only',
    },
    {
      label: 'Vodno (Wikipedia)',
      url: 'https://en.wikipedia.org/wiki/Vodno',
      note: 'the mountain, its woods and the cable car - reference only',
    },
    {
      label: "YouTube videos of Vodno, the owner's photos",
      note: 'roadside details of the stage - reference only, nothing copied',
    },
  ],
  stageNumber: 5,
  bounds: { minX: -3000, maxX: 3000, minZ: -1750, maxZ: 1750 },
  environment: {
    // (oak, locust and hornbeam woods: a few small sun flecks (the dark asphalt shows them strongly); dark feet round the trunks)
    canopyGaps: 0.7,
    plantColour: 1.2,
    trunkShade: 0.9,
    sunElevation: 30,
    // Morning sun from the south-east (azimuth from +Z towards +X; +Z = south).
    sunAzimuth: 35,
    // 10:00: the valley haze of Skopje, the pine slope in the mountain's shade.
    timeOfDay: 10,
    // Autumn is November: the oaks, hornbeams and locusts nearly bare (late autumn, trees/seasons.ts), the pines green.
    months: { spring: 4, summer: 7, autumn: 11 },
    // The night sky over Skopje from its mountain: the city's glow over the whole northern sky (~Bortle 6-7), a darker
    // south over the hills (engine/night-sky/). Skopje by district (centres), so the glow spreads as the city does.
    nightSky: {
      lat: data.meta.origin[0],
      lon: data.meta.origin[1],
      sqm: 19.2,
      towns: [
        { name: 'Centar', lat: 41.996, lon: 21.431, pop: 120000, radius: 2 },
        { name: 'Karposh', lat: 42.006, lon: 21.395, pop: 60000, radius: 2 },
        {
          name: 'Kisela Voda',
          lat: 41.979,
          lon: 21.441,
          pop: 60000,
          radius: 2,
        },
        { name: 'Aerodrom', lat: 41.985, lon: 21.466, pop: 75000, radius: 2.5 },
        { name: 'Gazi Baba', lat: 42.006, lon: 21.47, pop: 75000, radius: 3 },
        {
          name: 'Chair and Butel',
          lat: 42.016,
          lon: 21.44,
          pop: 100000,
          radius: 3,
        },
        {
          name: 'Gjorche Petrov',
          lat: 42.01,
          lon: 21.352,
          pop: 45000,
          radius: 2,
        },
        { name: 'Saraj', lat: 41.996, lon: 21.33, pop: 35000, radius: 2.5 },
        { name: 'Kumanovo', lat: 42.132, lon: 21.714, pop: 75000 },
        { name: 'Tetovo', lat: 42.006, lon: 20.971, pop: 85000 },
      ],
    },
    cloudCoverage: 0.25,
    // Green forest with warm sun patches; keeps the valley haze of Skopje, a light warm grade.
    turbidity: 4,
    rayleigh: 1.8,
    skyBrightness: 0.5,
    fogColor: '#c9ccc6',
    fogDensity: 0.0003,
    exposure: 1,
    grade: {
      warmth: 0.08,
      contrast: 1.04,
      saturation: 1.05,
      vibrance: 0.1,
      vignette: 0.1,
    },
    // The pine woods' floor (the trail start's street view): needles and litter on dark earth, in the crowns' shade.
    groundTint: {
      grass: '#7a8a4c',
      amount: 0.5,
      variety: 0.45,
      litter: 0.4,
      shade: 0.6,
      // (a dry south-facing hill: tufts with dusty soil and a few schist chips between them in the open, leaves and
      // soil under the coppice; the references show bare earth under the shrubs, not a lawn)
      depth: 0.8,
      bare: { soil: 0.75, stone: 0.15 },
    },
    // Summer is the map's own look; the grass of an April hillside and of an October one.
    groundTints: {
      spring: {
        grass: '#76a44a',
        amount: 0.65,
        variety: 1,
        litter: 0.6,
        shade: 0.55,
        depth: 0.6,
        bare: { soil: 0.45, stone: 0.15 },
      },
      autumn: {
        grass: '#86703f',
        amount: 0.62,
        shade: 0.55,
        depth: 0.8,
        bare: { soil: 0.75, stone: 0.15 },
      },
    },
  },
  // The road's centre line (the network's stage road: the first crossroad's extra lane and the big hairpin move it): the same points as the
  // full map's road.
  route: shiftedRoute(stageRoute.route, stageShift),
  // The road's surface, then each section's (the crossroad's wide stretch, the lined road, the re-laid asphalt - its
  // painted stretch through the big hairpin's junction first - and its paler lay above the joint, the lined road
  // again): see `infoOf` in ../index.ts.
  surfaces: [
    'tarmac',
    'tarmac',
    'tarmac',
    'tarmac',
    'tarmac',
    'tarmac',
    'tarmac',
  ],
};
