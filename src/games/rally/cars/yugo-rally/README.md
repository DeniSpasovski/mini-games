# Zastava Yugo Rally (`yugo_rally`)

A Yugo as a wide-arch rally car, a test car for now. The shell, glass and lamps come from a CC BY model of the road car;
the rally kit is **built by a script** on top of it: riveted flares with open mesh vents that show the tyres, louvres
over the front wheels, LED headlights, a deep apron with an intercooler, splitter and canards, side skirts, bonnet vents, a big
swan-neck rear wing, a diffuser with a single pipe, a roll cage, and bucket seats and a dashboard in carbon fiber. White with red, blue
and gold bands on bronze wheels, or blue and teal shards on white ones, and five plain colours. Engine,
final drive and front brakes follow a real rally Yugo: a tuned 1.4 without a turbo, 12/53 gears and Uno Turbo discs, in a
770 kg car on a 2.15 m wheelbase.

![Front three-quarter](screenshots/front-34.jpg)

|                                                |                               |
| ---------------------------------------------- | ----------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg) | ![Side](screenshots/side.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=yugo_rally
```

## Stats (game engine configuration)

| Stat       | Value                                                               |
| ---------- | ------------------------------------------------------------------- |
| Drivetrain | FWD, close 5-speed, final drive 4.42 (12/53), plated differential   |
| Engine     | 1.4, 143 hp at 7000 rpm, 153 Nm at 5500 rpm                         |
| Mass       | 770 kg                                                              |
| Wheels     | 15"; tarmac 200/50, mixed 185/55, gravel 165/65 R15                 |
| Brakes     | vented 240 mm front discs, solid 227 mm rear discs, sport pads, ABS |
| Aids       | traction control and ABS                                            |
| Top speed  | 186 km/h                                                            |

| 0-100 km/h / 100-0 km/h | Tarmac | Dusty tarmac | Gravel | Loose gravel |
| ----------------------- | ------ | ------------ | ------ | ------------ |
| 0-100 km/h              | 5.9 s  | 7.0 s        | 7.6 s  | 8.7 s        |
| 100-0 km/h, full brake  | 38 m   | 41 m         | 45 m   | 50 m         |

Flat ground, each surface on its own tyre and set-up (`straight()` in `integration-tests/rally/handling-harness.ts`).

Gear ratios, the shape of the torque curve and the rear discs are estimates.

## Credits and licence

| What                            | Source                                                                                                                    | Licence         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Body shell, glass, lamps        | ["Yugo Koral 55" by 3DDomino, Sketchfab](https://sketchfab.com/3d-models/yugo-koral-55-1e2dcf759a4f47f9b2832af5e3c9b85d)  | **CC BY 4.0**   |
| Wheel rim                       | ["Ford Fiesta WRC" by kevin, Sketchfab](https://sketchfab.com/3d-models/ford-fiesta-wrc-8b3f0c6876c74c0480ca04e698582db3) | **CC BY 4.0**   |
| Rally kit, cabin, paint, set-up | own work                                                                                                                  | project licence |

## Files

| File                                           | What                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------- |
| `yugo-rally.ts`                                | `CarDef`: physics, hull, paints, wheels                                   |
| `livery.ts`                                    | the two race liveries and the sun strip, painted at runtime               |
| `model.source.json`                            | conversion settings and the paint atlas                                   |
| `profile.ts`                                   | boxy fallback body, baked from the model                                  |
| `../../../../../scripts/car-model/yugo-rally/` | the build: `shell.py` (the model's shell), `kit.py` (our kit), `build.py` |
