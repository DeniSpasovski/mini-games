# Mini Game Portal - details

> Short overview: [README.md](README.md). This file holds the project internals.

A tiny portal (screenshot + links) in front of a collection of browser mini games.
Games are built with **three.js** unless stated otherwise, bundled with **Rsbuild**.

| Game                                      | Play            | Tools                                                                                             |
| ----------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------- |
| [Gravel Rally](src/games/rally/README.md) | `/games/rally/` | `/games/rally/map-viewer.html` · `/games/rally/car-viewer.html` · `/games/rally/asset-debug.html` |
| [Hole Island](src/games/hole/README.md)   | `/games/hole/`  | `/games/hole/item-viewer.html` · `/games/hole/map-viewer.html` · `/games/hole/balance.html`       |

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
npm run dev:noreload  # same, no HMR / live reload (debugging, benchmarks, stage-card bakes)
npm run test       # unit + data tests (`test:changed` = the quick ones that reach your change); `npm run test:integration` = playtests (slow), see `integration-tests/README.md`
npm run lint
npm run build      # dist/
```

## Layout

```
src/
  site.config.ts       allowed hosts (domain lock), owner, portal tagline
  portal/              the landing page (lists every game automatically)
    manifest.ts        game.json schema, shared with rsbuild.config.ts
    STYLEGUIDE.md      the home page look (Game Shelf): tokens, type, covers
  shared/              cross-game helpers (no game logic)
    debug-panel.ts     left-side tool menu (lists, sliders, toggles, seeds)
    tool-page.ts       toolPanel(): that menu in the portal look, the game's wordmark + accent (hole, kaboom)
    url-state.ts       typed query-string state for bookmarkable tool views
    portal-link.ts     "All games" URL when a game runs inside the portal (games/<id>/)
    stats-overlay.ts   FPS / draw calls / triangles (F3)
    thumbnail.ts       dev-only "F9 = save portal thumbnails" (1280 + 640 px)
    consent.ts         cookie banner + Google Analytics loader (every page)
    rng.ts, noise.ts   seeded random + simplex noise
    gpu/               the WebGPU renderer the games share ("WebGPU" below)
  games/<id>/          one folder per game, self-contained
    game.json          title, description, genre, inputs, accent, pages (or `url`) -> picked up by build + portal
    thumbnail.jpg      portal picture, 1280x720, + thumbnail-640.jpg (press F9 in the game during `npm run dev`)
    wordmark.svg       the title in the game's own face, over the portal cover
