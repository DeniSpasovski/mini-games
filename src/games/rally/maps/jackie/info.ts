import type { MapInfo } from '../shared/types';
import data from './route.json';
import { jackieStages } from './stages';

/**
 * Light part of the map (menus, stage select, URL defaults). ./map.ts spreads it into the full `MapDef`, loaded on
 * demand (`loadMap`, ../index.ts). `route` = the stage route's control points (`scripts/realmap/network.py`).
 */
export const jackieInfo: MapInfo = {
  id: 'jackie',
  name: 'The Jackie',
  stages: jackieStages,
  seed: 4041,
  geo: { lat: data.meta.origin[0], lon: data.meta.origin[1] },
  credits: [
    'Roads, bridges, land use, buildings: (c) OpenStreetMap contributors (ODbL); Kew Gardens buildings OpenStreetMap lacks: NYC Building Footprints (NYC Open Data)',
    'Walls and roofs of the buildings seen from the parkway: NYC 3-D Building Model (NYC Open Data)',
    'Year, floors and class of the buildings: PLUTO (NYC Planning, NYC Open Data); roof colours from USGS NAIP aerial photos (public domain)',
    'Elevation: USGS 3D Elevation Program (3DEP) bare-earth DEM and NYC lidar point cloud (ground, road heights, house roofs), public domain; horizon: AWS Terrain Tiles (Terrarium)',
    'Land cover: ESA WorldCover 10 m 2021 v200 (CC BY 4.0)',
    'Roadside look: YouTube drive videos of the parkway - reference only, nothing copied',
    'Houses along the service road at the start: Google Street View and aerial pictures - reference only, nothing copied',
    'Row houses and shops on 82nd Avenue: Google Street View and aerial pictures - reference only, nothing copied',
    "Tudor houses and the parkway's stone walls at Kew Gardens: Google Street View and aerial pictures - reference only, nothing copied",
    'Towers, apartment blocks and the school at Kew Gardens: street photos on Wikimedia Commons and KartaView - reference only, nothing copied',
    'Parkway walls at the cemeteries and Myrtle Ave: street photos by KartaView contributors, CC BY-SA 4.0 - reference only, nothing copied',
  ],
  sources: [
    {
      label:
        'Google Maps route (Vermont St -> Jackie Robinson Pkwy -> Kew Gardens)',
      url: 'https://www.google.com/maps/dir/40.6808527,-73.8963462/Jackie+Robinson+Pkwy,+New+York,+NY/40.714605,-73.8298097',
      note: 'stage waypoints',
    },
    {
      label: 'OpenStreetMap',
      url: 'https://www.openstreetmap.org/copyright',
      note: 'road network (every street, ramp, bridge and tunnel), land use, buildings with NYC roof heights - (c) OpenStreetMap contributors, ODbL',
    },
    {
      label: 'USGS 3D Elevation Program (3DEP)',
      url: 'https://www.usgs.gov/3d-elevation-program',
      note: 'bare-earth lidar elevation; at the Kew Gardens end 1 m ground and road heights from the 2013-14 New York City lidar point cloud; house roof shapes and rooftop stair houses from the same point cloud - US public domain',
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
    {
      label: 'NYC Planimetric Database (NYC Open Data)',
      url: 'https://opendata.cityofnewyork.us/',
      note: 'street widths (roadbed, medians), surveyed spot heights, Kew Gardens islands, painted medians and park - NYC Office of Technology and Innovation',
    },
    {
      label: 'NYC Building Footprints (NYC Open Data)',
      url: 'https://data.cityofnewyork.us/d/5zhs-2jue',
      note: 'roof heights and tax lot of the buildings, and the Kew Gardens buildings missing from OpenStreetMap - NYC Office of Technology and Innovation',
    },
    {
      label: 'NYC 3-D Building Model (NYC Open Data)',
      url: 'https://data.cityofnewyork.us/d/tnru-abg2',
      note: 'walls and roofs of the buildings seen from the parkway - NYC Office of Technology and Innovation',
    },
    {
      label: 'PLUTO (NYC Open Data)',
      url: 'https://data.cityofnewyork.us/d/64uk-42ks',
      note: 'building class, year built and floors per tax lot - NYC Department of City Planning',
    },
    {
      label: 'USGS NAIP Plus aerial photos',
      url: 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer',
      note: 'one roof colour per building (the photos are not shipped) - US public domain, USDA / USGS',
    },
    {
      label: 'NYC DOT Bike Routes (NYC Open Data)',
      url: 'https://data.cityofnewyork.us/d/mzxg-pwib',
      note: 'protected bike lanes - NYC Department of Transportation',
    },
    {
      label: 'NYC Forestry Tree Points (NYC Open Data)',
      url: 'https://data.cityofnewyork.us/d/hn5i-inap',
      note: 'species and trunk size of the trees beside the parkway - NYC Department of Parks & Recreation',
    },
    {
      label: 'NYC Parks Entitation vegetation survey (NYC Open Data)',
      url: 'https://data.cityofnewyork.us/d/ud2m-5tb4',
      note: 'main tree species of each patch of the park woods - NYC Department of Parks & Recreation',
    },
  ],
  stageNumber: 3,
  bounds: { minX: -3300, maxX: 3700, minZ: -2400, maxZ: 2400 },
  previewRelief: 1.8,
  previewCut: 'route',
  environment: {
    sunElevation: 42,
    sunAzimuth: 330,
    // Hazy morning on the parkway: low sun from the east (~29 deg). ?tod=<hours> to try others.
    timeOfDay: 8,
    months: { spring: 5, summer: 7, autumn: 10 },
    // The night sky of New York City (~Bortle 9): an orange-grey city glow all round, brightest toward Manhattan in the
    // west, only the brightest stars and the moon (engine/night-sky/). Borough and airport centres.
    nightSky: {
      lat: data.meta.origin[0],
      lon: data.meta.origin[1],
      sqm: 17.4,
      // In the city: the glow comes from all round, the horizon a few times the zenith, not a distant town's dome.
      domes: 0.3,
      towns: [
        {
          name: 'Manhattan',
          lat: 40.754,
          lon: -73.984,
          pop: 1600000,
          radius: 4,
        },
        { name: 'Brooklyn', lat: 40.65, lon: -73.95, pop: 2600000, radius: 8 },
        { name: 'Queens', lat: 40.72, lon: -73.8, pop: 2300000, radius: 9 },
        { name: 'The Bronx', lat: 40.84, lon: -73.87, pop: 1400000, radius: 6 },
        {
          name: 'Staten Island',
          lat: 40.58,
          lon: -74.15,
          pop: 500000,
          radius: 7,
        },
        {
          name: 'Jersey City and Newark',
          lat: 40.73,
          lon: -74.17,
          pop: 1000000,
          radius: 8,
        },
        {
          name: 'Nassau County',
          lat: 40.73,
          lon: -73.59,
          pop: 1400000,
          radius: 12,
        },
        {
          name: 'JFK Airport',
          lat: 40.641,
          lon: -73.778,
          pop: 200000,
          radius: 3,
        },
        {
          name: 'LaGuardia Airport',
          lat: 40.777,
          lon: -73.872,
          pop: 100000,
          radius: 2,
        },
      ],
    },
    // Natural city colours: facades and paint as they are, a lighter haze.
    turbidity: 4,
    rayleigh: 1.8,
    skyBrightness: 0.4,
    fogColor: 'sky',
    fogBrightness: 0.58,
    fogDensity: 0.00042,
    exposure: 0.88,
    grade: {
      warmth: 0.04,
      contrast: 1.08,
      saturation: 1.04,
      vibrance: 0.1,
      vignette: 0.12,
    },
    // Evening: city golden hour, warm light and a pink horizon.
    goldenHour: {
      turbidity: 4.5,
      rayleigh: 2.5,
      skyBrightness: 0.5,
      fogColor: '#b39c8c',
      exposure: 1.15,
      grade: {
        warmth: 0.2,
        contrast: 1.12,
        saturation: 1.1,
        vibrance: 0.15,
        shadowTint: { color: '#3a5a7a', amount: 0.08 },
        highlightTint: { color: '#ffcf8a', amount: 0.1 },
        vignette: 0.18,
      },
    },
    // Summer grass a deeper, greener olive (the drive video's verges, hue ~85 against the game's ~62); under the lidar
    // woods' closed crowns a dark forest floor (`shade`, drive video 3:27-3:32: litter and humus, the mown verge stays green).
    // Tussocks and hollows (`depth`): full in the woods, over half out on the open grass (`depthOpen`).
    groundTint: {
      grass: '#5c7d3c',
      amount: 0.7,
      shade: 0.55,
      variety: 1,
      depth: 1,
      depthOpen: 0.55,
      straw: 0.6,
      moisture: 0.55,
    },
    groundTints: {
      spring: {
        grass: '#72a640',
        amount: 0.65,
        variety: 1,
        shade: 0.5,
        depth: 1,
        depthOpen: 0.55,
        straw: 0.3,
      },
      autumn: {
        grass: '#867438',
        amount: 0.65,
        shade: 0.5,
        variety: 0.5,
        depth: 1,
        depthOpen: 0.55,
        straw: 0.3,
      },
    },
  },
  route: data.route,
  surfaces: ['tarmac'],
};
