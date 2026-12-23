import { rect, type AtlasKit, type Pt } from '../shared/atlas-painter';
import type { CrewLivery } from '../shared/livery';

/**
 * The WRX STI's fade: light blue at the nose, through blue and violet to magenta at the rear wheels, broken up by splinters of
 * its own neighbouring tones; charcoal bonnet, roof and tail with torn edges, and runs of paint over them. Our own shapes, no
 * logos or lettering. All coordinates are model space (metres).
 */
const FADE: [z: number, color: string][] = [
  [2.1, '#7bdcf2'],
  [1.7, '#3cc6ec'],
  [1.15, '#22a3e8'],
  [0.6, '#2f6be0'],
  [0.1, '#4343cf'],
  [-0.45, '#6c34c8'],
  [-1.0, '#9a2fcb'],
  [-1.6, '#bb30d0'],
];
const ICE = '#a9e9f8';
const NOSE = '#4ccbec';
const MAGENTA = '#b030cc';
const CHARCOAL = '#1e1f23';
const WHITE = '#eceef0';

/** A splinter: from [z, y], this long and wide, pointing at `turn` degrees (0 = forwards, 90 = up). */
type Splinter = [z: number, y: number, len: number, wide: number, turn: number];
const splinter = ([z, y, len, wide, turn]: Splinter): Pt[] => {
  const a = (turn * Math.PI) / 180;
  const at = (along: number, off: number): Pt => [
    z + Math.cos(a) * along * len - Math.sin(a) * off * wide,
    y + Math.sin(a) * along * len + Math.cos(a) * off * wide,
  ];
  return [
    at(0, 0),
    at(0.22, 0.5),
    at(0.36, 0.28),
    at(0.68, 0.5),
    at(1, 0),
    at(0.74, -0.24),
    at(0.52, -0.5),
    at(0.3, -0.22),
  ];
};

/** Splinters in the tone from further back (darker), then in the tone from further forward (lighter). */
const DARKER: Splinter[] = [
  [1.95, 0.3, 0.6, 0.1, 150],
  [1.72, 0.52, 0.55, 0.08, 155],
  [1.45, 0.66, 0.6, 0.1, 158],
  [1.05, 0.72, 0.5, 0.09, 160],
  [0.72, 0.3, 0.6, 0.12, 150],
  [0.7, 0.62, 0.65, 0.1, 160],
  [0.2, 0.36, 0.7, 0.12, 150],
  [0.05, 0.7, 0.6, 0.09, 162],
  [-0.4, 0.3, 0.65, 0.12, 148],
  [-0.55, 0.6, 0.6, 0.1, 156],
  [0.6, 1.0, 0.7, 0.07, 155],
  [-0.2, 1.36, 0.7, 0.06, 178],
];
const LIGHTER: Splinter[] = [
  [1.9, 0.44, 0.5, 0.06, 158],
  [1.5, 0.82, 0.6, 0.06, 165],
  [0.95, 0.62, 0.55, 0.07, 152],
  [0.62, 0.48, 0.6, 0.08, 156],
  [0.35, 0.82, 0.65, 0.06, 165],
  [-0.05, 0.52, 0.6, 0.08, 152],
  [-0.5, 0.82, 0.6, 0.07, 160],
  [-0.65, 0.42, 0.5, 0.07, 150],
  [-1.15, 0.78, 0.6, 0.07, 160],
  [-1.3, 1.02, 0.5, 0.06, 150],
];
/** Charcoal splinters low on the flank and on the bumper corners. */
const TORN: Splinter[] = [
  [1.92, 0.22, 0.42, 0.09, 140],
  [1.66, 0.2, 0.42, 0.08, 130],
  [1.75, 0.62, 0.34, 0.035, 160],
  [0.7, 0.12, 0.5, 0.12, 140],
  [0.45, 0.6, 0.4, 0.035, 155],
  [0.32, 0.12, 0.5, 0.1, 140],
  [0.02, 0.12, 0.62, 0.13, 142],
  [-0.38, 0.12, 0.56, 0.12, 138],
  [-0.3, 0.58, 0.42, 0.04, 158],
  [-0.72, 0.12, 0.66, 0.15, 135],
  [-0.85, 0.64, 0.4, 0.05, 155],
];
/** The charcoal tail: its front edge on the flank, torn into fingers that point forwards ([z, y], bottom to top). */
const TAIL_EDGE: Pt[] = [
  [-1.98, 0],
  [-1.9, 0.42],
  [-1.98, 0.5],
  [-1.66, 0.62],
  [-1.98, 0.67],
  [-1.52, 0.75],
  [-1.96, 0.79],
  [-1.42, 0.9],
  [-1.92, 0.93],
  [-1.7, 1.03],
  [-1.98, 1.06],
  [-2.02, 1.5],
];
/** Runs from the flank back over the tail ([z from, z to, y, width]). */
const TAIL_RUNS: [number, number, number, number][] = [
  [-1.85, -2.3, 0.705, 0.035],
  [-1.85, -2.16, 0.56, 0.03],
  [-1.85, -2.05, 0.85, 0.028],
];

