# Abarth 500 (`abarth_500`)

The road Abarth 500 made into a small front-wheel-drive rally car after the Abarth 500 R3T, a test car for now. The body,
glass, lamps and front seats come from a CC BY model; the rally kit is **built by a script** on top of it: wide
blistered arches and sill blades, a carbon splitter, dive planes and brake ducts on an open front bumper, four lamps
across the nose, a roof scoop, bonnet vents and pins, mud flaps, a sump guard, tow straps, aerials, a roll cage,
harnesses and a stripped floor. Red and gold, white and red, or five plain colours, on white multi-spoke wheels.

![Front three-quarter](screenshots/front-34.jpg)

|                                                |                               |
| ---------------------------------------------- | ----------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg) | ![Side](screenshots/side.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=abarth_500
```

## Stats (game engine configuration)

| Stat       | Value                                                               |
| ---------- | ------------------------------------------------------------------- |
| Drivetrain | FWD, 6-speed sequential, plated differential                        |
| Engine     | 1.4 turbo, 180 hp at 5500 rpm, 300 Nm at 3000 rpm                   |
| Mass       | 1080 kg                                                             |
| Wheels     | tarmac 205/45 R17, mixed 195/55 R16, gravel 185/65 R15              |
| Brakes     | vented 300 mm front discs, solid 240 mm rear discs, sport pads, ABS |
| Aids       | traction control and ABS                                            |

Gear ratios, brake sizes, the track and most of the torque curve are estimates.

## Credits and licence

| What                            | Source                                                                                                                          | Licence         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Body, glass, lamps, front seats | ["Fiat 500 Abarth" by attix84work, Sketchfab](https://sketchfab.com/3d-models/fiat-500-abarth-c14dac5368f94dc886dbdd78e0cd9644) | **CC BY 4.0**   |
| Wheel rim                       | ["Ford Fiesta WRC" by kevin, Sketchfab](https://sketchfab.com/3d-models/ford-fiesta-wrc-8b3f0c6876c74c0480ca04e698582db3)       | **CC BY 4.0**   |
| Rally kit, cabin, paint, set-up | own work                                                                                                                        | project licence |

## Files

| File                                           | What                                                                         |
| ---------------------------------------------- | ---------------------------------------------------------------------------- |
| `abarth-500.ts`                                | `CarDef`: physics, hull, paints, wheels                                      |
| `livery.ts`                                    | the two-colour liveries and the sun strip, painted at runtime                |
| `model.source.json`                            | conversion settings and the paint atlas                                      |
| `profile.ts`                                   | boxy fallback body, baked from the model                                     |
| `../../../../../scripts/car-model/abarth-500/` | the build: `source.py` (the model's parts), `rally.py` (our kit), `build.py` |
