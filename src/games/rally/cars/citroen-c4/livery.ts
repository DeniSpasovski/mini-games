import { atlasKit, type Pt } from '../shared/atlas-painter';
import type { LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint for the Citroen C4 WRC BODY (imported GLB, atlas layout in model.source.json). Glass, lamps, interior, wing,
 * roof scoop... are separate parts with their own materials (`parts` in model.source.json -> cars/shared/part-materials.ts), so
 * nothing painted here can reach them. Big straight-edged strokes only, shapes without logos or lettering: dark-blue nose,
 * fenders and hood up to a line through the middle of the doors (leaning back 75 deg); red body behind it; a red piece at the
 * front end of the hood under a 1 cm white line, running straight down the nose 3 cm inside the headlamps; a dark-blue rear bumper under the bumper line, bounded by diagonals with a
 * white line (seen from behind only); white roof with a red square and a red edge that follows the door line.
 * The second livery (`blend`) is red with blue corners and a white roof, the third (`sweep`) white with grey and red. All
 * coordinates are model space (metres), measured on the model (see the constants).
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

const Z_NOSE = 2.2;
const Z_TAIL = -2.2;
/** Shades sampled from the source model's own livery texture (the real car's dark crimson, navy and gold). */
const RED = '#a90810';
const BLUE = '#001f60';
const WHITE = '#f1f2f4';
/**
 * Blue / red split on the sides: a straight line leaning back (about 52 deg from horizontal), from z 0.67 at the sill to
 * z -0.48 at the roof line (y 1.45), which ends 15 cm in front of the B pillar (z -0.63).
 */
const SPLIT: [number, number] = [0.67, -0.48];
const SPLIT_ROOF_Y = 1.45;
const splitZ = (y: number): number =>
  SPLIT[0] + ((SPLIT[1] - SPLIT[0]) * y) / SPLIT_ROOF_Y;
/** Rear bumper line: 6.5 cm under the bumper's crest (the ledge across the tail, 0.725 m on the model). */
const BUMPER_Y = 0.66;
/** The bumper's diagonals on the rear chart: |x| at the bumper line (3 cm outside the tail lamp's lower inner corner) and at y = BUMPER_FOOT_Y (the bumper's outer bottom corner). */
const BUMPER_X: [number, number] = [0.58, 0.78];
const BUMPER_FOOT_Y = 0.2;
const WHITE_LINE = 0.03;
/**
 * Hood: the red piece starts at the nose end of the hood with a 1 cm white line on its rear edge; its sides follow the
 * hood's crest (where the flat middle bends down into the wings; [z, |x|] measured on the model's face normals).
 */
const HOOD_REAR_Z = 1.6;
const HOOD_CREST: Pt[] = [
  [1.6, 0.495],
  [1.7, 0.484],
  [1.8, 0.456],
  [1.9, 0.415],
  [2.0, 0.398],
  [2.1, 0.385],
  [Z_NOSE, 0.38],
];
const HOOD_LINE = 0.01;
/** Yellow disc on the side: the fender's rear top / the door's front (centre z, y, radius); cut flat at `top`, the window's lower edge (0.98 m on the model), so it never reaches the pillar. */
const DISC = { z: 0.89, y: 0.76, r: 0.3504, top: 0.98 };
const YELLOW = '#d0ae32';
/** Headlamps' inner edge seen from the front: [y, |x|] from their bottom up (measured on the model). */
const LAMP_INNER: Pt[] = [
  [0.66, 0.398],
  [0.7, 0.408],
  [0.725, 0.416],
  [0.75, 0.433],
  [0.775, 0.442],
];
/** Above the headlamps the red narrows to the hood crest's width at the nose (wider leaked onto the hood's side faces). */
const HOOD_HALF = 0.38;
const HOOD_TOP_Y = 0.8;
/** The red nose stays this far inside the headlamps. */
const NOSE_GAP = 0.03;
/** The model's grille bars: their rearmost top face (top chart). */
const GRILLE_TOP_Z = 1.98;
/** Roof edge (the door line) |x| by z, measured on the model's top-facing faces; the white panel keeps ROOF_RED inside it. */
const ROOF_EDGE: Pt[] = [
  [-1.5, 0.54],
  [-0.4, 0.54],
  [0.3, 0.622],
];
const ROOF_RED = 0.05;
/** Red square on the roof, parallel to the doors: centre z, half side. */
const SQUARE = { z: -0.6, h: 0.3 };

const rect = (z0: number, z1: number, y0: number, y1: number): Pt[] => [
  [z0, y0],
  [z1, y0],
  [z1, y1],
  [z0, y1],
];

/**
 * Red car with blue front corners, windscreen pillars and rear quarters behind thin white lines, white roof. The rail over the
 * rear window goes from the roof's white through a yellow and a red stripe to the blue.
 */
const BLEND = {
  red: '#c80d14',
  yellow: '#f2b01c',
  white: '#e6e6e2',
  blue: '#12338f',
  black: '#17181b',
  /** Width of the white lines. */
  line: 0.022,
  /** Front bumper: blue up to here, under the headlamps; its lip is black below `lip` (y). */
  bumper: 0.61,
  lip: 0.3,
  /** Red middle of the front bumper, round the grille ([|x|, y]). */
  middle: [
    [0.5, 0.62],
    [0.41, 0.54],
    [0.41, 0.4],
    [0.5, 0.29],
  ] as Pt[],
  /** Front edge of the blue on the flanks, from the window down to the top of the wheel arch ([z, y]). */
  tail: [
    [-1.14, 1.0],
    [-1.22, 0.93],
    [-1.43, 0.7],
    [-1.43, 0],
  ] as Pt[],
  /** Roof rail: its inner and outer edge on top (|x|); the height of the outer edge along the car ([z, y]). */
  rail: { x: [0.465, 0.55] as Pt },
  fold: [
    [0.17, 1.39],
    [-1.07, 1.39],
    [-1.27, 1.355],
    [-1.45, 1.315],
  ] as Pt[],
  /** Front edges (z) of the yellow, the red and the blue at that outer edge, and how far they fall back across the rail. */
  stripes: { z: [-1.07, -1.27, -1.45], back: 0.14, slope: 1.7 },
  /** Windscreen pillars: blue in front of here (z), above the bonnet's corner ([z, y]). */
  pillar: { z: 0.17, slope: 0.5, foot: [1.15, 0.985] as Pt, x: 0.575 },
  roof: { z: [0.3, -1.95], x: 0.7, lamp: [-1.88, 0.53] as Pt },
  /** Tailgate, red up to |x| and y, down to the bumper's crest; it ends on the flanks, at the line under the lamps ([z, y]). */
  gate: [0.95, 0.96] as Pt,
  corner: [
    [-1.912, 0.9],
    [-1.935, 0.722],
  ] as Pt[],
  crest: 0.722,
  /** The door gaps (|x| from, y from / to) and the mirrors on the front and rear charts. */
  gap: { x: 0.8, y: [0.3, 1.2] },
  /** Door mirrors (z, y, |x| from). */
  mirror: { z: [0.36, 0.6], y: [0.985, 1.13], x: 0.84 },
  /** The bumper's top faces and the lower grille's bars: in front of this line round the bonnet ([z, |x|]). */
  ledge: [
    [1.6, 1.05],
    [1.6, 0.78],
    [1.82, 0.755],
    [1.9, 0.69],
    [1.97, 0.605],
    [2.03, 0.47],
    [Z_NOSE, 0.47],
    [Z_NOSE, 1.05],
  ] as Pt[],
};

/** The same shape on both halves of a chart laid across the car ([z, |x|] from above, [|x|, y] on the ends). */
const across = (
  ctx: CanvasRenderingContext2D,
  chart: 'top' | 'front' | 'rear',
  pts: Pt[],
  style: Fill,
): void => {
  for (const s of [-1, 1])
    fill(
      ctx,
      chart,
      pts.map(([a, b]): Pt => (chart === 'top' ? [a, s * b] : [s * a, b])),
      style,
    );
};

function paintBlend(ctx: CanvasRenderingContext2D): void {
  const { red, yellow, white, blue, black, line, bumper, lip } = BLEND;
  const { middle, tail, rail, fold, stripes, pillar } = BLEND;
  const { roof, gate, corner, crest, gap, mirror, ledge } = BLEND;
  ctx.fillStyle = red;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  fill(ctx, 'bottom', rect(B.z[0], B.z[1], B.x[0], B.x[1]), '#2a2c2f');

  // --- roof, rails and pillars ---
  fill(ctx, 'top', rect(roof.z[1], roof.z[0], -roof.x, roof.x), white);
  sides(ctx, rect(-1.3, 0.4, 1.2, 1.7), white);
  for (const chart of ['front', 'rear'] as const)
    fill(ctx, chart, rect(-1.05, 1.05, 1.05, 1.7), white);
  stripes.z.forEach((z, i) => {
    const style = [yellow, red, blue][i];
    const [, y] = fold[i + 1];
    const at = (h: number): Pt => [z + (y - h) * stripes.slope, h];
    sides(ctx, [at(1.15), at(1.6), [Z_TAIL, 1.6], [Z_TAIL, 1.15]], style);
    const [inner, outer] = rail.x;
    across(
      ctx,
      'top',
      [
        [z - stripes.back, inner],
        [z, outer],
        [z + stripes.back, outer * 2 - inner],
        [Z_TAIL, outer * 2 - inner],
        [Z_TAIL, inner],
      ],
      style,
    );
  });
  const top = (h: number): Pt => [
    pillar.z + (h - fold[0][1]) * pillar.slope,
    h,
  ];
  sides(ctx, [top(1.05), top(1.7), [1.3, 1.7], pillar.foot, [0.72, 1.0]], blue);
  across(ctx, 'top', rect(pillar.z, 0.95, pillar.x, 0.76), blue);

  // --- blue rear quarters behind a white line ---
  const ahead = (pts: Pt[]) => pts.map(([a, b]): Pt => [a + line * 1.4, b]);
  sides(ctx, [...ahead(tail), ...tail.slice().reverse()], white);
  sides(
    ctx,
    [...tail, [Z_TAIL, 0], [Z_TAIL, 1.3], [-1.6, 1.3], [-1.3, 1.1]],
    blue,
  );
  across(ctx, 'top', rect(Z_TAIL, -1.5, 0.66, 0.87), blue);
  across(ctx, 'top', rect(Z_TAIL, roof.lamp[0], roof.lamp[1], 1.05), blue);

  // --- tail: blue, the tailgate red between its lines ---
  fill(ctx, 'rear', rect(-1.05, 1.05, 0, 1.2), blue);
  fill(ctx, 'rear', rect(-gate[0], gate[0], crest - line, gate[1]), white);
  fill(ctx, 'rear', rect(-gate[0], gate[0], crest, gate[1]), red);
  fill(ctx, 'top', rect(Z_TAIL, roof.z[1], -0.72, 0.72), red);
  const flank = (by: number): Pt[] => [
    ...corner.map(([z, y], i): Pt => [z + by, i ? y - by : y]),
    [Z_TAIL, crest - by],
    [Z_TAIL, corner[0][1]],
  ];
  sides(ctx, flank(line), white);
  sides(ctx, flank(0), red);

  // --- front bumper: blue corners, red middle ---
  for (const chart of ['left', 'right', 'front'] as const) {
    const [a0, a1] = chart === 'front' ? [-1.05, 1.05] : [1.2, Z_NOSE];
    fill(ctx, chart, rect(a0, a1, bumper, bumper + line), white);
    fill(ctx, chart, rect(a0, a1, 0, bumper), blue);
  }
  across(ctx, 'top', ledge, blue);
  const centre = (by: number): Pt[] => [
    [0, bumper + line * 2],
    ...middle.map(([x, y]): Pt => [x + by, y]),
    [0, middle[3][1]],
  ];
  across(ctx, 'front', centre(line * 1.3), white);
  across(ctx, 'front', centre(0), red);
  for (const chart of ['left', 'right', 'front'] as const)
    fill(
      ctx,
      chart,
      rect(chart === 'front' ? -1.05 : 1.2, Z_NOSE, 0, lip),
      black,
    );
  // The bar in the lower grille.
  across(ctx, 'top', rect(2.03, Z_NOSE, 0, 0.46), black);
  across(ctx, 'front', rect(0, 0.46, 0.46, 0.5), black);

  // The edges inside the door gaps face forwards / backwards: dark, as a gap looks; the mirrors above them are black.
  for (const chart of ['front', 'rear'] as const)
    across(ctx, chart, rect(gap.x, 1.05, gap.y[0], gap.y[1]), black);
  sides(ctx, rect(...(mirror.z as Pt), ...(mirror.y as Pt)), black);
  across(ctx, 'top', rect(...(mirror.z as Pt), mirror.x, 1.05), black);
}

/**
 * White car with a warm grey sweep: over the front wings and down the front of the doors, along the windows, and again over the
 * rear quarters; red slashes beside it, a red panel on the bonnet's lip and red along the sills. Straight-edged shapes.
 */
const SWEEP = {
  white: '#e4e4e1',
  grey: '#64615e',
  red: '#c4101a',
  black: '#17181b',
  /** Flanks ([z, y]). The grey from the bonnet's edge down to the sill, and back under the windows to a slanted end. */
  front: [
    [1.66, 0.84],
    [1.66, 1.02],
    [-0.8, 1.02],
    [-0.68, 0.92],
    [0.15, 0.82],
    [0.21, 0.76],
    [0.68, 0.2],
    [1.2, 0.2],
  ] as Pt[],
  /** The rear quarter: under the window's rear end down to the strip on the bumper, and up the pillar behind the window. */
  rear: [
    [-1.1, 1.0],
    [-1.28, 0.68],
    [-1.63, 0.68],
    [-1.65, 0.727],
    [Z_TAIL, 0.727],
    [Z_TAIL, 1.3],
    [-1.8, 1.3],
    [-1.69, 1.19],
    [-1.4, 1.02],
  ] as Pt[],
  /** White wheel arches over the grey: [centre z, y, half length ahead, behind, height]. */
  arches: [
    [1.2, 0.32, 0.52, 0.72, 0.56],
    [-1.42, 0.32, 0.455, 0.455, 0.475],
  ],
  /** The front one ends on the wing's rear edge, along the gap to the door, and runs level into the headlamp ([z, y]). */
  wingEdge: [
    [0.823, 0.848],
    [0.793, 0.685],
    [0.763, 0.577],
    [0.733, 0.489],
    [0.71, 0.405],
    [0.7, 0],
  ] as Pt[],
  doorFront: [
    [0.68, 0.2],
    [0.4, 0.533],
    [0.4, 0.848],
  ] as Pt[],
  lampEdge: [
    [1.3, 0.87],
    [1.4, 0.848],
    [1.5, 0.83],
    [1.6, 0.815],
    [1.75, 0.8],
    [1.75, 0.3],
    [1.3, 0.3],
  ] as Pt[],
  doorSlash: [
    [0.2, 0.755],
    [0.15, 0.815],
    [-0.82, 0.93],
    [-0.73, 0.875],
  ] as Pt[],
  doorLine: [
    [0.39, 0.46],
    [0.178, 0.71],
    [-0.425, 0.795],
    [0.09, 0.668],
  ] as Pt[],
  sill: [
    [0.6, 0.2],
    [0.5, 0.33],
    [-0.73, 0.49],
    [-0.93, 0.2],
  ] as Pt[],
  skirt: 0.255,
  /** Bonnet ([z, |x|]): the red panel on its lip, the grey outside, the red slash on the edge of the two, a grey line. */
  panel: [
    [2.06, 0.385],
    [1.95, 0.395],
    [1.84, 0.43],
  ] as Pt[],
  wing: [
    [2.06, 0.405],
    [1.95, 0.415],
    [1.82, 0.455],
    [1.67, 0.5],
    [1.05, 0.72],
    [1.05, 0.8],
    [1.62, 0.8],
    [1.93, 0.62],
    [1.98, 0.5],
  ] as Pt[],
  bonnetSlash: [
    [1.68, 0.505],
    [1.5, 0.585],
    [1.44, 0.665],
    [1.05, 0.745],
    [1.05, 0.7],
    [1.5, 0.555],
  ] as Pt[],
  bonnetLine: [
    [1.76, 0.43],
    [1.36, 0.53],
    [1.27, 0.46],
    [1.38, 0.5],
  ] as Pt[],
  /** Roof ([z, |x|]). */
  roofSlash: [
    [0.11, 0.5],
    [-0.64, 0.5],
    [-0.73, 0.385],
    [0.02, 0.42],
  ] as Pt[],
  roofGrey: [
    [-0.69, 0.5],
    [-1.03, 0.5],
    [-1.18, 0.36],
    [-0.79, 0.385],
  ] as Pt[],
  roofLine: [
    [-0.47, 0.37],
    [-0.55, 0.325],
    [-1.44, 0.28],
    [-0.84, 0.36],
  ] as Pt[],
  /** Tailgate ([|x|, y]): the grey comes round beside the lamps, a red slash at its end. */
  tailGrey: [
    [1.05, 0.725],
    [1.05, 1.0],
    [0.4, 1.0],
    [0.33, 0.725],
  ] as Pt[],
  tailSlash: [
    [0.385, 1.0],
    [0.355, 1.0],
    [0.285, 0.725],
    [0.315, 0.725],
  ] as Pt[],
  /** Nose ([|x|, y]): grey between the grilles, red bars in the upper one, a red line along the lower one's foot. */
  noseGrey: [
    [0, 0.665],
    [0.37, 0.665],
    [0.3, 0.6],
    [0, 0.6],
  ] as Pt[],
  bars: [0.45, 0.665],
  foot: { x: 0.47, y: [0.315, 0.365] },
  lip: 0.3,
  mirror: { z: [0.36, 0.6], y: [0.985, 1.13], x: 0.84 },
};

function paintSweep(ctx: CanvasRenderingContext2D): void {
  const { white, grey, red, black, mirror, foot, lip } = SWEEP;
  const body = rect(B.z[0], B.z[1], B.x[0], B.x[1]);
  ctx.fillStyle = white;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  fill(ctx, 'bottom', body, '#2a2c2f');

  // --- flanks ---
  sides(ctx, SWEEP.front, grey);
  sides(ctx, SWEEP.rear, grey);
  for (const [z, y, ahead, behind, b] of SWEEP.arches)
    sides(
      ctx,
      Array.from({ length: 49 }, (_, i): Pt => {
        const t = (i / 48) * Math.PI;
        const a = i < 24 ? ahead : behind;
        return [z + Math.cos(t) * a, y + Math.sin(t) * b];
      }).concat([
        [z - behind, 0],
        [z + ahead, 0],
      ]),
      white,
    );
  sides(ctx, SWEEP.lampEdge, white);
  // The door, behind the wing's edge.
  sides(ctx, [...SWEEP.wingEdge, ...SWEEP.doorFront], grey);
  sides(ctx, SWEEP.doorLine, grey);
  sides(ctx, SWEEP.doorSlash, red);
  sides(ctx, SWEEP.sill, red);
  sides(ctx, rect(1.0, -1.2, 0, SWEEP.skirt), black);
  sides(ctx, rect(1.4, Z_NOSE, 0, lip), black);
  sides(ctx, rect(Z_TAIL, -1.6, 0, lip), black);
  sides(ctx, rect(...(mirror.z as Pt), ...(mirror.y as Pt)), red);
  // The post between the side windows.
  sides(ctx, rect(-0.7, -0.45, 1.035, 1.4), black);

  // --- from above: shoulders under the windows, bonnet, roof ---
  across(ctx, 'top', rect(-0.75, 1.0, 0.76, 0.84), grey);
  across(ctx, 'top', rect(-1.75, -1.5, 0.66, 0.87), grey);
  across(ctx, 'top', rect(-0.6, 0.45, 0.8, 0.87), red);
  across(ctx, 'top', rect(...(mirror.z as Pt), mirror.x, 1.05), red);
  across(ctx, 'top', SWEEP.wing, grey);
  across(ctx, 'top', SWEEP.bonnetSlash, red);
  across(ctx, 'top', SWEEP.bonnetLine, grey);
  across(ctx, 'top', [...SWEEP.panel, [1.84, 0], [2.06, 0]], red);
  // The bar in the lower grille.
  across(ctx, 'top', rect(2.03, Z_NOSE, 0, 0.46), black);
  across(ctx, 'front', rect(0, 0.46, 0.46, 0.5), black);
  across(ctx, 'top', SWEEP.roofSlash, red);
  across(ctx, 'top', SWEEP.roofGrey, grey);
  across(ctx, 'top', SWEEP.roofLine, grey);

  // --- ends ---
  across(ctx, 'front', rect(0.36, 0.8, 0.7, 0.98), grey);
  across(ctx, 'front', rect(0, SWEEP.bars[0], SWEEP.bars[1], 0.787), red);
  across(ctx, 'front', rect(0, 0.36, 0.78, 0.98), red);
  across(ctx, 'front', SWEEP.noseGrey, grey);
  across(ctx, 'front', rect(0, foot.x, foot.y[0], foot.y[1]), red);
  across(ctx, 'rear', SWEEP.tailGrey, grey);
  across(ctx, 'rear', SWEEP.tailSlash, red);
  for (const chart of ['front', 'rear'] as const) {
    across(ctx, chart, rect(0, 1.05, 0, lip), black);
    // Door gaps, then the posts and the mirrors above them.
    across(ctx, chart, rect(0.8, 1.05, lip, 0.98), black);
    across(ctx, chart, rect(0.5, 0.8, 1.03, 1.38), black);
    across(ctx, chart, rect(0.8, 1.05, 0.98, 1.2), red);
  }
}

/** The colours of the two blocks (`team`: the colours given). */
const blocks = (info: LiveryInfo): { red: string; blue: string } => ({
  red: info.design === 'own' ? RED : info.accent,
  blue: info.design === 'own' ? BLUE : info.accent2,
});

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  if (info.design === 'plain') return baseCoat(ctx, info.base);
  if (info.design === 'blend') return paintBlend(ctx);
  if (info.design === 'sweep') return paintSweep(ctx);
  const { red, blue } = blocks(info);

  ctx.fillStyle = red;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  // Underside: dark undercoat wherever the body faces down.
  fill(ctx, 'bottom', rect(B.z[0], B.z[1], B.x[0], B.x[1]), '#2a2c2f');

  // --- sides: blue in front of the door split, red behind it (the rear stays red down to the sill), black sill ---
  sides(
    ctx,
    [
      [Z_NOSE, 0],
      [Z_NOSE, 1.7],
      [splitZ(1.7), 1.7],
      [splitZ(0), 0],
    ],
    blue,
  );
  const yellow = info.design === 'own' ? YELLOW : info.accent;
  const disc: Pt[] = Array.from({ length: 48 }, (_, i): Pt => {
    const a = (i / 48) * Math.PI * 2;
    return [
      DISC.z + Math.cos(a) * DISC.r,
      Math.min(DISC.top, DISC.y + Math.sin(a) * DISC.r),
    ];
  });
  sides(ctx, disc, yellow);
  sides(ctx, rect(Z_NOSE, Z_TAIL, 0.1, 0.3), '#141516');

  // --- ends: blue nose; red tail with a blue bumper: trapezoid under the bumper line, white line on its diagonals ---
  fill(ctx, 'front', rect(-1.05, 1.05, 0, 1.7), blue);
  const bumper = (grow: number): Pt[] => {
    const foot = BUMPER_X[1] + grow;
    const head = BUMPER_X[0] + grow;
    return [
      [-foot, 0],
      [foot, 0],
      [foot, BUMPER_FOOT_Y],
      [head, BUMPER_Y],
      [-head, BUMPER_Y],
      [-foot, BUMPER_FOOT_Y],
    ];
  };
  fill(ctx, 'rear', bumper(WHITE_LINE), WHITE);
  fill(ctx, 'rear', bumper(0), blue);

  // --- top: blue forward of the door split (windscreen pillars, cowl, hood), red piece at the nose end of the hood,
  // white roof with a red edge following the door line and a red square ---
  fill(ctx, 'top', rect(splitZ(1.45), Z_NOSE, -1.05, 1.05), blue);
  const hood: Pt[] = [
    ...HOOD_CREST.map(([z, x]): Pt => [z, -x]),
    ...HOOD_CREST.map(([z, x]): Pt => [z, x]).reverse(),
  ];
  fill(ctx, 'top', hood, red);
  // ... and over the hood's front lip, which faces forward (front chart).
  // The red runs straight down the nose to the bottom (grille bars included), NOSE_GAP inside the headlamps.
  const nose: Pt[] = LAMP_INNER.map(([y, x]): Pt => [x - NOSE_GAP, y]);
  fill(
    ctx,
    'front',
    [
      [-nose[0][0], 0],
      [nose[0][0], 0],
      ...nose,
      [HOOD_HALF, HOOD_TOP_Y],
      [HOOD_HALF, 1.7],
      [-HOOD_HALF, 1.7],
      [-HOOD_HALF, HOOD_TOP_Y],
      ...nose.map(([x, y]): Pt => [-x, y]).reverse(),
    ],
    red,
  );
  // The grille bars' top faces (top chart).
  fill(ctx, 'top', rect(GRILLE_TOP_Z, Z_NOSE, -HOOD_HALF, HOOD_HALF), red);
  const lineHalf = HOOD_CREST[0][1];
  fill(
    ctx,
    'top',
    [
      [HOOD_REAR_Z - HOOD_LINE, -lineHalf],
      [HOOD_REAR_Z - HOOD_LINE, lineHalf],
      [HOOD_REAR_Z, lineHalf],
      [HOOD_REAR_Z, -lineHalf],
    ],
    WHITE,
  );
  const edge = (side: 1 | -1): Pt[] =>
    ROOF_EDGE.map(([z, x]): Pt => [z, side * (x - ROOF_RED)]);
  fill(ctx, 'top', [...edge(-1), ...edge(1).reverse()], WHITE);
  fill(
    ctx,
    'top',
    [
      [SQUARE.z - SQUARE.h, -SQUARE.h],
      [SQUARE.z + SQUARE.h, -SQUARE.h],
      [SQUARE.z + SQUARE.h, SQUARE.h],
      [SQUARE.z - SQUARE.h, SQUARE.h],
    ],
    red,
  );
}

export const citroenC4Livery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew(info) {
    if (info.design === 'sweep')
      return {
        main: SWEEP.white,
        second: SWEEP.red,
        third: SWEEP.grey,
        motif: 'slant',
      };
    if (info.design === 'blend')
      return {
        main: BLEND.red,
        second: BLEND.blue,
        third: BLEND.yellow,
        motif: 'split',
      };
    const { red, blue } = blocks(info);
    return { main: red, second: blue, third: WHITE, motif: 'split' };
  },
};
