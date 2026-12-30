---
name: rally-car-import
description: LICENCE GATE first, then an end-to-end checklist for importing a 3D car model (STL / print model / GLB) into Gravel Rally as a new car - orient and measure the mesh, split off glass / lamps / trim as real parts, convert, assign materials, paint the livery, bake the boxy profile (fallback body + street car), verify in the car viewer and document. Use when the user shares a car model to add, or when an imported car shows texture bleed, jagged part edges, wrong proportions, lean, white undersides or glare.
---

# Importing a car model

Worked examples: `cars/skoda-rally/` (GLB), `cars/bimmer-m3/` (GLB with its own body step). Notes by kind of model: [lessons.md](lessons.md).

The order below is the order that worked. Every step has a check; skipping checks is how our first print-STL car went wrong
three times (crumpled fenders, lean, painted-on lights). API details live in `.claude/skills/rally-content/SKILL.md`
("STL bodies"); this file is the **workflow + the gotchas**. Scripts are in `scripts/car-model/`.

## Licence gate - FIRST, before any file is copied, scanned or converted

The repo is public (PolyForm Noncommercial, see `AGENTS.md` "Public repo and licences"). A converted model is a **derivative
work that we publish**, so its licence must allow redistribution of the file AND of derivatives. We learned this the hard way:
our first car (a Printables STL: "no modifying, sharing, hosting") and the Bimmer (MakerWorld Standard Digital File License:
"no distribution of derivatives") had to be scrapped / replaced after weeks of modelling. Check **before** investing time.

1. **Find the licence text.** Open the download page (URL from the user) and read the licence block + the description (authors often add
   "no redistribution", "ask before use", "membership for commercial use"). Printables blocks bots (Cloudflare challenge: do not
   try to bypass it) - ask the user to paste the licence text. Also check every extra file you will use (wheels, tyres, interior,
   textures): each can have its own licence.
   **A free licence on the page only counts if the uploader made the model.** Many car uploads are game rips or copies of paid-store
   models. Search the car's name on the same site and compare triangle and vertex counts with earlier uploads (Sketchfab: `api.sketchfab.com/v3/search`,
   `faceCount` / `vertexCount`), read the description and the uploader's profile, and look at node, material and texture names (game LOD or
   suspension node names, a store's name on the plates). A match or a doubt goes to the user before any conversion.
2. **Quote it.** Put the licence name, the verbatim restriction sentence, the author, title and URL in the car
   `DETAILS.md` links table (create the folder + file now; **never write "TODO" for a licence and carry on**).
3. **Give a verdict** and report it to the user before step 0:

   | Licence found                                                                                                                                                                                                                                                         | Verdict                                                                                                                          |
   | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
   | CC0 / public domain                                                                                                                                                                                                                                                   | OK                                                                                                                               |
   | CC BY 3.0 / 4.0                                                                                                                                                                                                                                                       | OK with attribution: author, title, link, licence in `CarDef.credit`, `DETAILS.md`, `THIRD-PARTY.md`, `public/models/CREDITS.md` |
   | CC BY-NC / BY-NC-SA                                                                                                                                                                                                                                                   | OK for this noncommercial project with attribution; mark it NC in the docs and ask the user (a commercial fork could not use it) |
   | CC BY-SA                                                                                                                                                                                                                                                              | the converted GLB must itself be CC BY-SA: conflicts with our licence for that file - ask the user, usually decline              |
   | any ND ("no derivatives"), "Standard Digital File License", "personal use only", "no sharing / hosting", fan / manufacturer licences (Škoda), editorial-only, paid / royalty-free store licences (TurboSquid, CGTrader, Sketchfab Standard), models ripped from games | **NOT OK: stop.** Converting is modifying and publishing is distributing                                                         |
   | no licence, unreadable page, "all rights reserved", licence cannot be confirmed                                                                                                                                                                                       | **NOT OK until confirmed** - ask the user to paste it; unknown is treated as forbidden                                           |

4. **If NOT OK: stop and tell the user the options** - ask the author / owner for written permission (keep the mail in the DETAILS),
   model the car from scratch from photos and blueprints without touching the file (the Zastava route), or use the file purely locally as "bring your own" (git-ignored GLB, car only
   `hideInProd` in `CARS_LIST`, boxy fallback body (`model.profile`, step 6c), docs say where to download it; the live site still cannot host it). Do not add the GLB
   to `public/`, git, tests or the release lists without a green verdict.
