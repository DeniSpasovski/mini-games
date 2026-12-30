import { atlasKit, rect, type Pt } from '../shared/atlas-painter';
import { plainCrew, type LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint of the Abarth 500's body (atlas layout in model.source.json): the car's two own schemes and the sun strip
 * on the windscreen. `own` on white = green and red arrows over bonnet and hatch with a band and a peak along each side;
 * `own` on navy = yellow panels, rear and lower body with thin white and navy lines. Shapes are in metres: (z, y) on a
 * side, (z, x) from above, (x, y) on an end, and drawn on both halves of the car.
 */
const A = source.atlas;
const kit = atlasKit(A);
const { baseCoat, K, frontPx } = kit;

const WHITE = '#f1efea';
const GREEN = '#0f6b3c';
const RED = '#c0171d';
const YELLOW = '#f2c314';
const NAVY = '#16244d';
const BLACK = '#141517';
const MIRROR = '#24262a';

/** The second scheme's body colour; any other body colour gets the green and red one. */
export const ABARTH_NAVY = NAVY;

/** The sun strip's box on the front chart: half width, bottom and top (m). */
const STRIP = { x: 0.553, y0: 1.32, y1: 1.52 };

type Painter = InstanceType<typeof kit.Painter>;

/** The roof's colour seen from the side: everything above the line of its edge, back over the spoiler's end. */
const ROOF_SIDE: Pt[] = [
  [0.15, 1.425],
  [-0.25, 1.47],
  [-1.0, 1.455],
  [-1.28, 1.425],
  [-1.9, 1.39],
  [-1.9, 1.7],
  [0.15, 1.7],
];

/** A band of `width` along a polyline of (z, y) or (x, y) points, as a closed outline. */
function ribbon(pts: Pt[], width: number): Pt[] {
  const side = (d: number): Pt[] =>
    pts.map(([a, b], i) => {
      const [a0, b0] = pts[Math.max(i - 1, 0)];
      const [a1, b1] = pts[Math.min(i + 1, pts.length - 1)];
      const len = Math.hypot(a1 - a0, b1 - b0);
      return [a - ((b1 - b0) / len) * d, b + ((a1 - a0) / len) * d];
    });
  return [...side(width / 2), ...side(-width / 2).reverse()];
}

/** Mirror caps, whichever way their faces look. */
function mirrors(p: Painter, fill: string): void {
  p.side(rect(0.2, 1.05, 0.4, 1.2), fill);
  p.top(rect(0.2, 0.79, 0.4, 0.97), fill);
  p.end('front', rect(0.79, 1.05, 0.97, 1.2), fill);
  p.end('rear', rect(0.79, 1.05, 0.97, 1.2), fill);
}

/** White car: green and red. */
function greenAndRed(p: Painter): void {
  // Sides: a band along the doors into a peak on the rear quarter, red inside it.
  p.side(
    [
      [0.57, 0.34],
      [0.57, 0.505],
      [-0.43, 0.525],
      [-0.29, 0.34],
    ],
    GREEN,
  );
  p.side(
    [
      [-0.31, 0.34],
      [-0.76, 0.945],
      [-0.99, 0.95],
      [-0.955, 0.34],
      [-0.84, 0.34],
      [-0.85, 0.83],
      [-0.465, 0.34],
    ],
    GREEN,
  );
  p.side(
    [
      [-0.515, 0.34],
      [-0.805, 0.74],
      [-0.8, 0.34],
    ],
    RED,
  );
  // The front bumper, round the mouth and back to the arch.
  p.end('front', rect(0, 0.285, 0.98, 0.5), GREEN);
  p.side(rect(1.2, 0.285, 1.8, 0.49), GREEN);
  // Bonnet: two broad stripes with a white line between them, and a red-filled arrow either side.
  p.top(rect(0.6, 0.018, 1.6, 0.17), GREEN);
  p.top(
    [
      [1.24, 0.207],
      [0.6, 0.557],
      [0.6, 0.207],
    ],
    RED,
  );
  p.top(
    [
      [1.45, 0.147],
      [0.6, 0.57],
      [0.6, 0.73],
      [1.45, 0.265],
    ],
    GREEN,
  );
  // Roof: red with the green stripes down the middle, to the spoiler and round its edge.
  p.top(rect(-1.85, 0.205, 0.2, 0.57), RED);
  p.top(rect(-1.85, 0.018, 0.2, 0.17), GREEN);
  p.side(ROOF_SIDE, RED);
  for (const end of ['front', 'rear'] as const) {
    const y = end === 'front' ? 1.51 : 1.32;
    p.end(end, rect(0.205, y, 0.57, 1.65), RED);
    p.end(end, rect(0.018, y, 0.17, 1.65), GREEN);
  }
  // Hatch: the same arrow, pointing down.
  p.end('rear', rect(0.018, 0.63, 0.15, 1.13), GREEN);
  p.end(
    'rear',
    [
      [0.18, 1.13],
      [0.345, 1.13],
      [0.18, 0.89],
    ],
    RED,
  );
  p.end(
    'rear',
    [
      [0.375, 1.13],
      [0.53, 1.13],
      [0.21, 0.63],
      [0.14, 0.63],
      [0.14, 0.76],
    ],
    GREEN,
  );
  mirrors(p, MIRROR);
}

/** Navy car: yellow. */
function navyAndYellow(p: Painter): void {
  // Sides: everything below and behind the white line, and a flash along the tops of the doors.
  p.side(
    [
      [0.57, 0.1],
      [0.57, 0.49],
      [-0.4, 0.49],
      [-0.93, 1.09],
      [-1.3, 1.29],
      [-2.05, 1.29],
      [-2.05, 0.1],
    ],
    YELLOW,
  );
  p.side(
    [
      [0.69, 0.9],
      [0.57, 1.04],
      [-0.98, 1.08],
      [-1.12, 0.93],
    ],
    YELLOW,
  );
  p.side(
    ribbon(
      [
        [0.57, 0.49],
        [-0.4, 0.49],
        [-0.93, 1.09],
      ],
      0.032,
    ),
    WHITE,
  );
  p.side(
    [
      [-0.68, 0.47],
      [-0.77, 0.47],
      [-1.3, 1.09],
      [-1.21, 1.09],
    ],
    NAVY,
  );
  // The front bumper's lower half, with a white line over it.
  p.end('front', rect(0, 0.1, 0.98, 0.45), YELLOW);
  p.end('front', rect(0, 0.45, 0.98, 0.478), WHITE);
  p.side(rect(1.2, 0.1, 1.8, 0.45), YELLOW);
  p.side(rect(1.2, 0.45, 1.8, 0.478), WHITE);
  // Bonnet panel inside a white edge.
  p.top(
    [
      [0.6, 0],
      [0.6, 0.47],
      [1.32, 0.362],
      [1.44, 0.27],
      [1.44, 0],
    ],
    WHITE,
  );
  p.top(
    [
      [0.6, 0],
      [0.6, 0.44],
      [1.3, 0.335],
      [1.41, 0.25],
      [1.41, 0],
    ],
    YELLOW,
  );
  // Roof stripe to the spoiler.
  p.top(rect(-1.85, 0, 0.2, 0.28), WHITE);
  p.top(rect(-1.85, 0, 0.2, 0.25), YELLOW);
  p.end('front', rect(0, 1.51, 0.28, 1.65), YELLOW);
  p.end('rear', rect(0, 1.32, 0.28, 1.65), YELLOW);
  // Tail: yellow bumper and corners, a panel under the window.
  p.end('rear', rect(0, 0.1, 0.98, 0.72), YELLOW);
  p.end('rear', rect(0.47, 0.1, 0.98, 1.29), YELLOW);
  p.end(
    'rear',
    [
      [0, 0.93],
      [0.24, 0.93],
      [0.37, 1.14],
      [0, 1.14],
    ],
    YELLOW,
  );
  p.end(
    'rear',
    [
      [0.24, 0.93],
      [0.28, 0.93],
      [0.41, 1.14],
      [0.37, 1.14],
    ],
    WHITE,
  );
}

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
  const p = new kit.Painter(ctx);
  const own = info.design === 'own';
  if (own) {
    if (info.base === NAVY) navyAndYellow(p);
    else greenAndRed(p);
  }

  // Sun strip: black with white letters on the car's own schemes, white with black on a plain colour.
  const [x0, y1] = frontPx(-STRIP.x, STRIP.y0);
  const [x1, y0] = frontPx(STRIP.x, STRIP.y1);
  ctx.fillStyle = own ? BLACK : WHITE;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctx.fillStyle = own ? WHITE : BLACK;
  ctx.font = `bold italic ${Math.round(0.072 * K)}px Arial, "Liberation Sans", Helvetica, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const [cx, cy] = frontPx(0, 1.437);
  ctx.fillText('GRAVEL RALLY', cx, cy, 0.82 * K);
}

export const abarth500Livery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew: (info) => {
    if (info.design !== 'own') return plainCrew(info.base);
    return info.base === NAVY
      ? { main: NAVY, second: YELLOW, third: WHITE, motif: 'stripes' }
      : { main: WHITE, second: GREEN, third: RED, motif: 'stripes' };
  },
};
