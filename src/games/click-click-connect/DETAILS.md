# Click Click Connect - details

## Rules (`sim/`, DOM-free)

- **Line** (`findPath`): horizontal and vertical runs over free cells, at most two turns; the lane around the board counts
  as free. Fewest turns, then shortest.
- **Deal** (`layOut`): plays the board backwards, taking any two cells a line can join and giving both the next picture, so
  every deal has a solution. Shuffles deal the cards that are left the same way.
- **Stuck:** when a pair leaves no other to join, the cards mix at once, without using up a shuffle (`Match.take`).
- **Boards** (`LEVELS`): Easy 6 × 12, Hard 9 × 16, `COPIES` = 4 cards per picture. No time limit; the clock counts up.
- **Score:** `PAIR_POINTS` per pair, `STREAK_POINTS` more for each step of a streak (pairs at most `STREAK_WINDOW` s apart, up to
  `STREAK_MAX`). A wrong pair ends the streak.

## Results

- Saved per card set and board in `localStorage` (`connect.scores.<set>.<level>`: cars are harder to tell apart), top 5: higher score first, then the faster time (`game/scores.ts`).
- A `?seed=` game is not saved and not tracked. A rule change that moves scores needs a version on the entries first, so
  old results stay apart.
- Analytics: `level_start`, `level_end`, `post_score` with `game_id` `click-click-connect` (root [DETAILS.md](../../../DETAILS.md)).

## How it is wired

| File                   | What                                                                            |
| ---------------------- | ------------------------------------------------------------------------------- |
| `game/connect-game.ts` | runs a game: rules, board, screens, sounds, keyboard / pad                      |
| `game/board-view.ts`   | one button per card and an SVG for the line (plain DOM, no canvas)              |
| `game/layout.ts`       | card size, the board turned on a tall screen, moving over the cards with arrows |
| `game/menu.ts`         | start, how to play, about, pause and result cards                               |
| `game/sets.ts`         | the card sets the player picks from (animals, cars) and their texts             |
| `game/animals.ts`      | the 36 animals: Hole Island item id, name, card colour                          |
| `game/cars.ts`         | the 36 cars: Gravel Rally car, livery or team, name, card colour; the credits   |
| `game/pictures.ts`     | the card pictures' addresses; the picked set is fetched ahead                   |
| `game/audio.ts`        | synth sounds                                                                    |

- **UI look:** tokens, type, components and rules in [STYLEGUIDE.md](STYLEGUIDE.md); values in `game/ui-tokens.css`.
- **Shared with Hole Island:** the UI tokens and fonts, `el` / `button` / storage. The game itself uses no three.js: the
  cards are ready-made pictures, so a card costs the same whatever detail its model has.
- **Table:** `--ccc-felt` / `--ccc-felt-2` per `[data-table]` in `game/ui-tokens.css`, picked on the start and pause cards, kept in
  `connect.settings` (`TABLES` in `game/settings.ts`). The felt tiles hold
  only light and shade, so a new colour is two values: `assets/table.webp` under the animals, `table-cars.webp` under the cars
  (`[data-cards]` on the page).

## Animals

The same animals as on Animal Island, but modelled again: those are kept to a few hundred triangles because thousands move
at once, and look rough close up.

- `scripts/click-click-connect/animals.py`: one function per animal, on the kit in `kit.py` (soft shapes blended together, painted by
  position, grown over with hair). `bake-cards.py [id ...]` renders them with Blender into `assets/animals/<id>.webp`.
- `scripts/click-click-connect/table.py` makes the felt tiles: leaves and paws, or tyre tracks, wheels, nuts, bolts and spanners.
- **They must be told apart at about 40 px:** give a new one its own shape or colour, and similar shapes different card
  colours. Look at it at that size before keeping it.

## Cars

Gravel Rally's 15 released cars in one to three looks each, cut out of its car viewer: their liveries, the colours of the service
park teams (`team` rows, `rally/assets/builders/teams.ts`), and plain colours for the rest.

- One line per card in `game/cars.ts`; `node scripts/click-click-connect/bake-cars.mjs [car or card id ...]` (dev server running)
  draws them into `assets/cars/<car>-<livery>.webp` or `<car>-team-<n>.webp`. Livery numbers never move (`cars/shared/livery.ts` of Gravel Rally).
- **No two may look alike:** a livery that several cars share is on one of them only, no two plain cars are in nearly the same
  shade, and one car is yellow and one orange. Cars that come close stand on different card colours, facing opposite ways.
- A new car needs its model in `CAR_CREDITS` (the About screen) - a test checks it, and that test cars stay out.
- A repaint in Gravel Rally does not change the cards until they are drawn again.

## Pictures

`node scripts/click-click-connect/screenshots.mjs` (dev server running) retakes the cover and the README screenshots from fixed
seeds. The cover's title face is Fredoka 700 (`wordmark.svg`, `scripts/portal/wordmarks.py`).

## Console

`window.__connect`: `game`, `match`, `findPair(turns?)`, `playPairs(n)`, `sets`.
