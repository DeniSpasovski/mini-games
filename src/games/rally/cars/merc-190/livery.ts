import { atlasKit, rect, type Pt } from '../shared/atlas-painter';
import type { CrewLivery, LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint for the Mercedes 190E BODY (imported GLB, atlas layout in model.source.json): one plain colour, or one of its
 * six touring-car / grand-prix inspired liveries. No lettering or logos. Glass, lamps, trim and the cockpit are separate parts
 * (`gltf.parts` in model.source.json), so nothing painted here can reach them.
 *
 * Shapes are in model space (m). Colours that have to meet across charts are level in y (sides to nose / tail) or straight in x
 * (nose, bonnet, roof, boot).
 */
const A = source.atlas;
const kit = atlasKit(A);
const { K, B, CH, baseCoat, Painter } = kit;

type P = InstanceType<typeof Painter>;

/** The wing on the side chart, which all its faces read (`atlas.chartBoxes`). */
const WING: Pt[] = rect(B.z[0], 1.03, -1.9, B.y[1]);

/** A line of width `w` through `pts`, as one polygon (in whatever plane the points are in). */
function strip(pts: Pt[], w: number): Pt[] {
  const up: Pt[] = [];
  const down: Pt[] = [];
  pts.forEach(([a, b], i) => {
    const [a0, b0] = pts[Math.max(0, i - 1)];
    const [a1, b1] = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(a1 - a0, b1 - b0) || 1;
    const na = (-(b1 - b0) / len) * (w / 2);
    const nb = ((a1 - a0) / len) * (w / 2);
    up.push([a + na, b + nb]);
    down.push([a - na, b - nb]);
  });
  return [...up, ...down.reverse()];
}

/** Everything below `y` on the sides, nose and tail in one colour. */
function skirt(p: P, y: number, color: string): void {
  p.side(rect(B.z[0], B.y[0], B.z[1], y), color);
  p.end('front', rect(0, B.y[0], B.x[1], y), color);
  p.end('rear', rect(0, B.y[0], B.x[1], y), color);
}

/** A stripe from nose to tail between |x| `x0` and `x1`, on both halves of the car. */
function lengthwise(p: P, x0: number, x1: number, color: string): void {
  p.top(rect(B.z[0], x0, B.z[1], x1), color);
  for (const end of ['front', 'rear'] as const)
    p.end(end, rect(x0, B.y[0], x1, B.y[1]), color);
}

/** A fill along the car's length on the three long charts: `stops` are [z, colour], nose to tail. */
function fadeAlong(
  ctx: CanvasRenderingContext2D,
  stops: [number, string][],
): void {
  const [z1, z0] = [stops[0][0], stops[stops.length - 1][0]];
  const charts = [
    { at: CH.left, px: (z: number) => B.z[1] - z, h: B.y[1] - B.y[0] },
    { at: CH.right, px: (z: number) => z - B.z[0], h: B.y[1] - B.y[0] },
    { at: CH.top, px: (z: number) => B.z[1] - z, h: B.x[1] - B.x[0] },
  ];
  for (const { at, px, h } of charts) {
    const x = (z: number) => (at[0] + px(z)) * K;
    const g = ctx.createLinearGradient(x(z1), 0, x(z0), 0);
    for (const [z, color] of stops) g.addColorStop((z1 - z) / (z1 - z0), color);
    ctx.fillStyle = g;
    ctx.fillRect(at[0] * K, at[1] * K, (B.z[1] - B.z[0]) * K, h * K);
  }
  for (const [end, color] of [
    [CH.front, stops[0][1]],
    [CH.rear, stops[stops.length - 1][1]],
  ] as const) {
    ctx.fillStyle = color;
    ctx.fillRect(
      end[0] * K,
      end[1] * K,
      (B.x[1] - B.x[0]) * K,
      (B.y[1] - B.y[0]) * K,
    );
  }
}

const PIN = { silver: '#c4c9d0', red: '#d8361f' };

/** Black with fine silver lines raked along the flanks and fanned over the bonnet, silver sills with a red edge. */
function grid(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
  const p = new Painter(ctx);
  for (let z = -3.2; z < 2.4; z += 0.14)
    p.side(
      strip(
        [
          [z + 0.62, 0.42],
          [z, 1.45],
        ],
        0.008,
      ),
      PIN.silver,
    );
  // Over the top the lines run lengthwise and draw together toward the nose.
  for (let x = 0.07; x < 0.9; x += 0.13) {
    const pts: Pt[] = [];
    for (let z = B.z[0]; z <= B.z[1] + 0.01; z += 0.1) {
      const t = Math.min(1, Math.max(0, (z - 0.2) / 1.75));
      pts.push([z, x * (1 - 0.34 * t * t)]);
    }
    p.top(strip(pts, 0.008), PIN.silver);
    for (const [end, k] of [
      ['front', 0.66],
      ['rear', 1],
    ] as const)
      p.end(end, rect(x * k - 0.004, 0.42, x * k + 0.004, B.y[1]), PIN.silver);
  }
  skirt(p, 0.45, PIN.silver);
  p.side(WING, info.base);
  p.side(rect(B.z[0], 0.45, B.z[1], 0.475), PIN.red);
  for (const end of ['front', 'rear'] as const)
    p.end(end, rect(0, 0.45, B.x[1], 0.475), PIN.red);
}

const SPLIT = { yellow: '#f2c100', green: '#1d7a45', red: '#c9222c' };

/** White over yellow: the yellow climbs from the front sill to the tail under a green and a red line. */
function split(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
  const p = new Painter(ctx);
  const edge = (lift: number): Pt[] => [
    [B.z[1], 0.48 + lift],
    [0.45, 0.48 + lift],
    [-1.05, 0.74 + lift],
    [B.z[0], 0.74 + lift],
  ];
  p.side([...edge(0), [B.z[0], B.y[0]], [B.z[1], B.y[0]]], SPLIT.yellow);
  p.side(strip(edge(0.022), 0.044), SPLIT.green);
  p.side(strip(edge(0.085), 0.036), SPLIT.red);
  for (const [end, y] of [
    ['front', 0.48],
    ['rear', 0.74],
  ] as const) {
    p.end(end, rect(0, B.y[0], B.x[1], y), SPLIT.yellow);
    p.end(end, rect(0, y, B.x[1], y + 0.044), SPLIT.green);
    p.end(end, rect(0, y + 0.067, B.x[1], y + 0.103), SPLIT.red);
  }
  lengthwise(p, 0.36, 0.43, SPLIT.green);
  lengthwise(p, 0.455, 0.49, SPLIT.red);
  p.side(WING, info.base);
}

const RIBBON = { lime: '#d9d62c', pale: '#f1efd6' };

/** Dark green with a yellow sweep rising over the doors, a pale ribbon inside it, and a yellow chin. */
function ribbons(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
  const p = new Painter(ctx);
  const sweep: Pt[] = [
    [B.z[1], 0.4],
    [0.9, 0.4],
    [0.2, 0.43],
    [-0.5, 0.52],
    [-1.2, 0.68],
    [-1.8, 0.87],
    [B.z[0], 0.98],
  ];
  p.side([...sweep, [B.z[0], B.y[0]], [B.z[1], B.y[0]]], RIBBON.lime);
  p.side(
    strip(
      sweep.map(([z, y]): Pt => [z, y + 0.07]),
      0.05,
    ),
    RIBBON.pale,
  );
  p.side(
    strip(
      sweep.map(([z, y]): Pt => [z, y + 0.135]),
      0.022,
    ),
    RIBBON.lime,
  );
  p.end('front', rect(0, B.y[0], B.x[1], 0.4), RIBBON.lime);
  p.end('rear', rect(0, B.y[0], B.x[1], 0.98), RIBBON.lime);
  p.end('rear', rect(0, 1.025, B.x[1], 1.075), RIBBON.pale);
  p.side(WING, info.base);
  // Bonnet: two tapering blades from the screen corners to the nose.
  p.top(
    [
      [0.8, 0.5],
      [0.8, 0.66],
      [1.95, 0.4],
      [1.95, 0.34],
    ],
    RIBBON.lime,
  );
  p.top(
    [
      [0.8, 0.4],
      [0.8, 0.45],
      [1.95, 0.3],
      [1.95, 0.28],
    ],
    RIBBON.pale,
  );
  p.top(rect(B.z[0], 0, -2.22, B.x[1]), RIBBON.lime);
}

const GOLD = '#c7a24a';

/** Black with double gold pinstripes: round the flanks under the windows, along the sills and over the car. */
function pinline(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
  const p = new Painter(ctx);
  for (const [y, h] of [
    [0.69, 0.026],
    [0.735, 0.01],
    [0.4, 0.014],
  ]) {
    p.side(rect(B.z[0], y, B.z[1], y + h), GOLD);
    for (const end of ['front', 'rear'] as const)
      p.end(end, rect(0, y, B.x[1], y + h), GOLD);
  }
  lengthwise(p, 0.55, 0.576, GOLD);
  lengthwise(p, 0.6, 0.61, GOLD);
  p.side(WING, info.base);
}

const ARROW = { red: '#e32a1c', black: '#141417' };

/** White with a red arrow head on the bonnet and a red wedge running back from the front wheel to the whole tail. */
function arrow(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
  const p = new Painter(ctx);
  // Sides: a point behind the front arch, opening to the full height of the rear quarter.
  const upper: Pt[] = [
    [0.75, 0.42],
    [-0.45, 0.66],
    [-1.55, 0.97],
    [-1.75, 1.0],
    [B.z[0], 1.0],
  ];
  const wedge: Pt[] = [...upper, [B.z[0], B.y[0]], [0.75, B.y[0]]];
  p.side(wedge, ARROW.red);
  p.side(rect(0.75, B.y[0], B.z[1], 0.42), ARROW.red);
  p.side(
    strip(
      upper.map(([z, y]): Pt => [z, y + 0.045]),
      0.024,
    ),
    ARROW.black,
  );
  p.end('front', rect(0, B.y[0], B.x[1], 0.42), ARROW.red);
  p.end('rear', rect(0, B.y[0], B.x[1], 1.0), ARROW.red);
  p.end('rear', rect(0, 1.033, B.x[1], 1.057), ARROW.black);
  p.side(WING, ARROW.red);
  p.top(rect(B.z[0], 0, -1.78, B.x[1]), ARROW.red);
  // Bonnet: the arrow head points at the grille, its barbs at the screen corners.
  const head: Pt[] = [
    [1.86, 0],
    [0.82, 0.66],
    [0.82, 0.4],
    [1.2, 0],
  ];
  p.top(strip([head[0], head[1]], 0.07), ARROW.black);
  p.top(head, ARROW.red);
}

const FLOW = { silver: '#b9bec5', black: '#101216', teal: '#00ab9f' };

/** Silver nose running into a black tail, with a teal line sweeping up the flanks and over the bonnet's shoulders. */
function flow(ctx: CanvasRenderingContext2D): void {
  baseCoat(ctx, FLOW.silver);
  fadeAlong(ctx, [
    [B.z[1], FLOW.silver],
    [0.55, FLOW.silver],
    [-0.95, FLOW.black],
    [B.z[0], FLOW.black],
  ]);
  const p = new Painter(ctx);
  const line: Pt[] = [
    [B.z[1], 0.4],
    [0.7, 0.4],
    [-0.1, 0.44],
    [-0.8, 0.56],
    [-1.5, 0.8],
    [-2.0, 0.9],
    [B.z[0], 0.9],
  ];
  p.side(strip(line, 0.045), FLOW.teal);
  p.side(
    strip(
      line.map(([z, y]): Pt => [z, y - 0.055]),
      0.014,
    ),
    FLOW.teal,
  );
  p.end('front', rect(0, 0.378, B.x[1], 0.422), FLOW.teal);
  p.end('rear', rect(0, 0.878, B.x[1], 0.922), FLOW.teal);
  p.side(WING, FLOW.black);
  p.top(
    strip(
      [
        [B.z[1], 0.5],
        [1.2, 0.6],
        [0.6, 0.66],
      ],
      0.035,
    ),
    FLOW.teal,
  );
}

const DESIGNS: Partial<
  Record<
    LiveryInfo['design'],
    {
      paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void;
      crew(info: LiveryInfo): CrewLivery;
    }
  >
> = {
  grid: {
    paint: grid,
    crew: (info) => ({
      main: info.base,
      second: PIN.silver,
      third: PIN.red,
      motif: 'stripes',
    }),
  },
  split: {
    paint: split,
    crew: (info) => ({
      main: info.base,
      second: SPLIT.yellow,
      third: SPLIT.green,
      motif: 'split',
    }),
  },
  ribbons: {
    paint: ribbons,
    crew: (info) => ({
      main: info.base,
      second: RIBBON.lime,
      third: RIBBON.pale,
      motif: 'slant',
    }),
  },
  pinline: {
    paint: pinline,
    crew: (info) => ({
      main: info.base,
      second: GOLD,
      third: '#efdc9a',
      motif: 'stripes',
    }),
  },
  arrow: {
    paint: arrow,
    crew: (info) => ({
      main: info.base,
      second: ARROW.red,
      third: ARROW.black,
      motif: 'peaks',
    }),
  },
  flow: {
    paint: flow,
    crew: () => ({
      main: FLOW.black,
      second: FLOW.silver,
      third: FLOW.teal,
      motif: 'swoosh',
    }),
  },
};

export const merc190Livery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint: (ctx, info) => {
    const design = DESIGNS[info.design];
    if (design) design.paint(ctx, info);
    else baseCoat(ctx, info.base);
  },
  crew: (info) =>
    DESIGNS[info.design]?.crew(info) ?? {
      main: info.base,
      second: info.accent,
      third: info.accent2,
      motif: 'plain',
    },
};
