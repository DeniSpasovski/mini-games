import { atlasKit, rect, type Pt } from '../shared/atlas-painter';
import type { LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint for the Audi RS6 BODY (imported GLB, atlas layout in model.source.json). Glass, lamps, trim and the cockpit are
 * separate parts (`gltf.parts` in model.source.json), so nothing painted here can reach them. Shapes only, no logos or
 * lettering. `own`: a white front, a red rear, and a black and a grey band leaning forward between them, repeated across the
 * bonnet. `bars`: white, yellow along the shoulder and the sills that fades into it, and red, grey and black bars on the rear
 * pillars and at the edges of the bonnet.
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

/** Darker than the other livery's grey: the bars stand on white, in full sun. */
const BAR_GREY = '#6c7177';
const YELLOW = '#f6c70a';
/** The yellow's paler edge: this strong where it meets the solid yellow, nothing at its far end. */
const PALE = ['rgba(246, 199, 10, 0.5)', 'rgba(246, 199, 10, 0)'];
/** Heights at z = 0: solid yellow from the belt down to / from the sill up to `solid`, faded out at `end`. */
const SHOULDER = { solid: 0.79, end: 0.66 };
const SILL = { solid: 0.36, end: 0.47 };
/** The shoulder's yellow falls towards the nose with the window line, and ends behind the head lamp on a leaning edge. */
const FALL = -0.025;
const noseEnd = (y: number): Pt => [1.5 + 0.8 * (y - 0.75), y];
/** Belt line: the pillars above it stay white. */
const BELT: Pt[] = [
  [B.z[0], 1.06],
  [-1.4, 1.045],
  [-0.6, 1.0],
  [0.62, 0.965],
  noseEnd(0.9),
];
/** Up-facing panels of the shoulder ([z, |x|]): under the windows to the tailgate, then the wing outside the bonnet. */
const SHOULDER_TOP: Pt[] = [
  [-2.6, 0.63],
  [-2.46, 0.63],
  [-2.15, 0.69],
  [-1.4, 0.71],
  [-1.0, 0.795],
  [0.66, 0.795],
  // The same leaning edge as on the side, over the wing's curve.
  [1.6, 0.77],
  [1.58, 0.837],
  [1.57, 0.864],
  [1.52, 0.915],
  [1.49, 0.97],
  [1.49, B.x[1]],
  [-1.5, B.x[1]],
  // Clear of slivers on the rear wing and of the rear bumper's top edge.
  [-1.5, 0.885],
  [-2.4, 0.885],
  [-2.44, 0.71],
  [-2.6, 0.69],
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
/** Bars across the rear pillar, square to its slope: [front edge at y = 1.2, colour], each back to the next. */
const PILLAR_BARS: [number, string][] = [
  [-1.66, RED],
  [-1.8, BAR_GREY],
  [-1.96, BLACK],
  [-2.6, ''],
];
const PILLAR_LEAN = -0.5;
/** Roof edge beside the pillar, on the top chart: height, and from / to |x|. */
const ROOF_EDGE = { y: 1.36, x: [0.545, 0.66] };
/** Short bars at both edges of the bonnet, nothing between them: [front edge at x = 0.79, colour], each back to the next. */
const BONNET_BARS: [number, string][] = [
  [1.46, RED],
  [1.32, BAR_GREY],
  [1.16, BLACK],
  [0.92, ''],
];
/** How far in they reach (|x|, about 13 % of the bonnet's width from each edge), and how much they lean. */
const BONNET_BARS_IN = 0.58;
const BONNET_BARS_LEAN = 0.35;

function paintBars(ctx: CanvasRenderingContext2D, base: string): void {
  const P = new Painter(ctx);
  /** A fade between two canvas points: the pale yellow at `from`, nothing at `to`. */
  const fade = (from: Pt, to: Pt) => {
    const g = ctx.createLinearGradient(...from, ...to);
    PALE.forEach((c, i) => g.addColorStop(i, c));
    return g;
  };
  const [z0, z1] = B.z;
  const at = (y: number, z: number) => y + FALL * z;
  for (const s of ['left', 'right'] as const) {
    const px = (y: number, z = 0) => kit.sidePx(s, z, y);
    const { solid, end } = SHOULDER;
    P.side(
      [...BELT, noseEnd(end - 0.04), [z0, at(end, z0)]],
      fade(px(solid), px(end, FALL * (solid - end))),
      s,
    );
    P.side(
      rect(z0, SILL.solid, z1, SILL.end),
      fade(px(SILL.solid), px(SILL.end)),
      s,
    );
  }
  P.side(
    [...BELT, noseEnd(at(SHOULDER.solid, 1.5)), [z0, at(SHOULDER.solid, z0)]],
    YELLOW,
  );
  P.side(rect(z0, B.y[0], z1, SILL.solid), YELLOW);
  P.top(SHOULDER_TOP, YELLOW);
  P.top(LIP, YELLOW);
  for (let i = 0; i + 1 < PILLAR_BARS.length; i++) {
    const edge = (n: number, y: number): Pt => [
      PILLAR_BARS[n][0] + PILLAR_LEAN * (y - 1.2),
      y,
    ];
    P.side(
      [edge(i, 1.05), edge(i, 1.4), edge(i + 1, 1.4), edge(i + 1, 1.05)],
      PILLAR_BARS[i][1],
    );
    const { y, x } = ROOF_EDGE;
    P.top(
      rect(Math.max(edge(i + 1, y)[0], -2.45), x[0], edge(i, y)[0], x[1]),
      PILLAR_BARS[i][1],
    );
  }
  for (const end of ['front', 'rear'] as const) {
    const px = (y: number) =>
      end === 'front' ? kit.frontPx(0, y) : kit.rearPx(0, y);
    P.end(
      end,
      rect(0, SILL.solid, B.x[1], SILL.end),
      fade(px(SILL.solid), px(SILL.end)),
    );
    P.end(end, rect(0, B.y[0], B.x[1], SILL.solid), YELLOW);
  }
  const tail = (y: number) => kit.rearPx(0, y);
  const low = at(SHOULDER.solid, z0);
  P.end(
    'rear',
    rect(0, at(SHOULDER.end, z0), B.x[1], low),
    fade(tail(low), tail(at(SHOULDER.end, z0))),
  );
  P.end('rear', rect(0, low, B.x[1], 1.0), YELLOW);
  P.end('rear', rect(SHOULDER_TOP[0][1], 1.0, B.x[1], BELT[0][1]), YELLOW);
  gaps(P);
  onBonnet(ctx, () => {
    P.top(rect(0, 0, B.z[1], B.x[1]), base);
    const edge = (n: number, x: number): Pt => [
      BONNET_BARS[n][0] - BONNET_BARS_LEAN * (x - 0.79),
      x,
    ];
    const [x0, x1] = [BONNET_BARS_IN, B.x[1]];
    for (let i = 0; i + 1 < BONNET_BARS.length; i++)
      P.top(
        [edge(i, x0), edge(i, x1), edge(i + 1, x1), edge(i + 1, x0)],
        BONNET_BARS[i][1],
      );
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
  }),
};
