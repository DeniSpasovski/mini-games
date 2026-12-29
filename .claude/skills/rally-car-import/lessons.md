# Car import: notes by kind of model

Part of the `rally-car-import` skill ([SKILL.md](SKILL.md)). Read the section that matches the model.

- [Single-shell print STL](#single-shell-print-stl-worked-example-the-first-carsbimmer-m3-model)
- [Lamps on a print model](#lamps-on-a-print-model-worked-example-tail-in-part-materialsts)
- [GLB and part rules](#glb-and-part-rules): `near`, `region`, `uv`, `arch`, lamp sheets, part materials
- [GLB with a cockpit](#glb-with-a-cockpit-worked-example-carsfiesta): Sketchfab scale, rims, lamps, gaps, triangles
- [Big textured GLB](#big-textured-glb-worked-example-carspezetka): texture size, flat parts, borrowed cockpit

## Single-shell print STL (worked example: the first `cars/bimmer-m3/` model)

- **Axes must be a proper rotation** (`["x", "z", "-y"]` for a bed-pose print): a swap mirrors the mesh and inverts every normal (renders
  show the floor from the top). Scale from the wheelbase measured between the tyre contact patches.
- **Crease angle 12 deg** (not 25) when the panel gaps are engraved grooves (scan verdict "marginal"): every pane and panel becomes its
  own segment.
- **Borders on smooth panels are `region` outlines, never `box` / `inside` / seeds**: the outline clips straddling triangles exactly
  (clean edges); boxes take whole big skin triangles by their centre (ragged patches, spikes). `region.any: true` also cuts triangles
  an earlier segment pick labelled; cut pieces keep their label. Segment picks run BEFORE region cuts.
- **Pipes / bars fused into the body** (merged with the floor pan into one segment): a `segment-stl.py` `tube` pick per pipe
  (`path` read off exact z cross-sections, `radius` just over the pipe's, `over: ["trim"]`). Facing-filtered boxes trade pipe and
  skin triangles near the tips.
- **Underside boxes**: only for surfaces hidden from normal views; a face visible from behind (bumper ledges, slanted lower faces)
  stays livery. A `"|x|"` facing takes both sides' outward skin too - for inward faces use one `mirror: false` pick per side.
- **After each rebuild, re-open every camera link the user sent this session**: per-triangle fixes often regress an earlier view.
- **Modelled wheels**: label them with a `region` circle as a material listed in `parts.drop` (exact opening, no saw teeth on arch lips);
  keep underbody / axle `inside` boxes out of the wheel area; add `wheels.liner` (+ `floorY`) so the wells are not see-through, and make
  the car's atlas black + `matteRect` at the matte texel the liner uses.
- **Gaps in the source mesh** (glass that stops short under the wipers): `parts.fills` patches.
- **A part to rebuild** (a grille whose thin bars look weak): drop the source shapes with a `region` rule -> `logo`, build the new bars / badge from `parts.solids` (convex prisms in a tilted frame, optional bevel; worked example `cars/citroen-c4/`).
- **Textured lamps** (`'corner'` wrap): draw the lamp in `part-materials.ts` (`tailC4Maps`: stripes, dot matrix, ribs, reverse lens) and map the lamp's `Phares` rule to it.
- **Dark wedges on sills, winglets and handles** are slightly downward faces on the bottom chart: `atlas.undersides: "skin"` gives them the paint of the panel they belong to (floor faces stay on the bottom chart).
- **Recess walls in a bumper** take the side charts' flank colour: `atlas.chartBoxes` `{ chart: 'rear', any: true }` puts every face in the box on the rear chart.
- **An open slot / tunnel in the body** (the GT2's fender slot beside each tail lamp, `cars/bimmer-gt2/`): close it with a `parts.solids`
  wall (`chart` + `at` = one flat livery colour; without `chart` a solid has no atlas UVs), paint the slot's own inner faces one colour
  with `atlas.flatBoxes` (`maxNx` keeps the outer skin's livery), and add `atlas.backBoxes` (reversed copies) where its skin is seen from
  inside and culled. Put all three in the `recess` material (add it to `parts.materials`; boxes take `material`): the livery in shadow
  (`CarModel.recessMaterial`), since the lighting has no ambient occlusion and the plain livery lights a tunnel like the outer skin.
- **Look from below** (hide the viewer's ground plane; a z-buffer of the GLB from below finds faces looking up = holes).
- **Livery edges from geometry**: a top-down curvature map (d2y/dx2 of the highest-surface heightmap) shows crests (convex) and seams
  (grooves) - read their x per 5 cm of z and use them as the shape outline (`cars/bimmer-m3/livery.ts` hood).
- **Ride height vs hull**: the lowest believable stance is set by the stages (a test-map dip needed ~9 cm of hull clearance) and by
  `hull-fit.test.ts` (hull at most 3 cm above the real underside) - do not lower the body below that; the wheel-to-arch gap is then
  a wheel-size question (`wheelRadius`, tyre sizes).
- A new tyre fitment changes the car's character: `car-setup.test.ts` ("Bimmer wins on tarmac") needed `front.grip` 1.06 once 300-wide
  race tyres were replaced by street 245s.

## Lamps on a print model (worked example: `TAIL` in `part-materials.ts`)

- **Trace lamp edges on the SOURCE STL, not the GLB** (the GLB is simplified, its groove walls are patchy): rasterise the outermost
  surface per 1 mm cell in the view (exact per-triangle barycentric fill - point sampling leaves holes that read as fake grooves),
  high-pass it (minus a gaussian, sigma ~6 cells), take the weighted centre of the dip per row / column, fit a smooth curve,
  and draw the result over the depth image BEFORE writing picks. The lamp ends on the groove's lamp-side wall.
- **A dark seal in the groove** = its own part material (`seal`), the groove centre +- half its width, picked AFTER the lamp
  picks. Ends must meet the next dark line (top rim, divider) or they read as "not connected".
- **A region's `depth` decides what it can take**: a side-view lamp outline with depth from |x| 0.55 grabbed the rear face above a
  lower neighbouring piece (a red wedge). Start each pick's depth at the piece boundary.
- **Every outline vertex and every crossing of a dense source mesh is a kept border**: a 100-vertex seal on the groove took 3k
  triangles from glass / lamps under the fixed `targetTriangles`. Resample outlines to ~1 cm (check the chord error), raise the
  budget, and compare the per-part counts in the converter's `output:` line before / after.
- **`corner`-wrap UVs** (u = |x| - |z|, v = y, fitted 0..1 to the part's extreme vertices): moving any outline end rescales the
  texture - re-measure the `end` table / constants from the GLB after a rebuild. A mesh edge at constant |x| is a SLANTED line in
  u (the lamp face leans): measure u per v and draw dividers along it. u / v texture px are not square: size round things in
  metres via px-per-metre (`PXU` / `PXV`) or they come out as tall ovals.
- **Lamp light layers** (one emissive map scaled idle -> brake): tail-light parts full in it, brake-only areas ~20 % (the map is
  sRGB: `#78` is ~19 % linear; brighter washes red to salmon); `reverseGlow` = the reversing section only; indicators never lit.
- **Graphics that wrap a corner look flat** without depth: keep LED rings etc. on the faces that look at the viewer (mean normal
  per u band from the GLB).

## GLB and part rules

- **`near` rule** in `glb-to-parts-stl.py` (`gltf.parts`): `{"mat": "Car_body", "near": {"mat": "mat_25", "z": [..], "d": 0.05}, "material": "trim"}`
  = body triangles whose centre is within `d` of another source material (black screen borders / A-pillars of a GLB car). Centre based:
  big triangles crossing the line leave small spikes.
- **`region` rule** in `glb-to-parts-stl.py` (`gltf.parts`): `{"mat": "Car_body", "region": {"view": "front", "poly": [[x, y], ...], "depth": [zmin, zmax], "mirror": true}, "material": "trim"}`
  = exact outline cut (model coordinates, convex polygon): triangles are clipped along the outline, no saw teeth (bumper intakes).
- **`uv` rule** in `glb-to-parts-stl.py` (`gltf.parts`): `{"mat": "Car_body", "uv": [u0, u1, v0, v1], "x": [0.28, 1], "material": "<lamp part>"}` = triangles whose
  TEXCOORD_0 centroid lies in that texture rectangle (v down). For models that paint lamps into the body texture: each lamp is its own UV island, so
  this is exact, and the lamp's art can be cut out of the texture rectangle into a lamp sheet (check orientation: correlate UV u / v with
  |x|-|z| / y of the triangles; the `corner` wrap fits the part bbox, u from the centre outwards, v top down). Needs to come before any `region` of the same primitive.
- **Modelled lamps with their own (photo) texture**: send each lamp node to a `corner`-wrap lamp part, list both sides'
  nodes in `lampSheet` (`model.source.json`) and run `bake-lamp-sheet.py <model.source.json>`: it paints the source triangles into the wrap
  space (lens over housing) and prints the sheet rectangles for a `part-materials.ts` table. The sheet has three rows:
  base colour, emissive, normal map. A low-poly lamp gets its depth from those two maps - use them, or it reads flat. For real 3D
  round lamps, `gltf.lampCups` (`glb-to-parts-stl.py`) builds reflector cups + bulbs behind the shell and the lens material gets
  see-through windows over them.
- **Modelled lamps without textures** (plain emissive shells, `cars/bimmer-gt2/`): send them to the stock `lenscover` / `headled` / `amber` /
  `brakecover` / `tailled` parts. A shell with no housing behind it shows the ground through the lens: add a `parts.solids` prism
  (`lamphousing`) just behind it.
- **Tilted model** (modelled at an angle to the axes): `glb-orient.py <in.glb> <out.glb> --heading <deg> [--shift x,y,z] [--scale k]` turns the scene
  about y (heading = atan2(dx, dz) of the front / rear wheel centres) and centres it, so the `gltf.parts` boxes use the car's own axes;
  `--scale 100` for an FBX export in centimetres (worked example `cars/subie-22b/`).
- **`adjacent` pick** in `segment-stl.py`: small segments touching an earlier-picked material; and for frames that are NOT own segments
  (smooth skins) use a `region` with the glass outline (shapely union of the glass triangles in the view) + `grow`.
- More `gltf.parts` options: `facing` (normal component ranges, `"|x|": [0, 0.6]`) on a rule or inside `near`
  (sample only the windscreen / rear screen when the side windows share the glass material - otherwise the body round the side
  windows turns black); `whole: true` (the x / y / z box must contain the whole connected island: wing, scoop, mirror glass, a
  rear-screen frame welded into the body primitive, without nibbling the panel next to it); `islandTris: [min, max]` (islands of
  that size, e.g. the A-pillar end of a roof-rail island). Find islands first: weld + union-find over one material, print bbox /
  size / mean normal, render them in random colours - then write the boxes.
- **`arch` rule** (`{"arch": {"axles": [z, ...], "y": hub y, "r": [0.28, 0.5], "toward": 0.3, "|x|": [0.45, 1], "dy": -0.25}, "material": "trim"}`,
  source coordinates): body triangles round each hub whose normal points at it = wheel-arch liners and inner flare faces modelled
  into the body primitive, so the arches are black, not painted (worked example `cars/subie-22b/`).
- **A model's own springs / dampers**: keep them (node rules; `node` takes a list) instead of dropping the whole wheel material - an
  empty wheel well reads as missing suspension. If the physics track is narrower than the model's, `move: [dx, 0, 0]` (source units,
  per side) puts each corner on the game's hub. With none in the model, set `model.cornerSuspension` (`cars/subie-22b/`).
- **Roll cage** in the same primitive as seats / door cards: the `tube` rule (`{"tube": {"r": [0.012, 0.024], "score": 0.15,
"length": 0.3}, "material": "cage"}`) picks whole tube-shaped islands; send steering column / gear rod to `interior` with
  earlier `whole` boxes, flat gusset plates to `cage` by box. `cage` = light grey part material (worked example `cars/skoda-rally/`).
- `parts.maxTriangles` (`stl-to-glb.mjs`): `{"interior": 24000}` pre-simplifies one part on its own before the global budget; raise
  `targetTriangles` by the same amount, or the body loses detail. At 6k the Fabia's seats, dash and wheel became shards.
- `parts.exact` (`stl-to-glb.mjs`): `["headbulb", "headchrome"]` keeps small modelled parts triangle for triangle (the global pass
  thins a lamp lens unevenly, which shows as dents; worked example `cars/norma-m20-fc/`).
- **See-through glass**: set `model.glass` (tint + opacity) on a car whose model has a cockpit; without it the `glass` part is
  opaque (right for a model with an empty shell).
- **Every material name in `parts.materials` must exist in `part-materials.ts`** (or be the body): an unknown name silently gets the
  LIVERY material - the Fabia's whole cockpit was painted that way (`interior` was missing; its lining showed as a white ring round
  the rear screen). Raycast the pixel in the viewer and read the hit mesh's material name before blaming a box rule.
- New shared part names `chrome`, `amber`, `lenscover` (smoked see-through cover, 45 % opaque) in `part-materials.ts`: a modelled lamp keeps its
  bowls (`chrome`), indicator (`amber`) and gets a clear cover instead of a textured wrap.

## GLB with a cockpit (worked example `cars/fiesta/`)

- **Sketchfab FBX exports can carry a 0.01 root node scale on a model already in metres** (everything lists as 4 cm long): fix the node
  with `glb-set-root-scale.py <in> <out> <node> 100` before writing `gltf` boxes, so rules read in metres.
- **The GLB's `asset.extras` holds author / licence / source** (Sketchfab): read it first, then still quote the page's text in DETAILS.
- **A model's wheel can sit low in its body** (hub y 0.2 for a 0.32 m tyre): `offset` y lifts the body until the hubs are at the
  physics tyre radius; the car's floor clearance is then what the real car has.
- **Own rim, centred**: `glb-rim-extract.py` takes the tyre's centroid as the hub and its smallest principal axis as the axle,
  de-cambers the wheel and centres the rim's lip-to-lip span on the tyre's mid-plane (`wheel-stl-to-glb.mjs --keep --barrel <tyre bore>`
  flushes the tyre stub to the lip, so any offset there shows as an off-centre rim). Check with `wheels=1&wcam=FL&body=0`.
  Rim and tyre in ONE primitive: `--wheel <node-prefix>` splits it by islands (outer islands = tyre).
- **A modelled cockpit** (seats, dash, cage) is `interior` (+ `parts.maxTriangles`) under `model.glass` (tint + opacity): it shows through
  the windows. A model without one is an empty shell - do not promise an interior; `rawview`-style cut views tell (half the car, view from the cut).
- **Lamps whose look is their texture** (reflectors, bulbs, lens ribs painted into one lamp sheet, `cars/lancer-evo-6/`): the STL route
  has no UVs and turns them into flat colour. Drop those primitives in `gltf.drop`, list them in `srcParts` and run
  `python3 -I scripts/car-model/glb-src-parts.py <model.source.json> <source.glb>` after every `stl-to-glb.mjs`: it appends them with
  their own UVs as `src:lamp:<png>` / `src:tail:<png>` primitives and writes the sheet next to the GLB (`srcPart` in
  `part-materials.ts`: the sheet's bright pixels glow; `tail` = brake lamp, red pixels for the brake, neutral white for reversing;
  `src:tail:<png>:<x>,<y>` limits the reversing glow to the lens around that sheet pixel, so clear ribbed trim behind a red cover stays dark, `cars/subie-wrx-sti/`); `src:reverse:<png>` = a reversing lamp behind red glass, lit white through it (`cars/audi-rs6/`).
  Modelled reflector bowls with a plain sheet: `src:lamp:<png>:mirror` (polished metal), then `bake-lamp-ao.py` (`lampAo` block) shades
  the inside of the bowls into the sheet, or they wash out (`cars/citroen-c4/`).
  `src:int:<png>` keeps a cockpit part's own texture (seat fabric; matt, double-sided, back faces dark). Check each sheet for logos
  before shipping it (a dash sheet with wordmarks stays out), and credit it like the GLB. Seats that are one open sheet (no back
  panel: look at them from the rear seats) get a closed back from `srcParts.shells` (dark hull, `cars/lancer-evo-6/`).
  A tail lamp with its red painted on the dish looks like a sticker, lit or not. If the model has a dish and a cover, `tailLamp`
  (`glb-tail-lamp.py`) builds the lamp's inner parts between them (frame, faceted bowls, bulbs) and makes the cover
  the red filter (Citroen C4). Get a photo of the lamp and of its inside first.
  A badge shape in the grille: `gltf.points` moves the corners back into line.
- **Panel gaps** only where the user asks for them: `glb-cut-gaps.mjs` (`shutLines` block, the last step on the GLB) splits the body along
  seams traced from photos of the real car. What makes a gap look split instead of drawn on: rounded edges that catch the light, a slot
  that darkens with depth, and grey, not black, on light paint (`CarModel.recessMaterial`). Check every line end up close, both sides,
  white and race paint (`cars/citroen-c4/`). Run `park-lods.mjs` just before the cut: it cannot simplify a cut body.
- **A grille with its own repeating texture** (honeycomb): keep it, not the generic `mesh` - drop it in `gltf.drop`, list it in
  `srcParts.parts` as `src:tile:<colour>.png:<normal>.png` and the material in `srcParts.textures` with `out` + `normalOut`
  (`cars/audi-rs6/`).
- **Simplifying dents panels**: when the car shows wavy flanks or torn edges, compare a build with a huge `targetTriangles`
  first; keep the painted and glazed parts with `parts.exact` and let the trim and cockpit take the budget (`cars/audi-rs6/`).
- **Too many triangles?** `glb-drop-hidden.py <model.source.json>` as the last step removes the ones no outside view reaches, with no
  visible change (RS6: 121k to 111k). Do that before thinning a cockpit: a tighter cap tore the steering wheel and rear shelf there.
- **Gaps modelled as separate panels** (bright hairlines between doors): on a smooth road car leave them in the paint; dark
  lines looked drawn on (`cars/audi-rs6/`).
- **Holes where the source is double-sided**: Sketchfab exports mark materials `doubleSided`; our part materials are single-sided,
  so a cockpit / cowl shell seen from behind shows the ground through it. Name the part `<part>:2s` (`trim:2s`, `interior:2s`)
  in `parts.materials` / the rules: `partMaterial` draws it double-sided.
- **Grille openings with no own island** are `region` cuts (front view, convex outline, `depth` behind the bumper face) on the body material;
  grille bars / badge islands are `whole` + `islandTris` boxes. Badges go to `logo` (dropped).

## Big textured GLB (worked example `cars/pezetka/`)

- **A big textured GLB shrinks by itself**: the STL route drops every texture (flat paint at runtime), so only what `srcParts` keeps ships.
  `srcParts.textures[].size` (e.g. 512) shrinks a kept sheet to that many px and 256 colours (the game draws sheets at 512 anyway):
  27 MB -> body 3.5 MB + rim 0.3 MB + two sheets of 0.2 / 0.1 MB.
- **Textured but flat-coloured parts**: a bumper with its own weathered base colour = `src:int:<file>` (matt sheet); a headlamp whose
  reflector art is the sheet = `src:lamp:<file>`; indicator lenses (`amber`), the reflector behind a tail lens (`lampcup`) and the moulded tail lens (`amberweave` /
  `tailweave`: a flat-coloured source lens gets the faceted lens texture the game draws) are stock parts. A cockpit that reads as one
  black mass through the glass: `interiorgrey` instead of `interior`. A cheap-looking suspension in an open underbody: `cornerSuspension.inboard: false` (upright + coil-over only). A tail lamp that is one primitive with an amber top and a red bottom is split by a `y` box rule.
- **Rippled panels** (a dense hand-modelled mesh whose own normals were smoothed by the artist): computing normals from the geometry
  shows waves on bonnets and aprons. `normalSmooth: { "iterations": 8, "creaseDeg": 25 }` in `model.source.json` relaxes the face
  normals before the vertex normals are built (`stl-to-glb.mjs`); keep the triangle budget near the source's count (~100k) so the
  surface itself is not simplified.
- **A body model with no real cockpit** (a flat lid at sill height with seat backs poking through): take the interior from a
  second model of the same car with `srcParts.from` (`glb-src-parts.py`: its own `source`, `yawDeg`, per-axis `scale`, `offset`,
  textures and parts). Line the two up on the wheel centres, then fit the dash under your windscreen and the floor on yours
  (here x 0.95, y 0.91), drop the old cockpit by box rules and close one-sided doors from inside (`parts.fills`, `trim:2s`).
  Check for holes with rays from seat positions, not only screenshots: a back-facing body triangle is a window to the road.
- **A car too slow for the 100 km/h tests** (23 hp): `vehicle.test.ts` `BANDS` take `target` / `limit` (0-90 km/h in 40 s here), and
  `car-setup.test.ts` / `water-physics.test.ts` have a 126p exception. Vintage car = `physics.noAbs` + `noTractionControl`.
