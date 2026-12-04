import type { MapInfo } from '../shared/types';
import data from './route.json';
import { rattlerStages } from './stages';

/**
 * Light part of the map (menus, stage select, URL defaults). ./map.ts spreads it into the full `MapDef`, loaded on
 * demand (`loadMap`, ../index.ts). `route` = the stage road's control points (the lidar centre line,
 * `scripts/realmap/network.py` config `stageLine`).
 */
export const rattlerInfo: MapInfo = {
  id: 'rattler',
  name: 'Rattler',
  stages: rattlerStages,
  seed: 5812,
  geo: { lat: data.meta.origin[0], lon: data.meta.origin[1] },
  credits: [
    'Road surface, height and banks: USGS 3D Elevation Program (3DEP) lidar point cloud, public domain',
    'Elevation: USGS 3DEP bare-earth DEM, public domain; horizon: AWS Terrain Tiles (Terrarium)',
    'Roads, land use: (c) OpenStreetMap contributors (ODbL)',
    'Land cover: ESA WorldCover 10 m 2021 v200 (CC BY 4.0)',
  ],
  sources: [
    {
      label: 'USGS 3D Elevation Program (3DEP)',
      url: 'https://www.usgs.gov/3d-elevation-program',
      note: 'lidar point cloud PA_Northcentral_B3_2019 (road surface per metre, banks, ground along the stage) and the bare-earth DEM - US public domain',
    },
    {
      label: 'OpenStreetMap',
      url: 'https://www.openstreetmap.org/copyright',
      note: 'side roads and tracks, land use - (c) OpenStreetMap contributors, ODbL',
    },
    {
      label: 'AWS Terrain Tiles (Terrarium)',
      url: 'https://registry.opendata.aws/terrain-tiles/',
      note: 'far horizon elevation',
    },
    {
      label: 'ESA WorldCover 10 m 2021 v200',
      url: 'https://esa-worldcover.org/',
      note: 'land cover - contains modified Copernicus Sentinel data (2021), CC BY 4.0',
    },
  ],
  stageNumber: 1,
  bounds: { minX: -2500, maxX: 2500, minZ: -2300, maxZ: 2300 },
  environment: {
    sunElevation: 50,
    sunAzimuth: 300,
    // A July afternoon: high sun from the south-west through a hazy summer sky. ?tod=<hours> to try others.
    timeOfDay: 15.5,
    season: 'summer',
    months: { spring: 5, summer: 7, autumn: 10 },
    turbidity: 4.5,
    rayleigh: 1.6,
    skyBrightness: 0.45,
    fogColor: 'sky',
    fogBrightness: 0.6,
    fogDensity: 0.00035,
    exposure: 0.9,
    // (under the forest the shade is lit by the canopy and the floor, not the blue sky: grey-brown stones and mid-green
    // ground in the shade of the onboards)
    fillSky: '#a7b096',
    envDiffuse: 0.48,
    // (the forest floor past the shadow map's reach: the baked crown shadows nearly as dark as the real ones)
    canopyShadow: 0.85,
    grade: {
      warmth: 0.05,
      contrast: 1.06,
      saturation: 1.02,
      vibrance: 0.08,
      vignette: 0.1,
      // (the shade of the onboards is grey-brown, not the sky's blue)
      shadowTint: { color: '#8c7048', amount: 0.45 },
    },
    // (July: green undergrowth over the floor, brown leaf litter mostly under the hemlock)
    // (`crop`: the meadows' uncut grass under its seed heads, a desaturated straw-green; map.ts meadow splat)
    groundTint: {
      grass: '#5f7e36',
      amount: 0.75,
      shade: 0.55,
      litter: 0.2,
      crop: '#8e9360',
      sheen: 0.3,
    },
    groundTints: {
      spring: {
        grass: '#74a23e',
        amount: 0.65,
        variety: 1,
        shade: 0.5,
        crop: '#7f9a4c',
      },
      autumn: { grass: '#8a7a3a', amount: 0.6, shade: 0.5, crop: '#9a8a55' },
    },
  },
  route: data.route,
  surfaces: ['gravel'],
};
