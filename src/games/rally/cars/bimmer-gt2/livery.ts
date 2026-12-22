import { atlasKit, type Pt } from '../shared/atlas-painter';
import { bimmerLivery } from '../shared/designs/bimmer';
import type { CarAtlas } from '../shared/types';
import girth from './girth.json';
import source from './model.source.json';

/**
 * Runtime paint for the Bimmer GT2 BODY (imported GLB, atlas layout in model.source.json): the liveries it shares with the
 * M3 (`shared/designs/`) or one plain colour. Glass, lamps, grille, wing, splitter and diffuser are separate parts with
 * their own materials (`gltf.parts` in model.source.json), so nothing painted here can reach them.
 */
const A = source.atlas;
const kit = atlasKit(A);
const { K } = kit;

/** The flag livery's bonnet shape (z, |x|): between the bonnet's outer crease and its shut line, behind the headlamps. */
const HOOD: Pt[] = [
  [2.05, 0.34],
  [1.7, 0.45],
  [1.4, 0.53],
  [1.1, 0.6],
  [0.85, 0.66],
  [0.85, 0.77],
  [1.1, 0.77],
  [1.4, 0.76],
  [1.6, 0.74],
  [1.75, 0.68],
  [1.9, 0.55],
];

const { paint, crew } = bimmerLivery(kit, {
  girth,
  team: 'blocks',
  blocks: { rearX: 0.5, lidX: 0.44, lidSideY: 0.7, lidY: 0.84, lidArch: 0.05 },
  tricolour: { y: 0.44, h: 0.07, z: [-2.02, 1.4], w: 0.08, x: 0.05 },
  flag: {
    split: (y) => 0.3 - 0.79 * (y - 0.15),
    tail: { z: -1.42, cell: 0.11, cols: 8 },
    rows: [0, 0.2, 0.32, 0.44, 0.56, 0.68, 0.75, 0.83],
    firstCol: [3, 4, 3, 4, 3, 2, 1, 2],
    colsX: [0.64, 0.53, 0.42],
    crestSeal: 0.81,
    roofX: 0.42,
    hood: { shape: HOOD, flagZ: 1.35 },
  },
});

export const bimmerGt2Livery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew,
};
