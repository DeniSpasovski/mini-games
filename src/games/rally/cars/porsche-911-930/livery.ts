import { atlasKit, rect, type Pt } from '../shared/atlas-painter';
import type { LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint for the Porsche 911 (930) BODY (imported GLB, atlas layout in model.source.json). Glass, lamps, trim and the
 * cockpit are separate parts (`gltf.parts` in model.source.json), so nothing painted here can reach them. Shapes only, no logos
 * or lettering: racing stripes over the middle of the car and between the wheels, in three colours or as one edged stripe.
 */
const A = source.atlas;
const { baseCoat, B, K, Painter } = atlasKit(A);

const RED = '#cf2027';
const LIGHT_BLUE = '#4aa3df';
const DARK_BLUE = '#17265c';
const ORANGE = '#ee6a1c';

/** Stripes of a livery: `over` = the half widths over bonnet, roof and tail, widest first; `flank` = [lower, upper edge] (y). */
interface Stripes {
  over: [number, string][];
  flank: [number, number, string][];
}
const STRIPES: Partial<Record<LiveryInfo['design'], Stripes>> = {
  own: {
    over: [
      [0.27, DARK_BLUE],
      [0.18, LIGHT_BLUE],
      [0.09, RED],
    ],
    flank: [
      [0.35, 0.41, DARK_BLUE],
      [0.41, 0.47, LIGHT_BLUE],
      [0.47, 0.53, RED],
    ],
  },
  stripe: {
    over: [
      [0.235, DARK_BLUE],
      [0.205, ORANGE],
    ],
    flank: [
      [0.35, 0.47, ORANGE],
      [0.47, 0.49, DARK_BLUE],
    ],
  },
};
/** The flank stripes run from inside the front wheel arch to inside the rear one (z). */
const FLANK: Pt = [1.15, -0.62];

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
  const stripes = STRIPES[info.design];
  if (!stripes) return;
  const P = new Painter(ctx);
  // Straight in x, so the front, top and rear charts meet without any fitting.
  for (const [x, color] of stripes.over) {
    P.top(rect(B.z[0], 0, B.z[1], x), color);
    for (const end of ['front', 'rear'] as const)
      P.end(end, rect(0, B.y[0], x, B.y[1]), color);
  }
  for (const [y0, y1, color] of stripes.flank)
    P.side(rect(FLANK[1], y0, FLANK[0], y1), color);
}

export const porscheLivery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew: (info) => ({
    main: info.base,
    second: DARK_BLUE,
    third: info.design === 'stripe' ? ORANGE : RED,
    motif: 'stripes',
  }),
};
