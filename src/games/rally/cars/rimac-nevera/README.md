# Rimac Nevera (`rimac_nevera`)

The electric hypercar from Croatia and the game's first electric car, from a **CC BY Sketchfab model** used as it comes. In game
it is **Rimac Nevera**: AWD, 2150 kg, four motors, 1,914 hp and no gears. Test car.

- **Kept from the model:** the body with its own shut lines, the carbon parts, the cockpit behind see-through glass, the head
  lamps (three projectors under an LED strip), the tail lamps and the five-spoke rim (de-cambered, centred on the hub).
- **Dropped:** tyres, brake discs, calipers and suspension arms (the game builds its own), the silver ring drawn on the rims, the
  badges on the nose and the wheel caps, the lettering behind the doors and the pictures on the screens.
- **Not in the model:** a reversing lamp.
- **Paint (ours):** plain colours, no graphics.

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

Power, torque, mass, top speed and tyre sizes follow the published figures; the motor speed and so the gear ratio, brakes, grip,
drag, weight split and the strength of the energy recovery are estimates.

| Stat       | Value                                                                             |
| ---------- | --------------------------------------------------------------------------------- |
| Drivetrain | AWD 35 : 65, a motor per wheel, one fixed gear (5.0)                              |
| Motors     | 2360 Nm from standstill, 1408 kW (1,914 hp), about 412 km/h                       |
| Mass       | 2150 kg, wheelbase 2.74 m, track 1.71 / 1.67 m                                    |
| Wheels     | 275/35 + 315/35 R20 tarmac, 265/40 + 285/40 R19 mixed, 245/50 + 255/50 R18 gravel |
| Recovery   | up to 700 Nm at the motors, at most 300 kW                                        |
| Aids       | ABS, TC like every car (ABS can be switched off in the options)                   |

## Files

| File                | What                                                                   |
| ------------------- | ---------------------------------------------------------------------- |
| `rimac-nevera.ts`   | `CarDef`: physics, hull fitted to the model, lamps, glass tint, glTF   |
| `profile.ts`        | boxy side profile baked from the GLB: fallback body                    |
| `livery.ts`         | body atlas painter: plain paint                                        |
| `model.source.json` | converter settings (offset, atlas) and `gltf` rules (material -> part) |

## Credits and licence

| What                      | Source                                                                                                                           | Licence       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| Body, cockpit, lamps, rim | ["2020 \| Rimac Nevera" by kevin, Sketchfab](https://sketchfab.com/3d-models/2020-rimac-nevera-dce6df46393244f2a8408df7ec15dad6) | **CC BY 4.0** |

Converted and repainted by us (attribution in `CarDef.credit`, `THIRD-PARTY.md`, `public/models/CREDITS.md`). The downloaded GLB
itself is not in the repository (`sources/` is git-ignored); only the converted `rimac_nevera.glb` and `rimac_nevera_wheel.glb`
ship.
