# Rimac Nevera (`rimac_nevera`)

The electric hypercar from Croatia and the game's first electric car, from a **CC BY Sketchfab model** used as it comes. In game
it is **Rimac Nevera**: AWD, 2300 kg, four motors, 1,914 hp and no gears. Test car.

- **Kept from the model:** the body with its own shut lines, the carbon parts, the cockpit behind see-through glass, the head
  lamps (three projectors under an LED strip), the tail lamps and the five-spoke rim (de-cambered, centred on the hub).
- **Dropped:** tyres, brake discs, calipers and suspension arms (the game builds its own), the silver ring drawn on the rims, the
  badges on the nose and the wheel caps, the lettering behind the doors and the pictures on the screens.
- **Not in the model:** a reversing lamp.
- **Paint (ours):** pearl teal that turns blue where the body curves away, two-tone bronze over dark carbon, white with black
  wheels and wing, and five plain colours; no graphics. The bonnet vent and mirrors are carbon on all of them.

![Front three-quarter](screenshots/front-34.jpg)

|                                                |                                     |
| ---------------------------------------------- | ----------------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg) | ![Cockpit](screenshots/cockpit.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=rimac_nevera

# rebuild from the downloaded GLB (in sources/cars/rimac-nevera/)
D=sources/cars/rimac-nevera; C=src/games/rally/cars/rimac-nevera/model.source.json; G=$D/model-01-nevera.glb
python3 scripts/car-model/glb-to-parts-stl.py $C $G $D/rimac-nevera-parts.stl
node scripts/car-model/stl-to-glb.mjs $C $D/rimac-nevera-parts.stl
python3 scripts/car-model/glb-rim-extract.py $G $D/nevera --tyre 'Object_9$' --rim 'Object_56$,Object_59$' --side +x --z front
node scripts/car-model/wheel-stl-to-glb.mjs $D/nevera-rim.stl $D/nevera-tyre.stl public/models/cars/rimac_nevera_wheel.glb \
  --keep --barrel 0.2638 --rim 9000
```

## Driving it

The torque is there from standstill and falls off with speed, one gear does it all, and lifting off brakes through the motors
([PHYSICS.md](../../PHYSICS.md) "Electric drive"). The motors hum and whine with road speed instead of an engine note.

## Stats (game engine configuration)

Power, torque, mass, weight split, brake discs, top speed and tyre sizes are [Rimac's published figures](https://web-cdn.rimac-automobili.com/wp-content/uploads/2023/11/20171226/Nevera_Technical-specifications.pdf)
([car page](https://www.rimac-automobili.com/nevera/)). Grip, brake force and the fall of the power at high speed are fitted to
[its measured record runs](https://www.rimac-newsroom.com/press-releases/rimac-automobili/rimac-nevera-sets-23-performance-records-in-a-single-day).
The gear ratio follows [an engineering analysis](https://insideevs.com/news/529724/rimac-nevera-engineering-analysis/), not Rimac; the
motor speed and the feel of the recovery are estimates.

The real times start after a foot of roll-out.

| Tarmac tyres, medium set-up | Real car | In game  |
| --------------------------- | -------- | -------- |
| 0-100 km/h                  | 1.81 s   | 2.0 s    |
| 0-200 km/h                  | 4.42 s   | 4.5 s    |
| 0-300 km/h                  | 9.22 s   | 9.2 s    |
| 0-400 km/h                  | 21.3 s   | 21.0 s   |
| Quarter mile                | 8.25 s   | 8.3 s    |
| 100-0 km/h                  | 29.0 m   | 28.8 m   |
| Top speed                   | 412 km/h | 412 km/h |

| Stat       | Value                                                                             |
| ---------- | --------------------------------------------------------------------------------- |
| Drivetrain | AWD 37 : 63, a motor per wheel, one fixed gear (5.7)                              |
| Motors     | 2360 Nm from standstill, 1408 kW (1,914 hp), about 412 km/h                       |
| Mass       | 2300 kg, 48 % on the front, wheelbase 2.74 m, track 1.71 / 1.67 m                 |
| Wheels     | 275/35 + 315/35 R20 tarmac, 265/40 + 285/40 R19 mixed, 245/50 + 255/50 R18 gravel |
| Recovery   | up to 450 Nm at the motors, half on each axle, eased off before a wheel locks     |
| Aids       | ABS, TC like every car (ABS can be switched off in the options)                   |

## Files

| File                | What                                                                   |
| ------------------- | ---------------------------------------------------------------------- |
| `rimac-nevera.ts`   | `CarDef`: physics, hull fitted to the model, lamps, glass tint, glTF   |
| `profile.ts`        | boxy side profile baked from the GLB: fallback body                    |
| `livery.ts`         | body atlas painter: plain and two-tone paint                           |
| `model.source.json` | converter settings (offset, atlas) and `gltf` rules (material -> part) |

## Credits and licence

| What                      | Source                                                                                                                           | Licence       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| Body, cockpit, lamps, rim | ["2020 \| Rimac Nevera" by kevin, Sketchfab](https://sketchfab.com/3d-models/2020-rimac-nevera-dce6df46393244f2a8408df7ec15dad6) | **CC BY 4.0** |

Converted and repainted by us (attribution in `CarDef.credit`, `THIRD-PARTY.md`, `public/models/CREDITS.md`). The downloaded GLB
itself is not in the repository (`sources/` is git-ignored); only the converted `rimac_nevera.glb` and `rimac_nevera_wheel.glb`
ship.
