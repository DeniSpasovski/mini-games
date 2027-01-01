import type { AmbienceKind } from '../../game/scene-audio';
import type { Weather, WeatherTuning } from '../../weather';
import type { SourceLink } from '../../../../shared/about';
import type { TimeOfDayId } from '../../game/time-of-day';
import type { GearingId } from '../../physics/types';
import type { SurfaceId } from '../../physics/surfaces';
import type { TyreId } from '../../physics/tyres';
import type { Season } from '../../season';
import type { PavingId } from '../../engine/paving';
import type { NetworkDef } from '../../world/v2/types';

/**
 * Map format. A map is pure data: the world (heightfield, road, scatter) is
 * generated deterministically from it, so editing a map = editing this object.
 * See .claude/skills/rally-maps/SKILL.md for the editing workflow.
 *
 * World axes: +X east, +Z SOUTH (north = -Z), +Y up. Units: metres.
 * (three.js is right-handed: with +Z north a real-world map would be mirrored.)
 */
/** An external resource used by a map or car: data set, model, reference (shared with the other games' About screens). */
export type { SourceLink };

/** The scanned asphalt under the shared `road_tarmac` texture. */
export const ASPHALT_04_SOURCE: SourceLink = {
  label: 'Asphalt 04 (Poly Haven)',
  url: 'https://polyhaven.com/a/asphalt_04',
  note: 'road asphalt - by Sergej Majboroda and Jenelle van Heerden, CC0',
};

export interface PlazaIsland {
  kind: 'island' | 'painted' | 'sidewalk';
  pts: number[];
}

/**
 * A MAP is the world (terrain, roads, land cover, scatter, buildings, environment); the stages that run on it are
 * `stages` (StageDef: route direction, start / finish / splits, closures, event props, tyre). Players only see stages
 * (menus, times, URLs); the map viewer shows a map with one of its stages (a stage picker). The world never depends on
 * the stage.
 */
/** Countries a map can be in: their hand flags, and more later (spectator flags: world/fan-variants.ts). */
export type Country = 'mk' | 'us' | 'de';

export interface MapDef {
  id: string;
  name: string;
  /** Where the map is: North Macedonia or the USA. Fans only wave this country's flag. */
  country: Country;
  /**
   * Recorded background (game/scene-audio.ts): `summer` = cicadas (forest birds in spring and autumn), `pasture` = goat
   * bells, `birds` = a European forest; on a night these fall silent, or crickets in summer. `city` = distant traffic,
   * always; none = only the wind.
   */
  ambience?: AmbienceKind;
  /** The stages on this map (menu order). A stage id is never renamed once released: times are stored by it. */
  stages: StageDef[];
  seed: number;
  /** Area that is rendered / streamed. Terrain outside rises to form a horizon. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /**
   * Stage-select view (baked stage card, tools/stage-card.ts): vertical exaggeration of the card's relief, e.g. 1.8
   * for a flat city map so its terrain still reads from the air. Default 1. Changing it needs no re-bake.
   */
  previewRelief?: number;
  /**
   * Baked stage card of a forest map (tools/stage-card-bake.ts), all optional: `shade` = hillshade from the card's
   * height grid over the image, 0..1 (flat crowns from above hide the hills); `road` = the stage road drawn over the
   * crowns as a pale line this many pixels wide; `variants` = every tree in its own variant's colour (autumn turns
   * tree by tree); `crowns` = the crown discs' radius x this (a closed canopy whose crowns touch, so the ground does not
   * show through as green in autumn); `turned` = the share of trees in the season's colours on a spring / autumn card,
   * the rest still in summer green (default all); `colorAs` = tree type -> the type whose crown colour its discs take
   * on the card, or a '#rrggbb' disc colour (a crown that reads teal from above). Changing them needs a re-bake.
   */
  previewCard?: {
    shade?: number;
    road?: number;
    variants?: boolean;
    crowns?: number;
    turned?: number;
    colorAs?: Record<string, string>;
  };
  /**
   * Stage card cut: 'route' = the smallest rectangle round the stage (turned to follow it, a longer and sharper
   * picture) instead of the north-up box. Needs a re-bake.
   */
  previewCut?: 'route';
  terrain: TerrainDef;
  /** Far land around a real map (terrain + land cover, no roads / buildings), drawn as a backdrop: world/horizon.ts. */
  horizon?: HorizonDef;
  /** Tall buildings far outside the baked area (a city's skyline), drawn with the backdrop: world/horizon.ts. */
  skyline?: SkylineBuilding[];
  road: RoadDef;
  /** Procedural vegetation / rocks per terrain chunk. */
  scatter: ScatterRule[];
  /**
   * Narrows the area the scatter (trees, bushes, rocks) is generated in, inside `bounds` (any side left out keeps the bounds'): for
   * land no camera can see - the far side of a ridge - where it only costs generation time, memory and canopy-shadow work.
   */
  scatterBounds?: Partial<MapDef['bounds']>;
  /**
   * Trees (not the drive-through bushes) stand at least `dist` m from the stage road's edge between `from` and `to` m along it (a verge of open ground: a road
   * through a suburb, a forest road with the trees set back), easing in and out over `fade` m (default 30) at the ends.
   */
  treeSetback?: { from: number; to: number; dist: number; fade?: number }[];
  /** Open ground by the stage road (outlines, x, z): no scattered tree, bush or rock on it, only the grass and small plants. */
  openGround?: number[][];
  /** Trees placed where they really stand (a canopy height model's crowns, scripts/realmap/canopy.py): world/scatter.ts. */
  realTrees?: RealTreesDef;
  /**
   * Trees (not bushes) whose low leaves (under 4 m above the stage road) would reach more than this many m past its edge
   * take another pose (variant, rotation, size) that keeps them off: world/scatter.ts `lowOverRoad`.
   */
  treeCrownClear?: number;
  /**
   * Higher limbs too: a solid scattered tree whose leaves under `height` m above the stage road reach more than `reach` m
   * past its edge steps back from the road by what is left (at most twice 4 m), pose unchanged. A big oak's limbs across a
   * narrow forest road. world/scatter.ts.
   */
  treeCrownHigh?: { height: number; reach: number };
  /**
   * Scattered trees end at most this far from the camera (m), below the quality's `forestDistance`; the far forest
   * (far tree impostors, then the canopy shell) takes over from here. For a flat, closed forest, where the trees past it
   * stand behind the first rows and only cost GPU time; not for a map with views over the woods (a climb, a ridge).
   */
  forestDistance?: number;
  /**
   * The detail grass (world/scatter.ts): `density` = the share of the rules' plants kept, `bald` = the noise level above
   * which the ground has a bald spot (0.45 = ~9 % of it, 0.3 = ~21 %). Unset = a full carpet (1, 0.45).
   */
  grassCover?: {
    density?: number;
    bald?: number;
    /** The tall grass starts low beside the road (mown, driven over) and has its height this many metres on (shader plants). */
    mown?: number;
    /** The grass cards (WebGL), where they are kept otherwise. */
    cards?: { density?: number; bald?: number };
    /** The short grass (world/shader-grass.ts). */
    turf?: TurfDef;
    /**
     * What grows in the tall grass (WebGPU), in clumps about a metre wide: the share of leafy
     * `forbs`, of white `flowers` among those (not in autumn), of `spikes` (dense timothy heads, else loose plumes)
     * among the seed heads, how much the clumps differ in height (`uneven`), and how close the stems of a bunch stand
     * (`fine`, 1 = 58 mm; less for low dry grass). `straw`: how far its stems are dead and bleached outside spring.
     */
    mix?: {
      forbs: number;
      flowers: number;
      spikes: number;
      uneven: number;
      fine?: number;
      straw?: number;
      /**
       * A dry stand (not in spring): `oats` = the share of the seed heads that are loose and nodding, pale spikelets
       * hanging from the stem (the stand leans more and stays green low down); `dead` = the share of the stems that are
       * last year's, dark and taller.
       */
      oats?: number;
      dead?: number;
    };
  };
  /**
   * Hero trees near the stage road: within `dist` m of its edge, `share` of the scattered trees of a generated species
   * (the `swap` key: a tree asset id) stand as its pack model instead (`asset`, a `pack_*` id, at `scale` x the rule's scale), not nearer
   * than `minRoadDist`. The forest beyond stays generated. world/scatter.ts.
   */
  heroTrees?: {
    dist: number;
    swap: Record<
      string,
      {
        asset: string;
        share: number;
        scale: [number, number];
        minRoadDist?: number;
      }
    >;
  };
  /** Props placed along the road (posts, signs, bales, crowds...). */
  roadside: RoadsideRule[];
  /** Continuous barriers along the road (Jersey wall, guard rail): one swept mesh, not separate props. */
  barriers?: BarrierRule[];
  /** OSM park furniture, barriers and fences along the stage (`data.json` features); placed by the map's own landmark. */
  features?: MapFeatures;
  /** Guard rails derived from the ground where the valley side drops away (world/drop-rails.ts); `barriers` win. */
  dropRails?: DropRails;
  /** City dressing (parked cars, spectators, police / fire vehicles) placed from the road network: world/street-dressing.ts. */
  streetDressing?: StreetDressing;
  /** Power line supports [x, z] and line polylines (flat x, z lists), baked from OSM: towers / poles + cables (world/power-lines.ts). */
  pylons?: [number, number][];
  powerLines?: number[][];
  /** Cable cars (gondola lines): pylons, two ropes and static cabins between the stations (world/aerialway.ts). */
  aerialways?: AerialwayDef[];
  /**
   * Railway tracks baked from OSM (`railway=rail`): a ballast bed carved into the terrain, sleepers + rails, and
   * catenary masts / wires on the electrified ones (world/railways.ts). Road decks crossing them clear the wires.
   */
  railways?: RailwayDef[];
  /**
   * Culverts under the stage road where the elevation data says water crosses it (`culverts.json`, baked by
   * scripts/realmap/culverts.py): a pipe with a concrete headwall at both ends, a gully carved to and from it
   * (world/culverts.ts). The road itself is never touched.
   */
  culverts?: CulvertsDef;
  /** City streets: city asphalt on the other roads (centre lines on the wide ones), kerbs, sidewalks, crosswalks and lamps near the stage road (world/street-detail-mesh.ts). */
  cityStreets?: CityStreets;
  /** Barriers along the OTHER carriageways (paths of the given OSM kinds): the same wall / rail as the stage road. */
  pathBarriers?: PathBarrierRule;
  /** Guard rails along a stretch of a side road (world/barriers.ts `sideRoadRailRuns`): one stage-road rail running on up it. */
  sideRoadRails?: SideRoadRail[];
  /**
   * Roads that run in the divided highway's cut beside its carriageways, parallel to the stage road (OSM maps them
   * as ordinary streets: the sunken inner Union Turnpike lanes beside the Jackie). They are treated as carriageways:
   * stage-road level, walls beyond them, path barriers, lane markings, no sidewalks. `reach` = max lateral distance
   * of the road's centre from the stage road (m).
   */
  parkwayLanes?: { kinds: string[]; names?: string[]; reach: number };
  /**
   * Look of the other roads' bridge decks (OSM bridge=yes, world/bridge-mesh.ts): `stone` (default) = old parkway
   * bridges - solid stone parapets with pilasters, a stone arch on street bridges, stone abutments; `concrete` =
   * modern overpass - concrete edge beam with an open steel railing, beam soffit, concrete abutments.
   */
  bridgeStyle?: 'stone' | 'concrete';
  /**
   * `concrete` decks only: follow the road's width taper at their ends (the railing turns a corner where the bridge
   * meets a wider / narrower way). Default false: the deck keeps one width, railings run parallel end to end.
   */
  bridgeCorners?: boolean;
  /**
   * The stage road's bridge spans are small slab bridges over a ditch: a solid 0.7 m slab (no girders / beams) and no
   * wing walls (the banks slope up to it).
   */
  stageSpanSlab?: boolean;
  /** Overhead guide signs on steel gantries (highway maps): exit signs from the ramps + hand-placed boards (world/overhead-signs.ts). */
  overheadSigns?: OverheadSignDef;
  /**
   * Pave and hatch the strip between the stage road and a ramp (`*_link`) that leaves / joins it at a shallow angle
   * (the gore area of a highway exit). City maps with a divided highway.
   */
  goreAreas?: boolean;
  /** Gore wedges also where a ramp leaves / joins a `motorway` carriageway of the road network, on ramps east of this x (the Jackie interchange). */
  gorePathsFromX?: number;
  /**
   * Junction plazas: outlines (`[x0, z0, x1, z1, ...]`, world m) of big city intersections on top of a portal slab
   * (`RoadSpan` kind `under`). Inside one the junction is a single plain asphalt surface at the slab top: no street
   * ribbons / decks / parapets crossing each other (world/plazas.ts). Keep it off the open trench beyond the span.
   */
  junctionPlazas?: number[][];
  /**
   * Junction areas: outlines of the whole street space around a big junction (the slab top and ~40 m of each arm, from
   * open street-surface data). Plazas whose surface is a height field (slab top on the slab, street heights where the
   * streets leave, smooth between); they never cover the open cut of the highway (world/plazas.ts).
   */
  junctionAreas?: number[][];
  /**
   * Junction areas that keep the street ribbons (the road texture with its painted lines) over their paving: no generated
   * lane markings there, the streets look like the ones leading to them. Same form as `junctionAreas`.
   */
  ribbonAreas?: number[][];
  /**
   * Islands on the junction plazas (world polygons `[x0, z0, x1, z1, ...]`): `island` = a raised kerbed traffic island /
   * median, `sidewalk` = a raised paved strip, `painted` = a flat painted median (world/plazas.ts, plaza-mesh.ts).
   */
  plazaIslands?: PlazaIsland[];
  /**
   * Zebra crosswalks on and around the junction plazas (centre lines along the pedestrian path, `[x0, z0, x1, z1, ...]`,
   * world m). When set, the plazas get no automatic crosswalk per street mouth (street-detail.ts).
   */
  plazaCrosswalks?: number[][];
  /** Traffic signal poles on the junction areas (`[x0, z0, x1, z1, ...]`, world m): the mast arm turns over the nearest street. */
  plazaSignals?: number[];
  /** Street trees on the junction areas' sidewalks (`[x, z, trunk diameter in inches, ...]`, world m). */
  plazaTrees?: number[];
  /** Street trees of a city map: flat [x, z, trunk diameter (inch), ...] (NYC Street Tree Census), placed off roads / buildings / plazas. */
  streetTrees?: number[];
  /**
   * Unpaved side roads (baked `dirt` paths: tracks, forest roads) are ribbon meshes with the gravel road texture, like
   * the paved ones - a road is an object, not only paint on the terrain (they are carved and splat-painted either way).
   */
  trackRibbons?: boolean;
  /**
   * Per OSM kind: smoothing window (m) and grade limit of the other roads' height lines, over the defaults
   * (`PATH_PROFILE` in world/terrain-gen.ts) - e.g. longer windows for tracks over lumpy karst.
   */
  pathProfiles?: Record<string, [number, number]>;
  /** Hand-placed props along the map's road (`along` on the road as drawn, whatever stage runs on it). */
  props: PropPlacement[];
  environment: EnvironmentDef;
  /** Data attributions shown in the pause menu and map viewer (required for OSM / CC BY data). */
  credits?: string[];
  /** External resources used (links shown on the main menu About screen); keep in sync with the map DETAILS.md. */
  sources?: SourceLink[];
  /** Real-world maps: projection origin (WGS84) of world (0, 0). Shown in the map viewer. */
  geo?: { lat: number; lon: number };
  /** Land cover raster (real-world maps). Scatter rules can be limited to covers (`ScatterRule.cover`). */
  landcover?: LandcoverDef;
  /** Other roads, tracks and canals (not the stage road): ribbons, splat paint, canal carving. */
  paths?: PathDef[];
  /**
   * Surveyed heights on the streets [x, z, y] (world m, y after the heightmap offset): each ground street's profile is
   * corrected to the ones on its carriageway before it is smoothed (spots standing above the land, on decks, are not used).
   */
  streetHeights?: [number, number, number][];
  /**
   * Surveyed retaining walls (polylines `[x0, z0, x1, z1, ...]`, world m): the terrain steps at each line - the land
   * held at its top on the high side, at its foot on the other - and a wall stands on it (world/retaining-walls.ts).
   */
  retainingWalls?: number[][];
  /**
   * Measured bridge structures: a survey outline (`[x0, z0, x1, z1, ...]`, world m) and the spot elevations on it ([x, z, y],
   * y after the heightmap offset). Every deck inside lies on the plane through those spots - one surface for the street
   * and its ramps (`maps/shared/deck-fit.ts` `decksInOutline` turns the streets inside into decks).
   */
  deckStructures?: { outline: number[]; heights: [number, number, number][] }[];
  /** Lakes / ponds / reservoirs (OSM natural=water): carved basin + flat water surface. */
  lakes?: LakeDef[];
  /** Placeholder buildings from real footprints (house_pitched / building_flat assets). */
  buildings?: BuildingDef[];
  /** Stage number used in building references: "stage <n> - building <id> - lat, lon". */
  stageNumber?: number;
  /**
   * Hand-modelled landmark groups (ids in `world/landmarks.ts`): lots with detailed buildings, yards,
   * fences and parked vehicles that replace the placeholder buildings under them.
   */
  landmarks?: string[];
  /**
   * Road engine v2 (world/v2/): the road network (imported graph + patches + template pack). A map with a network gets
   * every road, junction, structure and wall from it; `road.points` is then only the stage road's alignment and
   * `paths` / spans / walls / plazas are not used.
   */
  network?: NetworkDef;
}

