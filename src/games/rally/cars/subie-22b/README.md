# Subaru WRX STI 22B (`subie_22b`)

A blue 22B-style widebody rally coupe (bonnet scoop, big wing) with a yellow side swoosh with two stripes. Body, glass
and the gold alloy are converted from chwashere123's **CC BY 4.0** "Subaru Impreza WRX" Sketchfab model; the rear
bumper, bonnet scoop and vents, boot edge with the third brake light, all the lamps (fog lamps too), wipers and the right-hand-drive two-seat race cabin are our own, the front bumper and the wing are reshaped. Specs follow
the 22B: 2.2 l turbo flat-four (~280 PS / 206 kW at 6000 rpm, 363 Nm at 3200 rpm), five-speed box, permanent AWD with a rear
bias, 1,270 kg ([STI](https://www.sti.jp/en/roadcars/1998/impreza-22b.html)). Tyres 235/40 R17 (the real size), 215/55 R16 on
gravel. The paint (`model.paints`: the swoosh shared with the WRX STI, or a plain factory colour) carries dust and road spray towards the sills.

![Front three-quarter](screenshots/front-34.jpg)

|                                                |                               |
| ---------------------------------------------- | ----------------------------- |
| ![Rear three-quarter](screenshots/rear-34.jpg) | ![Side](screenshots/side.jpg) |

```bash
npm run dev     # /games/rally/car-viewer.html?car=subie_22b
```

## Stats (game engine configuration)

| Stat       | Value                                                           |
| ---------- | --------------------------------------------------------------- |
| Drivetrain | AWD (38 % front), 5-speed, final drive 4.44                     |
| Engine     | 2.2 turbo flat-four, ~280 hp at 6000 rpm, 363 Nm at 3200 rpm    |
| Mass       | 1270 kg                                                         |
| Wheels     | 235/40 R17; 215/55 R16 on gravel                                |
| Brakes     | vented 294 mm front discs, vented 290 mm rear discs, sport pads |

## Files

| File                | What                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------- |
| `subie-22b.ts`      | `CarDef`: drivetrain, tyres, set-ups, body-fitted hull, fallback body, glTF           |
| `livery.ts`         | body atlas painter: one colour, dark undercoat, the shared yellow swoosh, dust, spray |
| `model.source.json` | GLB node -> part mapping, scale / offset, atlas layout (read at runtime)              |

`public/models/cars/subie_22b.glb` (+ `subie_22b_wheel.glb`, `subie_22b_park.glb`) are the converted models, scaled to the game's
wheelbase. The raw download stays out of git (`sources/`, local only). Rebuild, with `M` = this folder's `model.source.json`:

```bash
python scripts/car-model/glb-orient.py <download.glb> <oriented.glb> --heading 0 --scale 0.378,0.378,0.38897
python scripts/car-model/subie-22b/kit.py <oriented.glb> <kit.glb>   # numpy, scipy: our own parts, tail length
python scripts/car-model/glb-to-parts-stl.py $M <kit.glb> <parts.stl>
node scripts/car-model/stl-to-glb.mjs $M <parts.stl>
node scripts/car-model/bimmer-gt2/cabin.mjs public/models/cars/subie_22b.glb $M
python scripts/car-model/subie-22b/lamps.py $M <oriented.glb>   # numpy, scipy
node scripts/car-model/glb-thin-parts.mjs public/models/cars/subie_22b.glb headbowl=0.4 tailbowl=0.4 brakebowl=0.4 \
  fogbowl=0.4 lampflutes=0.4 tailred=0.4 cabin=0.4 trim=0.3 gap=0.3 amberweave=0.3
node scripts/car-model/park-lods.mjs subie_22b
# wheel
python scripts/car-model/glb-wheel-extract.py <oriented.glb> '*' <rim.stl> <tyre.stl> --box 0.55,0.95,-0.05,0.7,0.9,1.65 \
  --tyre Material.003 --drop Material,Material.004,Material.006,Material.007,Material.008,Material.009,Material.013,Material.016,Material.019 --outer +x
node scripts/car-model/wheel-stl-to-glb.mjs <rim.stl> <tyre.stl> public/models/cars/subie_22b_wheel.glb \
  --keep --barrel 0.2191 --two-sided 20 --flange 0.68 --rim 6000
```

The model's rear overhang is longer than the real car's and the collision hull: `kit.py` draws the last 0.6 m in by 7 %.

## Credits and licence

| What  | Source                                                                                                                                  | Licence               |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Model | ["Subaru Impreza WRX" by chwashere123](https://sketchfab.com/3d-models/subaru-impreza-wrx-fcc551ea4dd14489aa509f3acc5eff05) (Sketchfab) | CC BY 4.0 (converted) |
| Specs | [STI Impreza 22B](https://www.sti.jp/en/roadcars/1998/impreza-22b.html)                                                                 | looked at only        |

Code: PolyForm Noncommercial 1.0.0. The body paint is replaced by our livery; the model's badges, logos and number plate are dropped.
