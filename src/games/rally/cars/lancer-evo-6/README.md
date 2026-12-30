# Lancer EVO VI (`lancer_evo_6`)

A 1999-style rally Lancer from a **CC BY Sketchfab model**. In game it is **Lancer EVO VI**: AWD, 1230 kg, 2.0 turbo, 300 hp.
Released (no `hideInProd` in `CARS_LIST`).

- **Kept from the model:** the body with its real panel gaps and shading, the cockpit (dash, seats, steering wheel on the left)
  behind see-through glass, the intercooler and honeycomb grille, and the shape of every lamp lens.
- **Added:** the sharp crease across the doors (`glb-crease.py`), the insides of all lamps behind
  ribbed clear, amber and red glass (`lamps.py`), the red and clear lamps on the boot lid, the shaped side skirts and the wing indicators
  (`add-parts.py`), the slot in the rear bumper, mesh in the small bonnet duct, the bar in the rear door glass,
  plates and mesh behind the bumper ducts, grille, lip slots and bonnet vents, a floor, an undertray and inner arches, so no
  opening looks through the car; our own ten-spoke rally rim (`rally-rim.py`; the Audi Quattro GTO wears it on gravel).
- **Dropped:** the model's wheels, springs, badges and plate (the game has its own tyres, brakes and suspension).
- **Livery (ours):** red, a white square in the middle of the roof, two white bonnet stripes, black skirts and bumper lips; or yellow with
  curved black, silver and blue blades on the flanks and bonnet. Shapes only, no logos or lettering.

![Front three-quarter](screenshots/front-34.jpg)

|                                                |                                     |
| ---------------------------------------------- | ----------------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg) | ![Cockpit](screenshots/cockpit.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=lancer_evo_6
```

## Stats (game engine configuration)

| Stat       | Value                                                           |
| ---------- | --------------------------------------------------------------- |
| Drivetrain | AWD, 5-speed, final drive 4.6 (short / medium / long)           |
| Engine     | 2.0 turbo four, 500 Nm / 300 hp, redline 6800 rpm               |
| Mass       | 1230 kg, wheelbase 2.49 m, track 1.56 m                         |
| Wheels     | radius 0.316 m; tarmac 235/40 R18, gravel 205/60 R15            |
| Aids       | ABS, TC like every car (ABS can be switched off in the options) |

## Files

| File                | What                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `lancer-evo-6.ts`   | `CarDef`: physics, hull fitted to the model, rim, lamps, crew, glTF                                                            |
| `profile.ts`        | boxy side profile baked from the GLB: fallback body and city street car (`side-profile.mjs`)                                   |
| `livery.ts`         | body atlas painter: the livery                                                                                                 |
| `model.source.json` | converter settings (atlas, closing plates, boot-lid lamp corners, triangle budgets) and `gltf` rules (material / node -> part) |

## Credits and licence

| What                 | Source                                                                                                                                                                     | Licence        |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Body, cockpit, lamps | ["Mitsubishi Lancer Evolution VI" by KYV_JERZY, Sketchfab](https://sketchfab.com/3d-models/mitsubishi-lancer-evolution-vi-8e2288bfe97e49e38dfe0250f8a1ab1f)                | **CC BY 4.0**  |
| Rim                  | this project (`scripts/car-model/rally-rim.py`)                                                                                                                            | PolyForm NC    |
| Specification        | [RallyCars.com](https://rallycars.com/cars/mitsubishi-lancer-evolution-vi/history/), [Mitsubishi Motors](https://www.mitsubishi-motors.com/en/brand/motorsports/wrc/1999/) | reference only |

Converted and repainted by us (attribution in `CarDef.credit`, `THIRD-PARTY.md`, `public/models/CREDITS.md`). The downloaded GLB
itself is not in the repository (`sources/` is git-ignored); only the converted `lancer_evo_6.glb` and its low-detail copy ship.
Mitsubishi and Lancer Evolution are trademarks of their owner and only identify the car. Our code, livery and parts: PolyForm
Noncommercial (root `LICENSE`).