5. **Other things to rule out:** brand logos / badges / wordmarks baked into the mesh or textures (remove them, no manufacturer
   or sponsor logos in liveries), real number plates, and reference photos (never shipped, never traced from the mesh).
6. Record the verdict (and the decision) in `THIRD-PARTY.md` the moment the model ships, and keep `public/models/CREDITS.md` in sync.

## 0. Sources first (`.claude/skills/source-files/SKILL.md`)

- Copy every file the user shares to `sources/cars/<car>/` (kebab-case, numbered in the order given) and list each in
  the car DETAILS.md (sources table, links table with the verified licence from the gate above).
- Pasted chat images are only saved to disk when the harness gives a path. If a reference arrives without one
  (mid-turn message), say so in the DETAILS.md ("not saved as a file") rather than inventing a file.
- Look at the reference photos **before** touching the mesh and write down what must be black / carbon / glass /
  coloured (grille, intakes, vents, splitter, mirrors, scoop, wing, window frames, door handles, sills, lamps,
  rear-window vent panel, reflectors, calipers, dampers). That list becomes the parts list in step 4.

## 1. Look at the raw mesh before anything else

```bash
python scripts/car-model/scan-mesh.py <model.stl>                      # real panel edges or a blob?
python scripts/car-model/segment-stl.py <model.source.json> <in.stl> <out.stl> --preview seg --by segment
```

- **The scanner's verdict is a gate** - run it on the raw download before `sources/` bookkeeping, `model.source.json` or a
  `CarDef`, and report it to the user:
  - **already split** (glTF with several primitives / materials / named nodes): import as glTF, map the names in
    `cars/shared/part-materials.ts`.
  - **real panel edges** (hard edges > ~2 % of edges, dozens of crease panels @ 25 deg, largest < 60 % of the surface - CAD /
    print solids, e.g. 132k triangles, watertight, sharp creases): import; `seeds` picks grab every part
    exactly ([lessons.md](lessons.md) "Single-shell print STL").
  - **blob** (largest panel > 90 %, hard edges < 1 % - photo / image-to-3D meshes): **abandon the
    model**. Its features are shallow rounded grooves in one smooth skin; every part border would have to be hand-drawn through
    a groove and cut (`region` / `box` picks in `rally-content`, "STL bodies"), which takes a day and never gets
    crisp. Document the rejected file in the DETAILS.md and tell the user what to look for instead: a CAD / print model that comes
    as separate shells or with real recess walls. Do not start the import "to see how far it gets".
- **Print kit?** If the scan reports odd extents (e.g. 3.4 x 4.3 x 0.6 m "car") the STL is a model KIT: every part a
  separate shell laid out on a sprue frame. Assemble it first, then scan / segment the assembled STL.
- The licence was checked in the gate above; do not start on a model without a green verdict.
- **Brake discs, hub caps and wheel faces are not body.** A GLB often ships them as their own primitive next to the rims
  (Fabia: `mat_15` = four 0.34 m plates, once guessed to be "sill strips" and sent to `trim`). The game builds its own wheels,
  tyres, brake discs and calipers (`stl-wheel.ts`, `car-model.ts`), so anything round and flat at a hub goes into
  `gltf.drop`. They only show with the wheels hidden or open-spoked, in the car viewer with `tyres=0&rims=0` (body + brakes).
  `glb-to-parts-stl.py --list` the primitives, and **never guess a primitive's content from its material name**: check the
  bbox (a plate centred on a hub, 4 x same triangle count = discs). The importer also prints a `defaulted` list and a
  `WARNING disc-like islands` list after every run - read both, fix every entry, rerun until neither prints.
- Check **what the mesh contains**: a print body can have **no wheels** - the printed wheels / tyres are separate STLs
  that clip onto stub axles inside closed arches. Cutting a tyre-sized hole there tore the fenders. Cut only what is
  really there (`wheels.radius` 0.16 for the stubs). The wheel / tyre STLs became `wheel-stl-to-glb.mjs` input.
- Check orientation: print models are exported in print-bed pose (one was pitched ~52 deg). PCA
  (`orient-tilted-stl.py`) finds the long axis but leaves a **roll** - fit it by left / right symmetry of the height
  profile (roof edges within 3 mm) and a **pitch** by levelling the front / rear hubs. Check with a front view, not
  only a side view - a 2.5 deg lean is invisible from the side and obvious from the front.

