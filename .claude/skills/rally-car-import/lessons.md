# Car import: notes by kind of model

Part of the `rally-car-import` skill ([SKILL.md](SKILL.md)). Read the section that matches the model. Rules go in
`model.source.json`. The syntax of every rule is in the script that reads it (`scripts/car-model/`: the header, or the comment
where `stl-to-glb.mjs` reads the option) and in the cars named here.

- [Single-shell print STL](#single-shell-print-stl)
- [Lamps on a print model](#lamps-on-a-print-model)
- [GLB and part rules](#glb-and-part-rules): which rule picks what, tilted models, materials, triangle budget
- [GLB lamps](#glb-lamps): textured, untextured, painted into the body
- [GLB with a cockpit](#glb-with-a-cockpit): scale, wheels, interior, gaps, holes, too many triangles
- [Big textured GLB](#big-textured-glb): texture size, borrowed cockpit, rippled panels, slow cars

After every rebuild, reopen each camera link the user sent: a fix in one place often breaks an earlier view.

## Single-shell print STL

**Orient and segment**

- Axes must be a proper rotation (`["x", "z", "-y"]` for a bed-pose print). A swap mirrors the mesh and turns every normal inside out.
- Scale from the wheelbase between the tyre contact patches.
- Crease angle 12 deg, not 25, when the panel gaps are engraved grooves (scan verdict "marginal").

**Pick parts**

- Render `segment-stl.py ... --preview seg --by segment` (about 400 px/m) and read seeds off the grid: `["front", x, y]`, `["left", z, y]`,
  `["top", z, x]`. The first pick wins, and the script says when a seed lands on another pick. Thin strips need `--grid 0.02 --scale 2600 --crop a0,a1,b0,b1`.
- Clusters (grille, fins) use `inside` boxes. `maxArea` stops a missed seed from swallowing a door. Where the two sides are creased
  differently, use `mirror: false` with seeds per side.
- Arch lips: the `hub` rule, with `maxY` just above the arch, or body-line steps above it turn black.
- Borders on smooth panels are `region` outlines, which clip triangles exactly. `box` / `inside` / seeds take whole triangles and
  leave ragged edges. Segment picks run before region cuts; `region.any: true` also cuts already labelled triangles.
- Pipes and bars fused into the body: one `tube` pick each (`path` from exact z cross-sections, `radius` just over the pipe's, `over: ["trim"]`).
- Underside boxes only where nobody looks; a face visible from behind keeps the livery. A `"|x|"` facing also takes the outer
  skin, so inward faces need one `mirror: false` pick per side.
- Modelled wheels: a `region` circle in a material listed in `parts.drop`, no underbody boxes near them, then `wheels.liner`
  (+ `floorY`) and a black atlas with `matteRect` at the liner's matte texel, or the wells are see-through.

**Repair and rebuild**

| Problem                                       | Fix                                                                                                                                                                                                                                           |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gap in the source mesh                        | `parts.fills` patch                                                                                                                                                                                                                           |
| Weak part (thin grille bars)                  | drop it with a `region` to `logo`, rebuild with `parts.solids` (`cars/citroen-c4/`)                                                                                                                                                           |
| Dark wedges on sills, winglets, handles       | `atlas.undersides: "skin"`                                                                                                                                                                                                                    |
| Recess walls in a bumper wear the flank paint | `atlas.chartBoxes` `{ chart: 'rear', any: true }`                                                                                                                                                                                             |
| Open slot or tunnel in the body               | `parts.solids` wall (`chart` + `at`, or it has no atlas UVs), `atlas.flatBoxes` for the inner faces (`maxNx` spares the outer skin), `atlas.backBoxes` where its back shows; all three in `recess`, the livery in shadow (`cars/bimmer-gt2/`) |
| Holes seen from below                         | hide the viewer's ground and look up, or `view-glb.py --views bottom`                                                                                                                                                                         |

- Livery edges can follow the body: a top-down curvature map shows crests and seams, read their x along z (hood in `cars/bimmer-m3/livery.ts`).
- The stages and `hull-fit.test.ts` (hull at most 3 cm above the real underside) set the lowest ride height. Close a big
  wheel-to-arch gap with the wheel size, not by lowering the body.
- New tyre sizes change the car's character: rerun `car-setup.test.ts` and adjust grip there.

## Lamps on a print model

Worked example: `TAIL` in `part-materials.ts`.

- **Trace lamp edges on the source STL, not the GLB** (simplified, patchy groove walls). Rasterise the outermost surface at 1 mm by
  filling triangles, high-pass it, follow the groove's centre, and draw the curve over the depth image before writing picks. The
  lamp ends at the groove's lamp-side wall.
- A dark seal in the groove is its own part (`seal`), picked after the lamps. Its ends must meet the next dark line.
- Start a region's `depth` at the piece's boundary, or it also takes the face behind.
- Resample outlines to about 1 cm: every outline vertex becomes a kept border and eats the triangle budget. Compare the per-part
  counts in the converter's `output:` line before and after.
- `corner` wrap (u = |x| - |z|, v = y, fitted 0..1 to the part): moving an outline end rescales the texture, so measure the `end`
  constants again from the GLB. Lines at constant |x| are slanted in u. Size round things in metres (`PXU` / `PXV`), or they come out oval.
- One emissive map is scaled from idle to brake: tail parts full, brake-only areas about 20 % (`#78` in sRGB; brighter turns
  salmon), `reverseGlow` = the reversing section only, indicators never lit.
- A domed glass over each bowl: `parts.flatten` makes one smooth cover through the lamp's outline.
- Keep LED rings and other graphics on the faces that look at the viewer: wrapped round a corner they look flat.

## GLB and part rules

Rules in `gltf.parts` (`glb-to-parts-stl.py`), first match wins. Find the islands first (weld, group, print bbox and size,
render in random colours), then write the boxes.

| Rule                        | Takes                                                                  | Use for                                                                                                                  |
| --------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `region`                    | triangles clipped along a convex outline in a view, within `depth`     | clean borders: bumper intakes, grille openings (`depth` behind the bumper face)                                          |
| `near`                      | body triangles within `d` of another material                          | black screen borders, A-pillars; leaves small spikes                                                                     |
| `uv`                        | triangles whose texture position is in a rectangle (v down)            | lamps painted into the body texture; put it before any `region` of that primitive                                        |
| `arch`                      | triangles round a hub that face it (source units)                      | wheel-arch liners and inner flares, so they are not painted (`cars/fiesta/`)                                             |
| `tube`                      | whole tube-shaped islands by radius, `score`, `length`                 | roll cage to `cage`; first send the steering column and gear rod to `interior` with `whole` boxes (`cars/skoda-rally/`)  |
| `texture`                   | body triangles whose texture is dark and grey, split along that border | rubbers, vents and carbon painted into the body texture (`cars/bimmer-gt2/`)                                             |
| `facing`                    | a range of normal components, on a rule or inside `near`               | only the windscreen and rear screen, when the side windows share their glass                                             |
| `whole: true`               | islands that lie fully inside the box                                  | wing, scoop, mirror glass, badges, without nibbling the panel next to it                                                 |
| `islandTris: [min, max]`    | islands of that size                                                   | one piece among many, such as grille bars                                                                                |
| `adjacent` (segment-stl.py) | small segments that touch an earlier pick                              | window frames; on a smooth skin use a `region` with the glass outline + `grow` instead                                   |
| `move: [dx, 0, 0]`          | shifts a node, per side (source units)                                 | the model's own springs and dampers on the game's narrower track; keep them, an empty well looks broken (`cars/fiesta/`) |

- **Tilted or centimetre model**: `glb-orient.py <in> <out> --heading <deg> [--shift x,y,z] [--scale 100]` first, so the boxes use the
  car's own axes. `region` borders are in the coordinates after the offset: change the offset and they move too.
- **No suspension in the model**: `model.cornerSuspension`.
- **Every name in `parts.materials` must exist in `part-materials.ts`.** An unknown one silently gets the livery. When a part has the wrong
  colour, raycast the pixel in the viewer and read the mesh's material name before blaming a rule.
- **Openings that look through to nothing** (ducts, lip slots, wheel wells that are one tunnel, a bumper open from below): `parts.fills` with mesh
  at the back of a duct, a radiator behind the grille, inner walls in the wells, an undertray.
- **Fill plates are one-sided**: a mirrored plate needs its points in reverse order, or it is never drawn. Cast a ray through the hole: it
  names the part and the side it hits.
- **A new part material** goes in `part-materials.ts`, in `NO_UV` (`glb-meshopt.mjs`) if it is a plain colour, and in `NO_SHADOW_PARTS`
  (`car-model.ts`) if it sits inside the car or is a lens.
- **Calipers inside a big black primitive** that also holds the liners: look into the empty arches of the converted GLB, then a rule with
  `whole` + `islandTris` to a dropped material.
- **Badges** go to `logo` (dropped). One badge can be three things: a chrome piece, painted geometry under it and an outline moulded into the
  grille frame, and it can sit in an unrelated material (underbody). Look at the spot on white paint after the drop; the rest goes with a `whole` box or a `region`.
- **A part exported beside the car** (a loose bonnet): `move` on its rules. A `region` cut ignores `move`, so pick with boxes there.
- **Lumpy body panels**: count triangles per part; hidden trim can take twice the body's share. Cap trim and interior in `parts.maxTriangles`.
  Compare the body's count after every material change: an uncapped material takes from it.
- **Thin dark seals** vanish when their `trim` is capped: give them their own `gap` part and list it in `parts.exact`.
- **Crumpled highlights on a smooth bumper**: the triangle target is too low. Compare with the source before thinning.
- **Paint inside a front opening**: cut along its outer edge and put a `meshdark` plate behind the hole.
- **Triangle budget** (`stl-to-glb.mjs`): `parts.maxTriangles` (`{"interior": 24000}`) thins one part on its own; raise `targetTriangles`
  by the same amount, or the body pays. `parts.exact` keeps small modelled parts untouched, since thinning dents lamp lenses.
- **Hairline dark marks or streaks on smooth panels**, seen close up and clean in an exact build: the simplifier made needle triangles. Thin in
  cubes, `parts.blocks: { "size": 0.4, "error": 0.0001 }` (`cars/audi-quatro-gto/`), then rerun `hull-fit.test.ts`: the underside can move a millimetre.
- **A cap for one small piece** (wipers, a honeycomb): give it a label of its own, cap it in `parts.maxTriangles` and join it back with
  `parts.mergeInto`, so it costs no draw.
- **A body crease the source lacks**: `glb-crease.py` with a `crease` block (`cars/lancer-evo-6/`). Move the rubber and the door jamb with it, and
  run it to the wheel arch.
- **Dented panels or torn edges**: compare with a build at a huge `targetTriangles`; if it is clean, put the painted and glazed parts in
  `parts.exact` and let trim and cockpit take the cut (`cars/audi-rs6/`).

## GLB lamps

Get a photo of the lamp, and of its inside, first. If the source has textured lamps, keep them (`srcParts`): bowls built by hand under a clear
lens read as dark boxes. An amber indicator that turns into black speckle at night goes in `gltf.headDark`.

| The model's lamp                                     | Do                                                                                                                                                                                     |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Own nodes with a photo texture                       | `corner`-wrap part, both sides' nodes in `lampSheet`, then `bake-lamp-sheet.py` (colour, emissive and normal rows: use all three, or it reads flat)                                    |
| Look is all in the texture (reflectors, bulbs, ribs) | `gltf.drop` + `srcParts`, then `glb-src-parts.py` after every `stl-to-glb.mjs`: keeps the source UVs and sheet, names below (`cars/skoda-rally/`)                                      |
| Painted into the body texture                        | `uv` rule per lamp, its art cut into a lamp sheet (check the orientation: `corner` u runs from the car's centre outwards, v down)                                                      |
| Plain shells, no texture                             | stock parts `lenscover`, `headled`, `amber`, `brakecover`, `tailled`; with no housing behind, a `parts.solids` prism (`lamphousing`), or the ground shows through (`cars/bimmer-gt2/`) |
| Modelled bowls                                       | keep them: `chrome` bowls, `amber` indicator, `lenscover` in front; a flat lamp gets real cups and bulbs from `gltf.lampCups`                                                          |
| Tail lamp with its red painted on the dish           | `tailLamp` (`glb-tail-lamp.py`): frame, bowls and bulbs between dish and cover, the cover becomes the red filter (`cars/citroen-c4/`)                                                  |
| Photo on solid glass over a backwards reflector      | `headlamps` (`glb-headlamps.py`): turns the bowl and bulb round, gives the lens sheet an alpha channel; then `gltf.headBowls`, `headBulbs`, `headScatter` (`cars/porsche-911-930/`)    |
| Amber top and red bottom in one primitive            | split with a `y` box rule; a slanted border needs a clean cut (`region`), whole triangles leave a saw edge                                                                             |

- Judge a lamp beside a photo of the real one, on a red and a white livery: the same lens looks grey on red paint. Chrome behind a red
  cover turns it pink: `lamphousing` behind red, chrome only behind the clear reversing lens.
- Clear cover over a red tail lamp: `tailgloss` (reflections only), not `lensclear`, which whitens the red; `redhousing` round the lenses,
  `tailled` for the lenses.
- A clear head lamp cover has to be seen: `lensclear` shows only 12 % of its reflection (normal blending multiplies it by the opacity).
  Draw the glass as reflections only (black, additive), like `tailgloss`, on the outermost shell alone: on inner lenses too, it washes the lamp out.
  `lampflutes` is that glass with upright flutes, for nineties lamps.
- No usable lamp insides in the source: model them (`scripts/car-model/subie-22b/lamps.py`; materials `headbowl`, `fogbowl`, `tailbowl`,
  `brakebowl`): seal, glass edge, wall, dish, bulb, with the shade in the vertex colours. Run it after `cabin.mjs`, which drops those colours.
  Keep the bowl's glow low, or the lamp is a white sheet at night.
  Such parts lie on even grids and can be a third of the car's triangles: `glb-thin-parts.mjs <car.glb> headbowl=0.3 ...` (error in mm) once
  after the lamp script, before `park-lods.mjs`.
- Red, amber and clear glass in one part: `lampfilter` (colour per vertex, ribs drawn as darker grooves; `scripts/car-model/lancer-evo-6/lamps.py`).
- Grille mesh seen close up: `wiremesh` (round wires), since `mesh` is a flat pattern.
- Dark teeth at a lamp's corner: leftover wall faces in the dark part; split them off with rules on facing.
- Two lamps side by side (wing and boot lid): flush in depth as well as level, or they look out of line from every angle but straight behind.
  Fit the second lens to the first one's glass.
- Before sending a lamp: put the render beside a photo from the same angle, lights off and lit. It shows which part really lights (often only
  half of the red), whether there are lines between the rooms, and which market's lamp the photo has (all red, or red and clear).
- Red glass spreads the light: dark red with one soft bright spot. Keep a lamp's inside under the lens's rolled edge, or a grey line shows round it.
- After adding lamp parts: new lamp materials go into `LAMPS` in `side-profile.mjs`, and look at the parked copy (`park-lods.mjs`) front and back,
  since it gives a whole part one colour (red head lamps on one car).
- Red tail lamp from the model's own parts: bowl `redhousing`, round lens `tailled`, `tailred` over the red part, whole cover `tailgloss`. Trim the
  red layer to the lamp's opening, or it tints the surround and the paint. A chrome bowl behind it looks lit by day.
- Flat lamp bowls: `clearribs` behind clear glass, `reverseribs` for reversing, `runningribs` behind a red cover. Ribs bend on a curved bowl
  because part UVs pick their axis per triangle: `parts.wrap: { "<material>": [a, b] }` keeps them straight (`cars/citroen-saxo/`).
- A tail lamp needs depth: chambers with a dish and a bulb behind see-through glass (`glb-tail-lamp.py`), not a colour painted on one lens.
- Lamp without its dark mask: the frame round the bowls was mapped to chrome. Frame `gloss`, only the bowl `headchrome`. Red bowls of a tail
  lamp: `tailred` over them, since `redcover` turns pink and disappears on a red car.
- Modelled reversing lens: `reverselamp` (bright white with a glow), or wrap its own material in `reversing()` (`part-materials.ts`).

`srcParts` names (`srcPart` in `part-materials.ts`):

- `src:lamp:<png>`: head lamp, bright pixels glow. Add `:mirror` for modelled bowls with a plain sheet, then run `bake-lamp-ao.py` (`lampAo`), or they wash out.
- `src:tail:<png>`: brake lamp, red pixels brake, neutral white reverses. `:<x>,<y>` limits the reversing glow to that lens (`cars/subie-wrx-sti/`).
- `src:reverse:<png>`: reversing lamp behind red glass (`cars/audi-rs6/`).
- `src:int:<png>`: matt, double-sided: seat fabric, a weathered bumper.
- `src:tile:<colour>.png:<normal>.png`: a repeating grille texture; list the material in `srcParts.textures` with `out` + `normalOut` (`cars/audi-rs6/`).

Brake light weak by day with the lit strip under red glass: map the glass to `brakecover`, not `redcover`.

Bulbs and bowls face straight ahead or straight back, never along a leaning cover: look from directly in front and behind.

Check every sheet for logos before it ships, and credit it like the GLB.

## GLB with a cockpit

Worked example: `cars/fiesta/`.

- **Read `asset.extras` first** (author, licence, source), and still quote the page's text in DETAILS.
- **Everything lists as 4 cm long**: a 0.01 root node scale. Fix it with `glb-set-root-scale.py <in> <out> <node> 100` before writing boxes.
- **Wheels low in the body**: raise the body with `offset` y until the hubs sit at the physics tyre radius.
- **Own rim**: `glb-rim-extract.py` removes camber and centres it on the tyre (`--wheel <node-prefix>` when rim and tyre are one
  primitive), then `wheel-stl-to-glb.mjs --keep --barrel <tyre bore>`. Check with `wheels=1&wcam=FL&body=0`.
- **Interior**: `interior` + `parts.maxTriangles`, and `model.glass` (tint + opacity), or the windows stay opaque. A model without a
  cockpit is an empty shell, right for opaque glass: look inside before promising one. Reads as one black mass: `interiorgrey`.
- **Holes where the source is double-sided**: name the part `<part>:2s` (`trim:2s`, `interior:2s`); exhaust pipes too. Bonnet vents need a plate
  under them, or the springs show.
- **Bent badge outline in the grille**: `gltf.points` moves the corners back into line (source coordinates + `offset`). Cut away only what hangs
  in the opening; a new bar from `parts.solids` looks stuck on.
- **Panel gaps only where the user asks.** On a smooth road car leave modelled hairlines in the paint; dark lines look drawn on.
  `glb-cut-gaps.mjs` (`shutLines`, seams traced from photos) is the last step on the GLB; run `park-lods.mjs` just before it, since a
  cut body cannot be simplified. A gap reads as real when its edges are rounded, it darkens with depth, and it is grey on light paint
  (`CarModel.recessMaterial`). Check every line's ends up close, both sides, on white and on race paint (`cars/citroen-c4/`).
- **Cabin borrowed from another model**: clip it to the shell by every corner of a triangle, not its middle, with extra margin at the hatch
  pillars and round the wheel wells. Source seats may lack a cushion.
- **Wider arches**: draw the body's own panels out over the wheel with a smooth field and carry the width on into the bumper corner. A bolted-on
  flare leaves a seam and a hard edge.
- **Small black shape on a bumper**: a small part (tow eye, thin strip) folded up when the car was thinned. Compare it with the source close up.
  `parts.keep` (boxes in model space, needs `parts.normalWeight`) holds its vertices.
- **Bumpy highlights on round panels**: `parts.normalWeight: 0.5` makes thinning respect the shading, at the same triangle count.
  Streaks still there: `glb-source-normals.py` right after `stl-to-glb.mjs` gives the source's own normals back. It helped the Lancer and tore
  highlights on the Saxo: compare before and after on each car.
- **Dark dash or sliver on the paint**: often an inner part (door frame, radiator plate) poking 1 mm through, not a gap. Cast a ray at the spot,
  see which part it hits first, and clip that corner with a `region` rule.
- **Pale block inside a wheel arch**: a cage foot, floor or bulkhead of a code-built cabin sits in the wheel well; keep them inboard of the wheels.
- **Parts nobody sees** (mud flaps sunk in the body) cost triangles and pass every test: look from low behind and from the side.
- **Rebuild from the raw download before reporting**: a scratch script that skips a step leaves the config and the shipped GLB apart.
- **New body on a released car** misses the hull-fit test at the tail: change the model's overhang, not the hull, or times move.
- **Too many draw calls**: each material is a draw, plus one per shadow pass. Give cabin pieces of the same look one part name (`cabin` with
  `swatchUv` colours, `cars/bimmer-gt2/`); a new interior or lens part goes into `NO_SHADOW_PARTS` (`car-model.ts`).
- **Too many triangles**: `glb-drop-hidden.py <model.source.json>` as the last step removes what no outside view reaches. Do that before
  thinning a cockpit, which tears its thin parts.

## Big textured GLB

Worked example: `cars/pezetka/`.

- The STL route drops every texture, so only what `srcParts` keeps ships. `srcParts.textures[].size` (512) shrinks a kept sheet; the game
  draws sheets at 512 anyway.
- Stock parts for flat-coloured lenses: `amber`, `lampcup` (the reflector behind a tail lens), `amberweave` / `tailweave` (faceted lens texture).
- **Rippled panels**: `normalSmooth: { "iterations": 8, "creaseDeg": 25 }`, with a triangle budget near the source's count.
- **No real cockpit**: borrow one from a second model of the same car with `srcParts.from` (`source`, `yawDeg`, `scale`, `offset`, textures, parts).
  Line the two up on the wheel centres, fit the dash under the windscreen and the floor on the floor, drop the old cockpit, and
  close one-sided doors from inside (`parts.fills`, `trim:2s`). Cast rays from the seats to find holes; pictures miss them.
- **Cheap-looking suspension in an open underbody**: `cornerSuspension.inboard: false`.
- **Too slow for the 100 km/h tests**: `target` / `limit` in the `BANDS` of `vehicle.test.ts`, and the exceptions in `car-setup.test.ts` /
  `water-physics.test.ts`. A vintage car gets `physics.noAbs` + `noTractionControl`.
