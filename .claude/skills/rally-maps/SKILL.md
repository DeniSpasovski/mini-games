---
name: rally-maps
description: Create or edit Gravel Rally maps (road layout, terrain, jumps, scatter, road-side props, environment) and verify them. Use for any request about rally stages, tracks, terrain, forests, crowds, start/finish, or the map viewer.
---

# Rally maps

Every stage needs `tyre` (`StageDef`, required `TyreId`: the recommended compound for its road surfaces - `tarmac`, `mixed` or `gravel`, see `physics/tyres.ts` / `src/games/rally/PHYSICS.md`; the recommended suspension follows from it); `integration-tests/rally/tyres.test.ts` lists the maps it drives (add the new id).

A map is pure data: one folder per map, `src/games/rally/maps/<id>/map.ts` exporting a `MapDef` (the world) with its
`stages` (`stages.ts`: the events on it, rally `DETAILS.md` "Maps")
(format in `maps/shared/types.ts`; helpers shared by maps in `maps/shared/`), registered in `maps/index.ts`.
Map-specific files (baked `data.json`, `TODO.md`, later textures / props) live in the map's folder.
Every map folder has a `DETAILS.md` tracking ALL external links / files used (route links, data sources +
licences / citations, downloaded files, reference screenshots) - add one short row whenever you use a new source (no prose; `AGENTS.md` "Write short"). Public-facing
sources (data sets) also go in `MapDef.sources` (label / url / note; a stage's own route link in `StageDef.sources`) - listed on the main menu About screen. Everything (heightfield, road carving, trees, colliders) is
generated deterministically from it. There is no map editor on purpose — edit the data.

## Coordinate system

+X east, +Z **south** (north = -Z), +Y up, metres (three.js is right-handed: +Z north would mirror real maps).
`bounds` = streamed/playable area; terrain outside rises (`edgeRise`).

## Editing the road

- `road.points`: Catmull-Rom control points `[x, z]`, or `{ x, z, dy, width }`.
  - Keep consecutive points 30-80 m apart; tight hairpins need 3-4 points ~25-35 m apart.
  - The road must not cross itself or come within ~50 m of another part (terrain carving blends to the nearest road).
  - Crest / jump: three close points (~15 m apart) with `dy` 0 -> 1.5..2 -> 0 (see test map #16-18).
- Height: the road follows terrain smoothed over `smoothing` m, clamped to `maxGrade` (0.11 = 11%), the grade changes rounded over
  `gradeSmoothing` m (default 12; fast stages need ~50 or a +7/-7 % kink launches the car), then `dy` is added; `climb` makes a
  mountain road's stretch never fall (Vodno).
- Cross-section: `width`, `shoulder` (loose verge), `ditch`, `crown`.
- Surface changes along the stage: `road.sections: [{ from: <metres along>, surface, texture }]` (applies until the
  next entry; `road.surface` / `texture` are used before the first). E.g. asphalt valley road -> gravel climb
  (`maps/petralica`). Real maps: check Street View for where the surface really changes.
- Rally tarmac (`road_tarmac*`) wears by itself (`world/road-wear.ts`, DETAILS.md "Rally-worn tarmac"): cut dirt in tight
  bends, rubber, mud at dirt-track mouths; a barrier rule or a kerbed texture keeps a verge clean. Check hairpins in shots.
- `stage.start` / `stage.finishFromEnd` / `stage.splits` define timing. They also place the start / finish gantries, the lines
  and the split boards automatically (`world/stage-signs.ts`; the gantry header shows `name` + `year`) -
  do not add arch props. Every map needs `year`.

## Terrain

`terrain.layers` noise (scale = feature size m, amplitude m, `ridged` for crests).
`flatAreas` = pads (service park / test pad); `name` makes them spawnable (`?spawn=pad`) and shown in the viewer.

## Scatter & props

- `scatter` rules per asset: `density` per 1000 m², `minRoadDist` (from road EDGE), `maxSlope`, `mask` (noise clustering
  -> forests/clearings; same `group` = one shared clump field), `contour` (strips / rows along the contour), `fieldEdge`
  (hedgerows on field parcel edges), `scale`,
  `tilt`, `lean` (toward the road), `alignToGround`, `sink`, `detail` (grass: only near camera).
- `roadside` rules: `every` m or `at: [metres]`, `side` (`outside` = outside of the bend), `offset` from edge,
  `maxRadius` (only in tight bends), `count/spread/depth` (crowds), `faceRoad`.
- Real maps: grow the area by widening `detail` / `landcover` / `outer` extents and ADDING the new strips to
  `osmBoxes` (each box is downloaded / cached on its own, the first wins: the old area's route, roads and building ids
  stay identical - diff the old and new `data.json` to prove it). `railways.drop` leaves out tracks of given services
  inside a box (a freight yard the track bed cannot level). Far backdrop: `python scripts/realmap/horizon.py <config>` (a grid takes `radius` or a world `extent`: reach far where the view goes, little behind a ridge - Vodno); `buildings.dropWays` = OSM ways a landmark asset draws instead; `paths.dropWays` / `dropKinds` leave roads / kinds out (a junction ring the engine cannot level, gully streams that hold no water), `paths.mergeJoints` joins ways that meet end to end at a plain two-way node (short ways = a height step at every joint); `MapDef.aerialways` = a cable car line (pylons, ropes, cabins).
- `cornerFans: {}`: tape + spectators + flags on the inside of tight corners over the whole stage (`every`, `maxRadius`,
  `chance`, `fans`, `flagChance`, `tapeOffset`; `world/corner-fans.ts`). Use it on rural stages; hand-placed crowds
  (`roadside` `at`) stay for the big spots.
- `servicePark`: team bays at the start on a `ServiceLot` (`maps/shared/service-lot.ts`); add a `terrain.pads` entry with `servicePad` for the same rectangle (see `maps/ajvatovci/service-park.ts`).
- `props`: explicit, either `x/z` or `along` (+`lateral`, negative `along` = from the end).
- Asset ids must exist in `assets/catalog.ts` (see the rally-content skill).

## Verify (always)

1. `npm run test -- tests/rally/world.test.ts` — prints road length, max grade, control-point distances (use
   these to place `at:` props), checks the road is flat/gravel and no solid scatter is on the road.
2. `npx rstest integration-tests/rally/stage-<map>.test.ts` (new map: add that file, `describeStages(<map>)`) — the autopilot must finish the stage with every car without rolling.
   If it fails, trace the failing distance (lower `maxGrade`, widen a hairpin, move a crest out of a corner).
   Then `npx rstest integration-tests/rally/road-holes-<map>.test.ts` (v2 maps; new map: add that file, `describeRoadHoles(<map>)`) - no
   hole, crack or ground through the paving at any junction ([road mesh inspector](road-mesh-inspector.md)).
3. Look: `/games/rally/map-viewer.html?map=<id>&stage=<id>` (one stage of the map, default the first; oblique overview of the stage's route, `grid=1` chunk grid, `splat=1` surfaces, `far=1` far forest,
   click terrain -> "Drive from here").
4. Drive: `/games/rally/?stage=<id>&spawn=<metres along the stage>&mute=1` to test a section directly.
   Real maps, against aerial photos (dev server running): `node scripts/realmap/topdown.mjs --map <id>` (top-down squares
   along the stage), then `python scripts/realmap/overlay.py scripts/realmap/<id>.json` (photo | game | blend sheets in
   `sources/maps/<id>/satellite-check/`, git-ignored: photos are never committed; which may be traced: AGENTS.md
   "Reference material").
5. **No sound while testing**: add `mute=1` to every game URL you open (see AGENTS.md "Conventions", `isMutedByUrl`).
6. **Stage card** (every stage, stage select; a stage without one is built live in the menu, dev warning): NEVER re-bake on your own - only when the user asks. Then
   `/games/rally/?bakecard=<stage id>&season=all&mute=1` (or `?bakecards=1&season=all`; `season=` one of spring / summer / autumn
   bakes just that picture, none = the map's own season; one `<stage id>-<season>.jpg` per season in `environment.groundTints`) on `npm run dev:noreload` (launch config `portal-dev-noreload`;
   on the normal server each saved card - or another session's edit - reloads the page and restarts / cuts off the bake),
   wait for "saved", and the changed `maps/<map>/preview/<stage>.json` + `<stage>-<season>.jpg` go in the commit. An out-of-date card only warns in the dev console -
   mention it to the user. `stageCardHash` covers only what the card draws: text (names, descriptions, tyre, links) and
   `previewRelief` (e.g. 1.8 on a flat map) need no re-bake. Code: `tools/stage-card*.ts`.

## Real-world maps (OSM + elevation + land cover)

Example: `maps/ajvatovci/` (`map.ts`, baked `data.json`, task list `TODO.md`, sources `DETAILS.md`);
`maps/shared/real-map.ts` helpers.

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
   the script header says how) -> `s2_cover.py` (cover repaint from Sentinel-2, Petralica) -> `horizon.py` (+ `rivers.py`) -> `culverts.py`. `features.py` runs inside `bake.py` (or alone).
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
5. Verify as below. Map viewer "Picked point" shows lat/lon, cover class and Google Maps / Street View links -
   use it to match screenshots. Keep `maps/<id>/TODO.md` updated (missing assets, screenshots needed); a new map
   (even a planned one) gets a row in the "Map task lists" table of `src/games/rally/TASKS.md`.

Widening a real map (free-drive background, worked example `maps/ajvatovci/DETAILS.md` "Free-drive background"): grow the
config's `detail` / `outer` / `landcover` extents (keep their origins on the cell grid) and `bounds` in `map.ts`; bake to a
temp `out` dir holding a copy of the current `data.json` (stable building ids) and check before copying it in: identical
`route`, unchanged heights near the road, old building rows unchanged. A newer bake also carries building `kind`s - strip
them (`kinds: undefined`) to keep box buildings. Then run the water / side-road / junction tests: towns bring streets along
drain banks and small bridges that rural stages never had.
Terrain-only ring (no roads / buildings / scatter, the baked stage data untouched): config `extend: { cell, extent }` +
`python scripts/realmap/extend.py <config>` adds a height grid, OSM water ways + lakes (with their lidar `level`) and a
`paved` / `open` land cover ring (give both a `splat`); then widen `bounds`. Worked example: the retired Jackie v1 (git history; DETAILS "Terrain ring").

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

City maps (example: the retired Jackie v1, in git history) - extra baker options and engine features:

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
  street grid on top is padded to the slab top). Overpass decks and junction plazas are drivable in free roam. Bridges / underpasses: see "Bridges and underpasses (city maps)" below.
- Looking at a map in the preview pane (it renders one frame every few seconds): `window.__mapViewer.look(cx, cy, cz, lx, ly, lz, fov)`
  parks the camera and streams all terrain + instances around it; wait ~10-30 s, then screenshot. Right after a page load
  call `window.__mapViewer.pump(5000)` in a loop until it returns true first (a single long `look()` gets cut off by the
  tool's timeout and leaves the road job stuck: "Generator is already running"). `clean=1&road=0&labels=0` in the URL
  hides the panel and debug layers for review shots. Helpers to build camera positions along the road: `world.road.at(d)`
  (x, y, z, tx, tz), lateral `x + tz * l, z - tx * l`.
- Owner review of many spots: hand over one console line per spot instead of camera links - the owner opens the map viewer
  once, pastes `__mapViewer.look(cx,cy,cz, lx,ly,lz, fov) // what to check` lines in DevTools (Ctrl+Shift+J) and jumps
  between them without reloading. `__mapViewer.shell.camera.position` / `.controls.target` read the current view back.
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
- Browser checks: the preview pane throttles rendering hard; stream terrain by hand from the console
  (`__rally.terrain.update(pos, 300)` in a loop, `__rally.streamer.updateNow(pos)`) and park the camera with
  `__rally.rig.update = () => {}` + `__rally.camera.position.set(...)`.
- README shots in game (`?stage=<id>&car=<car>&spawn=<along>&mute=1`, no HUD): step the game by hand (`__rally.frame(1 / 60)` x 90,
  what `benchmark` uses) and read `__rally.renderer.domElement` in the same task - `renderer.render` outside the loop draws
  sky only (the frame sets up the camera-relative scene). A hidden pane stalls loading: `tabs_select` the tab first.

Gotchas: +Z is SOUTH (the baker handles it); uneven control-point spacing makes Catmull-Rom loop (the baker evens
it out, `world.test.ts` "no loops or kinks" catches it); the elevation is a surface model (trees / roofs) - tune
`canopy` if roads climb walls of forest.

## Bridges and underpasses (city maps)

Owner rules - a review fails on any of these:

- Approved bridge tops are never touched; bridge walls run parallel unless the bridge curves; always check the bridge START and END.
- Retaining walls are concrete, straight, continuous (also at OSM way joints), never on a road / shoulder, never through the deck above,
  never higher than the parkway beside them; no fence on underpass / approach walls; no tunnels in underpasses.
- The street under a bridge is flat and unbroken (no ground through it); sidewalks continue under bridges; lamps under a deck hang from the
  ceiling (round `underpassLamps`), never a pole; nothing scattered in a trench; no barrier / wall / sign post on another road; streets never overlap
  a carriageway.
- Fences / railings never cross a road: a rim fence keeps a street off the drop to the parkway, it never stands on a street, plaza or
  bridge deck, and never bridges a gap (one railing per run of fenced wall rows, `cut-wall-mesh.ts`). Where OSM puts a street's lane on
  the wall line, move the street off the cut; a junction plaza stays between the headwalls.
  Check every new wall / plaza / street change at the bridge start and end for a railing across the road.

Where it lives: path pipeline in `TerrainGen` (`world/under-bridges.ts`: `separateStreets`, `alignParallelDecks`, ...), trench and deck
terrain in `terrain-gen.ts` (`dipUnderBridges`, `pathCutWeight`, `capUnderDecks`), walls in `cut-wall-mesh.ts`, span fitting in
`maps/shared/real-map.ts`. `World.analytic` is the TOP surface (includes the stage deck): anything on a street samples the ground
(`GroundTerrain` / `gen.height`). No terrain through streets: a street ribbon holds its own height line where the land under it
falls away (cut beside it, trench under a portal slab; not on / under the stage road, `pathMeshesJob`), the ground under a deck
end is not pitted inside a junction plaza (`capUnderDecks`), a sidewalk is lifted clear of a bank, and decks on a portal slab
carry sidewalks (`street-detail.ts` `deck`). Motorway / trunk ways are carriageways, never dipped - except a not-connected one
crossing beneath a stage-road span on a country map (`TerrainGen.highwayUnder`, worked example `maps/petralica/`, E-871).

Approaches (`TerrainGen.raiseApproaches`): the ways a street deck continues into climb to the deck end at `DECK_GRADE`, relative to
their own land line (a hillside street keeps following the hill), smoothed over 24 m; motorway / trunk and portal decks are left
out. Two raised approach streets within 10 m share one fill (no notch in the gore). A road that only passes beside a deck end (no
node there) is never anchored to it (`meetsEnd`).

Most bugs come from **OSM way joints**: one street is several ways, and every per-way step (2 m sampling, square ends, a profile
smoothed alone, "another road here" checks) breaks at the joint - sample to the exact end, mitre to the mean direction, treat the next way
of the same street as itself.

Fixing one: open the owner's camera link in your own preview (`__mapViewer.look(...)`), hide scene groups (`terrain`, `road` children
`bridges` / `cut-walls` / `paths` / `street-detail` / `barriers`) + `shell.renderer.render(...)` to name the culprit mesh, probe heights in
the page (`gen.height` vs `world.analytic.height`, `pathHeight`, path ends near the point - indices shift, find ways by position), fix the
rule (never a per-bridge offset), re-check start / end and the other underpasses, run `city-maps` / `bridges` / `side-roads` tests.

## Road engine v2 maps (`MapDef.network`, worked example `maps/jackie/`)

Every road comes from the network model (rally `DETAILS.md` "Road engine v2"): do not add v1 options (`paths`, spans, walls,
plazas, shifts) to a v2 map - fix the rule in `world/v2/` or edit the data.

1. Import: config `scripts/realmap/<id>.json` (`waypoints`, `osmBox`, `corridor`, `terrainFrom`) +
   `python scripts/realmap/network.py <config>` -> `network.json`, `route.json`, `data.json`, `horizon.json` in the map folder.
2. Map file: `network: withProfile('network', { data, patches, pack })` (a road profile, `world/v2/profiles.ts`: pick
   one, don't set its switches one by one), `road.points` = `network.stage.cps` (the stage road's alignment only).
3. Hand edits = patch ops in `network-patches.json` by OSM id (`moveNode`, `dropEdge`, `setTemplate`, `pinHeight`, ...);
   ids survive a re-import, unknown ones fail `tests/rally/network-v2.test.ts`.
4. A road class looks / builds wrong everywhere: change its template (`world/v2/templates.ts`), not a site. A rule is wrong:
   fix it in `network.ts` / `field.ts` / `mesh-<stage>.ts` and run `network-v2`, `world`, `road-geometry` and
   `stage -t <id>`. `Network.debug` (`base`, `dips`)
   and `window.__mapViewer.world.gen.net` in the map viewer show what the solver did at a spot; review from 50-170 m up
   with camera links (`cam`, `look`, `fov`), shots in `sources/maps/<map>/`.
5. Debug in the viewer: `__mapViewer.world.gen.net` (ways, nodes, junctions, crossings), `gen.netField.top(x, z, y)` /
   `ground(x, z)`; in node a scratch test that writes its findings to a file (sections at a point, walls on roads, tight
   crossings, the autopilot's last steps before a crash) finds the rule that broke.
   Cracks, holes, ground through the asphalt, pieces that overlap instead of joining: [road mesh inspector](road-mesh-inspector.md).
6. **Every junction, as soon as it is built and before the next one:** inspect it (`mesh=issues`), clear every hole, crack and
   ground showing through, look at it plain from car height, then go on ([steps](road-mesh-inspector.md#each-junction-as-it-is-built)).
7. Moving a v1 map onto v2 (Vodno, next Ajvatovci, Palanka): follow rally `DETAILS.md` "Junctions on a v1 map moved to
   v2" for every junction (side mouths, land-following side ways, fill fades, one-off channelised junctions traced on
   the aerial, bare gaps paved with `levelGaps` + landmark asphalt), shot side by side with the v1 map from the same
   cameras.

### Joins, verges and paving on a v2 country road (lessons from Glasbach)

Every item below was a manual fix after the owner drove the stage. Do them while building, then check each one close up.

- **Side roads meet the stage at grade.** A country road's template takes `atGrade` (T at the stage edge, side-road walls
  start past the cut, rails open at each mouth): never let a side road be pushed off the stage, leaving a grass gap.
  Asphalt side roads get a paved mouth, gravel / earth ones a gravel mouth (`Network.buildMouths`).
- **Measure every join corner on the aerial, one by one** (`NetworkDef.mouthCorners`: `[before, after]` reach in m along
  both edges, with a note). Real corners range from none (0.5 m) to large (5-6 m); a blanket radius or a closing fills
  wedges that are not there. Defaults only where there is no data, and say so ("est.").
- **Junction size from the aerial** (`Template.cornerR`), the road before the start and after the finish in the stage's
  own look (`Way.stageLook` / `setTemplate`), and real features at the edge (a raised flower bed, a paved yard:
  `NetworkDef.beds`, pads with a `surface`) instead of a hole or an invented asphalt patch.
- **Nothing grows on asphalt.** Every new paved surface (yard, pad, bed paving, mouth) must be in `NetField.occupied`
  (scatter and the terrain's grass cards both ask it) and covered by a test (`network-v2`: "nothing grows on any
  asphalt road", "nothing grows or stands on a raised bed"). Gravel and earth roads keep their own tufts.
- **Lay surfaces on the drawn terrain, not the exact land.** The terrain mesh is 1 m cells, bilinear between corners,
  and stands above `field.ground` between them: slabs, mouths and pads placed on `ground` show holes and stair steps of
  earth. Use the mesh's height (`meshHeight` in `v2/mesh-ways.ts`) plus a few cm.
- **Walls and banks as in the photos.** Check each retaining wall's height and top width against street-level pictures
  (a village wall has a thin stone top with earth behind it, not a 3 m slab); the stage's own cuts may be earth banks
  (`daylight.maxCut` high). Rails in the national style, open where the verge is open (`wallStyles` barrier 'none').
- **Buildings from the state's 3D data** (LoD2 wall heights from the lowest ground, `BuildingDef.hFromLow`): none sunk
  into a slope. Ground darkening under trees on the road surface read as oil stains (`RoadDef.noCanopyShade`).
- **The road on past the start / finish is the same road:** same line and cross slope at the joint (`alignRunOns`,
  `runOnSlopes` on `atGrade` stages); a kink or a flat end shows as stepped edges and a crack across the road. A side
  road meeting aslant ends clear of the stage's paving at both corners (its square end stood over the edge line).
- **Review every join close up**, from car height in both driving directions and from above, before reporting: plants on
  paving, earth showing through, a jog where the side road's edge meets the mouth, the edge line across the mouth.
- Baked JSON goes through prettier before the push (CI's format check).

## Landmarks (hand-modelled streets / lots) and pads

When a stretch of a real map needs more than placeholder boxes (the Ilinden street at the start of `ajvatovci`):
make a landmark folder `maps/<id>/<name>/` (worked example `maps/ajvatovci/start-row/`, read its DETAILS.md first) with a pure
layout (`layout.ts`, node-testable), a `Landmark` (`index.ts`: `replaces` = placeholder buildings to hide, `occupies` =
keep scatter out, `colliders`, `instances` = rally assets as fixed scatter, `build` = geometry job), register it in
`world/landmarks.ts` and list its id in `MapDef.landmarks`. Geometry: `build/kit.ts` (soups per tile + material with the paint
in vertex colours, metre UVs, `Frame` = site -> world + shear onto a lot's plane), `build/wall.ts` (walls with real
window / door openings), materials in `build/materials.ts`, textures `engine/lot-textures.ts`. Level the ground with
`terrain.pads` (polygon + frontage knots `x, z, ...` on the stage road; the pad is level across the street and follows
the road height along it). Place lots from a satellite screenshot: trace pixels with a px -> site transform fitted to the
road (`start-row/trace.ts`), share one fence between neighbouring lots (`layout.ts` `sharedFences`), and make fences /
poles colliders and kerbs `groundOverride` ground so the car feels them (`start-row/index.ts`, `streetwork.ts`).
Parked vehicles are instanced (`build/vehicles.ts`): keep a car < ~500 triangles. Check: `tests/rally/start-row.test.ts` style
tests + the stage test (colliders must stay off the road), look at it in `/games/rally/?stage=<id>&spawn=<along>`.
Single buildings away from the stage road (example `maps/ajvatovci/hilltop/`: church, bell tower, court): positions from
OSM ways reprojected with the baker's `Proj`, one `Local` frame per structure (`hilltop/build/shapes.ts`: the kit's
`Frame` with its own `origin`, walls with real openings, tiled roof planes), ground levelled with named `flatAreas`
(pads need a stage-road frontage) - keep their blend rim off the road (`tests/rally/hilltop.test.ts`).

## Detail pass and review (lessons from Vodno)

After the road is proven and the world is up, add detail one topic at a time (rock cuts and fill banks, rails, forest edge and
floor, foot paths, car parks, landmarks, culverts) and look at each against real references before the next. Vodno's detail PR
(122 files) only landed after these were learned:

- **Real data first, estimates labelled.** Tree positions / sizes from the canopy map, woods by leaf type, paths and furniture from
  OSM, culverts from the DEM. Anything inferred (culverts, traced road parts, DEM streams) is said so in README + DETAILS.md. In-game and README text describes the place for players, never how it was built.
- **Wording:** landmark models and car parks that we drew are "ai-generated" (never "hand-modelled" / "hand-built").
- **Where a new part meets the road is where it fails.** Check edge, ditch, verge, rails, paint, junction mouths and, for ground
  holes (culverts, lots), the gap between wall and terrain, from the road and from the side. Rails stand on the verge, not on the
  slope; a lot's mouth is a graded pad with the ditch filled and the apron a few cm over the ground (Vodno `car-parks.ts` `Lot.mouth` + the `trail_mouth` pad in `lots.ts`); sand spills stop at the bank.
- **Shared engine code in a map PR changes every map.** A tweak to wet shading, trees, tarmac wear or the ground (Vodno's did)
  needs a look at one shot per other map, and a line in the PR. Foliage / species work belongs to its own PR: Vodno's restyled
  species and photo-leaf code were taken out of the map PR and kept generated.
- **Heavy hero assets need a stage-start check.** pack hero trees and photo leaves froze the Vodno stage start and were moved out of the PR; measure the first frame of the stage and the draw calls before keeping one. Every new in-game credit link needs the
  owner's pick (see AGENTS.md); data-source links for the map itself are added automatically.
- **Perf:** an early Vodno probe (headless, High) read 4-5.5 M triangles and 500-630 draw calls along the stage, 55-60 % of it trees
  (thinning the roadside pines gained only 6 %). Measure with a probe before cutting anything; the owner times it on his devices.
- **Cloud shots:** software GL is slow. Open the map viewer, wait for the LOADING text to vanish, then take the shot with a long
  timeout; `weather=`, `tod=`, `drain=1` and `look(...)` get you to the spot. Hand the owner console lines per spot (above).

## New map checklist

Copy `maps/test/` to `maps/<id>/` (fill in its `DETAILS.md` sources), change `id`, `name`, `seed`, `bounds`, `road.points` and
its `stages` (one or more `StageDef`: id, name, tyre, `timing`, `reverse` for a stage driven the other way along the road,
`closures`, `cornerFans`); add to `ENTRIES` in `maps/index.ts` (a real map with baked data: put the menu fields + `stages.ts` in
`<id>/info.ts`, load `map.ts` with a dynamic import, see rally DETAILS.md "Lazy loading"); add `integration-tests/rally/stage-<id>.test.ts`
(`describeStages(<map>)` drives every stage; `tests/rally/stage-playtests.test.ts` fails without it) and, on road engine v2,
`road-holes-<id>.test.ts` (`describeRoadHoles(<map>)`), its `known` list empty: each junction is cleared as it is built. Several stages on one road: measure each stage end's distance along the road in node (bake `meta.waypointsAlong`
is along the baked polyline, the game road differs by metres) and hard-code `timing`. **Add every stage to `STAGES_LIST` with
`hideInProd: true`** in `src/games/rally/release.ts` (`tests/rally/release.test.ts` fails for an unlisted stage): it is then
dev server only (TEST badge) and out of the published build. Remove the flag to release it (or set it again to pull it).

## Source files

Files / links the user provides (models, reference photos, data downloads) go to `sources/` (git-ignored) and are
listed in the car / map folder `DETAILS.md` - follow `.claude/skills/source-files/SKILL.md`.

## Times version (last step)

A new stage adds its id to `STAGE_TIMES_VERSIONS` in `game/stage.ts` at 1 (a test checks). Never bump a stage on your own: name the changed
stages in the PR and ask Deni (the rule: the comment above `STAGE_TIMES_VERSIONS`).