## 2. Measure, then set `model.source.json`

- `scale` from the real wheelbase or body length; `offset` x from the body's centreline (one print was 2.7 cm
  off), y from "hubs at tyre radius" (a print sat on its sills: `offset` y = 0.104), z so the front hub is at
  physics `front.z`. Put the measured numbers (hub z / y, track) in the DETAILS.md build notes.
- Physics: start from the closest existing car and adjust mass / power / wheelbase / track / tyre radius; add the
  car's band to `tests/rally/vehicle.test.ts`.
- Differential lock: `frontDiffLock` (or `rearDiffLock`) / `wheelInertia` / 240 stays under 1. The lock acts once per physics step: at 2 the two
  wheels swing against each other at walking pace and the car stalls on a steep climb. A front-drive car with a light wheel gets there first.
- Triangle budget: 60k. At 45k the simplifier crumpled fenders and arches; above 80k gains nothing. **Compare the
  simplified GLB against the raw mesh** with a plain material before believing any texture problem is a texture
  problem (`view-glb.py` draws the GLB; `segment-stl.py --preview` draws the raw mesh).

## 3. Verify the model naked

Load the car in `/games/rally/car-viewer.html?car=<id>` with a plain livery (body colour only) and check: level
from the front, wheels centred in the arches, nothing see-through, no crumpled panels, hubs at the right height.
Wheels / rims: add `&wheels=1&wcam=FL&body=0` (wheel debugger: fixed hub crosshair + tyre / bead circles, arch fit with
its offset, near-ortho camera along the axle) and compare `wangle=0` with `wangle=180`, zoomed in on the hub (`cam=20,<R>,<z>
&look=<track/2>,<R>,<z>&fov=0.9`) - a rim off its axle shows as the hub bore moving round the 2 cm ring. Judge centring
only in that ortho view: in a 3/4 perspective a deep dish makes a centred hub look off. Print-model wheels may be
cambered: de-camber before centring (`stl-wheel-extract.py` `axis`).
A GLB rim's barrel is often a one-sided tube: it vanishes from the axle side and the rim looks see-through (ground shows
between the spokes). Look into the dish from an angle; fix with `wheel-stl-to-glb.mjs --two-sided 20` (back faces for open
shells) and `--bridge x0,r0,x1,r1` when the barrel stops short of the lip (worked example `cars/peugeot-206/`).
Lamps: `node scripts/rally/lamp-sheet.mjs --car <id>` (dev server running) pictures them off, lit, braking and reversing, each with a close-up, and prints CHECK for a dark
or one-sided one. Look at the reversing light close up at night: a glow beside its lens doesn't show from afar.
Close up in daylight: can you see the clear cover, is there depth behind the glass, do neighbouring lamps line up? Then check them in the dark too - `&tod=1&beam=0&view=rear&lamps=on` (running lamps; `off` = dark), `lamps=brake`, `lamps=reverse`, and `tod=17.5`
(evening). A bright red glow turns salmon pink under the night tone mapping (AgX): glow maps in pure red, and a `LampNight` (`RED_NIGHT`,
`LENS_NIGHT`...) on every red lamp material in `part-materials.ts`; that also gives the lamp its halo (`lamp-halo.ts`).
Also check brake and reverse together, from straight ahead and straight behind. A dim or flat head lamp: hide its lens and look for a
reflector behind it whose faces look backwards ([lessons.md](lessons.md) "GLB lamps").
Only then start on parts and paint - texture work on a bad mesh is wasted twice.

## 4. Split accent parts off the body (never paint them)

Glass, lamps, grille, vents and trim are separate primitives with their own materials. Painted on the body atlas they bleed across
overlapping charts and get saw-tooth edges.

A GLB already comes in parts: write `gltf.parts` rules in `model.source.json` ([lessons.md](lessons.md) "GLB and part rules" and "GLB lamps").

```bash
python scripts/car-model/glb-to-parts-stl.py <model.source.json> <in.glb> --list          # what is in it, first
python scripts/car-model/glb-to-parts-stl.py <model.source.json> <in.glb> <parts.stl>     # read its `defaulted` and disc lists
node scripts/car-model/stl-to-glb.mjs <model.source.json> <parts.stl> --preview atlas.png
python scripts/car-model/view-glb.py <model.source.json> check                            # borders after simplification
```

