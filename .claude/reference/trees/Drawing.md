# Drawing

## Description

Trees are opaque geometry and are ordered by the depth buffer alone. What is in front is decided per pixel by the depth test, never by the order in which trees, sprites or instances are submitted, so trees never draw over things in front of them or vanish behind things behind them.

## Passes

- Every tree level, the branch levels, the foliage sprites and the impostor, draws in the game's opaque pass with the terrain, before any transparent pass such as dust, spray, smoke, water, glass, particles or the HUD. Trees are never put in a transparent or sorted queue, so transparent effects always draw over them by their own rules.
- Sprites, instances and batches are never sorted by distance and need not be. The picture is the same whatever order they are submitted in, including whatever order GPU culling compacts them into ([Performance.mitigations](./Performance.md#mitigations)).
- Order inside the opaque pass: the depth-only pass for the foliage sprites first, then the lit pass of every tree level. On WebGPU the far crowns, the far impostors and then the trees of the canopy map draw after the ground (`FAR_ORDER` in trees/gpu/layout.ts), each depth first and then lit, so what a hill, a nearer tree or the crown in front hides is not shaded.

## Depth

- Tree passes use the game's camera projection, near and far planes, depth range and depth convention, including reversed depth if the game uses it, and the depth test that convention calls for. No tree pass turns depth testing off, writes depth with a different comparison, or uses its own projection.
- Every tree level writes depth. The alpha test discards a pixel before it writes depth, in the depth-only pass and the shadow pass too, so the holes between leaves never hide what is behind them.
- The lit pass for sprites tests less-or-equal against the prepass depth, with a small offset toward the camera, never equal: every pass computes their positions with the same function ([Foliage.wind](./Foliage.md#wind)) and the vertex position output is marked invariant, but drivers still differ in the last bit, and a missed pixel would show the background. Devices where the prepass does not pay (tile GPUs: phones, tablets), or where it fails the load check, draw sprites once, alpha-tested, with the normal depth test.
- A sprite quad is centred on its cluster, so sprites in front of the trunk hide it and sprites behind are hidden by it.
- The impostor writes a per-pixel depth from its baked depth map, so it meets the terrain and neighbouring trees where the tree would, not as a flat card; past 120 m a static impostor writes none ([Performance.mitigations](./Performance.md#mitigations)). Its quad sits at the front of the tree's bounding sphere and the written depth only ever moves away from the camera, so conservative depth keeps early depth testing on.
- All impostors are layers of one texture array, 3 a variant. Low quality keeps to 256 layers (`treePictureLayers`), every quality to what the device can do; over that, the most alike variants of a species share one (`trees/pictures.ts`), each with its own near levels and trunk.
- Both levels in a fade ([Lod.transition](./Lod.md#transition)) write their own depth through the dither, so neither draws over the other.
- The trunk's base is sunk below the terrain by the base radius, so the tree never shares a surface with the ground and never z-fights with it.
- Where a branch segment overlaps into the next one to close the gap on the outside of a bend, the overlap narrows inside the next segment, so two segments never share a surface and never z-fight. Twigs under 1 cm draw no overlap (the gap is under a pixel).

## Culling

Occlusion culling is two-phase. Trees hidden by the previous frame's depth are tested again against this frame's depth after the first draw, and drawn if visible, so a tree coming out from behind a hill or a closer tree never appears a frame late or flickers.

## WebGPU

`trees/gpu/` draws the same trees by the same rules (levels, fades, thinning, wind, light: a change here goes there in the same change):

- **Placed once.** A scatter chunk's trees go into pages of a storage buffer as the chunk streams in (`forest.ts`), and out when it is left behind.
- **Picked on the GPU.** A compute pass (`cull.ts`) steps every tree's level and fade and lists what the camera and each shadow map see; one indirect draw per variant and part shows its list. `place` runs it right before the frame, with that frame's camera.
- **Near trees piece by piece.** A second pass (`pieces.ts`) lists the leaf cards and twig rings in view, so the finer shapes cost about what a whole plain tree does ([Lod.pieces](./Lod.md#pieces)).
- **Shared shaders.** The leaf styles, and the barks, that draw the same trees share theirs (`share` in `materials.ts`): the first one builds it, so what differs (pictures, picture corners, a bark's gain) is read from the material being drawn, never written into the shader.
- **Far trees** (`far.ts`): a pass over the cells round the camera grows them from the canopy map, with the hash of `world/far-forest.ts`.
- **Impostors** are baked by a small WebGL renderer of their own: both renderers read one disk cache, so the pixels have to be the same.

## Debug

The [Lod.debugView](./Lod.md#debug-view) toggle can also show tree depth, and mark pixels where a sprite's lit pass failed the equal-depth test against its own depth pass.
