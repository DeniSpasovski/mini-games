# Third-party material

Everything that is not original code or art in this repository, with its licence and its status. Per-map and per-car
README files carry the same information in more detail. Keep this file current when a source is added.

## Licence scope

| Material                                                                                                                                                                                                                                                                                                                                             | Licence                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Source code, procedural assets, docs, screenshots (everything original)                                                                                                                                                                                                                                                                              | [PolyForm Noncommercial 1.0.0](LICENSE)                                 |
| Baked map data of the real maps (`maps/<id>/`: `data.json`, `route.json`, `horizon.json`, `ground.bin`, `network.json`, `junction*.json`, `park-*.json`, `markings.json`, `lots.json`, `roofs.json`, `canopy.json`, `village-trees.json`, `village.json`, `culverts.json`, `buildings.csv`, `preview/<stage>.json` + `<stage>-<season>.jpg` renders) | ODbL 1.0 + attribution (derived from OpenStreetMap and other open data) |
| Third-party models and data listed below                                                                                                                                                                                                                                                                                                             | their own licences; not relicensed by this project                      |

## Software

| Package                                                                         | Licence          | Use                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [three.js](https://threejs.org/)                                                | MIT              | rendering (runtime); its r187 ambient occlusion pass is copied to `src/games/rally/engine/three-gtao/`, its r187 spherical harmonics sky light adapted in `engine/sky-probe.ts` and `engine/world-shading.ts`, its r188 `SkyNode` and `GTAOPass` in `engine/gpu/sky.ts` and `engine/gpu/post-ao.ts` |
| Mediabunny                                                                      | MPL-2.0          | replay video export (runtime)                                                                                                                                                                                                                                                                       |
| Rsbuild, Rspack, Rstest, Rslint, TypeScript, Prettier, happy-dom, meshoptimizer | MIT / Apache-2.0 | build and test tooling (dev only)                                                                                                                                                                                                                                                                   |

3, 2, 1 Kabooom (`src/games/kaboom/`) uses nothing third-party except its UI fonts and the CC0 Poly Haven environment light and detail textures (below): its critters, arenas, effects and sounds are original and procedural.

Click Click Connect (`src/games/click-click-connect/`): its animals and table are our own models and textures, made by the scripts in `scripts/click-click-connect/` (Blender is only the tool), and its sounds are synthesised. Its car cards (`assets/cars/*.webp`) are pictures of Gravel Rally's cars as painted there: adapted from the CC BY 4.0 models under 3D models below, credited on its About screen. Hole Island's UI fonts (below).

Ballistic Chess (`src/games/ballistic-chess/`) is built and hosted elsewhere; this repo holds only its card and
screenshots. The game is by Deni S.; the board textures in the screenshots are CC0 Poly Haven scans.

The only bundled font files are the UI faces of Gravel Rally, Hole Island (also used by Click Click Connect), 3, 2, 1 Kabooom and the portal (below); sounds are synthesised with WebAudio except the samples listed under Sounds, and no music file is committed. Most textures
are painted on canvases at runtime; the texture files that ship are listed with their licences below (building tiles, road
asphalt, background-car, fire-engine and truck textures) and in `public/models/CREDITS.md` (the car lamp, seat, metal and dash textures).

## Sounds

| Sound                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Licence | Files                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------- |
| Kenney "Impact Sounds", 20 OGG files, unmodified, from [Boyquotes/kenney-impact-sounds-for-godot](https://github.com/Boyquotes/kenney-impact-sounds-for-godot)                                                                                                                                                                                                                                                                                                          | CC0 1.0 | `src/games/hole/assets/sounds/*.ogg`  |
| Gravel Rally recorded sounds, cut by `scripts/rally/sounds.py`, from Freesound recordings: 434675 (fraska2), 272458 (vonfleisch), 723913 (Magnesus), 522298 (Defelozedd94), 208502 (monotraum), 129344 (Awesoman), 462362 (Breviceps), 730908 (SoundBiterSFX), 685230 (felix.blume), 71739 (audible-edge), 385934 (Pól), 152657 (alexftw123), 179341 (lolamadeus), 237375 (squareal), 40158 (moxobna), 530075 (magnuswaker), 563021 (cookies+policy), 474897 (guyburns) | CC0 1.0 | `src/games/rally/assets/sounds/*.mp3` |

## Fonts (game UIs)

| Font                                                                                                                                     | Licence                                        | Files                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------- |
| Barlow and Barlow Condensed (The Barlow Project Authors; woff2 latin + latin-ext subsets from Fontsource)                                | SIL Open Font License 1.1, `OFL.txt` alongside | `src/games/rally/assets/fonts/*.woff2`                                     |
| Fredoka (The Fredoka Project Authors) and Nunito (The Nunito Project Authors); woff2 latin + latin-ext subsets from Fontsource           | SIL Open Font License 1.1, `OFL.txt` alongside | `src/games/hole/assets/fonts/*.woff2`, also built into Click Click Connect |
| Grandstander (The Grandstander Project Authors) and Nunito (The Nunito Project Authors); woff2 latin + latin-ext subsets from Fontsource | SIL Open Font License 1.1, `OFL.txt` alongside | `src/games/kaboom/assets/fonts/*.woff2`                                    |
| Atkinson Hyperlegible (Braille Institute of America) and IBM Plex Mono (IBM Corp.); woff2 latin subsets from Fontsource                  | SIL Open Font License 1.1, `OFL.txt` alongside | `src/portal/fonts/*.woff2`                                                 |

The portal and game-cover `wordmark.svg` files are title text outlined from Archivo, Barlow Condensed, Chakra Petch, Fredoka and Grandstander (all SIL OFL 1.1, which allows this); the files hold only paths.

## Map data (baked into `src/games/rally/maps/<id>/`)

| Data                                                                                                                                                                             | Provider                                                                                                                                                                                                                 | Licence / attribution                                                                                                                              | Used in                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Roads, railways, land use, water, buildings, power lines                                                                                                                         | [OpenStreetMap](https://www.openstreetmap.org/copyright), downloaded via the [Overpass API](https://overpass-api.de/)                                                                                                    | ODbL 1.0, © OpenStreetMap contributors. The baked map files are derived databases and stay under the ODbL                                          | all real maps                                                                                                                                   |
| Building footprints                                                                                                                                                              | [Microsoft Global ML Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints)                                                                                                                       | ODbL, © Microsoft                                                                                                                                  | Ajvatovci                                                                                                                                       |
| Roads OSM does not have                                                                                                                                                          | [Microsoft ML Road Detections](https://github.com/microsoft/RoadDetections)                                                                                                                                              | ODbL, © Microsoft                                                                                                                                  | Petralica, Ajvatovci                                                                                                                            |
| Land cover                                                                                                                                                                       | [ESA WorldCover 10 m 2021](https://esa-worldcover.org/)                                                                                                                                                                  | CC BY 4.0, © ESA WorldCover project 2021 / contains modified Copernicus Sentinel data (2021)                                                       | all real maps                                                                                                                                   |
| Tree positions and canopy height                                                                                                                                                 | [High Resolution Canopy Height Maps](https://registry.opendata.aws/dataforgood-fb-forests/) (Meta and World Resources Institute)                                                                                         | CC BY 4.0, imagery © Maxar 2018-2020                                                                                                               | Vodno, Ajvatovci, Petralica                                                                                                                     |
| Leaf type and closed woods; Petralica also earthworks, farmed strips, yards                                                                                                      | [Copernicus Sentinel-2 L2A](https://registry.opendata.aws/sentinel-2-l2a-cogs/)                                                                                                                                          | free and open Copernicus data / contains modified Copernicus Sentinel data (2025, 2026)                                                            | Vodno, Glasbach, Petralica                                                                                                                      |
| Elevation (30 m)                                                                                                                                                                 | [Copernicus DEM GLO-30](https://doi.org/10.5069/G9028PQB) via OpenTopography                                                                                                                                             | © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the EU and ESA                                    | Petralica, Vodno                                                                                                                                |
| Elevation (5 m lidar; 1 m lidar ground at the Jackie Kew Gardens end and along the Rattler stage, its road surface per metre; The Jackie's house roofs and rooftop stair houses) | [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program)                                                                                                                                                   | US public domain, credit USGS 3DEP                                                                                                                 | Jackie Robinson Parkway, Rattler                                                                                                                |
| Parkway width, road heights, walls, streets, junctions, trees, Kew Gardens islands + park                                                                                        | [NYC Planimetric Database, Street Centerline (CSCL), Building Footprints, 3-D Building Model, Street Tree Census, Forestry Tree Points, Entitation, DOT Bike Routes](https://opendata.cityofnewyork.us/) (NYC Open Data) | no restrictions on use (NYC Open Data); credit NYC Office of Technology and Innovation (OTI), NYC DOT (bike routes), NYC Parks (trees)             | Jackie Robinson Parkway, The Jackie (widths, spot heights, Kew Gardens islands, park, bike lanes, buildings' lots, roof heights and 3-D shapes) |
| Building class, year built, floors; roof colours                                                                                                                                 | [PLUTO](https://data.cityofnewyork.us/d/64uk-42ks) (NYC Open Data), [USGS NAIP Plus](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer) aerial photos (not shipped)                          | no restrictions on use, credit NYC Department of City Planning; US public domain, credit USDA / USGS                                               | Jackie Robinson Parkway, The Jackie                                                                                                             |
| Elevation (horizon; Ajvatovci, Galichica, Vodno town)                                                                                                                            | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Terrarium)                                                                                                                                            | mixed open sources (SRTM, EU-DEM, national datasets), see the [attribution list](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) | all real maps                                                                                                                                   |
| Elevation 1 m and road cross slope (Glasbach)                                                                                                                                    | [Thuringia DGM1](https://geoportal.thueringen.de/gdi-th/download-offene-geodaten/download-hoehendaten), airborne laser scanning 2020-2025                                                                                | CC BY 4.0, © GDI-Th                                                                                                                                | Glasbach                                                                                                                                        |
| Building storeys and use (Glasbach)                                                                                                                                              | [Geoportal Thüringen](https://www.geoportal-th.de/) cadastre (ALKIS, simplified WFS)                                                                                                                                     | CC BY 4.0, © GDI-Th                                                                                                                                | Glasbach                                                                                                                                        |
| Building heights, roofs and house shapes (Glasbach, `village/lod2.json`)                                                                                                         | [Thuringia 3D buildings LoD2](https://geoportal.thueringen.de/gdi-th/download-offene-geodaten/download-3d-gebaeudedaten)                                                                                                 | CC BY 4.0, © GDI-Th                                                                                                                                | Glasbach                                                                                                                                        |
| Tree places and heights, measured house roofs (`village/roofs.json`) (Glasbach)                                                                                                  | [Thuringia laser point cloud](https://geoportal.thueringen.de/gdi-th/download-offene-geodaten/download-hoehendaten) (2022)                                                                                               | CC BY 4.0, © GDI-Th                                                                                                                                | Glasbach                                                                                                                                        |
| Landmark facts for the Vodno stage and models                                                                                                                                    | [Millennium Cross](https://en.wikipedia.org/wiki/Millennium_Cross), [Vodno](https://en.wikipedia.org/wiki/Vodno) (Wikipedia), [St. Panteleimon, Nerezi](https://haemus.org.mk/st-pantejelmon-nerezi/) (HAEMUS)           | reference only, nothing copied                                                                                                                     |
| Roadside details of the Vodno stage                                                                                                                                              | YouTube videos of Vodno, the owner's photos                                                                                                                                                                              | used as reference only, nothing copied                                                                                                             |
| Roadside look of The Jackie stage                                                                                                                                                | YouTube drive videos of the parkway                                                                                                                                                                                      | reference only, nothing copied                                                                                                                     | The Jackie                                                                                                                                      |
| Houses along the service road at the start, The Jackie                                                                                                                           | Google Street View and aerial pictures                                                                                                                                                                                   | reference only, nothing copied                                                                                                                     |
| Row houses and shops on 82nd Avenue, The Jackie                                                                                                                                  | Google Street View and aerial pictures                                                                                                                                                                                   | reference only, nothing copied                                                                                                                     |
| Tudor houses and the parkway's stone walls at Kew Gardens, The Jackie                                                                                                            | Google Street View and aerial pictures                                                                                                                                                                                   | reference only, nothing copied                                                                                                                     |
| Towers, apartment blocks and the school at Kew Gardens, The Jackie                                                                                                               | Street photos on Wikimedia Commons (CC BY-SA and others)                                                                                                                                                                 | reference only, nothing copied                                                                                                                     |
| Roadside look of the Rattler stage                                                                                                                                               | onboard videos of the road                                                                                                                                                                                               | reference only, nothing copied                                                                                                                     | Rattler                                                                                                                                         |
| Park facts for the stage descriptions                                                                                                                                            | [Galichica National Park](https://nationalparksmacedonia.com/en/parks/galicica)                                                                                                                                          | reference only, nothing copied                                                                                                                     | Galichica                                                                                                                                       |

Raw downloads are never committed (`sources/` and `scripts/realmap/.cache/` are git-ignored); only the baked,
resampled result is. The in-game credits come from each map's `meta.sources` (`route.json`) and its About links (`info.ts`).

Some roads, properties and outlines were added or traced by hand on top of the open data. No imagery is in the repository.

## Night sky (baked into `src/games/rally/engine/night-sky/` by `scripts/rally/night-sky-data.py`)

| Data                                                         | Provider                                                                                                                                                   | Licence / attribution                                                                            | Files            |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------- |
| Star positions, brightness and colour (9,001 stars to V 6.8) | [Yale Bright Star Catalogue, 5th revised ed.](https://heasarc.gsfc.nasa.gov/W3Browse/star-catalog/bsc5p.html) (Hoffleit and Warren 1991), via NASA HEASARC | public domain                                                                                    | `stars.bin`      |
| Moon colour map (LROC, resampled to 512x256)                 | [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720/)                                                                                                            | NASA public domain; credit NASA's Scientific Visualization Studio                                | `moon.webp`      |
| Milky Way brightness (resampled to 1024x512, grey)           | [Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851/)                                                                                                     | credit NASA/Goddard Space Flight Center Scientific Visualization Studio; Gaia DR2: ESA/Gaia/DPAC | `milky-way.webp` |

## 3D models

| File (`public/models/cars/`)                                                   | Source                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Licence                   |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `bimmer_m3.glb`, `bimmer_m3_wheel.glb`                                         | "BMW M3 E46" by MMC Works (Sketchfab; badges removed, arches flared, bonnet raised, simplified)                                                                                                                                                                                                                                                                                                                                                                                         | CC BY 4.0                 |
| `bimmer_gt2.glb`, `bimmer_gt2_wheel.glb`                                       | "E92 Barnfind" by Tushar Singh (Sketchfab; split by material and converted, roundel logos + plate removed, our own race cabin added)                                                                                                                                                                                                                                                                                                                                                    | CC BY 4.0                 |
| `skoda_rally.glb`, `skoda_rally_wheel.glb`, `skoda_rally_lamps.png`            | "Skoda Fabia R5 Rally Car" by SenturyUK (Sketchfab); the rim also on the Abarth 500                                                                                                                                                                                                                                                                                                                                                                                                     | CC BY 4.0                 |
| `subie_22b.glb`, `subie_22b_wheel.glb`                                         | "Subaru Impreza WRX" by chwashere123 (Sketchfab, https://sketchfab.com/3d-models/subaru-impreza-wrx-fcc551ea4dd14489aa509f3acc5eff05; split by material and converted, wheels / discs / badge dropped, wheel extracted, tail drawn in, front bumper and wing reshaped; our rear bumper, bonnet scoop and vents, boot edge, lamps and race cabin added)                                                                                                                                  | CC BY 4.0                 |
| none (Zastava 101)                                                             | hand-built in code from a public-domain factory blueprint; shape reference "Zastava 101 (Stojadin)" by Tomislav Tomljenovic (Sketchfab)                                                                                                                                                                                                                                                                                                                                                 | CC BY 4.0                 |
| `fiesta.glb`, `fiesta_wheel.glb`                                               | "Ford Fiesta WRC" by kevin (Sketchfab); the rim also on the Zastava 101 Rally Edition, the Zastava Yugo Rally and the Citroen Saxo                                                                                                                                                                                                                                                                                                                                                      | CC BY 4.0                 |
| `yugo_rally.glb`                                                               | "Yugo Koral 55" by 3DDomino (Sketchfab, https://sketchfab.com/3d-models/yugo-koral-55-1e2dcf759a4f47f9b2832af5e3c9b85d; the body shell, glass and lamps, opened up for wide arches; wheels, badges, plates and cabin dropped, our own rally kit and cabin added, repainted)                                                                                                                                                                                                             | CC BY 4.0                 |
| `abarth_500.glb`                                                               | "Fiat 500 Abarth" by attix84work (Sketchfab, https://sketchfab.com/3d-models/fiat-500-abarth-c14dac5368f94dc886dbdd78e0cd9644; the body, glass, lamps and front seats; wheels, brakes, badges, logos and rear bench dropped, our own rally kit added, repainted)                                                                                                                                                                                                                        | CC BY 4.0                 |
| `renault_clio.glb`                                                             | "Renault Clio WiIlliams" by Nieve5677 (niev) (https://sketchfab.com/3d-models/renault-clio-wiilliams-7bf1d649376f4fe59e1e2a61a1cff95e; body and glass) and "Citroen Saxo Race 1996-2004" by Merc_TV (szymonpasterczyk) (https://sketchfab.com/3d-models/citroen-saxo-race-1996-2004-4b5c440854be4053af333c2d47be0124; cabin and cage), with our own Maxi kit and lamp insides. Both listed CC BY, **origin not confirmed**; hidden test car, must be settled before the car is released |
| `citroen_saxo.glb`                                                             | "Citroen Saxo Race 1996-2004" uploaded by Merc_TV (Sketchfab; original author not confirmed; split by material and converted, badges dropped, repainted)                                                                                                                                                                                                                                                                                                                                | CC BY 4.0                 |
| `citroen_c4.glb`, `citroen_c4_wheel.glb`, `citroen_c4_lamps.png`               | "Citroen C4 WRC Red Bull 2007" by Max (Sketchfab; sponsor livery, emblems and plate removed, repainted, panel gaps cut; lamp texture kept, shaded; tail lamp inner parts added)                                                                                                                                                                                                                                                                                                         | CC BY 4.0                 |
| `rimac_nevera.glb`, `rimac_nevera_wheel.glb`                                   | "2020 \| Rimac Nevera" by kevin (Sketchfab, https://sketchfab.com/3d-models/2020-rimac-nevera-dce6df46393244f2a8408df7ec15dad6; split by material and converted, wheels dropped, badges, lettering and screen pictures removed; rim extracted; flat paint at runtime)                                                                                                                                                                                                                   | CC BY 4.0                 |
| `ford_gt3.glb`, `ford_gt3_wheel.glb`                                           | "2024 Ford Mustang GT3" by kevin (Sketchfab; split by material and converted, tyres + discs + calipers dropped, logo banner dropped; rim extracted; flat paint at runtime)                                                                                                                                                                                                                                                                                                              | CC BY 4.0                 |
| `merc_190.glb`, `merc_190_wheel.glb`                                           | "Mercedes 190E EVO 1982 3D Model Free" by Betier Models (Sketchfab; split by material and converted, tyres + discs + calipers + own springs and arms dropped, hood star, grille, boot-lid and steering-wheel badges removed; rim extracted with the hub-cap star flattened; flat paint at runtime)                                                                                                                                                                                      | CC BY 4.0                 |
| `peugeot_206.glb`, `peugeot_206_wheel.glb`                                     | "Peugeot 206" by Alvier (Sketchfab; split by material and converted, tyres + discs + calipers + springs dropped, lion emblem, rear lettering and side badge dropped; rim extracted, centre-cap emblem flattened; flat paint at runtime)                                                                                                                                                                                                                                                 | CC BY 4.0                 |
| `audi_rs6.glb`, `audi_rs6_wheel.glb`, `audi_rs6_*.png`                         | "Audi RS 6 Avant (C8)" by Mona x Supercars (Sketchfab; split by material and converted, tyres + discs + calipers + engine bay dropped, rings, badges, lettering and plate removed; rim extracted; lamp and grille textures kept; flat paint at runtime)                                                                                                                                                                                                                                 | CC BY 4.0                 |
| `porsche_911_930.glb`, `porsche_911_930_wheel.glb`, `porsche_911_930_lamp.png` | "Porsche 911 (930) Turbo 1975" by Lexyc16 (Sketchfab; split by material and converted, wheels dropped, rear light wordmark replaced by a flat lens; rim extracted, nuts dropped, recoloured two-tone; headlamp texture kept; panel gaps cut, dummy cabin + sunroof dropped; flat paint at runtime)                                                                                                                                                                                      | CC BY 4.0                 |
| `porsche_911_930.glb` (interior)                                               | "Porsche 911 Turbo 1980" by Maarten Leys (LeysMaarten), https://sketchfab.com/3d-models/porsche-911-turbo-1980-d792213008744efa9253a9147523ca2d, licence http://creativecommons.org/licenses/by/4.0/ (cabin tub, seats, headrest posts; simplified)                                                                                                                                                                                                                                     | CC BY 4.0                 |
| `subie_wrx_sti.glb`, `subie_wrx_sti_wheel.glb`, `subie_wrx_sti_lamps.png`      | "2019 Rowen Subaru WRX STI" by Car design (Sketchfab; split by material and converted, tyres + discs + calipers + engine bay dropped, badges, lettering and plates removed; rim extracted; lamp texture kept; cockpit simplified; flat paint at runtime)                                                                                                                                                                                                                                | CC BY 4.0                 |
| `pezetka.glb`, `pezetka_wheel.glb`, `pezetka_metal.png`, `pezetka_lamps.png`   | "Polski Fiat (Fiat 126p)" by Martin Trafas (account TinoD2) (Sketchfab; split by material and converted, tyres + plates + badges + lettering dropped; rim extracted; bumper and headlamp textures kept, shrunk to 512 px; flat paint at runtime)                                                                                                                                                                                                                                        | CC BY 4.0                 |
| `pezetka.glb` (interior), `pezetka_{seats,dash,chrome,floor}.png`              | "fiat 126p" by subishi (Sketchfab; interior only: dash, steering wheel, seats, rear bench and floor, fitted to the body above; textures kept, shrunk to 512 px)                                                                                                                                                                                                                                                                                                                         | CC BY 4.0                 |
| `lancer_evo_6.glb`                                                             | "Mitsubishi Lancer Evolution VI" by KYV_JERZY (account jerzye) (Sketchfab; split by material, simplified and repainted, wheels, springs and badges dropped, cockpit kept; closing plates, lamp insides, door crease, boot-lid lamps, side skirts and wing indicators added; the rim is our own)                                                                                                                                                                                         | CC BY 4.0                 |
| `<car>_park.glb` (the nine cars above that the service park shows)             | low-detail copies of the matching model and its rim (the Lancer's rim is our own), simplified by `scripts/car-model/park-lods.mjs`                                                                                                                                                                                                                                                                                                                                                      | as that model (CC BY 4.0) |

### Background cars (baked into `src/games/rally/assets/builders/`: `street-cars.data.ts`, `service-vehicles.data.ts`, `street-car-atlas.jpg`, `street-car-mask.png`)

The parked cars of the city maps and the Ajvatovci yards, the Ajvatovci lots' vans and the service park's trucks, vans and
pickups are recoloured copies of vehicles from two CC BY 4.0 packs (split and packed by
`scripts/car-model/street-pack-extract.py` + `bake-street-textures.py` + `bake-street-cars.mjs`; their own triangles and textures,
paint panels tinted, the cars' wheels re-rounded up close (more sides on their own circles), far LODs reduced, wheels redrawn at
the far LODs; the source files are not in the repository).

| Pack                                                                                                                                                  | Author                                                       | Licence   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | --------- |
| ["Generic passenger car pack"](https://sketchfab.com/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5) (cars; wheels re-rounded) | [Comrade1280](https://sketchfab.com/comrade1280) (Sketchfab) | CC BY 4.0 |
| ["Low Poly Vehicle Mini Pack 7"](https://sketchfab.com/3d-models/low-poly-vehicle-mini-pack-7-c8fce59e51874a4182dc20a66cbc6c74) (vans and trucks)     | [Vladek](https://sketchfab.com/vladek27) (Sketchfab)         | CC BY 4.0 |

### Fire engines (baked into `src/games/rally/assets/builders/`: `fire-trucks.data.ts`, `fire-truck-us.jpg`, `fire-truck-mk.jpg`)

The two fire engines keep their own triangles and textures (split and packed by `scripts/car-model/street-pack-extract.py` +
`bake-fire-truck-textures.py` + `bake-fire-trucks.mjs`; scaled to real size, unseen triangles dropped, the US engine's wheels re-rounded up close, far LODs reduced; the source
files are not in the repository).

| Model                                                                                                                                                      | Author                                                                             | Used for                                      | Licence   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------- | --------- |
| ["Fire engine/Fire truck low poly game asset"](https://sketchfab.com/3d-models/fire-enginefire-truck-low-poly-game-asset-2f663c7477374d30af9f80c528fff55c) | Have a name ([FixedShark554](https://sketchfab.com/FixedShark554)) (Sketchfab)     | the Macedonian maps (`fire_truck_mk`)         | CC BY 4.0 |
| ["Fire Truck"](https://sketchfab.com/3d-models/fire-truck-4a0d8c5bfca643d2aaa9b113ff752c26)                                                                | amongus ([holedonutdriveout](https://sketchfab.com/holedonutdriveout)) (Sketchfab) | the USA map (`fire_truck`; wheels re-rounded) | CC BY 4.0 |

### US police car and ambulance (baked into `src/games/rally/assets/builders/`: `us-emergency.data.ts`, `us-emergency.jpg`, `us-emergency-mask.png`)

Two vehicles of one CC BY 4.0 pack with their own triangles, textures, lamps and lettering (split and packed by
`scripts/car-model/street-pack-extract.py` + `bake-us-emergency-textures.py` + `bake-us-emergency.mjs`; textures resized into one
atlas, normal / roughness / metalness maps left out, the wheels re-rounded up close, far LODs reduced; the source files are not in the
repository).

| Pack                                                                                                                                          | Author                                                       | Used for                                    | Licence   |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------- | --------- |
| ["Generic civil service vehicles pack"](https://sketchfab.com/3d-models/generic-civil-service-vehicles-pack-8ff2a13f30914932a70c7950cfa58465) | [Comrade1280](https://sketchfab.com/comrade1280) (Sketchfab) | `police_car`, `ambulance_us` (the USA maps) | CC BY 4.0 |

### European ambulance (baked into `src/games/rally/assets/builders/`: `eu-ambulance.data.ts`, `eu-ambulance.jpg`)

One CC BY 4.0 model with its own shape and textures (`scripts/car-model/bake-eu-ambulance-textures.py` + `bake-eu-ambulance.mjs`):
agency lettering made generic, the maker's badge and name removed, hidden triangles dropped and the rest reduced, textures put
into one atlas, windows opaque. The source file is not in the repository.

| Model                                                                                                                 | Author                | Used for                           | Licence   |
| --------------------------------------------------------------------------------------------------------------------- | --------------------- | ---------------------------------- | --------- |
| ["Mercedes Vito Ambulanta"](https://sketchfab.com/3d-models/mercedes-vito-ambulanta-c72f3a8962d847949e607e12fb18600f) | solid3DDD (Sketchfab) | `ambulance` (maps outside the USA) | CC BY 4.0 |

### Ground textures (baked into `src/games/rally/engine/ground/`)

CC0 scans from Poly Haven (colour, normal and roughness maps), baked to 512 and 1024 px tiles by `scripts/ground/bake.py`: Forest Ground 01 (Rob Tuytel), Grass Ground (Charlotte Baglioni), Leafy Grass (Charlotte Baglioni), Brown Mud Dry (Rob Tuytel), Rocky Trail (Amal Kumar), Rock Boulder Dry (Dimitrios Savva, Rico Cilliers), Forest Leaves 04 (Rob Tuytel), Leaves Forest Ground (Dimitrios Savva, Dario Barresi), Withered Grass (Charlotte Baglioni), Forest Ground 03 (Rob Tuytel; the pine-needle floor), Rocks Ground 09 (Rob Tuytel; the rubble at the foot of cut banks). No credit is required.

The asphalt roads' stones close up (`asphalt*.webp`): Asphalt023L from ambientCG (CC0), baked by the same script. No credit is required.

### Rocks (baked into `src/games/rally/assets/builders/rock-models.data.ts` and `src/games/rally/engine/props/`)

CC0 scan from Poly Haven, simplified by `scripts/rocks/bake-rocks.mjs`: Rock Moss Set 01 (Kless Gyzen). No credit is required.

The rock bands of steep hillsides (`rock_outcrop`, `outcrop-models.data.ts`, `engine/props/outcrop.*.webp`): CC0 scans from Poly
Haven, simplified by `scripts/rocks/bake-outcrops.mjs`: [Rock Face 01](https://polyhaven.com/a/rock_face_01) (Dario Barresi),
[Rock Face 02](https://polyhaven.com/a/rock_face_02) (Dario Barresi, Rico Cilliers). No credit is required.

The road-cut rock faces (`engine/props/cut-face.*.webp`): CC0 scan from Poly Haven, toned to a light stone by
`scripts/rocks/bake-cut-face.py`: [Cliff Side](https://polyhaven.com/a/cliff_side) (James Ray Cock, Dario Barresi, Jenelle van
Heerden). It also skins the Vodno trail start's flat stones. No credit is required.

The heaps of sand and crushed stone (`engine/props/pile-*.webp`, `maps/shared/piles.ts`): CC0 scans from Poly Haven, resized and
toned by `scripts/props/bake-piles.py`: [Dense Sand](https://polyhaven.com/a/dense_sand) (Dimitrios Savva),
[Gravel Floor 02](https://polyhaven.com/a/gravel_floor_02) (Jenelle van Heerden, Dimitrios Savva). No credit is required.

### Tree bark (baked into `src/games/rally/trees/bark/`)

CC0 scans from Poly Haven, made grey (with their normal maps) by `scripts/trees/bake-bark.py`: Jolcham Oak Bark 01 (Charlotte Baglioni), Pine Bark (Dimitrios Savva), Chinese Hackberry Bark (Charlotte Baglioni) for beech and hornbeam, Bark Platanus (Dimitrios Savva), Bark Willow (Dario Barresi, Dimitrios Savva), Japanese Cedar Bark (Charlotte Baglioni) for cypress and juniper; the pine bark also skins the Vodno trail start's roots. No credit is required.

### Grass, weeds and reeds (baked into `src/games/rally/engine/plants/`)

CC0 plant models from Poly Haven, rendered into card atlases by `scripts/plants/bake-plants.mjs`: Grass Medium 01 (Rob Tuytel, Rico Cilliers), Grass Medium 02 (Rico Cilliers), Nettle Plant, Dandelion 01, Celandine 01, Weed Plant 02, Fern 02 (Rob Tuytel, Rico Cilliers; the fern sheets `ferns.webp` / `ferns-autumn.webp`). No credit is required.

The reeds sheet (`reeds.webp`) is rendered the same way from two CC BY 4.0 models (the reed plants, and the cattail
clump of the showcase; the source files are not in the repository).

| Model                                                                                                                                             | Author                                                      | Licence   |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------- |
| ["Reed Plants Pack"](https://sketchfab.com/3d-models/reed-plants-pack-bc77ea5218e44f2dbc23b2a4aef0c898)                                           | [Nicholas-3D](https://sketchfab.com/Nicholas01) (Sketchfab) | CC BY 4.0 |
| ["Ground Cover Foliage Showcase"](https://sketchfab.com/3d-models/ground-cover-foliage-showcase-ae35b4f7856644f58860b1f0c889848a) (cattails only) | [Nicholas-3D](https://sketchfab.com/Nicholas01) (Sketchfab) | CC BY 4.0 |

The season sheets `reeds-autumn.webp` and `reeds-winter.webp` are the reed sheet above, and `weeds-rust.webp` and `weeds-flower.webp` the nettle sheet (Poly Haven, CC0), recoloured per texel by `scripts/plants/bake-seasons.py`.

### Dust (baked into `src/games/rally/engine/particles/dust.webp`)

Four smoke sprites from Particle Pack 1.1 by Kenney (kenney.nl, CC0; the copy at github.com/Calinou/kenney-particle-pack), made into one atlas by `scripts/particles/bake-dust.py`. No credit is required.

### Building textures (baked into `src/games/rally/engine/facades/`)

CC0 scans from Poly Haven, resized to 512 px tiles by `scripts/facades/bake.py`: Painted Plaster Wall (Amal Kumar), Brick Wall 006 (Jan Burghardt), Red Brick (Rob Tuytel), Plaster Stone Wall 02 (Charlotte Baglioni), Concrete Wall 007 (Dario Barresi, Rico Cilliers, Charlotte Baglioni), Corrugated Iron 03 (Charlotte Baglioni), Concrete Slab Wall (Dimitrios Savva), Sandstone Blocks 05 (Rob Tuytel), Rustic Stone Wall (Dimitrios Savva; the large rough blocks of Glasbach's village walls; recut into long flat blocks by `scripts/facades/bake-ashlar-mix.py` for Jackie's stone walls), White Planks Clean (Rob Tuytel), Clay Roof Tiles 03 (Amal Kumar), Stone Wall (Charlotte Baglioni, Dario Barresi; made grey for Vodno's dry-stone walls), Wood Plank Wall (Dimitrios Savva; the Vodno gazebos' timber, also turned for the posts); Concrete Wall 008 (Charlotte Baglioni, Dario Barresi; colour, normal and roughness at 1024 / 512 px by `scripts/facades/bake-concrete.py`, the concrete of the road engine v2 walls and structures on Jackie, and by `scripts/facades/bake-pole.py` Petralica's power poles); the face of the Concrete Road Barrier 02 model (Amal Kumar; colour, normal and roughness at 1024 x 512 px by `scripts/facades/bake-jersey.py`, the Jersey barriers of the road engine v2). No credit is required.

### Kaboom environment light (baked into `src/games/kaboom/assets/hdri/`)

CC0 HDRIs from Poly Haven, shrunk to 128 x 64 with the sun clipped out by `scripts/kaboom/bake-hdri.py`: Goegap (Greg Zaal) for the Quarry, Meadow 2 (Sergej Majboroda) for Green Valley, Small Harbour Morning (Greg Zaal, Jarod Guest) for Sea Deck. No credit is required.

### Kaboom detail textures (baked into `src/games/kaboom/assets/textures/`)

CC0 textures from Poly Haven, made grey, softened and shrunk to one 512 px tile per level by `scripts/kaboom/bake-textures.py`:
[Gravelly Sand](https://polyhaven.com/a/gravelly_sand) (Dario Barresi) and [Rock Face](https://polyhaven.com/a/rock_face)
(Greg Zaal, Dario Barresi) for the Quarry, [Leafy Grass](https://polyhaven.com/a/leafy_grass) (Charlotte Baglioni) and
[Brown Mud Dry](https://polyhaven.com/a/brown_mud_dry) (Rob Tuytel) and [Rock Boulder Dry](https://polyhaven.com/a/rock_boulder_dry)
(Dimitrios Savva, Rico Cilliers) for Green Valley, [Fine Grained Wood](https://polyhaven.com/a/fine_grained_wood) (Rob Tuytel) and
[Wood Peeling Paint Weathered](https://polyhaven.com/a/wood_peeling_paint_weathered) (Rob Tuytel, Dimitrios Savva) for Sea
Deck. No credit is required.

### Old tractor (baked into `src/games/rally/assets/builders/old-tractor.data.ts` + `old-tractor.jpg`)

The farm tractor parked in Petralica's start village is
["Old tractor - Ferguson TE20"](https://sketchfab.com/3d-models/old-tractor-ferguson-te20-604cb70b362846ba8a3e835bff65ae7b)
by Fredrik Johansen (account kird3rf, Sketchfab), CC BY 4.0: simplified, its textures packed into one image and the sheet
metal painted red (`scripts/car-model/street-pack-extract.py` + `bake-old-tractor-textures.py` + `bake-old-tractor.mjs`;
the source file is not in the repository).

### Parked trucks (baked into `src/games/rally/maps/ajvatovci/start-row/build/truck-models.data.ts`)

The tractor units, trailers, box-truck cabs and dump trucks parked at Ajvatovci are recoloured copies of two CC BY 4.0
models (split and packed by `scripts/car-model/street-pack-extract.py` + `bake-truck-textures.py` + `bake-trucks.mjs`; their own
triangles and textures, the tyre hub-cap emblem blanked; the tank, tow and freezer bodies and the dump truck's other backs are built in code; the source files are not in
the repository).

| Model                                                                                                                   | Author                   | Licence   |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------ | --------- |
| ["Low Poly Truck"](https://sketchfab.com/3d-models/low-poly-truck-d61a2ac0a706462ebf82459907f21573) (tractor + trailer) | FS 3D Studio (Sketchfab) | CC BY 4.0 |
| ["Dump Truck"](https://sketchfab.com/3d-models/dump-truck-781c616da8f44982a59cb3fc3fa67f98)                             | ElectroNick (Sketchfab)  | CC BY 4.0 |

### Crew race suit (baked into `src/games/rally/engine/crew-suit.data.ts`)

The suit of the driver and co-driver is the shirt and trousers `male_casualsuit01` of the
MakeHuman system assets (CC0), moved onto the game's body, simplified, its
fold and shading maps reduced and recoloured by the livery (`scripts/crew/suit.py` + `pack-suit.mjs`).

### Crew helmet (baked into `src/games/rally/engine/crew-helmet.data.ts`)

The shell, visor, vents and hinges of the driver's and co-driver's helmets are from
["Racing helmet"](https://sketchfab.com/3d-models/racing-helmet-b92c1426837e47778db2487f2c2d7121) by MizuCorp
(account mizucorp4, Sketchfab), CC BY 4.0: lining dropped, visor closed, simplified and
painted by the livery (`scripts/crew/helmet.py` + `pack-helmet.mjs`; the source file is not in the repository).

### People (baked into `src/games/rally/engine/people-cast.data.ts`)

The people close up (spectators, visitors, team staff, marshals, photographers) are 33 people made with MakeHuman (MPFB add-on; bodies, skins, eyes and the MakeHuman system clothes and
hair are CC0). Some of what they wear is CC BY community work, listed below (asset packs: [shirts](https://static.makehumancommunity.org/assets/assetpacks/shirts02.html),
[trousers](https://static.makehumancommunity.org/assets/assetpacks/pants02.html), [shoes](https://static.makehumancommunity.org/assets/assetpacks/shoes02.html)). Changes: simplified, textures packed into one atlas
per person, layered clothes nudged so they do not cut through each other, some skin tanned, some clothes recoloured (tops and trousers also in play), a printed logo painted out, team clothes repainted and
reshaped. Caps and beanies are built by `scripts/people/cast.py`, vests by `scripts/people/uniform.py`. The wheel a crew member carries has the rim of `skoda_rally_wheel.glb` (below).
The source files are not in the repository.

| Author (MakeHuman community asset packs) | Used                                                                      | Licence |
| ---------------------------------------- | ------------------------------------------------------------------------- | ------- |
| Mindfront                                | knitted sweaters 01 and 02, lusekofta, female trousers 1, male trousers 1 | CC BY   |
| punkduck                                 | jeans, lace-up blouse, sneakers, running and tennis shoes                 | CC BY   |
| Elvaerwyn                                | hooded sweat jacket, untucked shirt, bootcut and straight-leg jeans       | CC BY   |
| culturalibre                             | sneakers                                                                  | CC BY   |
| janexx                                   | sweater                                                                   | CC BY   |

### Crews in their seats (baked into `src/games/rally/engine/people-base.data.ts`)

The driver and co-driver in the cars are built on two CC BY 4.0 base bodies (their own mesh, simplified in
`scripts/people/extract-base.py` + `bake-base.mjs`; the source files are not in the repository). The face (eyes, brows, lips)
is painted by `scripts/people/skin-map.py`. Gloves and shoes are built in code; the race suit is above.

| Model                                                                                                                       | Author                                         | Licence   |
| --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | --------- |
| ["Male Base Mesh (Low Poly)"](https://sketchfab.com/3d-models/male-base-mesh-low-poly-fece8bfaefdb42cb9fc2a9492ffa18c7)     | FormForge3D (account aleenasani841, Sketchfab) | CC BY 4.0 |
| ["Female Base Mesh (Low Poly)"](https://sketchfab.com/3d-models/female-base-mesh-low-poly-b80022fb9db94c9e83cae5361931b3c9) | FormForge3D (account aleenasani841, Sketchfab) | CC BY 4.0 |

### Field crops (baked into `src/games/rally/assets/builders/crop-models.data.ts`)

The wheat and corn in the Ajvatovci fields are two CC BY 4.0 models (their own triangles, normals, uvs and texture,
scaled to metres and packed by `scripts/crops/bake-crops.py`; recoloured for green spring wheat and dry autumn corn, the
corn cobs shown in their husks; the far cards are rendered from them in the game; the source files are not in the
repository).

| Model                                                                                                  | Author                                                      | Licence   |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | --------- |
| ["Realistic Wheat"](https://sketchfab.com/3d-models/realistic-wheat-50270968690441d3ad9d2a8924c7338b)  | [Graphetta](https://sketchfab.com/Graphetta) (Sketchfab)    | CC BY 4.0 |
| ["Corn! Corn! Corn!"](https://sketchfab.com/3d-models/corn-corn-corn-10187bc37c9e42ef8770b28452ee7cd3) | [Tiia Tuulia](https://sketchfab.com/tiiatuulia) (Sketchfab) | CC BY 4.0 |

### Pack trees and shrubs (baked into `src/games/rally/assets/builders/tree-packs.data.ts` and `tree-packs/*`)

Model trees and shrubs kept in the asset catalog (asset debug page; no map places them now: the stages use the generated
trees, whose leaf photos are credited under "Tree leaf photos") are a few models of seven CC BY 4.0 packs by LOLIPOP (Sketchfab account lolipop_1707) and
two CC BY 4.0 collections by Jagobo: their own triangles, normals, uvs and textures, three levels of detail and the packs'
far billboards (the birches', elms' and willows' cards rendered from the model); the elms and willows converted and
simplified (bark simplified, leaf cards thinned, the willows' rig dropped for its rest pose); the textures shrunk and
recompressed, the oak's spring / autumn leaves its own season textures, the other kinds' autumn leaves, the lilac's seed
heads and the maple's summer green recoloured; packed by `scripts/trees/bake-tree-packs.py` (the source files are not in
the repository). The clipped hedge's face (`builders/hedge/`) is baked from the bush pack's leaves (`scripts/plants/bake-hedge.py`).

| Pack                                                                                                                                                               | Author                                    | Licence   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- | --------- |
| ["Pine trees pack (lowpoly, game ready, LODs)"](https://sketchfab.com/3d-models/pine-trees-pack-lowpoly-game-ready-lods-e1e9c07b8e2e445c943fec660beefba2)          | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["Lilac bush pack (12 vars, LODs, game ready)"](https://sketchfab.com/3d-models/lilac-bush-pack-12-vars-lods-game-ready-10312697ec994fc99355cb94f1963a2e)          | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["Bush models pack (gameready, LODs)"](https://sketchfab.com/3d-models/bush-models-pack-gameready-lods-f2d9ffd3e6a94cf0b9464ccd66a4c2f8)                           | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["Oak trees pack (17var, LODs, seasons, gameready)"](https://sketchfab.com/3d-models/oak-trees-pack-17var-lods-seasons-gameready-a5e4e64f9f1d4089bdcc6170a9333393) | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["Realistic fir trees pack (LODS, gameready)"](https://sketchfab.com/3d-models/realistic-fir-trees-pack-lods-gameready-f58e8b6d733e4b0586e5b7db847b89e7)           | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["Five Birch trees pack (lowpoly, LODs)"](https://sketchfab.com/3d-models/five-birch-trees-pack-lowpoly-lods-08fe5117138e4fdaa7ca440ef1201e07)                     | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["Maple trees pack (lowpoly, game ready, LODs)"](https://sketchfab.com/3d-models/maple-trees-pack-lowpoly-game-ready-lods-b5d2833c258f4054a01ee2b4ef85adf0)        | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["High Detail Elm Tree Collection"](https://sketchfab.com/3d-models/high-detail-elm-tree-collection-0fee36ee370244688c91ab430f87b039)                              | Jagobo (Sketchfab)                        | CC BY 4.0 |
| ["Rigged & Animated Weeping Willows"](https://sketchfab.com/3d-models/rigged-animated-weeping-willows-c315c039042240dbbc0c2704f7cec83c)                            | Jagobo (Sketchfab)                        | CC BY 4.0 |

### Tree leaf photos (`src/games/rally/trees/leaves/*.webp`)

The generated trees' leaf and needle sprays on every map are cut from the leaf cluster textures (colour and normal map) of
six CC BY 4.0 packs by LOLIPOP (Sketchfab account lolipop_1707): sprays cut out, turned, scaled, mirrored, the pine twig
ends laid into bursts, the colours levelled to grey (the game tints them) and the lilac panicles removed, by
`scripts/trees/bake-leaves.py` (outlines in `trees/leaf-photos.data.ts`; the source files are not in the repository). The fir
sprays (`fir*.webp`, finer trees on WebGPU) are cut the same way from the fir pack's texture by `scripts/trees/bake-boughs.py`.
The `bough`, `whitepine`, `feather`, `walnut`, `ash`, `pointed` and `broad` atlases have no source: this project's own drawings,
made by `scripts/trees/bake-leaflets.py`. So are the garden cabbages' leaves (`builders/cabbage/`, `scripts/crops/bake-cabbage.py`).

| Pack                                                                                                                                                        | Leaf style                   | Author                                    | Licence   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ----------------------------------------- | --------- |
| ["Oak trees pack (17var, LODs, seasons)"](https://sketchfab.com/3d-models/oak-trees-pack-17var-lods-seasons-gameready-a5e4e64f9f1d4089bdcc6170a9333393)     | oak (lobed)                  | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["Maple trees pack (lowpoly, game ready, LODs)"](https://sketchfab.com/3d-models/maple-trees-pack-lowpoly-game-ready-lods-b5d2833c258f4054a01ee2b4ef85adf0) | plane (palmate)              | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["Five Birch trees pack (lowpoly, LODs)"](https://sketchfab.com/3d-models/five-birch-trees-pack-lowpoly-lods-08fe5117138e4fdaa7ca440ef1201e07)              | birch, bushes (small)        | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["Bush models pack (gameready, LODs)"](https://sketchfab.com/3d-models/bush-models-pack-gameready-lods-f2d9ffd3e6a94cf0b9464ccd66a4c2f8)                    | beech, walnut (ovate, round) | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["Lilac bush pack (12 vars, LODs, game ready)"](https://sketchfab.com/3d-models/lilac-bush-pack-12-vars-lods-game-ready-10312697ec994fc99355cb94f1963a2e)   | hornbeam, hazel (serrate)    | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["Pine trees pack (lowpoly, game ready, LODs)"](https://sketchfab.com/3d-models/pine-trees-pack-lowpoly-game-ready-lods-e1e9c07b8e2e445c943fec660beefba2)   | pines (needle bursts)        | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |
| ["Realistic fir trees pack (LODS, gameready)"](https://sketchfab.com/3d-models/realistic-fir-trees-pack-lods-gameready-f58e8b6d733e4b0586e5b7db847b89e7)    | fir, spruce, hemlock (fir)   | LOLIPOP (account lolipop_1707, Sketchfab) | CC BY 4.0 |

### Straw texture (`src/games/rally/engine/props/straw.webp`)

The hay bales wear a tile cut from the photo texture of a CC BY 4.0 scan (one bale side, made to repeat and levelled by
`scripts/props/bake-straw.py`; the bales themselves are built in code; the source file is not in the repository).

| Model                                                                                     | Author                                                  | Licence   |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------- |
| ["Hay bales"](https://sketchfab.com/3d-models/hay-bales-9a9f28d0e59a43e49d860912c47b8767) | [Abby Crawford](https://sketchfab.com/abby) (Sketchfab) | CC BY 4.0 |

### SimReady props (baked into `src/games/rally/assets/builders/simready-<group>.data.ts`)

The service park kit (tool chest, tyre racks, trolley jack, axle stands, pail, floodlight, extinguisher, wheelbarrow, hand truck, step ladder, wheelie bin) and the
yard props (pallets, drums, IBC tank, crate, pallet stacker, pallet jack): CC BY 4.0 models from NVIDIA SimReady Assets, coloured
per part, decimated and packed by `scripts/props/bake-simready.py` (the tyres on the rack and the team paint are added in
code; the source files are not in the repository).

| Model                                                                                                                                                               | Author                                                                           | Licence   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------- |
| ["equipment_rolling_tool_chest_cabinet_combo_d01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/equipment_rolling_tool_chest_cabinet_combo_d01) | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["storage_tire_rack_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/storage_tire_rack_a01)                                                   | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["vehicleSupport_floor_jack_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/vehicleSupport_floor_jack_a01)                                   | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["lighting_taskLight_tripodFlood_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/lighting_taskLight_tripodFlood_a01)                         | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["fireExtinguisher_stand_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/fireExtinguisher_stand_a01)                                         | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["construction_wheelbarrow_metal_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/construction_wheelbarrow_metal_a01)                         | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["handTruck_convertible_steel_red_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/handTruck_convertible_steel_red_a01)                       | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["ladder_step_aluminium_a06"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/ladder_step_aluminium_a06)                                           | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["trashCan_wheeled_green_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/trashCan_wheeled_green_a01)                                         | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["pallet_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/pallet_a01)                                                                         | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["pallet_block_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/pallet_block_a01)                                                             | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["pallet_wood_recycled_a05"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/pallet_wood_recycled_a05)                                             | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["drum_steel_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/drum_steel_a01)                                                                 | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["drum_plastic_blue_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/drum_plastic_blue_a01)                                                   | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["warehouse_barrel_plastic_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/warehouse_barrel_plastic_a01)                                     | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["ibcTank_a02"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/ibcTank_a02)                                                                       | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["crate_plywood_b01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/crate_plywood_b01)                                                           | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["vehicle_forklift_orange_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/vehicle_forklift_orange_a01)                                       | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["palletJack_heavyDuty_a01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/palletJack_heavyDuty_a01)                                             | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["vehicleSupport_jack_stand_b01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/vehicleSupport_jack_stand_b01)                                   | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["pail_plastic_red_a02"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/pail_plastic_red_a02)                                                     | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |
| ["storage_tire_rack_b01"](https://huggingface.co/datasets/nvidia/simready-assets/tree/main/storage_tire_rack_b01)                                                   | [NVIDIA SimReady Assets](https://huggingface.co/datasets/nvidia/simready-assets) | CC BY 4.0 |

### Poly Haven props (baked by the same script into `simready-park.data.ts`)

The service park table and chairs, generator and jerrycans, the underpass wall lamps, the wooden power poles and the village
street furniture (benches, dustbins, utility cabinets, picnic tables, `simready-village.data.ts`): CC0 models from Poly Haven, coloured per face
from their own texture under the face, decimated and packed by `scripts/props/bake-simready.py` (the source files are not in
the repository). The forest-floor debris (stumps, logs, branches, roots, `simready-forest.data.ts`) keeps its own colour and
normal maps, resized into `engine/props/simready-forest.*.webp`. No credit is required.

| Model                                                                                                   | Author                             | Licence |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------- |
| [Outdoor Table Chair Set 01](https://polyhaven.com/a/outdoor_table_chair_set_01)                        | James Ray Cock                     | CC0     |
| [Portable Generator](https://polyhaven.com/a/portable_generator)                                        | James Ray Cock                     | CC0     |
| [Industrial Wall Lamp](https://polyhaven.com/a/industrial_wall_lamp)                                    | Kuutti Siitonen                    | CC0     |
| [Metal Jerrycan Green](https://polyhaven.com/a/metal_jerrycan_green)                                    | Ulan Cabanilla                     | CC0     |
| [Modular Electricity Poles](https://polyhaven.com/a/modular_electricity_poles) (pole and one cross arm) | James Ray Cock                     | CC0     |
| [Utility Box 01](https://polyhaven.com/a/utility_box_01)                                                | James Ray Cock                     | CC0     |
| [Utility Box 02](https://polyhaven.com/a/utility_box_02)                                                | James Ray Cock                     | CC0     |
| [Metal Trash Can](https://polyhaven.com/a/metal_trash_can) (the plain can)                              | GurJas Studios                     | CC0     |
| [Modular Street Seating](https://polyhaven.com/a/modular_street_seating) (one bench)                    | Stuart Attenborrow                 | CC0     |
| [Wooden Picnic Table](https://polyhaven.com/a/wooden_picnic_table)                                      | Ulan Cabanilla                     | CC0     |
| [Tree Stump 01](https://polyhaven.com/a/tree_stump_01)                                                  | Rob Tuytel                         | CC0     |
| [Tree Stump 02](https://polyhaven.com/a/tree_stump_02)                                                  | Rob Tuytel                         | CC0     |
| [Dead Tree Trunk](https://polyhaven.com/a/dead_tree_trunk)                                              | Rob Tuytel                         | CC0     |
| [Dead Tree Trunk 02](https://polyhaven.com/a/dead_tree_trunk_02)                                        | Jenelle van Heerden, Rico Cilliers | CC0     |
| [Dry Branches Medium 01](https://polyhaven.com/a/dry_branches_medium_01)                                | Rico Cilliers                      | CC0     |
| [Pine Roots](https://polyhaven.com/a/pine_roots)                                                        | Rob Tuytel                         | CC0     |

The car liveries, parts, physics, door plates and every other asset are original and generated in code.

## Road textures

| File (`src/games/rally/engine/asphalt/`)                                         | Source                                                                                                                                                                                                                    | Licence |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `road_tarmac.*.webp`, `road_tarmac_kerbed.*.webp`, `road_tarmac_junction.*.webp` | [Asphalt 04](https://polyhaven.com/a/asphalt_04) by Sergej Majboroda and Jenelle van Heerden (Poly Haven; colour, height and roughness maps resampled, with cracks and tyre marks painted on by `scripts/asphalt/gen.js`) | CC0     |

The other asphalt textures are painted procedurally by the same script. The scan itself is not committed (`sources/textures/`).

The Jackie's paving (`src/games/rally/engine/paving/nyc/`): CC0 textures from ambientCG, baked by
`scripts/asphalt/bake-ambientcg.py` (resampled, toned and combined; the maker's lettering removed from the round manhole cover):
Asphalt023L, Asphalt033, Road009B, Road009C, AsphaltDamageSet001, AsphaltDamageSet002, RoadLines007, ManholeCover007,
ManholeCover009, Concrete047A (its tile `sidewalk.webp` is the concrete of Petralica's yards too). The Macedonian maps' asphalt tiles (`engine/asphalt/ajvatovci/`, Petralica's too, `galichica/`, Vodno's
`road_tarmac_lines` / `_plain*`, `scripts/asphalt/bake.mjs`) and their road wear (`engine/paving/mk/`) use Asphalt023L,
AsphaltDamageSet001 and AsphaltDamageSet002 the same way, and Glasbach's road tiles (`engine/paving/glasbach/`,
`bake-ambientcg.py`) use Asphalt023L. No credit is required. The downloads are not committed (`sources/textures/ambientcg/`).

## Music

Not committed: the file stays local in `sources/music/` and is copied into the build.

| File (`sources/music/`)    | Source                                                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `darkside-rally-house.mp3` | "darkside - rally house" by kawaiiwork (https://pixabay.com/music/upbeat-darkside-rally-house-410400/), Pixabay Content License, credited in About |
| `sunset-house.mp3`         | "Sunset House" by Aurec (https://pixabay.com/music/electronic-sunset-house-598438/), Pixabay Content License, credited in About                    |

## Research references

Papers and articles read to tune the rally tyre types, tyre temperature, suspension and brake models; linked in the game's About screen and
`src/games/rally/PHYSICS.md`. Nothing from them is copied or bundled.

- https://pmc.ncbi.nlm.nih.gov/articles/PMC9459800/
- https://www.izzeracing.com/ewExternalFiles/Izze_Racing_White_Paper_Tire_Temperature.pdf
- https://arxiv.org/pdf/2602.22078
- https://press.pirelli.com/p-zero-ra-wrc-shows-reliability-on-wet-and-dry-asphalt/
- https://press.pirelli.com/scorpion-kx-soft-stars-on-opening-day-of-rally-finland/
- https://www.gamedeveloper.com/design/implementing-racing-games-an-intro-to-different-approaches-and-their-game-design-trade-offs
- https://www.gamedeveloper.com/programming/rendering-and-simulation-in-offroad-driving-game
- https://arxiv.org/abs/2605.05235
- https://www.brembo.com/en/motorsport/wrc
- https://www.skoda-motorsport.com/en/6-interesting-facts-about-fabia-r5-brakes-rally-technology/
- https://dba.com.au/wp-content/uploads/2022/10/Technical_Bulletin_DBA_MotorSport_Important_Information.pdf
- https://koreascience.or.kr/article/CFKO200111921184854.page
- https://en.wikipedia.org/wiki/Brake_fade
- https://www.counterman.com/drum-brakes-the-beat-goes-on/

## Trademarks and likenesses

Skoda, Fabia, BMW, M3, Ford, Fiesta, Subaru, Impreza, WRX, STI, Citroen, C4, Mitsubishi, Lancer Evolution, Zastava and other make or model names are trademarks of their owners and appear only to
identify the car that inspired a model. The liveries use no manufacturer, sponsor or series logos. Emergency vehicles
on the maps carry only generic lettering ("POLICE", "911", "112", "EMERGENCY", "FIRE DEPT", "AMBULANCE", "EMERGENCY MEDICAL SERVICE", a made-up unit number, the Star of Life) and no agency names, logos or badges; the two fire engine models carry none.
The signs on the Ajvatovci are approved to be used by owners.