A print STL is one shell: `orient-tilted-stl.py` and `segment-stl.py` take the place of `glb-to-parts-stl.py` (lessons.md "Single-shell print STL").

- **Wheel arches:** liners and the inner faces of the flares are `trim`; the flared band outside the arch stays body colour, with no paint on it (step 6).
- **Lamps:** fit the art to the part's own outline, drawn in its wrap UV space. That alignment is what makes a car recognisable from the
  front. Depth in a lamp comes from modelled bowls, or a parallax barrel in the material (`lampDepth`; `facing: -1` for rear lamps).
- **Materials** by name in `cars/shared/part-materials.ts`, never per-car material code. Clearcoat on dark parts reflects the sky and
  reads grey: `clearcoat` <= 0.6 and `envMapIntensity` about 0.5 on blacks and carbon. An opaque part of one colour is joined with the others and costs no draw of its own
  (`join-parts.ts`); each textured, lit or see-through one does. Caliper and damper colours come from the
  CarDef (`rim.caliper`, `false` = none; `suspension.damper`).
- **Check each part close up** in the viewer, the arches with the wheels hidden (`tyres=0&rims=0`), and compare the borders in `view-glb.py`
  with the preview of the source.

## 5. Body finish

`gltf.matte: true` for a matte car. Pure white paint clips in sunlight and glares on HDR monitors: use an
off-white (`#e9e6dd` pearl) and leave the exposure to `engine/display.ts` (`?display=hdr`, options menu).

## 6. Livery (`<car>/livery.ts`, body atlas only)

- Coordinates are model-space metres; a shape is painted per chart (left / right / top / bottom / front / rear).
  Use the `fill(chart, pts, style)` helper pattern from `cars/skoda-rally/livery.ts` (solid or gradient between two model points).
- **Anything that wraps a corner must use the same y range on the side and end charts** and run all the way to
  the next feature (arch, lamp). Different shapes per chart show as a saw-tooth seam where triangles switch chart
  (seen on a rear bumper band).
- Keep paint off arch flares and lips: start side stripes at the door's front shut line, stop bumper bands short of
  the arch. Stop top-chart paint at the tailgate edge (z) or it lands on the bumper's top ledge.
- The atlas needs a real `bottom` chart (`charts.bottom` with room in the atlas) - without it every downward face
  shares one white texel (bumper undersides showed white). Paint the underside dark, colour it where a band wraps
  under a corner.
- Symmetric sides: draw once, apply to both charts. Asymmetric middle: `mirror = false` on top / rear / front.
- No brand names or sponsor logos: car number (`info.number`), model name, generic team words only.
- List the livery and the model's factory colours in `model.paints` (rally `DETAILS.md` -> Liveries); check the names against a source.
- Verify from side, front 3/4, top, rear 3/4, and low rear (underside) - one page load per screenshot in the
  browser pane.
- **Photo tracing is a last resort, and never all at once.** Warping press photos into the atlas (one 2D
  warp per view + per-axis stretch pairs, letters dropped, plates kept as quads) gave a livery the user rejected outright -
  the mesh and the real car differ by centimetres everywhere, so every edge was slightly off and the whole looked smeared.
  The user prefers to **start from a clean base colour and add livery elements step by step, guided**. If a photo trace is
  still wanted: measure the wheel centres in each photo with a zoomed crop (a 4 cm error on the right-side photo shifted that
  whole side), draw `--debug` overlays of warped photo on mesh edges per view, and expect to tune `stretch` pairs.
- No text at all in the atlas (no sponsor words, no painted numbers): the number + rally name live on the door-plate decal
  (`cars/shared/rally-badge.ts`, `model.doorBadge`). Sponsor plates, if any, are plain coloured boxes.

### 6b. Debugging livery glitches -> `.claude/skills/rally-livery/SKILL.md`

Livery creation, edge/seam fitting and every glitch-debugging technique (camera links, chart tinting, debug grids,
`scripts/car-model/chart-probe.py`, normals for panel lines, `atlas.chartBoxes` cookbook, symptom table) live in the
**`rally-livery`** skill - read it before painting or fixing a livery. In short: a glitch is a triangle on a chart you did not
expect, or two charts that disagree where a surface switches; find which, then move the outline, make the charts agree, or
re-route the faces with a `chartBoxes` entry (rebuild the GLB, verify the geometry did not move).

