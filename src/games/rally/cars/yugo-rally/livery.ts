import { atlasKit, rect, type Pt } from '../shared/atlas-painter';
import { plainCrew, type LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint of the Zastava Yugo Rally's body (atlas layout in model.source.json): blue, red and gold bands (`own`) or
 * teal and navy wedges with a blue tail (`shards`), and the sun strip on the windscreen. The start numbers are not
 * painted: door plates and `bonnetNumber`.
 */
const A = source.atlas;
const kit = atlasKit(A);
const { baseCoat, K, frontPx } = kit;

const WHITE = '#f1efea';
const BLUE = '#1b4193';
const RED = '#c1261f';
const GOLD = '#ad8b4b';
const INK = '#17181b';
const SHARD = {
  teal: '#238fae',
  navy: '#17306f',
  blue: '#24408c',
  lime: '#c2d530',
};

/** The sun strip's box on the front chart: half width, bottom and top (m). */
const STRIP = { x: 0.56, y0: 1.18, y1: 1.3 };

/** A band of constant width beside a line: from `d0` to `d1` metres to its right, mitred at the corners. */
function band(line: Pt[], d0: number, d1: number): Pt[] {
  const normal = (a: Pt, b: Pt): Pt => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  };
  const side = (d: number): Pt[] =>
    line.map((p, i) => {
      const n0 = normal(line[Math.max(0, i - 1)], line[Math.max(1, i)]);
      const n1 = i + 1 < line.length ? normal(line[i], line[i + 1]) : n0;
      const k = 1 + n0[0] * n1[0] + n0[1] * n1[1];
      return [
        p[0] + ((n0[0] + n1[0]) / k) * d,
        p[1] + ((n0[1] + n1[1]) / k) * d,
      ];
    });
  return [...side(d0), ...side(d1).reverse()];
}

/** On the left half of the bonnet (z, x): straight back from the grille, then out over the wing. */
const BONNET: Pt[] = [
  [1.515, 0.03],
  [1.395, 0.03],
  [0.4, 0.765],
];
/** Its bands, from the middle outwards. */
const BONNET_BANDS: [number, number, string][] = [
  [0, 0.076, BLUE],
  [0.094, 0.19, RED],
  [0.208, 0.254, GOLD],
];

function stripes(p: InstanceType<typeof kit.Painter>, base: string): void {
  // Level along the doors, from the front wheel to where the bands turn up over the rear wing.
  p.side(rect(0.66, 0.439, -0.62, 0.489), RED);
  p.side(rect(0.66, 0.293, -0.62, 0.419), BLUE);
  // The turn, over what is level behind it: white first, then the bands.
  p.side(
    [
      [-0.449, 0.489],
      [-0.558, 0.489],
      [-0.561, 0.495],
      [-0.558, 0.51],
      [-0.819, 0.872],
      [-1.4, 0.872],
      [-1.4, 0.1],
      [-0.44, 0.1],
      [-0.44, 0.293],
      [-0.5, 0.293],
      [-0.5, 0.42],
      [-0.549, 0.42],
      [-0.549, 0.439],
    ],
    base,
  );
  p.side(
    [
      [0.66, 0.51],
      [0.66, 0.546],
      [-0.477, 0.546],
      [-0.729, 0.872],
      [-0.819, 0.872],
      [-0.558, 0.51],
    ],
    GOLD,
  );
  p.side(rect(0.66, 0.439, -0.549, 0.489), RED);
  p.side(rect(0.66, 0.293, -0.56, 0.419), BLUE);
  p.side(
    [
      [-0.5, 0.419],
      [-0.561, 0.495],
      [-0.846, 0.872],
      [-1.034, 0.872],
      [-0.553, 0.1],
      [-0.42, 0.1],
      [-0.531, 0.293],
      [-0.5, 0.293],
    ],
    BLUE,
  );
  p.side(
    [
      [-0.535, 0.1],
      [-1.058, 0.872],
      [-1.32, 0.95],
      [-1.49, 1.19],
      [-1.75, 1.19],
      [-1.63, 1.03],
      [-0.92, 0.222],
      [-0.92, 0.1],
    ],
    RED,
  );
  // Blue again on the rear pillar, above the window's corner.
  p.side(
    [
      [-1.05, 1.32],
      [-1.55, 1.32],
      [-1.468, 1.198],
      [-1.29, 0.947],
      [-1.05, 0.95],
    ],
    BLUE,
  );
  for (const [d0, d1, color] of BONNET_BANDS) {
    p.top(band(BONNET, d0, d1), color, false);
    // Down the bonnet's lip, and on the apron under the bumper.
    p.end('front', rect(0.03 + d0, 0.66, 0.03 + d1, 0.95), color, false);
    p.end('front', rect(0.03 + d0, 0.1, 0.03 + d1, 0.325), color, false);
  }
  // They end at the bonnet's edge.
  p.top(rect(0.4, 0.607, 1.8, 0.95), base, false);
  // Roof: one pair, on the same side.
  p.top(rect(0.08, 0.165, -1.36, 0.245), BLUE, false);
  p.top(rect(0.08, 0.262, -1.36, 0.345), RED, false);
}

