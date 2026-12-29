import { atlasKit, rect, type Pt } from '../shared/atlas-painter';
import {
  twinCrew,
  twinStripes,
  type TwinStripes,
} from '../shared/designs/twin';
import type { LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint for the Fiesta WRC BODY (imported GLB, atlas layout in model.source.json). Glass, lamps, interior, wing... are
 * separate parts with their own materials (`parts` in model.source.json -> cars/shared/part-materials.ts), so nothing painted
 * here can reach them. Shapes only, no logos or lettering: a white car with a mountain range along its flanks (highest over the
 * rear wheels, green foothills along the sill), across the tail, up the bonnet and at the back of the roof. The rear-wing blades are parts
 * (`wingblue` / `winggreen`). All coordinates are model space (metres).
 */
const A = source.atlas;
const kit = atlasKit(A);
const { baseCoat, K, B, CH, sidePx, topPx, frontPx, rearPx } = kit;

type Chart = 'left' | 'right' | 'top' | 'bottom' | 'front' | 'rear';
/** Solid colour, or a linear gradient between two model-space points of the chart. */
type Fill = string | { from: Pt; to: Pt; stops: [number, string][] };

const PX: Record<Chart, (a: number, b: number) => Pt> = {
  left: (z, y) => sidePx('left', z, y),
  right: (z, y) => sidePx('right', z, y),
  top: topPx,
  // Underside chart, laid out like the top one (z along, x across).
  bottom: (z, x) => [
    (CH.bottom[0] + B.z[1] - z) * K,
    (CH.bottom[1] + x - B.x[0]) * K,
  ],
  front: frontPx,
  rear: rearPx,
};
const SIDE: [number, number] = [B.z[1] - B.z[0], B.y[1] - B.y[0]];
const END: [number, number] = [B.x[1] - B.x[0], B.y[1] - B.y[0]];
const SIZE: Record<Chart, [number, number]> = {
  left: SIDE,
  right: SIDE,
  top: [B.z[1] - B.z[0], B.x[1] - B.x[0]],
  bottom: [B.z[1] - B.z[0], B.x[1] - B.x[0]],
  front: END,
  rear: END,
};

/** Fill a model-space polygon on one chart (clipped to the chart). */
function fill(
  ctx: CanvasRenderingContext2D,
  chart: Chart,
  pts: Pt[],
  style: Fill,
): void {
  const px = PX[chart];
  const [cx, cy] = CH[chart];
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx * K, cy * K, SIZE[chart][0] * K, SIZE[chart][1] * K);
  ctx.clip();
  if (typeof style === 'string') ctx.fillStyle = style;
  else {
    const g = ctx.createLinearGradient(
      ...px(...style.from),
      ...px(...style.to),
    );
    for (const [at, color] of style.stops) g.addColorStop(at, color);
    ctx.fillStyle = g;
  }
  ctx.beginPath();
  pts.forEach(([a, b], i) => {
    const [x, y] = px(a, b);
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Same shape on both sides of the car. */
const sides = (ctx: CanvasRenderingContext2D, pts: Pt[], style: Fill) => {
  fill(ctx, 'left', pts, style);
  fill(ctx, 'right', pts, style);
};

/**
 * One mountain: where it stands along the chart, the height of its top, and how far its foot reaches to either side (metres;
 * `low` = towards smaller, `high` = towards larger values).
 */
type Peak = [at: number, top: number, low: number, high: number];
/** The two faces of a mountain, and of the snow on it (none = a bare one). */
interface Rock {
  lit: string;
  shade: string;
  snow?: [lit: string, shade: string];
}

/** Draw mountains from their foot (height 0) up, in the order given: each one stands in front of those before it. */
function mountains(
  draw: (pts: Pt[], color: string) => void,
  peaks: Peak[],
  { lit, shade, snow }: Rock,
): void {
  for (const [at, top, low, high] of peaks) {
    // A point `down` the mountain (0 = top, 1 = foot), `out` from its middle as a share of the foot on that side.
    const p = (out: number, down: number): Pt => [
      at + out * (out < 0 ? low : high),
      top * (1 - down),
    ];
    const summit = p(0, 0);
    draw([summit, p(-1, 1), p(1, 1)], lit);
    draw([summit, p(0.08, 0.27), p(-0.08, 0.5), p(0.14, 1), p(1, 1)], shade);
    if (!snow) continue;
    draw(
      [
        summit,
        p(-0.2, 0.2),
        p(-0.12, 0.15),
        p(-0.06, 0.24),
        p(0, 0.17),
        p(0.05, 0.19),
      ],
      snow[0],
    );
    draw(
      [summit, p(0.05, 0.19), p(0.1, 0.27), p(0.14, 0.18), p(0.23, 0.23)],
      snow[1],
    );
  }
}

const Z_NOSE = 2.1;
/** Flanks ([z, y]): the far range, then the near one; a little over half way up the doors, higher over the wheels. */
const FAR: Peak[] = [
  [-1.65, 0.84, 0.6, 0.6],
  [-0.95, 0.9, 0.6, 0.7],
  [-0.28, 0.565, 0.5, 0.5],
  [0.38, 0.535, 0.5, 0.5],
  [1.45, 0.74, 0.5, 0.5],
];
const NEAR: Peak[] = [
  [-1.32, 0.95, 0.75, 0.65],
  [-0.6, 0.555, 0.5, 0.55],
  [-1.9, 0.68, 0.7, 0.6],
  [0.98, 0.79, 0.7, 0.75],
  [0.08, 0.495, 0.5, 0.55],
];
/** Green foothills along the sill, between the wheels ([z, y]). */
const HILLS: Pt[] = [
  [0.95, 0.27],
  [0.55, 0.31],
  [0.15, 0.25],
  [-0.35, 0.32],
  [-0.7, 0.26],
  [-1.0, 0.32],
];
/** Tail ([x, y]). */
const TAIL_FAR: Peak[] = [
  [-0.3, 0.78, 0.7, 0.6],
  [0.42, 0.75, 0.6, 0.7],
];
const TAIL_NEAR: Peak[] = [
  [-0.95, 0.68, 0.7, 0.7],
  [0.95, 0.68, 0.7, 0.7],
  [0.08, 0.82, 0.75, 0.7],
  [-0.48, 0.64, 0.6, 0.6],
  [0.55, 0.62, 0.6, 0.6],
];
/** Bonnet: the mountains stand on the nose and point at the windscreen ([x, height] above `BONNET_FOOT`, z). */
const BONNET_FOOT = 1.95;
const BONNET_FAR: Peak[] = [
  [-0.32, 0.61, 0.6, 0.5],
  [0.3, 0.67, 0.5, 0.6],
];
const BONNET_NEAR: Peak[] = [
  [-0.02, 0.59, 0.55, 0.5],
  [-0.46, 0.45, 0.5, 0.45],
  [0.44, 0.48, 0.45, 0.5],
];
/** The nose under the bonnet's edge is all navy, round the corner to the front wheels: the bumper with its ledges and the front of the arch flares. */
const NOSE_Y = 0.7;
/** The same on the flanks ([z, y]): back to the front wheel arch, up to the head lamp. */
const NOSE_SIDE: Pt[] = [
  [Z_NOSE, 0],
  [1.2, 0],
  [1.2, 0.5],
  [1.42, 0.7],
  [1.5, 0.74],
  [Z_NOSE, 0.74],
];
const NOSE_BARS: Pt = [1.86, 0.6];
const NOSE_LEDGE: Pt[] = [
  [Z_NOSE, 0.5],
  [1.62, 0.64],
  [1.4, 1.05],
  [Z_NOSE, 1.05],
];
/** Back of the roof, the same way ([x, height] above `ROOF_FOOT`, z). */
const ROOF_FOOT = -1.6;
/** Half width of the roof: the shoulders under the rear side windows lie outside it on the same chart. */
const ROOF_X = 0.6;
const ROOF_FAR: Peak[] = [
  [-0.36, 0.62, 0.5, 0.5],
  [0.3, 0.7, 0.5, 0.5],
];
const ROOF_NEAR: Peak[] = [
  [-0.06, 0.58, 0.5, 0.45],
  [-0.5, 0.4, 0.4, 0.4],
  [0.48, 0.46, 0.4, 0.4],
];
/** Tops of the rear arch flares and of the ducts in front of them, under the mountain there (z range, |x|). */
const FLARE_R = { z: [-1.8, -0.46], x: 0.835 };

/** White, and the blues and green of the mountains (`team`: the colours given, without light and shade). */
const colors = (
  info: LiveryInfo,
): { white: string; near: Rock; far: Rock; hills: string } => {
  const white = '#f3f4f6';
  if (info.design !== 'own')
    return {
      white,
      near: { lit: info.accent, shade: info.accent },
      far: { lit: info.accent2, shade: info.accent2 },
      hills: info.accent,
    };
  return {
    white,
    near: { lit: '#1c4da6', shade: '#0c2a6e', snow: ['#e4eff8', '#a9c8e4'] },
    far: { lit: '#7cc9ee', shade: '#4fb0df' },
    hills: '#1f9a4a',
  };
};

/** The stripes it shares with the Mustang. */
const TWIN: TwinStripes = { x: [0.05, 0.26] };

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  if (info.design === 'plain') return baseCoat(ctx, info.base);
  if (info.design === 'twin') {
    baseCoat(ctx, info.base);
    return twinStripes(ctx, kit, TWIN);
  }
  const { white, near, far, hills } = colors(info);

  ctx.fillStyle = white;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  // Underside: dark undercoat wherever the body faces down.
  fill(
    ctx,
    'bottom',
    [
      [B.z[1], B.x[0]],
      [B.z[0], B.x[0]],
      [B.z[0], B.x[1]],
      [B.z[1], B.x[1]],
    ],
    '#2a2c2f',
  );

  // --- sides (the skirt below the doors is a black part) ---
  const side = (pts: Pt[], color: string) => sides(ctx, pts, color);
  mountains(side, FAR, far);
  mountains(side, NEAR, near);
  side(NOSE_SIDE, near.shade);
  side([[HILLS[0][0], 0], ...HILLS, [HILLS[HILLS.length - 1][0], 0]], hills);

  // --- tail: the range goes on round the corners ---
  const tail = (pts: Pt[], color: string) => fill(ctx, 'rear', pts, color);
  mountains(tail, TAIL_FAR, far);
  mountains(tail, TAIL_NEAR, near);
  // The edges of the front arch vents face backwards too, further out than the tail.
  for (const x of [-1, 1])
    tail(rect(x * 0.86, 0, x * B.x[1], 0.62), near.shade);

  // --- nose, bonnet, roof ---
  const top = (foot: number, up: 1 | -1) => (pts: Pt[], color: string) =>
    fill(
      ctx,
      'top',
      pts.map(([x, h]): Pt => [foot + up * h, x]),
      color,
    );
  mountains(top(BONNET_FOOT, -1), BONNET_FAR, far);
  mountains(top(BONNET_FOOT, -1), BONNET_NEAR, near);
  fill(
    ctx,
    'top',
    rect(NOSE_BARS[0], -NOSE_BARS[1], Z_NOSE, NOSE_BARS[1]),
    near.shade,
  );
  fill(ctx, 'front', rect(B.x[0], 0, B.x[1], NOSE_Y), near.shade);
  ctx.save();
  ctx.beginPath();
  const [roofX, roofY] = topPx(B.z[1], -ROOF_X);
  ctx.rect(roofX, roofY, SIZE.top[0] * K, 2 * ROOF_X * K);
  ctx.clip();
  mountains(top(ROOF_FOOT, 1), ROOF_FAR, far);
  mountains(top(ROOF_FOOT, 1), ROOF_NEAR, near);
  ctx.restore();
  for (const x of [-1, 1]) {
    fill(
      ctx,
      'top',
      NOSE_LEDGE.map(([z, y]): Pt => [z, x * y]),
      near.shade,
    );
    fill(
      ctx,
      'top',
      rect(FLARE_R.z[0], x * FLARE_R.x, FLARE_R.z[1], x * B.x[1]),
      near.shade,
    );
  }
}

export const fiestaLivery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew(info) {
    if (info.design === 'twin') return twinCrew(info);
    const { white, near, far } = colors(info);
    return {
      main: white,
      second: near.shade,
      third: far.shade,
      motif: 'peaks',
      suit: 'mountains',
    };
  },
};