## Notes by kind of model

Read the matching section of [lessons.md](lessons.md) before converting: a single-shell print STL, lamps on a print model,
GLB and part rules (`near`, `region`, `uv`, `arch`, lamp sheets), a GLB with a cockpit, a big textured GLB.

## Viewer and tooling gotchas

- **Mute the game**: any URL you open that can start the game (`/games/rally/?car=...`) gets `&mute=1` (AGENTS.md "Conventions", `isMutedByUrl`). The car viewer stays silent until "Sound on" in its Sound section.

- **"White undertray" from below is the ground plane**: the viewer's ground is single-sided, seen from under it renders as a
  bright sheet with the car poking through. Hide it before judging the underside (`scene.traverse`: any mesh with a bounding
  box > 20 m wide -> `visible = false`), or check the GLB with `view-glb.py --views bottom`.
- **The browser caches the GLB**: after `stl-to-glb.mjs` run `await fetch('/models/cars/<file>.glb', {cache: 'reload'})` in
  the page, then reload with a changed query string, or you keep reviewing the previous model.
- **Rewriting the GLB stops the dev server** (`dev.watchFiles` restart under the preview wrapper): `preview_start` again - the
  port changes, re-navigate.
- **The browser pane renders at ~1 fps**: set the camera with damping off
  (`__carViewer.shell.controls.enableDamping = false; camera.position.set(...); controls.target.set(...); controls.update()`),
  hide the panel (`.dp-panel`), wait ~5 s, then screenshot - earlier screenshots show the previous frame. Decline the cookie
  banner once per page load.
- **Other sessions edit the same tree**: the viewer reloads itself when they save (HMR full reload), car names change under
  you, `tsc` / lint errors in files you did not touch are theirs - report, do not fix.
- **Blank / white viewer page, `__carViewer` undefined**: the dev build is failing, usually because ANOTHER session's file is
  broken or half-written (a map `data.json` truncated while a bake writes it, an import of a file not created yet). `preview_logs`
  (`level: error`, grep the "File:" lines), wait until the file is valid (`python -c "json.load(...)"`), reload. Not yours to fix.
- **README screenshots** (1280 x 720): set the car's `pictureRoad` (`gravel` / `tarmac`), add a `kind: "car"` row to
  `scripts/rally/screenshots.json`, then `node scripts/rally/screenshots.mjs --only car-<id>` (dev server up).
- **Screenshot timeouts ("pane is not displayed")**: `tabs_select` the tab; if the pane was hidden or closed, `preview_start`
  with a `url` reopens it (new tab id - pass it explicitly). A hung `navigate` means the same; do not retry in a loop.
- **Converter changes (`stl-to-glb.mjs`, `chartBoxes`) must not move geometry**: after a rebuild compare the sorted vertex
  positions per primitive with the previous GLB (`np.allclose`) - only the UV chart assignment should differ.
- **Check order after any livery change**: `npm run check`, `npm run test:changed`, then the views. Lint / tsc errors
  in other sessions' files are reported, not fixed.
- Writing helper scripts: a Bash heredoc with an apostrophe in the body ("don't") fails with "unexpected EOF" - write the script
  with the Write tool and run the file. Python patches of long files: slice by unique anchors and `assert` they exist. On
  Windows write with `open(p, 'w', newline='\n')` - text mode silently turns the file CRLF (prettier then fails on every line).

## 6c. Boxy profile - required for every imported car

Every GLB car needs a baked `profile.ts`: it is the car's body when the GLB fails to load (never a blob) and a parked
car on the city maps (`assets/builders/vehicles.ts` `SHAPES`). Do it as soon as the plain GLB is final, and re-run it
whenever the GLB is regenerated.

1. Bake it from the plain GLB (axle z and wheel radius from the car's physics):
   `node scripts/car-model/side-profile.mjs public/models/cars/<file>.glb --axles <front z>,<rear z> --wheel <radius> > src/games/rally/cars/<car>/profile.ts`
   Mirrors painted with the body count as body width: pass the real one with `--width <m>`.
2. `<car>.ts`: `import { profile } from './profile';` and `model.profile: profile`; an explicit `model.doorBadge` from
   `python scripts/car-model/door-plate.py public/models/cars/<file>.glb --png <scratch>/plate.png` (the door-plate rule,
   after real FIA door panels: tilt = mean of the window line and the sill line, centre at 64 % of the door's height (top
   ~10 cm under the window), front edge 5 cm behind the mirror's front; `--front <z>` when the mirror is not on the door's front corner, `over: ['trim']` when a side moulding crosses the
   plate). Check both sides in the car viewer (`&num=7`) before calling it done.
   A car with a see-through cockpit (`model.glass` + an interior) also gets `model.cockpit`, so the crew sits in its seats with
   their hands on its wheel: `python scripts/car-model/cockpit.py public/models/cars/<file>.glb seat <x>` and `... wheel <x> <y> <z>`
   (usage in its header; `rhd: true` for a right-hand-drive model). Check in the car viewer from the front and both sides.
