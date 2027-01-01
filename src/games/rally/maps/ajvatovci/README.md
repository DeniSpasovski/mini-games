# Ajvatovci Hill

<img src="screenshots/logo.png" width="220" alt="Ajvatovci event logo">

Real-world stage near Ilinden, North Macedonia: it starts in the Ilinden industrial zone beside the A2 motorway, crosses
the Aracinovo canal, follows a farmland road to Ajvatovci village and climbs the hill in switchbacks. 4.46 km of old,
narrow tarmac with a loose gravel film, in spring colours. Map id `ajvatovci`, stage 1.

![Start street](screenshots/start-street.jpg)

|                                                 |                                         |
| ----------------------------------------------- | --------------------------------------- |
| ![Farmland road](screenshots/farmland-road.jpg) | ![Hill road](screenshots/hill-road.jpg) |
| the farmland road (vineyards, power lines)      | switchbacks up Ajvatovci Hill           |

![The farmland road at night](screenshots/night.jpg)

The first ~500 m, the **start street**, is hand-modelled: lots with real window and door openings, yards, each
lot's own street fence, a gravel shoulder and then kerbs and sidewalks, power poles and about 100 parked vehicles (`start-row/`); the car bounces off its kerbs, drives on the yards' paving (a slab a few cm thick, `start-row/yard-surfaces.ts`) and stops at fences. At the finish, the hilltop
church of St. Peter and St. Paul with its bell tower, and the village playground court on the way up, are hand-modelled
too ([`hilltop/`](hilltop/), `?spawn=church` / `?spawn=court`). The houses, walls and fences along the village road are
AI-generated models, placed by eye from street and aerial pictures (not shipped; [`farms/`](farms/)).

Around the stage, the map reaches over Ilinden town, the A2 and Marino (real roads up to 3 km from the stage, about 6 500
buildings, fields and drains) to explore in free drive. A race loads only the roads near it.
Just after the first split, the roadside barn and its yard are an AI-generated model, placed by eye from street and
aerial pictures (not shipped).
West of Ilinden the petrol station on the A2, with its slip lane, is hand-modelled ([`petrol/`](petrol/)). The
hotel by the A2 there, with its pond, bungalows, old pool and camp, is hand-modelled and placed by eye
([`resort/`](resort/)).

```bash
npm run dev     # /games/rally/?stage=ajvatovci&spawn=200      (drive from 200 m)
                # /games/rally/map-viewer.html?map=ajvatovci (fly around the whole map)
```

## Data and credits

| What                                         | Source                                                                                                                                                                                                                                                                                                                                                        | Licence                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Stage route                                  | [Google Maps route (start -> Ajvatovci Hill)](https://www.google.com/maps/dir/42.0001365,21.5777226/42.0085904,21.6141518)                                                                                                                                                                                                                                    | stage waypoints only                                                             |
| Roads, railways, land use, buildings, pylons | [OpenStreetMap](https://www.openstreetmap.org/copyright)                                                                                                                                                                                                                                                                                                      | ODbL, © OpenStreetMap contributors                                               |
| Building footprints (where OSM has none)     | [Microsoft Global ML Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints)                                                                                                                                                                                                                                                            | ODbL                                                                             |
| Roads (where OSM has none)                   | [Microsoft ML Road Detections](https://github.com/microsoft/RoadDetections)                                                                                                                                                                                                                                                                                   | ODbL, © Microsoft                                                                |
| Land cover                                   | [ESA WorldCover 2021](https://esa-worldcover.org/)                                                                                                                                                                                                                                                                                                            | CC BY 4.0                                                                        |
| Hay bale texture                             | ["Hay bales"](https://sketchfab.com/3d-models/hay-bales-9a9f28d0e59a43e49d860912c47b8767) by Abby Crawford (Sketchfab)                                                                                                                                                                                                                                        | CC BY 4.0                                                                        |
| Wheat model                                  | ["Realistic Wheat"](https://sketchfab.com/3d-models/realistic-wheat-50270968690441d3ad9d2a8924c7338b) by Graphetta (Sketchfab)                                                                                                                                                                                                                                | CC BY 4.0                                                                        |
| Village tree positions                       | [High Resolution Canopy Height Maps](https://registry.opendata.aws/dataforgood-fb-forests/) (Meta and World Resources Institute, imagery © Maxar 2018-2020)                                                                                                                                                                                                   | CC BY 4.0                                                                        |
| Elevation                                    | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (SRTM / EU-DEM based)                                                                                                                                                                                                                                                                       | [attributions](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| Road asphalt                                 | ambientCG scans (list in `THIRD-PARTY.md`)                                                                                                                                                                                                                                                                                                                    | CC0                                                                              |
| Service park kit                             | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) (service park: tool chest, tyre rack, trolley jack, flood light, extinguisher, wheelbarrow, hand truck, ladder, bin, axle stands, pail, tyre stillage, yard pallets, drums, IBC tank, crate, stacker, pallet jack)                                                           | CC BY 4.0                                                                        |
| Service park props                           | [Poly Haven](https://polyhaven.com/models) (service park table and chairs, generator, jerrycans, power poles: Outdoor Table Chair Set 01, Portable Generator, Metal Jerrycan Green, Modular Electricity Poles; village benches, dustbins, utility cabinets, picnic tables: Modular Street Seating, Metal Trash Can, Utility Box 01 / 02, Wooden Picnic Table) | CC0                                                                              |
| Reeds and cattails                           | ["Reed Plants Pack"](https://sketchfab.com/3d-models/reed-plants-pack-bc77ea5218e44f2dbc23b2a4aef0c898) and ["Ground Cover Foliage Showcase"](https://sketchfab.com/3d-models/ground-cover-foliage-showcase-ae35b4f7856644f58860b1f0c889848a) (cattails) by Nicholas-3D (Sketchfab)                                                                           | CC BY 4.0                                                                        |
| Grass and weeds                              | [Poly Haven](https://polyhaven.com/models) (plant scans: Grass Medium 01 / 02, Nettle Plant, Dandelion 01, Celandine 01, Weed Plant 02)                                                                                                                                                                                                                       | CC0                                                                              |
| Tree leaf photos                             | LOLIPOP (Sketchfab account lolipop_1707): the leaf textures of its pine, fir, oak, maple, birch, lilac and bush packs, cut into the generated trees' leaf photos (list in `THIRD-PARTY.md`)                                                                                                                                                                   | CC BY 4.0                                                                        |

The baked map files (`*.json`, `buildings.csv`, stage card) are a derived database of the ODbL sources above and stay under the ODbL (attribution +
share-alike). A few shapes (the vineyard outlines and the lot positions of the start street) were traced by eye from
satellite / street-level screenshots; no imagery is shipped. The start street's buildings are original models, not
copies of the real ones, and the company sign on one building belongs to a friend's company and is used with the owners' approval. The hilltop church, bell
tower and court are original procedural models made from reference photos (not shipped).
