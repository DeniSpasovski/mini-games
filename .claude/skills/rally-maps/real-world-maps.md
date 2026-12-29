# Real-world maps (OSM + elevation + land cover)

Part of the `rally-maps` skill ([SKILL.md](SKILL.md)).

- [Bake a new map](#bake-a-new-map): config, bake passes, map file, trees and water, verify
- [Adding to a baked map](#adding-to-a-baked-map)
- [Buildings and junctions](#buildings-and-junctions)
- [City maps](#city-maps), [railways and power lines](#railways-and-power-lines)
- [Looking at a map, and pictures](#looking-at-a-map-and-pictures)
- [Gotchas](#gotchas)

Example: `maps/vodno/`. Helpers: `maps/shared/real-map.ts`. Every `MapDef` option is described in `maps/shared/types.ts`, every script
in its header; the tables here say when to reach for which.

## Bake a new map

### 1. Config

`scripts/realmap/<id>.json`: `origin` (lat, lon = world 0,0), `waypoints` (start, end, via), extents for the `detail` (10 m) and `outer`
(50 m) height grids and the `landcover` (5 m) raster, `canopy` heights to subtract from the surface model, `minCornerRadius`.

| The place has                                     | Config                                                                                                                                                                                         |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Better elevation data than the Terrarium tiles    | `dem: { file, credit }`: a GeoTIFF or OpenTopography `.tar.gz` in `sources/maps/<id>/`; the detail grid must lie inside it. US: `dem: { source: "3dep", cell: 5 }`, bare earth, so no `canopy` |
| Broadleaf woods (the default is pine plantations) | `landcover.highTrees` / `osmWood` = `"trees"`                                                                                                                                                  |
| Woods turned into orchards                        | `landcover.plainOrchards: false`                                                                                                                                                               |
| A valley of bushes                                | `landcover.plainTreesAs: "shrub"`                                                                                                                                                              |
| Vegetation that changes with altitude             | `landcover.belts` = `[{ from: [covers], to, min?, max? }]` in DEM metres                                                                                                                       |
| Land cover that is simply wrong                   | `landcover.manualCover`: lat / lon rings painted over it                                                                                                                                       |
| Lakes at a known level                            | `lakes.levels` by lake name                                                                                                                                                                    |
| Other roads missing near the stage ends           | `paths.keepNear` = `[[lat, lon, radius]]`                                                                                                                                                      |
| Side roads that OSM lacks                         | `msRoads: { country, clearance, minLength }` (Microsoft ML, needs pyarrow >= 21; finds nothing under trees)                                                                                    |
| A stream that OSM lacks                           | `dem_stream.py <config> --at=<x>,<z>` prints a `waterways` entry                                                                                                                               |
| Houses that no footprint data covers              | `buildings.worldcover: true` (generated: say so in DETAILS), `buildings.manual` for known ones                                                                                                 |
| A long winding route                              | `buildings.box: true` (one query)                                                                                                                                                              |
| A city-sized box                                  | `osm: { source: "overpass" }` (needs `curl`), with `buildings.corridor` and `paths: { corridor, highwayCorridor }`                                                                             |
| A stage on a motorway                             | `route: { highways: true, offHighwayCost: 5 }`                                                                                                                                                 |
| Park furniture, gates, fences, foot paths         | `osm.features: { corridor }` (placed by a landmark, `maps/vodno/landmarks/osm-features.ts`), `osm.footpaths: { kinds, corridor }`                                                              |

**Check the route against the user's link**, drawn over their screenshot: the shortest OSM path can take another road, or the road may
be missing. For a missing part, `trace_route.py <config>` (config `trace`) prints `extraWays`; add a via on each, list them in DETAILS +
TODO, and ask for close-up crops.

### 2. Bake passes

Always in this order, since each reads the one before. Skip those the map does not need. After every pass, diff `data.json`: the
route must not move.

1. `python scripts/realmap/bake.py <config> --preview` (numpy, scipy, Pillow, opencv-python). It prints the route's length and corners and
   writes a picture of cover and roads, north up.
2. `leaf_type.py`: evergreen, mixed and broadleaf woods from Sentinel-2 (`landcover.leafType`).
3. `canopy.py`: real tree positions and heights in `canopy.json` (`canopyHeight.tile`). Then `landcover.canopy`, scatter
   `canopy: { full, min, height }` and `MapDef.realTrees` use them.
4. `s2_cover.py`: ground cover repainted from Sentinel-2 (Petralica).
5. `horizon.py`, and `rivers.py`.
6. `culverts.py --preview <png>`: an estimate from the elevation, which the README must say. Only Vodno keeps them.
7. `network.py`: the road graph for road engine v2, which every new map uses ([SKILL.md](SKILL.md) "Road engine v2 maps").

Commit the baked files with the config. Each source and its licence go in the map's DETAILS and README table.

### 3. Map file

`terrain.heightmap` (+ `offset` so the start is near y = 0, small noise `layers`, `edgeRise: 0`), `landcover` (+ `splat` per cover, `fields`),
`geo`, `credits: data.meta.sources`, `country` (`'mk'` / `'us'`, the flag fans wave), `lakes: data.lakes`, and the roads (step 7 above).

| To get                         | Use                                                                                                                                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cut faces and fill banks       | `road.rockCuts`, `road.fills`                                                                                                                          |
| Rails on drops and hairpins    | `dropRails: { minDrop: 2 }`, `hairpinRails(...)`                                                                                                       |
| Rock, scree and stream beds    | `terrain.talus`, `streamBeds`, `rubble`, `bankShade`; scatter `outcrop` and `minSlope`                                                                 |
| Forest floor and layered woods | `landcover.needles`, `fern`, `forestEdge()`; rally DETAILS "Stands"                                                                                    |
| Orchards                       | scatter `rows: { spacing, rowSpacing }`                                                                                                                |
| Willows and reeds along water  | scatter `channelDist: [min, max]`                                                                                                                      |
| The season's colours           | `environment.groundTint` / `groundTints`; a `fields.palette` entry of `[0, 0, 0, 0]` is ripe crop; match the grass to the ground (`MapDef.grassCover`) |
| Months and temperatures        | `environment.months`, and a full `temps` table per stage, researched at the stage start (rally DETAILS "Temperatures")                                 |

### 4. Trees and water

- **Trees over the road:** never thin the forest or push stands back. `treeCrownClear` (Vodno 1.5) turns the few whose low limbs
  overhang it. Fewer than about 20 should change: count them in the PR and look at them in game. `treeSetback` holds solid trees off one stretch.
- `minPathDist` keeps trees off other roads and canals, roadside `minRadius` keeps solid props out of hairpins.
- Water ways are carved and filled by themselves (`CHANNEL_DEPTH` per kind). A `brook` is crossed on culverts.
- Culverts must not change the road's height. Look at each inlet dry and with `weather=rain_heavy`, from the side and low: no gap
  between wing wall and ground (`drain=1` in the map viewer shows them all).

### 5. Verify

[SKILL.md](SKILL.md) "Verify (always)", plus `side-roads`, `water` and `junctions` in `tests/rally/`. Keep `maps/<id>/TODO.md` current,
and give the map a row in "Map task lists" of `src/games/rally/TASKS.md`.

## Adding to a baked map

Bake to a temp `out` folder that holds a copy of the current `data.json` (keeps the building ids), then copy over only what is new.
Check before copying: same `route`, same heights near the road, old building rows unchanged.

| Add                             | How                                                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Lakes, `railways`, one stream   | copy only that key or path (and drop the buildings a stream removes)                                                |
| More land with roads and houses | grow the config's extents, origins on the cell grid, and `bounds`; strip new building `kind`s to keep box buildings |
| A wider city box                | `east.py` / `west.py`: appends only what is missing                                                                 |
| Terrain only, round the edge    | config `extend: { cell, extent }` + `extend.py`, `splat` for its `paved` / `open` covers, then `bounds`             |
| A finer elevation source        | `regrid.py <config>` samples the height grids again in place; check it against known spot heights first             |

Then run the water, side-road and junction tests: towns bring small bridges and streets along drains.

## Buildings and junctions

- **Buildings** come from OSM + Microsoft ML footprints (`buildings.py`) as boxes with an id that survives a new bake, also in `buildings.csv`.
  The user names one as `stage <n> - building <id>`; open it with `?building=<id>`. With a `kind` they are drawn with their real outline and facade
  (`world/building-mesh.ts`).
- **The world never ends at the stage road.** Every road that meets it is joined, and its mouth closed like on a real stage:
  `closures: { asset: 'road_barrier', length: 2.2, setback: 4 }` (+ `stageMargin` on a map with several stages).
- A way that only passes over or under the stage road is baked with `junction: false`: it needs a bridge, not barriers.
- `tests/rally/junctions.test.ts` prints every junction per map. Look at a few in game (`?spawn=<along>`).

## City maps

Example: `maps/jackie/`, on road engine v2. Its streets, bridges, walls, junctions and street space come from the network and its survey
data: read [SKILL.md](SKILL.md) "Road engine v2 maps" and rally DETAILS "Road engine v2".

- **Do not build a new city with the old engine's options** in `MapDef` (`goreAreas`, `junctionPlazas`, `junctionAreas`, `parkwayLanes`,
  `retainingWalls`, `streetHeights`, deck fitting): no map uses them any more.
- Measured data beats tuning: surveyed widths, spot heights and walls go in the config's `survey` (`network_survey.py`), and the
  street space around a junction comes from **one** source, never OSM ribbons and survey islands mixed.
- On a map with old-engine roads, a bridge that is not an old stone one gets `bridgeStyle: 'concrete'`.
- Dressing: `streetDressing` (parked cars, crowds, emergency vehicles, `village` furniture: add `village` to the map's `models` in
  `maps/index.ts`), `overheadSigns` (green exit gantries and hand-placed boards).
- The owner's rules for bridges and walls: [SKILL.md](SKILL.md) "Bridges and underpasses (city maps)".

## Railways and power lines

- `railways: data.railways`: smoothed track with a grade limit, never bent to suit a road, masts where electrified, decks lifted clear.
  Check `tests/rally/railways.test.ts` and look under the road bridges. Stations are landmarks (`maps/ajvatovci/station/`).
- `pylons: data.pylons`, `powerLines: data.powerLines`: masts and cables.

## Looking at a map, and pictures

- **Map viewer:** `__mapViewer.look(cx, cy, cz, lx, ly, lz, fov)` parks the camera and loads everything round it; wait 10 - 30 s. After a
  page load, first call `__mapViewer.pump(5000)` until it returns true, or a long `look()` times out and leaves the road job stuck
  ("Generator is already running"). `clean=1&road=0&labels=0` hides the panel and debug layers.
- **A camera on the road:** `world.road.at(d)` gives x, y, z, tx, tz; sideways by `l` is `x + tz * l, z - tx * l`.
- **A click** shows lat / lon, cover class and Google Maps / Street View links to compare with.
- **Many spots for the owner to review:** one console line each, `__mapViewer.look(...) // what to check`, pasted in DevTools without a
  reload. `__mapViewer.shell.camera.position` and `.controls.target` read a view back.
- **In game,** when the pane barely renders: `__rally.terrain.update(pos, 300)` in a loop, `__rally.streamer.updateNow(pos)`, then
  `__rally.rig.update = () => {}` and set `__rally.camera.position`.
- **README pictures:** `scripts/rally/screenshots.mjs` (rally DETAILS "Screenshots"). By hand: `__rally.frame(1 / 60)` x 90, then read
  `__rally.renderer.domElement` in the same task; a bare `renderer.render` draws only sky.

## Gotchas

- +Z is SOUTH; the baker handles it.
- Uneven control points make the road loop. The baker evens them out, `world.test.ts` "no loops or kinks" catches it.
- The elevation is a surface model (trees, roofs): tune `canopy` when roads climb walls of forest.
