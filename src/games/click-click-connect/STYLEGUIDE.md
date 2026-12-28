# Click Click Connect UI style guide

The look of the board, the menus and the pause / results screens ("Felt Table"): bright picture cards on a coloured felt table,
and over it Hole Island's "Toy Box" cards and press-down buttons. The game's own values live in
[`game/ui-tokens.css`](game/ui-tokens.css) (`--ccc-*`); text, buttons, cards and fonts are Hole Island's tokens (`--hg-*`,
[`hole/STYLEGUIDE.md`](../hole/STYLEGUIDE.md)). `connect.css` uses those two only, so a change of look starts there.

| Welcome                                | On the board                           | The hard board, cars          |
| -------------------------------------- | -------------------------------------- | ----------------------------- |
| ![Welcome](screenshots/ui-welcome.jpg) | ![Board](screenshots/easy.jpg)         | ![Cars](screenshots/hard.jpg) |
| **Paused**                             | **Results**                            |                               |
| ![Pause](screenshots/ui-pause.jpg)     | ![Results](screenshots/ui-results.jpg) |                               |

## Principles

- **The pictures are the hero.** A card is a picture on a plain pastel face; nothing else is drawn on it. The board takes all
  the room the HUD leaves.
- **Told apart at 40 px.** Shape and colour of the picture first, then the card face; two pictures that look alike never share a face.
- **The table is calm.** One hue, a soft light in the middle, shapes pressed into the felt (leaves and paws under
  the animals, tyre tracks, wheels and tools under the cars); it never competes with a card.
- **A plate under every HUD text.** Cream plates read on all three tables; no bare text on the felt.
- **One meaning per colour.** Green starts or continues a game, orange changes or restarts the board, blue helps or leaves for
  the portal, gray is everything else. The boards are told apart by name and size, not by a traffic-light colour.
- **Rings say what a card is doing:** ink = picked, yellow = hint, orange = joined, white and ink = keyboard or pad focus.
- **Text never relies on opacity.** Secondary text is `--hg-text-2`; a used-up button turns cream and stays readable.

## Colour

![Palette: tables, board marks, card faces, buttons](styleguide/palette.svg)

|                                                                                                                                                     | Token                                     | Value                                   | Use                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------ |
| ![meadow](styleguide/meadow.svg)                                                                                                                    | `--ccc-felt` / `-2`, Meadow               | `#74bd64` / `#4f9a4a`                   | the table, middle and rim (default)                                      |
| ![lagoon](styleguide/lagoon.svg)                                                                                                                    | Lagoon                                    | `#4aa9c6` / `#2c7ea3`                   | the table                                                                |
| ![berry](styleguide/berry.svg)                                                                                                                      | Berry                                     | `#9079c6` / `#67509f`                   | the table                                                                |
| ![line](styleguide/line.svg)                                                                                                                        | `--ccc-line`                              | `#f47c20`                               | the joining line and the ring of a joined pair, always edged in white    |
| ![hint](styleguide/hint.svg)                                                                                                                        | `--ccc-hint`                              | `#ffc83d`                               | the hint ring, always edged in ink (yellow alone is lost on a pastel)    |
| ![cream](styleguide/cream.svg) ![sky](styleguide/sky.svg) ![mint](styleguide/mint.svg) ![peach](styleguide/peach.svg)                               | `--ccc-cream` `-sky` `-mint` `-peach`     | `#fff4d6` `#c9e6fb` `#cdefd2` `#ffdcc0` | card faces                                                               |
| ![pink](styleguide/pink.svg) ![lilac](styleguide/lilac.svg) ![butter](styleguide/butter.svg) ![stone](styleguide/stone.svg)                         | `--ccc-pink` `-lilac` `-butter` `-stone`  | `#fbd3e1` `#e2dafc` `#fde78f` `#e2ded3` | card faces                                                               |
| ![focus](../hole/styleguide/orange.svg)                                                                                                             | `--ccc-focus`                             | `--hg-orange`                           | focus on a control whose picked state is ink (4.4:1 on the card)         |
| ![ink](../hole/styleguide/ink.svg) ![text-2](../hole/styleguide/text-2.svg)                                                                         | `--hg-ink` / `--hg-text-2`                | `#1d2b3a` / `#55606d`                   | text; secondary text (5.2:1 or better on card, plate and picker)         |
| ![go](../hole/styleguide/go.svg) ![blue](../hole/styleguide/blue.svg) ![orange](../hole/styleguide/orange.svg) ![gray](../hole/styleguide/gray.svg) | `--hg-go` / `-blue` / `-orange` / `-gray` | Hole Island's                           | Play, Easy, Hard, Resume / Hint, All games / Shuffle, Restart / the rest |

