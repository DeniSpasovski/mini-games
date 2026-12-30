import { atlasKit, rect, type Pt } from '../shared/atlas-painter';
import { plainCrew, type LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint of the Renault Clio's body (atlas layout in model.source.json): the `own` design is the blue and yellow
 * flash with hash stripes on the rear quarters, a smaller one on the bonnet and tailgate, and yellow accents on the
 * front flares. The start numbers are not painted: door plates.
 */
const A = source.atlas;
const kit = atlasKit(A);
const { baseCoat, K } = kit;

const BLUE = '#1855a6';
const YELLOW = '#f2c417';
const DARK = '#24262a';

/** Points (z, y) read off a side view of the real car: both flanks. */
const SIDE: Record<string, Pt[]> = {
  sill: [
    [-0.083, 0.267],
    [-0.158, 0.336],
    [-0.638, 0.387],
    [-0.553, 0.268],
  ],
  slash: [
    [-0.492, 0.389],
    [-0.697, 0.633],
    [-1.209, 0.679],
    [-1.09, 0.593],
    [-0.697, 0.438],
    [-0.603, 0.394],
  ],
  low: [
    [-0.62, 0.319],
    [-0.689, 0.368],
    [-1.187, 0.566],
    [-1.04, 0.33],
  ],
  upper: [
    [-1.054, 0.676],
    [-1.162, 0.845],
    [-1.499, 0.894],
    [-1.342, 0.67],
    [-1.239, 0.615],
    [-1.09, 0.593],
    [-1.211, 0.676],
    [-1.228, 0.681],
  ],
  h1: [
    [-0.722, 0.654],
    [-0.819, 0.799],
    [-0.855, 0.803],
    [-0.764, 0.654],
  ],
  h2: [
    [-0.809, 0.659],
    [-0.908, 0.816],
    [-0.964, 0.821],
    [-0.868, 0.662],
  ],
  h3: [
    [-0.908, 0.666],
    [-0.99, 0.825],
    [-1.114, 0.835],
    [-1.008, 0.673],
  ],
  h4: [
    [-1.419, 0.739],
    [-1.541, 0.9],
    [-1.61, 0.913],
    [-1.466, 0.752],
  ],
  h5: [
    [-1.598, 0.819],
    [-1.654, 0.916],
    [-1.711, 0.93],
    [-1.641, 0.825],
  ],
  tip: [
    [-1.417, 0.705],
    [-1.501, 0.752],
    [-1.767, 0.874],
    [-1.656, 0.721],
  ],
};
/** The bonnet's flash, (z, x): across the car, not mirrored. */
const BONNET: Record<string, Pt[]> = {
  left: [
    [1.429, -0.606],
    [1.275, -0.192],
    [1.371, -0.257],
    [1.378, -0.212],
    [1.433, -0.248],
  ],
  right: [
    [1.42, -0.224],
    [1.197, 0.292],
    [1.195, 0.384],
    [1.191, 0.294],
    [1.129, 0.409],
    [1.116, 0.335],
    [1.01, 0.5],
    [1.405, 0.202],
  ],
  yellow: [
    [1.368, -0.252],
    [1.146, -0.075],
    [1.113, 0.331],
    [1.161, 0.264],
    [1.243, 0.032],
    [1.345, -0.206],
  ],
};
/** The small copy on the tailgate's right, (x, y). */
const TAIL: Record<string, Pt[]> = {
  yellow: [
    [-0.154, 0.609],
    [-0.198, 0.69],
    [-0.416, 0.712],
    [-0.362, 0.669],
    [-0.238, 0.609],
  ],
  blue: [
    [-0.348, 0.715],
    [-0.4, 0.81],
    [-0.54, 0.84],
    [-0.446, 0.692],
    [-0.364, 0.663],
    [-0.426, 0.72],
  ],
  low: [
    [-0.314, 0.607],
    [-0.428, 0.672],
    [-0.388, 0.607],
  ],
  h1: [
    [-0.204, 0.697],
    [-0.244, 0.778],
    [-0.258, 0.78],
    [-0.222, 0.699],
  ],
  h2: [
    [-0.237, 0.701],
    [-0.282, 0.786],
    [-0.305, 0.791],
    [-0.261, 0.703],
  ],
  h3: [
    [-0.284, 0.708],
    [-0.328, 0.798],
    [-0.376, 0.806],
    [-0.328, 0.711],
  ],
  sm: [
    [-0.506, 0.752],
    [-0.552, 0.841],
    [-0.604, 0.854],
    [-0.58, 0.809],
    [-0.55, 0.776],
  ],
  tip: [
    [-0.482, 0.712],
    [-0.51, 0.739],
    [-0.566, 0.769],
    [-0.626, 0.811],
    [-0.622, 0.779],
    [-0.596, 0.746],
    [-0.558, 0.729],
  ],
};

function graphics(p: InstanceType<typeof kit.Painter>): void {
  const blue = (k: string) => k !== 'slash' && k !== 'tip' && k !== 'yellow';
  for (const [k, pts] of Object.entries(SIDE))
    p.side(pts, blue(k) ? BLUE : YELLOW);
  for (const [k, pts] of Object.entries(BONNET))
    p.top(pts, blue(k) ? BLUE : YELLOW, false);
  for (const [k, pts] of Object.entries(TAIL))
    p.end('rear', pts, blue(k) ? BLUE : YELLOW, false);
  // The accent on the shoulder of each front wing, just under the bonnet's edge.
  p.side(
    [
      [1.13, 0.674],
      [1.135, 0.696],
      [0.815, 0.735],
      [0.81, 0.712],
    ],
    YELLOW,
  );
  // The bonnet duct's yellow lip, and the yellow mesh half of the louvre beside it.
  p.top(rect(0.828, -0.352, 0.905, 0.004), YELLOW, false);
  p.top(rect(1.23, 0.342, 1.39, 0.444), YELLOW, false);
  for (const z of [1.25, 1.28, 1.31, 1.34, 1.37])
    p.top(rect(z, 0.345, z + 0.006, 0.441), DARK, false);
}

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
  const p = new kit.Painter(ctx);
  // The dark panel between the tail lamps, in every paint.
  p.end('rear', rect(-0.48, 0.542, 0.48, 0.6), DARK, false);
  p.end('rear', rect(-0.078, 0.55, 0.078, 0.615), DARK, false); // the handle's recess
  // The bonnet duct's slot, in every paint.
  const slot = () => p.top(rect(0.848, -0.335, 0.876, -0.012), DARK, false);
  if (info.design === 'own') graphics(p);
  slot(); // over the own design's yellow lip
}

export const renaultClioLivery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew: (info) =>
    info.design === 'own'
      ? { main: '#262a31', second: '#333a46', third: '#565d68', motif: 'slant' }
      : plainCrew(info.base),
};
