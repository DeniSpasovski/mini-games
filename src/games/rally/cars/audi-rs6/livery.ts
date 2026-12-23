import { atlasKit, rect, type Pt } from '../shared/atlas-painter';
import type { LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint for the Audi RS6 BODY (imported GLB, atlas layout in model.source.json). Glass, lamps, trim and the cockpit are
 * separate parts (`gltf.parts` in model.source.json), so nothing painted here can reach them. Shapes only, no logos or
 * lettering. `own`: a white front, a red rear, and a black and a grey band leaning forward between them, repeated across the
 * bonnet. `bars`: white, yellow below and over the rear quarters, and black, grey and red bars across the shoulder and the
 * roof's edge in front of it and at the edges of the bonnet.
 */
const A = source.atlas;
const kit = atlasKit(A);
const { baseCoat, B, K, Painter } = kit;

const RED = '#c8141c';
const GREY = '#8b9096';
const BLACK = '#17181b';

/**
 * The bands are slices of the car between leaning planes z = front + LEAN * (y - 0.2): the same edge on the flank, the
 * shoulder, the pillars and the roof. `front` = where a slice starts at sill height (z); each runs back to the tail, the next
 * one over it.
 */
const LEAN = 0.85;
const SLICES: [number, string][] = [
  [-0.86, BLACK],
  [-0.98, GREY],
  [-1.06, RED],
];
const cut = (front: number, y: number) => front + LEAN * (y - 0.2);
/** Height of the up-facing panels by |x|: the roof inboard, then the shoulder under the windows, then the ledge under the doors. */
const Y_ROOF = 1.41;
const Y_SHOULDER = 1.0;
const Y_SILL = 0.3;
const X_SHOULDER = 0.72;
const X_SILL = 0.865;

/** The door gaps on the front and rear charts ([|x|, y]), outside the lamps and the bumper corners. */
const GAP = '#2a2c2f';
const GAPS: Pt[] = [
  [0.88, 0.5],
  [0.88, 0.75],
  [0.84, 0.86],
  [0.77, 0.98],
  [B.x[1], 0.98],
  [B.x[1], 0.2],
];
/** Foot of the gaps, inside the front bumper's corner but clear of the tail. */
const GAPS_FOOT: Record<'front' | 'rear', Pt[]> = {
  front: [[0.9, 0.2]],
  rear: [
    [0.8, 0.2],
    [0.84, 0.36],
  ],
};

/** Bonnet outline, half ([z, x]), on the shut line. */
const BONNET: Pt[] = [
  [0.7, 0.79],
  [1.0, 0.785],
  [1.4, 0.765],
  [1.7, 0.73],
  [1.88, 0.7],
  [1.99, 0.57],
  [2.02, 0.5],
  [2.05, 0.45],
  [2.063, 0.42],
  [2.083, 0.37],
  [2.098, 0.2],
  [2.103, 0],
];
/** The bands across the bonnet, from the windscreen to the nose on the car's left: [z at x = 0, width along z, colour]. */
const BONNET_LEAN = 1.1;
const BONNET_BANDS: [number, number, string][] = [
  [1.62, 0.42, RED],
  [1.5, 0.1, GREY],
  [1.36, 0.12, BLACK],
];

type Paints = InstanceType<typeof Painter>;

/** The edges inside the door gaps face forwards / backwards, further out than the nose and the tail: dark, as a gap looks. */
const gaps = (P: Paints): void => {
  for (const end of ['front', 'rear'] as const)
    P.end(end, [...GAPS_FOOT[end], ...GAPS], GAP);
};

/** Draw on the bonnet only. */
const onBonnet = (ctx: CanvasRenderingContext2D, draw: () => void): void => {
  ctx.save();
  ctx.beginPath();
  [...BONNET, ...BONNET.map(([z, x]): Pt => [z, -x]).reverse()].forEach(
    ([z, x], i) => {
      const [px, py] = kit.topPx(z, x);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    },
  );
  ctx.clip();
  draw();
  ctx.restore();
};

/** Warm grey, darker than it looks: the bars stand on white, in full sun. */
const BAR_GREY = '#8a8178';
const BAR_BLACK = '#26272a';
const YELLOW = '#f2bd0a';
/** Top of the yellow along the sills and the front bumper, where it falls towards the grille ([|x|, y]). */
const SILL = 0.468;
const NOSE: Pt[] = [
  [B.x[1], SILL],
  [0.87, SILL],
  [0.44, 0.42],
  [0, 0.42],
];
/** The rear quarter: yellow behind this edge, up the rear door's gap to the belt, then behind the red bar on the pillar. */
const QUARTER: Pt[] = [
  [-1.205, SILL],
  [-1.25, 0.55],
  [-1.3, 0.64],
  [-1.36, 0.73],
  [-1.41, 0.8],
  [-1.445, 0.87],
  [-1.46, 0.99],
  [-1.47, 1.03],
  [-1.55, 1.1],
  [-1.86, 1.1],
  [-2.2, B.y[1]],
];
/** The bars lean forward: z = front + BAR_LEAN * (y - the height `front` is given for). */
const BAR_LEAN = -0.92;
type Bars = [number, string][];
/** Across the shoulder, from the belt down to `foot`: [front edge (z) at `foot`, colour], each back to the next. */
const SHOULDER_BARS: Bars = [
  [-0.611, BAR_BLACK],
  [-0.947, BAR_GREY],
  [-1.229, RED],
  [-1.45, ''],
];
const SHOULDER = { foot: 0.905, top: 1.06 };
/** Along the roof's edge and down the rear pillar: [front edge at y = 1.37, colour]. */
const ROOF_BARS: Bars = [
  [-1.021, BAR_BLACK],
  [-1.333, BAR_GREY],
  [-1.645, RED],
  [-2.13, ''],
];
/** On top of the roof they run in from the edge (|x|) to here, falling back 1:1. */
const ROOF = { y: 1.42, edge: 0.52, x: 0.335, foot: 1.1 };
/** At both edges of the bonnet: [front edge at x = 0.79, colour], the last one back to the windscreen; how far in, the slant. */
const BONNET_BARS: Bars = [
  [1.815, RED],
  [1.685, BAR_GREY],
  [1.5, BAR_BLACK],
  [0, ''],
];
const BONNET_BARS_IN = 0.42;
const BONNET_BARS_LEAN = 0.78;
/** Tail ([|x|, y]): the tailgate is white above the lamps and on the panel between them. */
const GATE: Pt[] = [
  [0, 1.06],
  [0.63, 1.06],
  [0.63, 0.9],
  [0.5, 0.88],
  [0.5, 0.8],
  [0.47, 0.7],
  [0, 0.7],
];
/** The tailgate's upper edge from above ([z, |x|]), in front of the bumper's ledge. */
const GATE_TOP: Pt[] = [
  [-2.3, 0],
  [-2.3, 0.63],
  [-2.57, 0.63],
  [-2.65, 0.4],
  [-2.68, 0],
];
/** Up-facing yellow behind the shoulder: the lamps' tops and the bumper's ledge ([z, |x|]). */
const TAIL_TOP: Pt[] = [
  [B.z[0], 0],
  [-2.3, 0],
  [-2.3, 0.63],
  [-1.6, 0.69],
  [-1.6, B.x[1]],
  [B.z[0], B.x[1]],
];
/** The front lip's top ([z, |x|]), ahead of the nose and of the ledge under the head lamps. */
const LIP: Pt[] = [
  [B.z[1], 0],
  [2.13, 0],
  [2.13, 0.4],
  [2.065, 0.47],
  [2.065, 0.54],
  [2.13, 0.55],
  [B.z[1], 0.55],
];

function paintBars(ctx: CanvasRenderingContext2D, base: string): void {
  const P = new Painter(ctx);
  const [z0, z1] = B.z;
  const [y0, y1] = B.y;
  const half = B.x[1];
  /** Each bar with its front and back edge. */
  const each = (bars: Bars, draw: (a: number, b: number, c: string) => void) =>
    bars.slice(0, -1).forEach(([z, c], i) => draw(z, bars[i + 1][0], c));

  // --- flanks ---
  P.side(rect(z0, y0, z1, SILL), YELLOW);
  P.side([...QUARTER, [z0, y1], [z0, SILL]], YELLOW);
  const slice = (a: number, b: number, at: number, low: number, top: number) =>
    [
      [a, low],
      [a, top],
      [b, top],
      [b, low],
    ].map(([z, y]): Pt => [z + BAR_LEAN * (y - at), y]);
  const { foot, top } = SHOULDER;
  each(SHOULDER_BARS, (a, b, c) => P.side(slice(a, b, foot, foot, top), c));
  each(ROOF_BARS, (a, b, c) => P.side(slice(a, b, 1.37, ROOF.foot, 1.435), c));

  // --- from above ---
  P.top(LIP, YELLOW);
  P.top(TAIL_TOP, YELLOW);
  const roof = BAR_LEAN * (ROOF.y - 1.37);
  each(ROOF_BARS, (a, b, c) => {
    // The red goes on over the spoiler to the rear window.
    const end = c === RED ? -0.2 : 0;
    P.top(
      [
        [a + roof - (ROOF.edge - ROOF.x), ROOF.x],
        [a + roof + 0.1, ROOF.edge + 0.1],
        [b + roof + 0.1 + end, ROOF.edge + 0.1],
        [b + roof - (ROOF.edge - ROOF.x) + end, ROOF.x],
      ],
      c,
    );
  });

  P.top(GATE_TOP, base);

  // --- ends ---
  P.end('front', [...NOSE, [0, y0], [half, y0]], YELLOW);
  P.end('rear', rect(0, y0, half, 1.21), YELLOW);
  P.end('rear', GATE, base);
  P.end('rear', rect(ROOF.x, 1.21, half, y1), RED);
  gaps(P);
  onBonnet(ctx, () => {
    P.top(rect(0, 0, z1, half), base);
    each(BONNET_BARS, (a, b, c) => {
      const [i, o] = [BONNET_BARS_IN, half];
      const lean = (x: number) => BONNET_BARS_LEAN * (x - 0.79);
      P.top(
        [
          [a + lean(i), i],
          [a + lean(o), o],
          [b + lean(o), o],
          [b + lean(i), i],
        ],
        c,
      );
    });
  });
}

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
  if (info.design === 'bars') paintBars(ctx, info.base);
  if (info.design !== 'own') return;
  const P = new Painter(ctx);
  for (const [front, color] of SLICES) {
    P.side(
      [
        [cut(front, B.y[0]), B.y[0]],
        [cut(front, B.y[1]), B.y[1]],
        [B.z[0], B.y[1]],
        [B.z[0], B.y[0]],
      ],
      color,
    );
    P.top(rect(B.z[0], 0, cut(front, Y_ROOF), X_SHOULDER), color);
    P.top(rect(B.z[0], X_SHOULDER, cut(front, Y_SHOULDER), X_SILL), color);
    P.top(rect(B.z[0], X_SILL, cut(front, Y_SILL), B.x[1]), color);
  }
  P.end('rear', rect(0, B.y[0], B.x[1], B.y[1]), RED);
  gaps(P);

  const half = B.x[1];
  onBonnet(ctx, () => {
    for (const [z, width, color] of BONNET_BANDS)
      P.top(
        [
          [z - half * BONNET_LEAN, -half],
          [z + half * BONNET_LEAN, half],
          [z + width + half * BONNET_LEAN, half],
          [z + width - half * BONNET_LEAN, -half],
        ],
        color,
        false,
      );
  });
}

export const audiRs6Livery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew: (info) => ({
    main: info.base,
    second: info.design === 'bars' ? YELLOW : RED,
    third: BLACK,
    motif: 'slant',
    suit: info.design === 'bars' ? 'blocks-band' : 'diagonal',
  }),
};