tests/                 rstest tests (per game sub-folder)
.claude/skills/        workflows for agents: new game, maps, content, physics tuning
```

## WebGPU (`src/shared/gpu/`)

Rally draws with three's `WebGPURenderer`, the other games with `WebGLRenderer`; `?renderer=webgpu` / `webgl` on any game or tool page
picks one, `?renderer=webgl2` (not rally) the first one's WebGL 2 fallback. The WebGPU code loads only when a page draws with it.

- **Rally without WebGPU** gets `WebGLRenderer` (`prepareRenderer` in `engine/gpu/switch.ts`; the console says why): no WebGPU in the
  browser (or a page over plain `http` that is not localhost), only a software adapter, a device that does not start, or one lost before
  in this tab. Phones and tablets too, for now: the WebGPU stages are too heavy for them (`?renderer=webgpu` still tries it). The trees need compute passes, so three's own WebGL 2 fallback is never used there. `gpuBackend()` = what a page draws with.
- **The other games** get the WebGL 2 fallback by themselves when `?renderer=webgpu` finds no WebGPU.
- **Leaving a page**: one the browser keeps for Back gives its device back (`leaving.ts`), or a few stages fill the graphics memory.

- **A patched material names its counterpart** where its GLSL is: `gpuMaterial(material, kind, data)` (`switch.ts`). The game's
  recipe of that `kind` builds the look in TSL when three converts the material: `{ apply(node, src, data) }` changes the
  converted one, `{ make(src, data) }` stands for a `ShaderMaterial`. Rally: `engine/gpu/materials.ts`; the other games:
  `render/gpu/materials.ts` with `picture.ts`. A look changed in GLSL is changed in its recipe in the same change.
- **A hook without a recipe** draws plain, a `ShaderMaterial` without one draws nothing; both are named in `__gpuUnported`
  (console, dev server). It must stay empty.
- **Files**: `start.ts` (renderer for a page: `prepareRenderer`, `newRenderer`), `picture.ts` (tone mapping, sRGB, backgrounds,
  shadows as WebGL has them), `renderer.ts` (three's habits that make a drive stutter, undone), `instancing.ts` (instances and
  the limit of 8 vertex buffers), `shell.ts` (`ShaderMaterial` counterparts, live uniforms and textures), `hooks.ts`.
- **Shared shaders**: shaders are built per kind of target, so the effects' picture passes for the canvas (`shareScreen`, rally
  `engine/gpu/output.ts`): with a kind of its own an effect that starts mid-drive builds every shader again. The `grad` of a
  lookup on a large surface takes `lookupSteps`, not `dFdx` / `dFdy` (dearer for the graphics card).
- **Still scenery in rally** skips three's work per object: `engine/gpu/unchanged.ts` issues a draw as it was while nothing about it
  changed, `recorded.ts` plays runs of such draws from render bundles (the shadow pass too), `batches.ts` lists what a
  `BatchedMesh` shows. `__rally.renderer.unchanged.on` / `.unchanged.recorded.on` switch them for a comparison.
  A swapped shared texture (`syncWorldTextures`) needs its `forget()`: three alone keeps the old one in draws it has already made, unless their material has nodes of its own.

`npm run test:smoke -- --renderer webgpu` (or `webgl`) loads every game's pages on it and fails on a console error. CI has no graphics
card: rally runs on WebGL there, so run the smoke test on a real one after a change to a recipe.

What goes wrong silently:

- three re-uploads an object's own uniforms only when the object changed: shared values go in `renderGroup`, a material's own
  through `uniformsOf` (which marks it `alwaysFresh`).
- `texture(t).onObjectUpdate(f)` never reaches the shader, which reads the node's copies (`sample`, `load`): `liveTexture`.
- A lookup is compiled for the first texture it sees: a placeholder needs the filter of the real one.
- A clear takes the whole target whatever the viewport, and row 0 of a render target is the top.
- A shader stage reads 12 uniform buffers at most and every `uniformArray` is one: lists used together share one
  (`headLists` in rally `engine/gpu/cars.ts`). One too many and the object is not drawn, with a console error.
- `.level(0)` on a map with mipmaps shimmers far away: pass the pixel's footprint (`pixelOf`, rally `engine/gpu/world.ts`).
- A vertex shader hands on 16 values of up to four numbers, the world's light included: pack them (`trees/gpu/materials.ts`).
- A shader that compiles while drawing skips the object for some frames: draw it behind the loading screen (`drawWhole` for
  a picture that is kept).

## Domain lock

Pages only run on the hosts listed in `src/site.config.ts` (`allowedHosts`, default `deni.io`, `*.deni.io`, the GitHub Pages test
host `denispasovski.github.io` and localhost on any port). The check (`src/shared/host-guard.ts`) is injected before every page by Rsbuild
`source.preEntry`. It's a deterrent against casual re-hosting, not DRM.

`npm run dev -- --host` also lets phones / tablets on the same network open the dev server: the guard accepts private
addresses (`192.168.x.x`, `10.x.x.x`, `172.16-31.x.x`, `*.local`, see `isDevLanHost`) **only in the dev server**, never in
production builds.

## Analytics + cookie banner

Google Analytics 4 (`SITE.gaMeasurementId` in `src/site.config.ts`, value from `PUBLIC_GA_MEASUREMENT_ID` in the untracked `.env.local` - copy the tracked template `.env.example`) loads **only after the visitor clicks Accept** on the
cookie banner (`src/shared/consent.ts`, injected before every page by `source.preEntry` via `consent-boot.ts`). Decline =
no gtag.js and no `_ga` cookies; the games work the same either way (a "decline closes the site" cookie wall would make
the consent invalid under GDPR). The choice is kept in localStorage (`mgp.consent.v1`) for 12 months. "Privacy & cookies"
in the portal footer reopens the banner; switching to Decline deletes existing `_ga` cookies. The banner's "Privacy
details" is the privacy notice - set `SITE.privacyContact` to show a contact e-mail there.

GA only loads in production builds on a non-local host, so `npm run dev` / `npm run preview` never send hits (the banner
still shows, for testing). Empty / unset `PUBLIC_GA_MEASUREMENT_ID` (a fresh clone, or any fork) removes both the banner and analytics.

**Game events** (`track(game, event, params)` in `src/shared/analytics.ts`; sent only when gtag.js is loaded, so never
without consent or in dev). Event names are `game_<game id>_<event>` (e.g. `game_rally_level_end`), `<event>` = GA4's
recommended game events. Param names are `game_<name>` when every game sends them and `game_<game id>_<name>` when only one
does; `game_id` is added to every event. `?analytics=log` prints each event to the console, also in dev.

| `<event>`        | Sent when                                                                                   | Params                                                                                                                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `level_start`    | rally: stage clock starts (GO); hole: run starts (countdown); kaboom / connect: start       | `game_id`, `game_level_name` (map id), `game_version`; rally `_car`, `_tyre`, `_setup`, `_gearing`, `_times_version`; hole `_difficulty`, `_seed`, `_layout`, `_scoring_version`; kaboom `_difficulty`, `_bots`, `_rounds`, `game_character` (critter) |
| `level_end`      | run finished (`game_success: true`) or left mid-run (`game_success: false` + `game_reason`) | start params + `game_time_s`; rally `_penalty_s`, `_new_best` (quit: `_progress_pct`); hole `game_score`, `_level`, `_cleared`, `_items_eaten`, `_pct_eaten`; kaboom `_round`, `_round_wins` (success = won the match)                                 |
| `post_score`     | run finished                                                                                | start params + `game_score` (rally: stage time in ms, lower is better; hole: points), `game_character` (car / hole colour); hole `_level`                                                                                                              |
| `select_content` | a viewer page opens (car viewer: also on car change)                                        | `game_content_type` (`map_viewer`, `car_viewer`), `game_content_id` (map / car id)                                                                                                                                                                     |

`_x` = `game_rally_x` / `game_hole_x` / `game_kaboom_x`. Click Click Connect (`game_id` `click-click-connect`) sends `level_start`, `level_end` and
`post_score` with `game_level_name` (board), `game_version`, `game_click_click_connect_cards` (`animals` / `cars`), `game_time_s` and `game_score`.

- Only ranked runs are tracked: no rally free drive / test pad, no Hole dev runs (`?time=`, `?level=`, `?bot=1`), no Kaboom autopilot or fixed-seed runs (`?bot=1`, `?seed=`).
- Quits are tracked from the pause menu (restart, main menu, portal, rally spawn change); closing the tab is not.
- `game_rally_times_version` / `game_hole_scoring_version` keep times / scores from before a physics or scoring change apart in reports.
- `game_rally_season` (`spring` / `summer` / `autumn`) and `game_rally_time_of_day` (`early` / `midday` / `afternoon` / `evening` / `night`; none on stages without a time of day) are in every rally start param set.
- GA property settings (Admin; not in code, redo them for a new property):
  - every param above registered as an event-scoped custom dimension (`game_time_s`, `game_score`, `game_hole_level`,
    `game_hole_items_eaten`, `game_hole_pct_eaten`, `game_rally_penalty_s`, `game_rally_progress_pct` as custom metrics);
    unregistered params only show in Realtime / DebugView, and registration is not retroactive.
  - Enhanced measurement: "Page changes based on browser history events" **off** (viewers rewrite the URL on every camera
    move); Form interactions and Site search off.
  - Data retention 14 months; Google signals and ads personalization off (the banner promises no ads); internal traffic
    filter active for the owner's IP.

**Banner setting:** `SITE.showPrivacyBanner` in `src/site.config.ts`. `'production'` (current) = banner + footer link only in
the production build, hidden on `npm run dev`; `true` = also in dev (to test the banner); `false` = hidden everywhere.
Wherever the banner is hidden, GA does not load either (it only ever runs after Accept, as GDPR / ePrivacy require).

## Install as an app (PWA)

Every page links `public/manifest.webmanifest` (standalone display, relative `start_url` / `scope`, so it works from any
sub-folder; game pages link the portal's copy two folders up, so the installed app is always the whole portal) and an
`apple-touch-icon` (`public/icons/`, built from `public/favicon.png` on the portal background colour; each game folder
gets its own copy).
The links + home-screen meta tags are added to every page in `rsbuild.config.ts` (`html.meta` / `html.tags`).
On iPad: open the site in Safari -> Share -> **Add to Home Screen**.
Standalone mode has no back button, so each game's main menu, pause and results screens show **All games** when the
page runs inside the portal (`games/<id>/`, detected by `src/shared/portal-link.ts`); a game hosted on its own hides it.
App name everywhere = "Mini Games" (tab title, manifest `name` / `short_name`, `apple-mobile-web-app-title`). The portal page
also has `lang="en"` (`src/portal/index.html`), a description and Open Graph / Twitter tags with absolute URLs to
`https://games.deni.io/` and `og-image.jpg` (`portalMeta` in `rsbuild.config.ts`). Replace the icons in `public/icons/` to change the artwork.

