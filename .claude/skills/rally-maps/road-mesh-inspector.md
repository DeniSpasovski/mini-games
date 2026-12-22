# Road mesh inspector

Shows how the drawn road is put together and where it is broken: holes, cracks, ground through the asphalt, pieces that
overlap instead of joining. Use it for every junction you build, and first when someone reports a hole: it names the pieces
and the spot, a screenshot does not. Map viewer layer (`src/games/rally/pages/road-mesh-layer.ts`) + the checks
(`src/games/rally/world/road-inspect.ts`, every threshold a named constant at the top).

## Open it

`/games/rally/map-viewer.html?map=<id>&stage=<id>&along=<m>&zoom=0.4&mesh=issues&mute=1` (or panel -> Layers -> "Road mesh").
`along` = metres along the stage road, `zoom` = how far off the camera stands (1 = the default). It inspects 150 m round the
camera target on load; fly on and press "Inspect here", or "Whole stage" (start to finish).

| Mode          | Shows                                                                                                | Answers                                    |
| ------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `mesh=issues` | road grey, ground magenta, a coloured ball + pole per issue, the 30 worst listed (click = fly there) | where is it broken, how badly              |
| `mesh=pieces` | each piece its own colour + a legend, joined edges thin green, open edges (join nothing) thick red   | which piece is that, what does it not join |

Click the road in either mode: every surface under the point, top to bottom, with its height and the gap to the next.

## What each issue means

| Kind       | Size       | It is                                                | Usual cause -> fix                                                                                                                                                   |
| ---------- | ---------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hole`     | area (m²)  | no paving, but paving within 0.5 m on opposite sides | ribbons leave a gap: outline it 0.5 m in under them, `network.levelGaps` + `gapAsphalt`. Two outlines meeting at their tips leave one between: make them one outline |
| `ground`   | height (m) | drawn ground above the paving                        | the 1 m ground cells cut across a step or a gap: sink them (`NetField.meshSink`), or two lanes differ in height there                                                |
| `crack`    | gap (m)    | one piece's own edges side by side, not joined       | the two sides have different points or heights: share the vertices or one height function, never two estimates of one height                                         |
| `step`     | height (m) | two pieces meet at different heights                 | each has its own height rule: both must read one source (`GapSkin`, `junctionHeight`, `surfaceAt`)                                                                   |
| `unjoined` | length (m) | two pieces meet or overlap without sharing an edge   | normal where one runs in under the other on purpose; a fault only with a crack, step or hole on it                                                                   |
| `overlap`  | area (m²)  | two pavings within 2 cm of each other (flicker)      | lay one clearly under the other (`UNDER` in `gap-asphalt.ts`) or cut it back                                                                                         |
| `sliver`   | height (m) | a near-vertical paving triangle (black dash)         | a triangle spans two heights: finer grid, or fix the step under it                                                                                                   |
| `flipped`  | area (m²)  | a face drawn upside down                             | winding order                                                                                                                                                        |

Clear `hole`, `crack` and `ground` first: they show from the car. Then steps on the driving line, then the rest. The list starts
with long `unjoined` seams and big `overlap`s, mostly harmless: untick those two kinds in the panel to see what matters.

## Each junction, as it is built

1. `mesh=issues` at the junction. List its holes, cracks and ground; click each: which pieces, what heights.
2. `mesh=pieces`: do the pieces share edges, or lie over each other (red edges inside the paving)?
3. Fix the rule or the outline, not the spot: a patch over one hole moves the defect to the patch's edge.
4. Reload, inspect again. No hole, crack or ground left that is a defect ("Not defects" below).
5. The same view without `mesh`, from car height in both driving directions and from above. The list and the picture must agree.
6. Run the map's `road-holes` test, then start the next junction.

## The test

`integration-tests/rally/road-holes-<map>.test.ts` runs the same inspection in CI: every junction within 60 m of the stage and
the driving line from start to finish, for cracks over 5 cm, holes over 0.05 m² and ground over 2 cm.

```ts
describeRoadHoles(myMap); // integration-tests/rally/road-holes-harness.ts
```

- `areas`: boxes that must be clean as a whole (a junction paved by hand, wider than the network's own outline).
- `notHoles`: a spot you looked at and that is right, with the reason. Never to silence one you have not looked at.
- `known`: junctions with defects still to fix and how many. A new map starts with none; lower a number when you fix one.
- Dirt roads and tracks are left out (their edges are ragged on purpose): look at those junctions yourself.

## From a script

`window.__mapViewer.roadMesh` (null unless `mesh=` is on), plain JSON:

- `issues({ minX, maxX, minZ, maxZ })`: that box, in the order found; `issues()`: the last inspection, worst first.
  `{ kind, x, y, z, along, lateral, size, pieces }`, `along` / `lateral` null or NaN off the stage road.
- `at(x, z)`: the surfaces under a point. `pieces()`: every piece with its kind and triangle count.

In node (no browser): `collectRoadPieces(buildRoadMesh(world))` -> `clipPieces(pieces, box)` -> `inspectRoad(pieces, { groundAt:
drawnGroundAt(world), stageRoad, box })`. Collect before `batchRoad`: it merges the pieces and their names are lost. Compare two
versions of the code by the same box, kind and pair of pieces.

## Not defects, and what it does not see

- **Dirt paths** (`net:road:road`, `net:gravel`) fade into the grass: their ragged edges are listed as holes and ground.
- A **lawn, verge or island** between a lot and the road is listed as a hole, and so is a lawn's sharp inner corner (~0.2 m²); earth lying over the edge of the paving as ground.
- A crack with other paving right under it, or closed by a kerb's face, is not listed: nothing shows there.
- `ground` is a height: a patch a metre wide and 1 cm high ranks near the bottom and is plain to see. Look at the picture too.
- In `mesh=pieces` the road is drawn a little behind the ground so its edge lines show: ground over a road there is the view, not
  a defect. `mesh=issues` shows the ground as it is.
- Only the road's own meshes: not props, signs or paint on walls, nor the coarser far levels.
- The ground is the near, 1 m one. Something that shows only from afar is the terrain's or the network's far level.