/**
 * The light part of a `MapDef`, always loaded: what the menus, stage select and URL defaults need. The full `MapDef`
 * (baked terrain, buildings, roads) is loaded on demand by `loadMap` (maps/index.ts), so every extra map costs
 * nothing until it is picked.
 */
export type MapInfo = Pick<
  MapDef,
  | 'id'
  | 'name'
  | 'stages'
  | 'seed'
  | 'bounds'
  | 'previewRelief'
  | 'previewCut'
  | 'environment'
  | 'credits'
  | 'sources'
  | 'geo'
  | 'stageNumber'
> & {
  /** The map road's control points [x, z] (menu route outline and length; a reverse stage reads them backwards). */
  route: number[][];
  /** Surfaces along the road, in order (menu tags): `RoadDef.surface` then each `sections[].surface`. */
  surfaces: SurfaceId[];
};

/**
 * What the menus know about a stage: the stage plus the bits of its map they show (maps/index.ts `stageInfo`).
 * `route` is the map road's outline in the stage's direction.
 */
export type StageInfo = StageDef &
  Pick<
    MapInfo,
    'bounds' | 'previewRelief' | 'environment' | 'credits' | 'geo' | 'surfaces'
  > & {
    /** Map id (the world this stage runs on). */
    map: string;
    mapName: string;
    route: number[][];
    /** The map's sources, then the stage's own. */
    sources: SourceLink[];
  };

/**
 * A graded pad (a lot / yard): the terrain is levelled inside `polygon` and blends back to the land
 * over `blend` m. The level follows the stage road's height at the frontage points (piecewise linear
 * along the street) and is level across it, so a lot sits flush with the sidewalk in front of it.
 */
export interface PadDef {
  name?: string;
  /** Closed outline, flat [x0, z0, x1, z1, ...] (the first point is not repeated). */
  polygon: number[];
  /** Max blend distance back to the land (m); steeper cuts / fills get less. */
  blend: number;
  /** Metres of bank per metre of cut / fill, up to `blend` (default 1.6). 3 = a soft grassy slope that shows no rock. */
  bank?: number;
  /** Frontage points next to the stage road, flat [x0, z0, x1, z1, ...] (at least two, west to east). Not needed with `level`. */
  frontage?: number[];
  /**
   * The pad's own level instead of following the road along `frontage`: a number = a fixed level (m, before `lift`) for a lot
   * with no stage road beside it; `{ at, lift }` = a terrace (a house on a hillside), the land's height at `at` plus `lift`
   * (default 0.1); with `road`, the stage road's height nearest `at` instead of the land's.
   */
  level?: number | { at: [number, number]; lift?: number; road?: boolean };
  /** Metres above the road's centre line at the frontage (sidewalk height), default 0.1. */
  lift?: number;
  /**
   * Level across the road's own line where `frontage` bends: each point takes the height of the frontage line where it is
   * nearest (past an end, that end piece's slope carries on), not of the straight line from the first point to the last,
   * whose skew to a bent road on a grade tilts the lot away from it.
   */
  bend?: boolean;
  /** Surface inside the outline (physics + ground texture), default the land's own. */
  surface?: SurfaceId;
  /**
   * Applied again over the stage road's embankment, which otherwise blends the ground near the road towards the road's
   * height: a lot that lies well under the road behind a wall.
   */
  hold?: boolean;
  /** Inside its outline its own level holds over the blends of every other pad (buildings that stand close together);
   * where two firm pads overlap, the one the point is deeper in. */
  firm?: boolean;
  /**
   * A sloped pad (a ramp between two levelled terraces): instead of `lift` the level is the road's height at the frontage plus
   * `lift[0]` at `from`, `lift[1]` at `to` (world x, z), eased between them along that line and held beyond its ends
   * (`linear`: an even slope instead).
   */
  ramp?: {
    from: [number, number];
    to: [number, number];
    lift: [number, number];
    linear?: boolean;
  };
  /**
   * A slant over the level the pad has otherwise (its frontage's, its ramp's): `lift[0]` m at `from`, `lift[1]` at `to`
   * (world x, z), an even slope between them and held beyond its ends - a lot that falls away from the road with the land.
   */
  tilt?: {
    from: [number, number];
    to: [number, number];
    lift: [number, number];
  };
}

/** What the city knows about a building (New York: maps/shared/lots.ts). */
export interface BuildingLot {
  /** PLUTO building class, e.g. A5 (attached one-family), C1 (walk-up), G0 (garage); '' unknown. */
  cls: string;
  /** Year built, 0 unknown. */
  year: number;
  /** 1 detached, 2 semi-attached, 3 attached, 0 unknown. */
  prox: number;
  /** Direction the front faces (rad in the x-z plane, from +X towards +Z). */
  front?: number;
  /** Metres to the stage road. */
  dist: number;
  /**
   * Walls and roofs (the city's 3-D model, or a pitched roof fitted to the lidar): polygons of flat x, z, h in
   * decimetres, x / z from the footprint centre, h from the building's lowest ground.
   */
  shape?: {
    walls: number[][];
    roofs: number[][];
    pitched?: boolean;
    /** Each dormer's front and cheeks, as `walls` (its roof is in `roofs`). */
    dormers?: number[][][];
  };
}

/** A building placed from a real footprint (oriented rectangle). */
export interface BuildingDef {
  /** Stable number (ordered along the route when first baked): "stage 1 - building 12 - lat, lon". */
  id: number;
  /** Footprint centre (m). */
  x: number;
  z: number;
  /** Long side (m). */
  w: number;
  /** Short side (m). */
  d: number;
  /** Direction of the long side in the x-z plane (rad, from +X towards +Z). */
  angle: number;
  /** Wall height (m) - eaves for sloped roofs. */
  h: number;
  /**
   * `h` is measured from the footprint's lowest ground (a laser-scanned 3D model, LoD2), not its highest: on a slope
   * the uphill side is that much lower (else the walls stand the slope's drop too tall, windows into the bank).
   */
  hFromLow?: boolean;
  floors: number;
  type: 'house' | 'flat';
  /** Footprint source, e.g. osm / ms (Microsoft ML footprints). */
  source: string;
  /** Distance along the stage road of the nearest road point (m). */
  along: number;
  /**
   * Mesh buildings (real-world maps with OSM heights): building class. When set the building is drawn by
   * world/building-mesh.ts (extruded footprint, facade texture, roof) instead of a box instance.
   */
  kind?:
    | 'house'
    | 'row'
    | 'apartment'
    | 'commercial'
    | 'industrial'
    | 'garage'
    | 'church'
    | 'tomb';
  roof?: 'flat' | 'gable';
  /** The roof's colour where a reference shows it (else a grey or brown picked by id). */
  roofColor?: string;
  /** Box house on a map with stone houses (mountain villages): false = rendered or brick, never rubble stone. */
  stone?: boolean;
  /** Box house: the walls a photo shows - 0 white, 1 ochre, 2 pink render, 3 clay brick (else picked by id). */
  walls?: 0 | 1 | 2 | 3;
  /** The city's record of the building: drawn with its windows, door and details (world/period-building.ts). */
  lot?: BuildingLot;
  /** Real footprint outline, flat [dx, dz, ...] relative to (x, z) in world axes (absent = the box w x d). */
  poly?: number[];
}

/** int16 height grid, row-major from (originX, originZ), +X per column, +Z per row. */
export interface HeightGridDef {
  originX: number;
  originZ: number;
  cell: number;
  cols: number;
  rows: number;
  /** base64 little-endian int16; height = base + value * step. */
  data?: string;
  /** The same values already decoded (a map's `ground.bin`, maps/shared/ground-bin.ts) in place of `data`. */
  values?: Int16Array;
}

/**
 * Real elevation. Grids are listed fine -> coarse; the first grid containing a
 * point wins (blended near its edge). Noise layers are added on top as detail.
 */
/** `scripts/realmap/horizon.py` output (the map folder's horizon.json). */
export interface HorizonDef {
  grids: {
    originX: number;
    originZ: number;
    cell: number;
    cols: number;
    rows: number;
    /** Absolute metres = base + value * step (int16 LE, base64); the map's heightmap offset is subtracted. */
    base: number;
    step: number;
    heights: string;
    /** Per cell 4 x 4 bit shares (uint16 LE, base64): trees, crops, built / bare, water; grass = the rest. */
    cover: string;
  }[];
  /** Far rivers (`scripts/realmap/rivers.py`): drawn as a flat ribbon on the backdrop, over the finest grid. */
  rivers?: {
    name: string;
    /** Flat [x, z, width, ...] (world metres), ordered along the river. */
    pts: number[];
  }[];
}

/** A big building on the skyline: an extruded footprint with a banded facade (one wall / glass band per floor). */
export interface SkylineBuilding {
  name?: string;
  /** Footprint, flat [x0, z0, x1, z1, ...] (world metres, either winding). */
  footprint: number[];
  /** Height above the lowest ground of the footprint (m). */
  height: number;
  /** Floors, for the facade bands (default: one per 3.2 m). */
  floors?: number;
  /** Colours: the wall band (spandrel), the glass band, the roof. */
  wall?: string;
  glass?: string;
  roof?: string;
}

export interface HeightmapDef {
  base: number;
  step: number;
  grids: HeightGridDef[];
  /** Subtracted from all heights so the playable area sits near y = 0. */
  offset?: number;
}

export interface LandcoverZone {
  /** Cover class name (e.g. grass, crop, orchard, pine, urban). */
  cover: string;
  /** Row direction (rad, from +X towards +Z) for `rows` scatter (orchards). */
  angle?: number;
}

