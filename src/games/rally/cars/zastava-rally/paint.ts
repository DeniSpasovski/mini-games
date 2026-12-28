import { atlasKit, type Pt } from '../shared/atlas-painter';
import type { LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import { ATLAS } from '../zastava-101/paint';

/**
 * Paint of the Rally Edition, on the road car's atlas layout (cars/zastava-101/paint.ts): the three-colour stripes,
 * lettering and stickers. The atlas's unused bottom chart holds the windscreen sun strip and a red patch (mud flaps,
 * harness). The start numbers are not painted: they are the rally plates (`doorBadge.round`).
 */
const { K, sidePx, topPx, rearPx } = atlasKit(ATLAS);
const W = Math.ceil(ATLAS.width * K);
const H = Math.ceil(ATLAS.height * K);
const uv = ([x, y]: Pt): Pt => [x / W, y / H];
const [BX, BY] = ATLAS.charts.bottom;

/** Size of the sun strip (m). */
export const STRIP = { w: 1.2, h: 0.14 };
/** UV of a point on the sun strip: u 0..1 from the reader's left, v 0..1 from its top. */
export const uvStrip = (u: number, v: number): Pt =>
  uv([(BX + 0.02 + u * STRIP.w) * K, (BY + 0.02 + v * STRIP.h) * K]);
const RED_PATCH = [BX + 0.02, BY + 0.3, 0.2] as const;
/** Every vertex of a red part (mud flap, harness strap) takes this texel. */
export const uvRed = uv([
  (RED_PATCH[0] + RED_PATCH[2] / 2) * K,
  (RED_PATCH[1] + RED_PATCH[2] / 2) * K,
]);

const NAVY = '#1b2455';
const YELLOW = '#f0b323';
const RED = '#c5161d';
const INK = '#15171b';

/** An open polyline moved `d` to the side (mitred). */
function offset(pts: Pt[], d: number): Pt[] {
  return pts.map((p, i) => {
    const normal = (a: Pt, b: Pt): Pt => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    };
    const n0 = i > 0 ? normal(pts[i - 1], p) : normal(p, pts[i + 1]);
    const n1 = i + 1 < pts.length ? normal(p, pts[i + 1]) : n0;
    const k = 1 + n0[0] * n1[0] + n0[1] * n1[1];
    return [p[0] + ((n0[0] + n1[0]) / k) * d, p[1] + ((n0[1] + n1[1]) / k) * d];
  });
}

/** Stripe parts across the band: offsets from its middle line (m) and colour. */
const BAND: [number, number, string][] = [
  [-0.062, -0.006, NAVY],
  [-0.006, 0.008, YELLOW],
  [0.008, 0.066, RED],
];

