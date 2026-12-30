import { atlasKit, rect, type Pt } from '../shared/atlas-painter';
import { plainCrew, type LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint of the Saxo Kit Car's body (atlas layout in model.source.json). No lettering: the start numbers are door
 * plates and `bonnetNumber`. The flanks (|x| > 0.66, under the windows) are all on the side charts, tops of the wings included.
 */
const A = source.atlas;
const { baseCoat, K, Painter } = atlasKit(A);
type P = InstanceType<typeof Painter>;

const RED = '#c3151c';
const NAVY = '#14213f';
const WHITE = '#f0efeb';
const BLACK = '#121316';
const ORANGE = '#e4601a';
const GREY = '#2b2e33';
/** Where the front arch's flare ends on the flank (z). */
const FLARE = 0.6;

/** The band across the top of the windscreen and the rear wing. */
function bannerAndWing(p: P, color: string): void {
  p.top(
    [
      [0.18, -0.01],
      [0.16, 0.3],
      [0.12, 0.53],
      [-0.03, 0.5],
      [0, 0.4],
      [0.03, 0.2],
      [0.045, -0.01],
    ],
    color,
  );
  p.end('rear', rect(-0.02, 1.08, 0.6, 1.4), color);
}

/** Hill climb red over white doors and rear quarters, black low flanks: a red line climbs between them to the tail. */
function hillClimb(p: P): void {
  bannerAndWing(p, BLACK);
  // Bonnet: a white blade down each side with a thin red line in it.
  p.top(
    [
      [1.53, 0.326],
      [1.26, 0.388],
      [1.02, 0.422],
      [0.73, 0.449],
      [0.5, 0.465],
      [0.5, 0.647],
      [0.7, 0.59],
      [0.93, 0.527],
      [1.11, 0.482],
      [1.31, 0.43],
    ],
    WHITE,
  );
  p.top(
    [
      [1.14, 0.494],
      [0.93, 0.545],
      [0.7, 0.607],
      [0.5, 0.664],
      [0.5, 0.69],
      [0.63, 0.65],
      [0.89, 0.583],
    ],
    WHITE,
  );
  // Roof: a white line from each corner of the windscreen, narrowing to the tail.
  p.top(
    [
      [0.02, 0.44],
      [-0.14, 0.427],
      [-0.38, 0.38],
      [-0.68, 0.32],
      [-1.45, 0.2],
      [-1.45, 0.17],
      [-0.6, 0.26],
      [-0.35, 0.312],
      [-0.14, 0.355],
      [0.02, 0.367],
    ],
    WHITE,
  );
  // White from the front arch to the tail, under the door's upper line and up to the foot of the roof pillar.
  p.side(
    [
      [FLARE, 0.05],
      [FLARE, 0.61],
      [0.42, 0.634],
      [-0.19, 0.695],
      [-0.6, 0.727],
      [-0.76, 0.815],
      [-0.8, 0.95],
      [-1.35, 0.965],
      [-1.43, 0.98],
      [-1.64, 1.017],
      [-2, 1.08],
      [-2, 0.05],
    ],
    WHITE,
  );
  p.end('rear', rect(0.5, 0.93, 0.57, 1.03), WHITE);
  p.top(rect(-1.69, 0.495, -1.95, 0.66), WHITE);
  // The door's upper line: black, with red under it.
  p.side(
    [
      [FLARE, 0.594],
      [0.42, 0.62],
      [-0.19, 0.68],
      [-0.614, 0.713],
      [-0.624, 0.692],
      [-0.19, 0.659],
      [0.42, 0.594],
      [FLARE, 0.568],
    ],
    BLACK,
  );
  p.side(
    [
      [FLARE, 0.568],
      [0.42, 0.594],
      [-0.19, 0.659],
      [-0.624, 0.692],
      [-0.634, 0.675],
      [-0.19, 0.641],
      [0.42, 0.575],
      [FLARE, 0.549],
    ],
    RED,
  );
  // The low line: red, white under it, then black down to the sills and over the rear arch.
  p.side(
    [
      [0.35, 0.225],
      [0.228, 0.352],
      [-0.616, 0.432],
      [-0.694, 0.543],
      [-0.854, 0.714],
      [-1.78, 0.791],
      [-2, 0.791],
      [-2, 0.777],
      [-1.77, 0.777],
      [-0.965, 0.691],
      [-0.8, 0.532],
      [-0.704, 0.405],
      [0.193, 0.328],
      [0.293, 0.225],
    ],
    RED,
  );
  p.side(
    [
      [0.262, 0.225],
      [0.152, 0.314],
      [-0.743, 0.391],
      [-0.846, 0.533],
      [-1.003, 0.674],
      [-1.736, 0.763],
      [-2, 0.763],
      [-2, 0.05],
      [0.262, 0.05],
    ],
    BLACK,
  );
  p.side(rect(0.9, 0.05, -1.2, 0.225), BLACK);
  // Tailgate: the flank's lines run round the corner and end on a slant from the window to the lamp.
  const slant = (y: number): number => 0.43 + ((y - 0.7) * 0.145) / 0.2;
  const corner = (y0: number, y1: number, color: string): void =>
    p.end(
      'rear',
      [
        [slant(y0), y0],
        [slant(y1), y1],
        [0.8, y1],
        [0.8, y0],
      ],
      color,
    );
  corner(0.763, 0.93, WHITE);
  corner(0.777, 0.791, RED);
  corner(0.565, 0.763, BLACK);
}

/** Deep blue with orange and white arrow heads through the doors, a swoosh up the rear pillar, stripes over bonnet and roof. */
function arrows(p: P): void {
  bannerAndWing(p, BLACK);
  // Flank: arrow heads pointing forward, their tips on the door's moulding.
  p.side(
    [
      [-0.367, 0.818],
      [-0.153, 0.493],
      [-0.466, 0.235],
      [-0.531, 0.235],
      [-0.216, 0.493],
      [-0.432, 0.818],
    ],
    WHITE,
  );
  p.side(
    [
      [-0.472, 0.818],
      [-0.245, 0.493],
      [-0.55, 0.235],
      [-0.822, 0.235],
      [-0.511, 0.493],
      [-0.714, 0.818],
    ],
    ORANGE,
  );
  p.side(
    [
      [-0.763, 0.828],
      [-0.544, 0.493],
      [-0.859, 0.235],
      [-0.954, 0.235],
      [-0.645, 0.493],
      [-0.867, 0.828],
    ],
    WHITE,
  );
  p.side(
    [
      [-0.907, 0.83],
      [-0.684, 0.493],
      [-0.987, 0.235],
      [-1.229, 0.235],
      [-1.16, 0.294],
      [-0.924, 0.493],
      [-1.151, 0.83],
    ],
    ORANGE,
  );
  // Rear quarter: white round the window, orange up the pillar and round the corner on to the tailgate.
  p.side(
    [
      [-1.111, 1.285],
      [-1.209, 1.285],
      [-1.347, 1.139],
      [-1.455, 1.052],
      [-1.563, 0.939],
      [-1.579, 0.881],
      [-1.544, 0.839],
      [-1.377, 0.781],
      [-1.032, 0.623],
      [-1.17, 0.837],
      [-1.357, 0.881],
      [-1.357, 1.052],
    ],
    WHITE,
  );
  p.side(
    [
      [-1.243, 1.285],
      [-1.38, 1.139],
      [-1.495, 1.043],
      [-1.609, 0.933],
      [-1.626, 0.874],
      [-1.597, 0.835],
      [-1.455, 0.788],
      [-1.072, 0.6],
      [-1.377, 0.711],
      [-1.632, 0.788],
      [-1.79, 0.816],
      [-1.87, 0.821],
      [-1.91, 0.818],
      [-1.934, 0.813],
      [-1.96, 0.803],
      [-2, 0.785],
      [-2, 1.29],
    ],
    ORANGE,
  );
  p.end(
    'rear',
    [
      [0.57, 0.95],
      [0.57, 1.08],
      [0.5, 1.08],
      [0.529, 0.9],
      [0.395, 0.565],
      [0.442, 0.565],
      [0.459, 0.655],
      [0.477, 0.713],
      [0.5, 0.757],
      [0.523, 0.787],
      [0.545, 0.807],
      [0.558, 0.813],
      [0.57, 0.8165],
      [0.74, 0.818],
      [0.74, 0.95],
    ],
    ORANGE,
  );
  p.end(
    'rear',
    [
      [0.512, 0.91],
      [0.475, 0.91],
      [0.339, 0.565],
      [0.372, 0.565],
    ],
    WHITE,
  );
  p.top(rect(-1.5, 0.495, -1.95, 0.66), ORANGE);
  // Bonnet and nose (the two charts meet at y 0.645, z 1.52-1.54: same x there): a white line outside two orange blocks, the rear one with a white edge.
  p.top(
    [
      [1.6, 0.332],
      [0.6, 0.532],
      [0.5, 0.552],
      [0.5, 0.51],
      [0.6, 0.489],
      [1.6, 0.302],
    ],
    WHITE,
  );
  p.top(
    [
      [1.013, 0.402],
      [1.17, 0.247],
      [0.5, 0.352],
      [0.5, 0.48],
    ],
    WHITE,
  );
  p.top(
    [
      [0.985, 0.402],
      [1.105, 0.274],
      [0.5, 0.37],
      [0.5, 0.48],
    ],
    ORANGE,
  );
  p.top(
    [
      [1.1, 0.382],
      [1.6, 0.298],
      [1.6, 0.195],
      [1.232, 0.25],
    ],
    ORANGE,
  );
  p.end(
    'front',
    [
      [0.51, 0.873],
      [0.4, 0.752],
      [0.353, 0.665],
      [0.348, 0.645],
      [0.341, 0.603],
      [0.318, 0.48],
      [0.286, 0.48],
      [0.31, 0.606],
      [0.317, 0.65],
      [0.322, 0.67],
      [0.37, 0.752],
      [0.47, 0.873],
    ],
    WHITE,
  );
  p.end(
    'front',
    [
      [0.375, 0.776],
      [0.357, 0.752],
      [0.316, 0.67],
      [0.3115, 0.65],
      [0.305, 0.606],
      [0.275, 0.48],
      [0.19, 0.48],
      [0.1995, 0.606],
      [0.204, 0.643],
      [0.208, 0.67],
      [0.243, 0.752],
    ],
    ORANGE,
  );
  // Roof: a white line and an orange block from the windscreen, cut off at a slant.
  p.top(
    [
      [0.02, 0.415],
      [-0.745, 0.415],
      [-0.715, 0.38],
      [0.02, 0.38],
    ],
    WHITE,
  );
  p.top(
    [
      [0.02, 0.367],
      [-0.578, 0.367],
      [-0.505, 0.267],
      [0.02, 0.267],
    ],
    ORANGE,
  );
  p.top(
    [
      [-0.634, 0.367],
      [-0.707, 0.367],
      [-0.605, 0.267],
      [-0.53, 0.267],
    ],
    WHITE,
  );
  // Splitter and sills.
  p.end('front', rect(-0.02, 0, 1, 0.215), GREY);
  p.side(rect(1.8, 0, 1.2, 0.215), GREY);
  p.side(rect(0.9, 0.05, -1.2, 0.225), GREY);
}

/** White over a red that climbs to the tail, a dark pinstripe over it. */
function climb(p: P): void {
  // Sills level along the doors, then up over the rear arch into the tail.
  const red: Pt[] = [
    [1.8, 0.05],
    [1.8, 0.42],
    [-0.35, 0.42],
    [-1.0, 0.92],
    [-2.2, 0.92],
    [-2.2, 0.05],
  ];
  p.side(red, RED);
  p.side(
    [
      [1.8, 0.44],
      [-0.34, 0.44],
      [-0.99, 0.94],
      [-2.2, 0.94],
      [-2.2, 0.975],
      [-1.0, 0.975],
      [-0.35, 0.475],
      [1.8, 0.475],
    ],
    NAVY,
  );
  p.end('front', rect(-0.02, 0.05, 1, 0.42), RED);
  p.end('rear', rect(-0.02, 0.05, 1, 0.92), RED);
  p.end('rear', rect(-0.02, 0.94, 1, 0.975), NAVY);
  // Two lines down one side of the bonnet and roof.
  for (const [x0, x1, color] of [
    [0.22, 0.34, RED],
    [0.36, 0.4, NAVY],
  ] as const)
    p.top(rect(1.45, x0, -1.3, x1), color, false);
}

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
  const p = new Painter(ctx);
  if (info.design === 'own') hillClimb(p);
  else if (info.design === 'shards') arrows(p);
  else if (info.design === 'split') climb(p);
}

export const citroenSaxoLivery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew: (info) =>
    info.design === 'own'
      ? { main: RED, second: WHITE, third: BLACK, motif: 'stripes' }
      : info.design === 'shards'
        ? { main: info.base, second: ORANGE, third: WHITE, motif: 'stripes' }
        : info.design === 'split'
          ? { main: info.base, second: RED, third: NAVY, motif: 'stripes' }
          : plainCrew(info.base),
};