export interface LandcoverDef {
  originX: number;
  originZ: number;
  cell: number;
  cols: number;
  rows: number;
  /** base64 run-length encoded zone ids: (zone byte, LEB128 run length)*. */
  rle: string;
  zones: LandcoverZone[];
  /** Base splat weights [grass, dirt, rock, gravel] per cover class. */
  splat: Record<string, [number, number, number, number]>;
  /**
   * Covers drawn as a procedural patchwork of field parcels (strips along `angle`),
   * each parcel picking one of `palette` (splat weights). Weight an entry leaves unused
   * (sum < 1) is ripe crop: [0, 0, 0, 0] = a wheat field (drives like grass).
   */
  fields?: {
    covers: string[];
    angle: number;
    width: [number, number];
    length: [number, number];
    palette: [number, number, number, number][];
    /**
     * The crop standing on a parcel per season, by palette entry (null / missing = nothing standing: meadow, ploughed,
     * stubble). Scatter rules with `crop` grow only there (world/terrain-gen.ts `cropAt`).
     */
    crops?: Partial<Record<Season, (string | null)[]>>;
    /**
     * Palette entries that are ploughed land (their dirt >= 0.9): furrows along the strips, clods, straw and seedlings in
     * the ground, rough and soft under the wheels (surface `plough`).
     */
    ploughed?: number[];
    /** Every parcel with its middle in this circle (x, z, radius) is the first of `ploughed`. */
    ploughedRound?: [number, number, number];
  };
  /**
   * Hand-drawn parcels painted over the baked raster (cells whose centre is inside `poly`, world x, z pairs): land the
   * open data gets wrong (vineyards mapped as orchard or missing). Each becomes a zone of its own with `angle`. `over` =
   * only the cells of these covers (a village's own gardens out of the one baked `urban` zone).
   */
  paint?: { cover: string; angle?: number; poly: number[]; over?: string[] }[];
  /**
   * The real canopy (scripts/realmap/canopy.py): share of the ground under crowns (0-1) and the stand height (m). Scatter
   * rules with `canopy` thin and size their trees by it.
   */
  canopy?: { cover: RasterDef; height: RasterDef };
  /**
   * Pine-needle litter: per cover class, the share (0-1) of the forest-floor litter under the crowns that is a needle
   * carpet (the `needles` ground scan) instead of leaf litter, e.g. `{ pine: 1, mixed: 0.5 }`; a needle floor is
   * carpeted whatever the season (world/ground-moisture.ts G channel, world/terrain-material.ts).
   */
  needles?: Record<string, number>;
}

/**
 * A byte grid over the map, run-length encoded like the land cover: the value at (originX + cell i, originZ + cell j)
 * is byte x `scale`, read bilinear between the samples (world/real-data.ts `Raster`).
 */
export interface RasterDef {
  originX: number;
  originZ: number;
  cell: number;
  cols: number;
  rows: number;
  rle: string;
  scale: number;
}

/**
 * Trees where they really stand (world/scatter.ts `addRealTrees`): each keeps the scatter's rules (bounds, buildings,
 * landmarks, `minRoadDist` / `minPathDist`, `treeSetback`, water) and is sized to its height.
 */
export interface RealTreesDef {
  /** x, z, height (m) per tree. */
  trees: number[];
  /**
   * Trees the city's surveys name (scripts/realmap/street_trees.py): their type comes from them, not from `assets`.
   * `named`: x, z (as in `trees`), index in `types` - a tree of `trees` that keeps its place and height.
   * `added`: x, z, height (m), index in `types` - a tree `trees` does not have, under the same rules.
   * `woods`: as `named`, a species of the woods the tree stands in: sized as the map sizes its trees (`scale`,
   * `coverScale`), not as a tree of its own.
   */
  surveyed?: {
    types: string[];
    named: number[];
    added: number[];
    woods?: number[];
  };
  /**
   * Pose numbers (a tree's variant, turn and size are drawn from its number): from the tree at an index of `trees` on,
   * counted from a number. Without it the count runs on from the trees placed before, so one street tree more, or one
   * tree here more or less beside a road, re-rolls the shape of every tree after it.
   */
  poseFrom?: { tree: number; number: number }[];
  /**
   * A tree's pose number is its own index in `trees`, outside the running count: one tree more or less re-rolls no
   * other, and the trees placed after these keep the numbers they had without them.
   */
  ownPoses?: boolean;
  /** Tree types by the land cover class at the tree, picked by hash (list one twice to weight it); classes left out grow none. */
  assets: Record<string, string[]>;
  /**
   * Trees `height` m or taller take their type from these lists instead (by cover, as `assets`; a cover left out keeps
   * `assets`): tall species for the tall crowns, so a 25 m tree is not a small one blown up.
   */
  tall?: { height: number; assets: Record<string, string[]> };
  /** The scale range per land cover class in place of `scale` (open parkland's few big specimen trees). */
  coverScale?: Record<string, [number, number]>;
  minRoadDist: number;
  /** Default 1.5. */
  minPathDist?: number;
  /** Bounds of the size (x the type's own mean height) a tree's height is clamped to. */
  scale: [number, number];
  tilt?: number;
  /** Lean toward the stage road near it (`ScatterRule.lean`). */
  lean?: ScatterRule['lean'];
  sink?: number;
  /**
   * A tree whose low leaves (under 4 m above the stage road) reach more than this many m past its edge takes another
   * pose (as `MapDef.treeCrownClear` does for the scattered trees), and if none keeps them off, steps back from the road
   * by what is left (at most 4 m): a tree below a fill or a deck, its crown at the lanes' height. world/scatter.ts.
   */
  crownClear?: number;
  /** Stage stretches (stations, m) where `crownClear` keeps leaves up to `height` m over the road off it (in place of 4
   * m): a crown below a fill reaching over the lanes at a chase camera's height. */
  crownClearHigh?: { from: number; to: number; height: number }[];
  /**
   * Model trees (catalog assets, e.g. `pack_pine`) in place of the generated ones within `dist` m of the road edge, by
   * the land cover class: the variant whose height (`heights[asset]`, m per variant at scale 1) is nearest the tree's
   * height x `gain` (the canopy model reads tall conifers low), scaled to it (0.5-1.4x).
   */
  near?: {
    dist: number;
    assets: Record<string, string[]>;
    heights: Record<string, number[]>;
    gain?: number;
  };
}

/** Standing water: closed polygon (world x/z, not repeating the first point). */
export interface LakeDef {
  /** OSM water=* (lake, pond, reservoir, basin, ...). */
  kind: string;
  name?: string;
  /** Area (m²). */
  area?: number;
  /** Flat [x0, z0, x1, z1, ...]. */
  pts: number[];
  /**
   * Fixed water level (m above sea level, bake config `lakes.levels`), e.g. a big lake clipped at the map's edge. Missing:
   * the median land height along the shore.
   */
  level?: number;
}

export interface PathDef {
  kind: string;
  width: number;
  /** tarmac -> ribbon mesh + tarmac physics, dirt -> splat paint, water -> carved channel. */
  surface: 'tarmac' | 'dirt' | 'water';
  /** Flat [x0, z0, x1, z1, ...]. */
  pts: number[];
  /** false = passes over / under the stage road (bridge, not connected): never joined to it or barriered. */
  /** A road in the divided highway's cut beside its carriageways (set by world/parkway-lanes.ts, MapDef.parkwayLanes). */
  parkwayLane?: boolean;
  /**
   * This way ends inside another way (a lane merging into a road): its ribbon is sunk a few cm under the other ways' ribbons where
   * they overlap, so its end is covered by the road it joins instead of poking out of the road's edge.
   */
  joinsUnder?: boolean;
  /**
   * A way merging into another at a shallow angle: its width narrows to a point over this many metres towards its END, so it
   * runs into the other road's edge like a lane merge instead of ending in a square cut (`PathNetwork.halfWidthAt`).
   */
  mergeTaper?: number;
  /**
   * Set by world/junctions.ts `connectPaths`: this end widens to the stage road's width (`width`) over its last metres,
   * where the real road runs straight on and only the stage road turns (the straight road reads as the one that
   * continues), or where the way carries on from the stage road's start / finish.
   */
  widenEnd?: {
    atEnd: boolean;
    width: number;
    /** The real road running straight on where the stage road turns off: drawn over the stage road through the junction. */
    over?: boolean;
  };
  /** No kerbs / sidewalks / lamps / crosswalks on this street (a country road inside the city-street reach, MapDef.cityStreets). */
  bare?: boolean;
  /** Only ever seen from afar (`farPaths`, world/v2/far-paths.ts): drawn with few triangles. */
  far?: boolean;
  /** Its asphalt, in place of its kind's (`pathTexture`): the road it carries on. */
  tile?: RoadTexture;
  junction?: boolean;
  /** Its paving is modelled with the place it leads to: it only shapes the ground. */
  modelled?: boolean;
  /** OSM bridge=yes: an elevated deck (not carved into the terrain, drawn as a bridge mesh). */
  bridge?: boolean;
  /** OSM layer (1 = over the ground level roads, 2 = over layer 1...). Decks are lifted to clear lower layers. */
  layer?: number;
  /**
   * A slip road running beside its carriageway as an extra lane: there it takes the carriageway's height line, one
   * paved surface with it.
   */
  levelBeside?: boolean;
  oneway?: boolean;
  lanes?: number;
  /** Road name (motorways / main roads). */
  name?: string;
  /**
   * Street model of a city map (Jackie END BOX, baked data): measured from the NYC planimetric roadbed +
   * centreline data. `lanes` stays the baked value; `width` = `curbWidth` for streets and ramps.
   */
  /** Curb to curb width (m) measured from the roadbed outline (else the centreline data's street width). */
  curbWidth?: number;
  /** Travel lanes with (`fwd`) / against (`back`) the path direction, parking / bike lanes left / right of it, shoulder m per side. */
  layout?: {
    fwd: number;
    back: number;
    parkL: number;
    parkR: number;
    bikeL: number;
    bikeR: number;
    shoulder: number;
  };
  /** Sidewalk width left / right of the path direction (m, 0 = none). */
  sidewalk?: [number, number];
  /** Tree lawn (grass strip) between the kerb and the sidewalk, left / right (m; absent = none). */
  lawn?: [number, number];
  /** Pavement material (OSM `surface`). */
  pave?: 'asphalt' | 'concrete';
  /** Paint: centre line, stop bar at the start / end of the path, `turn:lanes` strings (forward / backward). */
  marks?: {
    centre: 'double_yellow' | 'none';
    stop: [number, number];
    turn?: string;
    turnBack?: string;
  };
  /** Posted speed (mph). */
  speed?: number;
}

/** One culvert: a point on the stage road where a drainage line crosses it. */
export interface CulvertDef {
  /** World point on the baked route line (the engine projects it onto the game road). */
  x: number;
  z: number;
  /** Downstream flow direction (unit x, z): the pipe runs along it, at most 30 degrees off square to the road. */
  dir: number[];
  /** Upstream catchment (ha): sizes the pipe. */
  area: number;
}

/** `maps/<id>/culverts.json`: the culverts and the drainage lines near the road (map viewer `drain=1`). */
export interface CulvertsDef {
  culverts: CulvertDef[];
  /** Drainage lines: catchment (ha) at the lower end, flat x, z list. */
  lines?: { area: number; pts: number[] }[];
}

/** One railway track (one OSM way: a single track). */
export interface RailwayDef {
  /** Centre line, flat [x0, z0, x1, z1, ...]. */
  pts: number[];
  /** Overhead contact line (OSM electrified): catenary masts + wires. */
  electrified?: boolean;
  /** OSM service (siding / spur / yard); absent = a running line. */
  service?: string;
}

/** One green board of an overhead sign (generic text: road names, no shields / logos). */
export interface SignBoardDef {
  /** Small tab above the board ("EXIT 7"). */
  tab?: string;
  lines: string[];
  /** Smaller last line ("1/4 MILE"). */
  small?: string;
  /** 'upRight': up and to the right (the exit lane leaving ahead). */
  arrow?: 'down' | 'right' | 'left' | 'upRight';
  /** A yellow winding-road warning board with this advisory speed (mph) in place of a guide board. */
  winding?: number;
  /** A yellow plate along the board's foot ("PARKWAY ENDS"). */
  foot?: string;
}

export interface OverheadSignDef {
  /** "EXIT n" + the street name for every one-way ramp leaving the stage road (130 m ahead of the gore). */
  exits?: boolean;
  /** Number of the first exit (default 1). */
  firstExit?: number;
  /**
   * Guide signs at the splits of the other carriageways / ramps (an interchange beyond the stage road): a portal gantry
   * `ahead` m (default 110) before every split east of `minX`, one board per direction naming the motorway it leads to.
   */
  splits?: { minX?: number; ahead?: number };
  /** Every gantry on lattice legs with a braced box-truss beam (a city expressway's big guide gantries). */
  lattice?: boolean;
  /** ... the lattice legs slim ladders (two tubes and rungs, well under 1 m wide) instead of 2 m towers. */
  slimLegs?: boolean;
  /**
   * Hand-placed gantries: distance along, boards left to right, cantilever (right side) or portal (both sides, default);
   * 'both' = one truss over both carriageways of a divided road, its legs outside both outer edges; 'other' = over the
   * other carriageway only (from the median's barrier past its far edge; `boards` empty); `other` = the boards over the
   * other carriageway, facing its driver, left to right as that driver sees them (grey backs to us). They are the map's:
   * by its own stage line's metres, the same in the world for every stage.
   */
  signs?: {
    along: number;
    boards: SignBoardDef[];
    span?: 'cantilever' | 'portal' | 'both' | 'other';
    other?: SignBoardDef[];
  }[];
}

/** Tone of a rock cut's face (RoadDef.rockCuts `stretches`). */
export type RockLook = 'schist' | 'limestone' | 'dark';

