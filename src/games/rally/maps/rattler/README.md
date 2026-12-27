# Rattler

<img src="screenshots/logo.png" width="220" alt="Rattler event logo">

A narrow forest gravel road near Morris, south of Wellsboro, Pennsylvania, inspired by a real-world rally stage: a steep climb through hardwoods and
hemlock, a rolling plateau past old mine meadows, sweeping bends through the woods and a last climb over a crest to the finish meadow.
5.5 km timed. Map id `rattler`, on the v2 road engine (`src/games/rally/world/v2/`).

![Ledge climb](screenshots/ledge-climb.jpg)

|                                                                |
| -------------------------------------------------------------- |
| ![Old mine meadows](screenshots/mine-meadow.jpg)               |
| ![Wet meadow before the finish](screenshots/finish-meadow.jpg) |
| ![Rattler at night](screenshots/night.jpg)                     |

The stage road is the road as the lidar measured it, metre by metre (`road-survey.json`, `scripts/realmap/road_survey.py`):
height, the fall of each half, how far the road tilts to one side and how much its centre is raised (or dished), the driven width, the banks. On top of it `world/v2/relief.ts` lays what the lidar cannot
see, where it really forms: packed wheel tracks with a loose ridge between them, a thin band of loose stones along each edge, washboard on the
steep climbs and before tight bends, potholes on the flat, shaded stretches and in the measured low spots. The car
drives the same surface it shows; in rain the holes and hollows fill with water (rally `DETAILS.md` "Road engine v2").

```bash
npm run dev     # /games/rally/?stage=rattler&mute=1   (&weather=rain_heavy: the holes fill)
                # /games/rally/map-viewer.html?map=rattler
python scripts/realmap/network.py scripts/realmap/rattler.json        # stage line, roads, 1 m lidar ground
python scripts/realmap/road_survey.py scripts/realmap/rattler.json    # road-survey.json
```

## Data and credits

| What                                                                   | Source                                                                                                                                                                                      | Licence                                                                          |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Road surface per metre, banks, 1 m ground along the stage (2019 lidar) | [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program)                                                                                                                      | US public domain, credit USGS 3DEP                                               |
| Terrain (5 m bare-earth DEM)                                           | [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program)                                                                                                                      | US public domain, credit USGS 3DEP                                               |
| Side roads and tracks, land use                                        | [OpenStreetMap](https://www.openstreetmap.org/copyright)                                                                                                                                    | ODbL, © OpenStreetMap contributors                                               |
| Horizon terrain                                                        | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)                                                                                                                           | [attributions](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| Land cover (woods, meadows)                                            | [ESA WorldCover 2021](https://esa-worldcover.org/)                                                                                                                                          | CC BY 4.0                                                                        |
| Tree leaf photos                                                       | LOLIPOP (Sketchfab account lolipop_1707): the leaf textures of its pine, fir, oak, maple, birch, lilac and bush packs, cut into the generated trees' leaf photos (list in `THIRD-PARTY.md`) | CC BY 4.0                                                                        |

The baked files (`network.json`, `data.json`, `route.json`, `horizon.json`) are a derived database of OpenStreetMap and
stay under the ODbL; `road-survey.json` and the height grids in `ground.bin` (compressed int16,
`scripts/realmap/ground_bin.py`) are from the USGS lidar.
