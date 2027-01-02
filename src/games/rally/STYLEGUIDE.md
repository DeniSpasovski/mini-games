# Gravel Rally UI style guide

The look of the menus, the HUD and the pause / loading / results screens ("Stage Board"). Dark glass over the 3D view, amber
accent, condensed italic type and one 10° slant. All values live in [`game/ui-tokens.css`](game/ui-tokens.css); `menu.css`
and `hud.css` use `var(--ui-*)` only, so a change of look starts there.

| Welcome                                | Select stage                              | Select car                             |
| -------------------------------------- | ----------------------------------------- | -------------------------------------- |
| ![Welcome](screenshots/ui-welcome.jpg) | ![Select stage](screenshots/ui-stage.jpg) | ![Select car](screenshots/ui-car.jpg)  |
| **Setup car**                          | **On a stage**                            | **Results**                            |
| ![Setup car](screenshots/ui-setup.jpg) | ![HUD](screenshots/ui-hud.jpg)            | ![Results](screenshots/ui-results.jpg) |

## Principles

- **The 3D view is the hero.** No card over the middle of the screen on the stage, car and setup screens: Select stage and
  Select car give the map or car the whole width, framed clear of the bar and the card along the foot; the setup screen's
  two cards dock to the right edge, its slab stays on the left.
- **One primary action per screen**, a solid amber button. Everything else is a raised glass row.
- **Calm menus, loud moments.** Menus stay flat and dark; the energy goes into the start, the splits and the results.
- **Text sits on a plate.** Every HUD text group has a dark glass plate, never bare text over the sky.
- **Real places.** Stage plates and cards show the stage's own name, length and surface, not decoration.
- **Never hide an explanation by screen size.** When a screen runs out of room, show fewer options at once, not less text
  (tooltips never reach pad or touch players).

## Colour

![Palette: brand and surfaces, timing, ratings](styleguide/palette.svg)

|                                                | Token                               | Value                                   | Use                                                                 |
| ---------------------------------------------- | ----------------------------------- | --------------------------------------- | ------------------------------------------------------------------- |
| ![accent](styleguide/accent.svg)               | `--ui-accent` (`-rgb`)              | `#f0a020`                               | brand: primary button, selected edge, active row, route line        |
| ![on-accent](styleguide/on-accent.svg)         | `--ui-on-accent`                    | `#0e0d0b`                               | text on an accent fill                                              |
| ![glass](styleguide/glass.svg)                 | `--ui-glass` (`--ui-glass-rgb`)     | `#0a0b0d` at 90%                        | panels, slab, plates                                                |
| ![raised](styleguide/raised.svg)               | `--ui-raised` / `-hover` / `-solid` | white 7% / 13% / `#26282c`              | button and card fills (`-solid` where text scrolls beneath)         |
| ![line](styleguide/line.svg)                   | `--ui-line`                         | white 14%                               | hairlines, outlines                                                 |
| ![text](styleguide/text.svg)                   | `--ui-text` / `-2` / `-off`         | `#f4f1ea` `#b4bcc6` `#8a939f`           | primary, secondary, disabled / hints (each at least 4.5:1 on glass) |
| ![best](styleguide/best.svg)                   | `--ui-best`                         | `#9b4dff` purple                        | personal or overall best                                            |
| ![faster-slower](styleguide/faster-slower.svg) | `--ui-faster` / `--ui-slower`       | `#18a94a` / `#d9302a`                   | faster / slower than the reference run                              |
| ![penalty](styleguide/penalty.svg)             | `--ui-penalty`                      | `#ff5a48`                               | penalties, warnings, redline                                        |
| ![test](styleguide/test.svg)                   | `--ui-test`                         | `#e04fb3`                               | test-only car / stage badge (dev server)                            |
| ![rate](styleguide/rate.svg)                   | `--ui-rate-0` .. `-3`               | `#e0584f` `#f08a24` `#b9d86a` `#5fd08a` | grip and quality ratings, worst to best (not timing)                |

Amber is the brand and never means "good" or "bad": timing meaning only comes from the purple / green / red set,
ratings from the `--ui-rate-*` set (its orange is not the accent). "Recommended" is a white hairline chip, not green.

## Type

- **Display:** Barlow Condensed, 700 / 800, italic for titles, plates, values and times; uppercase with a little
  letter-spacing for buttons, tags and labels.
- **Body:** Barlow 500, 600 for emphasis.
- **Numbers:** every time, split, speed and distance uses tabular numerals (`font-variant-numeric: tabular-nums`) so digits do not jitter.
- Fonts are self-hosted (latin + latin-ext woff2, [`assets/fonts/`](assets/fonts/), SIL Open Font License, see
  [`THIRD-PARTY.md`](../../../THIRD-PARTY.md) and About > Built with). There is no Cyrillic cut; Cyrillic text falls back to the system font.
- No system font flash: `font-display: block` in `ui-tokens.css`, and the play page preloads the latin cuts (`gameFonts` in
  `rsbuild.config.ts`; a new cut used by the menu goes there too).
