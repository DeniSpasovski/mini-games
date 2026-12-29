# Lod

## Description

Every variant has three levels of detail built from the same skeleton. Foliage does not change level: its sprites thin out continuously ([Foliage.simplification](./Foliage.md#simplification)). Branch levels and the impostor change by a cross-fade, never a swap.

## Levels

- LOD0 is the full skeleton as tapered branch tubes whose radial segment count falls with their radius. Twigs below a species radius (about 1 cm, 2 cm in the conifers' dense needles) are left out and the last drawn one tapers to a point; the foliage sprites cover the rest. A fork whose shoots all start new branches runs on into its thickest child (no point, no collar there); the other children flare into a collar no wider than the parent, and the trunk eases into a buttressed root flare.
- LOD1 keeps only the trunk and the first-order limbs thick enough to show (at least 1/120 of the tree's height, about one pixel wide where LOD1 starts). The finer branches it drops sit inside the crown, so the sprites hide the change. A fine tree also keeps its second-order limbs that thick (its crown is open: an oak's hung in the air without them); a shrub does not.
- LOD2 is an octahedral impostor baked from LOD0 with its full foliage, with albedo, normal, depth, thickness, AO and a leaf share, lit by the same lit path, sun, sky, fog and shadows as the geometry: its bark pixels as the wood (AO, grey-brown shade), else a far trunk is pale until it turns LOD1. It is never drawn with albedo alone. Its atlas holds 6 x 6 views of 72 px over the upper hemisphere: where a tree becomes an impostor it is about 75 to 100 px tall, so pixels per view matter more than the number of views (three are blended). A fine crown's cards are about 3 px there and a tenth leaf, so its views are drawn 4 times larger and one point a pixel is kept (`FINE_SCALE`): drawn at 72 px a far hill of them was bare trunks.

## Fine shapes

On WebGPU, at medium quality and up, the near trees wear a finer shape than the one above (`trees/refine.ts`): more and thinner twigs, smaller leaves set along them, and flat needle boughs on fir, spruce, hemlock and pine in place of round bursts.

- A fine shape is an overlay on the plain species, and only the near tree reads it. Where trees stand, what the car hits, height, radius, crown and the LOD1 branches come from the plain shape, so the forest and the times are the same with it on or off.
- A few species whose plain crown is the wrong shape grow a new one here instead (`FINE_GROWN` in trees/species.ts): black pine a layered, rounded cone, black locust an upright narrow crown, hedge cypress green from the ground. Scots pine gets its bark: orange up in the crown, grey-brown at the foot. They keep the plain tree's place, height and collision; their crown and LOD1 branches are their own, so nothing changes shape at 40 or 80 m.
- A broadleaf's build is corrected here (`FORM` in trees/refine.ts): a limb that would point down is turned up to about level, and a stem stays thick up to where it splits instead of narrowing to a neck below the fork. The middle level and the far picture have the same limbs; the collision and the reach that keeps crowns off the road stay the plain tree's. A willow's shoots still hang.
- A broadleaf's spray is sized from the length its leaf has (`SPRAYS` in trees/refine.ts): 3 to 7 cm on a birch, 6 to 12 cm on a hazel, 10 to 23 cm on a plane. Larger sprays sit on fewer branchlets.
- A broadleaf tree carries its leaves in tufts at the ends of its limbs, with bare wood and sky between them (`CLUMPS`: the share of its leaf points in a tuft, and how much denser a tuft is). The numbers are chosen by species to come near the crown density foresters measure, 42 to 50% of the crown's outline (birch, hornbeam and beech still end a little denser). Dropping leaves evenly over the whole crown instead turns it to lace. Thin twigs left without leaves are dropped with them. Conifers (their twig tips would stand bare), shrubs and late-autumn crowns keep all of theirs. The crown's shadow on the ground stays as closed as it was: only a few percent of the sun gets through a leafy crown.
- A species that stands for two real trees with different leaves gives some of its variants the other's (`KINDS`, `kindOf`): on a map with `country: 'us'` five of the six oaks are red oaks (82% of New York's street oaks have pointed lobes) and one a white oak, and half the elm saplings are ash everywhere. The variant is the same tree in the same place, so only its leaves differ.
- The branch budget is large enough that the wood reaches the leaves. When it runs out the thinnest twigs go first, and more than about half a metre missing under a spray reads as leaves floating beside the tree.
- A bough is as long as its limb is: the short limbs of a top carry short boughs, so a fir ends in a point, and some are left out so sky shows between the tiers. The pine's limbs also carry shoots further in than its plain shape has needles, or its tiers stand apart on bare poles.
- The wood is one piece: a trunk has 12 sides and stays lightly fluted above its root flare, a branch starts as thick as what it runs on from, and a side limb swells where it leaves its parent.
- Far crowns draw as many sprites as the plain shape's would: a fine crown has more, so its far share is cut by the same factor.
- WebGL, low quality and a browser without compute draw the plain shape everywhere. `?trees=plain` does the same, to compare.

## Pieces

A fine tree whole is five to eight times the triangles of a plain one, so WebGPU does not draw it whole (`trees/gpu/pieces.ts`). A compute pass goes over the near trees' leaf cards and twig rings one by one and lists those the camera can see; one indirect draw per leaf style and one mesh per bark, a draw for each number of sides, show the lists.

- A piece outside the view is dropped, and so is a twig thinner than a fifth to a half of a pixel, each twig at its own width in that band so they do not vanish together. A twig that stays is never drawn narrower than about a pixel, so it does not break into dots.
- A twig's ring has as many sides as its width on the screen needs: a flat strip turned to the camera up to 2.5 pixels, then 3 or 4 sides, 6 up to 18 pixels, and all its own past that. They are an even choice of its own corners, so nothing moves when the number changes.
- Leaves thin out from 30 m, to 60% at the edge of the near range, by the order the sprites already thin in ([Foliage.simplification](./Foliage.md#simplification)).
- The near range reaches past the full-detail distance to the end of its thinning: 100 m in the forest, 160 m for the first row.
- The lists have a fixed size, and nothing is written past the end of one. A view that asks for more leaf cards than fit (a planted pine stand asks for four times as many) thins them all, the nearest last: what the last frame asked for sets the share kept. Without that whole trees stood bare. Branches past the end of theirs are left out.
- Shadows and the levels past the near range are not listed by the piece, but their leaves are read from the same cards. `?pieces=0` draws the fine trees whole, to compare.
- The shapes and leaf atlases live on the graphics card alone: once uploaded, the page's own copies are let go (`handOver`, `TreeLibrary.release`). A shape cannot be read or uploaded again after that.

## Nesting

The levels are nested, so every segment in a coarser level is also in every finer one, in the same place and at the same radius.

## Selection

- The level is chosen by the tree's projected height on screen, not by raw distance, so a change of camera field of view, as between the chase and the bonnet camera, picks the right level.
- Projected height is measured from the tree's bounding sphere and the camera's position and field of view before camera shake and bounce are applied, so a shaking camera does not push trees back and forth across a threshold.
- Each threshold has hysteresis. A tree moves to a coarser level when it drops below the threshold, and back to the finer one only when it rises above the threshold by a margin, 15% of the threshold by default.
- The default thresholds sit where each coarser level is hard to tell from the finer one at rally speed, so trees near the road are at full detail and the distant forest is cheap. Sprite thinning starts below 14% of the screen height, and the tree moves to the impostor below 7%. For a 15 m tree at a 60 degree vertical field of view, that is roughly 90 m and 185 m; between the full-detail distance and 185 m it is LOD1. Further out, LOD1 with far sprites cost GPU time and could not be told from the impostor; the perf panel moves the impostor threshold live.
- A tree within 40 m of the camera is always drawn at LOD0, and only such a tree draws LOD0 branches, with its full-detail sprites (see Foliage simplification), whatever its projected height, the field of view or the graphics quality setting. The first row, trees within 9 m of the road's edge, keeps this to 80 m: they are the ones a driver passes at arm's length and sees longest. The second row and the forest behind use 40 m.
- A tree within 80 m of the camera is never the impostor, whatever its projected height or the graphics quality setting: below the impostor threshold it stays LOD1 with thinned sprites until 80 m x (1 + hysteresis), and it is an impostor again only past that. The impostor is a few dozen pixels tall and reads as a blotchy blob up close. This also holds for trees far from the stage road, which are otherwise always static impostors.
- A tree the driver only sees through others (deep in the woods, or far from the road) is always the impostor past about 92 m, but on WebGPU not while it is taller than a fifth of the screen (`HIDDEN_BELOW`): then it shows over the trees in front.
- Selection depends only on the frame's camera, never on draw order, culling batches or which pass is drawing.
- Selection is not re-run for every tree every frame; see activeSet.

## Active Set

- Trees are grouped into cells along the stage. For each cell, the camera's distance range to the cell's trees bounds the projected height each of them can have, so whole cells can be settled at one level.
- A tree is active, and re-selected on the CPU each frame, only while its projected height is within its hysteresis margin of a threshold, or of the tree's own full-detail distance (40 m, 80 m in the first row), or while it is in a fade. Every other tree is settled and drawn from its cell's static batch for its level, with no per-frame CPU work.
- A settled cell records how far the camera can move, and how much the field of view can change, before any of its trees could reach a margin. The cell is checked again only once the camera has moved or zoomed that much, not every frame.
- On a normal benchmark run, at most a few hundred trees are active in any frame, and the tree stats overlay reports the count.
- Sprite thinning ([Foliage.simplification](./Foliage.md#simplification)) and wind are computed per sprite on the GPU from the camera. They never make a tree active.
- A tree that becomes active or settled moves between the static batch and the active list without rebuilding the cell's batch from scratch or reallocating a buffer.

## Transition

- A fade starts when the selected level changes and runs over a fixed time, 0.3 seconds by default, independent of frame rate and of how far the camera moves during it. It does not depend on where the tree is inside a distance band, so a car stopping near a threshold does not leave trees half faded.
- Each tree keeps its own fade state, the outgoing level, the incoming level and a fade value from 0 to 1, from frame to frame. A culled tree keeps its state, and a tree that comes into view takes its selected level at once with no fade.
- The fade value is one number per tree per frame. It is never derived from a vertex or pixel position, height, depth or texture coordinate, so a level never appears as a line or edge sweeping across the tree.
- Both levels draw with the same screen-space dither mask and the same fade value. The outgoing level keeps the pixels whose mask value is at or above the fade value and the incoming level keeps those below it, so each pixel of the tree is covered by exactly one level and the tree is never thinner or more transparent than a solid tree at any point of the fade.
- The dither mask is a tiled blue-noise or ordered pattern, at most 8 by 8 pixels, with no gradient or direction across the screen, anchored to screen pixels. It is not animated from frame to frame, and it is not jittered with temporal anti-aliasing unless the renderer's TAA resolves that jitter, so it does not shimmer or crawl.
- Both levels are alpha-tested and write depth. A tree is never alpha-blended or drawn with a global opacity, so it never looks see-through while fading.
- If the selected level changes back during a fade, the fade reverses from its current value; it never restarts from 0 or snaps. A request for a third level waits until the running fade finishes.
- Wind sway, colour variation and lighting are the same on both levels during the fade, so nothing jumps when it ends.
- The impostor blends the three baked views nearest the view direction by their barycentric weights, so it does not jump from view to view as the camera passes the tree.

## Shadows

- Shadows use LOD1 and the crown proxy whatever level is drawn, the impostor included, so a tree's shadow never pops when its level changes.
- Trees cast real shadows only within the quality preset's tree shadow distance of the camera. The sun's shadow map fades out before a tree past it could shade the ground; past that the far shadow map's crown ellipsoids take over, then the baked canopy shadow on the ground.
- Foliage casts its shadow through a crown proxy, not its sprites: a closed lathe of about 100 triangles through the reach of the crown's sprites, so a cone crown casts a cone and a round one a ball, with leafy holes cut by a world-space noise so light still falls through in dapples (finer, more open holes; `?crowns=0` = closed). Each sprite looks up its shadow from a point moved most of the way out of its own crown towards the sun, so the proxy does not darken the crown's sunlit side while its inside stays shaded.
- One caster at every distance: a crown never changes to its own leaves' shadow near the camera. The change is seen on the ground under every tree the car comes up to, and the thin leaf shadow leaves less shade than the crown did. On WebGPU the proxy's shadow is cut into leaves instead, more towards its rim (`SPRAY` in trees/gpu/materials.ts), fixed to the ground it falls on.
- Only the nearest shadow cascade draws trees with wind and every sprite. Farther cascades draw trees as LOD1 with thinned sprites, or the impostor, with no wind, and re-render their tree casters every fourth frame, the cascades staggered so no two re-render on the same frame.
- Shadow casters are culled per cascade, on the GPU, like the main pass.
- A tree casts only when its bounding sphere can reach the sun's shadow box, which sits ahead of the camera; a tree whose shadow falls where no shadow map is costs nothing in the shadow pass.
- Shadow casters are never dithered; with one shadow level for every level, a fade never changes a tree's shadow.

## Budget

The thresholds, the hysteresis margin and the fade time are per species, with defaults, and the thresholds can be scaled by the graphics quality setting. Lower quality settings may bring the thresholds closer, but never inside the 40 m full-detail distance, and no tree is the impostor inside 80 m. The defaults hold at high quality; medium brings every tree distance to half and low to about a third, since trees are the biggest GPU cost of a forest stage.

## Debug View

- A debug toggle tints each tree by the level it draws, shows trees in a fade with the fade value, and marks trees that changed level more than twice in the last second, so flickering trees can be found in a running stage.
- It can also show foliage with lighting only and with normals only, so unlit or wrongly lit sprites and impostors can be seen at once.
