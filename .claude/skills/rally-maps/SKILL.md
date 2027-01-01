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
   Where things stand (no browser, seconds): `node scripts/rally/map.mjs check --stage <id>` after placing anything
   (read the list, fix what is real), `plan` for a top-down drawing, `pin <picture> <x%> <y%>` for a pin the user put on
   a picture (never guess which thing was meant). `scripts/rally/tour.mjs` walks a street, `photo.mjs` puts a real
   photo beside the game. Rally `DETAILS.md` "Map tools".
   Upgrading buildings: `map.mjs rank` says which ones the driver sees most; measure roof and heights from the scan
   before opening a street picture (`scripts/realmap/nyc_buildings.py tudor | rooftops`, `tudor-roof.ts` draws ridges
   that meet), then `map.mjs outline` against the scan. Note in the file which sides were seen and which are guessed.
5. **No sound while testing**: add `mute=1` to every game URL you open (see AGENTS.md "Conventions", `isMutedByUrl`).
6. **Stage card** (every stage, stage select; a stage without one is built live in the menu, dev warning): NEVER re-bake on your own - only when the user asks. Then
   `/games/rally/?bakecard=<stage id>&season=all&mute=1` (or `?bakecards=1&season=all`; `season=` one of spring / summer / autumn
   bakes just that picture, none = the map's own season; one `<stage id>-<season>.jpg` per season in `environment.groundTints`) on `npm run dev:noreload` (launch config `portal-dev-noreload`;
   on the normal server each saved card - or another session's edit - reloads the page and restarts / cuts off the bake),
   wait for "saved", and the changed `maps/<map>/preview/<stage>.json` + `<stage>-<season>.jpg` go in the commit. An out-of-date card only warns in the dev console -
   mention it to the user. `stageCardHash` covers only what the card draws: text (names, descriptions, tyre, links) and
   `previewRelief` (e.g. 1.8 on a flat map) need no re-bake. Code: `tools/stage-card*.ts`.

## Changing an existing map

The owner has had to repeat these.

- **One road, one colour.** A junction takes the through road's colour and its side streets match it; a change of surface or
  colour starts where the new road starts, never mid-block.
- **Equal or better than what it replaces.** Shoot every changed junction before and after from the same camera
  (`npm run verify:rally`, or the same map viewer link on a dev server running main). Where the old one blends, marks its
  lanes or holds its shape better, fix that before reporting, and send the pairs.
- **Sidewalks are level across.** None leans at a corner, bridge end or tunnel mouth: look along each one.

## Real-world maps (OSM + elevation + land cover)

Read [real-world-maps.md](real-world-maps.md) before baking, widening or changing a map built from real data: the config and
bake passes, buildings and junctions, city maps, railways, and how to look at a map.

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
rule (never a per-bridge offset), re-check start / end and the other underpasses, run the `bridges` / `side-roads` tests.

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
7. Moving a v1 map onto v2 (left: `petralica`, and `galichica` but for one junction): follow rally `DETAILS.md` "Junctions on a v1 map moved to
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
`world/landmarks.ts` and list its id in `MapDef.landmarks`. Geometry: `build/kit.ts` (soups per tile + material, equal corners stored once, with the paint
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
floor, foot paths, car parks, landmarks, culverts) and look at each against real references before the next. The traps:

- **Real data first, estimates labelled.** Tree positions / sizes from the canopy map, woods by leaf type, paths and furniture from
  OSM, culverts from the DEM. Anything inferred (culverts, traced road parts, DEM streams) is said so in README + DETAILS.md. In-game and README text describes the place for players, never how it was built.
- **Wording:** landmark models and car parks that we drew are "ai-generated" (never "hand-modelled" / "hand-built").
- **Where a new part meets the road is where it fails.** Check edge, ditch, verge, rails, paint, junction mouths and, for ground
  holes (culverts, lots), the gap between wall and terrain, from the road and from the side. Rails stand on the verge, not on the
  slope; a lot's mouth is a graded pad with the ditch filled and the apron a few cm over the ground (Vodno `car-parks.ts` `Lot.mouth` + the `trail_mouth` pad in `lots.ts`); sand spills stop at the bank.
- **Shared engine code in a map PR changes every map.** A tweak to wet shading, trees, tarmac wear or the ground (Vodno's did)
  needs a look at one shot per other map, and a line in the PR. Foliage / species work belongs to its own PR.
- **Heavy hero assets need a stage-start check:** the stage's first frame and the draw calls, before keeping one.
- **Links:** every new in-game credit link needs the owner's pick; data-source links for the map itself are added automatically.
- **Perf:** trees are more than half of a forest stage's triangles. Measure draw calls and triangles before cutting anything; the owner
  times it on real devices.
- **Cloud shots:** software GL is slow. Open the map viewer, wait for the LOADING text to vanish, then take the shot with a long
  timeout; `weather=`, `tod=`, `drain=1` and `look(...)` get you to the spot. Hand the owner console lines per spot ([real-world-maps.md](real-world-maps.md) "Looking at a map, and pictures").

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
