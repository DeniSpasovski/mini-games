# Real-world maps (OSM + elevation + land cover)

Part of the `rally-maps` skill ([SKILL.md](SKILL.md)).

- [Bake a new map](#bake-a-new-map): config, bake passes, map file, trees, verify
- [Widening a baked map](#widening-a-baked-map)
- [Buildings and junctions](#buildings-and-junctions)
- [City maps](#city-maps): surveyed data, bridges, street features, railways
- [Looking at a map, and pictures](#looking-at-a-map-and-pictures)
- [Gotchas](#gotchas)

Example: `maps/ajvatovci/` (`map.ts`, baked `data.json`, task list `TODO.md`, sources `DETAILS.md`);
`maps/shared/real-map.ts` helpers.

## Bake a new map

1. Config `scripts/realmap/<id>.json`: `origin` (lat, lon = world 0,0), `waypoints` (route start / end / via,
   e.g. from a Google Maps directions URL), world-space extents for the `detail` (10 m) / `outer` (50 m) height
   grids and the `landcover` (5 m) raster, `canopy` heights subtracted from the surface model, `minCornerRadius`.
   Optional: `dem` (`file` = local GeoTIFF or the OpenTopography `.tar.gz` in `sources/maps/<id>/`, `credit`) instead
   of Terrarium tiles - the detail grid must lie inside the file, the horizon grid falls back to Terrarium beyond it;
   `landcover.highTrees` / `osmWood` = `"trees"` where the woods are broadleaf (default: pine plantations); `landcover.plainOrchards = false` keeps big lowland tree patches as woods (default: they become `orchard`, which only suits farmland maps - a city forest turns empty), `landcover.plainTreesAs = "shrub"` makes them scrub (a valley of bushes); `landcover.leafType` = split the woods into evergreen / mixed / broadleaf covers from a leafless winter and a summer Sentinel-2 scene (`scripts/realmap/leaf_type.py`, run after `bake.py`; worked example Vodno); `canopyHeight` = the Meta / WRI 1 m canopy height map (`canopy.py`, run after `leaf_type.py` -> `canopy.json`): `landcover.canopy` + scatter `canopy: { full, min, height }` thin and size the wood rules by the real canopy, `MapDef.realTrees` places the trees outside closed stands where they stand (worked example Vodno); `landcover.manualCover` = hand-traced lat / lon rings painted over the cover (orchards WorldCover reads as crops: fit the screenshot to the baked route line by ICP, see ajvatovci DETAILS.md "Traced land cover");
   `landcover.belts` = cover by altitude (`[{from: [covers], to, min?, max?}]`, DEM metres, e.g. oak -> beech -> pasture on a
   mountain; covers `beech`, `pasture`); `lakes.levels` = fixed water level by lake name (big multipolygon lakes are stitched
   and clipped to the map, `LakeDef.level`); `paths.keepNear` = `[[lat, lon, radius]]` keeps every road round the stage ends
   beyond `paths.corridor`; `buildings.box: true` = one Overpass building query for the box (long winding routes);
   Mountain roads: `barriers: hairpinRails(data.route, { maxRadius: 30, lead: 20 })` rails the outside of every hairpin;
   `road.rockCuts` / `road.fills` carve cut faces and valley-side fill banks, `dropRails: { minDrop: 2 }` rails the drops (rally
   DETAILS "Guard rails" / "Fill banks"); `osm.features: { corridor: 300 }` bakes park furniture / gates / fences into
   `data.json` "features" (`features.py`; place them with a map landmark, worked example Vodno `osm-features.ts`).
   `terrain.talus` / `terrain.streamBeds` and scatter `minSlope` give steep ground its bare rock, scree and crags and the
   streams their pebble beds, `terrain.rubble` broken stone at the foot of cut banks, `terrain.bankShade` darker hollows and
   bank feet, scatter `outcrop` (asset `rock_outcrop`) rock bands along the contour (rally DETAILS "Natural
   ground"); `landcover.needles` = pine-needle floor per cover, `fern` / `fern_autumn` (`season`) under shaded crowns;
   woods as layered stands of generated trees (`forestEdge()` for the verge belt, scatter `mask.group` / `contour` /
   `lean`): rally DETAILS "Stands"; pack models (`heroTrees`) are off the default path.
   `buildings.worldcover: true` generates houses on WorldCover built-up ground where no footprint data set covers
   the area (source `wc` - say so in the map DETAILS.md); `buildings.manual` = known buildings by lat / lon;
   `msRoads: { country, clearance, minLength }` adds roads OSM lacks from Microsoft ML Road Detections (ODbL,
   `msroads.py`, dirt tracks, needs pyarrow >= 21) - it finds side roads, not forest tracks under trees.
   **Check the route against the user's link** (overlay it on their screenshot): the shortest OSM path can take
   another road, and OSM may not have the road at all. Missing parts: `python scripts/realmap/trace_route.py
scripts/realmap/<id>.json` (config `trace`: screenshot, start / end marker pixels, line colour) prints
   `extraWays` for the config; add a via waypoint on each. Traced parts are only as good as the screenshot -
   list them in the map DETAILS.md + TODO and ask for close-up crops.
2. Bake: `python scripts/realmap/bake.py scripts/realmap/<id>.json --preview` (needs numpy, scipy, Pillow,
   opencv-python; downloads are cached in `scripts/realmap/.cache/`). It prints route length, control point
   spacing, min corner radius, self-proximity; `--preview` writes a land cover + roads PNG (north up).
   Real-data passes, each only when the map needs it, always in this order (each reads the one before; keep the route
   fixed, diff `data.json` after every step): `bake.py` -> `leaf_type.py` (evergreen / mixed / broadleaf woods) ->
   `canopy.py` (`canopy.json`: tree positions and heights from the Meta / WRI canopy height map; set `canopyHeight.tile`,
   the script header says how) -> `horizon.py` (+ `rivers.py`) -> `culverts.py`. `features.py` runs inside `bake.py` (or alone).
   Commit the baked files with the config and list each source + licence in the map DETAILS.md + README table.
3. Map file: `terrain.heightmap` (+ `offset` so the start is near y = 0, small noise `layers` for detail,
   `edgeRise: 0`), `landcover` (+ `splat` weights per cover, `fields` patchwork), `paths`, `road.points` from
   `data.route` (widths per section), `geo`, `credits: data.meta.sources`, `country` (`'mk'` / `'us'`: the only flag fans wave).
4. Trees touching the road: never thin out the forest or push whole stands back. `treeSetback` keeps solid trees off the
   edge along one stretch; `treeCrownClear` (metres, Vodno 1.5) re-poses the few trees whose low limbs (< 4 m) overhang the road
   (the owner rejected removing trees and moving 76: fewer than ~20 should change) - count them in the PR and look at them in game.
   Scatter by cover class: `cover: ['pine']`; orchards `rows: { spacing, rowSpacing }` (row angle per zone);
   `minPathDist` keeps trees off other roads / canals (default 1.5 m solid, 0.4 m grass). Other roads are carved
   flat on their own smoothed height line (`PATH_PROFILE` per OSM kind in `world/terrain-gen.ts`); a new road kind
   that should be smoother / steeper gets a row there. `tests/rally/side-roads.test.ts` checks them. Water ways
   (canal / drain / river / stream / ditch / brook, depth per kind in `CHANNEL_DEPTH`; a `brook` - 1 m, 0.2 m deep, bake
   config `waterways` kind - is crossed on culverts: roads fill over it) are carved and filled with water
   automatically (`world/water-mesh.ts`); `tests/rally/water.test.ts` checks every channel holds water. A street along a drain bank
   stops its embankment at the water (only its own surface crosses a channel, as a culvert); a drain ending in another
   drops until its water meets that channel's over its last 60 m. A stream OSM lacks (a lowered valley with no water):
   `python scripts/realmap/dem_stream.py <config> --at=<x>,<z>` traces the DEM flow line through that point down to the
   next baked water way and prints a config `waterways` entry (lat / lon); the baker appends it as a `stream` path. To add
   it without the other drift of a full re-bake, bake to a temp `out` and copy only the new path (+ the buildings it drops);
   worked example `maps/petralica/DETAILS.md` "Valley creek". Culverts (OSM has none on country roads):
   `python scripts/realmap/culverts.py <config> --preview <png>` -> `maps/<id>/culverts.json` (drainage of the baked height grid,
   a culvert where a fold's catchment peaks on the route; thresholds in its header), `culverts` in `map.ts`; check with the map
   viewer `drain=1` and in game - the road heights must not change (rally DETAILS "Culverts"). They are an estimate from the elevation data; for now only Vodno keeps them (README says "estimated from the elevation data"). In rain they run by themselves
   (`culvert-water.ts`): look at each inlet with `weather=rain_heavy` and dry, from the side and low (no see-through gap
   between wing wall and ground hole, water only inside the pipe line). Lakes /
   ponds / reservoirs come from the baker (`data.lakes`): set `lakes: data.lakes` in `map.ts`. To add them to an
   already baked map without renumbering its buildings, bake to a temp `out` and copy only `lakes` into its data.json. Roadside `minRadius` keeps solid props out of hairpins.
   Junctions: side roads are joined to the stage road automatically (`world/junctions.ts`); add
   stage `closures: { asset: 'road_barrier', length: 2.2, setback: 4 }` (+ `stageMargin` on a map with several stages) to
   close their mouths like a real stage. Check them in game (`/games/rally/?stage=<id>&spawn=<along>`; `__rally.world.gen.junctions` lists every one).
   Season month: `environment.months` (`{ spring: 4, summer: 7, autumn: 10 }`, the default) says which month each season is driven in; shown on the stage screen, and each stage's `temps` (`[air, road]` per season and time-of-day slot in its `stages.ts`; DETAILS.md "Temperatures", figures in PHYSICS.md "Climate") are researched for it, at the stage start (higher up the car is colder, 6.5 K per km). A new stage needs a full table.
   Season look: `environment.groundTint` (the map's own season, `environment.season`; `groundTints` = the other two, same fields; a stage opens in another one with `StageDef.season`; `grass` + `amount`, `crop` = ripe crop colour, `moisture` = wet hollows / dry
   ridges strength, default 1); a `fields.palette` entry
   whose weights sum to < 1 leaves the rest as ripe crop (`[0, 0, 0, 0]` = wheat field, drives like grass). Match the
   detail grass rules to the ground (`MapDef.grassCover` shapes how it is drawn): `spring_grass` (bright green), `dry_grass` (golden), `grass_tuft` (olive,
   untinted ground). Example: `ajvatovci` is spring (mostly green palette, a few ploughed / wheat parcels).
5. Verify as in [SKILL.md](SKILL.md) "Verify (always)". Map viewer "Picked point" shows lat/lon, cover class and Google Maps / Street View links -
   use it to match screenshots. Keep `maps/<id>/TODO.md` updated (missing assets, screenshots needed); a new map
   (even a planned one) gets a row in the "Map task lists" table of `src/games/rally/TASKS.md`.

## Widening a baked map

Widening a real map (free-drive background, worked example `maps/ajvatovci/DETAILS.md` "Free-drive background"): grow the
config's `detail` / `outer` / `landcover` extents (keep their origins on the cell grid) and `bounds` in `map.ts`; bake to a
temp `out` dir holding a copy of the current `data.json` (stable building ids) and check before copying it in: identical
`route`, unchanged heights near the road, old building rows unchanged. A newer bake also carries building `kind`s - strip
them (`kinds: undefined`) to keep box buildings. Then run the water / side-road / junction tests: towns bring streets along
drain banks and small bridges that rural stages never had.
Terrain-only ring (no roads / buildings / scatter, the baked stage data untouched): config `extend: { cell, extent }` +
`python scripts/realmap/extend.py <config>` adds a height grid, OSM water ways + lakes (with their lidar `level`) and a
`paved` / `open` land cover ring (give both a `splat`); then widen `bounds`. Worked example: the retired Jackie v1 (git history; DETAILS "Terrain ring").

## Buildings and junctions

Buildings (real maps): the baker merges OSM + Microsoft ML footprints (`scripts/realmap/buildings.py`) into
`data.buildings` (oriented boxes, type house / flat, wall height, floors) + `<map>/buildings.csv`; `World` places
them as per-axis scaled instances of `house_pitched` / `building_flat` with `box` colliders and keeps scatter out.
They are referred to as `stage <stageNumber> - building <id> - lat, lon`; ids are stable across re-bakes
(matched by position). Map viewer: click a building or `?building=<id>`.

Junctions (rule for every real-world map): the world must not end at the stage road. Every other road / track
that meets it is joined to it (`world/junctions.ts` extends the baked side roads to the stage road edge) and its
mouth is closed like on a real rally stage - set the stage's `closures: { asset: 'road_barrier', length: 2.2,
setback: 4 }` in `map.ts`. The baker marks ways that only pass over / under the stage road (bridge, no shared
OSM node) with `junction: false` - those get a bridge TODO, not barriers. `tests/rally/junctions.test.ts` prints
the junction / barrier count per map and checks the barriers are off the road; look at a few in game
(`?spawn=<along>` from the test output) and note the count in the map DETAILS.md.

## City maps

Example: the retired Jackie v1, in git history. Extra baker options and engine features:

- `osm: { source: "overpass" }` (`scripts/realmap/overpass.py`): the plain OSM API refuses a city-sized box. Base query for the
  whole box, then buildings only within `buildings.corridor` m of the route (default 220: a wide map must not model
  every building). Needs `curl` (TLS). `paths: { corridor, highwayCorridor }` limit the other roads the same way. To grow a
  baked map without moving anything already there: `scripts/realmap/east.py` / `west.py` (a scratch bake with a second OSM box,
  only the missing paths / buildings / land cover appended; Jackie v1 DETAILS "East / West extension", git history).
  `osm.footpaths: { kinds: ["path", "footway"], corridor }` adds foot ways (own query, appended last: roads / buildings unchanged; Vodno).
- `dem: { source: "3dep", cell: 5 }`: USGS 3DEP lidar bare earth (US only, public domain) - no `canopy` to subtract.
  `scripts/realmap/regrid.py <config>` re-samples a baked map's heightmap grids from it in place (no re-bake). Check a new
  map's grid against independent heights (USGS point service, city spot elevations) before tuning structures on it.
- Surveyed data (worked example: Jackie v1 DETAILS "Survey heights and retaining walls", git history): `road.heights` (spot elevations on
  the stage road: decks / fills a bare-earth DEM drops), `streetHeights` (on the streets), `road.bridgeClearance` / a span's
  `clearance`, `ramp`, `open` (measured structures), `retainingWalls` (wall lines: terrain step + wall mesh), a measured bridge
  outline: `decksInOutline` (`maps/shared/deck-fit.ts`, every street inside is deck) + `deckStructures` (one plane through its spots).
- `route: { highways: true, offHighwayCost: 5 }`: the stage may follow motorway / parkway carriageways (one-way respected);
  the bake prints the OSM roads the route follows. The other carriageway, ramps and cross streets become `paths`
  with `bridge` / `layer` / `lanes` / `oneway` / `name`.
- Bridges: the baker writes `routeSpans` (route on `bridge=yes` / `layer<0`) -> `routeSpans(data.routeSpans)` in
  `RoadDef.spans`; the stage road is then a deck over lowered ground (street / rail beneath). OSM `bridge=yes` paths are
  elevated decks (lifted over what crosses them, piers, parapets; `bridgeStyle`: `stone` parkway look by default (arch soffit on street overpasses, on stage-road spans >= 12 m and their twin carriageway decks),
  `concrete` = modern overpass with an open railing - use it for anything that is not an old stone bridge; concrete decks
  keep parallel railings end to end unless the map sets `bridgeCorners: true`, and their wing walls splay outward - the
  ends open up, never close in) - see the rally DETAILS.md "City maps". Check with
  `tests/rally/bridges.test.ts` and the map viewer (`?map=<id>&along=<m>&zoom=0.5`).
- Buildings with `kind` (baker `classify_kind`: house, row, apartment, commercial, industrial, garage, church, tomb) are mesh
  buildings (`world/building-mesh.ts`: real outline, OSM `height`, facade textures in `engine/facade-textures.ts`).
- More city options (see the rally DETAILS.md "City maps"): `pathBarriers` (Jersey / guard rail along the opposite carriageway),
  `road.cutWalls` (sheer cuts with a stone retaining wall; `concreteFrom` = concrete + chain-link), `goreAreas` (hatched wedge between the road and a shallow ramp), `junctionPlazas` (outline of a big junction on a portal slab: one plain asphalt box, no crossing ribbons), `junctionAreas` +
  `plazaIslands` / `plazaCrosswalks` / `plazaSignals` / `plazaTrees` (the whole street space around a junction from open
  surface data, ONE source per junction - never mix OSM ribbons and survey islands in one box: height field, islands, markings,
  furniture; NYC intersection polygons -> cores: `plaza_islands.py --cores`; worked example: Jackie v1 DETAILS "Kew Gardens
  junction"), an opposite carriageway at its real distance from the stage road, `parkwayLanes` (streets OSM draws beside the carriageways that really run down in the cut: treated as carriageways), `cityStreets` (city asphalt, kerbs, sidewalks, crosswalks, lamps),
  `streetDressing` (parked cars, crowds, police / ambulance / fire vehicles, `village` street furniture: add `village` to the map's `models` in `maps/index.ts`), `overheadSigns` (green "EXIT n" gantries from the
  ramps + hand-placed boards), `road.trenchFills` (pad the land where the lidar has a void beside a sunken stretch). Streets
  crossing over a tunnelled parkway (`under` spans) become bridge decks automatically (`world/under-bridges.ts`) and the span
  becomes a portal structure (`world/portals.ts`: slab, headwalls with name / clearance plates, railings, median piers; the
  street grid on top is padded to the slab top). Overpass decks and junction plazas are drivable in free roam. Bridges / underpasses: [SKILL.md](SKILL.md) "Bridges and underpasses (city maps)".
- Power lines: `MapDef.pylons` / `powerLines` (baked from OSM, `data.pylons` / `data.powerLines`) become `power_pylon` / `power_pole` instances + cables
  (`world/power-lines.ts`). Scatter option `channelDist: [min, max]` = only within that distance of a canal / drain edge (willows, reeds).
- Railways: `MapDef.railways` = `data.railways` (baker `railway_lines`: OSM `railway=rail`, electrified flag). Tracks become
  `rail` paths (300 m smoothing, 2.5 % grade limit, never eased to a road - a road crossing at grade meets the rail level;
  drivable ballast hump carved, decks over them lifted by `RAIL_CLEARANCE`, placeholder buildings on the bed dropped), drawn
  by `world/rail-mesh.ts`, masts every ~58 m on the electrified ones. To add them to an already baked map: bake to a temp `out`, copy only `railways` into its data.json (as
  for lakes). Check `tests/rally/railways.test.ts` and look under the road bridges in the map viewer. Stations and
  platforms are landmarks (example `maps/ajvatovci/station/`: platforms placed from the baked tracks in `site.ts`).
- Road texture `road_parkway` (lane lines), structures `jersey_barrier` / `guard_rail` / `concrete_block`, roadside rule
  options `onBridge` / `skipJunctions`, `terrain.rockSlope` (grassed cut slopes instead of bare rock).

## Looking at a map, and pictures

- Looking at a map in the preview pane (it renders one frame every few seconds): `window.__mapViewer.look(cx, cy, cz, lx, ly, lz, fov)`
  parks the camera and streams all terrain + instances around it; wait ~10-30 s, then screenshot. Right after a page load
  call `window.__mapViewer.pump(5000)` in a loop until it returns true first (a single long `look()` gets cut off by the
  tool's timeout and leaves the road job stuck: "Generator is already running"). `clean=1&road=0&labels=0` in the URL
  hides the panel and debug layers for review shots. Helpers to build camera positions along the road: `world.road.at(d)`
  (x, y, z, tx, tz), lateral `x + tz * l, z - tx * l`.
- Owner review of many spots: hand over one console line per spot instead of camera links - the owner opens the map viewer
  once, pastes `__mapViewer.look(cx,cy,cz, lx,ly,lz, fov) // what to check` lines in DevTools (Ctrl+Shift+J) and jumps
  between them without reloading. `__mapViewer.shell.camera.position` / `.controls.target` read the current view back.
- Browser checks: the preview pane throttles rendering hard; stream terrain by hand from the console
  (`__rally.terrain.update(pos, 300)` in a loop, `__rally.streamer.updateNow(pos)`) and park the camera with
  `__rally.rig.update = () => {}` + `__rally.camera.position.set(...)`.
- README shots in game (`?stage=<id>&car=<car>&spawn=<along>&mute=1`, no HUD): step the game by hand (`__rally.frame(1 / 60)` x 90,
  what `benchmark` uses) and read `__rally.renderer.domElement` in the same task - `renderer.render` outside the loop draws
  sky only (the frame sets up the camera-relative scene). A hidden pane stalls loading: `tabs_select` the tab first.

## Gotchas

+Z is SOUTH (the baker handles it); uneven control-point spacing makes Catmull-Rom loop (the baker evens
it out, `world.test.ts` "no loops or kinks" catches it); the elevation is a surface model (trees / roofs) - tune
`canopy` if roads climb walls of forest.
