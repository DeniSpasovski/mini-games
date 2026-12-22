import { atlasKit, rect, type Pt } from '../shared/atlas-painter';
import type { LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint for the Audi RS6 BODY (imported GLB, atlas layout in model.source.json). Glass, lamps, trim and the cockpit are
 * separate parts (`gltf.parts` in model.source.json), so nothing painted here can reach them. Shapes only, no logos or
 * lettering: a white front, a red rear, and a black and a grey band leaning forward between them, repeated across the bonnet.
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

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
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
  // The edges inside the door gaps face forwards / backwards, further out than the nose and the tail: dark, as a gap looks.
  for (const end of ['front', 'rear'] as const)
    P.end(end, [...GAPS_FOOT[end], ...GAPS], GAP);

  const half = B.x[1];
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
  ctx.restore();
}

export const audiRs6Livery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew: (info) => ({
    main: info.base,
    second: RED,
    third: BLACK,
    motif: 'slant',
  }),
};