function shards(p: InstanceType<typeof kit.Painter>): void {
  const { teal, navy, blue, lime } = SHARD;
  // The blue tail behind the slanting line, with its lower edge from the wheel up to the lamps.
  p.side(
    [
      [-0.98, 0.45],
      [-1.514, 1.21],
      [-1.75, 1.21],
      [-1.9, 0.9],
      [-1.9, 0.76],
      [-1.68, 0.665],
      [-1.4, 0.575],
      [-1.2, 0.45],
    ],
    blue,
  );
  p.side(
    [
      [-1.2, 0.99],
      [-1.4, 1.27],
      [-1.55, 1.27],
      [-1.5, 1.19],
      [-1.3, 0.91],
    ],
    teal,
  );
  // The teal quarter between the line and the chevron.
  p.side(
    [
      [-0.81, 0.9],
      [-1.303, 0.9],
      [-0.935, 0.36],
      [-0.6, 0.45],
      [-0.67, 0.65],
    ],
    teal,
  );
  p.side(
    [
      [-0.69, 0.9],
      [-0.805, 0.9],
      [-0.86, 0.872],
      [-0.735, 0.7],
      [-0.6, 0.7],
    ],
    lime,
  );
  // Doors: a wedge that opens towards the rear, navy under it down to the skirt.
  p.side(
    [
      [0.52, 0.31],
      [-0.66, 0.752],
      [-0.6, 0.55],
    ],
    teal,
  );
  p.side(
    [
      [0.66, 0.24],
      [-0.57, 0.531],
      [-1.05, 0.265],
      [-1.05, 0.1],
      [0.66, 0.1],
    ],
    navy,
  );
  p.side(
    [
      [-0.62, 0.503],
      [-1.05, 0.262],
      [-1.05, 0.215],
      [-0.7, 0.4],
    ],
    teal,
  );
  p.side(
    [
      [-0.4, 0.1],
      [-0.523, 0.293],
      [-0.8, 0.293],
      [-0.69, 0.1],
    ],
    lime,
  );
  const chevron: Pt[] = [
    [-0.84, 0.76],
    [-0.655, 0.563],
    [-1.05, 0.34],
  ];
  p.side(band(chevron, -0.022, 0.066), WHITE);
  p.side(band(chevron, 0, 0.044), INK);
  p.side(
    band(
      [
        [-1.0, 0.456],
        [-1.535, 1.24],
      ],
      -0.011,
      0.011,
    ),
    WHITE,
  );
  p.side(
    band(
      [
        [0.66, 0.262],
        [-0.575, 0.54],
        [-0.665, 0.77],
      ],
      -0.01,
      0.01,
    ),
    WHITE,
  );

  // Bonnet, roof and tail: a teal and a navy line on each side, the navy one growing into a block at the windscreen.
  for (const [x0, x1, color] of [
    [0.3, 0.345, teal],
    [0.362, 0.395, navy],
  ] as const) {
    p.top(rect(0.3, x0, 1.515, x1), color);
    p.end('front', rect(x0, 0.66, x1, 0.95), color);
    p.top(rect(0.08, x0, -1.9, x1), color);
    p.end('rear', rect(x0, 0.35, x1, 0.46), color);
  }
  p.end('rear', rect(0.3, 0.735, 0.345, 1.35), teal);
  p.end('rear', rect(0.362, 0.735, 0.95, 1.07), blue);
  p.top(rect(-1.45, 0.362, -1.95, 0.95), blue);
  p.top(
    [
      [0.89, 0.38],
      [0.79, 0.61],
      [0.4, 0.61],
      [0.4, 0.38],
    ],
    blue,
  );
  p.end('front', rect(-0.34, 0.1, 0.34, 0.208), lime, false);
}

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
  const p = new kit.Painter(ctx);
  if (info.design === 'own') stripes(p, info.base);
  if (info.design === 'shards') shards(p);

  // Sun strip: white with dark letters.
  const [x0, y1] = frontPx(-STRIP.x, STRIP.y0);
  const [x1, y0] = frontPx(STRIP.x, STRIP.y1);
  ctx.fillStyle = WHITE;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctx.fillStyle = info.design === 'shards' ? SHARD.navy : INK;
  ctx.font = `bold italic ${Math.round((0.056 * K) / 0.72)}px Arial, "Liberation Sans", Helvetica, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const [cx, cy] = frontPx(0, 1.235);
  ctx.fillText('GRAVEL RALLY', cx, cy, 0.82 * K);
}

export const yugoRallyLivery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew: (info) => {
    if (info.design === 'shards')
      return {
        main: info.base,
        second: SHARD.blue,
        third: SHARD.teal,
        motif: 'slant',
      };
    return info.design === 'own'
      ? { main: info.base, second: BLUE, third: RED, motif: 'stripes' }
      : plainCrew(info.base);
  },
};
