# Click Click Connect

A card matching puzzle with the animals of Hole Island's Animal Island or the cars of Gravel Rally: join two cards with the
same picture by a line with at most two turns, until the board is empty. No time limit; the result is your score and your time.

![A two-turn line joining two tigers on the easy board](screenshots/easy.jpg)

|                                                                      |                                                                    |
| -------------------------------------------------------------------- | ------------------------------------------------------------------ |
| ![Start screen](screenshots/ui-welcome.jpg)                          | ![The hard board with cars](screenshots/hard.jpg)                  |
| Two boards: **Easy** 6 × 12 (72 cards), **Hard** 9 × 16 (144 cards). | 36 animals or 36 cars, four cards each, every deal can be cleared. |

## Play

```bash
npm run dev      # then open http://localhost:3000/games/click-click-connect/
```

- **Cards:** Animals or Cars, on the start screen. Each has its own best results.
- **Tap** two cards with the same picture (a car in the same paint). The line runs up, down or sideways over empty places, also around the outside.
- Quick pairs build a **streak** worth more points. You have 3 **hints** and 3 **shuffles**; a board with no pair left mixes itself.
- **Keyboard:** arrows + Enter, H hint, S shuffle, Esc pause. A gamepad works too. Phones can be held either way.
- **Table colour:** Meadow, Lagoon or Berry, on the start and pause screens.

Dev links: `?level=easy|hard` starts at once, `&seed=7` deals the same board again (not ranked), `&cards=animals|cars` picks the cards, `mute=1`.

## Credits and licence

The animals, table and sounds are original and AI-generated, made by the code in this repo. The car pictures show Gravel
Rally's cars: models by their Sketchfab and MakerWorld authors (CC BY 4.0), repainted; the game's About screen and
[THIRD-PARTY.md](../../../THIRD-PARTY.md) name each one. UI fonts shared with Hole Island (SIL Open Font License). Code, art,
docs and screenshots: [PolyForm Noncommercial 1.0.0](../../../LICENSE).

Rules and architecture: [DETAILS.md](DETAILS.md). UI look and rules: [STYLEGUIDE.md](STYLEGUIDE.md).