Search: the portal build writes `sitemap.xml` (portal + each released game's play page), `robots.txt` (search yes, AI
training no) and `llms.txt` (`src/portal/sitemap.ts`). The site and game JSON-LD name the author (`AUTHOR` in `seo.ts`).
Play pages get a description, Open Graph tags, a canonical link and `VideoGame` data from their `game.json` (`src/portal/seo.ts`) and
the game's `thumbnail.jpg` as link preview; tool pages are `noindex`.

## Offline play

`public/sw.js` (copied to the portal root, registered by `src/shared/offline.ts` from every page, production build only):
pages are network-first, files with a hash in their name come from the cache once they are in it, everything else is stale-while-revalidate, same-origin GET only. Nothing is precached: a game works
offline after one online visit (its car GLBs, meshopt-compressed by the build, are cached when first requested). Relative URLs, so it works under a
sub-folder such as `/mini-games/`. The cache keeps the newest `MAX_ENTRIES` files, about two whole builds (the oldest dropped, but none this visit used); one rally stage needs 550 to 650. Changing the caching rules: bump `CACHE` in `sw.js`.
The dev server unregisters any worker on its origin (a `npm run preview` on the same port leaves one that serves stale dev
bundles) and reloads once.

## Portal footer

The portal's look is in `src/portal/STYLEGUIDE.md`. The page shows `SITE.tagline` ("This site was made using AI agents under direction of ...") with
`SITE.owner` and "Copyright <current year>" - both in `src/site.config.ts`.

