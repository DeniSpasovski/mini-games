# Renault Clio (`renault_clio`)

The 1990s two-litre front-wheel-drive kit car, a test car for now. The shell and glass come from a Sketchfab model
of the road car, the stripped cabin and dark grey cage from a second one, and the Maxi kit is
**built by a script** on top: wide arches, a deep front bumper with an intercooler, brake ducts and splitter, a full-width rear bumper, a roof scoop,
a bonnet louvre, a roof wing, a wide steel exhaust, white 16-spoke wheels, and lamps with their reflectors and bulbs modelled behind the glass. It comes in silver with a blue and yellow flash, and five plain
colours. Background on the real car: [Renault's museum page](https://theoriginals.renault.com/en/clio-maxi).

![Front three-quarter](screenshots/front-34.jpg)

|                                                |                               |
| ---------------------------------------------- | ----------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg) | ![Side](screenshots/side.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=renault_clio
```

## Stats (game engine configuration)

| Stat       | Value                                                          |
| ---------- | -------------------------------------------------------------- |
| Drivetrain | FWD, close 6-speed, final drive 4.6, limited-slip differential |
| Engine     | 2.0 16V, about 255 hp at 8400 rpm, 247 Nm at 5800 rpm          |
| Mass       | 960 kg                                                         |
| Wheels     | 17" on tarmac (210/43), 15" on gravel (175/65)                 |
| Top speed  | 206 km/h                                                       |

| 0-100 km/h / 100-0 km/h | Tarmac | Dusty tarmac | Gravel | Loose gravel |
| ----------------------- | ------ | ------------ | ------ | ------------ |
| 0-100 km/h              | 4.9 s  | 5.7 s        | 6.8 s  | 7.7 s        |
| 100-0 km/h, full brake  | 32 m   | 38 m         | 48 m   | 51 m         |

Flat ground, each surface on its own tyre and set-up (`straight()` in `integration-tests/rally/handling-harness.ts`).

Gear ratios, the shape of the torque curve and the brakes are estimates.

## Credits and licence

Both models are listed as CC BY on Sketchfab, but **neither one's origin is confirmed**.

| What                              | Source                                                                                                                                              | Licence           |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Body shell, glass                 | ["Renault Clio WiIlliams" by Nieve5677, Sketchfab](https://sketchfab.com/3d-models/renault-clio-wiilliams-7bf1d649376f4fe59e1e2a61a1cff95e)         | CC BY (as listed) |
| Cabin and roll cage               | ["Citroen Saxo Race 1996-2004" by Merc_TV, Sketchfab](https://sketchfab.com/3d-models/citroen-saxo-race-1996-2004-4b5c440854be4053af333c2d47be0124) | CC BY (as listed) |
| Kit, lamps, wheels, paint, set-up | own work                                                                                                                                            | project licence   |

## Files

| File                                             | What                                                                                                                          |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `renault-clio.ts`                                | `CarDef`: physics, hull, paints, wheels                                                                                       |
| `livery.ts`                                      | the blue and yellow design, painted at runtime                                                                                |
| `model.source.json`                              | conversion settings and the paint atlas                                                                                       |
| `profile.ts`                                     | boxy fallback body, baked from the model                                                                                      |
| `../../../../../scripts/car-model/renault-clio/` | the build: `clio.py` (the two models), `gaps.py`, `maxi_kit.py`, `lamps.py` (their insides), `build.py`, `wheel.py` (the rim) |
