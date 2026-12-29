# Gravel Rally - details

> Overview and screenshots: [README.md](README.md). This file explains how the game works and where the code is.

Point-to-point rally. Look: late-2000s rally game (sun and shadows, sky / IBL, fog, dense forest, dust). Feel: grounded
sim-lite physics that is still fun on a keyboard.

## Pages and URLs

| Page        | URL                                                                | What it is                                                                                              |
| ----------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Game        | `/games/rally/`                                                    | welcome -> select stage -> select car -> (set-up) -> drive                                              |
| Map viewer  | `/games/rally/map-viewer.html?map=test&stage=test&grid=1&splat=1`  | a map with one of its stages from above: layers, click to inspect, "Drive from here" (Tool pages below) |
| Car viewer  | `/games/rally/car-viewer.html?car=skoda_rally&livery=5`            | one car: livery, door plate, pose, wheels, lights, specs, sound, on grass or a road backdrop            |
| Asset debug | `/games/rally/asset-debug.html?asset=tree:pine_tree&season=autumn` | every prop, car (`car:<id>`), tree type (`tree:<type>`) and texture (`tex:<id>`) as the game draws it   |
| GPU trial   | `/games/rally/gpu-trial.html?stage=vodno&r=webgpu`                 | v2 render core trial: one stretch of a stage in WebGPU / WebGL 2 fallback / today's renderer, benchmark |

### Tool pages