/** Bonnet: the charcoal panel, half ([z, x]): torn front edge from the middle outwards, then back along the shut line. */
const BONNET: Pt[] = [
  [1.63, 0],
  [1.6, 0.05],
  [1.76, 0.1],
  [1.7, 0.17],
  [1.83, 0.21],
  [1.62, 0.26],
  [1.78, 0.31],
  [1.72, 0.39],
  [1.86, 0.47],
  [1.66, 0.5],
  [1.69, 0.57],
  [1.52, 0.6],
  [1.56, 0.69],
  [1.3, 0.72],
  [1.1, 0.735],
  [0.9, 0.73],
  [0.8, 0.6],
  [0.8, 0],
];
/** Splashes of the light blue thrown back over the panel ([z, x], mirrored). */
const SPLASHES: Pt[][] = [
  [
    [1.8, 0.24],
    [1.6, 0.2],
    [1.44, 0.23],
    [1.58, 0.26],
    [1.52, 0.33],
    [1.7, 0.31],
  ],
  [
    [1.76, 0.5],
    [1.55, 0.49],
    [1.36, 0.55],
    [1.53, 0.55],
    [1.62, 0.62],
  ],
];
/** Light-blue runs over the bonnet, from its front edge back ([z, x] points, rounded off), and their width. */
const BONNET_RUNS: [width: number, path: Pt[]][] = [
  [
    0.02,
    [
      [1.7, 0.03],
      [1.5, 0.02],
      [1.38, 0.07],
      [1.24, 0.05],
      [1.1, 0.09],
      [1.0, 0.08],
    ],
  ],
  [
    0.024,
    [
      [1.78, 0.22],
      [1.55, 0.21],
      [1.4, 0.27],
      [1.22, 0.24],
      [1.06, 0.3],
      [0.9, 0.29],
    ],
  ],
  [
    0.018,
    [
      [1.8, 0.35],
      [1.58, 0.36],
      [1.44, 0.41],
      [1.3, 0.39],
      [1.18, 0.42],
    ],
  ],
  [
    0.022,
    [
      [1.72, 0.52],
      [1.46, 0.53],
      [1.32, 0.48],
      [1.14, 0.54],
      [0.95, 0.52],
    ],
  ],
  [
    0.018,
    [
      [1.62, 0.66],
      [1.42, 0.63],
      [1.28, 0.67],
      [1.12, 0.65],
    ],
  ],
  [
    0.022,
    [
      [1.75, -0.12],
      [1.5, -0.11],
      [1.36, -0.16],
      [1.16, -0.12],
      [0.98, -0.17],
    ],
  ],
  [
    0.02,
    [
      [1.8, -0.24],
      [1.56, -0.25],
      [1.42, -0.31],
      [1.28, -0.28],
      [1.14, -0.32],
    ],
  ],
  [
    0.024,
    [
      [1.76, -0.42],
      [1.52, -0.41],
      [1.36, -0.47],
      [1.16, -0.43],
      [0.92, -0.49],
    ],
  ],
  [
    0.018,
    [
      [1.66, -0.6],
      [1.44, -0.6],
      [1.3, -0.56],
      [1.1, -0.61],
      [0.98, -0.59],
    ],
  ],
];
/** Charcoal splinters across the nose, around the grille and the lower intakes ([x, y], mirrored, see `Splinter`). */
const NOSE_TORN: Splinter[] = [
  [0.86, 0.36, 0.3, 0.05, 160],
  [0.5, 0.42, 0.34, 0.05, 28],
  [0.86, 0.6, 0.36, 0.035, 172],
];
const NOSE_LIGHT: Splinter[] = [
  [0.1, 0.64, 0.6, 0.06, 6],
  [0.45, 0.5, 0.42, 0.06, 20],
  [0.9, 0.46, 0.4, 0.05, 165],
];
/** Magenta runs down the boot lid ([x, lowest y, width]); they start on its top. */
const BOOT_RUNS: [number, number, number][] = [
  [0.47, 0.5, 0.04],
  [0.24, 0.72, 0.03],
  [0.05, 0.42, 0.032],
  [-0.16, 0.66, 0.028],
  [-0.3, 0.46, 0.045],
  [-0.52, 0.6, 0.032],
];
/** The boot lid starts behind the rear window (z). */
const BOOT_Z = -2.02;
/** Half width of the roof panel: the rails beside it wear the fade. */
const ROOF_X = 0.555;
/** Wing end plates (z up to, y from). */
const PLATES = { z: -2.0, y: 1.1 };
/** Door mirrors: their shells from above ([z, x]) and from the front (|x| and y from). */
const MIRROR_TOP: Pt[] = [
  [0.18, 1.05],
  [0.18, 0.93],
  [0.3, 0.79],
  [0.42, 0.79],
  [0.42, 1.05],
];
const MIRROR_FRONT: Pt = [0.79, 0.955];
/** Everything above / outside this on the front chart is behind the nose. */
const EDGES = { x: 0.86, y: 1.02 };