/** See `RoadDef.trenchFills`. */
export interface TrenchFill {
  from: number;
  to: number;
  halfWidth: number;
  depth: [number, number];
  /**
   * Raise one side only (1 = left of the direction of travel, -1 = right): a spur the ~30 m elevation data smooths
   * away beside a hill road, so `rockCuts` makes the cut the photos show.
   */
  side?: 1 | -1;
  /**
   * Metres along the road over which the raise fades in before `from` / out after `to` (default 25 each): 0 where the
   * spur ends sharp (Vodno's big hairpin: the closed side road leaves along the face, the drop beyond it).
   */
  fade?: [number, number];
}

/**
 * A drop past a road edge traced on the aerial (a hairpin's outer edge over the valley): the ~30 m elevation data rounds
 * it off to a gentle slope. Beyond `line` (on its `side`: 1 = left of the line's direction) the land falls from the
 * stage road's height under the line, `lip` below it, at `slope` m per m, never more than `depth` under the data,
 * easing back into the data by `reach` m out; the ends fade over 4 m. The roads' fills then build the bank down to it.
 */
export interface EdgeDrop {
  /** Flat [x0, z0, x1, z1, ...] world metres. */
  line: number[];
  side: 1 | -1;
  slope: number;
  depth: number;
  reach: number;
  lip?: number;
  /** Past the line's start / end the drop runs on straight, easing out over this far (m, default 4). */
  endEase?: [number, number];
}

/** A stretch of the stage road on a bridge (over a street / rail) or under a structure, by distance along (m). */
export interface RoadSpan {
  kind: 'bridge' | 'under';
  from: number;
  to: number;
  layer?: number;
  /**
   * `under` only: skewed slab ends following the street on top - metres along the road per metre lateral (+ = left) of
   * the headwall line at the start / end. The slab is only shortened: the end line passes through the corner it keeps.
   */
  skew?: [number, number];
  /** `bridge` only: deck surface above the street beneath (m), instead of `RoadDef.bridgeClearance`. */
  clearance?: number;
  /**
   * `bridge` only: length of the fill ramp from each abutment down to the lowered ground (m; default 14, at most 30 %
   * of the span). Short where the real abutment is a wall standing right behind the street's sidewalk.
   */
  ramp?: number;
  /**
   * `bridge` only: the ground under the whole deck is lowered to clear it (a wide street, its medians and ramps
   * beneath), not only beside the streets that pass under.
   */
  open?: boolean;
}

export interface NoiseLayer {
  /** Feature size (m). */
  scale: number;
  /** Height amplitude (m). */
  amplitude: number;
  octaves: number;
  /** Ridged noise (sharp crests) instead of smooth fbm. */
  ridged?: boolean;
}

export interface FlatArea {
  x: number;
  z: number;
  radius: number;
  /** Blend distance outside the radius (m). */
  blend: number;
  /** Optional fixed height; default = terrain height at the centre. */
  height?: number;
  /** Surface inside the radius (physics + texture), default grass. */
  surface?: SurfaceId;
  /** Name shown in the map viewer / used by `?spawn=<name>`. */
  name?: string;
  /** false: no map viewer label (a levelled spot under a landmark, still spawnable by name). */
  label?: boolean;
}

export interface DitchDef {
  kinds: string[];
  topWidth: number;
  bedWidth: number;
  depth: number;
  water: number;
  /** Side of the mown strip and track (1 = right of the channel's direction, -1 = left); none when unset. */
  track?: 1 | -1;
  /** Mown grass strip from the bank lip (m). Default 3. */
  mown?: number;
  /** Dirt maintenance track beyond the mown strip (m). Default 2.6. */
  trackWidth?: number;
  reedBed?: ReedBedDef;
}

/**
 * A reed bed along a ditch (world/reed-bed.ts): a stand of reed cards rooted in the bed, bank to bank, its top `height` m
 * above the bank line (noise between the two), in bands of tall and short stems with open gaps; two rows of cards
 * along its sides for the silhouette. `cover`: share
 * of the length grown over (the rest open: a sapling, a cleared stretch). `reach`: only within this far of the stage
 * road (m). Per season: summer green, autumn olive below / straw above, spring last year's straw cut lower.
 */
export interface ReedBedDef {
  height: [number, number];
  cover: number;
  reach: number;
}

export interface TerrainDef {
  baseHeight: number;
  /** Real elevation data; `layers` then add small-scale detail on top. */
  heightmap?: HeightmapDef;
  layers: NoiseLayer[];
  /** Metres the terrain rises per 100 m outside `bounds` (horizon hills). */
  edgeRise: number;
  /** Slope (1 - normal.y) range where bare rock replaces the ground cover: [start, full]. Default [0.22, 0.38]. */
  rockSlope?: [number, number];
  /**
   * Bare stony ground on steep natural slopes (`slope`: 1 - normal.y range [start, full], judged on the elevation data)
   * and scree fanned out up to `reach` m (default 10) below them (world/terrain-gen.ts `paintTalus`).
   */
  talus?: { slope: [number, number]; reach?: number };
  /**
   * Patches of broken stone (the `rubble` ground scan) at the foot of the stage road's cut banks, where chips fall off
   * the face (world/terrain-gen.ts `rubbleAt`): `at` 'rockCuts' = only below the `RoadDef.rockCuts` faces, 'banks' = below
   * any steep bank that rises `minRise` m (default 1.2) within 4 m beyond its foot. `cover` 0..1 = share of the foot in
   * patches; `tint` multiplies the grey scan (the local stone's colour, default white).
   */
  rubble?: {
    at: 'rockCuts' | 'banks';
    cover: number;
    minRise?: number;
    tint?: string;
  };
  /**
   * Darker ground in hollows and along the foot of banks, baked per vertex from the 1 m terrain (ambient occlusion of
   * the 1 - 4 m relief, on top of the screen-space AO and canopy shadows): its strength 0..1 (0 / unset = off).
   */
  bankShade?: number;
  /** Channel kinds (e.g. `stream`) whose bed is washed pebbles and stones instead of earth. */
  streamBeds?: string[];
  /**
   * Field ditches: channel kinds cut as a narrow V ditch instead of the default open canal (world/terrain-gen.ts):
   * `topWidth` m across at the bank line, a `bedWidth` m bed `depth` m down, `water` m of water in it (0 = dry). The
   * bank line follows the land (no long cut to keep the water falling), the banks stay earth and grass (no rock, no
   * pale edge). Optional dressing per side (`track`: 1 = the channel's right looking along it, -1 = left): a mown
   * strip `mown` m wide and a dirt maintenance track beyond it (`trackWidth`). `reedBed`: a reed stand along
   * the ditch (world/reed-bed.ts).
   */
  ditches?: DitchDef;
  /**
   * Open fields are not flat (world/terrain-gen.ts `fieldReliefAt`, on the land before the roads are carved): field
   * parcels (`landcover.fields`) get the plough's broad lands along the strips, a raised balk between parcels and low
   * swells; `meadow` covers get tussocky hummocks 1.5 - 3 m across over gentle swells. Strength 0..1 each (default 1
   * where set). Held flat on pads, flat areas and next to channels; the road and lane banks blend it out as before.
   */
  fieldRelief?: { crop?: number; meadow?: number; meadowCovers?: string[] };
  flatAreas: FlatArea[];
  /** Graded lots / yards (real-world maps with landmarks), applied after the flat areas. */
  pads?: PadDef[];
  /**
   * Built-up land cover read lot by lot (city maps): paved round each building (walks, patios, driveways), green in the
   * yards a few metres out (TerrainGenerator.yardSplat, from the building footprints).
   */
  lotYards?: boolean;
  /**
   * Lawns: closed polygons (flat [x0, z0, x1, z1, ...], world metres) where the terrain itself is painted lush green grass
   * (pure grass in the splat, wet in the grass moisture tint), with a metre of feather outside. For levelled gardens and
   * park strips: paint the ground instead of laying a green decal over a terrain that pokes through it. `{ pts, wet }`
   * sets its grass moisture (0 = as dry as the land round it, 1 = lush; default 1): a rough, part-dry lawn; `holes` = rings in it that stay as they are (plots under the plough).
   */
  lawns?: (number[] | { pts: number[]; wet: number; holes?: number[][] })[];
  /**
   * Dug-over beds: closed polygons (flat [x0, z0, ...], world metres) of soil in furrows, drawn as ploughed fields are
   * (`landcover.fields.ploughed`, needed); only crops in rows grow there.
   */
  tilled?: number[][];
  /**
   * Dry ground: closed polygons (flat [x0, z0, ...], world metres) where the grass moisture is held at `moisture` (0 = dry
   * ridge, 0.5 = neutral, 1 = wet) instead of the baked hollows: unwatered meadows and lots a valley floor would paint lush.
   */
  dryGround?: { poly: number[]; moisture: number }[];
  /**
   * A cut in the DRAWN terrain only (m, + = down; world x, z, `height` = the levelled terrain): where a wall holds a step the
   * 1 m terrain mesh cannot (a lot under a raised verge). Physics keeps the levelled heights.
   */
  meshSink?: (
    x: number,
    z: number,
    height: (x: number, z: number) => number,
  ) => number;
}

/**
 * Road control point. [x, z] or an object with per-point overrides.
 * The road is a centripetal Catmull-Rom spline through these points.
 */
export type RoadPoint =
  | [number, number]
  | {
      x: number;
      z: number;
      /** Height offset added on top of the smoothed terrain-following height (crests, dips, jumps). */
      dy?: number;
      /** Road width override at this point. */
      width?: number;
    };

export type RoadTexture =
  | 'road'
  | 'road_tarmac'
  | 'road_tarmac_kerbed'
  /** Junction corners of `road_tarmac` side roads (laid in world space; not a stage road texture). */
  | 'road_tarmac_junction'
  | 'road_tarmac_plain_junction'
  | 'road_tarmac_lines'
  /** Vodno's re-laid upper road: fresh dark asphalt, crisp lines. */
  | 'road_tarmac_new'
  /** The same asphalt without lines (where every line is paint, `markings` or a landmark's). */
  | 'road_tarmac_new_plain'
  | 'road_tarmac_plain'
  /** Vodno's road along kerbed city streets (no edge grit). */
  | 'road_tarmac_plain_kerbed'
  | 'road_parkway'
  | 'road_street'
  | 'road_street4'
  | 'road_city'
  | 'asphalt_street'
  | 'asphalt_highway';

/** The cover of an earth cut's face (RoadDef.earthCuts). */
export type EarthCover = 'bare' | 'scrub' | 'grass';

/** A tyre chicane (`RoadDef.chicanes`): walls of stacked tyres from alternating road edges. */
export interface ChicaneDef {
  /** The first wall's station (m along the road). */
  at: number;
  /** Side of the first wall (+1 = left of the direction of travel); the next one stands on the other side. */
  first: 1 | -1;
  /** Walls (default 2: one S). */
  walls?: number;
  /** Metres between walls (default 24). */
  gap?: number;
  /** How far each wall reaches across the road from its edge (m, default: the road's half width, to the centre line). */
  reach?: number;
}

