# AGENTS.md

## Commands

- `npm run dev` - dev server (http://localhost:3000)
- `npm run dev:noreload` - same without HMR (file edits by other sessions / tools never reload the page): debugging, benchmarks,
  stage-card bakes, the CI smoke test. Reload by hand. Browser pane: `portal-dev-noreload`.
- `npm run build` - production build, one self-contained `dist/games/<id>/` per game (`DETAILS.md` -> Deploying);
  `npm run build -- --environment <id>` rebuilds one game (`portal` = portal files only)
- `npm run build:test` - same, but the TEST cars / maps (`release.ts`) ship too (the Pages workflow's default)
- `npm run preview` - preview the build
- `npm run test` (rstest, fast `tests/` only; per game: `test:rally` / `test:hole` / `test:kaboom`) · `npm run test:integration` (slow playtests in `integration-tests/<game>/`) · `npm run test:watch` · `npm run lint` (rslint) · `npm run format` (Prettier)
- `npm run test:smoke -- --base http://localhost:<port>` - headless Chrome loads a rally stage + map / car viewer, fails on any console / WebGL error (`testing` skill)
- `npm run check` - type check (`src`, `tests/`, `integration-tests/`; the build does not), lint and Prettier check: what the CI `shared` job gates on
- `npm run verify:rally -- --spot <id> [--vs <url of main's dev server>]` - evidence for a visual rally change: the spot's picture, console errors and frame cost, before | after (`--list` shows the spots; rally `DETAILS.md` -> Screenshots)

## Public repo and licences - read before adding anything

**Public, source-available repo** (educational three.js project, not commercial): treat every committed file as published.

- **Licences:** code, procedural assets, docs, screenshots = [PolyForm Noncommercial 1.0.0](LICENSE). Baked real-map data
  (`maps/<id>/` `data.json`, `route.json`, `horizon.json`, `network.json`, `junction*.json`, `park-*.json`, `markings.json`, `canopy.json`, `culverts.json`, `buildings.csv`, `preview/<stage>.json` + `<stage>-<season>.jpg`)
  is OpenStreetMap-derived = **ODbL**; a new baked file joins this list (README, `THIRD-PARTY.md`). Third-party models / data keep
  their own licences.
- **Never commit a third-party file** (model, texture, font, sound, image, dataset) unless its licence allows redistribution of
  the file AND of derivatives (CC0, CC BY, CC BY-SA, MIT ...). "Personal use only", "Standard Digital File License" (MakerWorld /
  Printables default), no-derivatives and non-commercial files stay out of git and `public/`. Converted models are derivatives.
  Unknown licence = NOT allowed; ask the user. Exception: a CC BY-NC model may ship with the owner's explicit OK, marked NC in
  every credit (none now).
- **Every external source gets a row** in the car / map README credits table (public) and its `DETAILS.md` (local,
  git-ignored) and, if it ships, in `THIRD-PARTY.md` + `public/models/CREDITS.md`. Keep CC BY / ODbL attribution current in
  the `credit` / `meta.sources` strings and the About links (`info.ts`).
- **Reference material** (Maps / Street View screenshots, aerial photos, blueprints, press images): local-only in `sources/`
  (git-ignored); never copy or ship it, map images included. Tracing (shapes, lines, positions into map data) is allowed from:
  public-domain imagery (USGS for US maps such as Jackie), OpenStreetMap-compatible imagery, and for North Macedonia
  imagery downloaded from an official `.gov.mk` site (the cadastre agency's geoportal). Name the traced source in the map
  README + `THIRD-PARTY.md` (a `.gov` download page may be linked). Other imagery (commercial map services) is for checking
  and placing by eye only. `trace_route.py` on a route screenshot = waypoints only.
- **No trademarks:** no manufacturer, sponsor, series or agency logos / wordmarks in liveries, signs or decals; generic names.
  Car makes / models only identify the car (trademark note in `THIRD-PARTY.md`).
- **No secrets or personal data** in code, docs or history. Publish from this folder only, never the parent monorepo.
- A source or licence change updates `DETAILS.md`, the README, `THIRD-PARTY.md`, `public/models/CREDITS.md` and the in-game
  credits in the same change.

## Documentation

Each level has a short **`README.md`** (what it is, 1-4 in-game screenshots, how to run, credits + licence, links) and a
**`DETAILS.md`** with the rest (architecture, flows, URLs, build notes, sources; optional for a small car). Detail moves down
into `DETAILS.md`, never up.

| Level                         | `README.md`                                 | `DETAILS.md` / other docs                                                                                                                |
| ----------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| root                          | purpose, games, quick start, licence        | portal layout, domain lock, analytics, PWA, deploying; `THIRD-PARTY.md`                                                                  |
| `src/games/<id>/`             | overview, screenshots, stages / cars tables | rules, flows, architecture, debug tools; `TASKS.md`; rally `PHYSICS.md`; hole `TOY-STORE.md`, `ANIMAL-ISLAND.md`, `CONSTRUCTION-SITE.md` |
| `src/games/rally/maps/<id>/`  | route, screenshots, data credits + licences | every source link, bake notes, references; `TODO.md`                                                                                     |
| `src/games/rally/cars/<car>/` | description, screenshots, credits + licence | build notes, rebuild commands, every source; `TODO.md` where present                                                                     |

**Write short** - how things work NOW, for someone who has not seen the session; not a diary.

- README about 60 lines max; a `DETAILS.md` past a few hundred lines gets condensed, not appended to.
- Say each fact once and link to it; name the code (file, function, setting) instead of retelling it.
- Keep: what it is, how to use it, how it is wired, rules that must not break, the reason for a non-obvious decision (one sentence).
- Leave out: history ("was X", rounds, dates - git has it), trial-and-error, bench logs, numbers that rot, trivia, what code /
  tests already state.
- Bullets and tables, lead with the point, 1-2 lines per bullet. When you touch a doc, trim stale or repeated text.
- Open work = short checkboxes in `TASKS.md` / `TODO.md` (local, git-ignored); when done, delete it and document only what changed how things work.
- Update docs (README / DETAILS / skill) in the same change as the behaviour; keep skill links to `DETAILS.md` valid.
- **Screenshots**: `screenshots/` next to the README, taken in game (car / map viewer or game page), 16:9 jpg, 1280-1536 px wide,
  no debug panels; retake when the look changes (rally: `scripts/rally/screenshots.mjs`, spots in rally `DETAILS.md`).

## Project map

- `README.md` / `DETAILS.md` - portal; `THIRD-PARTY.md` - every third-party source + licence status (keep current)
- `src/site.config.ts` - allowed hosts (domain lock), owner, portal tagline
- Portal: `src/portal/STYLEGUIDE.md` (home page look: tokens, type, covers; read before portal UI work); each game's `game.json` brings `accent` / `onAccent` and a `wordmark.svg`
- Games live in `src/games/<id>/`, registered only by `game.json` (auto-discovered). Default engine: three.js.
- Rally: `STYLEGUIDE.md` (UI look: tokens, type, components; read before UI work), `DETAILS.md` (architecture, URLs, keys, menus, roadmap), `PHYSICS.md` (model, tuning, tyres, suspension), `TASKS.md`
  (open work, local)
- Rally maps: `maps/<id>/` = `info.ts` (menus, credits), `map.ts` (the world), `stages.ts` (its stages), baked data, README; local-only DETAILS (every source) +
  `TODO.md`; `maps/shared/` = format + helpers
- Rally road engine v2 (`world/v2/`, maps with `MapDef.network`, so far `jackie`): road graph from
  `scripts/realmap/network.py`, templates, junctions, structures, walls, terrain conform; rally `DETAILS.md` "Road engine v2"
  The street space's heights are baked (`maps/jackie/street-space-heights.bin`): after a change to the street space, network or ground
  there, `JACKIE_BAKE=1 npx rstest run tests/rally/jackie-street-space-bake.test.ts` writes it again (the test fails until then).
  Past 30 m from the stage road (`STAGE_NEAR`) the network is drawn with less precision; barriers are copies of one model
  each (rally `DETAILS.md` "Detail by distance", "Barrier pieces").
  Its height grids are in `maps/jackie/ground.bin` (compressed int16, `scripts/realmap/ground_bin.py pack|unpack`), data.json keeps their boxes.
- Rally cars: `cars/<car>/` = `<car>.ts`, README, local-only DETAILS (build notes + sources); `cars/shared/` = code for every car
- 3, 2, 1 Kabooom (`src/games/kaboom/`): `STYLEGUIDE.md` (UI look: tokens, type, components; read before UI work), `DETAILS.md` (rules, bots, architecture, performance, contract in `sim/types.ts`), `TASKS.md` (open work, local)
- Hole Island: `src/games/hole/STYLEGUIDE.md` (UI look: tokens, type, components; read before UI work), `DETAILS.md` (rules, levels, tiers, catalog, generator, debug, architecture), `TASKS.md`,
  `TOY-STORE.md`, `ANIMAL-ISLAND.md`, `CONSTRUCTION-SITE.md` (map design, roster, open tasks)
- `sources/cars/<car>/`, `sources/maps/<map>/` - files the user shared, git-ignored, never served. Models / data / licence files
  get a row in that folder's `DETAILS.md`; reference photos only in the local `NOTES.md`.
- `scripts/ci-affected.mjs` - which integration tests CI runs for a change (`testing` skill)
- `scripts/car-model/`: `scan-mesh.py` (run on every new model after the licence gate: split / panel edges / blob),
  `assemble-kit.py` (model kit on a sprue -> one body STL), `segment-stl.py` (labels body parts: seeds, regions, boxes, tubes),
  `stl-to-glb.mjs` (STL -> game GLB with livery-atlas UVs), `stl-wheel-extract.py` + `wheel-stl-to-glb.mjs` (a print model's own
  rim; `stl-flatten-cap.py` flattens an emblem on its centre cap; `clipR` cuts the spokes on an exact circle and sinks their tips under the lip; `--two-sided` / `--bridge` close a one-sided rim barrel; `glb-wheel-straighten.py` re-centres a wheel GLB rim lip that sits off the axle; `glb-wheel-unshear.py` straightens a wheel GLB whose lip leans against the axle, the Bimmer GT2 BBS wheel's wobble), `chart-probe.py` (atlas chart per triangle, livery debugging), `bake-lamp-sheet.py` (a GLB's own lamp textures -> lamp
  sheet), `glb-meshopt.mjs` (the build's GLB compression), `side-profile.mjs` (boxy profile from a GLB: fallback body + street cars), `door-plate.py` (rally door-plate position from a GLB: window line + mirror), `cockpit.py` (seat, steering wheel and roof of a GLB's cockpit for `model.cockpit`: where the crew sits);
  the GLB import steps (`glb-to-parts-stl.py`, `glb-orient.py`, `glb-src-parts.py` ...) are in the `rally-car-import` skill; the street-car
  and truck bakes (`street-pack-extract.py`, `bake-street-textures.py`, `bake-street-cars.mjs`, `bake-fire-trucks.mjs`, `bake-trucks.mjs`) are in rally `DETAILS.md`
- `scripts/asphalt/`: `bake.mjs` + `gen.js` (the baked road asphalt tiles, `src/games/rally/engine/asphalt/`; `DETAILS.md` -> Road textures)
- `scripts/portal/wordmarks.py`: a title in a font -> white outlined `wordmark.svg` (portal header and the game covers; usage in its header);
  `og-image.mjs`: retakes the portal's 1200x630 link preview `public/og-image.jpg` (dev server running)
- `scripts/rally/screenshots.mjs` + `screenshots.json`: retakes every rally README / map / cover picture and the link preview from a stage, car, spot, season and hour (dev server running; table in rally `DETAILS.md` -> Screenshots)
- `scripts/rally/verify.mjs` + `verify-spots.json`: the same views as proof of a change (before | after sheet, console errors, draw calls, triangles); add a spot for a feature worth re-checking
- `scripts/rally/night-sky-data.py`: the rally night sky data (`engine/night-sky/`: `stars.bin`, `moon.webp`, `milky-way.webp`) from the Yale Bright Star Catalogue and the NASA SVS Moon Kit and Deep Star Maps (usage in its header)
- `scripts/ground/bake.py`: the rally terrain tiles (`engine/ground/*.webp`) from Poly Haven scans (ids and tuning in the script)
- `scripts/facades/bake.py`: the wall and roof tiles of the rally buildings (`engine/facades/*.webp`) from Poly Haven scans (ids and tuning in the script)
- `scripts/kaboom/bake-hdri.py`: the small environment-light HDRIs of the Kaboom levels (`src/games/kaboom/assets/hdri/<level>.hdr`) from Poly Haven 1k HDRIs (ids in the script);
  `bake-textures.py`: their detail tiles (`assets/textures/<level>.webp`) from Poly Haven 1k scans (ids in the script)
- `scripts/people/`: `extract-base.py` (a base body GLB -> json with the face uv), `skin-map.py` (paints the face onto the skin map), `bake-base.mjs`
  (simplifies, packs both bodies into `engine/people-base.data.ts`; run order in its header)
- `scripts/props/bake-straw.py` - the rally hay bales' straw tile (`engine/props/straw.webp`) from the CC BY "Hay bales" scan (`sources/rally/hay-bales/`)
- `scripts/props/bake-piles.py` - the sand / crushed-stone heap tiles (`engine/props/pile-*.webp`, `maps/shared/piles.ts`) from CC0 Poly Haven scans (`sources/rally/polyhaven/`)
- `scripts/props/bake-simready.py` - the rally SimReady props, one group per run (`service` / `park` / `yard` / `village` / `forest`, `assets/builders/simready-<group>.data.ts`: tool chest, tyre rack, jack, park kit + power pole, yard props, village street furniture, forest-floor debris with its own texture atlas `engine/props/simready-forest.*.webp`) from CC BY NVIDIA SimReady Assets (`sources/rally/simready/`) and CC0 Poly Haven glTF models (`sources/rally/polyhaven/`; run with Blender: `blender -b --python ... -- sources/rally/simready`)
- `scripts/rocks/bake-rocks.mjs` - the rally boulders and small rocks (`assets/builders/rock-models.data.ts`, `engine/props/rocks.*.webp`) from the CC0 Poly Haven "Rock Moss Set 01" (`sources/rally/rocks/`);
  `bake-cut-face.py`: the road-cut rock face tile (`engine/props/cut-face.*.webp`, `RoadDef.rockCuts`) from the CC0 Poly Haven "Cliff Side" scan
- `scripts/trees/bake-tree-packs.py` - the rally pack trees and shrubs (`assets/builders/tree-packs.data.ts`, `tree-packs/*`: `pack_pine` / `_oak` / `_fir` / `_birch` / `_maple` / `_elm` / `_willow` / `_lilac` / `_bush`, season leaves, far billboards) from seven CC BY packs by LOLIPOP and two by Jagobo (`sources/rally/trees-v3.5/`)
- `scripts/trees/bake-bark.py` - the rally trees' scanned bark tiles and their normal tiles (`trees/bark/*.webp`) from CC0 Poly Haven bark scans + normal maps (`sources/rally/bark/`); prints `BARK_GAIN` for trees/materials.ts
- `scripts/trees/bake-leaves.py` - the generated trees' photo leaf atlases (`trees/leaves/<style>.webp` + `-n.webp`, outlines in `trees/leaf-photos.data.ts`) from the leaf cluster textures of the CC BY LOLIPOP packs (`sources/rally/trees-v3.5/`; sprays per style in its `STYLES`)
- `scripts/trees/dim-leaf-stems.py` - run after `bake-leaves.py`: dims the pale pack stems of the ovate / round / palmate leaf atlases (idempotent), so they do not glow in the leaf colour next to the dark wood
- `scripts/data/data-bin.mjs` - moves the packed meshes of a baked `*.data.ts` into `<name>.data.bin` next to it (every mesh baker runs it last; read by `src/shared/data-bin.ts`)
- `scripts/particles/bake-dust.py` - the rally dust puff atlas (`engine/particles/dust.webp`) from Kenney's CC0 Particle Pack (`sources/rally/kenney/`)
- `scripts/plants/bake-plants.mjs` - the rally grass / weed / reed card atlases (`engine/plants/*.webp` + `plant-atlas.data.ts`) from CC0 Poly Haven plant
  models and CC BY Sketchfab reed / cattail models (`sources/rally/plants/`; `--sheets reeds` rebakes one sheet): `layout.ts` places the clumps (seeded), headless Chromium renders, `pack.py` packs and measures
- `scripts/plants/bake-seasons.py` - the rally reed / weed season sheets (`engine/plants/reeds-autumn.webp`, `reeds-winter.webp`, `weeds-rust.webp` + `season-sheets.data.ts`) recoloured per texel from `reeds.webp` / `weeds.webp`: `python3 -I scripts/plants/bake-seasons.py`
- `scripts/crops/bake-crops.py` - the CC BY wheat / corn models (`sources/maps/ajvatovci/`) -> rally `crop-models.data.ts`
- `scripts/realmap/`: `bake.py` (OSM roads, land cover, elevation, buildings -> `maps/<id>/data.json`), `overpass.py`,
  `buildings.py` (+ the NYC footprints a v2 map's bake lacks: `network.py --city-buildings`), `msroads.py` (Microsoft road detections), `horizon.py` (`horizon.json`), `extend.py` (terrain + water ring around a baked map), `plaza_islands.py` (city junction
  `junction.json`), `park_block.py` (a city park's lawn, paths, fountain), `nyc_lanes.py` (NYC DOT protected bike lanes), `street_space.py` (NYC planimetric roadbed, sidewalks and medians beside a stage road, paved under the v2 streets), `trace_route.py` (road parts OSM lacks, from a route screenshot), `dem_stream.py` (a stream OSM lacks, from
  the DEM), `nyc_pull.py` (NYC open data for the Jackie maps: the end box and the west corridor), `east.py` (grows a baked map east with the full bake's roads / land cover / terrain), `west.py` (grows it west: streets,
  buildings, land cover), `regrid.py` (re-samples a baked map's heightmap grids from its DEM). Jackie v1 (its street model, parkway shift / width and the like, one-off scripts retired 2026-11) is removed; Jackie
  measures the same from the NYC data in `network_survey.py`. `lidar_bank.py` (`falls.json`: the parkway's cross slope / bank in the bends from the 3DEP lidar ground, both carriageways; `NetworkDef.falls`). `dem_heightmap.py` (re-bakes only the heightmap from a local DEM, GLO-30 on Vodno), `culverts.py` (`culverts.json`: culverts where the DEM's drainage crosses the stage road), `rivers.py` (the "rivers" list in `horizon.json`, run after `horizon.py`), `leaf_type.py` (woods -> pine / mixed / broadleaf
  from a winter + summer Sentinel-2 scene, run after `bake.py`), `canopy.py` (`canopy.json`: canopy share / stand height grids and the
  real trees from the Meta / WRI canopy height map, run after `leaf_type.py`; config `ndviFill` closes its gaps from the summer Sentinel-2 scene, `--fill-only` re-applies just that), `lidar_canopy.py` (v2 maps: `canopy.json` trees and heights from the survey lidar along the stage, woods / verge land cover; config `lidarCanopy`), `road_survey.py` (a surveyed gravel stage's `road-survey.json`: height, falls, width, canopy, low spots per metre from a lidar road survey CSV, with `crown` also the tilt and crown fitted to the lidar ground, with `brush` the brush beside the road per 10 m; config `roadSurvey`), `features.py` (config `osm.features`: park furniture,
  barriers, single trees, signs and fence / wall / guard-rail lines -> `data.json` "features"; runs inside `bake.py` or alone),
  satellite check: `satellite.py` (aerial photo of a box on the game's grid, git-ignored, never committed), `topdown.mjs`
  (top-down pictures of the stage from the map viewer, dev server running), `overlay.py` (the two side by side + blended)

## Skills - read before these tasks (`.claude/skills/<name>/SKILL.md`)

- `new-minigame` - add a game to the portal
- `hole-content` - Hole Island item or map
- `rally-maps` - create / edit rally maps, map viewer (bridges / underpasses: its own section)
- `rally-content` - rally assets and cars (procedural builders, LODs, liveries)
- `rally-car-import` - import a 3D car model (LICENCE GATE first; every car gets its boxy `profile.ts`, step 6c; worked
  examples `cars/skoda-rally/`, `cars/bimmer-m3/`)
- `rally-livery` - paint / debug a car livery (worked example `cars/bimmer-m3/`)
- `rally-physics-tuning` - handling changes + regression / autopilot tests
- `testing` - add / move / run tests: `tests/` vs `integration-tests/<game>/`, scripts, the CI jobs
- `source-files` - user shares models / photos / data / links: copy to `sources/`, document in DETAILS

## Conventions

- **Realism first** (rally above all): the aim is a world that looks real up close, not a cheap stand-in. Good models, then fewer
  triangles: simplify a supplied model only where nothing visible is lost, keep its own textures, lamps and grille (no re-colouring,
  no invented parts), and compare close-ups of the front, lamps, grille and wheels with the source before calling it done. If a
  simplification costs quality, undo it; measure the cost on the reference devices.
- Determinism: procedural content uses `src/shared/rng.ts` / `noise.ts` with explicit seeds.
- Rendering: never clone geometry / materials per instance; asset library + InstancedMesh.
- Physics (`src/games/rally/physics`, `world/` logic) stays DOM-free so tests run in node.
- Tool pages mirror their state in the URL (`src/shared/url-state.ts`).
- Testing in the browser pane: add `mute=1` to game URLs (`isMutedByUrl()`, every audio class honours it); leave it off only for
  sound fixes (low volume).
- Rally maps vs stages: a MAP is the world (`maps/<id>/map.ts`), a STAGE is the event on it (route direction, start / finish,
  closures; `stages.ts`). Players only see stages; times, URLs and cards are keyed by stage id. Never rename a released stage id.
- Rally release flags (`src/games/rally/release.ts`): `CARS_LIST` / `STAGES_LIST` list every car / stage; a new one gets `hideInProd: true` (dev only) first, remove it to ship (same flag as `GAME_LIST` and `game.json`, `src/shared/release.ts`).
- Game `version` (`game.json`, `0.x.y`, minor = feature, patch = fix): bump only when the user says we are making a build.
- Rally times versions (`game/stage.ts`): bump `STAGE_TIMES_VERSIONS[stage]` when a stage's road / layout / length / surfaces change (a map
  change that moves its road bumps every stage on that map), `CAR_TIMES_VERSIONS[car]`
  when that car's handling changes, every car for a shared physics change (livery / model fixes never); a new car / map adds its
  entry (a test checks). Old times stay, listed below the new ones. Only changes shipped to prod count: bump when the user says
  we are making a build; until then leave the numbers and say in the PR which cars / maps changed.
  **Cars / stages with `hideInProd` in `CARS_LIST` / `STAGES_LIST` stay at 1 and are never bumped** (unreleased: no official times yet);
  bumps start once the flag is removed (a test checks).
- Hole Island: scoring changes (points, tiers, bonus, times, map content) bump that map's `MAP_SCORING_VERSIONS` entry
  (`game/scores.ts`; `sim/` changes = every map).

## Parallel sessions and git

- Several sessions share this folder. Parallel work that edits files goes in its own worktree (`.claude/worktrees/<name>`);
  never switch the main folder's branch (other sessions are on it).
- Stage, commit or push only when the user asks in that turn. "Push" means push (CI verifies), not a command to hand over.
  On a shared PR branch: `git fetch` and rebase onto the remote tip first; never force-push without `--force-with-lease`.
- "Now" / "here" = inline in this session, not a background agent or scheduled task. A scheduled-task brief states the
  absolute local date and time, the git policy, the docs to read first and a report-back step.
- Stop what you started when done (dev / static servers, headless Chrome) by your own PIDs, never by name or pattern:
  other projects run node too.
- The orchestrator (the session doing the work) runs the agents in `.claude/agents/` before reporting work done:
  `pre-report-check`, briefed with the user's exact words, the files it changed and the dev server URL; after a visual fix,
  `visual-verify` on every camera link the user sent and the mirrored case (rear lamps, the other bridge end); a rally view is
  also a `verify:rally` spot (before | after against main).
- A small ask gets a small diff; name a bigger fix in one sentence instead of doing it.

## Pull requests and commits

- **PR description: short.** One or two plain sentences on what changes for the player, then a few bullets, then which times /
  scoring versions changed. No tables, file-by-file "How", test logs or investigation story (the diff and the thread have it).
- No "Requested by ..." line and no links to claude.ai project threads or sessions (public repo, private links).
- Commit messages: one short subject, a few bullets when several things changed; no `Claude-Session:` trailer.

## Docs

- Rsbuild https://rsbuild.rs/llms.txt · Rspack https://rspack.rs/llms.txt · Rstest https://rstest.rs/llms.txt ·
  Rslint https://rslint.rs/llms.txt