3. `<car>/livery.ts`: `layout: A` (the `model.source.json` atlas block) on the `CarAtlas`, so the box wears the livery.
4. Append the profile to `SHAPES` in `assets/builders/vehicles.ts` (append: `FIXED_CARS` and placed props use the
   indices) and name it in the `street_car` description in `assets/catalog.ts`, so the car also parks on the city maps
   (variants 0-11 cycle the shapes, nothing else changes).
5. A GLB without its own interior keeps tinted glass (no `model.glass`, the default dark tint): no procedural cockpit
   unless the user asks for one (`scripts/car-model/bimmer-gt2/cabin.mjs`; the config's `cabin` block fits it to another car, see `cars/subie-22b/`).
6. Check: `tests/rally/car-fallback.test.ts` (size, arches, glass, lamps, UVs) and `tests/rally/street-car.test.ts`
   (triangle budget) pass; look at `car-viewer.html?car=<id>&fallback=1` (glass over the windows, lamps on the nose and
   tail, livery) and `asset-debug.html?asset=street_car&variant=<n>`. Tweak `--tol` only if the outline looks wrong.

## 6d. Service-park copy (released cars only)

The service park draws its team cars from a cheap copy of the final GLB (before any panel gap cut). When the car is released (no `hideInProd`):
`node scripts/car-model/park-lods.mjs <id>` writes `public/models/cars/<id>_park.glb` (needs the livery atlas in
`model.source.json`; every material name needs a colour in the script's `PART_COLORS`), then add the id to `PARK_CARS` in the
script and to `PARK_CAR_IDS` in `world/park-cars.ts`. Re-run it whenever the GLB or its atlas changes. Check it in
`map-viewer.html?map=ajvatovci` at the lots; `tests/rally/park-cars.test.ts` checks size and budgets. Details: `DETAILS.md` "Park cars".

## 7. Close-up check - before the first picture goes to the user

`node scripts/rally/car-closeups.mjs --car <id>` (dev server running, about a minute) takes 26 close-ups round the car, both sides, by day. Open every
one in full size, next to the reference from the same side, fix what you find and run it again until a whole round is clean. A view from
afar hides all of this, and one side hides what only shows in the sun or in shade.

| Look at                        | It should be                                                             | Usual cause                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Gaps round bonnet, doors, boot | one even dark line from end to end, both sides alike                     | a kit panel laid over the gap; the old panel's rim left on top. Build to the shell's own panel edges |
| Wings, flares, shoulders       | one sweep of light, no blobs, waves or kinks                             | several surfaces blended, sliver triangles, folds not rounded                                        |
| Panel ends at lamps and arches | they curve in to the neighbour                                           | a flat end face, a sharp corner                                                                      |
| Lamps from the side            | a clean edge, their side face there too                                  | the lens cut ragged, the background showing through beside it                                        |
| Sill and door                  | no dark strip or ledge beyond the door, wing and sill meet               | an open gap under the kit's sill, a filler that stops short                                          |
| Bumper, grille and lamp ends   | lines that meet in one line                                              | each part ends where its own drawing ended                                                           |
| Stripes                        | unbroken over a shoulder, separate where the reference has them separate | a chart border (`atlas.chartBoxes`), shapes traced too coarsely                                      |
| Through the side windows       | whole panels, no shards or grass                                         | a cabin from another car cut at the shell: cut the border finer or close it with a wall              |
| Wheel arches                   | dark all round, no white specks                                          | leftovers of the old body inside the well                                                            |
| Smooth panels                  | no hairlines, dashes or pinholes                                         | the triangle target is too low, a mesh refined on one side of an edge only, a needle triangle        |

Then the lamps in every state (`scripts/rally/lamp-sheet.mjs --car <id>`).

## 8. Done

- **Hub check in the viewer**: `car-viewer.html?car=<id>&tyres=0&rims=0&clean=1&mute=1` (body + brakes only), cameras at each
  wheel (`wcam=FL|FR|RL|RR`). Only the game's disc (dark, with a hat) and a caliper may show. Any other flat plate, floating
  piece or black disc is a source part that was not dropped or recoloured: find its island (`glb-to-parts-stl.py` warning, or
  bbox of the part around the hub) and drop it.
- **A car built to a photo or sheet**: put ours beside it from every view (front, side, rear, top, three-quarter), same angle, before a picture goes
  out. One angle hides wrong openings, scoops, flares and livery shapes; the close-ups are step 7, when to send pictures is in `AGENTS.md`
  "Order of work".
- **A model that replaces a car in the game**: compare it with that car too, feature by feature (lamps, creases, corners, vents, skirts, bumper
  openings). A photo of the real car decides each difference; the source can be a tuned car. Report what stays out.
- **Compare with the source GLB**, same camera, close up, on white paint: front, each lamp, grille, wheels, cabin. The import is what
  usually loses detail: lamp sheets, reflectors, clear covers, a grille texture, panels dented by too few body triangles.
- **A shared file changes more than one car**: search `src/` and `scripts/` for the old car's file names before replacing a model. Rims are borrowed
  (`wheelModel`, `wheelByCompound`), and the service-park copy, the card game's car pictures and the README pictures are made from it.
- **Look for holes and turned faces** from below, from above and into the wheel wells.
- **Logos** also sit on the steering wheel, wheel caps, seats, inside lamp glass and in the paint texture.
- Every borrowed part (a rim, a cockpit) has its author in this car's README and `credit`.
- Boxy profile baked and wired (step 6c): fallback body and street car checked.
- `cameras` in the car's `.ts` (hood and bumper eye, model space): check `car-viewer.html?car=<id>&view=hood` and `view=bumper`;
  `tests/rally/car-cameras.test.ts` keeps the body out of both.
- `npm run check`, `npm run test:changed`; after a GLB rebuild also `tests/rally/car-glb-meshopt.test.ts`.
- Car `README.md` (high level: description, 3 screenshots, credits + licence) and a **short** `DETAILS.md` (sources + links tables, the few
  measured numbers the code does not show, rebuild commands (orient -> segment -> convert -> view-glb), one line per non-obvious
  decision, no diary of what was tried - see `AGENTS.md` "Write short"; never a licence TODO: the gate is done before the import). `public/models/CREDITS.md` row,
  `src/games/rally/DETAILS.md` car table, `TASKS.md` open items.

## Tyres and set-ups (every new car)

A car needs `physics.tyres` (the real sizes: the default rolls on `wheelRadius`, every other size scaled by its marking and within
4 % of it; `byCompound` per compound, `rear` for a staggered car; PHYSICS.md "Tyre sizes"), `physics.setups` +
`physics.setup` (three presets from `deriveSetups` with the car's own limits: rally car wide range, road car soft half, race car
stiff half) and `model.suspensionStyle`. Give every preset a `ride` offset (softer = higher, a few cm).

**Collision hull = the real body.** Never ship `autoHull` (a box with its underside at 0.85 x wheel radius - far above
low splitters / sills). Run `npx rstest run tests/rally/hull-fit.test.ts --reporter=default` once: it prints the model's
underside per zone; then build `physics.hull` with `bodyHull(BODY, centreZ, low)` (`physics/hull.ts`; `centreZ` = middle
of the body's z extent, `low` = sphere rows along splitter, sills / floor, rear bumper with `bottom` = the printed heights;
worked examples `cars/bimmer-m3/bimmer-m3.ts`, `cars/skoda-rally/`). The test then guards it; check it in the car
viewer with `hull=1`. `tests/rally/car-setup.test.ts`, `car-matrix.test.ts` and `tyre-mesh.test.ts` run every
registered car; see `src/games/rally/PHYSICS.md`.

**Tests a new car trips over**: its own `suspensionStyle` (`suspension-mesh.test.ts`), a `public/models/CREDITS.md` row (`credits.test.ts`), base
axle travel equal to the medium preset's (`car-setup.test.ts`), the slow-launch list there for a small front-wheel-drive car, low mud flaps
in `isRubber` (`hull-fit.test.ts`), the hood camera clear of the paint (`car-cameras.test.ts`).

**Electric car**: `engine.electric` (`regen`, `regenPower`), one gear ratio, idle, launch and engine brake 0, a torque curve that falls to 0 at
the redline, `sound: electricSound(...)` (PHYSICS.md "Electric drive", `cars/rimac-nevera/`). Its axles may have different tyre sizes. Run the integration playtest of a gravel stage
after changing `regen`: braking through the motors on lift-off can lock the rear wheels.

## Per-compound wheels and a GLB's own wheel (Bimmer GT2)

- A GLB's modelled wheel becomes a game wheel with `scripts/car-model/glb-wheel-extract.py` (rim + tyre STLs of one wheel group, axle = STL z,
  outer face at z max) then `wheel-stl-to-glb.mjs --keep --barrel <bore radius it prints>`. A wrong outer-face sign shows as spokes
  sunk behind the barrel. A rim that ends at its bead seat (no lip above the tyre bore: max rim radius ~0.62 in the GLB) shows a
  groove between rim and tyre (the game tyre flares out from its bead): add `--flange 0.68` (a lathed lip).
- No usable rim in the source, or one of unclear origin: `rally-rim.py <out.glb>` builds a ten-spoke rally rim from numbers.
- A busy source rim: `glb-rim-extract.py --min-island 400` drops small islands (wheel nuts / bolts); `wheel-stl-to-glb.mjs --two-tone <r>:<face hex>:<lip hex>`
  paints the rim in two colours as vertex colours (centre / spokes below unit radius r, lip above; the game then ignores `model.rim.color`,
  worked example `cars/porsche-911-930/`: ash-black centre, silver lip, with `--flange 0.68`; the setup screen's tyre
  pickers use the same material, `createRimMaterial` in `car-model.ts`).
- `model.wheelByCompound` gives a compound its own wheel GLB and / or rim colour (`rimColorFor`, `wheelModelFor` in `stl-wheel.ts`).
- Wide gravel tyres lose grip on loose ground (`sizeFactors`): keep a rally tyre near 235 mm, and raise `rear.grip` for more than the M3's power.
- A GLB body whose paint / carbon split lives only in its texture: `glb-to-parts-stl.py` rule `{"mat": "Body", "texture": {"maxLum": 0.42, "maxSat": 0.06, "blur": 9, "refine": 0.02}, "y": [..], "z": [..], "material": "carbon"}`
  labels body triangles by the (blurred) texture and splits them along its border. Put it first in `gltf.parts`, box it tight (dirt looks like carbon), keep `blur` (raw texels speckle: 140k triangles). `exclude` UV boxes keep emblems out. The GT2 sends its
  black rubbers, mirrors, lip and diffuser to `trim` this way (without it the body is one flat paint colour).
- A minimal GLB import still needs these fixes from the user's close-ups (worked example `cars/porsche-911-930/`):
  - Paint striped on the arch walls: an `arch` rule first in `gltf.parts` (`mat` = body, `material: "trim"`; hub y / axle z in SOURCE units,
    `r` just over the arch opening, `dy` -0.25 so the walls below the hub count). Check with `wheels=1&wcam=FL&body=0`.
  - Exhaust that is a bent single-faced shell: drop its node and build the tail pipes with `parts.tubes` in `steel` (hollow tube: outer wall + rim
    in `material`, bore in `inner`, same frame as `parts.solids`; `tilt` 180 points a pipe at the back).
  - Sawtooth paint edge on a slanted fender lip: an `atlas.chartBoxes` entry with chart `rear` and `any: true` (one paint colour inside).
  - Reflectors that light on braking: their own island (`whole` + a y box) in a `reflector` part.
  - Lens texture the model keeps only as flat colours: `tailweave`, `amberweave`, `lensweave`, `clearweave` (`part-materials.ts`, one
    drawn tile of faceted pyramids with a normal map, 6 mm pitch, no shipped texture). `side-profile.mjs` `LAMPS` must list new tail / lens part names.
- A new car needs its own `suspensionStyle` (`suspension-mesh.test.ts`): add one to `SUSPENSION_STYLE_COLORS`.

## Times version (last step)

Add the car's id to `CAR_TIMES_VERSIONS` in `game/stage.ts` at 1 (a test fails without it). Later bumps only after asking Deni
(the rule: the comment above `STAGE_TIMES_VERSIONS`).
