import { Rng } from '../../../../shared/rng';
import { atlasKit, type Pt } from '../shared/atlas-painter';
import { colorGap, plainCrew, type LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import { ATLAS } from '../zastava-101/paint';

/**
 * Paint of the Rally Edition, on the road car's atlas layout (cars/zastava-101/paint.ts): the liveries (three-colour
 * stripes on white or dark blue, blue and teal shards) and the dust of a stage. The atlas's unused bottom chart holds the windscreen sun strip, the mud flaps' rubber, a red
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
const WHITE = '#f1efe9';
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
type Band = [number, number, string][];
const BAND: Band = [
  [-0.062, -0.006, NAVY],
  [-0.006, 0.008, YELLOW],
  [0.008, 0.066, RED],
];
/** The same on dark blue: a broad white one in place of the navy. */
const BAND_ON_NAVY: Band = [
  [-0.098, -0.006, WHITE],
  [-0.006, 0.008, '#c79a43'],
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

/** 'shards' (z, y): a teal and a navy wedge along the doors, then chevrons into a blue tail. */
const SHARDS = {
  blue: '#213b80',
  navy: '#17295f',
  teal: '#2596ae',
  black: '#15171f',
  lime: '#b9d629',
  side: [
    // The tail: from the chevrons back to a slanting edge above the lamps, up to the rear window.
    [
      'blue',
      [
        [-1.048, 0.9],
        [-0.927, 0.609],
        [-1.2, 0.448],
        [-1.2, 0.2],
        [-1.6, 0.2],
        [-1.686, 0.545],
        [-1.716, 0.609],
        [-2.06, 0.81],
        [-2.3, 0.81],
        [-2.3, 1.1],
        [-1.51, 1.1],
        [-1.424, 0.911],
        [-1.3, 0.9],
      ],
    ],
    [
      'teal',
      [
        [-1.304, 0.9],
        [-1.45, 1.18],
        [-1.54, 1.18],
        [-1.374, 0.9],
      ],
    ],
    [
      'teal',
      [
        [0.594, 0.245],
        [-0.817, 0.754],
        [-0.735, 0.572],
        [0.5, 0.26],
      ],
    ],
    [
      'navy',
      [
        [0.447, 0.241],
        [-0.725, 0.541],
        [-1.2, 0.27],
        [-1.2, 0.241],
      ],
    ],
    [
      'teal',
      [
        [-0.915, 0.9],
        [-0.771, 0.565],
        [-1.2, 0.315],
        [-1.2, 0.35],
        [-0.8, 0.579],
        [-0.947, 0.9],
      ],
    ],
    [
      'black',
      [
        [-0.947, 0.9],
        [-0.8, 0.579],
        [-1.2, 0.35],
        [-1.2, 0.408],
        [-0.871, 0.593],
        [-1.002, 0.9],
      ],
    ],
  ] as ['blue' | 'navy' | 'teal' | 'black', Pt[]][],
};

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  const stripes = info.design === 'own';
  const shards = info.design === 'shards';
  const onNavy = stripes && colorGap(info.base, NAVY) < 0.4;
  const BANDS = onNavy ? BAND_ON_NAVY : BAND;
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
    for (const [d0, d1, color] of BANDS)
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
        for (const [d0, d1, color] of BANDS)
          fill(
            rect(s * (0.365 - d0), 0.7, s * (0.365 - d1), 0.8),
            frontPx,
            color,
          );
      });
    }
    // The same pair over the tail, clear of the lamps: hatch and tail panel.
    for (const s of [1, -1])
      for (const [d0, d1, color] of BANDS) {
        const [x0, x1] = [s * Math.min(0.33 - d0, 0.392), s * (0.33 - d1)];
        on('rear', () => fill(rect(x0, 0.15, x1, 0.8), rearPx, color));
        on('top', () => {
          fill(rect(-2.2, x0, -1.66, x1), topPx, color);
        });
      }
  }

  if (shards) {
    const { blue, teal, lime } = SHARDS;
    for (const chart of ['left', 'right'] as const)
      on(chart, () => {
        for (const [color, pts] of SHARDS.side)
          fill(pts, (z, y) => sidePx(chart, z, y), SHARDS[color]);
      });
    for (const s of [1, -1]) {
      const top = (pts: Pt[], color: string) =>
        fill(pts, (z, x) => topPx(z, s * x), color);
      on('top', () => {
        // Bonnet: a teal and a blue line, the blue one widening into a block at the windscreen.
        top(rect(0.6, 0.325, 1.66, 0.365), teal);
        top(rect(0.6, 0.392, 1.66, 0.425), blue);
        top(
          [
            [0.879, 0.42],
            [0.779, 0.66],
            [0.547, 0.66],
            [0.58, 0.392],
          ],
          blue,
        );
        // Tail: white down the middle between teal lines, blue outside.
        top(rect(-2.3, 0.4, -1.575, 0.82), blue);
        // The pillar's teal band, on over its edge to the rear window.
        top(rect(-1.54, 0.45, -1.45, 0.82), teal);
        top(rect(-2.3, 0.33, -1.66, 0.375), teal);
      });
      on('front', () => {
        fill(rect(s * 0.325, 0.7, s * 0.365, 0.8), frontPx, teal);
        fill(rect(s * 0.392, 0.7, s * 0.425, 0.8), frontPx, blue);
        fill(rect(0, 0.15, s * 0.29, 0.36), frontPx, lime);
      });
      on('rear', () => {
        fill(rect(s * 0.33, 0.15, s * 0.392, 0.8), rearPx, blue);
        fill(rect(s * 0.33, 0.15, s * 0.348, 0.8), rearPx, teal);
      });
    }
  }

  // Windscreen sun strip.
  const [sx, sy] = [(BX + 0.02) * K, (BY + 0.02) * K];
  ctx.fillStyle = onNavy ? RED : shards ? WHITE : NAVY;
  ctx.fillRect(sx - 4, sy - 4, STRIP.w * K + 8, STRIP.h * K + 8);
  text(
    'GRAVEL RALLY',
    [sx + (STRIP.w / 2) * K, sy + (STRIP.h / 2) * K],
    0.085,
    STRIP.w * 0.86,
    shards ? SHARDS.navy : '#ffffff',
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
  ctx.fillRect(STEEL[0] * K, STEEL[1] * K, STEEL[2] * K, STEEL[3] * K);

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
    g.addColorStop(1, `rgba(116,96,70,${onNavy ? 0.2 : 0.32})`);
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
  crew: (info) => {
    if (info.design === 'shards')
      return {
        main: info.base,
        second: SHARDS.blue,
        third: SHARDS.teal,
        motif: 'slant',
      };
    if (info.design !== 'own') return plainCrew(info.base);
    const second = colorGap(info.base, NAVY) < 0.4 ? WHITE : NAVY;
    return { main: info.base, second, third: RED, motif: 'stripes' };
  },
};