- Sizes: titles 34-80 px, stage timer 44 px, buttons 19-26 px, body 13-15 px, labels 12-14 px. Nothing below 12 px.

## Shape and components

- **One slant**, `--ui-slant` (-10°). Buttons, cards, chips, segmented controls, plates and HUD plates draw their fill on a
  skewed `::before`; the text stays upright. Radius 0-2 px, never pill or round (touch pads are the exception).
- **Slab** (`.menu-slab`): the left glass panel with a diagonal right edge; the panel on top of it scrolls, the slab does not.
- **Button** (`.menu-btn`): raised row; hover / focus add the amber left bar; `.primary` is solid amber with a white bar.
  Pad and keyboard focus draw on the skewed fill. The bottom button row (`.menu-buttons`) is opaque glass, so list text never
  shows through it.
- **Card** (`.menu-card`): same as a button; the selected card gets the amber bar and a 20% amber tint (solid amber is for
  primary buttons only, so the second text line stays readable). All cards in a list have one height: tags stay on one row, long text truncates.
- **Route and silhouette** (`.menu-route`, `.menu-silhouette`): amber drawing in a dark window at the start of a stage / car row;
  the cars share one scale. The best time sits under the silhouette in the grid.
- **Segmented control** (`.menu-seg`): slanted chips, the active one amber.
- **Tabs** (`.menu-tabs`): split a screen whose settings no longer fit (Options: Game / Graphics). Condensed uppercase on
  the title's line, over a hairline; the shown tab is white with a slanted amber underline, the rest `--ui-text-2`. Only the
  shown tab's panel (`.menu-tab-panel`) is in the layout, and the last tab shown is the one that opens next.
- **Options row** (`.menu-opt`): label and a note of one line at 1280x720, its control under them. A tab fits 720 px of height
  without scrolling; one that no longer does gets its settings moved or a new tab.
- **Step pips**: three slanted bars (Stage, Car, Go) under the screen title.
- **Spec card** (`.menu-side-card`, `.menu-times-card`): the glass detail card of Select stage, Select car and Stage times,
  docked at the slab's edge with the amber left bar. The three screens share one placement, so a new menu screen with a
  detail card reuses the class. On the one-at-a-time screens (Layout rules) it runs along the foot instead.
- **Details tab** (`.menu-card-min`): top right of the spec card where it sits beside a list (windows taller than wide); it shrinks the card to its description
  (what this stage or car is, never hidden) and hides the rest (stats, dropdowns, buttons). Stage times has no tab: the table is the
  point of that screen. The choice is kept while moving between the menu screens.
- **Stage plate** (`.menu-plate`): bottom right while loading: `S<n>` on amber (the
  stage's place on its map, so only a map with several stages goes past S1), then name, length and surface on glass.
- **Dropdown** (`.menu-select`): native `<select>` (keyboard and phone friendly) with the picked option's amber line icon in
  front, an amber left edge and our own chevron.
- **Icons** ([`game/menu-icons.ts`](game/menu-icons.ts)): 24 px grid line icons, 1.8 px stroke, `currentColor`. Amber in a
  dropdown (season, time of day), white on a setup tab (tyre, spring, gearbox).
- **Pips** (`.setup-pips`): slanted bars for a rating or an amount. Four lit in the `--ui-rate-*` colour for grip, five white
  for an amount (rebound, pull). Always with the word or number beside them.
- **Recommended** (`.menu-reco`): white hairline chip, no fill.

## Setup car

Every option is on screen; nothing is behind arrows.

- **Tabs** (`.setup-tab`: icon, label, the pick) over the open tab's **options** (`.setup-opt` cards: compound dot or spring
  bar, name, one line of numbers, the Recommended chip). Tyres go two to a row.
- ↑↓ pick the option, ←→ switch tabs. One primary button: Start stage. Reset and Back are glass.
- **Info card** top right (`.setup-info`): the pick's name, chip, description, numbers with pips, gear chart.
- **Stage strip** bottom right (`.setup-stage`, instead of the stage plate): `S<n>`, name, length and surface, the height
  profile with its splits, climb, air and road temperature, sky.
- The 3D view is the car in its service park: wide on arrival, then on what the open tab changes. Keep the middle and lower
  right of the screen for it.
- Short screens (phones): tabs without icons, tighter tiles, a smaller info card, no stage strip; the car sits lower, under
  the card.

## HUD

- Stage timer: italic time on a plate, amber underline; split chips under it, green when faster than the reference, red when slower; chips, split popup and sector bar all colour from the sector's own gap to the reference (`StageTimer.sectorDelta`), not the running total.
- Top left: stage name, sector bar (amber running, green / red when done), distance, on a plate with an amber edge.
  Touch: four seconds into the drive the name goes and the plate is half as wide (`.driven`).
- Bottom right: dash plate with rev bars, gear (amber italic), speed, TC / ABS flags (amber when active).
  Touch: a small one top right, under reset / pause; nothing covers the car or the road in the middle.
- Centre messages and the off-stage warning use the display face on a plate or a text shadow.

## Overlays