Dev server only (`dev: true` in `game.json`); every setting is in the URL, so a view is a link. Shell:
`debug/viewer-shell.ts` (panel, renderer with the game's lights, orbit camera, stats); look: `debug/viewer-shell.css`
(`STYLEGUIDE.md` -> Tool pages).

- **Every page**: `H` or the "Panel · H" plate hides the panel, `F3` stats, Help = key table; sections remember open / closed. "Copy camera link" ->
  `cam=x,y,z&look=x,y,z&fov=<deg>&clean=1` (`clean=1` hides every plate). Weather (`weather=`, reloads) and Time of day (`tod=`, live; the page's own hour
  sits in its nearest slot): `ViewerShell.addWeatherAndTime`. A "Loading <map / car / asset>" plate shows while it builds (`showViewerLoading`).
- **Map viewer** (`pages/map-viewer.ts`): a map and stage in a season, weather and time; camera presets (top down, oblique, start line, link); layers
  (scatter, tree debug `F6`, road centreline, stage route + markers, chunk grid, splat, drainage lines + culverts `drain=1`, wireframe, fog); click the terrain for a picked point (position,
  height, slope, surface, cover; real maps: lat / lon, satellite and Street View links; "Drive from here"); buildings (`building=<id>`); `along=<m>&zoom=<f>`
  flies to a spot on the stage road. Road mesh inspector
  `mesh=pieces|issues` (`pages/road-mesh-layer.ts`, checks in `world/road-inspect.ts`): how to read it, `.claude/skills/rally-maps/road-mesh-inspector.md`.
- **Car viewer** (`pages/car-viewer.ts`): the cars (All / AWD / FWD / RWD chips), `livery` number, `paint` (one plain colour), `tyre`, door plate `num` / `rally`, `crew`, camera presets (`view=hood|bumper` = the game's)
  or an axle camera, pose (`steer`, `susp`, `spin`, `turntable`), scene (weather, time, `backdrop` studio / road with `trees`, `season`, sun), lights
  (`beam`, `lamps`), wheels (`wheels=1` overlay, `wangle`, `tyres` / `rims` / `brakes` / `body`, axle camera `wcam`), debug (`wire`, `hull`, `fallback`),
  specs (numbers, torque / power chart, test-drive links, model credit) and sound (`debug/sound-debug.ts`). Console: `__carViewer`.
- **Asset debugger** (`pages/asset-debug.ts`): the assets plus the options of the picked kind only (spectators, props, box buildings `size=w,h,d` in m, trees with live tuning, livery number, texture repeat), info, camera and scene; `F6` tree debug views.
- **GPU trial** (`pages/gpu-trial.ts`, `gpu-trial/`): a stretch of a stage (`stage`, `from` / `len` in m along the stage road) with plain shading,
  drawn by `r=webgpu` (`cull=gpu`: compute-pass culling + indirect draws; `cull=cpu`), `r=webgl2` (WebGPURenderer's fallback) or `r=classic`
  (WebGLRenderer); generated trees as pack trees as tall (`trees=0`: none). "Run benchmark" (`run=1`) drives the camera down the
  road at 90 km/h and reports fps, frame / CPU / GPU ms and draws (`__trialResult`). Own shell.

**URL parameters** (any of the play ones skips the menu):

| Parameter                  | Pages | Effect                                                                                                                                                                                                                                                                       |
| -------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stage`, `car`, `livery`   | play  | stage id, car, livery number (Liveries below); an old `map=<id>` link is rewritten in place to `stage=` (`stageLinkParams`; a map with several stages opens its first)                                                                                                       |
| `tyre`, `susp`, `gear`     | play  | `tarmac / tarmac_hard / mixed / gravel_hard / gravel`, `soft / medium / stiff`, `short / medium / long` (default: the stage's pick)                                                                                                                                          |
| `spawn`                    | play  | `start`, a flat-area name (`pad`) or metres along the stage road = free drive (no clock, never ranked)                                                                                                                                                                       |
| `quality`                  | play  | `low / medium / high`                                                                                                                                                                                                                                                        |
| `mute=1`                   | play  | silent (bots and tests)                                                                                                                                                                                                                                                      |
| `display=auto / sdr / hdr` | all   | lower exposure on HDR monitors (white paint glare)                                                                                                                                                                                                                           |
| `tod=<hours>`, `tonemap=`  | all   | time of day (maps with `environment.timeOfDay`; 20-4:30 = night, see Look; the stage menu sets it), `aces / agx / neutral`                                                                                                                                                   |
| `air=<°C>`                 | play  | air temperature for the tyre temperatures (default: the stage's `temps` for the season and hour)                                                                                                                                                                             |
| `season=`                  | play  | `spring / summer / autumn`: tree leaf colours, ground colour and the stage's `temps` for it (default: `StageDef.season`, else `environment.season`, summer); the map viewer takes it too                                                                                     |
| `weather=`                 | all   | `dry / overcast / pre_rain / rain_light / rain_heavy / post_rain / fog` (`weather.ts`; the stage menu sets it; dev / test only): sky, temperatures, wet surfaces and grip, puddles, rain, spray, lens drops, valley fog with a top (`StageDef.weather` retunes it per stage) |
| `perf=1`                   | play  | open the perf panel (below)                                                                                                                                                                                                                                                  |

Perf panel (`` ` `` key in game or `perf=1`, `game/perf-panel.ts`): FPS, frame ms, CPU ms per frame step, GPU ms (timer
queries; "Wait for GPU" measures it by a readback where they are missing), draw calls, triangles; switches for every
costly feature (world layers, each tree part, shadows, clouds, fog, IBL, effects) and sliders (resolution, object /
tree distance, shadow map, tree impostor threshold, near leaf edge smoothing). Remembered in localStorage, applied only while the panel exists.

Console: `__rally.benchmark(240)` (avg / worst ms per frame, works with the tab hidden), `__rally.loadTimings`,
`__rally.vehicle`, `__rallyProbe()` (what the camera draws; `passes`, WebGL only: draw calls and triangles of a frame by pass, sun shadow included), `__worldShading`, `__mapViewer`, `__carViewer`.

## Photo mode (`game/photo/`)

From the pause menu (**Photo mode**) or a replay (**Photo**, `P`; the replay pauses). The game stands still; `Back` / `Esc` returns to where it was.

- **Camera** (`photo-mode.ts`): free orbit around the car's middle (full turn, pitch, distance 1.6-40 m, pan up to 15 m), kept above the ground; starts
  from the game's view. Lens: focal length 16-200 mm on a 35 mm full frame (= field of view), aperture f/1.4-f/22, focus (auto on the orbit point, or set),
  exposure ±2 EV, roll ±30°, shutter speed (Off ... 1/8 s: the motion blur) keeping the **car** sharp (the camera pans with it) or the **background** (the camera holds still).
- **Render** (`engine/post-fx.ts` `PHOTO`): thin-lens depth of field on the HDR image (circle of confusion `f² / (N (s - f)) · |z - s| / z`, 64 gather taps,
  max 2.5 % of the height; a sharp nearer pixel never bleeds into the blur behind it) and exposure, before the bloom; lens drops off. Pages without the
  High effects make a `PostFx` for photo mode only.
- **Filter** (`PHOTO_FILTERS`, `PHOTO_LOOK`): the last pass, on the finished picture (saturation, contrast, tint, faded blacks, dark corners), mixed in by its strength.
- **Motion blur** (`RallyGame.posePhotoSample`, `photoSamples`, `PostFx.render(shutter)`): the scene drawn many times across the shutter, the car moved
  by its velocity, turned by its rotation, wheels spun by their speed (full tyre detail), averaged before the depth of field. Enough images that a wheel's
  rim moves about 1 px between two (`PHOTO_BLUR`; fewer shows spokes and the sidewall print as separate copies), a share per frame: the view gets smoother
  over the next frames and starts over when the camera or shutter changes. By day the mean is of the linear pictures, not of the HDR estimate (there one
  near-white image outweighs all the others: solid bright rings from the tyre print).
- **Take photo**: a frame (with motion blur: as many as its images need, the camera held) rendered at up to 3840 px on the long edge (`PHOTO_LONG_EDGE`, at most 3x the screen, within the GPU's limits), as a JPEG download (`gravel-rally-<stage>-<date>-<time>.jpg`).

## Controls

| Input    | Keys                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keyboard | `W` / `S` throttle / brake (hold `S` when stopped = reverse), `A` / `D` steer, `Space` handbrake                                                                                                                                                                                                                                                                                                                                    |
|          | `R` reset to road, `C` camera, `Esc` menu, `Q` / `E` shift (`G` manual gearbox), `T` traction / stability assist, `B` ABS                                                                                                                                                                                                                                                                                                           |
|          | `M` mute, `F2` telemetry, `F3` stats, `F4` force vectors + hull, `F6` tree debug view, `F8` autopilot, `` ` `` perf panel, `F9` save the portal thumbnail (dev)                                                                                                                                                                                                                                                                     |
| Gamepad  | RT / LT throttle / brake, left stick steer, right stick look around (chase: the stick's position is the camera's around the car, up = in front looking back; in-car: right = look right, down = look back; back on release), A / X handbrake, B reset, Y camera, LB / RB shift; menus: d-pad / stick, A / B (the B that closes the pause menu is not a reset); steering mode: Options -> Pad steering (PHYSICS.md "Steering input") |
| Replay   | `Space` / `K` play, `←` / `→` / `J` / `L` ±5 s (`Shift` ±1 s), `,` / `.` frame, `[` / `]` speed, `Home` / `End`, `C` / `1`-`8` camera, `H` clean feed, `P` photo mode, `V` export, `Esc` exit; pad X play, Y clean feed, LB / RB camera, B exit                                                                                                                                                                                     |
| Photo    | drag orbit, right-drag / `Shift`-drag pan, wheel zoom, `W` `A` `S` `D` / arrows orbit, `Q` / `E` zoom, `R` recentre, `Enter` / `P` take photo, `H` hide, `Esc` back; pad left stick orbit, right stick zoom / pan, LT / RT focal length, A take photo, Y hide, B back; touch drag orbit, two fingers pan / pinch zoom                                                                                                               |
| Touch    | floating steering stick (or arrows: Options -> Touch steering), BRAKE / GAS, reset to road and pause, landscape only (`game/touch-controls.ts`)                                                                                                                                                                                                                                                                                     |

## Game flow

- **Menus** (`game/menu.ts`): welcome -> **select stage** (route outline of the stage and 150 m either side, orbiting 3D view of
  the stage, length, splits, best time; every stage shows a pre-baked stage card, `tools/stage-card.ts`, cropped to the stage +
  500 m (north-up; `previewCut: 'route'` turns it along the route, 4096 px long, faded out past the map's bounds) and
  re-baked with `?bakecard=<stage id>&season=all` / `?bakecards=1&season=all` only when asked, one picture per
  season, each with a small copy in the JSON that shows until the full picture has loaded; `stageCardHash` covers only
  what the card draws, so text edits need no re-bake) -> **select car** ->
  **Start stage** with the recommended set-up, or **Setup car** (small button under the livery picker). The car stands on the stages' gravel in a 3D showroom (`game/showroom.ts`, `groundFirst`): car
  screens add studio strip lights to the env map (`Environment` `studio`) and a shallow depth of field
  (`engine/depth-of-field.ts`, off on low quality); the stage view keeps the map's sky env, no blur. Console (dev): `__showroom`.
- **Options** (main and pause menu): quality, object distance, volume, gearbox, traction assist and ABS (each hidden for
  cars with `physics.noTractionControl` / `noAbs`), car number (doors, some bonnets), start camera, stage cache. Saved in localStorage (`game/settings.ts`).
- **Auto quality**: with no `?quality`, saved choice or earlier measurement, the first Select car / stage screen measures the menu's median
  frame time for 2.5 s (`Showroom.measureFrameTime`) and saves a preset under its own key (`engine/quality.ts`); an integrated GPU (`isIntegratedGpu`, by the WebGL renderer name) always gets Low; a manual choice always wins. High (picked or measured) also sets object distance Far and Display HDR.
- **Menu music** (main menu only): `game/menu-music.ts` loops `sources/music/*.mp3` (git-ignored, copied on build; only files present at
  build time play and are credited, so a CI / Pages build is silent), starts on the first click / key, shows "now playing" bottom
  right and pauses with the tab. Options slider `musicVolume` (0 = off); `?mute=1` silences it. Add a track = file + `MENU_TRACKS` row
  (+ `THIRD-PARTY.md`).
- **Pause** (`Esc`): resume, restart, free-drive pad <-> stage, options, main menu (a page reload: the loading box goes up
  first, `leaveTo` in pages/play.ts, or the frozen stage stays on screen until the menu paints).
- **Stage times** (welcome menu): stage list on the left (↑↓), the selected stage's saved runs over its map view in a card docked beside the list (`.menu-times-card`); current versions first, older ones dimmed below.
- **About:** every external source per map (`MapDef.sources` + its stages' `StageDef.sources`) and car (`CarDef.sources`), menu music
  credits, plus `version` from `game.json`.
- **Select car**: a "Loading model" spinner (`Showroom.loadCue`) while the GLB downloads; an All / AWD / RWD / FWD filter row
  (`driveGroup` from `drivetrain.frontSplit`, not remembered). On screens >= 800 px the description / stats / livery sit in a card
  docked beside the list (`.menu-side-card`, `MainMenu.sideCard`, shared with Select stage and Stage times); the showroom car keeps its
  place and size (`CAR_SHIFT`, `CAR_DIST_SCALE`) and may run behind it. The card's **Details** tab (`MainMenu.minimizer`) minimizes it
  to its description; narrower screens lay it over the map above the buttons. The last picked stage and car are remembered
  (`rally.settings`, saved on Start; a hidden or unknown car falls back to the default), the livery dropdown (‹ › or left / right) per car at once (`liveries`; on top of the card on low screens).
- **Select stage**: the stage's description (`StageDef.description`: what the drive is like for the player, no data sources or build
  details), the recommended set-up and the **Season** / **Time of day** dropdowns (with the **Month** it is driven in) sit in the same
  card (phones: under the selected stage); left / right (or the pad) step the time; the list cards keep the route, tags and best time.
- **Time of day** (`game/time-of-day.ts`, the one config): early morning 07:00, mid day 12:00, afternoon 15:30, evening 17:30, night
  01:00, each a `?tod=<hours>` hour, so any stage of a map with `environment.timeOfDay` takes any of them. A stage keeps its own default
  hour on its nearest slot (Jackie opens on "Early morning · 08:00"); `StageDef.slotHours` moves a slot (Vodno's early morning is
  08:00). A pick applies to every stage until changed, is not remembered and is mirrored into the URL (`tod=`); a stage without
  `timeOfDay` shows no dropdown. The card shows the clock time and the air / road temperature at that hour (`StageDef.temps`, see
  PHYSICS.md). Times are saved per stage, not per time of day.
- **Season** (`season.ts`): spring / summer / autumn, the stage's own (`StageDef.season`, else `environment.season`, default summer;
  `stageSeason`) or `?season=` (the stage screen mirrors the pick into the URL; every stage has it). It sets the tree leaf colours
  (`trees/seasons.ts`), the ground and the air / road temperatures (`StageDef.temps`, "Temperatures" below). The card lists the
  **Month** the stage is driven in (`environment.months`, default April / July / October). An autumn in November or later is
  late autumn (`LATE_AUTUMN_MONTH`, Vodno): broadleaves nearly bare, the last leaves dull brown; impostors and the far forest follow.
- **Season ground**: `environment.groundTint` is the map's own season; `environment.groundTints` has the other seasons' tints (fresh
  green / young crops in spring, dry olive / stubble in autumn). `mapInSeason` (`maps/shared/season-map.ts`) returns the map in that
  season and `RallyGame` builds its `World` from it, so terrain, horizon and sky follow. The stage card has one picture per season
  (`<stage id>-<season>.jpg`, `cardImageName`; the other seasons' hash + floor colour in the card's `seasons`); the dropdown swaps
  it (`Showroom.setSeason`) and only the shown season is fetched. A map without `groundTints` shows one picture for every season.

**On a stage** (`game/stage.ts`):

- **Hold:** a stopped car with no pedal pressed is held (HUD `HOLD`); throttle releases it.
- **Sectors:** one bar segment per sector, amber while running, green / yellow against your best run (faster / slower).
- **Cutting** (`StageTimer.updateCut`): up to `CUT_WARN` (20 m off the road edge) is allowed. Past it the HUD shows `OFF STAGE`
  and a grace timer runs; when it ends, or past `CUT_MAX`, or on a later part of the road, the car is put back where it left
  (never past its progress, or no reset could end the penalty).
- **Missed gates:** a split / finish line crossed with the car's centre more than `GATE_MARGIN` (1 m) beyond the road edge (outside
  its marker boards) is missed: `MISSED SPLIT n +10s at the finish` on the HUD, no reset; each miss adds `PENALTY_MISSED_GATE` (10 s)
  to the stage time when the finish line is crossed (`StageTimer.missedGates`; the finish line itself counts too).
- **Penalties:** manual reset +2 s (+10 s when flipped), forced reset +5 s. Knocked-over marker posts are free, chevron signs only slow the car a bit
  (`breakable` assets, `slow` in the catalog, `world/breakables.ts`): the car drives over them and they tip over until the stage restarts.
- **Finish:** the car brakes itself to a stop on the run-off (`finishStopControls()`, so every map needs one), then the
  engine goes off (`ENGINE_OFF_DELAY`). The autopilot (`F8`) runs per 240 Hz physics step, exactly as in the tests.
- **Results:** time, delta to the best run, sector chips (green / red, the gap to the fastest of the other runs shown), **Watch replay** (Replays below), then the stage top 10 (all cars / this car)
  with each run's set-up. Stored per stage in localStorage (`rally.times.<stage>`). `STAGE_TIMES_VERSIONS` + `CAR_TIMES_VERSIONS`
  (`game/stage.ts`): each run stores its stage and car version; on a bump `migrateTimes` keeps the runs, tags them with the version
  they were set on (`RunRecord.ver` / `carVer`) and lists them below the current ones, dimmed (the bumped stage's / car's per-car
  bests move into the leaderboard as old runs; times from before versions show as `v0`). Each run also stores `season` + `hour`
  (older runs show Summer and the stage's own time of day: `runConditions`). A stage's road change bumps that stage (a map's road
  change bumps every stage on it), a car's handling change bumps that car, a shared physics change every car; livery / model fixes
  never. Bumps are made when the owner says we are making a build (`AGENTS.md`).

## Replays (`game/replay/`)

**On in every build** (`REPLAYS_ENABLED`, `store.ts`): every run is recorded. A run can be watched from the results, from
Stage times (▶ on a run with a replay, "Replays on this device" list) or by URL: `?replay=<id>` on the play URL is the whole link (`replayUrl()`): stage, car, set-up and conditions are read from the saved replay's header and any other params are ignored (old long links work the same). Replays are saved in this browser, so the link opens on the device that recorded the run.

- **Recording** (`recorder.ts`): state, not inputs (re-simulating from rounded inputs drifts hundreds of metres in a minute). `RallyGame.frame` calls
  `recorder.step` after each physics step; every 4th step (60 Hz) it stores pose, per-wheel omega / temperatures and car channels (rpm, gear, pedals, steer,
  impact, flags, stage clock, progress; `format.ts`). No physics changes: `Vehicle.probeGround()` is the old first half of `suspensionPass`, split out so
  playback can re-run the wheel rays. The finished run records on for `REPLAY_TAIL` (the run-off), then is encoded; a restart or leaving the page in that tail
  saves it at once (`flushReplay`). **Limit:** `MAX_SECONDS` (30 min) of recording; a longer run (or free drive) has no replay: not saved, Watch replay says not available.
- **File** (`codec.ts`, DOM-free): `RRP` + format byte + JSON header (stage, car, set-up, conditions, versions, splits) + quantised, delta-coded,
  zigzag-varint, gzipped columns (`WHEEL_QUANT` / `CAR_QUANT`, pos 1 mm); ~200-260 B/s. Over `REPLAY_BUDGET` (100 KB) the rate halves (max 30 Hz). Bump
  `REPLAY_FORMAT` on a layout change (old files are refused).
- **Storage** (`store.ts`): IndexedDB `rally-replays` (`meta` + `data`); every finished ranked run is an **auto save** and nothing is evicted
  (`navigator.storage.persist()` is asked on the first save). **Save replay** (results, replay bar) or **Name** (Stage times) makes a **named save**
  (`meta.name`, `cleanName`). Stage times lists named saves first, then the newest auto saves, each with rename and delete, over a storage line with **Delete
  auto saves** (all stages; named saves never, personal bests kept unless unticked: `autoDeleteIds`). From `REPLAY_SOFT_LIMIT` (1000) replays the line becomes
  a notice with size and quota; saving never stops. Failures are silent: never a lost time.
- **Playback** (`playback.ts`, `session.ts`): no physics; `ReplayTrack.apply` poses the real `Vehicle` (Catmull-Rom position, slerp, velocities from the
  frames, `probeGround`, derived wheel slide / roll speeds and slip), so model, dust, tyre marks, sound and HUD run as in a drive, on replay time; opening a replay or seeking back clears the marks and tyre dust, which it redraws. `ReplayClock` feeds the HUD the
  recorded clock and sector colours.
- **Cameras** (`replay-cameras.ts`, `tv-cameras.ts`): Broadcast (auto director), Trackside, Chase, Far, Bonnet, Bumper, Drone. Trackside cameras: one outside
  every big corner (> 0.6 rad over 40 m) plus fillers on long straights, placed by terrain line of sight past tree crowns / colliders, planned at the finish
  in slices (`tvCamerasFor`); each films only the stretch it sees unbroken (none: Chase). Broadcast shows big corners from their trackside camera and cycles
  the others between them; no cut under 2.5 s or in the air.
- **UI** (`replay-ui.ts`, `replay.css`; STYLEGUIDE "Replay"): camera plate, timeline with split marks, transport, speed 0.25-2x, camera picker (a dropdown
  under 1360 px), Save (name; an inactive "Saved" once named, absent for a replay opened from the menu: rename it in Stage times), Clean feed, Export, Exit (back to results, or the menu for a URL replay).
- **Export** (`export.ts`, `audio-tape.ts`, `RallyGame.exportReplay`): a section (amber handles on the timeline, `I` / `O` at the
  playhead) at 720p / 1080p / 1440p / 4K, 60 fps, rendered offline frame by frame at exactly that size, so no frame is dropped on a slow machine; wind, clouds and flags
  take the frame's step too (`engine/world-clock.ts`).
  MP4 at Standard / High / Maximum quality: WebCodecs H.264 (else HEVC / VP9 / AV1) at a fixed quantizer (else a constant 25 / 50 / 100 Mbps at
  1080p, scaled by pixels), muxed by Mediabunny (loaded on the first export). Chrome / Edge ask where to save first and write while it renders;
  elsewhere the MP4 downloads at the end. The sound is the same synth on an OfflineAudioContext fed what each frame told the live one. Before the section (not in the file) the camera
  holds until the ground tiles and trees around it have loaded, then a 1.5 s run-up; the panel shows each step and the time left.
- **Debug** (`debug-export.ts`): `__rally.replay.copy()` / `download()` / `load(text|bytes)` / `info()` / `list()`; `trace(s, every)` / `copyTrace()` /
  `downloadTrace()` = every 240 Hz physics step of the last 20 s (inputs, pose, per-wheel load / slip / forces) as TSV (the F2 panel has buttons); `load` of
  another stage / car reloads into it.

## UI style

Tokens, type, shapes, components and rules: [STYLEGUIDE.md](STYLEGUIDE.md). Code: `game/ui-tokens.css`, `menu.css`, `hud.css`, `menu-icons.ts`; the stage plate is `stagePlateHtml` in `game/menu.ts`.

## Look (`engine/environment.ts`, `engine/world-shading.ts`)

Per-map settings live in `MapDef.environment`; everything has a default.

- **Light:** the sun follows `timeOfDay` (or `sunElevation` / `sunAzimuth`); a lower sun is warmer and dimmer (raise `exposure`).
  Cool sky fill + warm ground bounce; a PMREM of the sky gives paint, glass and water reflections.
- **Per-map light** (the studio; night has its own, `engine/night.ts`): the map's numbers with
  `CLASSIC_LIGHT` in `engine/environment.ts` (sky 3/4 of the sun, no bounce). `DAY_LIGHT` (sky a third of
  the sun, warm bounce) stays the reference for the lamps' strength and the dusk blend.
- **Physical light (the game's light by day, not in the studio):** one atmosphere model
  (`engine/atmosphere.ts`: Rayleigh, Mie from the map's `turbidity`, ozone, multiple scattering; CPU, once per apply)
  replaces `DAY_LIGHT`, `skyBrightness`, `fogColor` and all of `goldenHour` but its grade.
  - Sun and sky: the sun's colour and strength by hour; a 64 x 48 sky-view table drawn by the dome and the env map (no sun
    disc in the env map). A cloud deck passes a share of the clear day's light. Its blue is corrected toward photos (`SKY_HUE`). Plants keep half their colour (`V2.plants`).
  - Structure bounce: the v2 concrete, Jerseys and steel (`world/v2/mesh.ts`) carry a daytime bounce glow (emissive) and extra
    sky light; both fade with `Environment.lightNeed` (`setStructureNight`), else walls stay a flat pale grey at night.
  - Sky light: the env scene as a `SkyProbe` (SH9, `engine/sky-probe.ts`) for every material (Lambert trees, crops, far forest and horizon take
    no IBL); the env map gives reflections only. At 1.5x the physical sky and 40 % toward grey (`V2.envDiffuse`,
    `V2.fillGrey`): it stands in for light bounced off sunlit ground and leaves, else shade is near black; the exposure meters against it. Trial `?light=2` (`LIGHT_2`): hazy summer; the perf panel's "Light" sliders or `?knobs=gain:1.1,mieScale:2` change these (`setLightKnob`). Occluded like the per-map light's fill: the ground keeps its terrain / forest-floor
    terms, everything else takes the terrain's sky in view less the share the trees round it shut out
    (`SKY_VIS`, `setSkyVis`: canopy cover from a coarse mip, more off flanks and trunks than off crown tops); leaves
    (tree sprites, impostors, far forest) see only part of it past their own crown (`V2.leaves`). In its own crown's
    shade a leaf takes only a share of the sun (`V2.leafSun`), every leaf (near card, impostor, far forest) any sun (`V2.leafLit`, else lit tips
    seen from below go pale), and a share of the light through the leaves (`V2.leafThru`, else back-lit near cards wash out).
  - Sky light by place (medium / high, `?skygrid=off`): `world/sky-grid.ts` keeps probes 8 m apart, 1.2 and 14 m over the ground, up to 380 m away. Each holds
    what hills, woods and buildings change in the `SkyProbe`'s light (`world/sky-bake.ts`: rays in the terrain worker), read per vertex (`SKY_GRID_VERTEX`: no fragment
    sampler). There it replaces the cuts by hill and stand (`TERRAIN_SKY`, `SKY_VIS`, most of `CANOPY_FLOOR`, `wsSurroundOn.y`); `CROWN_DENSITY` sets how dark a wood gets.
  - Haze: lit by the sky's horizon round the view (`setSkyHaze`), so far land fades into the sky behind it; at dusk and in rain with the lamps on too, not at night.
  - Exposure: one for the whole day like the per-map light's, scaled by the map's noon light on sunlit ground
    (`noonGroundLight`, `V2.lit`) so a sunlit surface lands where it does in the per-map light. Under trees it opens up
    like an eye, eased (`Environment.adapt`, `canopyLift`, `V2.adaptStops`): driven by the crown cover round the camera
    (`CanopyShadows.coverAt`; none for a camera high above the crowns, `UNDER_TREES_HEIGHT`), never by the frame, so it
    cannot chase itself; the env map's sunlit ground a car reflects is shaded with it (`V2.shadeGround`, `wsEnvGround`), else glass and rims go beige. Toward dusk it opens up as the sky's
    light falls (`lowSunLift`, `V2.duskFrom` / `duskStops`), so the shade keeps some light. A camera white balance on
    the scene light (`V2.white`), the map's own tone curve (ACES) and grade.
- **Shadows:** three layers, each taking over where the one before ends, blended in `engine/world-shading.ts`
  (`SUN_TERMS`, `SUN_SHADOW`):
  - the sun's shadow map ahead of the camera (`quality.shadowExtent`, snapped to texels), every frame. Trees cast into
    it within `quality.treeShadowDistance`; it fades out before a tree past that could shade the ground
    (`setNearShadowFade`, from `RallyGame.placeShadows`: the distance minus a crown shadow's reach at this sun height);
  - the far shadow map (`world/far-shadow.ts`, `quality.farShadow*`, 4-5x the box): terrain, static meshes
    (`farShadowCaster`) and one hashed ellipsoid per tree crown, re-drawn only when its snapped box moves (~every
    25 m), from inside the main render (`trigger`). Covers only the disc where it has crowns (`setFarShadowDisc`);
    tree materials look it up at their shadow lookup point (out of their own crown, as in the sun's map). The sun's map
    cross-fades into it over `NEAR_FADE` m (no brightness step where they hand over);
  - past both, the baked canopy shadows (World shading below).
  - Terrain casts into both maps (`TerrainOptions.castShadow`), but only from inside their boxes; a low sun's shadow of a
    ridge runs on for a kilometre. `world/terrain-light.ts` (8 m texels, baked in slices of the frame's slack after the
    start, faded in) bakes the height a point must reach to see the sun past every hill (a crown or a car over a shaded
    slope still stands in the sun) and dims the ground's sky light by the sky its surroundings leave in view (valleys,
    the foot of a slope; `TERRAIN_SKY` in `engine/world-shading.ts`: `lightsEnd` writes it with the forest floor and the wet
    shading's terms on every `setWet`, so it holds on every stage).
- **Night** (`engine/night.ts`, `?tod=<hours>` from 19:30 to 04:30 on any map; not in the studio): the moon is the directional light
  (dim, blue, `moonAt`), the sky a dark dome with a town glow, moon and stars (`NightSky`), fog dark, tone mapping AgX at a fixed
  exposure; the env map and the tree ambient (`setTreeSky`) are rebuilt from the night sky. The car's lights fade in with the dark
  (`lightNeed` from the sun height: off by day, ~0.6 at the 17:30 evening, 1 at night; scales lamps, beam, cones and dust glow):
  `CarModel.setLamps(level)` and `game/headlights.ts` (`CarDef.headlights`: strength, colour and beam shape per car) add a low-beam
  spot (one per lamp in rain / fog), a wide spill spot and two soft beam cones; dust, spray and haze glow inside the beam
  (`ParticleSystem.setHeadlight`). Ground relief and plants in it: `LAMP_*`; of a guard rail only the steel stops it (`band`). One low beam and the moon cast shadows, on High. In rain / fog by day (`lightNeed`
  under `BEAM_MIN_NEED`, `rally-game.ts`) the lamps glow near full (`WEATHER_LAMPS`) with only the two unshadowed low beams (no spill,
  cones, street lamps or pools: smears in daylight). Head lamps (`part-materials.ts` `headLamp`) are nearly dark with the
  lights off and get a halo in the beam colour when on (`LampHalos`); the beam starts at the model's own lamps (`CarModel.onHeadlamps`
  -> `Headlights.moveTo`) and its cones fade when seen from in front. Road side (`engine/night-glow.ts`, shared `ws*` uniforms):
  marker-post reflectors and chevron boards light up in the car's beam (`retro`), street lamp lenses glow with `lightNeed` and
  `world/lamp-pools.ts` lays a soft pool under each lamp, draped over the ground. Night bloom on High: lamps, beams and reflectors only (`NIGHT_THRESHOLD`).
- **Post effects (High):** `engine/post-fx.ts`, options **Bloom** (off / soft / strong, default off, `BLOOM_MIX` in `game/settings.ts`) and
  **Ambient occlusion** (default off). Bloom: the whole picture, no threshold, mixed back at a few percent, worked on an HDR
  estimate of the finished picture: off, the image is unchanged. AO: GTAO from the depth at half resolution (three's r187 pass, `engine/three-gtao/`: r188 dropped it for WebGL).
  Test: `?bloom=<mix>` (0 = off), `?ao=0|1`; console `__rally.post.set({ day: 0.04, ao: true })`. WebGPU on High (`real-fx.ts`, `gpu/post-real.ts`; `?real=0` off): linear day,
  auto exposure, contact shadow, rays, bounce, lit dust, sky shade (by day, less sky light in ditches, grass roots and crowns; `?shade=0`); TAA in place of MSAA also builds the full size from a lower scale and smooths the sun shadow, whose samples turn every frame.
- **Ground occlusion (medium, high):** `engine/ground-ao.ts`, height-field AO: every few metres the shadow casters in a
  64 m box round the car are drawn from straight above and below (tops and undersides) over the ground (non-instanced
  `RALLY_GROUND` meshes), and a pass works out the sky each point of the ground sees past them (3 m reach). Every lit
  material reads it (`GROUND_AO` in `engine/world-shading.ts`): the sky light dims round arch feet, barriers, walls, people,
  cars and props, and on their lowest 0.6 m. Trees and the player's car are left out (forest floor shade, contact shadow).
  It draws with the shadow materials, fog off (no program of its own), one of the three maps a frame (all three at the
  start and after a jump). `?groundao=0` off, `?groundao=<k>` strength, `-1` shows it alone.
- **Motion blur (High):** option **Motion blur** (off / low / high, default off; shutter 1/180 and 1/90 s, `MOTION_SHUTTER`
  in `game/settings.ts`), `engine/motion-blur.ts`. Test links: `?mblur=1` (1/90 s) or `?mblur=<n>` (1/n s), `?mblur=0`;
  console `__rally.post.set({ motion: 1 / 60 })`, `__rally.post.motionDebug(true)` shows the velocities. A pixel's path
  comes from its depth and the camera's last two poses; the car is drawn once more, depth only, with its own path, its
  tyres and rims turning on top (`CarModel.motionSpin`, `setWheelTurn`). The blur is
  the tile filter of McGuire 2012 with the own-path samples and direction weights of Guertin 2014; the car and the world
  only mix where one is clearly in front of the other. In the in-car views the car's own glass leaves the depth to the
  world (`CarModel.setGlassDepth`). Not tracked: other moving things, what draws without depth (dust, rain).
- **Sun glare (medium, high, by day):** `engine/sun-glare.ts`, a veiling glow round the sun and faint lens ghosts, as much
  as the world leaves of the sun in view (occlusion queries on probe quads at the sun, eased: it flickers through a
  crown); weaker under clouds (`cloudCoverage`). Drawn only while the sun is near the view. `?glare=0` / `__rally.glare.enabled`.
- **Sky / tone mapping:** drifting clouds (`cloudCoverage`, `cloudSpeed`); ACES, or `toneMapping: 'agx' | 'neutral'` per map.
  `skyBrightness` dims the visible dome only (deeper blue; the env map keeps the full sky, so the world's light is unchanged).
  `fogColor: 'sky'` takes the hue of the sky just above the horizon (a tiny half-float cube of the env scene) at the
  luminance `fogBrightness`, so distant hills fade into the sky's colour.
- **Colour grade** (`engine/grade.ts`, `EnvironmentDef.grade`, season changes in `grades`): white balance, contrast round
  mid grey, saturation, vibrance, shadow / highlight tint, vignette, inside the tone-mapping chunk (wraps the ACES / AgX /
  Neutral functions: no extra pass, MSAA kept). No `grade` = the plain tone-mapped image. Off at night and in the studio;
  `goldenHour` replaces sky, fog, exposure and grade in the evening (`isGoldenHour`: 17:00 till night).
  `?grade=off` to compare, `?look=before|sky|soft|crisp|warm|cool|vodno-before|forest|forest-haze` to try test variants (`LOOKS` in environment.ts), `__grade.set({...})` to tune live. `gradeColor` mirrors the shader for tests.
- **Car reflections:** three.js draws a material without its own env map at `scene.environmentIntensity` (0.3), so car
  materials are flagged `carEnv` (engine/world-shading.ts): their specular env lookup uses their own `envMapIntensity`
  relative to `CAR_ENV_DAY` (0.6: by day 1 = 1.67x the world's, a street sheen, not a studio mirror; `setCarEnvSun`
  eases it to 0.3 with the sun below ~18 deg and at night, where the reflection is what shows a car's shape), the
  diffuse sky light stays the scene's.
  Over that sky the car reflects its surroundings (`world/car-surround.ts` -> `engine/car-reflections.ts`, medium / high,
  `?surround=0..1`): per 2.8 deg of azimuth round the car, how much of 8 elevation bands its scatter trees (crowns as
  cylinders, trunks), the far forest's canopy map and the terrain horizon cover, in their colour lit like the env map's
  ground, plus the shade of the forest floor; eased, blurred per roughness row, one 128 x 12 texture, made on the CPU (a
  cube-map probe costs milliseconds a face). The covered
  share of the sky also dims the car's diffuse sky light (`wsSurroundOn.y`). The showroom / car viewer turn it off.
- **World shading** (tune live with `__worldShading`): cloud shadows, a canopy shadow texture that keeps woods dark where
  neither shadow map reaches (`world/canopy-shadows.ts`: a coarse whole-map texture plus a 1.5 m local window of 768 m
  around the camera, rebuilt from the generated scatter chunks every 64 m; `environment.canopyGaps` (Rattler, Vodno, Galichica) opens sun flecks
  in it, `wsCanopyDark`), sun flecks near the car (`canopyGaps` > 0: the crown proxies' holes lined up along the sun, so a
  gap goes through the whole crown, ~0.3 m spots, ragged at the rim, trees/materials.ts `PROXY_HOLES`; `?crowns=0` old),
  trunk feet (`environment.trunkShade`, `world/trunk-shade.ts`: a 0.25 m window of 128 m round the camera, a ring per tree
  trunk baked from the scatter chunks every 28 m into the local canopy texture's lower half (no sampler of its own); less sky light and a little less sun in it, `CANOPY_FLOOR`), height fog
  warming towards the sun, wind, leaf translucency. Custom shaders must call `addWorldUniforms(shader)`. Flag cloth
  (`defines.RALLY_FLAG`: materials `flag` = the printed flag of North Macedonia, texture `flag_mk`; `fan_flag`) turns downwind
  and ripples; print the pattern on the cloth, never lay geometry over it (the wind shader moves vertices, not surfaces).
  `groundTint.variety` adds deeper-green / yellow-green meadow patches to the tinted grass (spring).
  Levelled gardens / park strips: `terrain.lawns` (flat world polygons) paints the terrain itself pure grass (splat) and wet
  (`world/ground-moisture.ts`, lush green) - do not lay a green decal over terrain.
- **Surfaces:** bump relief on roads, rocks and terrain (off on low); grass cards use alpha-to-coverage with MSAA. Terrain ground = Poly Haven scans in one
  texture array (`engine/ground-textures.ts`, `engine/ground/`, 1024 px on High, `scripts/ground/bake.py`): grass per season, soil, gravel, rock, leaf litter, stubble
  under crops, rubble (the broken stone at the foot of cut banks, `terrain.rubble`). The splat channels blend by height (scan brightness), a blurred rotated second tap breaks the tiling and unused layers are not sampled. Leaf
  litter lies where the canopy texture has crowns (`wsCanopyCover`; `groundTint.litter`), with fresh coloured leaves in autumn; under pines a needle carpet in every season (`landcover.needles`, G of
  `world/ground-moisture.ts`). `groundTint.shade` darkens the floor under crowns and shuts that share of the sky light out (`CANOPY_FLOOR`,
  `engine/world-shading.ts`). The meadow scans carry the old tile's olive hue so each map's `groundTint` keeps its look. Chunks beyond the first LOD band use the cheaper `TERRAIN_FAR` material
  (`world/terrain-material.ts`): no relief, one tap per layer, no specular environment lookup.
  - Ground PBR (`GROUND_PBR`; `?groundpbr=0` turns it off to compare): each colour tile's alpha is the scan's roughness pattern around the flat
    terrain's mean (`ROUGH` in the bake); the normal tiles (`<layer>_n.webp`) are x | y as two grey halves (lossy WebP halves red / green, which bent
    the normals ~10 degrees). Terrain and gravel road use both within the relief distance (`setTerrainDetail`, 45 m on High) and fade to a flat 0.96
    roughness beyond it. Rule: the near detail must not shift the mean, or a band shows where it fades - the roughness mean stays the flat one, the
    albedo makes up the light a tilted relief facet loses (`/ dot( normal, nonPerturbedNormal )`) and the fade starts early (`RELIEF_FADE`). Dry
    gravel keeps half its specular (`GRAVEL_SPEC`, road and verge): the full grazing sheen turned the far road grey against the brown near road. Rebake: `python3 -I scripts/ground/bake.py sources/rally/polyhaven` (scans in `<id>/`, see its `DETAILS.md`).
- **Effects:** dust, haze and water splash (`game/dust.ts`; sprites fade into the ground or water under them, `floor`), gravel spray as tumbling stones
  (`game/gravel-stones.ts`), splash off wheels in water (`rally-game.ts` `emitSplash`), tyre marks (`game/tyre-marks.ts`) and a contact shadow under the car.
- **Car lamps** (`CarModel.setBrake(level, reversing)`, `part-materials.ts` `lamp()`, `cars/shared/lamp-halo.ts`): with the lights off a lamp is dark (by day
  too); on, it moves to its `LampNight` glow and gets a soft halo plus a camera-facing corona per lit lens. Brake and reversing lamps follow the pedal and
  gear R (in R the throttle key is the brake pedal). Red glows stay low and pure red because AgX turns a bright red salmon pink. Special cases: a centre-line
  piece (the third brake light) is split off at load (`lamp-islands.ts`) and lights with the brake only; `gltf.bootLamps` does the same for a boot-lid half
  (Bimmer GT2); `lamp()` `idleGlow` / `chamberGlow` and `gltf.tailHalo` cover sheet lamps and lamps with one glow map. At night `game/headlights.ts`
  `TailLight` adds two dim red spots under the model's own tail lamps (`CarModel.onTaillamps`; none on a rain / fog day) that follow the brake and tint the
  dust behind (`ParticleSystem.setTaillight`); a wet road shows each lit lamp as a streak (`game/lamp-reflections.ts`). Check lamps in the car viewer: `tod=1`
  (night; `tod=17.5` = evening) with `lamps=off|on|brake|reverse`, `beam=0` hides the beam, `quality=high` adds the bloom.

## Maps

Maps and stages: a **map** is the world (terrain, roads, land cover, scatter, buildings, environment: `maps/<id>/map.ts`); a **stage** (`StageDef`, the map's
`stages`, `maps/<id>/stages.ts`) is the event on it: name, tyre / gearing, `reverse` (driven against the road's direction), `timing` (start / finish /
splits), `closures` (barrier rows at side-road mouths, `stageMargin` = only along the stage), `cornerFans`, event `props`. Players only see stages; times
(`rally.times.<stage>`), release flags (`STAGES_LIST`), URLs (`?stage=<id>`; an old `?map=<id>` link is rewritten) and cards
(`maps/<map>/preview/<stage>.json` + one `<stage>-<season>.jpg` per season) are keyed by stage id; every map from before the split has one stage with the old
map id, so stored times kept their keys. The world never depends on the stage: `World(map, stage)` keeps `road` (geometry) and adds `stageRoad` (the road, or
its `reversed()` view) for timing, spawn, signs, fans, closures and the autopilot.

| map id      | name            | notes                                                                                                                                                                                 |
| ----------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test`      | Forest Rally    | procedural 1.7 km forest gravel stage, hairpin, crest jump, test pad                                                                                                                  |
| `ajvatovci` | Ajvatovci Hill  | real world (Ilinden, North Macedonia), 4.5 km old tarmac                                                                                                                              |
| `petralica` | Petralica       | real world (North Macedonia), 9.6 km mountain stage, 560 m of climb                                                                                                                   |
| `jackie`    | The Jackie      | real world (New York), 7.4 km parkway with bridges and a tunnel, on the v2 road engine (`world/v2/`)                                                                                  |
| `galichica` | Galichica       | real world (North Macedonia), pass road between Lake Ohrid and Lake Prespa, 3 stages (two run against the road); West released, East and Prespa test                                  |
| `vodno`     | Vodno Hillclimb | real world (Skopje, North Macedonia), 4.0 km hillclimb up Mount Vodno, whole suburb, ai-generated churches and summit landmarks, cross, mast, moving cable car, on the v2 road engine |

A map is `maps/<id>/map.ts` (gameplay and look) plus a baked `data.json` (`scripts/realmap/bake.py`: OpenStreetMap, ESA
WorldCover, elevation). Format and helpers: `maps/shared/`. World axes: +X east, **+Z south**. How to build and verify maps:
rally-maps skill.

**Lazy loading:** the registry (`maps/index.ts`) holds each map's light `MapInfo` (`<id>/info.ts` with its `stages` + the
small baked `route.json`: menus, stage select, URL defaults) and a dynamic import of the full `MapDef` (`map.ts` + `data.json` =
its own chunk, shared by every stage of the map). Menus use `STAGES` / `getStage(id)` (`StageInfo`); anything that builds a
`World` awaits `loadStage(id)` (`{ map, stage }`). Tests and tools that need every full map use `maps/all.ts`
(`ALL_STAGE_DEFS` = every map / stage pair). `info.ts` must not import `data.json` (the landmark code in `world/` imports map files
eagerly: they use `route.json` too); `tests/rally/map-registry.test.ts` checks the info against the full map.

**Map features** (all set in `MapDef`):

- **Terrain:** real heightmap (detail + horizon grids), cover splat, field patchwork, `groundTint` season look
  (`world/terrain-gen.ts`, `real-data.ts`). Grass moisture: greener in hollows and along water, straw on ridges and steep
  slopes - a baked map texture (`world/ground-moisture.ts`, `World.moisture`) + the slope in the terrain shader;
  `groundTint.moisture` sets the strength (0 = off).
- **Ploughed fields** (`landcover.fields.ploughed`, `ploughedRound`; Ajvatovci): furrows and the rough surface `plough`; `splat()` marks them with weights adding up to 1.1.
- **Field crops** (`landcover.fields.crops`, Ajvatovci): each field parcel's palette entry names the crop standing on it per season, and scatter rules with
  `crop` grow only there (`TerrainGenerator.cropAt`, not within 0.8 m of a parcel edge). Wheat is green and short in spring, ripe in summer and gone in autumn
  (stubble tint): cards to 90 m on WebGL, 2 m clear of the stage road. Corn (`corn`, `corn_row`; unused) stands in rows (`rows.fields`). Both are CC BY Sketchfab models (`THIRD-PARTY.md`) baked by `scripts/crops/bake-crops.py` into `crop-models.data.ts`;
  `bakeCropCards` (`engine/crops.ts`) renders the cards once per page. They are vertex-lit (`groundLitCard`, `engine/world-shading.ts`): only the shadow maps
  and the fog per pixel. Near detail is chosen by road distance, never camera distance (catalog `nearRoad`, `nearBoost`): grass is denser within
  `NEAR_BOOST_ROAD` m of the stage road.
- **Grass, weeds, reeds** (`engine/grass.ts`, `assets/builders/vegetation.ts`): crossed cards cut from seven atlases (`engine/plants/*.webp`, coverage mips)
  that `scripts/plants/bake-plants.mjs` renders from CC0 Poly Haven plant models (green / dry / spring grass tufts, the weed margin, nettles `tall_weeds`) and
  CC BY Sketchfab models by Nicholas-3D (`reeds`; `--sheets reeds` rebakes only that sheet; credits in `THIRD-PARTY.md` and About), and the woods' ferns (`fern`,
  `fern_autumn` = dead bracken toned by `pack.py` `bracken()`) from the CC0 Poly Haven Fern 02.
  Field ditches (`terrain.ditches`, opt-in per map and channel kind; Ajvatovci's drains and canal): a V ditch (`topWidth` across, a `bedWidth` bed `depth` down, `water` m of water, 0 = dry), earth in the bed and grass on the banks; on its `track` side a mown strip and a dirt track with two ruts (world/terrain-gen.ts `ditchProfile`). `reedBed`: the reed bed in the ditch (world/reed-bed.ts: crossed cards with gaps by `cover`, never above the ditch lips, within `reach` of the stage road; from 100 to 360 m a far bed of five card rows); scatter rules with `ditchTop` stand reed cards through it with level tops above the bank line, `channelSide` keeps a rule to one side. Its plants by season: Ajvatovci's `canalGrowth` (`maps/ajvatovci/map.ts`; sheets recoloured by `scripts/plants/bake-seasons.py`). Murky water: `environment.waterMurk` (world/water-mesh.ts).
  `SHEET_GAIN` brings each sheet into the measured colour bands (a test checks) and `GRASS_CARD_ALPHA` sets the card cut. Keep
  grass at two variants (it draws as a variant set). A stage loads only the sheets its season's assets use (`plantSheetsReady`, `assetIds`).
  WebGPU has no grass, wheat or reed cards (but in ditches): the ground's shader has the short grass (`world/shader-grass.ts`), and the graphics card places every tall blade (`engine/gpu/blades.ts`, `world/shader-plants.ts`), shaped per map by `MapDef.grassCover`: `turf` (short grass), `mown` (strip beside the road), `mix` (forbs, flowers, oats, dead stems).
  WebGL has cards, spread evenly by a low-discrepancy sequence.
  Meadow patches (`world/meadow-patches.ts`, catalog `patches`): a seeded noise field makes the grass yellower / paler or deeper green in 5-30 m
  drifts (per-instance colour over the fine `tint` jitter) and picks the variant (0 = the drier look). `tall_grass` = knee-high seeding grass (the
  scans drawn tall, a green base in lush patches) on uncut verges and in fallow stands, summer and autumn (`seedingGrass`, `maps/shared/seasonal-grass.ts`). `ScatterRule.stand`: no bald spots, blades only.
- **Vineyards** (`engine/vines.ts`): canopy cards painted per season from the trees' lobed leaf sprays (`trees/leaftex.ts`)
  as canes rising from the cordon, in the trees' colours (`LEAF`); trunks and cordon arms wear the trees'
  scanned cedar bark (`vineBarkMaterial`).
- **Horizon backdrop** (`horizon`, real maps): the land ~25 km around the map (terrain + land cover from Terrarium / WorldCover, no roads or buildings), baked
  by `scripts/realmap/horizon.py` into `<map>/horizon.json` and drawn behind everything with its own far plane (`world/horizon.ts`; cut away inside the
  streamed terrain). A grid may be off-centre and non-square (`horizon` `extent` in the bake config: Vodno reaches 50 km north, 16 km south). Catalog assets
  named in `FAR_LANDMARKS` (the Vodno cross and mast) are also drawn there with their last LOD. Its woods are shaded per pixel (`LAND_DETAIL`) in the stage's
  crown colour (`setForest`, `canopyTone`) and match the map's own forests through the far forest's canopy map. A far river (`HorizonDef.rivers`,
  `scripts/realmap/rivers.py` after horizon.py) is one flat ribbon over the finest grid (`riverGeometry`; Vodno: the Vardar). `skyline` (`SkylineBuilding`)
  adds the city's tall buildings beyond the baked area (Vodno; one draw, `skylineGeometry`).
- **Cable cars** (`aerialways`): a gondola line from a polyline - pylons on its vertices (`pylonsAtVertices`) or evenly spaced (taller
  where the slope asks), two ropes in a sag parabola, cabins running the loop (`world/aerialway.ts` pure layout + `cabinPose`, test;
  `aerialway-mesh.ts` one instanced mesh moved when drawn; asset `gondola_pylon`).
- **Corner fans** (stage `cornerFans`; `world/corner-fans.ts`, `World.cornerFans`): small groups on the inside of tight corners along the whole stage: red /
  white tape (always a chain of posts ~5 m apart with a `tape_span` tied between them, tilted to the slope; a blocked post splits the run and a lone post is
  dropped, `world/tape.ts`; the roadside `tape_post` rules and service-park lots use the same), spectators (some waving their map's own hand flag,
  `MapDef.country`, or a plain colour flag, never another country's) + visitors, a marshal, 1-2 photographers, flags; marshals at every side-road mouth, 5
  photographers each at start and finish (people are capped on purpose: `DEFAULT_FANS`, `SHOOTERS`, `END_PHOTOGRAPHERS`). People animate
  (`world/people-anim.ts`, run by `RallyGame.frame`): within 45 m they turn to watch the car, photographers (75 m) keep it centred; hand flags wave in the
  `people_flag` shader.
- **Service park** (stage `servicePark`; `world/service-park.ts`, `World.servicePark`; per map `maps/<id>/service-park.ts`; tests `service-park`,
  `parc-ferme`): team bays on levelled gravel lots with a truck / van, team cars on ground sheets, tents, props, crew and guests, plus tape, a crowd and a
  start control. Assets: `assets/builders/service.ts` + `teams.ts`; the props are NVIDIA SimReady scans and Poly Haven models baked together (`simready.ts`:
  tool chest, tyre racks, jack, axle stands, flood light, extinguisher, wheelbarrow, hand truck, ladder, bin, table and chairs, generator, jerrycans); team
  trucks, vans and the catering van are the background models in team paint plus side stripes.
  - **Lot** (`ServiceLot` in `maps/shared/types.ts`): a rectangle levelled by a `terrain.pads` entry (`servicePad` in `maps/shared/service-lot.ts`; `apron`
    levels the strip to the road, `level` fixes a flat field). `cars` = team cars wanted (a works bay holds two), `semis` = team lorries (`service_semi`)
    behind one row of bays, `links` = dirt links across the verge (`linkPad`: a gravel ramp up to the road, 5 m wide; tape, crowd and press keep off them).
    `mechanics` [min, max] makes a lean lot (no crew / drivers / guests / aisle visitors), `crowd` and `press` set the spectators and photographers along the
    edge, `showWithin` draws the lot and its park cars only within that many metres of the camera (`ScatterInstance.showWithin`).
  - **Parc fermé** (`ferme`): a row of team cars, noses to the tape, on a lay-by behind the start (`ServiceLot.bays`), each with its crew and, on a lot 12.5 m
    deep (`TENT_DEPTH`), its team tent and tool chest. On a street (Jackie, Vodno) the lot lies over the road (`paved`, no pad) and `parallel` parks the cars
    nose to tail along the kerb with a 3 x 6 m tent behind each.
  - **Park gates** (`ServicePark.gates`, stage terms: metre along, two lateral ends): a barrier row across a side lane the crowd stands in, at the
    nose of its kerbed island beside the start (Jackie); the park's people and the corner fans stay on the near side (`World.pastGate`).
  - **Recovery truck** (`ServiceLot.tow`): `service_tow` (dump cab + roll-back deck, `build/truck-backs.ts`) and a marshal in a 9.5 m stretch at the lot's far
    end; make the lot that much longer.
- **Park cars**: `team_car` only places the car and its collider. The car is a real released model at low quality
  (`world/park-car-mesh.ts` `ParkCars`, owned by `InstanceStreamer`, `streamer.ready`): `public/models/cars/<id>_park.glb`
  (`scripts/car-model/park-lods.mjs`: body LODs of about 7.5k / 2.3k / 1.1k triangles, three rims) in the team's livery (car's own
  painter, one texture per car and team), two draw calls per car; a raised car stands on axle stands (`tyre_stack` beside it). Models
  load near the park and are freed far away (`parkCarsPlan`). Tests `park-cars`, `car-glb-meshopt`.
- **People** (`assets/builders/people.ts`; credits `THIRD-PARTY.md`): close up (LOD 0 / 1) a person is one of the MakeHuman cast (`people-cast.ts`:
  13 bones + 2 collarbones, one WebP atlas, brows and scalp painted in; posed by `people-body.ts`), baked by `scripts/people/cast.py` (MPFB; `cast_list.py`)
  and `pack-cast.mjs` (`people-cast.data.ts`, ~9 MB). LOD 2 / 3 are code-built stand-ins in their colours. Test `people`.
  - **Spectators**: `variant % 15` = person, `% 8` = pose, from 60 in jackets; tops and trousers vary (`wear`). Low fans (`settleLowFan`) sit only on falling ground, else squat; only
    their heads follow the car. `dressForAir` (stage `temps`): under 18 deg C no bare arms or legs, under 8 deg C jackets. **Staff**: kit is baked neutral
    with a mask (`scripts/people/uniform.py`), painted by `castMaterial`. **Visitors**: 12 personas. Only the seated crews still use `people-tailor.ts`. **Printed tops** (`assets/shirts/`): the plain light tops show the stage's event logo or a car-livery design, repainted on their atlas at load.
  - The two detailed levels are `lazy` (`LodSpec.lazy`, tens of ms per person) and built in workers (`people-worker.ts`, `people-pool.ts`: geometry only, each
    part tagged with its material's look), not per variant at load. The load builds what the spawn view needs (`world/people-warm.ts`) and one warm variant
    per material (`AssetMeta.warm`; a test checks no other variant adds a shader); while driving `InstanceStreamer` (`prefetch`) asks for the levels ahead of
    the car, nearest first (`world/build-queue.ts`), and draws the next cheaper LOD until one is there. Built levels are capped (`LAZY_BUDGET`, 48 MB): idle
    ones the car left ~600 m behind are dropped, least recently used first (`InstanceStreamer.evict`), and rebuilt if needed.
- **Guard rails** (`barriers`): continuous swept rails / Jersey walls by distance; `hairpinRails` (`maps/shared/real-map.ts`)
  puts them on the outside of every tight bend of a mountain road (Galichica). `rusty: true` = weathered brown steel (Vodno).
  `MapDef.dropRails` derives more (`world/drop-rails.ts`): wherever the carved ground falls more than `minDrop` m within `within`
  (3) m of the verge; the map's own `barriers` (hand, hairpin, OSM-mapped `barrier=guard_rail`) win on their side and stretch,
  and a derived run ending within `gap` of one carries it on (its steel and offset, no gap).
  `tiers: 2` = a second beam; `dropRails.exclude` = spans with no derived rail. The rail is a double-sided two-rib W-beam sheet, each face lit by its
  slope (`RAIL`, `world/barrier-mesh.ts`), its colour times the `barrier_rail` weathering map (grime, streaks, rust bleed). Trees
  and shrubs stand `RAIL_CLEAR` past a stage-road guard rail (`ScatterContext.railAt`). Kinds `edge` (a flush pale concrete strip
  along the asphalt, `width`, default 0.5 m) and `gutter` (`cobbles`: a stone dish) have no colliders; under an `edge` strip and a
  `gutter` closer than 1 m the verge is held level with the road edge (`TerrainGen.edgeVergeAt`), so no bank cuts through them.
- **Fill banks** (`RoadDef.fills`, `TerrainGen.carveRoad` / `paintFill`): the valley-side mirror of `rockCuts` - where the land 5 m
  past the verge lies `minDrop` m below the road, the verge holds to its rim and a straight `slope` bank of stony earth falls to the
  land (no ditch). With `dropRails` the rails stand on its rim (Vodno).
- **Farm verge** (`RoadDef.verge`, `TerrainGen.carveRoad`, shape `FIELD_VERGE` in `world/verge-relief.ts`; Ajvatovci): past the
  shoulder the grass is not flat - hummocks (to ~10 cm), the ditch's spoil / plough's headland ridge (to 25 cm) on the field side in
  stretches, the road ditch silted or dug out along the road (`ditchVary`), filled in and worn on the inside of tight bends. Fades
  out at side-road mouths, bridge ends, cuts and fills; built-up covers (`flat`) keep half-height hummocks only. The car feels it. `straw`: dead grass mat at the asphalt, drawn only.
- **Field relief** (`TerrainDef.fieldRelief`, `TerrainGen.fieldReliefAt`; Ajvatovci): swells ~9 m across (about +-5 cm); wheat parcels
  add the plough's lands (5 cm ridges ~14 m apart along the strips) and a +10 cm balk along parcel edges; meadow covers
  add tussocky hummocks 1.5 - 3 m across (about +-6 cm). Added before the roads are carved (stage line unchanged), flat on pads and near channels.
- **Cuts** (Vodno): `rockCuts.stretches` (rock faces only there, `RockLook` tone, own `foot` (or [along, foot] points), `maxFace`,
  `mouth` = how close it runs to a side road; `walls` = low retaining walls); `earthCuts` (a steep dug bank where the land rises; `cover` / `covers` = `bare` | `scrub` | `grass`, the
  scatter roots on a covered face; `exclude` takes an optional side); `cutWalls.weathered` (cast panels, streaks, moss; `fence: false` = nothing on top).
- **Verges**: `gravelVerges` (grit painted and driven as gravel), `softVerges` (a grass or leaf-litter verge), `litter` (a leaf-litter
  band at the edge, weighted by the canopy). `MapDef.openGround`: outlines the scatter plants no trees, bushes or rocks on.
- **The climb**: `RoadDef.climb` (`Road.gradeClimb`) fits a stretch's height line to never fall (grade between `minGrade` and
  `maxGrade`, `lift` raises where the data reads low).
- **Road paint**: markings `patch` (`dim` = a duller re-laid lane, `cracks` = an alligator crack field, texture `road_cracks`) /
  `stripe` (white or `yellow`); asphalt tile lines take `worn` (`gen.js`).
- **Roadside stands**: `ScatterRule.along` limits a rule to stretches of the stage road, optionally one side (`[from, to, side]`);
  such a rule only runs in the chunks beside them (Vodno's walls of growth at the kerb, `WALLS` in its `map.ts`).
- **Culverts** (`MapDef.culverts` = `maps/<id>/culverts.json`, baked by `scripts/realmap/culverts.py`; `world/culverts.ts`,
  `culvert-mesh.ts`): where a drainage line of the elevation data crosses the stage road, a concrete pipe with a headwall, wing walls
  and an apron at both ends, the gully carved to and from it (`TerrainGen` after `carveRoad`, never on the road or its verge: no
  times bump), a few stones at the outlet. Sized and placed against the carved ground on first use (`gen.culverts`). In rain they run
  (`world/culvert-water.ts`): a muddy ribbon through each pipe and down the gully, lowered by the weather in the shader (none when dry).
  A side road, trail or railway that fills in a ditch gets a plain pipe (`world/ditch-pipes.ts`).
- **Ground depth** (opt-in, `GroundTint.depth` 0..1, Rattler): hummocks (~3 m), tussocks (~0.9 m) and clumps (~0.3 m) in the
  soft ground (grass, litter, soil) from three `tMacro` reads (a blob is 1 / (4 x scale) m): a bump added to the relief, darker
  hollows, and where the tussocks part the sward thins over old litter and a little soil (our own scans, no recolour); soil
  patch edges break up the same way (`terrain-material.ts` `uDepth`). Pair it with a low `terrain.layers` hummock layer (1 m
  grid, physics follows it) and floor scatter near the road (limbs, root flares, logs, stumps, green weeds). Scatter
  `span` lays a long prop (a log) on the ground at both ends instead of tilting it to the normal under its middle.
- **Natural ground** (opt-in, `TerrainDef`): `talus` paints bare stony ground on natural slopes in its `slope` range (judged on
  the elevation data, `paintTalus`, cached on a 4 m lattice; coarse far terrain tiles paint the face only) and scree up to
  `reach` m below them, less under a closed canopy; `streamBeds` lists the
  channel kinds whose bed is pebbles and stones. Scatter `minSlope` puts crags and loose rocks on the steep ground only.
  `rubble` lays patches of broken stone at the foot of the stage road's cut banks (below the `rockCuts` faces, or any steep
  bank: `TerrainGenerator.rubbleAt`); `bankShade` darkens hollows and bank feet (ambient occlusion of the 1 - 4 m relief,
  `heightfield.ts` `bankShade`). Both are baked per vertex of the near (1 m) terrain into its `ground` attribute, so only
  the near material draws them (none past the first LOD band). Cost: the rubble scan is read only inside a patch (elsewhere one
  varying and a multiply); one more ground layer (~1.7 MB GPU with mips); `bankShade` needs ~25 % more height samples per 1 m
  chunk (a 4 m ring round it) and `rubbleAt` runs within 5 m of the road. Both are off unless the map sets them, and
  the chunks are built in the terrain worker (on the page, time-sliced, where that is not ready, late or failed).
  Rock bands: a scatter rule with `outcrop` (asset `rock_outcrop`, two CC0 Poly Haven rock-face scans, `scripts/rocks/bake-outcrops.mjs`)
  grows a row of pieces along the contour from each point (`world/outcrops.ts`): faces down the slope, leant back, open backs
  buried, the row ends where the slope eases under `minSlope` or at the chunk edge (Vodno: the steep spurs).
- **Generated trees' leaves** (`trees/leaves/<style>.webp` + `-n.webp`, `scripts/trees/bake-leaves.py`): the broadleaf and
  pine sprays are photo crops of the same LOLIPOP packs' leaf textures (normal + thickness from the pack normal map), decoded
  in the tree worker (`trees/leafphoto.ts`; `scripts/trees/dim-leaf-stems.py` dims their pale stems so they read as twigs, not gold branches); node tests, vines and the narrow / juniper styles keep the drawn atlas (`leaftex.ts`).
  Shading (`trees/materials.ts`): each card's value (+-15 %) and hue spread round its tree's tint, seeded by its centre
  (`CARD_VALUE` / `CARD_HUE`, vertex only), so a crown is never one flat tone; inside a card a smooth hue / value pattern
  over the atlas (`LEAF_HUE` / `LEAF_VALUE`, patches of two or three leaves, no texture fetch, faded out where a pixel spans
  a patch) sets leaf against leaf. The atlas is near grey, so the colour is the species palette's (`foliage.palette`):
  summer broadleaf palettes (and the green stops of the spring / autumn ramps, `trees/seasons.ts`) sit at hue ~110-125
  (CIE LCh), chroma ~25-40, like sunlit leaves; conifers stay bluer and duller; spring's fresh greens no lighter than
  L* 44. On a season ramp a leaf mixes its two neighbouring colours, but picks one where they are far apart (`RAMP_PICK`
  in `trees/mesh.ts`: green leaf or yellow broom bloom, never a muddy mix); blossom is not drawn (petals on leaf cards
  read as dead leaves). A sprite's own crown shades it by its depth along the sun in the crown's ellipsoid
  (`fitShadeCrown`: the radii that hold most of the leaves, so one long limb does not size it); near the camera half of
  that is a seeded sun-fleck-or-shade roll per card (`DAPPLE_MIX`). The light through a back-lit leaf (`FOLIAGE_TERM`)
  is its albedo less most of the blue: yellow-green. Seen from below a card shows a share of its leaves' paler underside (`vTreeUnder`, `UNDER_MIN`..1 per card). Impostors (far forest too) shade their crown like the
  far sprites: the light through the crown's ellipsoid to the pixel's baked point (`IMPOSTOR_SELF_SHADE`), on the sun and
  the sky, so a far tree has a darker heart and underside; their third atlas layer holds the sprites' thickness and AO
  (the AO darkens the sky light only, as on the sprites).
- **Hero trees** (`pack_pine` / `pack_oak` / `pack_fir` / `pack_birch` / `pack_maple` / `pack_elm` / `pack_willow` / `pack_lilac` /
  `pack_bush`, `assets/builders/tree-packs.ts`): CC BY pack models, kept in the catalog but used by no map (every map grows
  generated trees only; they cost too much). The hooks stay: `MapDef.heroTrees` (a share of a species' scattered trees near
  the road as a pack kind; the map's `packs` in `maps/index.ts` load them), `realTrees.near`, a scatter rule naming a
  `pack_*` asset. Size ladder: `.claude/reference/trees/Placement.md`.
- **Stands** (generated trees; worked example Vodno `map.ts`): woods are layers, not lone trees - an overstorey (Vodno: tall
  black pines sized by the canopy model's stand height), a 4-10 m broadleaf middle layer and shrub thickets within `UNDER`
  m of the road, every age in one stand (the age ladder). Scatter tools: `mask.group` (rules on one clump field: mixed
  thickets; `invert` = the ground between: pine blocks with broadleaf between), `contour` (strips / planting rows along the
  contour: Vodno's logged slope regrowth), `lean` (stems within `within` m tilt toward the road, also on `realTrees`),
  `fieldEdge` (within [min, max] m of a field parcel's edge: Petralica field-edge tree bands; with a `mask` so only some
  boundaries carry one). `minRoadDist` / `maxRoadDist` past the road query's ~35 m reach use a coarse distance field
  (`farRoadDist`, to 260 m).
  `forestEdge()` (`maps/shared/forest-edge.ts`) adds the verge belt: thicket / hazel / bush clumps and leaning young trees.
  Nothing grows on a rock cut's face, and no tree stands where its crown would hang over one (`ScatterContext.cutAt`,
  `world.ts`: carved below the land where `rockCutWeightAt` says cut; `CUT_CROWN` toward the road).
- **Piles** (`maps/shared/piles.ts`): sand / crushed-stone / spread heaps for road closures, depots and sites - shape, scanned
  material (kit keys `sand` / `aggregate`, spill `sandSpill` / `stoneSpill`), weeds, colliders; a landmark builds them into its bucket.
- **Forest-floor debris** (`forest_stump`, `forest_log`, `forest_trunk`, `forest_branches`, `forest_roots`; `simready.ts`): CC0 Poly
  Haven scans, bake group `forest` - the one group that keeps its models' own colour + normal maps (option `gain` warms a pale scan; atlas
  `engine/props/simready-forest.*.webp`, `debris` material). A map lists `'forest'` in its `models` and scatters them; sunk into
  the ground, colliders on the stump, log and trunk only.
- **OSM features** (bake `osm.features`, `data.json` "features", `MapDef.features`): park furniture, gates / blocks / bollards,
  single trees, signs and fence / wall / kerb / guard-rail lines within the corridor; a map landmark places them (Vodno:
  `vodno-osm-features`, built from the map in `world/landmarks.ts` `FROM_MAP`, after and around the hand-built ones).
- **Scatter area** (`MapDef.scatterBounds`): narrows where trees / bushes / rocks are generated (any side of `bounds`) - for land no
  camera can see (Vodno: nothing south of the ridge). A way merging into another at a shallow angle sets `PathDef.mergeTaper` (its end
  narrows to a point) and `joinsUnder` (its ribbon lies under the other's).
- **Road textures** (`RoadDef.texture`, per stretch in `sections`): gravel `road`; the tarmacs `road_tarmac` (Poly Haven Asphalt 04 scan, CC0, with hairline
  cracks and faint tyre / oil marks: Petralica; scan in `sources/textures/asphalt_04/`, see `PHOTOS` in
  `scripts/asphalt/bake.mjs`), `road_tarmac_kerbed` (no edge grit: Ajvatovci's kerbed start street), `road_tarmac_lines` (white edge and centre lines) and
  `road_tarmac_plain` (no lines: Vodno's crossroad, where the road paint lies over it), `road_tarmac_new` (fresh dark asphalt: Vodno's re-laid road), `road_tarmac_new_plain` (the same without lines or edge grit: the big hairpin's junction, where every line is the landmark's paint); `RoadDef.tone` darkens a map's baked tarmac and `sections[].tone` one stretch of it (`setRoadTone`, `engine/road-surface.ts`); `road_parkway` and the city asphalts (`road_city`, `road_street`,
  `road_street4`, `junction_asphalt`). `road.paving` maps: own tiles and wear, `engine/paving.ts`.
  - The asphalts (near, WebGPU: plus a scan's stones, `grain`) are baked images: `engine/asphalt/<id>.<size>.{color,normal,rough}.webp` from `scripts/asphalt/bake.mjs` (`gen.js` tiles in headless
    Chromium; committed, rerun after changing it). High loads the 1024 px set, Medium / Low their own 512 px set.
    `engine/road-surface.ts` loads them (the play page preloads the map's sets) and `getRoadMaterial` puts them on the road: colour + a normal map with the
    roughness packed in its alpha + a tone shader (blotches and streaks that never repeat). A
    new asphalt id = a `gen.js` preset, `ROAD_SURFACE_LEN` (same `len` as `texLength`; a test checks) and a rebake.
  - Rally-worn tarmac (`world/road-wear.ts`, the stage road's `WEAR_TEX` tarmacs): per-sample masks in the `rwA` / `rwB` vertex attributes,
    drawn by the asphalt shader - a light film of earth on the inside of some hairpins (under ~40 m radius, not on decks, kerbed
    streets or behind barriers), rubber on the braking line, mud out of dirt tracks; scanned patches and cracks: `stage-wear.ts`, `v2/mesh-wear.ts`, `crackClimb`. Visual only.
  - The gravel road (`road`) is not baked: it is the terrain's own gravel layer in world space (`world/gravel-road.ts`: the same taps, brightness variation
    and relief rule as `world/terrain-material.ts`, so road and verge are one surface) with two wheel tracks along the line cars drive (`drivenLine` in
    `world/road-mesh.ts`), the loose gravel pushed aside (a ridge between the tracks, a berm along each edge), water standing in the tracks when wet, and an
    edge that thins out into the verge (dithered; the ribbon is opaque and drawn before the terrain, so the terrain under it is not shaded twice). The gravel
    tile is darker and browner than the scan (`GRAVEL_LUM` / `GRAVEL_TINT` in `scripts/ground/bake.py`; `GROUND_MEAN.gravel` follows): compare it with the
    verge in the map viewer (`along=300&zoom=0.2`) after changing the tile or either shader. Near the camera it takes the scan's normals and roughness
    as the verge does (the packed tracks flatter and fully rough). The road bed has lumps and dips in the same order as the car's
    own bumps (`surfaceBump`, gravel 15 mm). Under tree crowns the ribbon carries the verge's own floor litter (`world/road-litter.ts`): drifts along the edges
    and on the loose ridge, thin across the rest, none in the wheel tracks.
- **Road litter** (`world/road-litter.ts` `rlLitter`): fallen leaves / needles on every road under the crowns, the terrain's own litter
  (`wsCanopyCover`, `groundTint.litter` by season, pine-needle share, autumn leaves). Each road shader gives the mask: gravel (edges, ridge, not the
  tracks), stage asphalt (`road-wear.ts`: edges and centre, not the four wheel paths), v2 paving (a flat scatter: highway 0.12, street 0.3,
  sidewalk 0.6, `world/v2/mesh.ts`). `RoadDef.roadLitter` scales it per map, `climb` ramps it with the height above the stage start (Vodno).
- **Road paint** (`RoadDef.markings`): lane lines (solid or dashed) and left / straight arrows as thin meshes over the road
  (`world/road-markings.ts`: `roadPaint` is the pure geometry, `roadMarkingsMesh` the meshes; textures `road_paint`,
  `road_arrow_left`, `road_arrow_straight`). Positions are measured from the road's left or right edge, so a lane keeps its
  place where the road widens on the other side (Vodno's crossroad: `maps/vodno/crossroad.ts`).
- **Other roads** (`paths`): tarmac ribbons, dirt paint or canals with their own surface; side roads carved with grade limits and extended to meet the stage
  road, the stage's `closures` close the mouths (`world/junctions.ts`). Dirt tracks / paths are painted into the splat (`splat` `minPathHw` keeps them lines
  from afar) and drawn as gravel ribbons too on maps with `trackRibbons` (a foot way, <= `FOOT_WIDTH`, is worn earth with
  stone patches and roots); `pathProfiles` overrides the height-line smoothing / grade per OSM kind
  (`PATH_PROFILE`). The baker splits an OSM way where it folds back (> 120 deg) or revisits one of its nodes; a ground way under 15 m anchored at both ends is
  one straight ramp (`SHORT_JOINT`).
  - Paved mouths (plain tarmac side roads and city streets, not on a plaza) get rounded corners (`junctionFillets`, drawn with the street ribbons in
    `road-mesh.ts`): every surface there blends into one world-aligned asphalt (`JUNCTION_ASPHALT` in `junctions.ts`: `road_tarmac_junction`, Vodno's
    `road_tarmac_plain_junction`; a square tile with no wheel paths, edges or lines, sampled by world XZ, weight in the mesh's `jw` attribute;
    `junctionMouths`) within 6 m, or 2 m where painted lines end at the mouth, with the dusty edge band running round each curve. On `cityStreets` maps the
    sidewalk turns round each corner onto the stage road edge, its kerb dropping flush there (`mouthCorners`, `StreetDetail.returns`).
- **Road slab** (`world/road-slab.ts`, every map): roads are a layer laid into the ground, not a texture on it. The drawn terrain is cut
  under the stage road, the ribbon side roads / tracks and the paved mouth corners (`RoadSlab.sink`, `TerrainGenerator.meshHeight`; `SLAB_SINKS`:
  6 cm under asphalt, 2 cm under gravel / dirt), easing in over the first metre inside the edge so the 1 m mesh dips under the road,
  not beside it. Physics and placement keep the uncut ground. Each ribbon edge has a skirt `SKIRT_DEPTH` deep (the slab's side), which the road
  shader darkens by the face's own slope (`road-surface.ts`); none where the edge meets another paved surface (`RoadSlab.paved`: roads
  join flush) and none round the mouth corners (their dust strip is the edge). The cut fades to 0 over 6 m onto bridge decks and plazas.
- **Water:** canals / drains / rivers (`paths` surface `water`) and `lakes`, with real banks and water physics
  (`world/lakes.ts`, `water-mesh.ts`). `Lakes.query` reads only the outline edges near the point (a 16 m grid per outline): exact `sd` within
  `LAKE_REACH` of the shore, `-LAKE_REACH` further inside (every user stops at `LAKE_SHELF`); test `lakes-index`.
- **Railways:** OSM tracks as `rail` paths with a drivable ballast hump, rails and catenary (`world/railways.ts`, `rail-mesh.ts`);
  the bed is the `rail_track` canvas (sleepers, rust) with the gravel ground scan's stones between the sleepers.
- **Buildings:** placeholder boxes with stable ids (`buildings.csv`, viewer `?building=N`) or mesh buildings from the real
  footprints (`world/building-mesh.ts`). Box houses take wall / roof scans from one texture array (`engine/house-walls.ts`, UVs from the
  instance scale in the shader, which also keeps eaves, chimney and windows at their real size on any footprint; tiles in `engine/facades/`, `scripts/facades/bake.py`). A house is three instances (`world/buildings.ts` `buildingInstances`): the box, `house_windows` repeated along its walls and `house_door` on the ground at the front wall (downhill, else facing the nearest road). On Galichica / Petralica the share of rubble-stone houses
  grows with height (`buildingInstance`). New York houses: `world/period-building.ts`.
- **Stage signs:** gantries (sandbags, guy lines, a `generator` blower) and split boards from the stage's `timing` (`world/stage-signs.ts`); boards 25 cm off asphalt, 50 cm off gravel (`StageDef.boardGap`), knocked over by a car.
- **Terrain by hand:** `terrain.pads` level the land round a lot (along the road: `frontage` + `lift`) or a house on a slope (a terrace: `PadDef.level`); the
  road's carve wins near the road, except under a `hold` pad (applied again over the road's embankment: a lot under the road behind a wall).
  A numeric `level` is a fixed height; a `ramp` slopes a pad (eased, or `linear`), also on top of a fixed level. `terrain.meshSink` moves only the
  drawn terrain mesh (not the physics ground): Vodno sinks it at its lot and garden walls, which the 1 m mesh cannot step at. `road.cutWalls.range` limits the sheer, walled cut to one stretch (Vodno's concrete wall at the first crossroad:
  `maps/vodno/crossroad.ts`); `cutWalls.solid` holds the cut tight (a thin coping) and gives the face box colliders (`world/cut-wall-colliders.ts`), so a car
  stops at it. `routePoints` takes a sideways shift (a lane added on one side). `MapDef.treeSetback` keeps the solid trees back from the road's edge along a
  stretch; `MapDef.treeCrownClear` (Vodno: 1.5 m) re-poses any tree whose low leaves (under 4 m) would reach that far past the road's edge (`lowOverRoad` in
  `world/scatter.ts`), so no limb hangs over the road.
- **Landmarks:** hand-modelled lots on graded pads that replace the placeholders, hooks `surfaceAt` / `keepsClear` / `groundOverride` (`world/landmarks.ts`,
  `pads.ts`; Ajvatovci `start-row`, `hilltop`, `station`; Vodno's car parks, gate, start-street flats and wall, and the brick hotel behind the side street at
  the first crossroad: `maps/vodno/landmarks/`, `start-blocks.ts`, `start-wall.ts`, `hotel.ts`). A `PathDef.bare` street gets no kerbs / sidewalks / lamps
  inside `cityStreets` reach.
- **City maps** (Jackie v1, retired; the code is kept for the next city map): one-way carriageways, bridges and decks, portals, junction plazas, parkway lanes, continuous
  barriers, retaining walls, gores, overhead signs, kerbs / crosswalks / lamps, parked vehicles (`world/bridge-mesh.ts`,
  `portals.ts`, `plazas.ts`, `parkway-lanes.ts`, `barriers.ts`, `cut-wall-mesh.ts`, `street-detail.ts`). Streets with the
  street model (`PathDef.layout`) get a paint layer (`street-markings.ts` lines, `street-glyphs.ts` stop bars / arrows / bike
  symbols, `merge-paint.ts` at carriageway splits), measured sidewalks, tree lawns and driveway kerb cuts; `terrain.lotYards`
  greens the yards; `overheadSigns.splits` puts guide gantries over an interchange. The height grids drop one- and two-cell
  crests (`deRidge`, `world/heightfield.ts`): a row of spikes where two terrain carves leave a thin strip between them.
- **Surveyed heights and walls** (Jackie v1, retired): `road.heights`
  (spot elevations on the stage road, `Road.applyHeights`), `streetHeights` (`TerrainGenerator.spotCorrections`),
  `road.bridgeClearance` and a span's `clearance` / `ramp` / `open`, `retainingWalls` (terrain step `applyWalls` + the wall in
  `cut-wall-mesh.ts`, `world/retaining-walls.ts`), measured bridge outlines (`decksInOutline` in `maps/shared/deck-fit.ts` +
  `deckStructures`: every street inside is deck, on one plane through the spots, `TerrainGenerator.onDeckStructures`).
  Test: `deck-fit.test.ts`.
- **Junction cores** (`junctionAreas`, `world/plazas.ts` `insideCore`): one source (the survey's street surface), no ribbons or paint
  inside; the streets leading in get a crosswalk at the core edge (`street-detail.ts`). `ribbonAreas` keep the ribbons.
- **Network rules** (all maps): a side road is never joined to the stage road across another carriageway / parkway lane or a
  street running alongside it (`connectPaths`); on a city map a street alongside never breaks the stage road's barrier (only
  ramps / parkway lanes merge in); lane paint stops where another street crosses or meets at its level (`road-mesh.ts` `crossed`); the barrier
  breaks over a gore wedge and starts behind its crash cushion (`gore.ts` `inGore`); a twin deck end that continues into another deck
  is not grown (`alignTwinDeckEnds`); no shoulder gravel under the middle of a stage-road span (`TerrainGenerator.splat`).
- Plaza queries look only at the plazas listed on a 16 m candidate grid (`Plazas.candidates`); same answers as a loop over all.

City-map rules (streets keep their own height line, no terrain through decks, bug-fix workflow): rally-maps skill "Bridges and
underpasses". Tests: `tests/rally/` `bridges`, `city-maps`, `junctions`, `side-roads`, `water`, `railways`, `stage-signs`.

## Road engine v2 (`world/v2/`, maps with `MapDef.network`)

A map with `network` gets every road from one model instead of the per-feature rules above (`jackie`, `vodno`, `ajvatovci`; one junction of `galichica`; the other
maps run the per-feature rules above). Plan + research: local `sources/rally/ROADS-V2.md`. The data shape is the switch: `World` / `TerrainGenerator` build a
`Network` when `map.network` is set, and `road-mesh.ts` draws it (`v2/mesh.ts` `netGeometry`, then `netMeshes` for the materials) instead of the stage / path ribbons.

| Step      | File                         | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| import    | `scripts/realmap/network.py` | OSM ways -> `network.json`: junction-to-junction edges (way joints chained away, a tunnel is its own edge), nodes with OSM ids, per-segment tags, the stage route                                                                                                                                                                                                                                                                                                                                                                                                 |
| survey    | `network_survey.py`          | config `survey`: `surveyWidth` per edge (NYC roadbed minus medians, curb to curb), `stage.widths`, `survey.heights` (spot heights), `survey.walls`, `survey.lidar` (1 m lidar ground tiles in `data.json` + lidar spot heights on the roadbed near the stage, one source per area); `--survey-only` re-applies it without an OSM fetch; `--city-buildings` adds the NYC footprints the bake lacks (`buildings.city_buildings`)                                                                                                                                    |
| patches   | `v2/patches.ts`              | `network-patches.json`: `moveNode` (`hold`), `holdLine` (an edge keeps its traced line), `plainSide` (no kerb or planted strip on a side, paving widened by `apron`, on to a stage barrier within `gore` m and a `step`), `streetSide` (never a median strip), `sideWidths` (measured pavement and walk), `dropEdge`, `addEdge`, `setTemplate`, `setLanes`, `pinHeight`, `roofLevel` (the street over a bore's openings), `holdHeights` (an edge's own heights), `setStructure` (edge `stage`: the route's own OSM spans) by stable id (unknown ids are reported) |
| templates | `v2/templates.ts`            | cross-section per OSM class and region pack (`nyc`, `mk-rural`): lanes, parking, shoulders, kerb, lawn, sidewalk, paint, barriers, daylight rule, design grade                                                                                                                                                                                                                                                                                                                                                                                                    |
| props     | `v2/props.ts`                | roads 2.5: what a road is, by distance along its curve (`Way.props`, a `PropTrack`): role, lanes, paving, condition. The one list of pavings (`SURFACINGS`). See "Roads 2.5" below                                                                                                                                                                                                                                                                                                                                                                                |
| network   | `v2/network.ts`              | sections (a side facing a parallel road gets a median, no parking / sidewalk), right of way (`separate`), stage merges, junctions, crossings, profiles, banking, walls                                                                                                                                                                                                                                                                                                                                                                                            |
| junctions | `v2/junction.ts`             | arms cut back at their kerb corners + kerb returns, one polygon per node, clusters (divided roads) as a union outline, sidewalk corners                                                                                                                                                                                                                                                                                                                                                                                                                           |
| islands   | `v2/islands.ts`              | roads 2.5: the spaces lanes enclose (`NetworkDef.islands`): gaps between pavements on a raster, their paved fill and kerbed islands (straight kerbs, round noses, planted when big). See "Roads 2.5" below                                                                                                                                                                                                                                                                                                                                                        |
| mouths    | `v2/mouths.ts`               | a side road meeting the stage road across it (a T) ends at its edge: gravel flared round two arcs onto the edge, running in under it (`mesh-ways.ts` `mouthSurface`), its profile eased onto the edge (`Network.mouthLandings`); an asphalt side road only on an `atGrade` country road, in its own asphalt (`pavedMouth`); each corner rounds off as far as the map measured it (`NetworkDef.mouthCorners`, aerial photos)                                                                                                                                       |
| field     | `v2/field.ts`                | `ground` (terrain conform: sections own the ground, the lower one wins, daylight slopes / walls) and `top` (the physics surface)                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| meshes    | `v2/mesh*.ts`                | `mesh.ts` runs one module per stage (`mesh-base`, `-ways`, `-paint`, `-junctions`, `-street-space`, `-walls`, `-decks`, `-tunnels`, `-barriers`): sections with a body, kerbs, sidewalks, junction paving, paint, walls, decks, tunnels, barriers; `integration-tests/rally/road-geometry.test.ts` checks the result (hole ratchet, budgets)                                                                                                                                                                                                                      |
| dressing  | `v2/dressing.ts`             | lamps, street trees, parked cars, signals (instances) and the colliders of barriers, parapets, walls, piers                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

**Roads 2.5** (the engine's next step, built in steps on top of v2; research and plan in the project's road network doc).
A road is a curve that carries its own properties. Step 1 (done): every `Way` has a property track (`v2/props.ts`
`PropTrack`, `way.props.at(s)`): its **role** (`primary` ... `trail`: who runs through at a junction), **lanes**,
**paving** (one list for the network's own asphalts and the maps' road tiles, `SURFACINGS`, each with its junction
asphalt) and the paving's **condition** (age, cracks, patches, edges, wear). `Network.resolveProps` fills it, later
sources winning: the template, the OSM lane tags run by run, the map's own road tiles under `stageRibbon` (the stage
road's `sections`, a side way's tile by class), then `setProps` patches (`{ op: 'setProps', edge, from?, to?, role?,
material?, condition? }`, `edge: 'stage'` = the stage road). The meshes take every pavement material from the track
(`mesh-ways.ts` `pavingAt`): a way whose paving changes along it is drawn in one mesh per stretch, cut square across. Tests: `tests/rally/road-props`.
Step 2 (`NetworkDef.throughJunctions`, Vodno and Jackie): **through junctions**. Where two arms of a T are one road
(`Network.throughPair`: three paved arms, two in line within ~32 deg with matching widths, the third at 45 deg or more,
judged at the node and 16 m out) that road is not cut back: `joinThrough` bends its two ways into one line, so pavement,
kerbs and sidewalks run on unbroken. The third road ends in a mouth on its edge (`stageMouth` with the through road as
host, `Junction.mouth.host`: rounded corners, sidewalks turned onto the host's, crosswalks each side, `mouth.hostArms`,
no stop bar); the host's kerb and sidewalk open over it (`Way.mouthGaps`). Crossings, slip lanes, Y's, width changes,
loops, junctions within 26 m of another, slip roads (`_link`), survey plazas and `stageTarmac` lanes stay pads. No wall or
rail crosses a mouth (`roadMouths`, `openThroughWalls`; `wallsPastMouths` lists T's whose far wall runs on). Jackie: `levelCorners` (sidewalk corners level with their streets'), `streetAhead` (the next block is no median), `poseFrom` keeps tree shapes.

Step 3, first part (`NetworkDef.islands`, on for Vodno): **islands from the lanes** (`v2/islands.ts`,
`Network.buildChannels`). Where lanes part and meet again (a slip lane round a corner, a channelised junction) their
pavements enclose a space. On a real road that space is never bare land, so the rule reads it off the pavements alone: a
**gap** is a space wholly enclosed by carriageways and junction paving (3 to 600 m2: a block of land between streets is
no gap; two pavements half a metre apart still close one); its **island** is the gap set back 0.5 m from every pavement
and opened by a 0.75 m disc - so no island narrower than 1.5 m, every nose rounded, none under 4 m2; the **fill** is the
rest of the gap, paved in the asphalt of the road beside it. All on a 0.2 m raster of the pavements with an exact
distance transform; the kerb is a builder's line, so the set-back space is first drawn as a polygon of straight sides
(the raster's ripple taken out, `straight`) and the island is that polygon grown by the nose radius, read off its exact
distance: straight kerbs, round noses. An island with 12 m2 or more inside its kerb stones is planted (stones round a
grass bed), a smaller one is concrete. Round a channel the roads' own kerbs and sidewalks give way (`Way.mouthGaps`; a
junction's sidewalk corner standing in it is dropped): the island carries the kerb. The fill lies level with the
pavements' edges (`NetField.channelLevel`: the road surface at its rim carried across) and dips 3 cm under them outside
the gap; the land is held under both, the field drives them (`top`: asphalt, concrete, grass on a bed) and nothing is
scattered there (`occupied`). `islands: { except: [[minX, minZ, maxX, maxZ]] }` leaves a place to the map's own drawing:
Vodno's big hairpin keeps its hand-drawn islands. Tests: `tests/rally/road-islands`, `tests/rally/road-props`.

Step 4 (`NetworkDef.stageOnNetwork`, Vodno, Ajvatovci): **the network draws the stage road**. The ribbon's edges are the
network stage way's pavement edges per side (`stageEdges`: a lane added along the road widens its side alone), and its
**lines are paint on its curve**, not part of its tile. A lined tile names its plain twin and its lines (`Surfacing.plain`: inset, width, tone, and each line's
paint pieces per tile length, measured off the tile, so the old road's worn and broken lines stay as they were). The
ribbon lays the twin (`road-mesh.ts ribbonSurface`), `v2/mesh-paint.ts stageLines` paints each edge line `inset` in from its
own pavement edge (per-side scale `Way.kx`) and the centre line on the reference line; an edge line stops at a mouth, a
lane or a landmark's paving beside it. New roads get even paint (`fresh`). Dev only, `?lines=shader`: the ribbon's shader draws them from a line table instead (`v2/stage-line-shader.ts`), to compare. **Lines follow the lanes** (`laneLines`):
the track's `lanes` place the centre line (single / double / none, `RoadProps.centre`) and the lines between lanes of
one direction; with the template's lanes the directions meet on the reference line, where a side gains lanes the other
keeps `laneW` per lane from its own edge and the gaining side shares the rest (a line between lanes shows once the lane
it opens has room). A span can bring its own line set (`lines`, `LINE_SETS`) and edge gaps (`gap`); such a stretch
opens its edges only by data. Vodno's first crossroad is this (`crossroad.ts CROSSROAD_PROPS`: a third lane uphill,
white paint), its hand-painted lines are no longer drawn on the network map. Tests: `tests/rally/road-stage-lines`.

Rules the solver keeps (each one replaces v1 per-site fixes):

- **Structures from the graph**: OSM bridge tags + every crossing without a shared node (by OSM `layer`) make the upper way a
  deck over the lower one's section; a stage-road `under` span of 40 m+ or an OSM tunnel of 30 m+ is a tunnel: an open trench
  under a roof slab mesh, the streets on top run on the slab. A way ending against another one without a node is cut back
  clear of it, or (over a tunnel) lifted onto the slab. One-off bridges (`NetworkDef.decks`, by the OSM ids of the ways
  beneath): the deck is at least `length` long and covers the lower road's skewed footprint, walls + coping included
  (`skewFootprint`); `median: true` decks the median between the two carriageways' decks too (`medianDecks`: slab,
  land held under its soffit); `parapet: 'jersey'` casts the roadside Jersey barrier on its edges (`jerseyParapet`,
  concrete fascia). One span, no piers. A deck also spans the at-grade junction at the lower way's end where its
  paving reaches in under the upper way's footprint, plus `DECK_SEAT` (`junctionsUnder`): a street corner beside a bridge
  lies under the deck, never buried in its approach fill. Checked by the network-v2 tests "terrain never stands above any
  pavement" (1 m grid over every paved way, junction and plaza: the drawn land at most 2 cm over it, outside a bore) and
  "decks span the roads under them" (the lower way's full width incl. sidewalks under the deck, no deck end over a lane).
- **Heights**: each way's land profile is a designed vertical alignment (`designProfile`: PVIs fitted to the land within the
  class's tolerance, grade-limited, parabolic vertical curves), not a filtered ground line; clearances at every crossing (the
  upper way rises as far as its junction ends allow, the lower one dips for the rest, the stage road too); one height per
  junction node, the ways eased to it.
- **Corridor**: the stage road's other carriageway (a motorway / trunk way alongside it at the same land level, `corridor`)
  follows the stage road's profile at the same station (`coupleTo`, land profile and final profile), keeps its own crossing
  dips and junction ends; its nodes sit on the stage profile. A short stage `under` span gives the street over it a deck;
  two decks of one way closer than `DECK_JOIN` are one span (both carriageways + the median).
- **Connectors**: a kerbless way joining a through road at a shallow angle (on the stage road or at any node with two arms in
  line, `mergeNodes`) merges: no junction polygon, it runs edge to edge with its host and tapers in over `MERGE_TAPER`, takes
  the host's plane (`coupleMerges`), its mesh is stitched to the host's pavement edge (`MERGE_STITCH`), its lines stop under
  the host and the host's edge line is broken beside it (lines within `MERGE_LINE_GAP` of other paving stop; the merge's
  edge columns run `MERGE_UNDERLAP` under the host, so no seam shows). While the host's edge lies within `GORE_MAX` of the ramp's, the
  wedge between them is paved (`Way.gore`, `goreAt`: one more mesh column per side, driven as pavement, no slab side, the
  terrain cut under it); past it the roads part over a verge. Drawing-only fills close the slivers: the wedge where the two
  through ways turn at the joint (`joinFill`), and a grass verge in an open cut up to a level plaza's paving (`vergeFloor`).
- **Right of way**: a lower-ranked way alongside a higher-ranked one is moved off it (sections + room for a wall / barrier),
  never within `CROSS_HOLD` of where its OSM line crosses that road at another layer (`tagLayer`: a grade separation);
  barriers, parapets, lamps, trees and cars never stand on another road; a way's kerb / sidewalk is cut where another
  pavement lies.
- **Platforms + walls**: a wall is decided from the land as the other roads shape it (`NetField.ground` without the way
  itself) and never stands on or beside another road at its level (`PLATFORM_PROBES`, `sectionByOther`): roads in contact
  share one platform and only its outer edges get walls. A cut / fill deeper than the template's `maxCut` / `maxFill` is a
  wall object (front, coping `WALL_BACK`, back face, end faces); the retained earth behind a cut wall stays level with its
  top (`WALL_HOLD`), the setback trench stays under the coping (the drawn land is up at the earth past `WALL_CELL`,
  `copingLand`, never above a deck's pavement over it, and the coping reaches a cell diagonal beyond that: no stairs along its back); a wall carrying a street at the rim has no parapet
  (`wallCarried`). The drawn terrain drops to the low side's level within `WALL_CELL` of a wall face on its high side
  (`NetField.wallCut`, physics keeps its ground), so no 1 m mesh triangle bridges the face in teeth; in front of a fill
  wall it drops from the pavement edge (`fillBedFrom`) under a flat concrete bed. Coarse terrain LODs on v2 maps take the
  lowest ground in their cell, so sunken roads stay open from the air (`TerrainGrid` `openRoads`: samples on a
  half-step grid shared by neighbouring vertices; none where no way reaches, `NetField.quiet`, so steep natural slopes there
  keep their height as on the 1 m ground).
- **Survey**: a surveyed width scales the template's pavement (not on motorway / trunk mainlines); the spot heights on a
  way's pavement replace the DEM in its land profile (within `SPOT_TRUST` m of it). The width never applies within
  `TUNNEL_HOLD` m of a tunnel (`holdTunnels`); a spot over a bore's line and above the land is its roof, dropped only
  on the way's own bore (± `TUNNEL_ROOF`) and, for every way, over an OSM tunnel stub shorter than `TUNNEL_MIN`
  (`surveyHeights`), so the Queens Blvd tunnel keeps its design (`tests/rally/fixtures/jackie-tunnel.json`). The land
  over a bore is not its floor (the street on its roof): a bore's land profile joins its open ends (`profiles`).
  Lidar tiles: many small 1 m grids ahead of the 10 m one; `RealHeight` looks them up through a 128 m bucket index.
  Buildings: a real outline is kept off the network by its own corners (`World.onNetRoad`), not its bounding box.
  The stage width per station (`stage.widths`, 200 m median) narrows the stage pavement (`stageScale`, `Way.k`; laterals
  stay in section metres, `worldT` / `sectionT` convert), not within `TUNNEL_HOLD` of the stage's own tunnels nor where
  another pavement touches its edge (`WIDTH_CONTACT`: a ramp, a gore). Parkway mainlines with `widths` (survey `centre`:
  the importer also moves them and the stage onto the city roadbed's centre, bores kept) narrow the same way
  (`mainlineScale`, eased to the template over `WIDTH_END_EASE` into a junction / bore); the right-of-way passes
  (`separate`, the node push) keep their gaps at the surveyed widths (`widthK`). Bores side by side share one row of
  roof zones (`mergeHalls`). Up to `survey.wallsUntil` the stage's cut / fill
  walls stand only beside a surveyed retaining wall (`surveyedWall`), else a bank.
- **Surveyed gravel stage** (`NetworkDef.surveyed`, `rattler`, pack `pa-forest`): the stage way takes its height, the fall
  of each half and its width per metre from `road-survey.json` (lidar, `scripts/realmap/road_survey.py`; no design fit, a
  template's `minK` lets it narrow to one car), and `v2/relief.ts` `RoadRelief` adds the relief the lidar cannot see by rules
  (wheel tracks + ridge on the driven line, a thin band of loose stones along each edge, washboard on 7-12 % climbs and braking zones, seeded potholes where
  water stands: flats, shade, low spots, draws, junction mouths). One function for the mesh (`gravelSurface`: a ribbon on
  the v1 gravel shader, 0.5 m rows), the physics (`NetField.top`: potholes softened to a tyre's footprint) and the shader
  (`gravel-road.ts` GR_HOLES: each hole per pixel from `gpuHoles`, ragged rim, silt floor). In rain the holes and low spots
  fill from the bottom (`holeGap` by wetness) instead of the seeded puddles, and the car wades in that water
  (`Ground.puddle` -> `NetField.holeWater`). The terrain sinks `Template.sink` under gravel so it stays below the holes.
  Lidar ground cells more than `survey.lidar.despike` m off the DEM are stray returns, filled like holes.
  With `roadSurvey.crown` the survey also fits the lidar ground across the gravel every metre: `tilt` (the whole road tipped
  to one side) and `crown` (centre above the edges, negative = a dish); `RoadRelief.shapeAt` lays that curve over the two
  flat falls. The `pa_gravel` daylight slopes (cut 0.5, fill 0.75) are steep enough to keep the lidar's banks beside the road.
  `roadSurvey.brush` adds `brushL` / `brushR` (the share of the cells 1 - 10 m off the gravel with lidar growth 0.5 - 2.5 m
  up, leaf-off): Rattler's map places its roadside shrubs at full density only where that is 12 % or more.
  `surveyed.verge` (0..1, default 0 = flat; Rattler 1) gives the grass verge its own relief in `RoadRelief.vergeAt` (shape in
  `world/verge-relief.ts`, shared with the v1 `RoadDef.verge`), so the
  drawn land and the physics agree: low grassy banks up to 18 cm in stretches tens of metres long (each side its own),
  hummocks 1.5 - 3 m across, a shallow worn scoop on the inside of tight bends; 0 at the gravel edge and the verge's outer
  edge. Sized for the 1 m land grid (finer tussocks stay in the ground shader and grass cards). `GravelStone.loose`
  (`GR_LOOSE`, default 0.35) sets the stone contrast of the loose ridge and edge bands; Rattler 0.75 with `tracks` 1.18
  (paler, smoother packed tracks, from the onboards).
- **Road slab** (the v1 road slab rules on v2 sections): `NetField.meshSink` cuts the drawn terrain `SLAB_SINKS.asphalt` under the
  pavement (ramped over `SINK_RAMP`), drops the verge `EDGE_DROP` past a kerbless edge, never under a deck, a tunnel or a
  way passing under another; `slabSkirt` draws the slab's side (`SKIRT_DEPTH` down, `SKIRT_W` out, dark), none on other paving.
- **Land between roads**: two roads within `BETWEEN_MAX` m with the point between them keep the land within `BETWEEN_HUMP`
  of the higher edge (no mound between carriageways). A strip under `STRIP_MAX` m between two pavement edges / kerb backs
  is one surface edge to edge (`stripHeight`, overriding each road's own cut / fill slope): a plane, eased to level with
  the lower edge once steeper than `STRIP_FLAT`; the higher road's side is then a concrete face down to the drawn land
  (`slabSkirt` / `kerbFace`, `faceLand`), and `NetField.stepCut` drops the drawn terrain within `STEP_CELL` / `WALL_CELL` of that face on
  both sides so the 1 m mesh draws no teeth along it.
  A step only up to `STEP_FACE` (the face a slab side can draw); a taller drop keeps the plane / bank. Within
  `EDGE_HOLD` past an edge the drawn land stays under it, between two edges under the plane edge to edge. Under a tunnel
  slab the land past a bore's side is its floor (`TRENCH_FLOOR`), a lane wall's back reaches the lower bore's floor. A cut
  wall takes its height from the land right behind it (`NEAR_PROBE`), steps down at an open run end (`WALL_END_SLOPE`)
  and is banned only where its own wall line runs under a deck (also a deck found over the next way of the same road at
  a joint); there it stands up to the soffit and the land behind it rises to the deck. The way's own end is not an open
  end; at a joint the wall runs on to the node, also where the wall pass saw the next way as another road
  (`jointWalls`), and the two ways' walls meet there as one: the narrower way's face line and both tops ease to the
  other's over `JOINT_EASE`, each end reaching `JOINT_OVERLAP` past the node (mesh `jointStep`). A fill wall
  within `WALL_DECK_JOIN` of a deck end on its side runs on to the deck (never over a road beneath), from its parapet's end
  on the parapet's lines; its concrete bed reaches the scaled pavement edge (`sideShift`). A lower-ranked road's cut wall within
  `FACE_GAP` in front of a higher road's fill wall gives way to it (`facedWalls`): one face, the land between at the
  lower road's level (also with no wall of its own, where the bank would be steeper than 1:1). Before a lower-ranked
  street's fill wall the parkway's carriageways keep their own wall, up to the street's edge, and the fill wall goes. A street dipping under a deck caps its junction ends with its own ramp (`profiles`). No slab
  skirt face hangs from a deck edge.
- **Nothing in a lane**: a deck runs on (heights kept) while its way's own section still reaches over a road a storey
  below (`decksOverLanes`, a skewed crossing); a barrier opens over another road's pavement; a pier stands only where
  no pavement lies between the land and the soffit along its whole length (`pierClear`, mesh and colliders); a signal
  stands on its arm's own line, never on another road.
- **Edges at walls and slabs**: in front of a fill wall and on a deck the pavement runs level to the wall's / parapet's
  inner face (no skirt, `slabSkirt`). A tunnel's slab top, side walls and headwalls come down under any street crossing
  them lower than the slab's level (`NetField.streetBelow`), so no slab face stands in a street's lanes.
- **Survey plazas** (`NetworkDef.plazas`, jackie: the Kew Gardens `junction.json`, lane-start
  `junction-lane-start.json`, its own Queens Blvd box `junction-qb-east.json` and Highland Blvd at the start ramp
  `junction-highland.json`, all `plaza_islands.py`): one paved
  surface (`plazaSurface`); a map swaps a survey island for its own shape by kind and the point nearest its centroid
  (`maps/shared/islands.ts` `replaceIsland`, throws when none lies within 3 m), never by its first vertex; painted islands (NYC median 360010) get a yellow outline + hatch and the OSM zebra crossings
  ladder bars (`plazaPaint`, `markings`). Streets running onto it are cut back
  to a sample past its edge and pin its rim; streets wholly inside and the junctions inside are left out
  (`Network.trimToPlazas`). The roads in the trench below (`Network.trench`) stay. Its height (`NetField.plazaField`) is
  the slab top over a bore, the rim pins at the street ends, the edge of a trench road running on the ground and of a
  junction's own paving at its level (`atGrade`, `junctionPaving`), the paving cells along a slab / junction edge held at
  its level, and a Laplace fill in between plus the spots' Gaussian residual on the free cells (`plazaResidual`), with
  nothing over the open cut. No paving step over 5 cm at a slab / junction edge (`plazaEdgeSteps`, network-v2 test). A trench road's cells are its own only where it is drawn (`drawnFoot`); the plaza mesh runs on 3 cm under
  them (`plazaDrawn`), so no gap opens along the 1 m grid. The land holds under its rim, easing back up to the land out to `PLAZA_EASE`, and it stays 3 cm under any street end lying on it. Its
  surveyed level (`Plaza.level`, `plazaDips`) comes from the spots inside and within `PLAZA_RIM` outside, except those
  belonging to a road in the cut below (each spot to its nearest road; over a bore only a spot above the land is roof).
  Every street meets that level where it crosses the rim, a bore under it dips so its roof carries the plaza, and a
  portal under it takes the plaza's level as its rim (`tunnelSlab`). A cut wall holds the higher of the road or the
  plaza behind it (`decideWalls`, `plazaNear`). Islands also stand on the land beside the roads, never on a pavement
  (`onPaving`).
  `lines` (junction-metropolitan.json, exit 6 at Metropolitan Ave) are the junction's own painted lines: ramps then stop
  their paint at the rim. A parkway lane or ramp that runs on the plaza at street level is the plaza's paving there.
- **City parks** (`NetworkDef.parks`, `scripts/realmap/park_block.py`: the block between the NYC roadbeds, OSM footways,
  a fountain where an OSM footway ring closes round one): paths paved on the drawn land, a stone quatrefoil fountain with
  a cylinder collider (`parkMesh`, `fountain`); the lawn is `landcover.paint` grass.
- **Raised median beds** (`NetworkDef.medianBeds`, by stage station): the land between the two carriageways' median
  Jerseys stands `rise` m over their edges (one plane up to `BED_STRIP_MAX` wide, eased in over `BED_EASE`), under its own
  lawn from Jersey to Jersey (`medianBed`: the 1 m terrain's step under the Jerseys never shows); a `scatter` rule with
  `along` plants it. A concrete pad on it (`NetworkDef.medianPads`, a convex outline): a slab on a plane fitted to the land
  (`medianPad`). Cut walls with `wallStyles` `cap: 'lawn'` read thin: a coping with the lawn right behind it.
- **Protected bike lanes** (`NetworkDef.bikeLanes`, `scripts/realmap/nyc_lanes.py` -> `markings.json`, NYC DOT Bike Routes on
  the street centrelines): green, at the kerb of the outermost parallel roadway on the lane's side; a boulevard's service road
  (another roadway beside it on one side only) carries it on its median side (`bikeLanes`).
- **Painted medians** (`NetworkDef.paintedMedians`, NYC planimetric 360010 via `nyc_lanes.py`): outside the plazas, a
  yellow outline + hatch on the highest paving under each (`markings`). `tracedMarks`: a junction's lines from the aerial.
- **Bores under the stage**: the roof never stands above the stage where it crosses (`stageRoof`).
- **Road beside road**: two roads side by side are one platform within `ROAD_STEP`; a higher step between them is walled
  (no room for a slope), below the template's `maxCut` for open land (`wallsOf`). Walls under a deck reach its soffit
  (`UNDERPASS_*`), and no cut wall stands taller than a road passing above it (`WALL_UNDER_ROAD`, `WALL_FENCE_CLEAR`).
- **Village masonry** (`NetworkDef.masonry`, Glasbach): cut / fill walls of the stone look take rubble, large rough
  blocks or old concrete (`MASONRY` in `mesh-base.ts`), one per OSM way (`mix` by weight, `ways` pins one), with separate top
  stones and moss at the foot; bridges keep the ashlar.
- **Bare earth** behind a parkway's kerb (`vergeStrip`, `mesh-ways.ts`) and on held shoulders (`shoulderDirt`): the ground scans (`vergeDirtMaterial`,
  WebGPU `verge` in `gpu/props.ts`: keep both alike), ends ragged over `VERGE_END`, run on behind a guard rail (`vergeEnds`).
- **Parkway look** (drive videos): lamps on the right verge only (`lampSide`, `lampOff`), a concrete barrier at the foot of
  cut walls (`cutBarrier`, `barrierPlan`; a free Jersey run end turns down into the ground, `JERSEY_END`), a steel
  ceiling in tunnels (dark soffit, rusty-black stringers every `STRINGER_EVERY` m, a row of boxy lamps along each side; in a
  hall deep rusty side girders on built-up off-white columns behind the barrier, `hallColumns`) (the map's `tunnels` girder depth per tunnel sets the real clearance, `TUNNEL_GIRDER_DEFAULT` elsewhere; portal plates name the widest street carried, `portalPlates`), dark inside (`tunnelRoofs` -> world-shading `wsRoofAt`: no sun and `TUNNEL_SHADE` less sky light past `PORTAL_LIGHT` m, the zones game/rain.ts `roofZones` also keeps dry), turn arrows in each lane before a street's ends from OSM `turn:lanes` (`turnArrows`, `arrowGlyph`), a median barrier that stays up along a ramp's painted gore and opens only at the taper, a double solid lane line in winding runs of curves tighter than
  `solidLaneRadius` (`solidLaneRuns`; a lone short bend keeps its dashes, `SOLID_MIN`; the other carriageway follows the stage road's curves), wall / fence style per stage stretch
  (`network.wallStyles`: concrete / stone wall, railing / chain-link / none on its rim, outer barrier jersey / guard rail /
  none; where the wall is the edge, `cutBarrier` none, a concrete apron runs from the pavement to its face, `wallAprons`),
  graded grass banks in place of cut walls by edge stretch (`network.banks`), ground fences that run on behind an exit
  ramp's foot (`roadFences` `ramps`), a street deck's facing by OSM way id (`network.deckStyles`: `steel` = painted plate girders, `paintedSteel`,
  girders under a higher slab, masonry abutments; with `paint` / `parapet: 'concrete'` / `piers: 'bents'` a modern viaduct:
  its own paint, concrete parapets, cross frames, round columns under cap beams), stone arches under street decks
  (`network.deckArches`: per opening its two fascias, the roads under it, crown / springing depth, stone tint, clearance
  and name plates; the deck tops stay as they are), cement-concrete pavement per stretch
  (`network.pavement`, tile `concrete_highway`; highway ramps take the nearest stage station). v2 parkways and ramps use
  their own calm tile `asphalt_parkway` (v1 keeps `asphalt_highway`); v2 stone / concrete take more sky light so the
  shade side is not dark slate (`structureMaterials`); the v2 concrete (walls, copings, abutments, decks, bores) is the
  Poly Haven cast-concrete scan with its normal and roughness maps (`engine/facades/cast-concrete*.webp`,
  `scripts/facades/bake-concrete.py`; the Jerseys use the weathered barrier scan `engine/facades/jersey*.webp` from `scripts/facades/bake-jersey.py`). Lines use the worn `road_paint` tile of v1 / Vodno, yellow a faded
  parkway yellow (`YELLOW`).
- **Shadows**: every v2 caster has its own depth material (`plainDepthMaterial`): three's shared one switches program by
  draw order, so the load's warm frame missed the railings' double-sided variant (a mid-stage stall).
- **Stage ends**: a way running straight on from the stage road's last node, or arriving in line at its first one
  (`runsOnAtStageEnd`: the Jackie start ramp), carries the road on; it is never a merge (`stageNodes`), so the run-out
  leads into the interchange and the start ramp ends at the stage road's first sample, at its height.
- **Shared decks**: an edge's `deckWith` names the edge whose roadway is on the same bridge roadbed (the Jackie start
  ramp beside Highland Blvd). The two run edge to edge (`separate`: the roads the partner runs on as do not push it off)
  and their decks are one structure (`pairDecks`, its slab only under them). Their facing sides keep no kerb, median or
  edge line (`buildSections`), the wedge between them is paved and driven like a merge's gore (`gores`), and no barrier
  stands between them or between the stage road and the partner (`sharedRoadbed`).
- **Painted gores** (`NetworkDef.paintedGores`): a white outline and chevrons on the pavement, each chevron's point on
  the gore's middle line toward its first vertex (the Jackie start ramp's gore beside Highland Blvd, from the NYS 2024
  orthophoto).
- **Kerbed gore islands** (`NetworkDef.kerbedIslands`, stage terms: stations [along, lateral, lateral], the last the nose): a kerb high over
  the paving, mown grass with its last `nose` m weathered concrete, the parkway's sloped edge-kerb face round it; the open end drops to the land. The way's `goreNose` patch
  paves the whole wedge under it (no strip of land between kerb and road). Jackie: the lane beside the start (Street View before the 2025
  work zone). `wallStyles` `edges` limits a stretch to some OSM edges (Jackie: no Jersey between that lane and the stage road).
- **Spans**: a deck's abutment stops at the soffit over a road passing under the deck end; a junction polygon over a road a
  storey below is a deck (soffit + fascia).
- **Physics**: inside a section the section is the surface (kerbs, decks, tunnel floors exact); a blind probe on the stage
  road keeps the stage road. New surfaces `asphalt_city`, `concrete`, `paint` (lane lines, crosswalks) have their own grip.
- **Detail by distance** (`STAGE_NEAR` = 30 m from the stage road): within it everything is drawn in full. Past it, rows
  of a way that lie on the straight line between their neighbours are dropped (`thinRows`: its surface, kerbs, sidewalks;
  paint strips; up to 10 m apart, 3 cm in plan, 3 mm in height), only where nothing else decides a row there: no other
  road, plaza, wall, deck or face down to lower land beside it, the span's end rows too. Street space and junctions keep
  their full triangulation (a coarser one moved visible paving).
- **Order of queries**: the field's answers never hang on which point asked first (the terrain worker and the page ask
  in different orders): a sample's at-grade test is its own (`besideAtGrade`), and its ground lookups use their own
  nearest-way lists, not the ones the caller is still walking.
- **Barrier pieces**: a Jersey section, a W-beam panel (two post spacings, one where the run bends) and a rail post are
  each one model, copied along the run on its chord (`Pieces`: one BatchedMesh per material and 512 m square, culled whole, then per piece; a tint per
  Jersey section). A turned-down run end is still swept.
- **A v1 map on v2** (`vodno`, pack `mk-vodno`, `scripts/realmap/vodno-network.json` with `networkOnly`: only
  network.json is written, the map keeps its own bake): the network keeps the old map's checked road where the open data
  is coarse. `vodnoBase` (maps/vodno/map.ts) is the map by its v1 rules; `vodnoMap` moves its roads onto the network on the `checkedLine` road profile (`v2/profiles.ts` `withProfile`: the switches below as one set; Jackie `city`, other maps `network`).
  `network.spotTrust` (m) lets the stage profile follow survey spots that far from the land (the v1 road line as
  `spot-heights.json`, every 10 m: its cuts run ~8 m under the 30 m elevation data; `vodno-survey` test, `VODNO_BAKE=1`
  rewrites it); `stageRibbon` draws the map's own stage ribbon (texture, lines, patches) on the network's surface and the
  stage Road keeps the map's widths; `carvedLand` builds on the land carved by the map's v1 road rules (its banks, rock
  cuts, fills): the land between two roads keeps its banks (no level cap), and the rock faces and earth cuts open at the
  network's side roads as at v1 paths (`mouthFade`; a face ends where the bank starts to open).
  A two-way stage template banks too (`twoWayBank`: the outer crown turns up, then the whole road leans in, up to `bank`);
  a template with `lanes[1] > 0` makes the stage two-way. Trails: config `trails` {kinds, corridor} in `network.py` brings
  in footpaths (template `mk_trail`, `footpath`: terrain only with a dirt splat, its profile on the land, never a wall,
  no road level for another way's wall). The map's own barriers break at every side way meeting the stage (`netMouths`).
- **Junctions on a v1 map moved to v2** (Vodno), every junction equal to or better than v1:
  1. Shoot each side way within ~15 m of the stage road in v1 (`vodnoBase`) and v2 from the same cameras (air, approach, left, right), again as it is built (`mesh=issues`), then run `road-holes-<map>` and the look fingerprint (Node 24).
  2. `network.sideMouths`: a side way that leaves the stage at an angle (not a merge, not a footpath) keeps its node on the stage and gets a `stageMouth` junction: v1's fillets (radius 1.4 x its width, 4-8 m), its outline 0.4 m under the stage edge, height eased from the stage edge onto the way, drawn as the stage tile wholly in its junction asphalt by world XZ (`roadj:` meshes, jw = 1); a kerbed way gets sidewalk corners. The stage ribbon (`netJunctions`, `junctionMouths`: 6 m, no edge dust) and the side way (`mouthOf`) both fade into that pad. Side ways take v1's path tiles (`pathTexture`).
  3. `carvedLand`: side ways keep their grade line within `LAND_HOLD` of the land; a way close beside the stage road rides at its level (`besideStage`).
  4. Trees skip network pavement (`netField.occupied`), closure barriers skip landmark paving. v1's land shapes (`trenchFills`) fade 25 m past their ends, or by `fade: [before, after]` at a side road or a drop.
  5. Check OSM against the reference photos before dropping a way: Vodno's big hairpin is a channelised junction. One-off ones: redraw lanes with `addEdge` + `holdLine`, a lane template (`mk_vodno_lane`), `plainSide` toward the stage so the gap is paved, then a landmark (`hairpin-islands.ts`) and `sideRoadRails` for rails along the lanes. Where a lane parts from the stage round a painted island, `plainSide` `gore` (m) paves further and at a wider angle. Gaps the ribbons leave bare: probe `netField.occupied(x, z, 0, true)` on a 0.5 m grid, outline each hole 0.5 m under the ribbons for `network.levelGaps` (`GapSkin`: one surface for land, wheels and asphalt), drawn by the landmark (`gapAsphalt`, no trees on it). A car park open to its street: `network.pavedLots`. A drop beside the road the 30 m data smooths away: `road.edgeDrops` (a traced edge line, slope, depth); a rail along that edge stands on `network.shoulders` (the land held at the paving's level out to `width`, bare earth on it). Side ways forking at a sharp angle, one climbing and one falling: `network.levelForks` (one height line past the pad). A street cut in right below the stage road's edge: `network.edgeWalls`. `sideRoadRails` on a v2 network join into one rail across a node between two ways and follow the land point by point.
- **Released v1 map on the network** (Ajvatovci; Galichica's one junction by the West start, `NETWORK_ROADS`; profile `overV1`): `stageKept` (ground, surfaces, the stage road's line and solids stay v1's; the network only draws, `coverSink`, its paving draped on that ground, `Network.drape`; with `stageOnNetwork` the stage road too, as wide as v1's; roads not in network.json follow v1's paths: `streets.ts`, cut at the line in `limits.ts`; over a v1 bridge they lie on its deck, `keptDeck`) + `pathsKept` (v1's stay where no way covers them: dirt lanes). Vodno keeps only those past its corridor (`farPaths`, `v2/far-paths.ts`). Drive is v1's (`tests/rally/road-kept`): no times bump. Junctions of side roads there and on Vodno (`wornJunctions`, `v2/junction-tracks.ts`): the pad's outline is its roads' edges with rounded corners, the main road (most in line, same OSM way first) keeps its wheel tracks through it, the others fade into plain junction asphalt at its edge. `sweepingCorners`: a junction's wide corner radius, `cornerLines` (template) runs the edge lines round it. `seamMouths` (way ids): an older side road keeps its asphalt to the stage road's edge, the edge line broken across it. `wornLines`: old lines traced in worn paint instead of a way's template lines (both Vodno). `v2/turn-tracks.ts` lays the turning cars' wheel tracks there and in the stage road's mouths, both ways round; `v2/mud-tracks.ts` the dirt out of unpaved lanes. A v1 road that ran straight on over the stage road (`widenEnd.over`) loses that stretch where the network draws the junction. `wornEdges` (`v2/worn-edges.ts`, Galichica): earth blown onto the side roads' open edges, and about that share of them washed out: the drawn ground drops 13 cm and the asphalt's ragged side and gravel bed show.
- **Town streets** (Ajvatovci's Ilinden): `areas` in the network config keeps every street of a box however far from the stage, `streetNodes` bakes OSM's zebra crossings and bus stops. `NetworkDef.zebras` paints the mapped crossings instead of the automatic junction ones, `laneMouths` opens the kerb at a v1 dirt lane, `yards` (`v2/yards.ts`): fences and gates per plot (`yard_fence`), parked cars, clear of houses, roads and landmarks.
- **Motorway** (the A2 at Ilinden; templates `mk_motorway`, `mk_motorway_link`): 3.5 m lanes, a paved hard shoulder, white lines (`carriagePaint`); `mergeOver` lays a slip road against the driving lane as its exit / acceleration lane, a broken line between. A gained lane lies on the right (`gainRight`), its slip road flush with it (`laneOn`). Asphalt: the baked `road_motorway` tile, laid in metres from the right pavement edge (`METRES`, `engine/road-surface.ts`), so its wheel tracks lie in the lanes. The v1 ground follows the same lines (`maps/ajvatovci/motorway.ts`; `PathDef.levelBeside`: the slip road takes the carriageway's height beside it). Signs: `motorway_sign_mk`, their texts from OSM. Lamps: `twin_lamp` in the median (`motorwayLamps`), west of Ilinden only. A slip road into a street is street asphalt (`setProps`).
- **Crash cushions** (`dressing.ts` `rigidNoses`, `cushionBarrels`): a rigid nose is where a Jersey, rail, retaining wall
  or deck parapet starts on a motorway / trunk / ramp facing its side's traffic with paving at grade right ahead on its line
  (a grass gore has land ahead: never a nose). Noses get sand barrels (`sand_barrel`, breakable: it bursts into a sand spray (`game/sand-burst.ts`, the dust and gravel pools), is replaced by its hidden twin `sand_spill` (heap, torn shell, lid) and takes 3 % of the car's speed) only from the map's `cushion`
  patches (OSM way + side + nose index, rows front first, counts from the drive videos); a nose not listed gets none. A
  cluster centres on a paved gore's nose and steps onto the shoulder in front of a rail end, never closer than
  `BARREL_CLEAR` to the lane edge line (`edgeLineOut`). Test `tests/rally/jackie-cushions.test.ts`.
- **Cluster kerb returns** (`junction.ts` `filletOutline`, `kerbAlong`): a cluster's paved outline (the union of its
  nodes' polygons) gets a fillet at every inside corner, radius from the nearest arm's class (3-6 m), at most 45 % of
  either edge; slots under 30 deg (a gore, a median between side-by-side arms) stay sharp, paving only grows. A sidewalk
  corner's kerb follows that outline between its two arms where the run is a kerb return (at most 1.6x the chord + 3 m,
  not over the paving), else the chord; a chord corner longer than twice a kerb return that averages under `SLIVER_W`
  wide is dropped (a sidewalk strip drawn across the junction, X2). Slots in the outline at most `SLOT_W` = 1.6 m
  across at the mouth (the land between two arms running side by side into it) are paved first (`closeSlots`), so a
  median or verge strip ends at the junction's edge. Test `tests/rally/junction-v2-fillets.test.ts`.
- **Junction asphalt**: a junction's paving takes its highest-class road's asphalt (`junctionHw`, the parkway's, where a
  ramp or parkway leads; else the street's): one surface and tone per junction.
- **Junction mouths** (`alignment.ts` `cutAt`): a street's end at a junction cut, the field's end of that street and the
  junction's mouth all lie square to the chord of the segment holding the cut, so a bending street leaves no grass
  wedge between its paving and the junction (Myrtle Ave at the deck end) and no gap in the paint over it.
- **Median pads** (`medianPads`, outline or `{ at, rise }`): a concrete pad on a plane fitted to the median's land; one
  standing proud of it (`rise` over 0.3 m: the cemetery's old pier footing, NOAA 2017 lidar 0.9 m) is weathered cast
  concrete with grimy sides.
- **Multi-level crossings**: the stage road and its other carriageway on decks within `TWIN_DECK_GAP` are one
  structure with the median decked (`twinDecks`); a divided street's two decks within `PAIR_DECK_GAP` too (`pairDecks`:
  Cypress Hills St at X2, Highland Blvd at the start). NOAA 2017 lidar deck returns agree (K and X2 one deck); the
  cemetery crossing at U has no deck over the parkway.
- **Dividers** (`divider` patch, `Network.dividers`): a Jersey along one side of a way over the given stretch, centred
  between its lane edge line and the facing edge line of the nearest roadway on that side (a split the import has no
  line for: Exit 13W at Kew), clipped to where that gap is at least `DIVIDER_GAP` = 1.3 m; its start is a rigid nose.
- **Delineators** (`medianDelineators`): a flat white post with an amber reflector on a median Jersey's top, only where
  the map's `medianDelineators` lists it (stage stations + carriageway, spacing, share knocked off by position; none
  under a `medianFences` stretch). On a Jersey shared by both carriageways a post for the far carriageway stands on the
  top's far edge facing it. The gore EXIT signs carry a yellow object marker on each post (`us_road_sign` 0-3).
- **Deck joints** (`mesh-paint.ts` `deckJoints`): a strip-seal joint (dark seal between two header strips) across a motorway /
  trunk / ramp pavement at each end of its deck span where the deck meets the ground; none where the next way piece's
  deck carries on.

Tests: `tests/rally/network-v2.test.ts` (grades, clearances, walls never on a road, every merge on its host, the other
carriageway on the stage profile, stage surface, slab sink + skirt, survey, the tunnel fixture, lamps, cut-wall barrier, land
between carriageways, colliders off other pavements), the generic world / stage tests; `integration-tests/rally/stage-jackie.test.ts` (autopilot, every car). `Network.debug` (`base`, `dips`) exposes the solver to tests and the map viewer
(`window.__mapViewer.world.gen.net`).

## Cars

<<<<<<< HEAD

| id                | name               | drive | notes                                                                                                       |
| ----------------- | ------------------ | ----- | ----------------------------------------------------------------------------------------------------------- |
| `skoda_rally`     | Skoda Rally        | AWD   | Rally2-class hatch from a CC BY Fabia R5 model, own livery                                                  |
| `bimmer_m3`       | Bimmer M3          | RWD   | E46 coupe from a CC BY model, own livery                                                                    |
| `bimmer_gt2`      | Bimmer GT2         | RWD   | wide-body E92 GT2 racer from a CC BY Sketchfab model, clean livery                                          |
| `subie_22b`       | Subaru WRX STI 22B | AWD   | 1998 22B coupe from a CC BY Sketchfab model, side swoosh                                                    |
| `zastava_101`     | Zastava 101        | FWD   | stock "Stojadin", body hand-built from dimensions and a blueprint                                           |
| `fiesta`          | Fiesta WRC         | AWD   | World Rally Car from a CC BY model with its cockpit, own rim and livery                                     |
| `citroen_c4`      | Citroen C4 WRC     | AWD   | 2007 World Rally Car from a CC BY model with its cockpit, own rim and livery                                |
| `lancer_evo_6`    | Lancer EVO VI      | AWD   | 1999-style Lancer from a CC BY model with its cockpit, own rim and livery                                   |
| `ford_gt3`        | Ford Mustang GT3   | RWD   | 2024 GT3 racer from a CC BY model kept as is (own cockpit, lamps, rim), flat dark blue paint                |
| `merc_190`        | Mercedes 190E      | RWD   | 2.5-16 Evolution saloon from a CC BY model kept as is (own cockpit, lamps, rim), no badges, dark grey paint |
| `peugeot_206`     | Peugeot 206        | FWD   | tuned widebody 206 from a CC BY model kept as is (own cockpit, lamps, rim), flat paint                      |
| `audi_rs6`        | Audi RS6           | AWD   | C8 RS6 Avant from a CC BY model kept as is (own cockpit, lamps, rim), flat grey paint                       |
| `porsche_911_930` | Porsche 911 (930)  | RWD   | 1975 911 Turbo from a CC BY model kept as is (own lamps, rim, no interior), flat yellow paint, test car     |
| `subie_wrx_sti`   | Subaru WRX STI     | AWD   | 2019 STI saloon from a CC BY model kept as is (own cockpit, lamps, rim), flat blue paint, released          |
| `pezetka`         | Fiat 126p          | RWD   | 1970s rear-engined city car from a CC BY model kept as is (own cockpit, lamps, rim), blue-grey paint        |
| `audi_quatro_gto` | Audi Quattro GTO   | AWD   | 1989 IMSA GTO racer (five-cylinder turbo, 720 hp), our own model built in code, turbofan wheels, test car   |
| `norma_m20_fc`    | Norma M20 FC       | RWD   | open hill-climb prototype (V8, ~750 hp), our own model built in code, red with yellow stripes, test car     |
| =======           |
| id                | name               | drive | notes                                                                                                       |
| ----------------- | ------------------ | ----- | --------------------------------------------------------------------------------------------------          |
| `skoda_rally`     | Skoda Rally        | AWD   | Rally2-class hatch from a CC BY Fabia R5 model, own livery                                                  |
| `bimmer_m3`       | Bimmer M3          | RWD   | E46 coupe from a CC BY model, own livery                                                                    |
| `bimmer_gt2`      | Bimmer GT2         | RWD   | wide-body E92 GT2 racer from a CC BY Sketchfab model, clean livery                                          |
| `subie_22b`       | Subaru WRX STI 22B | AWD   | 1998 22B coupe from a CC BY Sketchfab model, side swoosh                                                    |
| `zastava_101`     | Zastava 101        | FWD   | stock "Stojadin", body hand-built from dimensions and a blueprint                                           |
| `zastava_rally`   | Zastava 101 Rally  | FWD   | the 101 as a two-door, 10 cm shorter, rally kit built in code, 1.4 turbo, test car                          |
| `fiesta`          | Fiesta WRC         | AWD   | World Rally Car from a CC BY model with its cockpit, own rim and livery                                     |
| `citroen_c4`      | Citroen C4 WRC     | AWD   | 2007 World Rally Car from a CC BY model with its cockpit, own rim and livery                                |
| `lancer_evo_6`    | Lancer EVO VI      | AWD   | 1999-style Lancer from a CC BY model with its cockpit, own rim and livery                                   |
| `ford_gt3`        | Ford Mustang GT3   | RWD   | 2024 GT3 racer from a CC BY model kept as is (own cockpit, lamps, rim), flat dark blue paint                |
| `merc_190`        | Mercedes 190E      | RWD   | 2.5-16 Evolution from a CC BY model kept as is (own cockpit, lamps, rim), no badges, dark grey              |
| `peugeot_206`     | Peugeot 206        | FWD   | tuned widebody 206 from a CC BY model kept as is (own cockpit, lamps, rim), flat paint                      |
| `audi_rs6`        | Audi RS6           | AWD   | C8 RS6 Avant from a CC BY model kept as is (own cockpit, lamps, rim), flat grey paint                       |
| `porsche_911_930` | Porsche 911 (930)  | RWD   | 1975 911 Turbo from a CC BY model kept as is (own lamps, rim, no interior), flat yellow, test car           |
| `subie_wrx_sti`   | Subaru WRX STI     | AWD   | 2019 STI saloon from a CC BY model kept as is (own cockpit, lamps, rim), flat blue paint, released          |
| `pezetka`         | Fiat 126p          | RWD   | 1970s rear-engined city car from a CC BY model kept as is (own cockpit, lamps, rim), blue-grey              |
| `audi_quatro_gto` | Audi Quattro GTO   | AWD   | 1989 IMSA GTO racer (five-cylinder turbo, 720 hp), own model built in code, test car                        |
| `norma_m20_fc`    | Norma M20 FC       | RWD   | open hill-climb prototype (V8, ~750 hp), own model built in code, red and yellow, test car                  |

> > > > > > > origin/main

- A car is `cars/<car>/<car>.ts` (a `CarDef`: physics + model + sound) with its README. A GLB in `public/models/cars/` replaces the
  car's own body (`cars/shared/car-gltf.ts`; credits in `public/models/CREDITS.md`). Imports: rally-car-import skill.
- **Liveries:** `model.paints` lists liveries (`design`) and plain colours (that model's factory colours; the maker's classic ones on
  a race car, whose `gltf.liveryParts` follow them). A livery is one number everywhere (settings, `?livery=`, replays): the index in
  that list (add at the end only) or `0x1000000 + rgb`, the player's **Custom colour**. Shared by sister cars (`cars/shared/designs/`): `flag`, `blocks` (needs a `girth.json`), `tricolour`, `swoosh`, `twin`. `team` = the car's shapes in a parked team's colours.
- Every car has a body without its GLB: hand-built `model.custom` (Zastava) or `model.profile` (`cars/<car>/profile.ts`,
  baked by `scripts/car-model/side-profile.mjs`): the boxy side outline extruded to the body width with its glass and lamps
  tagged (`cars/shared/profile-body.ts`), shown only if the GLB fails to load. It wears the car's livery, box-projected
  onto the atlas (`CarAtlas.layout`). Car viewer `fallback=1` shows it.
- The city maps' parked cars (`street_car`, `taxi`; `assets/builders/vehicles.ts`) are NOT the rally cars: they are 10 cars of a CC BY pack with
  their own triangles and textures (`street-car-models.ts`, data `street-cars.data.ts`, atlas `street-car-atlas.jpg` + `street-car-mask.png`; baked by
  `scripts/car-model/street-pack-extract.py` + `bake-street-textures.py` + `bake-street-cars.mjs`, flags in their headers). LOD 0 is the full model with its wheels
  rounded at load (`wheel-rounding.ts`: the rings of the pack's 20-sided tyres and rims and 12-sided hubs get twice the sides on the half that faces out, on their own circles; spokes, body and uv untouched, no edge shared with the body is split; also the US fire engine), LOD 1 / 2
  meshopt reductions (budgets: `tests/rally/street-car.test.ts`). One shared material (`streetCarMaterial`): the atlas, with the paint (per-vertex `color`)
  multiplied in only where the mask is white; the taxi adds its sign base (`vehicle`) and lit sign (`taxi_sign`, glows at night). Variants 0-9 = model
  (`STREET_CAR_MIX` weights the streets' picks; 10-12 = the white hatch, dark sedan, white minivan a map places); LODs set `separateVariants`.
- Pack 7's five vans and trucks (`service-vehicles.data.ts`, `bake-street-cars.mjs --vans`, `serviceVehicleModel`) share that atlas and dress the service
  park (`builders/service.ts`: team paint through the tint mask, stripes and awnings a second `vehicle` part up to LOD 1, `PACK_VEHICLE_LODS`) and the
  Ajvatovci start-row lots; bake both lists again after every atlas change (budgets: `tests/rally/service-vehicles.test.ts`).
- `police_car` and `ambulance_us` (USA; `us-emergency-models.ts`, two vehicles of one CC BY pack) and `ambulance` (elsewhere;
  `eu-ambulance-model.ts`, one CC BY van) keep their own textures, one atlas and part each; bakes: `bake-us-emergency.mjs`, `bake-eu-ambulance.mjs`.
- The two fire engines (`fire_truck` = the US engine of Jackie's junctions, `fire_truck_mk` = the Macedonian engine at a start control; `MapDef.country`
  picks) are two CC BY models with their own livery and one atlas each (`fire-truck-models.ts`, `fire-trucks.data.ts`, `fire-truck-us.jpg` /
  `fire-truck-mk.jpg`, so a map loads only its engine's image): `street-pack-extract.py` + `bake-fire-truck-textures.py` + `bake-fire-trucks.mjs` (scale, turn
  and LOD budgets are its `MODELS`; mesh helpers shared with the street cars in `street-bake-lib.mjs`). No paint tint, no add-ons.
- The Ajvatovci yards' cars and vans (`MODEL` in `maps/ajvatovci/start-row/build/vehicles.ts`) are these models (a few per kind taken in turn, scaled to the
  footprint, drawn per instance colour through the tint mask in three distance tiers `CAR_LOD_RANGE`, then a two-box stand-in). Their trucks
  (`truck-models.ts`) are baked from two CC BY models by `scripts/car-model/bake-trucks.mjs` (data `truck-models.data.ts`): `tractor` + `trailer`, a `tanker`
  (tractor and trailer chassis under a code-built tank), a `cab` under a code-built body (`box`, `cab-tow`, `cab-reefer`) and a `dump` truck whose back is
  swapped (tipper, flatbed, van body, tank, `tow`, `reefer`; `truck-backs.ts`); box-truck places go to these in turn (`RIGID_CYCLE`). The models keep their
  own triangles (welded, never simplified) and textures, the code adds nothing to lamps or grilles; `cab` / `paint` parts take the placement's colour through
  a tint mask (`truckMaps`) and the `tyre` model is the template for the axles. Textures + masks: `scripts/car-model/bake-truck-textures.py` (run after
  `street-pack-extract.py --images`, then `bake-trucks.mjs`); the hub-cap emblem is blanked there.
- Car GLBs are committed plain (the model scripts and `hull-fit.test.ts` read them); the build copies them meshopt-compressed
  (`scripts/car-model/glb-meshopt.mjs`, about half the size, same meshes; `car-glb-meshopt.test.ts` checks every file).
- **Crew** (`game/car-crew.ts`, `assets/builders/crew.ts` + `crew-*.ts`): a driver and co-driver in every car whose cockpit shows through its
  glass, built for it in the people worker from `model.cockpit` (seat, wheel, roof and floor as modelled; `rhd` swaps the seats; measured with
  `scripts/car-model/cockpit.py`). A mid level by default, the full one within a few metres. `game/car-crew.ts` moves both with the car, takes
  the driver's hand to the levers and turns the notes. Car viewer `crew=0` hides them; `crew_seated` in the asset debugger shows one.
  - Suit (MakeHuman garment) and helmet (modelled) come from `scripts/crew/`. A painted livery's `CarAtlas.crew` (`cars/<car>/livery.ts`) gives
    colours, motif and optionally the suit's own design (`CrewLivery`), else the paint colour with white panels (`plainCrew`). The suit is painted
    into its uv map (`crew-suit-designs.ts`, `crew-suit-paint.ts`), the helmet cut into its mesh. No shadow: cabin and straps shade the vertex colours.
- **Door plates** (`cars/shared/rally-badge.ts`): our own event plate (emblem, car number, map name) projected onto both front
  doors. Liveries have no lettering; `bonnetNumber` adds the player's number.
- **Release flags** (`release.ts`): `CARS_LIST` / `STAGES_LIST` / `WEATHERS_LIST` list every car / stage / weather id (a map ships when one of its stages does; a hidden weather is left out of the Weather picker and `?weather=`); `hideInProd: true` = dev server + `npm run build:test` only (TEST badge). Same flag and `RELEASE_BUILD` check (`src/shared/release.ts`) as `game.json`.
  Unknown ids fall back to the defaults; `tests/rally/release.test.ts` guards the lists. The flag only hides - code still ships.

## Sound (`game/audio.ts`, `game/engine-dsp.ts`, `game/engine-sound.ts`)

All synthesised (Web Audio, no samples), tuned per car by `CarDef.sound` (`CarSoundDef` in `cars/shared/types.ts`).

- **Engine** (`EngineDsp`, an AudioWorklet): one exhaust pulse per firing, with jitter, at the crank angles of the firing
  order (`firing()`), through header and turbine per bank, merge (`pipes.layout`), tail pipe and silencer. Rasp = steep pulse fronts, not noise; the deep note needs unequal bank runs on a V8 (`tipLag`), long pulses on a four. Off the throttle the pulses turn two-way (`overrun()`). Second output: intake and
  valve train. `engineDspConfig()` maps the car to it.
- **Levels**: `engineNorm()` measures each car once: a common level at full load, idle under it.
- **Worklet module**: a Blob URL of `EngineDsp.toString()`, so no imports, helpers or class fields. Without AudioWorklet a PeriodicWave plays (`engineWave`). A replay export waits for `CarAudio.ready`.
- **Positional sources**: exhaust tips, engine bay and each side's tyres, placed by `frame.view` (pan, distance, Doppler). `LISTENER` shades the mix per camera mode.
- **Events**: turbo whistle (pitch = shaft speed), spool hiss and blow-off (`turbo.bov`), anti-lag bangs, overrun `pops`, shift clack + ignition
  cut (`gearbox: 'sequential'`), `gearWhine`, rev limiter stutter. Tyres per side (`frame.wheels`): `ROLL_SOUND`, `SLIDE_SOUND`.
- **Start**: the first key press or click unblocks the sound (not a held key); pause / a hidden tab suspend it (`sync`).
- **Surroundings**: open-air reverb (`openAirImpulse`), more near trees; an echo per side off a bank or
  wall within 18 m (`RallyGame.probeSoundWalls`, only on height chunks already built).
- **Tunnels**: `World.tunnelAt` -> `setEnclosure`. On a v2
  map: the bore over the car (`NetField.boreAt`) or another road's deck (`overpassAt`). Never 0 under a slab, or the whump repeats.
- **Sound debugger**: car viewer "Sound" section (`debug/sound-debug.ts`, console `__carViewer.sound`): tick "Sound on", then set
  the driving state, surroundings and listener (in the URL, `s...`); `mute=1` starts muted.

## Physics and set-up

Each stage recommends a tyre (`MapDef.tyre`) and with it a suspension preset (gravel soft, mixed medium, tarmac stiff). Each car
has its own tyre sizes per tyre family and a tyre grade (road / rally / slick) (`physics.tyres`), suspension presets (`physics.setups`) and gearings (`physics.gearings`). Grip =
surface x compound x tyre size / grade x set-up. Details and tuning workflow: [PHYSICS.md](PHYSICS.md), rally-physics-tuning skill.

**Setup screen** (`game/menu.ts` `setupSelect`, `game/setup-bench.ts`, `Showroom.renderBoxes`): optional; most players never
open it.

- The menu slab with one row per setting: **Tyres** (five: soft and hard tarmac, mixed, hard and soft gravel; grip pips per
  surface of the stage), **Suspension** (travel, ride height, spring, rebound, the car's soft-stiff range), **Gearing** (top speed,
  final drive, pull; race cars only, else "Standard"). `RECOMMENDED` marks the stage's pick.
- ↑↓ / D-pad pick the row, ←→ or the row's arrows change it, Enter / A on the active row steps to the next option, Esc / B back.
  Choices are not saved (they reset with the stage or car); the URL and the leaderboard carry them.
- The part window top right shows the active row's pick: a transparent DOM element; `renderBoxes` draws the showroom, then the
  part's studio camera (`setup-bench.ts`) into it; gearing shows its speed-per-gear chart there. Call `showSetup(carId, boxes)`
  again after the menu re-renders. Styles: `game/menu.css` "Setup screen".
- In game: no set-up HUD; a "hold on!" line at GO for a poor tyre pick; the dash shows the four tyre temperatures
  and a disc mark per wheel (PHYSICS.md "Tyre temperature" / "Brakes"); `F2` shows tyre, set-up, per-wheel grip, tyre and disc temperature.

Rendering: `cars/shared/tyre-mesh.ts` (carcass, tread band, lettering ring), `tyre-tread.ts` (tread pattern per compound:
normal + groove maps, materials, dust tint), `tyre-sidewall.ts` (wordmark, tyre name, compound band), `suspension-mesh.ts` (per
`model.suspensionStyle`), `buildWheelSet` in `car-model.ts`.
Tyre detail levels (`tyre-lod.ts`, `CarModel.setTyreLod` from the game loop): the full displaced tread at rest, below 20 km/h and
within 9 m of the camera; a ~3k-triangle tyre with the same normal map further away (no lettering past 25 m); above 20-40 km/h
(dithered crossfade) the same low tyre with the tread smeared along the rolling direction (no strobing). Replays scale the speed by
the playback rate (paused = full detail). Never called (car viewer, showroom, setup bench) = full detail.
Cars whose model has empty wheel wells set `model.cornerSuspension` (`cars/shared/corner-suspension.ts`): a coil-over in the car's
style plus arms / drive shafts, following the live wheel travel (Zastava, M3, GT2, C4, Lancer; Skoda, Fiesta, 22B show the model's own).
A wheel GLB rim with `COLOR_0` vertex colours (two-tone, Porsche 930) gets its own `vertexColors` material (`rimColored` in
`car-model.ts`); `rim.caliper: false` draws no caliper.

## Architecture

```
physics/      pure TS, no scene / DOM -> testable in node
  vehicle.ts    raycast-suspension rigid body, 240 Hz fixed step
  tire.ts       combined-slip tyre curve (friction ellipse)
  drivetrain.ts engine curve, gearbox, launch clutch, diffs
  surfaces.ts   grip / dust / bump per surface  <- tune surfaces here
world/        map data -> deterministic world
  road.ts         centreline at 1 m, height smoothing, spatial queries
  terrain-gen.ts  noise + real heightmap + pads + channels + road carving + splat
  heightfield.ts  chunked 1 m height cache = shared truth for physics and the LOD0 mesh
  scatter.ts      per-chunk placement, road-side rules, props, colliders (trees posed by trees/placement.ts)
  world.ts        ties it together; physics ground; spawns, stage layout
  terrain-renderer.ts, instance-streamer.ts, road-mesh.ts, building-mesh.ts, landmarks.ts, ...
assets/       catalog.ts (variants, LODs, colliders <- add assets here), builders/, library.ts (cached geometry)
trees/        L-system trees: species -> grammar -> skeleton -> mesh -> impostor -> placement -> draw (worker + IndexedDB cache)
cars/         index.ts registry; <car>/ per car; shared/ = body, parts, tyres, suspension, livery, door plate
engine/       renderer, quality, sky / sun / fog / IBL, world shading, textures, materials, texture arrays
game/         rally-game.ts (frame loop), input, camera, stage timing, HUD, effects, audio, autopilot, menus
maps/         one folder per map (info.ts, map.ts, stages.ts, baked data), shared/ (format + helpers), index.ts registry
tools/        dev-only builders (stage cards)
pages/        entry points listed in game.json; debug/ = tool page shell
```

- **One-off work mid-stage** (liveries, printed shirts, parked cars): `inSlices` (engine/slices.ts), 2 ms a frame, on in-memory canvases (a GPU canvas compiles shaders).
- **Lost WebGL context or WebGPU device** (`onContextLoss` in engine/renderer.ts): render-target bakes (impostors, crop cards, env maps,
  far shadow, ground occlusion) do not survive one, so the stage stops under a "Graphics reset" notice and reloads once
  the context is back (the menu just reloads). `disposeRenderer` ends a renderer and its ResizeObserver.
- **WebGPU** (the default; `?renderer=webgl`: WebGL; `engine/gpu/`; how it works: root `DETAILS.md` "WebGPU"): `materials.ts` converts each material by its `defines` and recipe,
  `world.ts` + `lights.ts` = `world-shading.ts`, `post*.ts` = `post-fx.ts` + `motion-blur.ts`. Grass (`world/gpu-grass-field.ts` says what grows where): `turf.ts` and
  `blades.ts` near the camera, then the terrain's shader to 1 km (`sward.ts`, `crop.ts`: wheat). `blades.ts`: compute passes list the stems in view, two indirect draws show them; a stem is a hash of its cell, so it never moves. Trees: `trees/gpu/`
  (`forest.ts` = `TreeRenderer`, a compute pass picks levels and fades and lists what is seen; `far.ts` = the far trees); no WebGPU: `prepareRenderer` takes WebGL.

## Performance rules (keep these)

On a forest stage the CPU side of a frame is mostly draw submission (three.js + ANGLE), the GPU side mostly trees.

**Measuring**

- Compare old / new in the same page, interleaved (switch at runtime), on the median and p99: runs minutes apart, other benches or a background tab swing a
  result 2-3x.
- Judge slow frames with vsync on: uncapped, a CPU frame shorter than the GPU frame shows up as 20-40 ms back-pressure spikes.
- Tools: `__rally.benchmark(n)` / `__rallyProbe()` on `npm run dev:noreload`.

**Frame pacing**

- Background work shares one budget a frame (`RallyGame.frameSlack`), spent in order by terrain, objects, the tree job and
  the canopy. Never give a system a fixed slice; the ground near the car is built whatever it costs (`URGENT_MS`).
- No garbage in per-frame or per-texel loops: hot loops take plain numbers and typed arrays (`splatEllipse` in
  world/canopy-shadows.ts).
- Per-instance caches live on the instance (`ScatterInstance.streamed`), never in a `WeakMap` over every scatter
  instance: one with 300k+ entries made 30-50 ms GC pauses. A chunk's colliders are made when first asked for (a forest has a million).
- Big GPU uploads go up in row bands (`copyTextureToTexture`), never whole while driving. Pictures first drawn mid-stage: `decodedTexture`.
- Many small texture updates a frame (the trees' `TreePool.flush`) call `texSubImage2D` with a tight piece of the
  array each: unpacking with skipped rows of a big array is slow in Firefox.
- Never write into a buffer the GPU drew from last frame: rotate copies (`COPIES` in game/tyre-marks.ts,
  world/far-shadow.ts) and upload only the used range. A buffer drawn but never written turns static on ANGLE / D3D11 and
  its next write waits for the GPU: the tyre marks re-upload one quad every frame.
- Canvas textures use a CPU-backed canvas (`willReadFrequently`); gantry clocks redraw only near the car (`CLOCK_NEAR`).

**Draw calls**

- Never clone geometry or materials per instance: `getAsset(id, variant, lod)` -> `InstancedMesh`. Variant sets draw
  every variant of an LOD in one mesh (`getVariantSet`, `?variantsets=0`).
- Whole-map static meshes are merged per material into a `BatchedMesh` at load (`world/static-batch.ts`,
  `STATIC_ROAD_GROUPS`; the Ajvatovci fleet's own by `buildFleet`); anything that changes later stays a plain mesh. No `BatchedMesh` for streamed meshes (terrain
  tiles): writes into its shared buffers stall ANGLE / D3D11.
- Tree batches: one `multiDrawElementsInstancedWEBGL` per material and part (`trees/multi-draw.ts`), per-tree data in a
  float texture (`TreePool`); `?multidraw=0` draws one call per batch.
- Terrain tiles merge per LOD band and reuse released geometry (`terrain-renderer.ts`, `MERGE`, `SPARE_TILES`). A block
  over the map edge merges too, cut to the map (`grid`): never a strip of single chunks along the edge.
- A `discard` goes in its own material variant, used only where it is needed: the near terrain's culvert holes
  (`getTerrainMaterial(far, holes)`) draw on the tiles a culvert stands on; warm-up meshes (`TerrainRenderer.warmUp`) compile it and the far variant at load (far tiles come from the terrain worker once it is ready).
- At most 16 samplers in a shader program (D3D11 / most GPUs; SwiftShader in CI allows more). The stage road, batched, is
  at 16 at night (the headlights' shadow map): a new road texture goes into an array layer or reuses a world uniform (`wsMacro`), as `junctionLayers` does. three counts vertex textures in too: `RallyGame` raises `capabilities.maxTextures` for the sky grid's.
- Many materials = many draws: use a texture array (`engine/texture-array.ts`). A custom shader scales
  `envMapIntensity`, never replaces it.
- The car's lamps are compiled into every lit shader at night: `wsLowBeam` returns first where a beam cannot reach, and a spot
  light that lights nothing skips `RE_Direct`. Keep both exits ahead of any new lamp maths.
- Scatter LOD1+ buckets draw only the camera's view (`InstanceStreamer.setView`); a shadow-casting one (people close up)
  is culled whole by the sphere round its instances (`bound`), in the main and the shadow pass.
- Empty InstancedMeshes are hidden (each still costs a draw setup). A split by camera distance runs before the render
  (the road `DistanceCull` calls `userData.beforeRender`), not in `onBeforeRender`, which needs a visible mesh; the
  cull hides an empty InstancedMesh only under such a hook (nothing else would show it again once filled).
- Level fades (`world/lod-fade.ts`, catalog `fade`: grass, weeds, crops, vines, people): a level change at a rebuild draws
  the instance in both buckets for 0.3 s with a per-instance `instFade` (start, role); the fade copy of the material
  (`lodFadeMaterial`) dithers the two with the trees' 8 x 8 pattern, only while a fade runs (its `discard` costs early
  depth). One copy casts the shadow; when the fades end, a bucket without outgoing copies draws plain again (`endFades`), one
  with them at the next rebuild. The far end of the last level fades too (grass: plant by plant, `thin`),
  and while driving an instance new to the stream fades in.
- Wheat depth prepass (`engine/crops.ts` `setCropPrepass`, streamer `prepassChild`): every wheat mesh has a child drawing
  the same instances first, depth only (the lit program itself, stopping after the alpha test), and the lit cards then test
  LESS-OR-EQUAL without writing depth, so each pixel of a field is lit once instead of once per card layer. Instances are
  committed nearest first. It follows the trees' sprite prepass and its load check (off on touch devices); `?cropprepass=0|1`
  forces it, the perf panel switches it. Wheat stops swaying past 40 m (`RALLY_WIND_FAR`).
- Meshes that never move set `matrixAutoUpdate = false`; transparent `DoubleSide` materials set `forceSinglePass`.

**GPU**

- The ground draws after all that stands on it (`GROUND_ORDER`), the sky last, at the far plane: covered pixels skip them. Nothing
  opaque may count on either being under it (the horizon backdrop's `depthPush` in world/horizon.ts).
- Trees: how they are drawn, their levels,
  fades and shadows: the tree spec ([ProceduralTrees](../../../.claude/reference/trees/ProceduralTrees.md),
  [Drawing](../../../.claude/reference/trees/Drawing.md), [Performance](../../../.claude/reference/trees/Performance.md)).
  Measure with the tree overlay (`F6`) and `?treebench=1`.
- Past `forestDistance` the far forest takes over (`world/far-forest.ts`: far tree impostors to `FAR_REACH`, WebGPU `FAR_REACH_COMPUTE`, then the
  canopy shell). Its canopy map comes from the generated scatter chunks, elsewhere the tree rules (`estimate`); a map
  with a real canopy raster (`landcover.canopy`) raises it to the real canopy share and stand height (`realCanopy`), as
  the scatter's woods are thinner than the real ones. The far trees ramp from the scatter's cover to it (`FAR_RAMP`).
- A map can end its trees sooner (`MapDef.forestDistance`, under the quality's): a flat closed forest (Rattler, 250 m),
  where the trees past the first rows are hidden and cost only GPU time. Never on a map with views over the woods.
- Such a forest also thins its depth (`ScatterRule.deep`): past `from` m from the road and from every cell outside its
  woods covers (`Landcover.depthAt`), only a hashed share of the trees stays, so every tree line facing the road, a
  meadow or water stays whole. Each kept tree counts for the dropped ones in the far forest and canopy shadow maps
  (`ScatterInstance.weight`), and is always an impostor past 92 m (trees/draw.ts `hidden`); the first rows take their
  level by size on screen; `rows` makes the trees behind a tree line's first rows impostors too (not thinned). Stage
  only: free drive keeps every tree (`World` `thinDeep`; its scatter skips the stage cache). Rattler keeps 30 % past
  40 m, the stage's reset distance, and 15 m of rows.
- Render scale option (Auto / 100 / 85 / 70 / 50 %, `RENDER_SCALE`; Auto goes down to 50). Auto (`game/auto-scale.ts`) takes the most
  that holds 60 fps, in one step, and starts from the last one that did. A lower scale draws a smaller part of the post
  target (`setRenderScale`), which `engine/gpu/upscale.ts` brings to the screen with sharp edges. WebGL without an effect
  on resizes the canvas (its post target compiles every shader again), before the frame renders: a resize clears it.

**Streaming and distances**

- Streaming is time-sliced within the frame budget: terrain, the 1 m heightfield, grass chunks
  (`ScatterField.detailSteps`), instance re-bucketing. Whole-map work uses `world.analytic` and spatial grids, never
  all-against-all.
- Scatter chunks past 1.25 x the view distance are dropped (`ScatterField.pruneChunks`), so memory stays flat.
- Nothing is drawn past the streamed terrain (`quality.viewDistance`; the road group via `world/distance-cull.ts`).
  Knobs: `engine/quality.ts`, LOD distances in `assets/catalog.ts`, `TERRAIN_LODS`, the **Object distance** option.

**Shadows**

- Only LOD0 casts shadows, so every LOD0 radius must reach the far edge of the shadow box (1.5 x `shadowExtent`).
- The shadow pass is triangle bound: hidden parts do not cast, and a whole-area `InstancedMesh` is never culled.

**Loading**

- Loading ends with a warm-up (`RallyGame.init`): compile, then one render with culling off, so shaders (shadow pass
  included) and uploads happen behind the loading screen. A material first used mid-stage compiles then (a hitch): it
  must be in the scene at load (`assetIds` adds the world-placed assets).
  The warm-up also redraws the ground occlusion once, and draws a bucket caught mid-fade with its plain materials too.
  Compile only there, not after each load phase: on a cold driver cache the D3D driver then stalls the first frames
  after the screen goes.
- **Disk cache of generated data** (`world/gen-cache.ts`, IndexedDB `rally-gen` via `gen-cache-worker.ts`): what a load
  generates (scatter chunks packed by `packObjects`, heightfield chunks, coarse terrain tiles, crop cards) is written after the load in idle time; the next load of that stage reads it back in the worker instead of generating. Keys start with the build id (`__BUILD_ID__`, new on every production build:
  no stale entry after any code or map change) and the scope `<map>|<stage>|<season>` (what `new World` is built from);
  other builds' entries are deleted on the next write, 4 stages kept. A read that fails or takes > 3 s generates.
  Off unless Options -> Stage cache is on (`settings.stageCache`: it takes disk space; switching it off deletes the database)
  or `?gencache=1` (on a dev server the only way, keyed by its start: restart it after a generator change). Stats:
  `__rally.genCacheStats`.
- **What stands on the chunks is placed by a worker** (`world/placed-chunks.ts`; not on touch devices): one of its own while the
  stage loads. What it has not placed the page does, in slices (`Scatter.chunkSteps`): the same objects.
- Baked meshes are binary: a `*.data.ts` holds the numbers, its `*.data.bin` the packed meshes (`shared/data-bin.ts`,
  `scripts/data/data-bin.mjs`), fetched at the module's top level; a decoder reads a mesh through `dataView`.
- Background work runs in module workers (`shared/worker-pool.ts`): tree variants, leaf atlases, people, procedural
  textures. `play.ts` starts the tree and terrain workers while the map data loads. `__rally.loadTimings` splits the load by phase.
- **The roads the stage loads with are made in the terrain worker** (`TerrainJobs.network`) while the page makes the
  rest of the road mesh; `v2/net-geometry.ts` is what crosses over. No worker, or a silent one: the page runs the same code. Nothing
  under `netGeometry` may touch a canvas or a material. Its searches use `near-lists.ts`.
- **Roads near the race first** (`NetworkDef.loadFirst`, an outline; Ajvatovci): only its roads are meshed at load. The rest
  is built in ~512 m chunks (`v2/net-chunks.ts`) by the terrain worker when the camera comes near (`world/far-roads.ts`:
  250 m in a race, 1.2 km in free drive), a mesh a frame. The network is solved whole: ground and drive never wait.
- Every map samples its terrain tiles and the map of its tall plants (`plant-samples.ts`) in one worker (`world/terrain-jobs.ts`, `terrain-worker.ts`), with its own `World`:
  1 m chunks and coarse tiles (`terrain-samples.ts`). The load asks for them before it builds the roads (`request`) and goes on once
  they are there (`OPEN_GROUND` m out where the low-detail ground lies below). The page samples inline until the worker is ready, for a near
  tile that is late, and at load on a map without that ground. The tiles are the same either way (`tests/rally/terrain-jobs.test.ts`).
  One worker: more busy threads cost frame time on a laptop (CPU and GPU share its power). It gets two jobs at a time: the WebGPU grass's tiles first, then the ground ahead of the car,
  and last any tile coarser than the one already there (`TerrainRenderer.plan`). Until a
  tile is in, road network (v2) maps draw a low-detail ground under the whole map (`world/far-ground.ts`: 32 m vertices, one draw,
  roads opened as on the coarse tiles, sampled by the worker from the start outwards), less the chunks a streamed tile covers.
  Its index switches between two buffers (`SWAP_MS`): writing into a buffer the GPU still draws from stalls ANGLE.
- A long load-time task holds every worker pool up: slice once-per-page bakes (`bakeCropCards`). Long synchronous steps
  set their label and `paint()` first.

## Temperatures (`StageDef.temps`)

Each stage lists `[air, road]` °C per season and time-of-day slot, hardcoded and researched, in `maps/<map>/stages.ts` (the
three Galichica stages share one table). The road is the stage's first surface. The stage's own slot sits at its own
`timeOfDay` (bold below) and a stage can move other slots (`StageDef.slotHours`: Vodno's early morning is 08:00); that cell, in
the season the stage opens in (`StageDef.season`), is the default look. Edit a cell to retune it: the stage screen and the
tyres follow, nothing is computed. Hours between the slots blend them, `?air=` overrides the air, a new stage needs a full
table (`tests/rally/seasons.test.ts`). Source figures: PHYSICS.md "Climate". The table below is written from the data
(`tests/rally/temps-doc.test.ts` fails when it is stale: `UPDATE_TEMPS_DOC=1 npm run test:rally -- temps-doc` rewrites it).
Each table holds at the stage start (its lowest point, `Vehicle.setClimate` `refHeight`): the car's air falls 6.5 K per km of
climb (`AIR_LAPSE`, tyre-temp.ts) and the road with it (the sun gap stays), so Petralica is ~3.4 K and Galichica ~4.5 K
colder at the top. Select stage shows "At the top" for climbs of 50 m or more (`loadStageRise`, from the stage card's route).

<!-- temps-matrix -->

| Stage                                                        | Season | Early morning | Mid day     | Afternoon   | Evening | Night   |
| ------------------------------------------------------------ | ------ | ------------- | ----------- | ----------- | ------- | ------- |
| `test` (15:48)                                               | spring | 5 / 7         | 12 / 20     | **14 / 19** | 13 / 14 | 3 / 3   |
|                                                              | summer | 11 / 15       | 18 / 30     | **20 / 27** | 19 / 21 | 9 / 9   |
|                                                              | autumn | 3 / 5         | 10 / 15     | **12 / 15** | 11 / 12 | 1 / 1   |
| `ajvatovci` (07:30)                                          | spring | **13 / 19**   | 20 / 32     | 21 / 30     | 20 / 22 | 10 / 10 |
|                                                              | summer | **27 / 35**   | 34 / 53     | 35 / 48     | 34 / 37 | 24 / 24 |
|                                                              | autumn | **14 / 18**   | 21 / 28     | 22 / 28     | 21 / 22 | 11 / 11 |
| `vodno` (10:00; early morning 08:00)                         | spring | 9 / 14        | **14 / 26** | 18 / 28     | 17 / 19 | 7 / 7   |
|                                                              | summer | 30 / 40       | **35 / 54** | 38 / 55     | 36 / 44 | 26 / 26 |
|                                                              | autumn | 2 / 3         | **6 / 11**  | 10 / 15     | 8 / 9   | 1 / 1   |
| `petralica` (16:30)                                          | spring | 11 / 14       | 19 / 37     | **21 / 35** | 20 / 31 | 11 / 11 |
|                                                              | summer | 16 / 20       | 26 / 47     | **28 / 46** | 28 / 42 | 17 / 17 |
|                                                              | autumn | 11 / 11       | 21 / 35     | **24 / 34** | 23 / 30 | 14 / 14 |
| `galichica_west` · `galichica_east` · `prespa_ohrid` (09:00) | spring | **13 / 23**   | 18 / 36     | 20 / 37     | 19 / 30 | 10 / 10 |
|                                                              | summer | **19 / 32**   | 25 / 47     | 28 / 48     | 27 / 41 | 16 / 16 |
|                                                              | autumn | **9 / 13**    | 14 / 24     | 17 / 25     | 17 / 20 | 9 / 9   |
| `jackie` · `jackie_westbound` (08:00)                        | spring | **15 / 21**   | 20 / 38     | 22 / 39     | 22 / 34 | 16 / 16 |
|                                                              | summer | **24 / 31**   | 28 / 50     | 30 / 51     | 30 / 45 | 24 / 24 |
|                                                              | autumn | **12 / 13**   | 17 / 26     | 19 / 27     | 19 / 23 | 14 / 14 |
| `rattler` (15:30)                                            | spring | 8 / 8         | 16 / 24     | **18 / 25** | 16 / 17 | 7 / 7   |
|                                                              | summer | 15 / 16       | 24 / 34     | **26 / 36** | 23 / 26 | 14 / 14 |
|                                                              | autumn | 4 / 4         | 12 / 18     | **14 / 19** | 11 / 11 | 4 / 4   |
| `glasbach` (14:00)                                           | spring | 4 / 4         | 11 / 17     | **13 / 19** | 10 / 10 | 4 / 4   |
|                                                              | summer | 13 / 13       | 21 / 31     | **23 / 33** | 19 / 22 | 12 / 12 |
|                                                              | autumn | 6 / 6         | 11 / 16     | **13 / 18** | 10 / 10 | 6 / 6   |

<!-- /temps-matrix -->

## Screenshots

README / map / car / cover pictures are retaken with `scripts/rally/screenshots.mjs` (dev server up; `--only <id>` for some, `--settle <s>`
for the wait that lets trees stream in, default 60; ids and every setting in `scripts/rally/screenshots.json`). Cars stand on their `pictureRoad`; a stage one is the WebGPU game canvas at 1536x864 (no HUD), `quality=high` (night `medium`), car on
the road at `?spawn=<m>` (`start` = the stage start) in free drive, chase camera, dry, default livery, the stage's
own season and hour unless the row says otherwise. The same link plays the spot:
`/games/rally/?stage=<stage>&car=<car>&season=<season>&tod=<hour>&spawn=<m>&mute=1`.

`scripts/rally/verify.mjs` (`npm run verify:rally`) takes the same views as evidence for a change: `--spot <id>` (any id of `screenshots.json` or `verify-spots.json`, `--list`) on the running dev server, and with `--vs <url>` also on a second one (a checkout of `main`), then prints per spot the console errors, draw calls and triangles of one frame (compare counts on road spots: at a `start` they vary by load) and writes a before | after sheet to `.verify/` (git-ignored; attach it to the PR thread). Exit code 1 on a console error.

| Picture                        | Stage            | Car             | Position                    | Season, time  | Shows                                                                                                          |
| ------------------------------ | ---------------- | --------------- | --------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------- |
| `ajvatovci/start-street.jpg`   | ajvatovci        | skoda_rally     | 200 m                       | summer 07:30  | Start street between the warehouses                                                                            |
| `ajvatovci/farmland-road.jpg`  | ajvatovci        | skoda_rally     | 1500 m                      | summer 07:30  | Farmland road: wheat left, meadow right, power line ahead                                                      |
| `ajvatovci/hill-road.jpg`      | ajvatovci        | skoda_rally     | 2950 m                      | summer 07:30  | Village edge: first houses, crew at the junction                                                               |
| `ajvatovci/night.jpg`          | ajvatovci        | skoda_rally     | 1500 m                      | summer 01:00  | The farmland road at night, headlights on                                                                      |
| `galichica/livada-pass.jpg`    | galichica_west   | skoda_rally     | 14000 m                     | autumn 09:00  | Climb to the Livada pass, bare slope                                                                           |
| `galichica/prespa-climb.jpg`   | galichica_east   | skoda_rally     | 24000 m                     | spring 09:00  | Climb from Lake Prespa, lake on the right                                                                      |
| `jackie/city-start.jpg`        | jackie           | ford_gt3        | start                       | summer 08:00  | Start of the stage in East New York                                                                            |
| `jackie/parkway.jpg`           | jackie           | ford_gt3        | 2700 m                      | summer 08:00  | Parkway bend, median Jersey and stone walls                                                                    |
| `jackie/night.jpg`             | jackie           | ford_gt3        | 2700 m                      | summer 01:00  | The parkway at night, street lamps lit                                                                         |
| `jackie/kew-gardens.jpg`       | jackie           | ford_gt3        | 6900 m                      | summer 08:00  | Kew Gardens, Union Tpke lanes beside the parkway                                                               |
| `petralica/valley-road.jpg`    | petralica        | skoda_rally     | 1900 m                      | summer 16:30  | Tarmac valley road, open fields, farms in the distance                                                         |
| `petralica/mountain-climb.jpg` | petralica        | skoda_rally     | 5500 m                      | summer 16:30  | Gravel climb, forested hill ahead                                                                              |
| `petralica/night.jpg`          | petralica        | skoda_rally     | 5600 m                      | summer 01:00  | The gravel at night, headlights on                                                                             |
| `rattler/ledge-climb.jpg`      | rattler          | subie_wrx_sti   | 300 m                       | summer 15:30  | The climb on the ledge, hardwoods and birch                                                                    |
| `rattler/mine-meadow.jpg`      | rattler          | subie_wrx_sti   | 1880 m                      | summer 15:30  | Old mine meadows on the plateau                                                                                |
| `rattler/finish-meadow.jpg`    | rattler          | subie_wrx_sti   | 5480 m                      | summer 15:30  | Wet meadow before the finish, white pines over it                                                              |
| `rattler/night.jpg`            | rattler          | subie_wrx_sti   | 1880 m                      | summer 01:00  | The mine meadows at night, headlights on                                                                       |
| `glasbach/village.jpg`         | glasbach         | porsche_911_930 | 1060 m                      | summer 14:00  | Past the village edge: rails, stone wall, houses, a fire engine and fans                                       |
| `glasbach/chicane.jpg`         | glasbach         | porsche_911_930 | 2322 m                      | summer 14:00  | The tyre chicane by the meadow, race-day crowd                                                                 |
| `glasbach/hairpin.jpg`         | glasbach         | porsche_911_930 | 4230 m                      | summer 14:00  | The long hairpin in the spruce and beech, gazebos on the bank                                                  |
| `test/forest-stage.jpg`        | test             | skoda_rally     | 600 m                       | summer 15:48  | Forest gravel between the pines, white marker posts                                                            |
| `vodno/start-line.jpg`         | vodno            | skoda_rally     | start                       | summer 10:00  | Car just short of the VODNO HILLCLIMB arch                                                                     |
| `vodno/hairpins.jpg`           | vodno            | skoda_rally     | 1325 m                      | summer 10:00  | Left-hand hairpin with the two-tier steel guard rail                                                           |
| `vodno/cross-ridge.jpg`        | vodno            | skoda_rally     | 4400 m (free camera)        | summer 08:30  | Free camera 100 m above the north slope at [170, -31], aimed at [-600, 775]: mast, cable car, Millennium Cross |
| `start.jpg`                    | ajvatovci        | zastava_101     | start                       | summer 07:30  | Zastava 101 at the start line of Ajvatovci Hill                                                                |
| `ui-stage.jpg`                 | menu             | -               | Start rally -> Select stage | stage default | first stage highlighted, 1280x720                                                                              |
| `thumbnail.jpg`                | jackie           | skoda_rally     | 3500 m                      | summer 08:00  | Portal cover, with thumbnail-640.jpg                                                                           |
| `public/og-image.jpg`          | portal home page | -               | -                           | -             | link preview 1200x630, taken after the cover                                                                   |

## Known limitations

- `new World` is one long task on the page. The road mesh is not in the disk cache (~70 MB a stage).
- A bare-earth DEM would help where the elevation model includes trees.
- Not done: tyre relaxation length, co-driver pace notes, car damage.
