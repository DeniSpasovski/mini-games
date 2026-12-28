# Audi Quattro GTO (`audi_quatro_gto`)

The 1989 Audi 90 quattro in IMSA GTO form. **The model is our own**, built in code from published dimensions and shaped
against photos: no third-party mesh. Test car (`hideInProd`).

- **Body:** boxy wings over very wide wheels, deep front bumper with a set-back middle, two radiators behind wire grids and
  three upright vanes ahead of each wheel, louvred plates in the bonnet, skirts, NACA-shaped intakes with wire mesh at the back, behind
  the doors (ducts through to the wheel arches), open outlets beside the tail lamps, two-blade rear wing on raked posts.
- **Panel gaps:** cut in the skin with rolled edges (`body.py` `seams`), each one running from edge to edge; the boot lid's are wider.
- **Lamps:** glass head lamps that run round the corner into the wings, with a real twin reflector, bulbs and a fluted corner
  lamp with an amber bulb, as on the road car (the race car often ran with covers); tail lamps with ribbed cells and bulbs
  behind red glass.
- **Details:** side-exit exhaust in the right door, open front side windows with a net on the driver's, roll cage, one seat,
  instrument panel, fluid pots, one double wiper, one mirror a side, roof aerials, bonnet pins, latches and screws.
- **Wheels:** white turbofan covers, one deep bowl down to a small eye with the gold hub inside (`wheels.ts`); on gravel
  tyres the Lancer's open ten-spoke rally wheel in white.
- **Paint:** white with red, grey and charcoal bands, or the RS6's white and yellow with black, grey and red bars. The
  borders of both are cut in the mesh (`body.py` `paint_ops`, `bars_ops`), so a part of the body has a colour in each
  (`bodyred-yellow`). The base colours are paints of the 1990 to 1995 Audi 80. No logos or lettering; the
  number on the bonnet is the player's own (`bonnetNumber`).

![Front three-quarter](screenshots/front-34.jpg)

|                               |                                  |
| ----------------------------- | -------------------------------- |
| ![Side](screenshots/side.jpg) | ![Rear](screenshots/rear-34.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=audi_quatro_gto
```

## Stats (game engine configuration)

| Stat       | Value                                                                        |
| ---------- | ---------------------------------------------------------------------------- |
| Drivetrain | permanent AWD, five gears used (six-speed box with one blanked off)          |
| Engine     | 2.2 five-cylinder turbo, 720 Nm at 6000 rpm, 530 kW (720 hp) at 7500 rpm     |
| Mass       | 1207 kg, wheelbase 2.537 m, 4.48 x 1.99 x 1.22 m                             |
| Estimated  | gear ratios, torque below 6000 rpm, springs, brakes, downforce, weight split |

## Rebuild

```bash
python3 -I scripts/car-model/audi-quatro-gto/build.py
node scripts/car-model/stl-to-glb.mjs src/games/rally/cars/audi-quatro-gto/model.source.json sources/cars/audi-quatro-gto/parts.stl
python3 -I scripts/car-model/norma-m20-fc/shell_normals.py public/models/cars/audi_quatro_gto.glb scripts/car-model/audi-quatro-gto
node scripts/car-model/side-profile.mjs public/models/cars/audi_quatro_gto.glb --axles 1.192,-1.345 --wheel 0.31 > src/games/rally/cars/audi-quatro-gto/profile.ts
```

The surface is exact to about 0.5 mm: `build.py` puts vertices on the sharp edges, `parts.blocks` in `model.source.json`
thins the flat faces cube by cube (about 100,000 triangles in all), and `shell_normals.py` takes the shading from the shape itself.

`scripts/car-model/audi-quatro-gto/preview.py` draws a quick picture of the body without the game.

## Credits

Body, paint and physics: this project (PolyForm Noncommercial, see the root `LICENSE`). The gravel wheel is the rim of
["Mitsubishi Lancer Evolution 6" by vecarz](https://sketchfab.com/3d-models/mitsubishi-lancer-evolution-6-wwwvecarzcom-c3d5dcd8ff724bc88c46760d92fc5188)
(Sketchfab, CC BY 4.0), converted and painted white. The glass lamps are our own
rally-ready take: the race car usually ran with them covered. About the real car (reference only):
[Audi - quattro on the racetrack](https://www.audi.com/en/quattro-on-the-racetrack-17313).