/** Flank stripe (z, y): off the bonnet, level along the doors, up the rear pillar. */
const FLANK: Pt[] = [
  [0.89, 0.955],
  [0.355, 0.535],
  [-0.93, 0.535],
  [-1.62, 1.12],
];
/** Its run over the bonnet (z, x): in from the wing top, then straight to the nose. */
const BONNET: Pt[] = [
  [0.7, 0.81],
  [1.04, 0.365],
  [1.66, 0.365],
];

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  const stripes = info.design === 'own';
  ctx.fillStyle = info.base;
  ctx.fillRect(0, 0, W, H);

  const on = (
    chart: 'left' | 'right' | 'top' | 'rear',
    draw: () => void,
  ): void => {
    const [cx, cy] = ATLAS.charts[chart];
    const B = ATLAS.bounds;
    const w = chart === 'rear' ? B.x[1] - B.x[0] : B.z[1] - B.z[0];
    const h = chart === 'top' ? B.x[1] - B.x[0] : B.y[1] - B.y[0];
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx * K, cy * K, w * K, h * K);
    ctx.clip();
    draw();
    ctx.restore();
  };
  const fill = (pts: Pt[], px: (a: number, b: number) => Pt, color: string) => {
    ctx.beginPath();
    pts.forEach(([a, b], i) => {
      const [x, y] = px(a, b);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  const band = (line: Pt[], px: (a: number, b: number) => Pt) => {
    for (const [d0, d1, color] of BAND)
      fill([...offset(line, d0), ...offset(line, d1).reverse()], px, color);
  };
  const rect = (a0: number, b0: number, a1: number, b1: number): Pt[] => [
    [a0, b0],
    [a1, b0],
    [a1, b1],
    [a0, b1],
  ];
  /** Text centred on a canvas point, `h` metres high, at most `w` metres wide. */
  const text = (
    s: string,
    [x, y]: Pt,
    h: number,
    w: number,
    color: string,
    style = 'bold',
  ) => {
    ctx.font = `${style} ${Math.round((h * K) / 0.72)}px Arial, "Liberation Sans", Helvetica, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(s, x, y, w * K);
  };

  if (stripes) {
    for (const s of [1, -1] as const) {
      const chart = s > 0 ? 'left' : 'right';
      on(chart, () => band(FLANK, (z, y) => sidePx(chart, z, y)));
      on('top', () =>
        band(BONNET, (z, x) => topPx(z, s * x) /* mirrored on the right */),
      );
    }
    // One stripe over the tail, left of centre: up the tail panel and hatch, and over the rear screen's frame.
    const tail: [number, number, string][] = [
      [0.19, 0.262, RED],
      [0.262, 0.282, YELLOW],
      [0.282, 0.352, NAVY],
    ];
    for (const [x0, x1, color] of tail) {
      on('rear', () => fill(rect(x0, 0.15, x1, 0.8), rearPx, color));
      on('top', () => {
        fill(rect(-2.2, x0, -1.66, x1), topPx, color);
        fill(rect(-1.31, x0, -1.16, x1), topPx, color);
      });
    }
  }

  // Lettering and stickers (our own, no trade marks).
  for (const s of ['left', 'right'] as const)
    on(s, () => {
      text('ZASTAVA', sidePx(s, -1.86, 0.775), 0.044, 0.26, INK);
      const sticker = (
        z: number,
        y: number,
        w: number,
        label: string,
        back: string,
        ink: string,
      ) => {
        const [x, py] = sidePx(s, z, y);
        ctx.fillStyle = '#f7f7f4';
        ctx.fillRect(
          x - (w / 2) * K - 3,
          py - 0.025 * K - 3,
          w * K + 6,
          0.05 * K + 6,
        );
        ctx.fillStyle = back;
        ctx.fillRect(x - (w / 2) * K, py - 0.025 * K, w * K, 0.05 * K);
        text(label, [x, py], 0.027, w - 0.012, ink);
      };
      sticker(0.56, 0.71, 0.17, 'STOJADIN', '#f7f7f4', RED);
      sticker(-0.95, 0.47, 0.1, '1300', NAVY, '#ffffff');
      sticker(-0.95, 0.405, 0.1, 'YU', '#f7f7f4', INK);
    });
  on('rear', () =>
    text('ZASTAVA 1300', rearPx(-0.3, 0.74), 0.026, 0.3, INK, 'italic bold'),
  );

  // Windscreen sun strip (both lines of the lamp covers and flaps live on this chart too).
  const [sx, sy] = [(BX + 0.02) * K, (BY + 0.02) * K];
  ctx.fillStyle = NAVY;
  ctx.fillRect(sx - 4, sy - 4, STRIP.w * K + 8, STRIP.h * K + 8);
  text(
    'ZASTAVA RALLY',
    [sx + (STRIP.w / 2) * K, sy + (STRIP.h / 2) * K],
    0.085,
    STRIP.w * 0.86,
    '#ffffff',
    'italic bold',
  );
  ctx.fillStyle = '#b4151b';
  ctx.fillRect(
    RED_PATCH[0] * K,
    RED_PATCH[1] * K,
    RED_PATCH[2] * K,
    RED_PATCH[2] * K,
  );

  // A light film of road dust along the sills.
  for (const s of ['left', 'right'] as const)
    on(s, () => {
      const [, y0] = sidePx(s, 0, 0.45);
      const [, y1] = sidePx(s, 0, 0.18);
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, 'rgba(120,100,74,0)');
      g.addColorStop(1, 'rgba(120,100,74,0.34)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y0, W, y1 - y0);
    });
}

export const zastavaRallyAtlas: CarAtlas = { width: W, height: H, paint };
