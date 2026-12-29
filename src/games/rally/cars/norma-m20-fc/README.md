# Norma M20 FC (`norma_m20_fc`)

An open sports prototype in its single-seat hill-climb form (class E2-SC). **The model is our own**, built in code
from the maker's dimensioned drawings and from photos of the cars: no third-party mesh. In game it is **Norma M20 FC**:
RWD, 600 kg, a Honda race V8 with about 750 hp behind the driver, ultra-soft slicks. Test car (`hideInProd`).

- **Body:** shape measured from photos of the car. Raised wedge nose with a crisp edge along each stripe and swept flanks
  down to a thin lip, egg-shaped front wings with a lamp pocket in each, an open channel behind each front wheel that ends in
  a radiator intake, side pods with a crease along the shoulder and a black panel under it, blunt rear wings, an exhaust bay
  with a bare metal heat shield, sooted by the pipe, on the right. One seat on the centre line, a fairing behind each leg
  of the main hoop. The engine cover rises in three levels: the stripe's facet, a red cheek, the air box's base (painted: black in the red and yellow
  livery); only the scoop on it is carbon.
- **Panel gaps:** cut in the skin (`body.py` `seams`): the engine cover with the rear wings lifts off as one piece at the rear
  latches and along a joint to the rear wheel, the nose at the front latches.
- **Hard parts:** splitter on two curved nose pylons, two dive planes wrapped round each front corner, louvred vents over the
  front tyres, flat floor running into two venturi tunnels with strakes, a wide two-element wing on two swan-neck
  plates with a beam wing under it, roll cage, head lamps (one round projector under a clear cover in each front wing), tail
  lamps, a heat-coloured exhaust out of the bay floor, seat and steering wheel. No mirrors, like the car in the photos.
- **Paint:** deep candy red with yellow stripes and a thin dark line round them (nose edges and lip, an arch on each front wing,
  each flank of the engine cover with its row of gills that open to the rear). The stripes are cut in the mesh (`body.py` `accent`),
  not drawn on charts. No logos or lettering.

![Front three-quarter](screenshots/front-34.jpg)

|                               |                                  |
| ----------------------------- | -------------------------------- |
| ![Side](screenshots/side.jpg) | ![Rear](screenshots/rear-34.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=norma_m20_fc
```

## Stats (game engine configuration)

| Stat       | Value                                                                |
| ---------- | -------------------------------------------------------------------- |
| Drivetrain | RWD, 6-speed paddle-shift sequential, final drive 4.1 (short / long) |
| Engine     | 4.0 V8, 555 Nm at 8500 rpm, about 750 hp at 10000 rpm, redline 10800 |
| Mass       | 600 kg, wheelbase 2.735 m, track 1.61 / 1.56 m                       |
| Wheels     | 13 in centre-lock: slicks 250/575 front, 270/600 rear                |
| Ride       | floor 3 cm off the road, splitter 7.5 cm: it scrapes on rough gravel |

## Rebuild

```bash
python3 -I scripts/car-model/norma-m20-fc/build.py
node scripts/car-model/stl-to-glb.mjs src/games/rally/cars/norma-m20-fc/model.source.json sources/cars/norma-m20-fc/norma-m20-fc-parts.stl
python3 -I scripts/car-model/norma-m20-fc/shell_normals.py public/models/cars/norma_m20_fc.glb
node scripts/car-model/side-profile.mjs public/models/cars/norma_m20_fc.glb --axles 1.586,-1.149 --wheel 0.2875 > src/games/rally/cars/norma-m20-fc/profile.ts
```

## Files

| File                | What                                                             |
| ------------------- | ---------------------------------------------------------------- |
| `norma-m20-fc.ts`   | `CarDef`: physics, hull fitted to the model, rim, cockpit, glTF  |
| `profile.ts`        | boxy side profile baked from the GLB: fallback body              |
| `wheels.ts`         | the centre-lock rim (ten spokes, one hex nut) and its caliper    |
| `livery.ts`         | body atlas painter: the red, the stripes' yellow and their edge  |
| `model.source.json` | converter settings (atlas, part list in the order of `build.py`) |

## Credits

Model, paint and physics: this project (PolyForm Noncommercial, see the root `LICENSE`). Shape references: the maker's
drawings and published photos of the car, used to measure and compare only; none of them ship.
