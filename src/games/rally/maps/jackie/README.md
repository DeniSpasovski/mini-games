# The Jackie

<img src="screenshots/logo.png" width="220" alt="The Jackie event logo">
<img src="screenshots/logo-westbound.png" width="220" alt="The Jackie Westbound event logo">

The Jackie Robinson Parkway in New York City rebuilt on the **v2 road engine** (`src/games/rally/world/v2/`): every road,
junction, bridge, tunnel, retaining wall, kerb, sidewalk, lane line, barrier, street lamp, street tree and parked car is
generated from the OpenStreetMap road network, the NYC survey and lidar terrain by engine rules; the map file adds per-structure data (deck, wall and tunnel styles by OSM id, a few traced plazas and paint). 7.4 km of 1930s
parkway from East New York to the Queens Blvd tunnel at Kew Gardens. A second stage, **The Jackie Westbound**, drives the other carriageway back from Kew Gardens to East New York. Map id `jackie`.

![Parkway bend](screenshots/parkway.jpg)

|                                                                   |
| ----------------------------------------------------------------- |
| ![Start of the stage](screenshots/city-start.jpg)                 |
| ![Kew Gardens, Union Tpke alongside](screenshots/kew-gardens.jpg) |
| ![The parkway at night](screenshots/night.jpg)                    |

How it is built (details: rally `DETAILS.md` "Road engine v2"): `network.json` is the road graph imported from
OpenStreetMap, `network-patches.json` holds hand edits by stable OSM id, the `nyc` template pack gives every road class its
cross-section, and the engine solves heights, junctions, structures and walls at load.
The houses, terrace walls, stairs and fences along the service road at the start are hand-modelled after the street
(`landmarks/start-houses/`), in place of the engine's cut wall there.

```bash
npm run dev     # /games/rally/?map=jackie&spawn=1000&mute=1
                # /games/rally/map-viewer.html?map=jackie
python scripts/realmap/network.py scripts/realmap/jackie.json   # re-import the road network
```

## Data and credits

| What                                                                                                                                               | Source                                                                                                                                                                                      | Licence                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Stage route                                                                                                                                        | [Google Maps route (Vermont St -> Jackie Robinson Pkwy -> Kew Gardens)](https://www.google.com/maps/dir/40.6808527,-73.8963462/Jackie+Robinson+Pkwy,+New+York,+NY/40.714605,-73.8298097)    | stage waypoints only                                                             |
| Houses along the service road at the start (hand-modelled)                                                                                         | Google Street View and aerial pictures                                                                                                                                                      | looked at for shapes and colours by eye; nothing copied or shipped               |
| Road network, bridges, tunnels, buildings with heights                                                                                             | [OpenStreetMap](https://www.openstreetmap.org/copyright) via Overpass                                                                                                                       | ODbL, © OpenStreetMap contributors                                               |
| Terrain (5 m bare-earth lidar; 1 m lidar ground and road heights at the Kew Gardens end, 2013-14 NYC point cloud; house roof shapes, `roofs.json`) | [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program)                                                                                                                      | US public domain, credit USGS 3DEP                                               |
| Horizon terrain                                                                                                                                    | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)                                                                                                                           | [attributions](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| Land cover (woods, grass)                                                                                                                          | [ESA WorldCover 2021](https://esa-worldcover.org/)                                                                                                                                          | CC BY 4.0                                                                        |
| Street widths, surveyed spot heights, Kew Gardens islands and park, street space (roadbed, sidewalks, medians)                                     | [NYC Planimetric Database](https://opendata.cityofnewyork.us/) (NYC Open Data)                                                                                                              | no restrictions on use; credit NYC Office of Technology and Innovation (OTI)     |
| Kew Gardens buildings OpenStreetMap lacks (outline); tax lot and roof height of every building                                                     | [NYC Building Footprints](https://data.cityofnewyork.us/d/5zhs-2jue) (NYC Open Data)                                                                                                        | no restrictions on use; credit NYC Office of Technology and Innovation (OTI)     |
| Buildings seen from the parkway, Kew Gardens, Cypress Hills, Woodhaven (every wall and roof; `landmarks/kew-shapes.json`, `shapes3d.json`)         | [NYC 3-D Building Model](https://data.cityofnewyork.us/d/tnru-abg2) (NYC Open Data)                                                                                                         | no restrictions on use; credit NYC Office of Technology and Innovation (OTI)     |
| Row houses and shop fronts on 82nd Avenue by Myrtle Avenue (hand-modelled on the surveyed footprints)                                              | Google Street View and aerial pictures                                                                                                                                                      | looked at for shapes and colours by eye; nothing copied or shipped               |
| Building class, year built, floors (per tax lot)                                                                                                   | [PLUTO](https://data.cityofnewyork.us/d/64uk-42ks) (NYC Open Data)                                                                                                                          | no restrictions on use; credit NYC Department of City Planning                   |
| Roof colours (only the numbers are kept)                                                                                                           | [USGS NAIP Plus aerial photos](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer)                                                                               | US public domain, credit USDA / USGS                                             |
| Protected bike lanes                                                                                                                               | [NYC DOT Bike Routes](https://data.cityofnewyork.us/d/mzxg-pwib) (NYC Open Data)                                                                                                            | no restrictions on use; credit NYC DOT                                           |
| Tree species and trunk sizes beside the parkway (`street-trees.json`)                                                                              | [NYC Forestry Tree Points](https://data.cityofnewyork.us/d/hn5i-inap) (NYC Open Data)                                                                                                       | no restrictions on use; credit NYC Parks                                         |
| Tree species of the park woods, patch by patch (`street-trees.json`)                                                                               | [NYC Parks Entitation](https://data.cityofnewyork.us/d/ud2m-5tb4) (NYC Open Data)                                                                                                           | no restrictions on use; credit NYC Parks                                         |
| Tree leaf photos                                                                                                                                   | LOLIPOP (Sketchfab account lolipop_1707): the leaf textures of its pine, fir, oak, maple, birch, lilac and bush packs, cut into the generated trees' leaf photos (list in `THIRD-PARTY.md`) | CC BY 4.0                                                                        |
| Road, sidewalk and paint textures, street wear                                                                                                     | [ambientCG](https://ambientcg.com/) scans (list in `THIRD-PARTY.md`)                                                                                                                        | CC0                                                                              |
| Roadside look (walls, barriers, signs)                                                                                                             | YouTube drive videos of the parkway                                                                                                                                                         | reference only, nothing copied                                                   |

The baked map files (`network.json`, `data.json`, `route.json`, `horizon.json`, `junction-qb-east.json`, `junction-highland.json`, `park-kew.json`,
`markings.json`, `lots.json`, `roofs.json`) are a derived database of OpenStreetMap and stay
under the ODbL; `network.json` also carries the NYC survey widths and spot heights (`scripts/realmap/network_survey.py`). `lots.json` and `shapes3d.json` (`scripts/realmap/nyc_buildings.py`) hold what New York records about the baked buildings: class, year, floors, roof colour and, near the road, 3-D walls and roofs; `roofs.json` (`scripts/realmap/nyc_roofs.py`) the house roofs measured on the lidar. Terrain, land cover and buildings come from the earlier Jackie bake (removed since: `data.json` is kept as it is and
`scripts/realmap/network.py` leaves it alone when its config has no `terrainFrom`). The height grids' values (the 1 m lidar tiles and the coarser grids) are in `ground.bin`, compressed
int16 beside `data.json`, which keeps each grid's box (`scripts/realmap/ground_bin.py`; `unpack` puts them back).
