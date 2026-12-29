# Porsche 911 (930) (`porsche_911_930`)

A 1975 911 Turbo from a **CC BY Sketchfab model**: it has no livery, so it is mapped to game parts by material only, and its
shut lines are rebuilt as panel gaps. In game it is **Porsche 911 (930)**: RWD, 1195 kg, 3.0 turbo flat-six, four gears, period road tyres. Released.

- **Kept from the model:** the body with its whale tail and bumpers, the headlamps, the tail and indicator
  lenses (red / amber / white, with a faceted diamond weave drawn in `part-materials.ts`), the five-spoke rim (de-cambered, centred on
  the hub), ash-black centre with a silver lip.
- **Ours:** the bumper reflectors are dark red and never light on braking; the wheel arches are black (`arch` rule); the two
  tail pipes are rebuilt as hollow satin-steel tubes (`parts.tubes`, the source pipe was a bent single-faced shell).
- **Dropped:** tyres, brake discs and the wheel nuts (a simpler rim), and no caliper is drawn (`rim.caliper: false`); the wordmark on the rear light strip is now a plain red lens.
- **Panel gaps (ours):** the model's 2 mm shut lines are rebuilt as cut gaps with rolled edges and dark walls (`gaps` block in
  `model.source.json`; run `scripts/car-model/panel-gaps.py` after `stl-to-glb.mjs` and
  `glb-src-parts.py`).
- **Headlamps:** the model's own reflector bowl and bulb, turned to face forwards, behind its lens, which is see-through now; a maker's
  name in the lens photo is removed (`headlamps` block; run `scripts/car-model/glb-headlamps.py` after `panel-gaps.py`).
- **Interior (from another model):** seats, dash, steering wheel, tunnel and floor come from a second 930, simplified and painted
  flat; the door cards and headliner are our own body moved inwards. See-through glass, driver and co-driver in the seats.
  The model's own flat cover, dummy seats and half wheel are dropped (`interior` block in `model.source.json`; run
  `scripts/car-model/glb-borrow-interior.mjs` last).
- **No sunroof (ours):** a race car's roof, so the opening is closed in the curve of the roof around it.
- **Paint (ours):** factory colours, and two liveries with racing stripes (own shapes, no logos or lettering).

![Front three-quarter](screenshots/front-34.jpg)

|                                                |                               |
| ---------------------------------------------- | ----------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg) | ![Side](screenshots/side.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=porsche_911_930
```

## Stats (game engine configuration)

| Stat       | Value                                                                    |
| ---------- | ------------------------------------------------------------------------ |
| Drivetrain | RWD, 4-speed manual, final drive 3.44 (short / medium / long)            |
| Engine     | 3.0 turbo flat-six, 343 Nm at 4000 rpm, 260 hp, redline 6500 rpm         |
| Mass       | 1195 kg (61 % on the rear axle), wheelbase 2.272 m, track 1.43 / 1.455 m |
| Wheels     | 185/70 R15 front, 215/60 R15 rear; rally compounds narrower              |
| Aids       | ABS, TC like every car (ABS can be switched off in the options)          |

Power and torque are the published figures; gearbox ratios, tyre grip and brake sizes are our estimates.

## Files

| File                 | What                                                                             |
| -------------------- | -------------------------------------------------------------------------------- |
| `porsche-911-930.ts` | `CarDef`: physics, hull fitted to the model, rim, glTF                           |
| `profile.ts`         | boxy side profile baked from the GLB: fallback body and city street car          |
| `livery.ts`          | body atlas painter: flat paint, racing stripes                                   |
| `model.source.json`  | converter settings (offset, atlas, `gaps`, `interior`) and `gltf` material rules |

## Credits and licence

| What             | Source                                                                                                                                                               | Licence                                                      |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Body, lamps, rim | ["Porsche 911 (930) Turbo 1975" by Lexyc16, Sketchfab](https://sketchfab.com/3d-models/porsche-911-930-turbo-1975-de1ffd344c41481892511f7fd332c136)                  | **CC BY 4.0**                                                |
| Interior         | ["Porsche 911 Turbo 1980" by Maarten Leys (account LeysMaarten), Sketchfab](https://sketchfab.com/3d-models/porsche-911-turbo-1980-d792213008744efa9253a9147523ca2d) | [**CC BY 4.0**](http://creativecommons.org/licenses/by/4.0/) |
| Specification    | [Porsche Classic - 911 Turbo](https://www.porsche.com/usa/accessoriesandservice/classic/models/911-g/911-turbo/)                                                     | reference only                                               |

Converted and repainted by us (attribution in `gltf.credit`, `THIRD-PARTY.md`, `public/models/CREDITS.md`). The downloaded GLB
itself is not in the repository (`sources/` is git-ignored); only the converted `porsche_911_930.glb` / `_wheel.glb` / `_lamp.png` ship.
The interior model is treated the same way.