export interface RoadDef {
  points: RoadPoint[];
  /**
   * The ground rules made with the New York maps (world/terrain-gen.ts, heightfield.ts): past a street's end inside
   * another road's ribbon the land is that road's (square ends), a street meeting another's side far off its level keeps
   * it (the stem eases instead), the strip between two dipped streets side by side is a sunken median, and crests one or
   * two cells wide left between two carves are thinned out of the height grids. Only the maps built with them set it
   * (the road network maps have them always); the other maps' ground stays as it was.
   */
  groundRules?: 'nyc';
  /**
   * Run-out past the route's end (x, z points after `points`): sampled as a piece of its own at the same spacing, so
   * every sample up to the old end stays exactly where it was (world/road.ts; `Road.runoutFrom`).
   */
  runout?: [number, number][];
  /**
   * The stage road's asphalt carries on past its last point to `to` (a gate the road ends a few metres short of),
   * ending along `across` (the gate's line, pointing left of travel). Drawn only: no driving line, length or physics
   * (a landmark says the paving is tarmac). Ignored by a stage that does not end within 10 m of `to`.
   */
  pavedTo?: { to: [number, number]; across: [number, number] };
  /** Default road width (m). */
  width: number;
  /** Loose gravel verge each side (m). */
  shoulder: number;
  /** Ditch depth just outside the verge (m). */
  ditch: number;
  /**
   * The grass verge past the shoulder is not flat (world/verge-relief.ts `FIELD_VERGE`, terrain-gen.ts `carveRoad`):
   * hummocks, the ditch's spoil / the plough's headland ridge on its field side in stretches, the ditch silted up or
   * dug deeper along the road (`ditchVary`, share of `ditch`), the inside of tight bends worn down. Over `width` m past
   * the shoulder (default 3.2), between `from` and `to` m along; built-up covers (`flat`) keep hummocks only, at half
   * height. The drawn land and the physics read the same 1 m grid, so the car feels it.
   */
  verge?: {
    amount?: number;
    width?: number;
    ditchVary?: number;
    from?: number;
    to?: number;
    flat?: string[];
    /**
     * Pale matted dead grass from the road's edge to `straw` m out, over the worn soil and grit (summer and autumn; not
     * on `flat` covers). Drawn only (the WebGPU ground), nothing the wheels feel.
     */
    straw?: number;
  };
  /** Centre crown height (m). */
  crown: number;
  /**
   * Tone of this map's baked tarmac (the stage road, its junction mouths, the tarmac side roads; not `road_tarmac_new`):
   * under 1 = darker, old sun-baked asphalt (engine/road-surface.ts `setRoadTone`). Default 1.
   */
  tone?: number;
  /**
   * No baked tree shadows on this map's paved roads (world-shading.ts `RALLY_NO_CANOPY`): past the sun's shadow maps
   * they lay soft blotches on the tarmac with no crown to match. The terrain and verges keep them. Default false.
   */
  noCanopyShade?: boolean;
  /**
   * Paving scans in place of the drawn street / parkway asphalt, sidewalk, road paint and crossings, with repair
   * patches, manholes and potholes on the network's roads (engine/paving.ts). Default: the drawn tiles.
   */
  paving?: PavingId;
  /**
   * Fallen litter on the paved and gravel roads under the crowns (world/road-litter.ts): `amount` scales it (default
   * 1; past 2.5 it is also gathered from the woods ~25 m round); `climb` ramps it to `climb.amount` over `rise` metres
   * above the stage start (a road climbing out of a town into the forest). (`litter` is the verge's earth band.)
   */
  roadLitter?: {
    amount?: number;
    climb?: { rise: [number, number]; amount: number };
  };
  /** Window (m) used to smooth the terrain-following road height. */
  smoothing: number;
  /** Max longitudinal grade (0.12 = 12%). The terrain is cut / filled to match. Jumps (dy) are added after. */
  maxGrade?: number;
  /** Window (m) that rounds the grade changes `maxGrade` leaves (default 12). Longer = gentler crests at speed. */
  gradeSmoothing?: number;
  /**
   * A graded climb (a built mountain road that only goes up, world/road.ts `gradeClimb`): between `from` and `to` m along
   * the road the height line is fitted to never fall and to climb at least `minGrade` (elevation data on a steep
   * wooded slope reads dips and flats the real road does not have), capped at `maxGrade`, then smoothed over `window`
   * m so the grade changes slowly. Joins the free line over `blend` m at each end (default 40).
   */
  climb?: {
    from: number;
    to: number;
    minGrade: number;
    maxGrade: number;
    window: number;
    blend?: number;
    /** `[along, metres]` (linear between): raise the line to fit where the data sits the road too low. */
    lift?: [number, number][];
  };
  /**
   * No worn earth strip or gravel spill painted beside the road: the gravel's own loose stones run straight into the
   * grass (a surveyed gravel stage, whose ribbon draws its edge band: world/v2/mesh-ways.ts GRAVEL_OUT).
   */
  cleanVerge?: boolean;
  /**
   * Race-day tyre chicanes on the road (a hill climb slows the cars before a fast stretch with walls of stacked tyres):
   * built as solid `tyre_stack` props by the map (maps/shared/chicane.ts `chicaneProps`), and the autopilot weaves
   * through them at walking-pace-plus (game/autopilot.ts).
   */
  chicanes?: ChicaneDef[];
  /**
   * Guard rails close along both edges (a hill-climb course): the autopilot cuts no corners there - a shorter look
   * ahead and a pull back from the edge (game/autopilot.ts).
   */
  railed?: boolean;
  /**
   * Stretches where the verge is not gravel (painted only): `grass` = a strip of grass and moss to the asphalt (under a
   * guard rail), `litter` = earth and dead leaves; `side` +1 = left, both when left out.
   */
  softVerges?: {
    from: number;
    to: number;
    side?: 1 | -1;
    cover: 'grass' | 'litter';
  }[];
  /** A wider loose gravel verge (painted and driven as gravel) on these stretches: `side` +1 = left, `width` m past the road edge. */
  gravelVerges?: { from: number; to: number; side: 1 | -1; width: number }[];
  surface: SurfaceId;
  /** Road texture: 'road' (gravel, default), 'road_tarmac' (worn asphalt with loose gravel) or 'road_parkway' (clean asphalt, painted lane lines). */
  texture?: RoadTexture;
  /**
   * Real-world maps: stretches on bridges (`kind: 'bridge'`, baked from OSM bridge=yes) - the road is a deck
   * over lowered ground (a street runs beneath), no embankment, parapets - and `'under'` stretches (under a
   * structure: nothing is changed, informational / used for props).
   */
  spans?: RoadSpan[];
  /**
   * Surveyed road-surface heights [x, z, y] (world m, y after the heightmap offset) where the elevation model misses
   * the road (a bare-earth DEM drops bridge decks): the terrain-following height is corrected to them before the
   * smoothing - interpolated between points up to 200 m apart, faded out over 60 m past a lone one. Points off the
   * carriageway are ignored.
   */
  heights?: [number, number, number][];
  /** Height of a bridge deck's surface above the street beneath it (m, default 7.5). */
  bridgeClearance?: number;
  /**
   * Cuts deeper than `minHeight` (m: the land beside the road is that much higher than the road) become sheer:
   * the road stays level out to `offset` m beyond the verge, then a stone retaining wall (cut-wall-mesh.ts) holds
   * the land back. Shallower cuts keep the gentle embankment.
   */
  cutWalls?: {
    minHeight: number;
    offset: number;
    /** Only the stage road, between these distances along it (m); missing = the whole road and the highway carriageways. */
    range?: [number, number];
    /**
     * A real wall: the cut is held tighter (a narrow coping on top of the face, `cutShape` in world/terrain-gen.ts) and
     * the wall stops a car (colliders, world/cut-wall-colliders.ts).
     */
    solid?: boolean;
    /**
     * From this distance along the stage road on, the walls are plain concrete with a chain-link fence on top (the
     * newer stretch of a parkway) instead of coursed stone with a picket railing.
     */
    concreteFrom?: number;
    /** Concrete walls weathered: cast panels, rain streaks from the coping, a damp mossy foot (vertex colours). */
    weathered?: boolean;
    /** false = nothing on top of the walls (default: the railing / fence). */
    fence?: boolean;
  };
  /**
   * Natural rock cuts (a hill road blasted into the slope): where the land beside the road rises more than `minRise` m
   * above it, the embankment becomes a steep face (`slope` = rise per m across, at most `maxFace` m high, a deeper cut
   * lies back as an earth bank above it) from `foot` m beyond the verge, a layered rock face is laid on it
   * (world/rock-cut-mesh.ts) and its foot is painted with scree. Box colliders stand along its foot
   * (world/cut-wall-colliders.ts `rockFaceColliders`). Off near other roads (their mouths keep the gentle bank) and over
   * `exclude` ranges along the road.
   */
  rockCuts?: {
    minRise: number;
    slope: number;
    foot: number;
    maxFace: number;
    exclude?: [number, number][];
    /**
     * When set, rock faces stand only on these stretches (`from` to `to` m along, on `side` only when given: +1 left of
     * travel, -1 right), in their `look` (default the silver / ochre schist; 'limestone' pale blocky, 'dark' dark shale).
     */
    stretches?: {
      from: number;
      to: number;
      side?: 1 | -1;
      look?: RockLook;
      /**
       * Its own `foot` (m past the verge): a lane and island between the road and the face (a channelised junction). As
       * a list, [m along, foot] points it runs straight between: a face along a lane's own edge.
       */
      foot?: number | [along: number, foot: number][];
      /**
       * How close the face runs to a side road's mouth: none up to the first distance from its edge, all of it from the
       * second (m; default 3, 14: the bank opens into earth). The bank of a network lane in front of the face does not
       * lay it back either (`NetField.rockFace`): its `foot` must stand clear of the lane.
       */
      mouth?: [number, number];
      /** Its own `maxFace` (m): a cut blasted deeper than the road's other faces. */
      maxFace?: number;
    }[];
    /**
     * Stretches where the cut is held by a low masonry retaining wall instead of a rock face (even inside `exclude`):
     * on `side` (+1 left of travel, -1 right) from `from` to `to` m along, a vertical face of at most `height` m standing
     * `offset` m from the road edge (a level grass strip in front), laid as dark coursed stone, the rest of the cut a
     * grassed bank above it (trees and bushes grow there). The stone is solid (world/cut-wall-colliders.ts
     * `retainingWallColliders`).
     */
    walls?: {
      from: number;
      to: number;
      side: 1 | -1;
      height: number;
      offset: number;
    }[];
  };
  /**
   * Leaf litter and soil swept to the road's edge under trees: a band from the asphalt to ~1.5 m past the verge painted
   * as earth, weighted by the canopy over it (`landcover.canopy`) times this (0..1); none on gravel.
   */
  litter?: number;
  /**
   * Earth cuts (a hill road dug into the slope where no rock shows): where the land beside the road rises more than
   * `minRise` m above it and no rock cut / retaining wall holds it, the bank stands compact and steep instead of the
   * gentle blend - its foot `foot` m beyond the verge, a face rising `slope` m per m across up to `maxFace` m, a deeper
   * cut laid back above it. The terrain is the collider. Off near other roads and over `exclude` ranges along the road
   * (`[from, to]` both sides, `[from, to, side]` one side: +1 left of travel, -1 right).
   */
  earthCuts?: {
    minRise: number;
    slope: number;
    foot: number;
    maxFace: number;
    exclude?: [number, number, (1 | -1)?][];
    /**
     * What covers the face (default `bare`), per stretch in `covers` (`side` as above, both when left out), else
     * `cover`: `bare` = dug earth and leaf litter, nothing rooted on it; `scrub` = litter and thin grass, the scatter's
     * bushes and stems may root on it; `grass` = a grassed bank, the same.
     */
    cover?: EarthCover;
    covers?: { from: number; to: number; side?: 1 | -1; cover: EarthCover }[];
  };
  /**
   * Fill banks on the valley side (the mirror of `rockCuts`): where the land beside the road lies more than `minDrop` m
   * below it, the verge is held at road level to its rim (`rim` m past the shoulder, default 0.3) and the bank falls
   * straight at `slope` m per m (tipped rock: ~0.8) down to the land, instead of the gentle blend; its face is painted
   * as stony earth. No ditch on a fill. Off on bridges and over `exclude` ranges along the road. With `MapDef.dropRails`
   * this is where the derived guard rails stand.
   */
  fills?: {
    minDrop: number;
    slope: number;
    rim?: number;
    exclude?: [number, number][];
  };
  /**
   * Where the elevation data has a void beside a sunken stretch (lidar under a wide structure reads the trench
   * floor or lower everywhere): the land within `halfWidth` m of the road between `from` and `to` m along is raised
   * (never lowered) to the road height + `depth` (linear from `depth[0]` at `from` to `depth[1]` at `to`), fading
   * out 25 m beyond - the street grid at the rim of the trench. The cut walls then hold the trench open.
   */
  trenchFills?: TrenchFill[];
  /** Where the land falls away past a traced road edge more steeply than the elevation data reads (`EdgeDrop`). */
  edgeDrops?: EdgeDrop[];
  /**
   * Surface changes along the stage (e.g. asphalt valley road turning to gravel on the climb): each
   * entry applies from `from` metres along the road until the next one. `surface` / `texture` above
   * are used before the first entry.
   */
  sections?: {
    from: number;
    surface: SurfaceId;
    texture?: RoadTexture;
    /** Tone of this section's baked tarmac, times the road's `tone` (under 1 = darker). Default 1. */
    tone?: number;
    /** Laid anew: none of the cracks and patches of the map's country roads (`paving`). */
    relaid?: boolean;
  }[];
  /** Paint laid on the stage road over its texture: lane lines and arrows (world/road-markings.ts). */
  markings?: RoadMarking[];
}

/**
 * One piece of road paint. Across the road it sits `offset` m in from the road's `edge` (the left is the left of the
 * direction of travel), so it keeps its lane when the road widens; along it runs `from` to `to` (a line) or is
 * centred at `at` (an arrow), in metres along the stage road.
 */
export type RoadMarking =
  | {
      kind: 'line';
      from: number;
      to: number;
      /** `centre`: `offset` m left of the road's middle, whatever its width (a centre line through a width change). */
      edge: 'left' | 'right' | 'centre';
      offset: number;
      /** Paint width (m, default 0.12). */
      width?: number;
      /** [dash, gap] in metres; missing = a solid line. */
      dash?: [number, number];
    }
  | {
      kind: 'arrow';
      /** 'left' = the turn-left-only arrow, 'straight' = the ahead arrow, 'straightRight' = ahead or right. */
      arrow: 'left' | 'straight' | 'straightRight';
      at: number;
      edge: 'left' | 'right';
      offset: number;
    }
  | {
      /**
       * A repair in the asphalt (world/road-markings.ts): a straight-cut rectangle `width` m wide from `from` to `to`, its
       * near side `offset` m in from `edge` - pale re-laid asphalt (`dim`: a duller grey), a dark filled pothole
       * (`dark`), or a field of alligator cracks (`cracks`, ragged at its sides).
       */
      kind: 'patch';
      from: number;
      to: number;
      edge: 'left' | 'right';
      offset: number;
      width: number;
      dark?: boolean;
      dim?: boolean;
      cracks?: boolean;
    }
  | {
      /**
       * A straight painted bar from `from` to `to` m along, its middle `offset[0]` m in from `edge` at `from` and
       * `offset[1]` at `to` (a slanted bar: hatching, a zigzag, the side of a painted triangle); white or `yellow`.
       */
      kind: 'stripe';
      from: number;
      to: number;
      edge: 'left' | 'right';
      offset: [number, number];
      /** Paint width (m, default 0.15). */
      width?: number;
      yellow?: boolean;
    };

/** Road surface / texture at a distance along the stage road (see RoadDef.sections). */
export function roadSurfaceAt(
  road: RoadDef,
  along: number,
): {
  surface: SurfaceId;
  texture: RoadTexture;
  tone: number;
  relaid: boolean;
} {
  let surface = road.surface;
  let texture = road.texture ?? 'road';
  let tone = 1;
  let relaid = false;
  for (const s of road.sections ?? []) {
    if (along < s.from) break;
    surface = s.surface;
    texture = s.texture ?? texture;
    tone = s.tone ?? 1;
    relaid = !!s.relaid;
  }
  return { surface, texture, tone, relaid };
}