- **Pause** is the menu slab with the same slanted buttons.
- **Loading** is a centred glass box with the amber edge and a slanted progress bar, over the stage's baked card (aerial picture
  under dark glass), plus the stage plate.
  Leaving a stage (main menu, portal) shows the same box (`Loading menu…`), its bar easing on while the next page loads.
- **Results** is a wide glass box: your time, sector chips, then the stage's best times. The Weather column (here and in Stage times) is an
  icon beside both lines of a run: bright when it was not dry, a moon for a dry night; hidden while a build offers only dry.
- **Replay** (`game/replay/replay.css`): the HUD stays (clock, splits, dash above the bar); top right a camera plate (`REPLAY`
  on amber, then the shot); along the bottom one slanted glass slab with an amber edge: time, timeline (amber fill, white
  playhead, split / finish ticks with labels), transport (play = the one amber button), speed and camera `.menu-seg`s
  (camera = a dropdown under 1360 px), Save ("Saved", inactive, once named; absent on a replay opened from the menu) / Clean feed / Export / Exit, and a key-hint line (hidden on touch and phones).
  Clean feed hides everything; a hint fades out after 3 s. Stage times lists replays with ▶ chips (`.menu-replay`; a named
  save's edge in `--ui-best`), quiet row actions (Name / Rename, ×) and a storage line; anything destructive asks once
  (`.replay-confirm.armed`: "Delete?" in `--ui-penalty`). The name field (`.replay-name`) is an amber-edged input with
  Save (amber) / Cancel; the soft-limit notice is a glass block with a penalty edge.
- **Photo mode** (`game/photo/photo.css`): the HUD and touch controls hide; top right a plate (`PHOTO` on amber, then lens and
  aperture); left a glass lens panel with an amber edge (focal length, aperture, focus with a **Car** chip for auto focus,
  exposure, roll, shutter speed (the motion blur) with Car / Background chips for what stays sharp, a filter dropdown (`.ph-select`, as `.menu-select`) and its strength: native range inputs in amber); bottom right one slanted glass slab with Hide / Reset view / Back and the
  amber **Take photo**. Hide leaves only a faint "Show controls" button. A white flash and a short note on each picture; while a
  picture is drawn the note holds with its percentage and an amber bar along its foot, and Take photo is off.
  Phones: the panel fills the left edge, the slab stays bottom right.

## Layout rules

- Small screens: the action buttons and the version label stay visible; at under 560 px height the logo shrinks, the stage
  plate and hints hide and the setup part window shrinks. The mobile game is landscape only (check 915x412).
- One at a time (`.menu-root.one`): Select stage and Select car on every landscape screen, Stage times too on phones. A top
  bar (Back, title, filter, **All stages** / **All cars**, the primary button), side arrows and a card along the foot that
  opens with the name; the grid covers the view and closes on a pick. A new pick list follows the same pattern.
- Phones (`.menu-root.phone`): the same at a smaller size, Options in two columns, About folded; nothing long to scroll.
- The same UI in two places shares code (options, leaderboard, buttons).
- Motion: one 200 ms ease (`--ui-move`) for hover and focus; nothing animates under `prefers-reduced-motion`.

## Tool pages

The dev pages (map viewer, car viewer, asset debugger) wear the same look, denser: the shared `DebugPanel` styled by
[`debug/viewer-shell.css`](debug/viewer-shell.css) (`body.rv-tool`, tokens only), built by `debug/viewer-shell.ts`.

- **Panel** docked left (300 px, 264 px under 1000 px wide), never over the view: title in the display face, the tool nav as
  a segmented control, collapsible sections (condensed uppercase title, amber chevron when open; open / closed remembered per page).
- **Controls**: body 13 px, labels `--ui-text-2`; slanted buttons as `.menu-btn` (amber bar on hover), a button row for 2-3
  short actions; selects as `.menu-select`; the picked list row as a selected card; range / checkbox in `--ui-accent`.
- **Show only what applies**: controls the picked content ignores are hidden, not greyed; their URL value stays.
- **Explain in text**: a note line under a control (`--ui-text-off`, 12 px), never only a tooltip; Help is a key table.
  Labels fit their 96 px column: a short label plus a note, never a cut-off one.
- **Long pick lists**: filter chips on top (car list: All / AWD / FWD / RWD, as the car menu's `.menu-seg`) and the group
  in small type on each row, not group header rows; one section per subject (no two sections with the same title).
- **Over the view**: glass plates only (panel toggle top left, stats top right, loading box); `clean=1` hides them all.
- Read-outs update only changed values, a few times a second at most: no per-frame DOM work.

## Adding UI

1. Take colours, fonts, the slant and the radius from `ui-tokens.css`; add a token before adding a literal.
2. Check contrast of new text colours against `--ui-glass`.
3. Check 1280x720 and 915x412 screenshots, and keyboard, pad and touch focus.
4. Update this file when a token or a component changes (a colour token: also its swatch in [`styleguide/`](styleguide/), the
   `fill` in the SVG, and `palette.svg`); retake the screenshots above when a screen's look changes
   (`screenshots/ui-*.jpg`, 1280x720, taken in game with `?mute=1`).
