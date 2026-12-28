# Zastava 101 Rally Edition (`zastava_rally`)

The [Zastava 101](../zastava-101/) built up into a historic rally car, a test car for now. It is the road car's own
hand-built shell, panel gaps included, with the rally kit added **in code**: wide riveted arches, air dam and splitter,
canards, side skirts, a big rear wing, a diffuser with twin pipes, the round-lamp nose with four covered driving lamps,
bonnet louvres, scoops, a roll cage and bucket seats. Pearl white with blue, yellow and red stripes. A peaky 1.3 in a
790 kg car: keep it above 5,000 rpm.

![Front three-quarter](screenshots/front-34.jpg)

|                                                |                               |
| ---------------------------------------------- | ----------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg) | ![Side](screenshots/side.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=zastava_rally
```

## Stats (game engine configuration)

| Stat       | Value                                                      |
| ---------- | ---------------------------------------------------------- |
| Drivetrain | FWD, close 5-speed, final drive 4.7, plated differential   |
| Engine     | ~128 hp at 7500 rpm, 128 Nm peak, redline 8200 rpm         |
| Mass       | 790 kg                                                     |
| Wheels     | 15"; tarmac 200/50, mixed 185/55, gravel 175/65 R15        |
| Brakes     | vented 257 mm front discs, solid 227 mm rear discs, no ABS |
| Top speed  | 182 km/h                                                   |

| 0-100 km/h / 100-0 km/h | Tarmac | Dusty tarmac | Gravel | Loose gravel |
| ----------------------- | ------ | ------------ | ------ | ------------ |
| 0-100 km/h              | 6.8 s  | 7.8 s        | 8.1 s  | 9.1 s        |
| 100-0 km/h, full brake  | 34 m   | 45 m         | 47 m   | 51 m         |

Measured as the road car's (`straight()` in `integration-tests/rally/handling-harness.ts`).

## Credits and licence

| What                     | Source                                                                                                                    | Licence         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Wheel rim                | ["Ford Fiesta WRC" by kevin, Sketchfab](https://sketchfab.com/3d-models/ford-fiesta-wrc-8b3f0c6876c74c0480ca04e698582db3) | **CC BY 4.0**   |
| Shell                    | the road car's: see [its credits](../zastava-101/README.md#credits-and-licence)                                           | project licence |
| Rally kit, paint, set-up | own work                                                                                                                  | project licence |

## Files

| File               | What                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------- |
| `zastava-rally.ts` | `CarDef`: physics, hull, paints, wheels                                                  |
| `body.ts`          | the rally kit on `buildZastavaBody(true)` (the shell without the road car's nose, seats) |
| `paint.ts`         | stripes, sun strip and dust on the road car's atlas                                      |