A card's lip and shadow are `--ccc-shade` and `--ccc-shade-soft`, its light `--ccc-gloss`. The portal cover's gold is `accent` in `game.json`.

### Tables

`data-table="<id>"` on the page sets `--ccc-felt` / `-2`, and the browser's own bar takes `-2`; the picker's buttons carry the same
attribute, so each shows its own felt. The felt tiles
(`assets/table.webp`, `table-cars.webp`) are light and shade only. A new table = its two values in
`ui-tokens.css` and a row in `TABLES` (`game/settings.ts`): mid-tone, so the pastel cards stand out, and no hue of a mark above.

## Type

- **Display:** Fredoka 600 / 700 for the title, headings, buttons, HUD numbers, streak and the points on a line.
- **Body:** Nunito 700 for body text, labels and tables.
- **Numbers:** time, score, streak and tables use tabular numerals so digits do not jitter.
- Fonts are Hole Island's files (SIL Open Font License, see [`THIRD-PARTY.md`](../../../THIRD-PARTY.md)).
- Sizes: title 32-52 px, headings 28 px (22 px sideways on a phone), board names 24-30 px, buttons 15-22 px, HUD numbers 19-22 px,
  body 15-16 px, labels 12-13 px. Nothing below 12 px.

## Shape and components

- **Picture card** (`.ccc-card`): a pastel face with a soft light from above, a 3 px lip, corners 16 % of the cell; at most 1.2 times
  longer one way than the other. States: picked (`.sel`) lifts it in an ink ring, `.hint` pulses, a wrong pair shakes (`.shake`),
  a joined pair (`.gone`) shrinks away after its line.
- **Animals** are rendered from the front, **cars** from the front quarter and above; one set is one camera, light and shadow
  (`DETAILS.md` -> Animals, Cars).
- **Joining line** (`.ccc-lines`): 5 px orange in a 10 px white edge, round corners, through the middle of the cells; "+120" in white
  with an ink outline sits on it.
- **Panel** (`.ccc-panel`, `.narrow` for pause): Hole Island's cream card, radius 28 px; one taller than the screen scrolls and
  its last button row stays in view.
- **Title** (`.ccc-title`): white Fredoka in capitals with an ink outline and a hard ink shadow; the cover's `wordmark.svg` is the same face.
- **Button** (`.hg-btn`): Hole Island's press-down button, same sizes (56 px, `.small` 44 px, 40 px sideways on a phone). A number
  left (hint, shuffle) is a white pill in it.
- **Focus ring:** 4 px, right against what it marks with no gap: ink round a button and its lip, orange round a picker or a swatch.
- **Picker** (`.ccc-set`): a cream pill with one ink segment, Animals / Cars. **Table swatch** (`.ccc-table`): the felt itself, an ink
  ring round the one in use. Both are at least 44 px to a finger, also where they are drawn lower.
- **Stat** (`.ccc-stat`): small label over a number, on a cream plate; `.big` on the results.
- **Icons:** Hole Island's (`hole/game/icons.ts`), never emoji or text glyphs.

## HUD

- One centred row over the board: time, score, pairs left, the streak plate (from the second pair, its place kept so nothing
  moves), Hint, Shuffle, Pause.
- A phone held upright: the streak takes the line below. A phone held sideways: the HUD is a column on the left.
- Short messages ("No clear line between them") are white on an ink pill at the bottom, 1.6 s.

## Overlays and results

- **Start:** title, five pictures of the picked set, one line of rules, the pickers, the two boards with your best, then the rest.
- **Pause** hides the board (paused time is not thinking time): Resume first, then the table picker, Restart, Menu, All games.
- **Results:** time and score big, then the streak and help used, the top five of this board and card set with your row marked, and
  Play again, Menu, All games.

## Layout rules

- Every button and the version label stay visible at 1280x720, 915x412 and 390x844; unlike the other games this one also plays upright
  (the board turns on its side).
- Motion: the press, a card's lift, shake and leaving, the hint pulse, the mix. Under `prefers-reduced-motion` the hint ring stands
  still, joined cards only fade and nothing shakes.

## Adding UI

1. Take colours, fonts and radii from the two token files; add a token before adding a literal (`tests/click-click-connect/styleguide.test.ts`
   checks that `connect.css` has none, and that this file lists every colour with its value).
2. Check new text against its plate (4.5:1) and a new mark on all three tables and all eight card faces.
3. Check 1280x720, 915x412 and 390x844, and keyboard, pad and touch focus.
4. Update this file, the swatch in [`styleguide/`](styleguide/) and `palette.svg` when a token changes; retake the pictures with
   `scripts/click-click-connect/screenshots.mjs` when a screen's look changes.
