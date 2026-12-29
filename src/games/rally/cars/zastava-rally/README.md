# Zastava 101 Rally Edition (`zastava_rally`)

The [Zastava 101](../zastava-101/) as a two-door historic rally car, a test car for now. It is the road car's own
hand-built shell, panel gaps included, 10 cm shorter and without the rear doors, with the rally kit added **in code**:
wide riveted arches with open mesh vents behind the rear wheels, air dam and splitter, canards, side skirts, a
fibreglass rear bumper, a big rear wing, a diffuser with twin pipes, the round-lamp nose with four glass driving
lamps, bonnet louvres, scoops, a roll cage and bucket seats. Pearl white with blue, yellow and red stripes, dark blue
with white ones, or white with blue and teal shards. A Fiat 1.4 turbo in an 810 kg car: it pulls from 3,000 rpm.

![Front three-quarter](screenshots/front-34.jpg)

|                                                |                               |
| ---------------------------------------------- | ----------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg) | ![Side](screenshots/side.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=zastava_rally
```

## Stats (game engine configuration)

| Stat       | Value                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------- |
| Drivetrain | FWD, close 5-speed, final drive 3.9, plated differential                                      |
| Engine     | 1.4 turbo, ~170 hp at 6000 rpm, 235 Nm at 3500 rpm                                            |
| Mass       | 810 kg                                                                                        |
| Wheels     | 15"; tarmac 200/50, mixed 185/55, gravel 165/65 R15                                           |
| Brakes     | vented 284 mm front discs with four-piston calipers, solid 240 mm rear discs, rally pads, ABS |
| Aids       | traction control and ABS                                                                      |
| Top speed  | 200 km/h                                                                                      |

| 0-100 km/h / 100-0 km/h | Tarmac | Dusty tarmac | Gravel | Loose gravel |
| ----------------------- | ------ | ------------ | ------ | ------------ |
| 0-100 km/h              | 5.5 s  | 6.3 s        | 7.3 s  | 8.3 s        |
| 100-0 km/h, full brake  | 30 m   | 38 m         | 46 m   | 50 m         |

Flat ground, each surface on its own tyre and set-up (`straight()` in `integration-tests/rally/handling-harness.ts`).

## Credits and licence

| What                     | Source                                                                                                                    | Licence         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Wheel rim                | ["Ford Fiesta WRC" by kevin, Sketchfab](https://sketchfab.com/3d-models/ford-fiesta-wrc-8b3f0c6876c74c0480ca04e698582db3) | **CC BY 4.0**   |
| Shell                    | the road car's: see [its credits](../zastava-101/README.md#credits-and-licence)                                           | project licence |
| Rally kit, paint, set-up | own work                                                                                                                  | project licence |

## Files

| File               | What                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| `zastava-rally.ts` | `CarDef`: physics, hull, paints, wheels                                                                       |
| `body.ts`          | the rally kit on `buildZastavaBody(true)` (the shell without the road car's nose, bumpers, seats, rear doors) |
| `paint.ts`         | liveries, sun strip, dust and the mud flaps' rubber on the road car's atlas                                   |
