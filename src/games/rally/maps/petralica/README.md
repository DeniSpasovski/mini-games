# Petralica

<img src="screenshots/logo.png" width="220" alt="Petralica event logo">

Real-world mountain stage in Rankovce municipality, north-east North Macedonia: from Ginovci village across the E-871 road, up the valley on a
straight road through fields (tree bands along their edges and the brook) to Petralica village, then a twisty climb through oak woods and open pasture to the
finish high on the mountain. 9.64 km, 478 m -> 1040 m above sea level, asphalt first and gravel from about 4.8 km. Map id `petralica`,
stage 2.

![Mountain climb](screenshots/mountain-climb.jpg)

|                                                        |
| ------------------------------------------------------ |
| ![Valley road, Petralica](screenshots/valley-road.jpg) |
| ![Petralica at night](screenshots/night.jpg)           |

Most of the route is real OpenStreetMap road. Two parts that OSM does not have (about 1 km above Petralica and the
last 1.1 km) were traced from a route screenshot and are up to 80 m off the real road in places.

- **Paved roads**, the E-871 among them, are on the road network (`network.json`, built from
  `scripts/realmap/petralica-network.json`): junctions, road surfaces, fences along the plots in Ginovci. The stage
  drives on the ground and surfaces of the road as released (`tests/rally/road-kept.test.ts`). Roads far from the
  stage are built after it has loaded (`load-first.ts`).
- **Dirt tracks** stay ground paint, and so do the roads OSM maps as streets (no surface tag) that are field and hill
  tracks on the ground (`tracks.ts`, checked on aerial photos).
- **Houses** (`village.json`, `village.ts`) are placed one by one where the real ones stand, read by eye from aerial
  photos: position, size, heading, floors and roof colour. Sizes are approximate. Their plots are gardens: green
  ground, fruit trees, maize in summer.
- **Ginovci's start** (`ginovci/`) is laid out by hand from what is there: the old main road with its lay-by and bus
  stop, the market right of the start (beer crates, terrace), its yard 75 cm under the main road behind a stone wall (an
  old tractor, a kiosk), the open canal in the corner before it, the post office left of the start behind a lot of old,
  broken asphalt, a small park with a fountain, power poles and wires, walls, railings and gates along the street,
  poplars, plastic tunnels, and strips of plough, grain and maize behind the houses. The signs are generic words. The
  main road stays open during the stage: the barriers close the street.
- **From there to the motorway bridge** (`valley/`) the roadside is laid out the same way: fences, hedges, garden trees,
  vegetable plots and a corner shop up to the edge of the village, the railway works' red-earth cutting across the road at 765 m, a works yard behind white
  sheet metal at 900 m, the newer smooth asphalt with crushed-stone shoulders from there on, and the bridge's kerb
  strips, railings and mesh screens.
- **Trees** (`canopy.json`) stand where a 1 m canopy height map has them, at its heights; Sentinel-2 summer and winter
  scenes tell pine from broadleaf.
- **Earthworks, farmed strips and yards** are repainted on the land cover from Sentinel-2
  (`python3 scripts/realmap/s2_cover.py scripts/realmap/petralica.json`, after a bake).

```bash
npm run dev     # /games/rally/?stage=petralica&spawn=7500
                # /games/rally/map-viewer.html?map=petralica
```

## Data and credits

| What                   | Source                                                                                                                                                                                      | Licence                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Stage route            | [Google Maps route (Ginovci -> finish)](https://www.google.com/maps/dir/42.1707824,22.1691664/42.2401682,22.2009501)                                                                        | stage waypoints; two missing road parts traced from a screenshot of it                                                              |
| Roads, water, woods    | [OpenStreetMap](https://www.openstreetmap.org/copyright)                                                                                                                                    | ODbL, © OpenStreetMap contributors                                                                                                  |
| Extra tracks           | [Microsoft ML Road Detections](https://github.com/microsoft/RoadDetections)                                                                                                                 | ODbL, © Microsoft                                                                                                                   |
| Elevation              | [Copernicus DEM GLO-30](https://doi.org/10.5069/G9028PQB) via OpenTopography                                                                                                                | Copernicus licence, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the EU and ESA |
| Horizon terrain        | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)                                                                                                                           | [attributions](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)                                                    |
| Land cover             | [ESA WorldCover 2021](https://esa-worldcover.org/)                                                                                                                                          | CC BY 4.0                                                                                                                           |
| Trees                  | [Canopy Height Maps](https://registry.opendata.aws/dataforgood-fb-forests/) by Meta and World Resources Institute                                                                           | CC BY 4.0, imagery © Maxar 2018-2020                                                                                                |
| Leaf type, earthworks  | [Copernicus Sentinel-2 L2A](https://registry.opendata.aws/sentinel-2-l2a-cogs/)                                                                                                             | contains modified Copernicus Sentinel data                                                                                          |
| Houses                 | placed by eye on aerial photos (none shipped)                                                                                                                                               | own data                                                                                                                            |
| Road asphalt           | ambientCG scans (list in `THIRD-PARTY.md`)                                                                                                                                                  | CC0                                                                                                                                 |
| Hay bale texture       | ["Hay bales"](https://sketchfab.com/3d-models/hay-bales-9a9f28d0e59a43e49d860912c47b8767) by Abby Crawford (Sketchfab)                                                                      | CC BY 4.0                                                                                                                           |
| Old tractor            | ["Old tractor - Ferguson TE20"](https://sketchfab.com/3d-models/old-tractor-ferguson-te20-604cb70b362846ba8a3e835bff65ae7b) by Fredrik Johansen (Sketchfab), reduced and painted red        | CC BY 4.0                                                                                                                           |
| Village props          | [Poly Haven](https://polyhaven.com/models) (village benches, dustbins, utility cabinets, picnic tables: Modular Street Seating, Metal Trash Can, Utility Box 01 / 02, Wooden Picnic Table)  | CC0                                                                                                                                 |
| Grass, weeds and reeds | [Poly Haven](https://polyhaven.com/models) (plant scans: Grass Medium 01 / 02, Nettle Plant, Dandelion 01, Celandine 01, Weed Plant 02)                                                     | CC0                                                                                                                                 |
| Tree leaf photos       | LOLIPOP (Sketchfab account lolipop_1707): the leaf textures of its pine, fir, oak, maple, birch, lilac and bush packs, cut into the generated trees' leaf photos (list in `THIRD-PARTY.md`) | CC BY 4.0                                                                                                                           |

The baked map files (`*.json`, `buildings.csv`, stage card) are a derived database of OpenStreetMap and stay under the ODbL. Dataset citation: European Space
Agency (2024). Copernicus Global Digital Elevation Model. Distributed by OpenTopography.
https://doi.org/10.5069/G9028PQB.
