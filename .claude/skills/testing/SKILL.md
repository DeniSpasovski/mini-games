---
name: testing
description: Where a test goes (tests/ vs integration-tests/<game>), which npm script runs it and how the GitHub Actions jobs map to them. Use when adding, moving or running tests, or editing .github/workflows/ci.yml.
---

# Testing layout

Regular tests (`tests/`) are unit and content checks, integration tests are slow playtests. A few regular files are slow too
(rally's whole folder takes about 11 minutes on 4 cores); those are listed in `scripts/ci-shard-weights.json`. The two
commands for while you work skip them, CI runs them all:

- `npm run test:changed`: the quick tests that import a file this branch changed, the shared repo checks, and every test
  file you changed. A changed file that no test imports (model, picture, doc) runs that game's tests that read files. It prints the slow ones it left out. `-- HEAD` = uncommitted changes only.
- `npm run test:fast`: every quick test (`-- tests/<game>` for one folder).

| Kind                                                       | Folder                       | Script                             |
| ---------------------------------------------------------- | ---------------------------- | ---------------------------------- |
| Unit / data / content checks for rally                     | `tests/rally/`               | `npm run test:rally`               |
| Unit / data / content checks for hole                      | `tests/hole/`                | `npm run test:hole`                |
| Unit / data / content checks for kaboom                    | `tests/kaboom/`              | `npm run test:kaboom`              |
| Unit checks for click click connect                        | `tests/click-click-connect/` | `npm run test:click-click-connect` |
| Portal / shared (analytics, consent, dom, site config ...) | `tests/*.test.ts`            | `npm run test:shared`              |
| Rally playtests                                            | `integration-tests/rally/`   | `npm run test:integration:rally`   |
| Hole playtests                                             | `integration-tests/hole/`    | `npm run test:integration:hole`    |
| Kaboom bot playtests                                       | `integration-tests/kaboom/`  | `npm run test:integration:kaboom`  |
| Browser smoke (each game's pages, console + WebGL)         | `scripts/smoke.mjs`          | `npm run test:smoke`               |

`npm run test` = every regular test (no integration); `npm run test:integration` = every playtest.

## Which folder?

Decide by what the test does, not only how long it takes. It is an **integration test** when it plays the game
end to end: a full stage with the autopilot, a car x tyre x set-up matrix, a bot playing a whole map, movers simulated
over time. It is a **regular test** when it checks one unit, a data table, a generator's output or a map's content.
Rough guide: over ~10 s for one file after the suite is warm, or minutes of simulated play, goes to `integration-tests/<game>/`.
Split a mixed file: keep the quick checks in `tests/`, move the playtest into its own file. Shared helpers (`handling-harness.ts`)
stay next to the tests that use them. A new game gets its own `tests/<id>/`, `integration-tests/<id>/` and CI jobs.

## CI (`.github/workflows/ci.yml`)

Runs on pull requests and on pushes to `main`; `changes` picks the integration tests, the other jobs run in parallel: rally tests, rally integration tests, hole tests, kaboom tests, click click connect tests, kaboom integration tests,
hole integration tests, a shared job (`npm run typecheck` for `src`, `tests/` and `integration-tests/`, lint, Prettier check, `test:shared`; locally `npm run check`) and the browser smoke test (dev server + headless
Chrome on the SwiftShader GPU). A new script or folder needs a CI step in the same change, otherwise it silently never runs.

**Shards**: the slow jobs are matrix jobs (rally tests 2 shards, rally integration 3, smoke 3 parts: stage drive, map viewer, the rest), so a run
takes the longest slice. `scripts/ci-shards.mjs <i>/<n> <folder or files>` prints one shard's test files, balanced by the seconds in
`scripts/ci-shard-weights.json` (a file it does not list counts 5 s, and still runs in exactly one shard; `tests/ci-shards.test.ts` checks
that). A new slow test file: refresh the weights (steps in the script header), which also takes it out of `test:changed` and `test:fast`. Locally `npm run test:rally` still runs everything.

**Browser smoke** (`npm run test:smoke`, against `npm run dev:noreload`: HMR reloads from other sessions cause false failures;
`--base <url>`, `--stage`, `--car`, `--games rally,hole`, `--renderer webgl|webgpu`, `--dist dist` for a build): drives a rally stage on autopilot, then loads
the rally, Hole Island, Kaboom and Click Click Connect play / tool pages in a fresh profile, and fails on any console error, exception, WebGL error
or failed same-origin request. `--profile <dir>` (or `SMOKE_PROFILE`) reuses a profile folder. Run it before calling rendering,
shader, loading or viewer work done. CI runs only the affected games' pages and skips it when none is affected (`smoke`
output of `scripts/ci-affected.mjs`).

Integration jobs are selective: `scripts/ci-affected.mjs` (job `changes`) runs only the test files whose import closure contains a
changed file (relative imports and `new URL()` workers, incl. imported assets such as `*.webp` and `*.data.ts`); a game with
none is skipped. Package / test / ts config, workflows or that script run all; pushes to `main` run all; docs run none.
The rally look tests (`look-<map>`: a released map's road group, ground and scatter against the fingerprints in
`integration-tests/rally/look/`; `LOOK_UPDATE=1` rewrites them when a look change is wanted, on the Node major CI
uses) and `road-geometry` (every network map's drawn road: holes, NaN, budgets) run for any change in their closure.
Rally drive tests (those reaching `World`: `stage-<map>`, `car-matrix`, `tyres`, `gearing`, `replay`) ignore scenery: they run only
for physics / autopilot, a car folder, shared road / terrain code, the harness or the road files of a map they import (lists with
reasons in the script header). On a PR they drive one car per drive type (`REPRESENTATIVE_CARS`: Fabia, Zastava, M3 GT2) plus the
changed cars (`rally_cars` -> `RALLY_CARS`); physics / autopilot = every car. The `car-matrix` worst-tyre hills run only for the
changed cars (every map) and map roads (representative cars): `rally_hill_cars` / `rally_hill_maps` -> `RALLY_HILL_*`. Pushes to
`main` and local runs drive every car everywhere. A playtest file per map lets the maps run side by side (rstest runs files in parallel). Run the matching script before pushing; after touching physics or a map also
run `npm run test:integration:rally`.

Repo-rule tests in `tests/` (shared job): `credits.test.ts` (every file in `public/models/cars/` has a `CREDITS.md` row), `doc-paths.test.ts` (repo
paths in tracked docs / skills exist), `pr-hygiene.test.ts`. The `pr-hygiene` workflow checks each PR's description and commit messages.

## Gotchas

- rstest path filters are substrings: `rstest tests/rally` would also match `integration-tests/rally`, so the regular scripts
  pass `--exclude 'integration-tests/**'`. Session worktrees (`.claude/**`) are excluded in `rstest.config.ts`, but a CLI
  `--exclude` replaces that list: a script or command that passes one adds `--exclude '.claude/**'` too.
- Relative imports are `../../src/...` in both folders (same depth).
- Update the doc / skill links when you move a test (`grep -rn "<test-file>" --include=*.md .`).
