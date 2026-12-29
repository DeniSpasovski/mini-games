import { Rng } from '../../../../shared/rng';
import { atlasKit, type Pt } from '../shared/atlas-painter';
import { plainCrew, type LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import { ATLAS } from '../zastava-101/paint';

/**
 * Paint of the Rally Edition, on the road car's atlas layout (cars/zastava-101/paint.ts): the three-colour stripes and
 * the dust of a stage. The atlas's unused bottom chart holds the windscreen sun strip, the mud flaps' rubber, a red
 * patch (harness) and a steel one (rivets). The start numbers are not painted: door plates and `bonnetNumber`.
 */
const { K, sidePx, topPx, frontPx, rearPx } = atlasKit(ATLAS);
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
/** Every vertex of a red part (tow strap, harness) takes this texel. */
export const uvRed = uv([
  (RED_PATCH[0] + RED_PATCH[2] / 2) * K,
  (RED_PATCH[1] + RED_PATCH[2] / 2) * K,
]);

/** The mud flaps' rubber (matt): moulded, dusty towards the bottom. */
const FLAP = [BX + 0.3, BY + 0.3, 0.44, 0.5] as const;
export const uvFlap = (u: number, v: number): Pt =>
  uv([(FLAP[0] + u * FLAP[2]) * K, (FLAP[1] + v * FLAP[3]) * K]);

/** Bare steel of the rivets, matt too: one grey on every side of the car, where chrome mirrors sky or ground. */
const STEEL = [FLAP[0] + FLAP[2] + 0.03, FLAP[1], 0.06, 0.06] as const;
export const uvSteel = uv([
  (STEEL[0] + STEEL[2] / 2) * K,
  (STEEL[1] + STEEL[3] / 2) * K,
]);

const NAVY = '#1b2455';
const YELLOW = '#f0b323';
const RED = '#c5161d';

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

/** Flank stripe (z, y): off the bonnet, level along the front door, a step up to the handle line, up the rear pillar. */
const FLANK: Pt[] = [
  [0.86, 0.985],
  [0.5, 0.545],
  [-0.67, 0.545],
  [-0.915, 0.818],
  [-1.46, 0.818],
  [-1.74, 1.2],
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
    chart: 'left' | 'right' | 'top' | 'front' | 'rear',
    draw: () => void,
  ): void => {
    const [cx, cy] = ATLAS.charts[chart];
    const B = ATLAS.bounds;
    const w =
      chart === 'rear' || chart === 'front' ? B.x[1] - B.x[0] : B.z[1] - B.z[0];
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
      // ... and down the bonnet's lip to the grille.
      on('front', () => {
        for (const [d0, d1, color] of BAND)
          fill(
            rect(s * (0.365 - d0), 0.7, s * (0.365 - d1), 0.8),
            frontPx,
            color,
          );
      });
    }
    // The same pair over the tail, clear of the lamps: hatch and tail panel.
    for (const s of [1, -1])
      for (const [d0, d1, color] of BAND) {
        const [x0, x1] = [s * (0.33 - d0), s * (0.33 - d1)];
        on('rear', () => fill(rect(x0, 0.15, x1, 0.8), rearPx, color));
        on('top', () => {
          fill(rect(-2.2, x0, -1.66, x1), topPx, color);
        });
      }
  }

  // Windscreen sun strip.
  const [sx, sy] = [(BX + 0.02) * K, (BY + 0.02) * K];
  ctx.fillStyle = NAVY;
  ctx.fillRect(sx - 4, sy - 4, STRIP.w * K + 8, STRIP.h * K + 8);
  text(
    'GRAVEL RALLY',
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

  ctx.fillStyle = '#7f8286';
  ctx.fillRect(
    ...(STEEL.map((v) => v * K) as [number, number, number, number]),
  );

  // Mud flaps: red rubber, the grooves between its ribs darker, scuffed, caked with dust at the bottom.
  {
    const rng = new Rng(77);
    const [fx, fy, fw, fh] = FLAP.map((v) => v * K);
    ctx.fillStyle = '#8f1318';
    ctx.fillRect(fx - 3, fy - 3, fw + 6, fh + 6);
    for (let i = 0; i <= 9; i++) {
      const x = fx + (i / 9) * fw;
      const g = ctx.createLinearGradient(x - fw / 26, 0, x + fw / 26, 0);
      g.addColorStop(0, 'rgba(30,4,6,0)');
      g.addColorStop(0.5, 'rgba(30,4,6,0.6)');
      g.addColorStop(1, 'rgba(30,4,6,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - fw / 26, fy, fw / 13, fh);
    }
    for (let i = 0; i < 2600; i++) {
      const v = 1 - rng.next() ** 1.7;
      ctx.fillStyle =
        rng.next() < 0.3
          ? `rgba(20,6,6,${0.1 + 0.2 * rng.next()})`
          : `rgba(150,124,92,${0.1 + 0.35 * v * rng.next()})`;
      const w = 1 + 2.5 * rng.next();
      ctx.fillRect(fx + rng.next() * fw, fy + v * fh, w, w * (1 + rng.next()));
    }
    const dust = ctx.createLinearGradient(0, fy, 0, fy + fh);
    dust.addColorStop(0.25, 'rgba(140,116,86,0)');
    dust.addColorStop(1, 'rgba(140,116,86,0.55)');
    ctx.fillStyle = dust;
    ctx.fillRect(fx, fy, fw, fh);
  }

  // Use: dust thrown up along the sills and behind the wheels, stone chips on the leading edges.
  const rng = new Rng(1300);
  for (const s of ['left', 'right'] as const)
    on(s, () => {
      const [, y0] = sidePx(s, 0, 0.5);
      const [, y1] = sidePx(s, 0, 0.2);
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, 'rgba(116,96,70,0)');
      g.addColorStop(1, 'rgba(116,96,70,0.4)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y0, W, y1 - y0);
      // Specks thrown back from the front wheels, thinning out along the doors.
      for (let i = 0; i < 900; i++) {
        const t = rng.next() ** 2;
        const [x, y] = sidePx(
          s,
          0.5 - t * 1.4,
          0.22 + rng.next() ** 1.5 * (0.3 - 0.2 * t),
        );
        const r = (0.0012 + 0.0022 * rng.next() ** 3) * K;
        ctx.fillStyle = `rgba(104,86,62,${0.25 + 0.35 * rng.next()})`;
        ctx.fillRect(x, y, r * 1.5, r);
      }
    });
  on('front', () => {
    const [, y0] = frontPx(0, 0.5);
    const [, y1] = frontPx(0, 0.22);
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, 'rgba(116,96,70,0)');
    g.addColorStop(1, 'rgba(116,96,70,0.32)');
    ctx.fillStyle = g;
    ctx.fillRect(frontPx(-0.82, 0)[0], y0, 1.64 * K, y1 - y0);
    ctx.fillStyle = 'rgba(70,66,60,0.55)';
    for (let i = 0; i < 170; i++) {
      const [x, y] = frontPx(
        (rng.next() - 0.5) * 1.6,
        0.24 + 0.5 * rng.next() ** 1.6,
      );
      const r = (0.0008 + 0.0016 * rng.next()) * K;
      ctx.fillRect(x - r / 2, y - r / 2, r, r * 1.3);
    }
  });
}

export const zastavaRallyAtlas: CarAtlas = {
  width: W,
  height: H,
  // The rubber and the steel beside it.
  matteRect: [
    FLAP[0] * K,
    FLAP[1] * K,
    (STEEL[0] + STEEL[2] - FLAP[0]) * K,
    FLAP[3] * K,
  ],
  paint,
  crew: (info) =>
    info.design === 'own'
      ? { main: info.base, second: NAVY, third: RED, motif: 'stripes' }
      : plainCrew(info.base),
};