export function fade(ctx: CanvasRenderingContext2D, kit: AtlasKit): void {
  const { B, K, Painter, baseCoat, sidePx, topPx, rearPx } = kit;
  const P = new Painter(ctx);
  baseCoat(ctx, NOSE);

  /** The fade along z on a chart, moved `shift` metres forwards. */
  const along = (px: (z: number) => Pt, shift = 0): CanvasGradient => {
    const [front, back] = [FADE[0][0], FADE[FADE.length - 1][0]];
    const g = ctx.createLinearGradient(...px(front), ...px(back));
    for (const [z, color] of FADE)
      g.addColorStop(
        Math.min(1, Math.max(0, (front - z - shift) / (front - back))),
        color,
      );
    return g;
  };
  const run = (
    px: (a: number, b: number) => Pt,
    path: Pt[],
    width: number,
    color: string,
  ) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width * K;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const pts = path.map(([a, b]) => px(a, b));
    ctx.moveTo(...pts[0]);
    // Round every bend: curves from middle to middle of the straight pieces.
    for (let i = 1; i < pts.length - 1; i++)
      ctx.quadraticCurveTo(
        ...pts[i],
        (pts[i][0] + pts[i + 1][0]) / 2,
        (pts[i][1] + pts[i + 1][1]) / 2,
      );
    ctx.lineTo(...pts[pts.length - 1]);
    ctx.stroke();
  };

  // --- flanks ---
  for (const s of ['left', 'right'] as const) {
    const px = (z: number): Pt => sidePx(s, z, 0);
    P.side(rect(B.z[0], B.y[0], B.z[1], B.y[1]), along(px), s);
    const darker = along(px, 0.42);
    for (const p of DARKER) P.side(splinter(p), darker, s);
    const lighter = along(px, -0.4);
    for (const p of LIGHTER) P.side(splinter(p), lighter, s);
    for (const p of TORN) P.side(splinter(p), CHARCOAL, s);
    P.side([...TAIL_EDGE, [B.z[0], B.y[1]], [B.z[0], 0]], CHARCOAL, s);
    for (const [z0, z1, y, width] of TAIL_RUNS)
      run(
        (z, v) => sidePx(s, z, v),
        [
          [z0, y],
          [z1, y],
        ],
        width,
        MAGENTA,
      );
  }
  P.side(rect(B.z[0], PLATES.y, PLATES.z, B.y[1]), WHITE);

  // --- from above: the fade on the wings and rails, charcoal bonnet, roof and boot ---
  P.top(
    rect(B.z[0], B.x[0], B.z[1], B.x[1]),
    along((z) => topPx(z, 0)),
    false,
  );
  P.top(rect(1.45, 0, B.z[1], 0.8), ICE);
  P.top(BONNET, CHARCOAL);
  for (const p of SPLASHES) P.top(p, ICE);
  for (const [width, path] of BONNET_RUNS) run(topPx, path, width, ICE);
  P.top(rect(-1.6, 0, 0.12, ROOF_X), CHARCOAL);
  P.top(rect(B.z[0], 0, BOOT_Z, B.x[1]), CHARCOAL);
  P.top(MIRROR_TOP, WHITE);

  // --- ends: light-blue nose, charcoal tail ---
  for (const p of NOSE_LIGHT) P.end('front', splinter(p), ICE);
  for (const p of NOSE_TORN) P.end('front', splinter(p), CHARCOAL);
  // Edges that face forwards further back: the roof's, the wing's and those inside the door gaps.
  P.end('front', rect(0, EDGES.y, B.x[1], B.y[1]), CHARCOAL);
  P.end('front', rect(EDGES.x, 0.25, B.x[1], EDGES.y), CHARCOAL);
  P.end('front', rect(...MIRROR_FRONT, B.x[1], B.y[1]), WHITE);
  P.end('rear', rect(0, B.y[0], B.x[1], B.y[1]), CHARCOAL);
  for (const [x, y, width] of BOOT_RUNS) {
    run(
      topPx,
      [
        [BOOT_Z - 0.06, x],
        [B.z[0], x],
      ],
      width,
      MAGENTA,
    );
    run(
      rearPx,
      [
        [x, B.y[1]],
        [x, y],
      ],
      width,
      MAGENTA,
    );
  }
}

export const fadeCrew: CrewLivery = {
  main: '#2f6be0',
  second: CHARCOAL,
  third: MAGENTA,
  motif: 'slant',
  suit: 'fade',
};
