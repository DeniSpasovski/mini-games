import { atOnce } from '../../engine/slices';
import { atlasKit, rect, type Pt } from '../shared/atlas-painter';
import { bimmerLivery } from '../shared/designs/bimmer';
import type { LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import girth from './girth.json';
import source from './model.source.json';

/**
 * Runtime paint for the Bimmer M3 BODY (the livery atlas written by stl-to-glb.mjs): the liveries it shares with the GT2
 * (`shared/designs/`) or one plain colour. Lamps, grille, louvres, glass, wing... are separate parts with their own
 * materials (`parts` in model.source.json -> cars/shared/part-materials.ts), so nothing painted here reaches them.
 * All coordinates are model space (metres, +x = car's left).
 */
const A = source.atlas;
const kit = atlasKit(A);
const { K, matteRect } = kit;

/**
 * The flag livery's bonnet shape: from the raised centre section's edge (the diagonal crease, headlight -> A pillar,
 * through the louvre) out to the end of the bonnet (the line along the fender top), front edge on the bonnet's lip above the
 * headlight.
 * Measured on 800 / 1100 px/m top renders of the GLB. The crease walls inside it are sent to the top chart by
 * `atlas.chartBoxes` (model.source.json).
 */
const HOOD: Pt[] = [
  // INNER edge = the bonnet's diagonal crest (convex ridge, headlight -> windscreen), measured on a top-down
  // curvature map of the GLB (800 px/m, 5 cm steps): x = 0.64 - 0.264 (z - 1.0) from z 1.0 to 1.95
  [2.005, 0.378], // front end: the same straight line on to the lip
  [1.9, 0.405],
  [1.7, 0.461],
  [1.5, 0.514],
  [1.3, 0.562],
  [1.1, 0.614],
  [1.0, 0.64],
  [0.9, 0.668], // rear end: the bonnet's rear edge at the cowl
  // OUTER edge = the seam groove between bonnet and fender (concave minimum, same map), the end of the bonnet
  [0.9, 0.771],
  [1.0, 0.774],
  [1.1, 0.771],
  [1.2, 0.767],
  [1.35, 0.762],
  [1.45, 0.757],
  [1.55, 0.752],
  [1.65, 0.745],
  [1.72, 0.738],
  [1.8, 0.732],
  // FRONT edge = the lip (last top face of each x column), run 6 mm over it into the gap above the lamp
  [1.855, 0.732],
  [1.881, 0.68],
  [1.908, 0.62],
  [1.934, 0.56],
  [1.96, 0.5],
  [1.99, 0.44],
];

const { paintSteps, crew } = bimmerLivery(kit, {
  girth,
  team: 'flag',
  blocks: { rearX: 0.5, lidX: 0.44, lidSideY: 0.7, lidY: 0.84, lidArch: 0.05 },
  tricolour: { y: 0.44, h: 0.07, z: [-2.08, 1.4], w: 0.08, x: 0.05 },
  flag: {
    // door shut lines z 0.83 / -0.33, belt y 0.95
    split: (y) => 0.3 - 0.79 * (y - 0.15),
    // The side / rear seam (the side chart ends at z -2.22 .. -2.39 beside the lamps) stays inside the last column.
    tail: { z: -1.42, cell: 0.11, cols: 8 },
    // Moved 2 cm back from the grid's -2.08: that put it on the curved lip under the tail lamp's lower-front corner (the
    // lamp starts at z -2.075), where it showed as a blue tooth. At -2.10 the light-blue cell meets the lamp's front edge.
    edge: { col: 6, z: -2.1 },
    // Tail lamps y 0.662 - 0.841; the bumper ledge (y ~0.5, row 3) is on the top chart's outer cell too, so rows 3 and 7
    // have the same parity and colour.
    rows: [0, 0.2, 0.31, 0.42, 0.53, 0.662, 0.75, 0.841],
    firstCol: [3, 4, 3, 4, 3, 2, 1, 2],
    // Column 7 is behind the lamp except a sliver at its top front corner (groove at z -2.17 .. -2.19).
    lampLast: 6,
    colsX: [0.62, 0.51, 0.4],
    crestSeal: 0.82,
    roofX: 0.42,
    // The disc on the boot lid: its side facets read the side chart just behind the flanks.
    bare: rect(-2.3, 0.9, -2.45, 0.96),
    hood: { shape: HOOD, flagZ: 1.35 },
  },
});

function* steps(
  ctx: CanvasRenderingContext2D,
  info: LiveryInfo,
): Generator<void, void> {
  yield* paintSteps(ctx, info);
  // Wheel-well liner (converter `wheels.liner`) maps to this texel patch: black + matte like every car's arches.
  ctx.fillStyle = '#000';
  ctx.fillRect(...matteRect);
}

export const bimmerM3Atlas: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  matteRect,
  layout: A,
  paint: (ctx, info) => atOnce(steps(ctx, info)),
  paintSteps: steps,
  crew,
};
