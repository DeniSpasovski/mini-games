# Bimmer M3 (`bimmer_m3`)

An E46 coupe converted from a **CC BY model by MMC Works**, with its own cabin, lamps, wipers and mesh wheels. It stands
at the road car's ride height and track, 0.9° nose-down, and its arches and bonnet centre are raised to the real M3's shape. In game it is
**Bimmer M3**; the id stays `bimmer_m3`. RWD V8, staggered street wheels (245/40 R18 front, 265/40 R18 rear like the V8 M3;
gravel 205/65 R16). Wears the **M3 ALMS livery** by default; shares its liveries with the GT2 (`shared/designs/`) and has
plain factory colours. Released (no `hideInProd` in `CARS_LIST`).

![Front three-quarter](screenshots/front-34.jpg)

|                                                |                               |
| ---------------------------------------------- | ----------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg) | ![Side](screenshots/side.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=bimmer_m3
```

## Stats (game engine configuration)

| Stat       | Value                                                                                  |
| ---------- | -------------------------------------------------------------------------------------- |
| Drivetrain | RWD, 6-speed, final drive 4.2 (short / medium / long set-ups on the setup screen)      |
| Engine     | V8, ~420 hp at 7600 rpm, 450 Nm peak, redline 8000 rpm                                 |
| Mass       | 1680 kg                                                                                |
| Wheels     | tarmac / dusty tarmac 245/40 R18 front, 265/40 R18 rear; gravel 205/65 R16             |
| Top speed  | 256 km/h (6th at the redline)                                                          |
| 0-200 km/h | 10.6 s tarmac, 11.8 s dusty tarmac, 12.8 s gravel (does not reach 200 on loose gravel) |

| 0-100 km/h / 100-0 km/h | Tarmac         | Dusty tarmac   | Gravel        | Loose gravel  |
| ----------------------- | -------------- | -------------- | ------------- | ------------- |
| Tyre / set-up           | tarmac / stiff | mixed / medium | gravel / soft | gravel / soft |
| 0-100 km/h              | 3.3 s          | 4.3 s          | 4.8 s         | 6.0 s         |
| 100-0 km/h, full brake  | 32 m           | 42 m           | 42 m          | 48 m          |

Measured by the physics sim on flat ground (full throttle from standstill, traction control on, each surface on its
home tyre + set-up, 2026-10-04): `straight()` in `integration-tests/rally/handling-harness.ts`. Top speed is the setup screen's number
(`topSpeed()` in `physics/gearing.ts`). Retune a car and these move - rerun and update.

## Files

| File                | What                                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------------------- |
| `bimmer-m3.ts`      | `CarDef`: RWD V8 drivetrain with this body's wheelbase / size / hull / street tyres, fallback body, glTF   |
| `livery.ts`         | body atlas painter: this car's measurements for the shared Bimmer liveries, matte black arch patch         |
| `model.source.json` | converter settings: axes, scale, offset, body.py's fixes, atlas, and which source part gets which material |

## Rebuild

```bash
S=sources/cars/bimmer-m3; C=src/games/rally/cars/bimmer-m3; M=$S/model-01-bmw-m3-e46-mmc-works.glb
python3 scripts/car-model/glb-to-parts-stl.py $C/model.source.json $M $S/bimmer-m3-parts.stl
python3 scripts/car-model/bimmer-m3/body.py $C/model.source.json $S/bimmer-m3-parts.stl      # flares, bonnet, wing vents, dark tail pipes
node scripts/car-model/stl-to-glb.mjs $C/model.source.json $S/bimmer-m3-parts.stl
python3 scripts/car-model/bimmer-m3/rim.py $M $S/bimmer-m3-rim.stl $S/bimmer-m3-tyre.stl
node scripts/car-model/wheel-stl-to-glb.mjs $S/bimmer-m3-rim.stl $S/bimmer-m3-tyre.stl public/models/cars/bimmer_m3_wheel.glb --keep --rim 14000 --barrel 0.282
python3 scripts/car-model/girth-table.py $C/model.source.json $C/girth.json
node scripts/car-model/park-lods.mjs bimmer_m3
python3 scripts/car-model/bimmer-m3/pitch.py $C/model.source.json public/models/cars/bimmer_m3.glb public/models/cars/bimmer_m3_park.glb   # nose-down, once per build
node scripts/car-model/side-profile.mjs public/models/cars/bimmer_m3.glb --axles 1.361,-1.361 --wheel 0.33 > $C/profile.ts
```

The panel gaps are the model's own: nothing is cut, drawn or darkened.

## Credits and licence

| What                             | Source                                                                                                                                                                                                                                                                                                                            | Licence                                                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Body, cabin + wheels             | ["BMW M3 E46" by MMC Works, Sketchfab](https://sketchfab.com/3d-models/bmw-m3-e46-f1b00ff37d504629b10031da32bc7497)                                                                                                                                                                                                               | **CC BY 4.0** - attribution kept in `bimmer-m3.ts`, `THIRD-PARTY.md`, `public/models/CREDITS.md` |
| Parts split, conversion, physics | own work (`model.source.json`, `bimmer-m3.ts`)                                                                                                                                                                                                                                                                                    | project licence                                                                                  |
| Livery                           | M3 ALMS livery, own work (`livery.ts`)                                                                                                                                                                                                                                                                                            | project licence                                                                                  |
| Model + livery references        | [Top Gear](https://www.topgear.com/car-news/motorsport/e46-m3-gtr-would-be-ultimate-track-day-toy), [BMW M](https://www.bmw-m.com/en/topics/magazine-article-pool/bmw-m3-gtr-need-for-speed-most-wanted.html), [BimmerLife](https://bimmerlife.com/2026/08/11/the-m3-gtr-took-the-american-le-mans-series-by-storm-25-years-ago/) | articles, looked at only - nothing copied                                                        |

BMW and M3 are trademarks of BMW AG; the model's badges are left out.

Tyres, suspension and gearing: [`PHYSICS.md`](../../PHYSICS.md).
