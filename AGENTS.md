# AGENTS.md

## Commands

- `npm run dev` - dev server (http://localhost:3000)
- `npm run dev:noreload` - same without HMR (file edits by other sessions / tools never reload the page): debugging, benchmarks,
  stage-card bakes, the CI smoke test. Reload by hand. Browser pane: `portal-dev-noreload`.
- `npm run build` - production build, one self-contained `dist/games/<id>/` per game (`DETAILS.md` -> Deploying);
  `npm run build -- --environment <id>` rebuilds one game (`portal` = portal files only)
- `npm run build:test` - same, but the TEST cars / maps (`release.ts`) ship too (the Pages workflow's default)
- `npm run preview` - preview the build
- `npm run test:changed` - the quick tests that reach what this branch changed (`-- HEAD` = uncommitted only): use while working
- `npm run test:fast` - every quick test (`-- tests/rally` for one folder)
- `npm run test` (rstest, `tests/` only; per game: `test:rally` / `test:hole` / `test:kaboom` / `test:click-click-connect`) · `npm run test:integration` (slow playtests in `integration-tests/<game>/`) · `npm run test:watch` · `npm run lint` (rslint) · `npm run format` (Prettier)
- `npm run test:smoke -- --base http://localhost:<port>` - headless Chrome loads a rally stage + map / car viewer, fails on any console / WebGL error (`testing` skill)
- `node scripts/rally/car-closeups.mjs --car <id>` - 26 close-ups round a car, both sides: before a picture of a new or changed body goes out
- `node scripts/rally/lamp-sheet.mjs --car <id>` - every lamp state of a car, off / lit / braking / reversing, each with a close-up of the lamp (no `--car` = all cars): after any change to a car's model or lamps
- `npm run check` - type check (`src`, `tests/`, `integration-tests/`; the build does not), lint and Prettier check: what the CI `shared` job gates on (side by side, a repeat run is cached; `-- types` = one part)
- `npm run verify:rally -- --spot <id> [--vs <url of main's dev server>]` - evidence for a visual rally change: the spot's picture, console errors, frame cost and graphics memory, before | after (`--phone` = as a phone draws it; `--list` shows the spots; rally `DETAILS.md` -> Screenshots).
  Any view while working: `-- --view "stage=vodno&spawn=1100"` (a play link works too). The stage stays loaded between calls: use this, not a
  script of your own; `node scripts/rally/browser.mjs close` when done
- `node scripts/rally/map.mjs check|plan|near|pin|rank|outline --stage <id>` - placed things, from the data alone (seconds): badly placed ones, a
  top-down drawing, what stands at a distance, what is under a pin on a picture, which buildings the driver sees most and how
  well they fit the laser scan (about a minute); `tour.mjs` / `photo.mjs` take street and
  photo-matched pictures (rally `DETAILS.md` "Map tools")

## Checking a change

- While working: `npm run test:changed`; it names the slow tests it leaves to CI, run one by name if it covers your change.
  `npm run check` before a push.
- In a cloud container (`CLAUDE_CODE_REMOTE=true`): leave the full `test:rally`, the integration playtests and the smoke test
  to CI on the draft PR, and say so in the report. Run one here only to reproduce a CI failure, or when it tests the thing you
  changed (physics: that stage's playtest).
- `.claude/settings.json` formats each edited file with Prettier. Cloud threads in a claude.ai project run no repo hooks:
  there, `npx prettier --write --cache <files you changed>` before committing.

## Order of work - show it when it is ready to review, never wait

Build, `npm run test:changed`, **send the user the picture**, `npm run check`, push (CI runs every test). README pictures, docs and
`pre-report-check` come after the picture, while CI runs. Never stop for an answer: say what comes next and go on, feedback goes
into the next push. What needs the user's OK first (a licence, a version bump, a merge, the route of a new map) still does.

- A fix or a small visual change: one before / after.
- A new car, a new stretch of map, a redesign (hours): at the start the references and a short list of what it will match, one
  picture when the whole first stands (before the details), then the final views.
- Nothing to see (physics, tests, scripts, docs, refactor): no pictures.
- None at the steps in between. Look at your own first: the spot close up, its mirrored side, day and night for a lamp.
- A car: before its first picture, and after changing its body, a clean round of the close-up check (`rally-car-import` skill, step 7).
- When a later push changes what a sent picture shows, replace that file: old pictures get commented on again.

## Public repo and licences - read before adding anything

**Public, source-available repo** (educational three.js project, not commercial): treat every committed file as published.

- **Licences:** code, procedural assets, docs, screenshots = [PolyForm Noncommercial 1.0.0](LICENSE). Baked real-map data
  (`maps/<id>/` `data.json`, `route.json`, `horizon.json`, `network.json`, `junction*.json`, `park-*.json`, `markings.json`, `canopy.json`, `culverts.json`, `buildings.csv`, `preview/<stage>.json` + `<stage>-<season>.jpg`, `scape/`)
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

- README: aim for 60 lines, 120 at most (`tests/readme-length.test.ts`); a `DETAILS.md` is condensed, not appended to: rally's (the core reference) is capped at 1,400 lines / 180 KB, the others at 800 lines / 90 KB (`tests/details-length.test.ts`).
- Say each fact once and link to it; name the code (file, function, setting) instead of retelling it.
- Keep: what it is, how to use it, how it is wired, rules that must not break, the reason for a non-obvious decision (one sentence).
- Leave out: history ("was X", rounds, dates - git has it), trial-and-error, bench logs, numbers that rot, trivia, what code /
  tests already state.
- Bullets and tables, lead with the point, 1-2 lines per bullet. When you touch a doc, trim stale or repeated text.
- Open work = short checkboxes in `TASKS.md` / `TODO.md` (local, git-ignored); when done, delete it and document only what changed how things work.
- Update docs (README / DETAILS / skill) in the same change as the behaviour; keep skill links to `DETAILS.md` valid.
- **Screenshots**: `screenshots/` next to the README, taken in game (car / map viewer or game page), 16:9 jpg, 1280-1536 px wide,
  no debug panels; retake when the look changes (rally: `scripts/rally/screenshots.mjs`, spots in rally `DETAILS.md`; hole: `scripts/hole/screenshots.mjs`).

## Project map

- `README.md` / `DETAILS.md` - portal; `THIRD-PARTY.md` - every third-party source + licence status (keep current)
- `src/site.config.ts` - allowed hosts (domain lock), owner, portal tagline
- Portal: `src/portal/STYLEGUIDE.md` (home page look: tokens, type, covers; read before portal UI work); each game's `game.json` brings `accent` / `onAccent` and a `wordmark.svg`
- Games live in `src/games/<id>/`, registered only by `game.json` (auto-discovered). Default engine: three.js.
- Rally: `STYLEGUIDE.md` (UI look: tokens, type, components; read before UI work), `DETAILS.md` (architecture, URLs, keys, menus, roadmap), `PHYSICS.md` (model, tuning, tyres, suspension), `TASKS.md`
  (open work, local)
- Rally maps: `maps/<id>/` = `info.ts` (menus, credits), `map.ts` (the world), `stages.ts` (its stages), baked data, README; local-only DETAILS (every source) +
  `TODO.md`; `maps/shared/` = format + helpers
- Rally road engine v2 (`world/v2/`, maps with `MapDef.network`: `jackie`, `vodno`, `ajvatovci`, `petralica`, one junction of `galichica`): road graph from
  `scripts/realmap/network.py`, templates, junctions, structures, walls, terrain conform; rally `DETAILS.md` "Road engine v2"
  The street space's heights are baked (`maps/jackie/street-space-heights.bin`): after a change to the street space, network or ground
  there, `JACKIE_BAKE=1 npx rstest run tests/rally/jackie-street-space-bake.test.ts` writes it again (the test fails until then).
  Past 30 m from the stage road (`STAGE_NEAR`) the network is drawn with less precision; barriers are copies of one model
  each (rally `DETAILS.md` "Detail by distance", "Barrier pieces").
  Its height grids are in `maps/jackie/ground.bin` (compressed int16, `scripts/realmap/ground_bin.py pack|unpack`), data.json keeps their boxes.
- Rally cars: `cars/<car>/` = `<car>.ts`, README, local-only DETAILS (build notes + sources); `cars/shared/` = code for every car
- 3, 2, 1 Kabooom (`src/games/kaboom/`): `STYLEGUIDE.md` (UI look: tokens, type, components; read before UI work), `DETAILS.md` (rules, bots, architecture, performance, contract in `sim/types.ts`), `TASKS.md` (open work, local)
- Click Click Connect (`src/games/click-click-connect/`): `STYLEGUIDE.md` (UI look: tokens, type, components; read before UI work), `DETAILS.md` (rules, architecture); its cards are rendered from our own animal models (`scripts/click-click-connect/bake-cards.py`) and the rally cars (`bake-cars.mjs`)
- Hole Island: `src/games/hole/STYLEGUIDE.md` (UI look: tokens, type, components; read before UI work), `DETAILS.md` (rules, levels, tiers, catalog, generator, debug, architecture), `TASKS.md`,
  `TOY-STORE.md`, `ANIMAL-ISLAND.md`, `CONSTRUCTION-SITE.md` (map design, roster, open tasks)
- `sources/cars/<car>/`, `sources/maps/<map>/` - files the user shared, git-ignored, never served. Models / data / licence files
  get a row in that folder's `DETAILS.md`; reference photos only in the local `NOTES.md`.
- `scripts/ci-affected.mjs` - which integration tests CI runs for a change, `scripts/ci-shards.mjs` - how CI splits the slow suites into balanced shards (`testing` skill); `scripts/pr-hygiene.mjs` - the PR description / commit message check (`pr-hygiene` workflow)
- `scripts/<dir>/`: bake and tool scripts; the header of each says what it does, its inputs and how to run it. Directories: `car-model` (GLB / STL car import: scan,
  segment, convert, rims, boxy profile, cockpit, lamp sheets, `car-model/<car>/` = one car's own steps (the code-built race cabin in `bimmer-gt2/`, also used by the Subaru 22B, whose own bumper, vents and lamps are in `subie-22b/`, the Lancer's lamps and added parts in `lancer-evo-6/`, the Yugo's and the Abarth's rally kits in `yugo-rally/`, `abarth-500/`); the steps are in the `rally-car-import` skill, the street-car and truck bakes in rally `DETAILS.md`),
  `asphalt`, `crew` (the race suit and helmet of the crew in the cars), `ground`, `facades` (tiles baked from Poly Haven scans), `kaboom` (HDRIs, textures), `people`, `props` (straw, piles, SimReady props), `rocks`, `trees` (pack trees, bark, leaves),
  `particles`, `plants`, `crops`, `rally/night-sky-data.py`, `rally/sky-targets.py` + `rally/sky-check.mjs` (real clear-sky colour targets from CC0 HDRIs, numbers only; the atmosphere against them), `portal` (wordmarks, link preview), `data/data-bin.mjs` (moves a baked `*.data.ts`'s packed meshes into `<name>.data.bin`; every mesh baker runs it last),
  `realmap` (the real-map bake: OSM, elevation, buildings, lidar, canopy, road network, satellite check). Baked models and textures from third-party scans get their licence row (see above).
- `scripts/hole/screenshots.mjs` + `screenshots.json`: retakes every Hole Island README / menu / cover picture from a map and hole spot (dev server running)
- `scripts/hole/measure.mjs`: draw calls and triangles at each map's start spot; `scripts/hole/models/bake.py`: bakes our Blender-built item models
- `scripts/click-click-connect/`: `bake-cards.py` (the card animals, Blender), `bake-cars.mjs` (the car cards, from the rally car viewer), `table.py` (the felt tiles), `screenshots.mjs` (cover and README pictures, dev server running)
- `scripts/rally/screenshots.mjs` + `screenshots.json`: retakes every rally README / map / car / cover picture and the link preview from a stage, car, spot, season and hour (dev server running; rally `DETAILS.md` -> Screenshots)
- `scripts/rally/scapes.mjs` + `scape-pack.py`: bake the stage round the car on Select car (rally `DETAILS.md` "Stage scape"); again when a stage's start changes
- `scripts/rally/car-silhouettes.mjs`: bakes the side silhouettes on the All cars tiles from the car models (a new car, a changed body)
- `scripts/rally/verify.mjs` + `verify-spots.json`: the same views as proof of a change (before | after sheet, console errors, draw calls, triangles); add a spot for a feature worth re-checking

## Skills - read before these tasks (`.claude/skills/<name>/SKILL.md`)

- `new-minigame` - add a game to the portal
- `hole-content` - Hole Island item or map
- `rally-maps` - create / edit rally maps, map viewer (bridges / underpasses and joins / paving on country roads: their own
  sections; real-data baking and city maps: `real-world-maps.md`)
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
- Rally times versions: **ask Deni before bumping any**, and only when a change affects times on a released stage / car
  (graphics / visual PRs never ask or mention versions). What counts as a change and who bumps: the comment above
  `STAGE_TIMES_VERSIONS` in `game/stage.ts` (the one place for this rule).
- Hole Island: scoring changes (points, tiers, bonus, times, map content) bump that map's `MAP_SCORING_VERSIONS` entry
  (`game/scores.ts`; `sim/` changes = every map).

## Parallel sessions and git

- Several sessions share this folder. Parallel work that edits files goes in its own worktree (`.claude/worktrees/<name>`);
  never switch the main folder's branch (other sessions are on it).
- Default: commit, push and open a draft PR (CI verifies). When the user asks for no commits (research, "keep local"), keep
  the work local until they say push. On a shared PR branch: `git fetch` and rebase onto the remote tip first; never
  force-push without `--force-with-lease`.
- "Now" / "here" = inline in this session, not a background agent or scheduled task. A scheduled-task brief states the
  absolute local date and time, the git policy, the docs to read first and a report-back step.
- Stop what you started when done (dev / static servers, headless Chrome) by your own PIDs, never by name or pattern:
  other projects run node too.
- The orchestrator (the session doing the work) runs the agents in `.claude/agents/` before calling work done:
  `pre-report-check` (after the review picture), briefed with the user's exact words, the files it changed and the dev server URL;
  after a visual fix, before its picture goes out, `visual-verify` on every camera link the user sent and the mirrored case
  (rear lamps, the other bridge end); a rally view is also a `verify:rally` spot (before | after against main).
- A small ask gets a small diff; name a bigger fix in one sentence instead of doing it.

## Pull requests and commits

- **PR description: short.** One or two plain sentences on what changes for the player, then a few bullets, then which times /
  scoring versions changed. No tables, file-by-file "How", test logs or investigation story (the diff and the thread have it).
- No "Requested by ..." line and no links to claude.ai project threads or sessions (public repo, private links).
- Commit messages: one short subject, a few bullets when several things changed; no `Claude-Session:` trailer.
- CI rejects a PR description or commit with a project / session link, the "Requested by" line or a `Claude-Session:` trailer (`scripts/pr-hygiene.mjs`, workflow `pr-hygiene`).

## Docs

- Rsbuild https://rsbuild.rs/llms.txt · Rspack https://rspack.rs/llms.txt · Rstest https://rstest.rs/llms.txt ·
  Rslint https://rslint.rs/llms.txt
