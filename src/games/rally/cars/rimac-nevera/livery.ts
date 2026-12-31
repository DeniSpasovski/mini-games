import { atlasKit, type Pt } from '../shared/atlas-painter';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

const A = source.atlas;
const { K, baseCoat, Painter } = atlasKit(A);

/** Two-tone paint, side (z, y): the line runs along the door's crease into the scoop, then on behind the rear wheel. */
const LOWER: Pt[] = [
  [1.3, 0],
  [1.3, 0.3],
  [1.1, 0.6],
  [0.95, 0.635],
  [0.82, 0.625],
  [0.66, 0.665],
  [0.5, 0.69],
  [0.2, 0.71],
  [0, 0.7],
  [-0.2, 0.68],
  [-0.4, 0.645],
  [-0.55, 0.6],
  [-1, 0.58],
  [-2.6, 0.58],
  [-2.6, 0],
];
/** The front splitter on the front chart (x, y), below the grille's surround (model.source.json `chartBoxes`). */
const SPLITTER: Pt[] = [
  [0, 0],
  [0, 0.172],
  [0.25, 0.174],
  [0.33, 0.19],
  [0.4, 0.24],
  [0.93, 0.24],
  [0.93, 0.6],
  [1.1, 0.6],
  [1.1, 0],
];
/** The wing on the rear chart (x, y). */
const WING: Pt[] = [
  [0, 0.8],
  [0, 0.87],
  [0.8, 0.87],
  [0.8, 0.8],
];
/** The thin bright line under the grille of the two-tone car (x, y). */
const LIP: Pt[] = [
  [0, 0.172],
  [0, 0.188],
  [0.24, 0.191],
  [0.315, 0.207],
  [0.384, 0.283],
  [0.49, 0.381],
  [0.499, 0.373],
  [0.398, 0.268],
  [0.329, 0.19],
  [0.25, 0.174],
];

/** Rimac Nevera: plain paint, or two-tone (`lower`); `parts` = the wing. The model has no graphics (door lettering dropped). */
export const rimacNeveraLivery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint(ctx, info) {
    baseCoat(ctx, info.base);
    const p = new Painter(ctx);
    if (info.lower) {
      p.side(LOWER, info.lower);
      p.end('front', SPLITTER, info.lower);
      p.end(
        'rear',
        [
          [0, 0],
          [0, 0.58],
          [1.1, 0.58],
          [1.1, 0],
        ],
        info.lower,
      );
      p.end('front', LIP, info.caliper ?? info.base);
    }
    if (info.parts) p.end('rear', WING, info.parts);
  },
};
