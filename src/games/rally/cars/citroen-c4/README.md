# Citroen C4 WRC (`citroen_c4`)

A 2007 World Rally Car from a **CC BY Sketchfab model**: the model's body, its **cockpit (seats, dash, roll cage) kept and visible
through the see-through glass**, its own 15-spoke rim **de-cambered and centred on the hub**, its own headlamps (the model's reflector
bowls and texture, shaded and polished) behind a clear cover, its own tail lamps
(the model's dish as a ribbed silver reflector with a bulb, behind the model's cover in red), a wire mesh in the lower opening,
and our own livery in the real car's shades (dark crimson, navy, gold): navy nose, fenders and front half of the doors (a straight split leaning back, from the sill to just in
front of the B pillar) with a yellow disc on the rear of the fender / front of the door (flat-cut under the window), a red piece at the
front end of the hood under a thin white line, running straight down the nose 3 cm inside the headlamps, red body behind the split, navy rear bumper with white-lined diagonals (seen from
behind only), white roof with a red square, a red edge along the door line and a French-flag roof scoop (shapes only, no logos or
lettering). A second livery is red with blue corners and pillars, thin white lines and a white roof; a third is white with grey over the wings and quarters, red slashes and dark wheels. The sponsor livery, boot-lid emblem, plate, brake discs and wheels of the source are dropped; the grille is the model's own
(chevron bars painted in the hood's livery colour instead of chrome, a radiator core behind the lower opening).
In game it is **Citroen C4 WRC**; the id stays `citroen_c4`. AWD, 1230 kg, 2.0 turbo. Released (no `hideInProd` in `CARS_LIST`).

![Front three-quarter](screenshots/front-34.jpg)

|                                                |                               |
| ---------------------------------------------- | ----------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg) | ![Side](screenshots/side.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=citroen_c4
```

## Stats (game engine configuration)

| Stat       | Value                                                            |
| ---------- | ---------------------------------------------------------------- |
| Drivetrain | AWD, 6-speed sequential, final drive 4.6 (short / medium / long) |
| Engine     | 2.0 turbo four, 550 Nm / 315 hp, redline 6200 rpm                |
| Mass       | 1230 kg, wheelbase 2.615 m, track 1.62 m                         |
| Wheels     | radius 0.336 m; tarmac 235/45 R18, gravel 215/65 R15             |

## Files

| File                | What                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `citroen-c4.ts`     | `CarDef`: physics, hull fitted to the model, rim, glass tint, glTF                                                |
| `livery.ts`         | body atlas painter: its liveries                                                                                  |
| `profile.ts`        | baked boxy side profile: fallback body and street car of the city maps                                            |
| `model.source.json` | converter settings (offset, atlas), `gltf` rules (material / node -> part, region cuts), panel gaps (`shutLines`) |

## Credits and licence

| What                             | Source                                                                                                                                            | Licence        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Body, cockpit, rim, lamp texture | ["Citroen C4 WRC Red Bull 2007" by Max, Sketchfab](https://sketchfab.com/3d-models/citroen-c4-wrc-red-bull-2007-97d128fb4b2a4558a02d65af542486dc) | **CC BY 4.0**  |
| Specification                    | [WRC.com](https://www.wrc.com/en/misc/citroen-c4-wrc), [Racecar Engineering](https://www.racecar-engineering.com/articles/citroen-c4-wrc-4/)      | reference only |

Converted and repainted by us (attribution in `CarDef.credit`, `THIRD-PARTY.md`, `public/models/CREDITS.md`). The downloaded GLB
itself is not in the repository (`sources/` is git-ignored); only the converted `citroen_c4.glb`, `citroen_c4_wheel.glb` and `citroen_c4_lamps.png` ship.
Citroen and C4 are trademarks of their owner and only identify the car. Our code, livery and parts: PolyForm Noncommercial (root `LICENSE`).
