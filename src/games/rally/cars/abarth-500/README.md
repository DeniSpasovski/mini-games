# Abarth 500 (`abarth_500`)

The road Abarth 500 made into a small front-wheel-drive rally car after the Abarth 500 R3T, a test car for now. The body,
glass, lamps and front seats come from a CC BY model; the rally kit is **built by a script** on top of it. The body
itself is drawn out over the wheels into wide, softly curved fenders that run on into the bumpers, with an outlet at the
door. Added to it: deep sills, a flat carbon splitter, an intercooler and meshed intakes in the bumper, four lamps across
the nose, a two-deck rear wing, a roof scoop, bonnet vents, mud flaps, a sump guard, tow straps, a red roll cage, harnesses
and a stripped floor. Two own liveries (white, green and red; blue and yellow) or five plain colours, on white rally
wheels.

![Front three-quarter](screenshots/front-34.jpg)

|                                                   |                               |
| ------------------------------------------------- | ----------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg)    | ![Side](screenshots/side.jpg) |
| ![Blue and yellow](screenshots/front-34-blue.jpg) |                               |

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

| What                            | Source                                                                                                                                                        | Licence         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Body, glass, lamps, front seats | ["Fiat 500 Abarth" by attix84work, Sketchfab](https://sketchfab.com/3d-models/fiat-500-abarth-c14dac5368f94dc886dbdd78e0cd9644)                               | **CC BY 4.0**   |
| Wheel rim                       | ["Skoda Fabia R5 Rally Car" by SenturyUK, Sketchfab](https://sketchfab.com/3d-models/skoda-fabia-r5-rally-car-fe062f0fd05e43a6a32a88a1aa39ef14)               | **CC BY 4.0**   |
| Specification                   | [Stellantis Media - Abarth unveils stunning new 500 rally car](https://www.media.stellantis.com/uk-en/abarth/press/abarth-unveils-stunning-new-500-rally-car) | reference only  |
| Rally kit, cabin, paint, set-up | own work                                                                                                                                                      | project licence |

## Files

| File                                           | What                                                                         |
| ---------------------------------------------- | ---------------------------------------------------------------------------- |
| `abarth-500.ts`                                | `CarDef`: physics, hull, paints, wheels                                      |
| `livery.ts`                                    | the two own liveries and the sun strip, painted at runtime                   |
| `model.source.json`                            | conversion settings and the paint atlas                                      |
| `profile.ts`                                   | boxy fallback body, baked from the model                                     |
| `../../../../../scripts/car-model/abarth-500/` | the build: `source.py` (the model's parts), `rally.py` (our kit), `build.py` |
