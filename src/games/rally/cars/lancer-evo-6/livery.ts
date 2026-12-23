import { atlasKit, type Pt } from '../shared/atlas-painter';
import type { LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint for the Lancer EVO VI BODY (imported GLB, atlas layout in model.source.json). Glass, lamps, interior, wing... are
 * separate parts with their own materials (`parts` in model.source.json -> cars/shared/part-materials.ts), so nothing painted
 * here can reach them. Shapes only, no logos or lettering. The first livery is a red car with a white square in the middle of the roof, two white bonnet stripes, a black skirt, front diffuser lip and rear bumper lip (identical left / right); the yellow one keeps the black parts and adds curved blades. All coordinates are model space (metres, after `offset`).
 */
const A = source.atlas;
const { baseCoat, K, B, CH, sidePx, topPx, frontPx, rearPx } = atlasKit(A);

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

const Z_NOSE = 2.1;
const Z_TAIL = -2.25;
/** Where the bumpers start behind / in front of the arches (on the side charts). */
const Z_BUMPER_F = 1.5;
/** Black sill: the whole skirt between the arches (z -0.95..0.84), up to its top ledge where the door starts ([z, y]; the up-facing bevel joins the side chart, `chartBoxes`). */
const SILL: Pt[] = [
  [-1.0, 0.337],
  [-0.9, 0.337],
  [-0.6, 0.332],
  [-0.3, 0.323],
  [0, 0.317],
  [0.3, 0.311],
  [0.6, 0.304],
  [0.9, 0.302],
];
/** Front diffuser lip top ([|x|, y] front: dips under the side intakes, back up at the corners, which stop at the same ledge on the sides). */
const LIP_F: Pt[] = [
  [0, 0.236],
  [0.3, 0.234],
  [0.45, 0.221],
  [0.6, 0.205],
  [0.7, 0.193],
  [0.74, 0.238],
  [1.05, 0.238],
];
const LIP_F_SIDE = 0.238;
/** Rear bumper bottom lip: up to the groove that runs under the vent slot and round the corners ([|x|, y] rear, [z, y] sides). */
const LIP_R: Pt[] = [
  [0, 0.459],
  [1.05, 0.459],
];
const LIP_R_SIDE: Pt[] = [
  [Z_TAIL, 0.459],
  [-2.05, 0.457],
  [-1.95, 0.449],
  [-1.85, 0.44],
  [-1.75, 0.433],
  [-1.65, 0.424],
  [-1.55, 0.42],
];
/** White roof square: the middle half of the roof panel (z -1.16..0.2, |x| <= 0.6) both ways. */
const ROOF = { z: [-0.82, -0.14], x: 0.3 };

/** The body colour and its stripes (`team`: the colours given). */
const colors = (info: LiveryInfo): { red: string; white: string } => ({
  red: info.design === 'own' ? '#d11a20' : info.base,
  white: info.design === 'own' ? '#f3f4f6' : info.accent,
});

const BLACK = '#141516';

/**
 * The yellow livery's graphics: curved blades that run to a point at both ends, each a spine of [z, y or |x|, half width]
 * points. Black first, silver and blue beside it.
 */
type Blade = { color: string; spine: [number, number, number][] };
const SILVER = '#c3c8cd';
const BLUE = '#1f57b8';
const FLANK: Blade[] = [
  {
    color: BLACK,
    spine: [
      [1.02, 0.8, 0],
      [0.6, 0.69, 0.05],
      [0, 0.58, 0.1],
      [-0.6, 0.6, 0.12],
      [-1.2, 0.8, 0.075],
      [-1.98, 0.93, 0],
    ],
  },
  {
    color: SILVER,
    spine: [
      [0.8, 0.5, 0],
      [0.3, 0.42, 0.026],
      [-0.3, 0.415, 0.035],
      [-0.8, 0.5, 0.03],
      [-1.1, 0.7, 0.012],
      [-1.25, 0.76, 0],
    ],
  },
  {
    color: BLUE,
    spine: [
      [0.75, 0.79, 0],
      [0.3, 0.71, 0.018],
      [-0.3, 0.725, 0.028],
      [-0.8, 0.81, 0.026],
      [-1.3, 0.92, 0],
    ],
  },
];
const BONNET: Blade[] = [
  {
    color: BLACK,
    spine: [
      [0.92, 0.6, 0],
      [1.2, 0.5, 0.05],
      [1.5, 0.42, 0.065],
      [1.75, 0.4, 0.04],
      [1.93, 0.42, 0],
    ],
  },
  {
    color: SILVER,
    spine: [
      [1.0, 0.45, 0],
      [1.25, 0.39, 0.016],
      [1.5, 0.325, 0.018],
      [1.78, 0.32, 0],
    ],
  },
];

/** Outline of a blade: a smooth curve through its spine points (Catmull-Rom), its width smoothed the same way. */
function bladeOutline(spine: Blade['spine']): Pt[] {
  const STEPS = 12;
  const at = (i: number) => spine[Math.min(Math.max(i, 0), spine.length - 1)];
  const curve: [number, number, number][] = [];
  for (let i = 0; i < spine.length - 1; i++)
    for (let k = 0; k <= STEPS; k++) {
      if (k === 0 && i > 0) continue;
      const t = k / STEPS;
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      curve.push(
        [0, 1, 2].map(
          (j) =>
            0.5 *
            (2 * b[j] +
              (c[j] - a[j]) * t +
              (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t +
              (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t),
        ) as [number, number, number],
      );
    }
  const edge = (side: 1 | -1): Pt[] =>
    curve.map(([z, v, w], i) => {
      const p = curve[Math.max(i - 1, 0)];
      const n = curve[Math.min(i + 1, curve.length - 1)];
      const len = Math.hypot(n[0] - p[0], n[1] - p[1]);
      const off = (side * Math.max(w, 0)) / len;
      return [z - (n[1] - p[1]) * off, v + (n[0] - p[0]) * off];
    });
  return [...edge(1), ...edge(-1).reverse()];
}

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  if (info.design === 'plain') return baseCoat(ctx, info.base);
  const { red, white } = colors(info);

  ctx.fillStyle = info.design === 'blades' ? info.base : red;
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

  // --- black: skirt between the arches, front diffuser lip, rear bumper bottom lip ---
  const band = (z0: number, z1: number, y0: number, y1: number): Pt[] => [
    [z1, y0],
    [z0, y0],
    [z0, y1],
    [z1, y1],
  ];
  sides(ctx, [[0.9, 0.1], [-1.0, 0.1], ...SILL], BLACK);
  sides(ctx, band(Z_BUMPER_F, Z_NOSE, 0, LIP_F_SIDE), BLACK);
  sides(ctx, [[-1.55, 0], [Z_TAIL, 0], ...LIP_R_SIDE], BLACK);
  fill(
    ctx,
    'front',
    [
      [-1.05, 0],
      [1.05, 0],
      ...LIP_F.slice().reverse(),
      ...LIP_F.slice(1).map(([x, y]): Pt => [-x, y]),
    ],
    BLACK,
  );
  fill(
    ctx,
    'rear',
    [
      [-1.05, 0],
      [1.05, 0],
      ...LIP_R.slice().reverse(),
      ...LIP_R.slice(1).map(([x, y]): Pt => [-x, y]),
    ],
    BLACK,
  );

  if (info.design === 'blades') {
    for (const { color, spine } of FLANK)
      sides(ctx, bladeOutline(spine), color);
    for (const { color, spine } of BONNET) {
      const shape = bladeOutline(spine);
      fill(ctx, 'top', shape, color);
      fill(
        ctx,
        'top',
        shape.map(([z, x]): Pt => [z, -x]),
        color,
      );
    }
    return;
  }

  // --- top: white roof square, two white bonnet stripes outboard of the vents ---
  fill(
    ctx,
    'top',
    [
      [ROOF.z[1], -ROOF.x],
      [ROOF.z[1], ROOF.x],
      [ROOF.z[0], ROOF.x],
      [ROOF.z[0], -ROOF.x],
    ],
    white,
  );
  for (const side of [1, -1])
    fill(
      ctx,
      'top',
      [
        // from the cowl to the bonnet's front edge; the bumper's ledge under the lamps starts 1-2 cm further on
        [0.8, side * 0.34],
        [1.94, side * 0.34],
        [1.885, side * 0.5],
        [0.8, side * 0.5],
      ],
      white,
    );
}

export const lancerEvo6Livery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew(info) {
    if (info.design === 'blades')
      return {
        main: info.base,
        second: BLACK,
        third: BLUE,
        motif: 'swoosh',
        suit: 'blades',
      };
    const { red, white } = colors(info);
    return { main: red, second: white, third: BLACK, motif: 'stripes' };
  },
};
