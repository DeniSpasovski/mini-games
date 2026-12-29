# Fiesta WRC (`fiesta`)

A 2017-spec World Rally Car from a **CC BY Sketchfab model**: the model's body, its **cockpit (seats, dash, roll cage) kept and visible
through the see-through glass**, its own 14-spoke rim **de-cambered and centred on the hub**, and our own livery (white body, a snow-capped navy range before a
light-blue one on the sides, tail, bonnet and roof, green foothills, blue upper / green lower rear wing with matching end plates; shapes only, no logos). Wipers, scuttle panel, side skirts, the front splitter (lip, end blocks, struts), the floor pan and the side window frames (rubbers traced to the frame's own crease lines, divider bar included) are black; the rear diffuser, wheel wells and rear duct fins are carbon; the hood vents get a black mesh and the rear hatch pins are silver. The head lamps keep the model's own dark housings behind the lens, with a chrome reflector outside and two round projectors in the inner boxes (the projectors are built by us; the source has blank box faces); the tail lamps are the model's own layers, laid out like the road car's (red ring round a clear ribbed pocket with the reversing light, red bands under it, third brake light, unlit red housing round them). At night the ring and the boot-lid band glow; the outer band and the third light come on with the brake. The grille insert is black with a dark mesh (ours) behind both openings, and the bolted panels beside it are painted like the bumper. The door mirrors, half way along the door window in the source, stand at its front corner. The manufacturer badge, plate, spare wheel and dash screens are dropped.
In game it is **Fiesta WRC**; the id stays `fiesta`. AWD, 1190 kg, 1.6 turbo. Released (no `hideInProd` in `CARS_LIST`).

![Front three-quarter](screenshots/front-34.jpg)

|                                                |                                     |
| ---------------------------------------------- | ----------------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg) | ![Cockpit](screenshots/cockpit.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=fiesta
```

## Stats (game engine configuration)

| Stat       | Value                                                            |
| ---------- | ---------------------------------------------------------------- |
| Drivetrain | AWD, 6-speed sequential, final drive 4.6 (short / medium / long) |
| Engine     | 1.6 turbo four, 450 Nm / 380 hp, redline 6900 rpm                |
| Mass       | 1190 kg, wheelbase 2.48 m, track 1.67 / 1.65 m                   |
| Wheels     | radius 0.325 m; tarmac 235/40 R18, gravel 215/65 R15             |

## Files

| File                | What                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `fiesta.ts`         | `CarDef`: physics, hull fitted to the model, rim, glass tint, glTF                         |
| `livery.ts`         | body atlas painter: the livery                                                             |
| `profile.ts`        | baked boxy side profile: fallback body and street car of the city maps                     |
| `model.source.json` | converter settings (offset, atlas) and `gltf` rules (material / node -> part, region cuts) |

## Credits and licence

| What                  | Source                                                                                                                                           | Licence        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| Body, cockpit and rim | ["Ford Fiesta WRC" by kevin, Sketchfab](https://sketchfab.com/3d-models/ford-fiesta-wrc-8b3f0c6876c74c0480ca04e698582db3)                        | **CC BY 4.0**  |
| Specification         | [WRC.com](https://www.wrc.com/en/misc/m-sport-ford-fiesta-wrc), [Racecar Engineering](https://www.racecar-engineering.com/cars/ford-fiesta-wrc/) | reference only |

Converted and repainted by us (attribution in `CarDef.credit`, `THIRD-PARTY.md`, `public/models/CREDITS.md`). The downloaded GLB
itself is not in the repository (`sources/` is git-ignored); only the converted `fiesta.glb` / `fiesta_wheel.glb` ship. Ford and
Fiesta are trademarks of their owner and only identify the car. Our code, livery and parts: PolyForm Noncommercial (root `LICENSE`).