## Adding a game

1. Create `src/games/<id>/game.json` (copy `src/games/rally/game.json`) and the entry files it lists.
2. `npm run dev` — pages are discovered automatically: `play` -> `/games/<id>/`, others -> `/games/<id>/<page>.html`.
3. Add the game to `GAME_LIST` in `src/portal/release.ts` (card order). A game under construction gets `hideInProd: true` there: the release build (`npm run build`) gives it no portal card but still builds it, so the direct link `games/<id>/` works; the dev server and `npm run build:test` (the Pages workflow's default) list it. Remove the flag to release it (and add its `thumbnail.jpg`). `hideInProd` is the one release flag everywhere: on a game in `GAME_LIST`, on a car / stage / map row in a game's `release.ts` (`CARS_LIST` / `STAGES_LIST`, hole `MAPS_LIST`), on a tool page in `game.json`; the shared check is `RELEASE_BUILD` in `src/shared/release.ts`.
4. Press **F9** in-game (dev server only) to save `thumbnail.jpg` + `thumbnail-640.jpg` for the portal card (call `installThumbnailCapture` once in your play page). Add `genre`, `inputs`, `accent` and `onAccent` to `game.json` and a `wordmark.svg` (`scripts/portal/wordmarks.py`).

**A game hosted on its own site** (Ballistic Chess) gets only a card: its folder holds `game.json` with `url` and `"pages": []`,
the thumbnails, `wordmark.svg` and a README. Play opens the URL in a new tab; the build makes no environment for it.

See `.claude/skills/new-minigame/SKILL.md` for the full checklist.

## Deploying

`npm run build` writes `dist/`, which can be uploaded to the domain root or any sub-folder (e.g. `https://example.com/games/`): asset URLs are relative (`output.assetPrefix: 'auto'`, in dev too), and so are all in-app links. Keep it that way - never start an href with `/`. From a game page the portal is `../../`; sibling pages of the same game are just `<page>.html` / `./`.

Fonts keep their file names (`static/font/<name>.woff2`, no content hash): they never change, so a deploy does not make browsers re-download them (`rsbuild.config.ts`).

**Every game is self-contained.** `rsbuild.config.ts` creates one Rsbuild _environment_ per game (named after its id) plus
`portal`, each with its own output folder and nothing shared between them (each game ships its own three.js chunk):

```
dist/
  index.html, static/, favicon.png, icons/, manifest.webmanifest   <- portal (game cards + thumbnails)
  games/rally/   *.html, static/, favicon.png, icons/, models/      <- everything Gravel Rally loads
  games/hole/    *.html, static/, favicon.png, icons/               <- everything Hole Island loads
```

So a game can be rebuilt and uploaded on its own while other games are unfinished:

```bash
npm run build -- --environment rally     # rewrites only dist/games/rally/ -> upload that folder
npm run build -- --environment portal    # only the portal files in dist/ (keeps dist/games/)
```

### GitHub Pages test builds

`.github/workflows/pages.yml` (**Actions > Deploy to GitHub Pages > Run workflow**, pick any branch) builds that branch and
publishes `dist/` to `https://<owner>.github.io/<repo>/`. One-time: Settings > Pages > Source = **GitHub Actions**. Each run
replaces the previous deploy, so the site shows whichever branch ran last. The `github.io` host is in `allowedHosts`.
The run's **test_build** input (default on) runs `npm run build:test` (= `rsbuild build --env-mode test`, `__TEST_BUILD__`):
the `hideInProd` cars / maps of `src/games/rally/release.ts` ship too, with their TEST badge. `npm run build` stays the release build.

Upload the game folder as a whole (replace the old one): file names are content-hashed, so stale files can be deleted.
The portal lists every game folder in `src/games/`, so rebuild / upload the portal only when its game list should change.
Game-only files from the root `public/` are copied into that game's folder only (`gamePublicFiles` in the config, e.g.
`public/models/` -> `dist/games/rally/models/`); the root `public/` is not copied as a whole. The only links from a game to
the portal are the **All games** button and the PWA manifest (`../../manifest.webmanifest`), both of which the portal
always provides.

## Menu navigation

Portal, Rally, Hole Island and Kaboom menus share `src/shared/pad-nav.ts`: arrows / d-pad / stick move focus, Enter / A select, Backspace / B back. `watchMenuTick` plays a quiet tick when the highlight moves (keyboard, controller, mouse hover; not touch): each game's `Sfx.tick()`, Rally and the portal use `shared/menu-tick.ts`. Both respect `?mute=1` and the game's volume.