/** Start / finish / splits of a stage, measured along the stage road (its own direction, see StageDef.reverse). */
export interface StageTiming {
  /** Distance along the road of the start line (m). */
  start: number;
  /** Distance before the road end of the finish line (m). */
  finishFromEnd: number;
  /** Number of split times between start and finish. */
  splits: number;
}

/** Side-road mouths closed with a row of barriers across the side road (a rally stage is a closed road). */
export interface ClosureRule {
  asset: string;
  /** Length of one barrier (m); a row of ceil(width / length) is placed. */
  length: number;
  /** Distance from the stage road edge to the barrier row (m), default 4. */
  setback?: number;
  /** Rows placed by hand: the junction within 6 m of (x, z) closes `t` m up its side road. */
  rows?: { x: number; z: number; t: number }[];
  /** Skip side roads narrower than this (footpaths), default 2.5 m. */
  minWidth?: number;
  /**
   * Only mouths between the start and the finish, +/- this margin (m along the stage road). Missing = every mouth on
   * the map's road (a map with one stage over the whole road).
   */
  stageMargin?: number;
  /**
   * Road network maps: emergency vehicles waiting in the closed ramps behind the row, nose to the stage: a police car
   * in this share of the ramps, then a fire truck (the map's country's) queued behind it in this share.
   */
  emergency?: { police: number; fire: number };
}

/** `[air, road]` in °C. */
export type AirRoad = readonly [air: number, road: number];

/**
 * Predefined temperatures of a stage by season and time of day (`TIMES_OF_DAY` slot; the stage's own slot is at the
 * stage's own hour, `environment.timeOfDay`): the air and the road, the road being the stage's first surface (what the
 * stage screen shows). Other hours (`?tod=`) blend the neighbouring slots (maps/shared/day-temperature.ts); the tyres'
 * sun heat is the road's gap to the air, scaled to each surface's `heat`.
 */
export type StageTemps = Record<Season, Record<TimeOfDayId, AirRoad>>;

/**
 * A STAGE: the rally event on a map's road (see MapDef). Runs along the map's road, or against it (`reverse`): every
 * distance of the stage (`timing`, `props`, the `spawn=` URL) is measured along the stage road in its own direction.
 */
export interface StageDef {
  /** Stage id: menus, times (`rally.times.<id>`), URLs. Never renamed once released. */
  id: string;
  name: string;
  /** Edition year printed in the start / finish gantry header next to the stage name. */
  year: number;
  /** Air and road temperature for every season and time of day (`StageTemps`): the stage screen and the tyres use it. */
  temps: StageTemps;
  /**
   * This stage's own numbers for a weather over the defaults (`weather.ts` `WEATHER_LOOKS`): rain rate, wetness,
   * visibility, fog top (m above the start) ... Missing = the defaults.
   */
  weather?: Partial<Record<Weather, WeatherTuning>>;
  /**
   * Hour a time-of-day slot means on this stage where it differs from game/time-of-day.ts (Vodno's early morning is
   * 08:00). The stage's own slot always sits at its own `timeOfDay`; the temperatures follow these hours.
   */
  slotHours?: Partial<Record<TimeOfDayId, number>>;
  /**
   * Season the stage opens in (default: the map's, `EnvironmentDef.season`): stages on one map can differ. The ground
   * and the leaves of the others come from the map's `groundTints` and `trees/seasons.ts`.
   */
  season?: Season;
  description: string;
  /** Recommended tyre for the stage's surfaces: pre-selected on the car screen, the player may pick another. */
  tyre: TyreId;
  /**
   * Recommended gearing (physics/gearing.ts) for cars that can change it - e.g. `long` on a fast stage. Missing =
   * `medium`. Pre-selected on the setup screen like the tyre.
   */
  gearing?: GearingId;
  /** Driven against the map road's direction: distances count from the road's end. */
  reverse?: boolean;
  /**
   * Driven on other roads of the map's own road network than its stage road (the other carriageway of a divided road):
   * these ways, in driving order, each whole. The world is the map's own, built the same for every stage; only the
   * line driven, timing and the stage's event dressing follow this one.
   */
  line?: {
    ways: string[];
    /** The line starts this far along the first way (m). */
    from?: number;
  };
  /** The stage's own outline for the menus, where it runs on another line than the map's road (`line`). */
  route?: number[][];
  timing: StageTiming;
  /**
   * The finish line's furniture: `arch` (default) = the inflatable gantry with the stage name and clock; `boards` = a
   * flying finish of a forest stage, only a low chequered-flag board on a stake in each verge (finish_board).
   */
  finishSign?: 'arch' | 'boards';
  /** The split boards' gap from the road edge (m) where the stage needs its own (world/stage-signs.ts). */
  boardGap?: number;
  /** Real-world maps: where another road / track meets the stage road, close its mouth (world/world.ts closures). */
  closures?: ClosureRule;
  /** Fan groups (tape, spectators, flags) on the inside of tight corners along the stage: world/corner-fans.ts. */
  cornerFans?: CornerFansRule;
  /** Event props (closure rows, hay bales, tape) along the stage road. */
  props?: PropPlacement[];
  /** Event dressing in rows along the stage road (crowds at the start, splits and finish): as `MapDef.roadside`. */
  roadside?: RoadsideRule[];
  /** Service park beside the start: team bays, crowd, start control (world/service-park.ts). */
  servicePark?: ServicePark;
  /** Links only this stage uses (its route): listed with the map's sources on the About screen. */
  sources?: SourceLink[];
}

/**
 * A level lot for a service park, in world metres. `u` runs along `heading` (rad, x towards z), `v` across it; the
 * lot's origin is its west corner on the public edge (v = 0, where the tape and the crowd are). The map levels the
 * same rectangle with a `terrain.pads` entry (`servicePad`, maps/shared/service-lot.ts).
 */
export interface ServiceLot {
  /** Centre. */
  x: number;
  z: number;
  heading: number;
  length: number;
  width: number;
  /** Parc fermé lots (`ServicePark.ferme`): at most this many cars here (default: as many as fit). */
  bays?: number;
  /**
   * A paddock lot: team cars wanted here (a works bay holds two, the others one); bays are drawn from the east end until
   * they add up to it. Without it as many bays as fit.
   */
  cars?: number;
  /** A parc fermé on a street: its pieces may stand on the road surface of other roads (buildings and water still block). */
  paved?: boolean;
  /**
   * A parc fermé parked along the street (nose to tail on the side of the public edge, no ground sheets) instead of
   * nose-in. Set the lot over the street: `width` = its carriageway, public edge on the kerb facing the stage.
   */
  parallel?: boolean;
  /**
   * Tractor-trailer team trucks (`service_semi`) parked across the lot behind the bays (one row of bays, then 6 m of aisle
   * and the 17 m trucks, noses to the back edge), each in the colours of the nearest bay's team. The lot's width needs
   * about 36 m, its length 11 m per truck.
   */
  semis?: number;
  /**
   * A recovery tow truck (`service_tow`, 7 m) with a marshal stands at the lot's far end (u = length), beside the
   * cars, nose to +u; the bays start 9.5 m short of that end. A parc fermé lot: make it 9.5 m longer than its cars need.
   */
  tow?: boolean;
  /** Where dirt links cross the verge to the road (`linkPad`): u along the lot (m); tape, crowd and press keep clear of them. */
  links?: number[];
  /**
   * A lean lot: each car has just this many mechanics [min, max] round it (no crew, drivers, guests or aisle visitors).
   * Default: the full crew of a team bay.
   */
  mechanics?: [number, number];
  /** Spectators along this lot's public edge (default: `ServicePark.crowd` scaled to the lot's length). */
  crowd?: number;
  /** Press photographers along the public edge (default: one per 30 m, at least 2). */
  press?: number;
  /**
   * Drawn only within this many metres of the camera, whatever the asset's own range: a lot far from the start, seen
   * once the player drives back (free drive), costs nothing until then.
   */
  showWithin?: number;
}

/**
 * A service lot placed in stage terms (`ServicePark.placed`): where it stands is said from the driver's seat, so the
 * stage data carries it and a stage run the other way round can put its lots on the other side.
 */
export interface PlacedLot extends Omit<
  ServiceLot,
  'x' | 'z' | 'heading' | 'width'
> {
  /** Middle of the lot, metres along the stage road in its direction of travel (StageDef.start terms). */
  along: number;
  /**
   * Metres right (+) or left (-) of the stage road's centre line at `along`. The lot lies on the street found there
   * (a road network map: the way whose pavement holds that point), along it and centred on it lengthwise, its public edge
   * on the kerb facing the stage; with no street there it runs along the stage road, its public edge `offset` -
   * `width` / 2 out.
   */
  offset: number;
  /** Across the lot (m); default: the street's whole pavement (6.2 m off a street). */
  width?: number;
}

/**
 * A barrier row across a side lane beside the stage road, in stage terms: where a lane's Jersey ends, so no car can turn
 * into the crowd standing in it. Nobody stands past it (further along the stage, between `from` and `to`).
 */
export interface PlacedGate {
  /** Metres along the stage road, in its direction of travel (StageDef.start terms). */
  along: number;
  /** The row's two ends, metres right (+) or left (-) of the stage road's centre line. */
  from: number;
  to: number;
}

/** A rally service park (paddock) at a stage start: team bays on the lots, a crowd on the public edge. */
export interface ServicePark {
  /** Lots, filled in order until `bays` bays fit. */
  lots: ServiceLot[];
  /** Lots placed in stage terms (`PlacedLot`): the world sets them on their streets and fills them after `lots`. */
  placed?: PlacedLot[];
  /** Barrier rows across the side lanes where the crowd stands (`PlacedGate`); road network maps. */
  gates?: PlacedGate[];
  /** Team bays wanted (>= 10, a parc fermé: the cars); each holds a team car, its truck or van, tents, props and 6-12 people. */
  bays: number;
  /**
   * A parc fermé instead of a paddock: just the cars, parked side by side with their noses to the public edge on
   * ground sheets, a few people and the tape. Small lots beside the road (`ServiceLot.bays` cars each).
   */
  ferme?: boolean;
  /** Space between neighbouring bays of a row (m, default 5; a parc fermé 0.6). */
  gap?: number;
  /** Spectators along 84 m of public edge (default 30); visitors in the aisles scale with the lot length. */
  crowd?: number;
  /** Timekeeper tent, control boards, marshals and a rescue ambulance beside the start line. */
  startControl?: boolean;
  /** Where its tent stands: m along from the start line and m off the road's edge, on the right (default [-9, 6.2]). */
  controlTent?: [along: number, off: number];
  /** Default: hash of the stage id. */
  seed?: number;
}

export interface ScatterRule {
  asset: string;
  /** Instances per 1000 m² before masking. */
  density: number;
  /** Detail layer: dense small things only generated close to the camera. */
  detail?: boolean;
  /**
   * An uncut stand of tall grass with no bald spots (`MapDef.grassCover.bald`): the verge along a field. Drawn as
   * blades only (WebGPU), no cards on older GPUs.
   */
  stand?: boolean;
  /** Min / max distance from the road EDGE (m). */
  minRoadDist?: number;
  maxRoadDist?: number;
  /**
   * Only beside these stretches of the stage road ([from, to] m along, optionally one side: +1 left of travel, -1
   * right; within the road query's reach).
   */
  along?: [number, number, (1 | -1)?][];
  /** Only inside one of these world polygons (flat x, z pairs): a wood or thicket traced from the references. */
  within?: number[][];
  /** Max terrain slope (1 - normal.y), e.g. 0.3. */
  maxSlope?: number;
  /** Min terrain slope (1 - normal.y): only on steep ground (crags, rocks on a scarp). */
  minSlope?: number;
  /**
   * Clustered placement: keep where noise(x/scale) > threshold (-1..1). Rules with the same `group` share one noise field
   * (one clump of mixed shrubs; `invert` = the ground between); otherwise each rule has its own.
   */
  mask?: { scale: number; threshold: number; invert?: boolean; group?: number };
  /** Colour multiplier (r, g, b) on every instance (grass and plants only: the scans in a map's own colour). */
  tint?: [number, number, number];
  /**
   * Strips along the contour (terraces, planting rows on a logged slope): keep where the ground height, shifted by up to
   * `jitter` m of noise, falls in the first `width` (0-1) of each `period` m of height; `invert` = the ground between.
   */
  contour?: {
    period: number;
    width: number;
    jitter?: number;
    invert?: boolean;
  };
  /**
   * Trees lean out over the stage road (toward the light of the open side): within `within` m of its edge the stem
   * tilts `deg` [min, max] toward the road, less further off. On top of `tilt`.
   */
  lean?: { deg: [number, number]; within: number };
  scale: [number, number];
  /** Random tilt (deg). */
  tilt?: number;
  /** Align to terrain normal (rocks) instead of upright (trees). */
  alignToGround?: boolean;
  /**
   * Long props (logs): half length (m at scale 1) along the model's X. Laid on the ground at both ends (pitched to the
   * line between the two ground heights, no roll) instead of tilted to the normal under its middle, so an end does not
   * float over a hummock.
   */
  span?: number;
  /** Sink into the ground (m), hides bases on slopes. */
  sink?: number;
  /** Only on these land cover classes (maps with `landcover`). */
  cover?: string[];
  /** Planted rows (orchards): lattice aligned to the zone's `angle`; `density` is ignored. */
  rows?: {
    spacing: number;
    rowSpacing: number;
    jitter?: number;
    keep?: number;
    /** Rows along the field strips (`landcover.fields.angle`) instead of the zone's angle; turned to face along them. */
    fields?: boolean;
    /** Turn each instance to face along its row (zone angle; e.g. vineyard row segments). */
    face?: boolean;
  };
  /** Only in these seasons (the map's season; e.g. per-season looks of the same plant). */
  season?: Season[];
  /** Only on field parcels growing this crop in the map's season (`landcover.fields.crops`). */
  crop?: string;
  /** Never on parcels with this one (`crop`): no bush in the middle of ploughed land. */
  notCrop?: string;
  /** Only this far from the edge of a field parcel [min, max] (m; `landcover.fields`): hedgerows, field-edge tree lines. */
  fieldEdge?: [number, number];
  /** Keep away from `paths` (other roads / canals) edges (m). Default 1.5 for solid assets, 0.4 otherwise. */
  minPathDist?: number;
  /** Road-network maps: how far it keeps from a road's section, shoulder included (m, default 1). */
  roadGap?: number;
  /** May stand in the water of canals / drains (reeds, cattails); roads and paths still keep it off. */
  inChannel?: boolean;
  /** Only this far from the EDGE of a canal / drain / river [min, max] (m, max <= 10): willows, reeds. */
  channelDist?: [number, number];
  /** With `channelDist`: only on this side of the channel (1 = right looking along it, -1 = left). */
  channelSide?: 1 | -1;
  /**
   * On a ditch (`terrain.ditches`): sized so its top stands `top` m above the ditch's bank line [min, max], wherever it
   * stands on the slope or in the bed (the reeds of a bed reach one level top). `height`: the asset's height at scale 1
   * (m). Replaces `scale` there (kept elsewhere); clamped to 0.5-2x.
   */
  ditchTop?: { top: [number, number]; height: number };
  /**
   * Thin and size by the real canopy (`landcover.canopy`; ignored without it): the full density where the canopy share
   * is `full` or more, none under `min`, in proportion between. `height` = the stand height (m) the rule's `scale`
   * fits: trees grow by the stand height there / `height` (0.7-1.4x); unset = sizes unchanged. `open` turns it round:
   * the rule fills the gaps (full density where the share is `min` or less, none from `full` up) - the young trees and
   * scrub under the canopy model's 3 m floor.
   */
  canopy?: { full: number; min: number; height?: number; open?: boolean };
  /**
   * Deep in the woods only `keep` of the instances (picked by a hash of the spot: the kept ones stay as they are): past
   * `from` m from the stage road's edge and from every land cover cell outside `woods` (a meadow, a clearing, water:
   * its tree line is a first row too). The first rows on every open side stay whole; past the road query's reach the
   * road distance is the coarse far field's. Free drive keeps every tree (`ScatterContext.thinDeep`). `rows` (m, default
   * `from`): past `from` from the road, the trees deeper than this behind every open side are marked `deep` (always an
   * impostor, trees/draw.ts) though not thinned: a tree line keeps its first rows as trees. world/scatter.ts, Landcover
   * `depthAt`.
   */
  deep?: { from: number; keep: number; woods: string[]; rows?: number };
  /**
   * A rock band (asset `rock_outcrop`, world/outcrops.ts): each point grows a row of `pieces` along the contour, faces
   * down the slope, `step` m apart at scale 1 (default 2.6), leant back by `lean` x the slope angle (default 0.35);
   * the row stops where the slope leaves `minSlope` / `maxSlope`. `alignToGround` / `tilt` are ignored.
   */
  outcrop?: { pieces: [number, number]; step?: number; lean?: number };
}

/**
 * Short shader grass: its mean `height` (m), how much of the ground it covers, how far it gathers in `tufts` (0 a lawn,
 * 1 bunches with bare ground between), how much lower and thinner it is under the crowns (`shade`), and another height
 * and cover for the `high` ground (world y from .. to, m).
 */
export interface TurfDef {
  height: number;
  cover?: number;
  tufts?: number;
  shade?: number;
  high?: { from: number; to: number; height: number; cover: number };
}

/** An OSM feature point (scripts/realmap/features.py): kind, x, z, heading of the way it sits on (rad), OSM node id. */
export type MapFeaturePoint = [string, number, number, number, number];

/** Road-side features OSM maps (data.json "features", baked by scripts/realmap/features.py; ODbL). */
export interface MapFeatures {
  points: MapFeaturePoint[];
  /** Barrier lines: fence / wall / kerb / guard_rail / retaining_wall / hedge, `pts` flat [x, z, ...], `type` = fence_type / material. */
  lines: { kind: string; pts: number[]; id: number; type?: string }[];
}

/**
 * Derived guard rails: wherever the carved ground falls more than `minDrop` m below the stage road within `within` m
 * (default 3) of the valley edge (the verge's outer edge), a guard rail runs along that edge. Gaps under `gap` m (14) are bridged, runs under
 * `minLength` m (16) dropped, ends led in `lead` m (4). Explicit `barriers` rules (hand-placed, hairpin, OSM-mapped
 * `barrier=guard_rail`) win: no derived run overlaps one on the same side; one that meets it carries it on (its steel).
 */
export interface DropRails {
  minDrop: number;
  within?: number;
  gap?: number;
  minLength?: number;
  lead?: number;
  offset?: number;
  from?: number;
  to?: number;
  skipJunctions?: number;
  /** Weathered rusty steel (default) or galvanised. */
  rusty?: boolean;
  /** No derived rail on this side between these distances along (m): a verge or a fence the ground cannot tell. */
  exclude?: { from: number; to: number; side: 'left' | 'right' }[];
}

/** A continuous roadside barrier (world/barriers.ts + barrier-mesh.ts). */
export interface BarrierRule {
  /**
   * `kerb`: a low concrete edge beam on a small slab bridge (the collider stays a Jersey's). `edge`: a flush strip of
   * pale concrete slabs along the asphalt edge (`offset` = its outer edge, `width` wide), no collider (cars ride over
   * it). `gutter`: a shallow
   * concrete channel lining the ditch (`offset` = its middle; `cobbles`: stone-pitched), no collider.
   */
  kind: 'jersey' | 'guardrail' | 'kerb' | 'edge' | 'gutter';
  /** Gutter only: pitched stones instead of concrete. */
  cobbles?: boolean;
  /** Edge only: the strip's width (m, default 0.5; ~1.5 = a paved strip by the road). */
  width?: number;
  side: 'left' | 'right' | 'both';
  /** Distance from the road edge to the barrier centre line (m). */
  offset: number;
  /** Only between these distances along the road (m). */
  from?: number;
  to?: number;
  /** true = only on stage-road bridge spans, false = only off them. */
  onBridge?: boolean;
  /** Break the barrier where a side road / ramp joins on the same side, within this distance along (m, + half its width). */
  skipJunctions?: number;
  /** Guard rail only: weathered, rusted brown steel instead of galvanised; 'light' = grey steel gone brown in part. */
  rusty?: boolean | 'light';
  /** Guard rail only: 2 = a second W-beam under the first on the same posts (a two-tier rail). */
  tiers?: 2;
  /** Guard rail only: its last metres bend out to end at this point (world x, z), e.g. a railing's first post it meets. */
  endAt?: [number, number];
  /**
   * Kerb only: a painted (yellow, chipped) two-pipe railing on it; `pipe_broken` = what is left of one (two posts
   * and one pipe at the start of the run, the other posts cut off).
   */
  rail?: 'pipe' | 'pipe_broken';
}

/**
 * A stretch of kerb and sidewalk the street detail cannot derive from the street ways: it joins two sidewalk runs round
 * a corner where one street meets another (the runs stop short of the other street's ribbon), or runs a sidewalk on to a
 * road edge. `pts` = the kerb line (the street edge, flat [x0, z0, ...]) in travel order, `side` = which side of it the
 * sidewalk lies on (+1 = left of travel). A run of a street ending within 0.3 m of an end of the link carries on into it
 * (no dropped kerb there); `dropStart` / `dropEnd` slope the kerb down flush where the link ends on a road.
 */
export interface SidewalkLink {
  pts: number[];
  side: 1 | -1;
  dropStart?: boolean;
  dropEnd?: boolean;
}

/** Street detail along the other roads near the stage road. */
export interface CityStreets {
  /** Streets within this distance of the stage road get kerbs, sidewalks, crosswalks and lamps (m). */
  reach: number;
  /** Only near the stage road's first `until` m (the town it leaves; default: all of it). */
  until?: number;
  /** Sidewalk width (m). */
  sidewalk?: number;
  /** Lamp spacing along the streets (m, 0 = none). */
  lampEvery?: number;
  /** One asphalt for every city street and service road (default: city asphalt, centre lines by width; pathTexture). */
  asphalt?: RoadTexture;
  /** Sidewalk stretches added by hand (corners and road ends the ways do not give). */
  links?: SidewalkLink[];
}

/**
 * City dressing derived from the road network (`paths`, bridge decks, junctions), deterministic from the map seed.
 * Everything stays out of buildings and off other roads.
 */
export interface StreetDressing {
  /**
   * Marker posts and bend chevrons along the ramps (`*_link` paths) whose middle lies east of `fromX` (the Jackie
   * interchange): a post every `postEvery` m on the right-hand edge, a chevron board every `chevronEvery` m on the outside
   * of every bend tighter than `maxRadius` m.
   */
  rampMarkers?: {
    fromX: number;
    postEvery: number;
    chevronEvery: number;
    maxRadius: number;
  };
  /** Parked cars along the kerbs of streets near the stage road. */
  parked?: {
    /** OSM kinds of the streets. */
    kinds: string[];
    /** Only streets (points) within this distance of the stage road (m). */
    reach: number;
    /** Share of the parking slots that hold a car (0..1). */
    fill: number;
    /** Share of those cars that are taxis. */
    taxiShare?: number;
  };
  /** Crowds. */
  spectators?: {
    /** Spectators per overpass deck (both sides, around where it crosses the stage road). */
    perDeck?: number;
    /** Spectators behind each closed junction mouth. */
    perJunction?: number;
    /** Only decks / junctions within this distance of the stage road (m). */
    reach: number;
  };
  /**
   * Emergency vehicles at the closed junction mouths ("everyone is at the party"): a police car first, behind it
   * an ambulance and / or a fire truck (wide junctions), each with its own share (0..1). With `parked` streets, fire
   * trucks and ambulances also stand lengthwise in a side-street lane near the stage (share per street, spread out).
   */
  emergency?: {
    /** Share of junctions with a police car behind the barrier. */
    police: number;
    /** Share of the wider junctions (>= 5 m) / parked streets with a fire truck. */
    fire: number;
    /** Share of junctions (>= 5 m) / parked streets with an ambulance. */
    ambulance?: number;
  };
  /**
   * Village street furniture beside the stage road between `from` and `to` (m along): a bench with a dustbin, a
   * utility cabinet, a dustbin alone or now and then a picnic table, one about every `every` m (default 50) on a
   * random side, `offset` m past the road edge (default 2.6). Not at side-road mouths, on bridges, on other roads,
   * by buildings or on steep ground. Needs the map's `village` model group (maps/index.ts).
   */
  village?: { from: number; to: number; every?: number; offset?: number }[];
}

/**
 * Barriers along divided-highway carriageways that are `paths` (the opposite carriageway of a parkway):
 * a Jersey wall on the median side (another carriageway / the stage road within reach), a guard rail on
 * the outer side, broken where another road joins (ramp mouths, merges) or lies under the barrier.
 */
/**
 * A guard rail on the road-network way nearest `from`, between the points of that way nearest `from` and `to`, on `side`
 * of travel from `from` to `to`. It starts where it clears the stage road (whose own rails run there), or curves out of
 * a stage-road rail end (`join`).
 */
export interface SideRoadRail {
  from: [number, number];
  to: [number, number];
  side: 'left' | 'right';
  /** Distance from the way's edge to the rail centre line (m). */
  offset: number;
  /**
   * Curve out of the end of a stage-road rail (its `along`, `side`, `offset`) into this one, so the two read as one
   * rail round the corner of the junction.
   */
  join?: { along: number; side: 'left' | 'right'; offset: number };
  /** Weathered, rusted brown steel instead of galvanised. */
  rusty?: boolean;
}

export interface PathBarrierRule {
  /** OSM kinds, e.g. ['motorway']. */
  kinds: string[];
  /** Skip narrower paths (single-lane ramps, m). */
  minWidth?: number;
  /** Barrier on the side facing another carriageway. */
  median: { kind: 'jersey' | 'guardrail'; offset: number };
  /** Barrier on the other side. */
  outer: { kind: 'jersey' | 'guardrail'; offset: number };
  /** How far across the median another carriageway may be to count as the median side (m). */
  medianReach?: number;
  /**
   * More kinds that get the same barriers, only on paths whose middle lies east of `minX` (a later import, the Jackie
   * interchange: the ramps further west keep their approved look).
   */
  extra?: { kinds: string[]; minX: number; minWidth?: number };
}

export interface RoadsideRule {
  asset: string;
  /** Repeat spacing along the road (m). */
  every?: number;
  /** Only where the road turns tighter than this radius (m). */
  maxRadius?: number;
  /** Skip where the road turns tighter than this radius (m), e.g. solid lamps off hairpins. */
  minRadius?: number;
  /** Explicit positions along the road (m). */
  at?: number[];
  side: 'left' | 'right' | 'both' | 'outside' | 'inside';
  /** Distance from the road edge (m). */
  offset: number;
  /** On the left side: this offset instead of `offset` (a median barrier there, a fence behind the right one). */
  offsetLeft?: number;
  /** Instances per placement (crowds, bale stacks). */
  count?: number;
  /** Spread of a group along the road (m). */
  spread?: number;
  /** Extra random lateral spread for groups (m). */
  depth?: number;
  /** Rotate to face the road (signs / spectators). */
  faceRoad?: boolean;
  /** With `faceRoad`: turned this many degrees further, towards the driver coming along the stage (curve boards). */
  towardDriver?: number;
  /** Line up with the road, local -X towards it (delineator posts). */
  alongRoad?: boolean;
  scale?: [number, number];
  /** Skip this rule before/after these distances along the road. */
  from?: number;
  to?: number;
  /** Skip where a side road / ramp joins the stage road on the same side, within this distance along (m, + half its width). */
  skipJunctions?: number;
  /** true = only on stage-road bridge spans (RoadDef.spans), false = only off them. */
  onBridge?: boolean;
}

export interface CornerFansRule {
  /** Window length along the road (m, default 70): at most one group each, at the window's tightest point. */
  every?: number;
  /** Only corners tighter than this radius (m, default 60). */
  maxRadius?: number;
  /** Share of the windows that get a group if they hold a corner (0..1, default 0.5). */
  chance?: number;
  /** Spectators per group [min, max] (default [2, 5]). */
  fans?: [number, number];
  /** Share of the groups with 1-3 flags (default 0.6). */
  flagChance?: number;
  /** Tape line distance from the road edge (m, default 3.5); the fans stand 1.5-5.5 m behind it. */
  tapeOffset?: number;
  /** Stretch of road with groups (m along; default 150 m after the start to 150 m before the end). */
  from?: number;
  to?: number;
}

export interface PropPlacement {
  asset: string;
  /** Either world x/z ... */
  x?: number;
  z?: number;
  /** ... or a distance along the road + lateral offset (+ = left). */
  along?: number;
  lateral?: number;
  /** Yaw (deg). For road-relative props, relative to road direction. */
  rotY?: number;
  scale?: number;
  /** Optional variant/seed. */
  variant?: number;
  /**
   * A tree: the number its shape, turn and size are drawn from. Without it the placed trees are counted in order, so one
   * added later re-rolls every tree after it.
   */
  treeNumber?: number;
  /**
   * A vehicle standing on its wheels: half its wheel base and half its track (m). It is pitched and rolled to the
   * ground under them (a sloping street) instead of standing level.
   */
  wheels?: [number, number];
  /**
   * Road network maps: stands in the line of the nearest barrier within this many metres (a board on the median Jersey,
   * its post in the barrier, never on the pavement beside it), its yaw kept.
   */
  onBarrier?: number;
}

/** A town that lights the night sky over a map (`NightSkyDef.towns`). */
export interface SkyGlowTown {
  name: string;
  lat: number;
  lon: number;
  /** People (the light scales with it, Walker's law). */
  pop: number;
  /** Half-width of its lit area (km); default from `pop`. */
  radius?: number;
}

/** The night sky of a map (`EnvironmentDef.nightSky`). */
export interface NightSkyDef {
  /** The map's origin (deg, east +). */
  lat: number;
  lon: number;
  /** Zenith sky brightness on a clear moonless night (V mag / arcsec^2; ~21.6 natural, 18 in a city centre). */
  sqm: number;
  /** The towns whose light makes up the brightness above the natural sky, by distance and size. */
  towns: SkyGlowTown[];
  /**
   * How much the horizon toward each town outshines the zenith, x the default (distant towns' domes). Inside a city
   * the glow comes from all round and the horizon only a few times the zenith: lower it there.
   */
  domes?: number;
}

export interface EnvironmentDef {
  /** Sun angles (deg; azimuth from +Z = south towards +X = east). Used when `timeOfDay` is not set. */
  sunElevation: number;
  sunAzimuth: number;
  /**
   * Time of day in hours (6 = sunrise in the east, 12 = noon in the south, 18 = sunset in the west): sets the sun
   * angles (`engine/environment.ts` `sunAt`) and, through them, its colour. Try others with `?tod=<hours>`.
   */
  timeOfDay?: number;
  /**
   * Season of the map's own look, the one `groundTint` is for (default summer); a stage opens in it unless its
   * `StageDef.season` says otherwise. The season picks the leaf colours (trees/seasons.ts), the ground (`groundTints`)
   * and the stage's `temps`. Try others with `?season=spring|summer|autumn`.
   */
  season?: Season;
  /**
   * Month (1 = January ... 12) the stage is driven in per season, shown on the stage screen (default April / July /
   * October, `DEFAULT_MONTHS`). The stages' `temps` are researched for that month.
   */
  months?: Partial<Record<Season, number>>;
  /**
   * The real night sky over the map (engine/night-sky/): where it is (stars, moon), how bright its sky is and which
   * towns light it. Without it a night run draws the plain night dome (engine/night.ts).
   */
  nightSky?: NightSkyDef;
  /** Override the sun colour / intensity (default: warmer and dimmer the lower the sun). */
  sunColor?: string;
  sunIntensity?: number;
  /** Hemisphere fill: sky colour (cool, the shadows) and intensity; its ground colour is a warm bounce of `groundTint`. */
  fillSky?: string;
  fillIntensity?: number;
  /** Image-based light from the sky + ground env map (default 0.3). */
  envIntensity?: number;
  /** Share of that light the world takes as diffuse sky light (default `DAY_LIGHT.envDiffuse`; reflections keep all of it). */
  envDiffuse?: number;
  /** Tone mapping (default 'aces'); `?tonemap=aces|agx|neutral` overrides it for comparisons. */
  toneMapping?: 'aces' | 'agx' | 'neutral';
  /** Sky clouds: coverage / density 0..1 (default 0.4 / 0.4) and drift speed multiplier (default 1). */
  cloudCoverage?: number;
  cloudDensity?: number;
  cloudSpeed?: number;
  /** How dark the drifting cloud shadows on the ground get, 0..1 (default 0.5, 0 = none). */
  cloudShadow?: number;
  /** How dark the baked far tree shadows on the ground get (world/canopy-shadows.ts), 0..1 (default 0.6). */
  canopyShadow?: number;
  /**
   * Sun flecks through the tree crowns, 0..1 (default 0 = the plain leafy holes): the crowns' shadows in the sun's map
   * open up (gaps lined up along the sun, trees/materials.ts `PROXY_HOLES`) and the baked far shadows get the same
   * flecks (engine/world-shading.ts `wsCanopyDark`).
   */
  canopyGaps?: number;
  /**
   * Plant colour (engine/world-shading.ts `setPlants`): how much brighter plants in the shade are drawn (default 1).
   * A dense broadleaf forest is lit through its leaves; without it, its shade reads grey once the greens are true.
   */
  plantLight?: number;
  /**
   * Plant colour: how strong the greens are, x the usual (default 1). More where a hazy, cool light already
   * takes colour off the trees.
   */
  plantColour?: number;
  /**
   * Trunk feet (world/trunk-shade.ts), 0..1 (default 0 = off): the ground darkens in a ring round each tree's trunk
   * (less sky light, damper soil and litter), baked around the camera.
   */
  trunkShade?: number;
  /** Foliage wind sway multiplier (default 1, 0 = still). */
  wind?: number;
  /**
   * Fog thins with height above the camera (valleys hazier, hill tops clearer): falloff per metre (default 0.004,
   * 0 = flat `FogExp2`). `fogSunGlow` = how much the fog warms towards the sun (x sun colour, default 0.45).
   */
  fogFalloff?: number;
  fogSunGlow?: number;
  turbidity: number;
  rayleigh: number;
  /** Mie haze around the sun (default 0.004). */
  mieCoefficient?: number;
  /** Brightness of the visible sky dome (default 1; lower = a deeper blue that does not burn out to white). */
  skyBrightness?: number;
  /** FogExp2 colour: a colour, or 'sky' = the hue of the sky just above the horizon (read from the env map). */
  fogColor: string;
  /** With `fogColor: 'sky'`: the fog's linear luminance (default 0.62, about that of a light grey fog). */
  fogBrightness?: number;
  /** FogExp2 density. */
  fogDensity: number;
  exposure: number;
  /**
   * Recolour the terrain grass (keeps the texture's light/dark detail), e.g. golden dry
   * summer grass: { grass: '#c9b47a', amount: 0.85 }. `crop` = colour of ripe crop
   * parcels (see `LandcoverDef.fields.palette`), default wheat gold. `moisture` = strength of the wet / dry grass
   * variation (greener hollows and banks, straw ridges and slopes; world/ground-moisture.ts), default 1, 0 = off.
   */
  groundTint?: GroundTint;
  /**
   * The ground in other seasons (spring, autumn), ahead of `groundTint` (the map's look in its own season): fresh green
   * grass and young crops in spring, dry olive and stubble in autumn. `mapInSeason` (maps/shared/season-map.ts) puts
   * the season's tint into `groundTint`, so every consumer reads one field.
   */
  /**
   * Murky channel water (0 = the clear default, 1 = silty olive-brown, opaque): slow, weedy canals and drains
   * (world/water-mesh.ts). Lakes and culverts keep their own look.
   */
  waterMurk?: number;
  groundTints?: Partial<Record<Season, GroundTint>>;
  /**
   * Colour grade after tone mapping (engine/grade.ts); missing = none (the plain tone-mapped image). Off at night and
   * in the studio; `?grade=off` turns it off for comparisons.
   */
  grade?: ColorGrade;
  /**
   * Evening golden hour (`isGoldenHour`, 17:00 till night): these settings replace the day ones (sky, fog, exposure,
   * grade ...), e.g. a warmer grade and a pink / purple sky.
   */
  goldenHour?: Partial<Omit<EnvironmentDef, 'goldenHour'>>;
  /** Grade changes for other seasons, merged field by field over `grade` (`mapInSeason` puts the result in `grade`). */
  grades?: Partial<Record<Season, ColorGrade>>;
}

/** A colour grade (`EnvironmentDef.grade`); every field defaults to "no change". */
export interface ColorGrade {
  /** White balance: + warmer (more red, less blue), - cooler; about -1..1 (default 0). */
  warmth?: number;
  /** White balance: + magenta, - green; about -1..1 (default 0). */
  tint?: number;
  /** Contrast around mid grey (default 1). */
  contrast?: number;
  /** Saturation (default 1). */
  saturation?: number;
  /** Extra saturation for dull colours, less for strong ones, 0..1 (default 0). */
  vibrance?: number;
  /** Shadows / highlights lean towards this colour by `amount` (0..1, default none). */
  shadowTint?: { color: string; amount: number };
  highlightTint?: { color: string; amount: number };
  /** Corner darkening, 0..1 (default 0). */
  vignette?: number;
}

/** Recolour of the terrain grass and crop parcels (`EnvironmentDef.groundTint`). */
export interface GroundTint {
  grass: string;
  amount?: number;
  crop?: string;
  moisture?: number;
  /** Meadow colour patches: deeper green and yellow-green drifts, 0..1 (default 0). */
  variety?: number;
  /** Leaf litter under the tree crowns, 0..1 (default by season: spring 0.3, summer 0.45, autumn 1). */
  litter?: number;
  /**
   * Forest floor under the crowns, 0..1 (default 0): darker, browner humus soil, and that share of the sky light shut
   * out (terrain, roads, ground plants; the sun's shadow maps still give the sun flecks).
   */
  shade?: number;
  /**
   * The sky's sheen on grass and litter, 0..1 (default 1, the full GGX reflection): under forest the grazing sheen of the
   * blue sky reads as a pale mint frost on the floor 20 - 60 m out.
   */
  sheen?: number;
  /**
   * Depth of the soft ground, 0..1 (default 0): tussocks and hummocks in the grass, litter and soil (a bump and darker hollows
   * between them, `terrain-material.ts` `uDepth`), so the floor is not one flat sheet.
   */
  depth?: number;
  /**
   * What the openings between the tussocks show out in the open (no crowns over them), as soil and stone shares 0..1; the
   * rest is litter. Default soil 0.12, stone 0 (under the crowns always so): a dry hillside shows dusty soil, karst turf
   * its limestone.
   */
  bare?: {
    soil?: number;
    stone?: number;
    /** The stone's mean colour (sRGB hex; default the map's rubble tint over the dark scan): pale for limestone. */
    colour?: string;
    /**
     * More stone up on the high pasture: from world height `from` m (map metres above the map's zero) to `to` m the stone
     * share rises to `stone` and the outcrops grow (Galichica's top pasture: the karst plateau). A map with it also lets
     * the far tiles' stone onto steeper ground.
     */
    high?: { from: number; to: number; stone: number };
  };
  /**
   * Share of `depth` kept out from under the tree crowns, 0..1 (default 1 = the same everywhere): a parkway's mown verge and
   * lawns stay a short sward while its woods get the full tussocks and hollows.
   */
  depthOpen?: number;
  /**
   * Straw drifts and a stronger light / dark mottle in the grass, 0..1 (default 0): a sward that is not one even green, for
   * unmown slopes and tired verges.
   */
  straw?: number;
}

/**
 * A gondola line: the polyline of the ropes (flat x, z, lower station first) with pylons placed along it. The ropes
 * hang from the pylon heads (taller where the slope asks for it), two cabin rows hang from them, static.
 */
export interface AerialwayDef {
  name: string;
  /** Line of the cable car, flat [x, z, x, z, ...], lower station -> upper station. */
  line: number[];
  /** Distance between pylons (m, default 125). */
  pylonEvery?: number;
  /**
   * The line's interior vertices ARE the pylons (a surveyed line: OSM draws the rope with a node at each tower): spans
   * longer than `maxSpan` get extra pylons, `pylonEvery` is then only the spacing of those.
   */
  pylonsAtVertices?: boolean;
  /** Longest span with `pylonsAtVertices` before extra pylons are added (m, default 400). */
  maxSpan?: number;
  /** Cabin speed on the ropes (m/s, default 5): the cabins run round the loop, up one rope and down the other. */
  speed?: number;
  /** Rope height over the ground at the two stations (m, default 7). */
  stationHeight?: number;
  /** Distance between cabins on one rope (m, default 117). */
  cabinEvery?: number;
  /** Least rope clearance over the ground mid-span (m, default 8). */
  clearance?: number;
}
