/**
 * The stages' rally event logos, printed on spectators' shirts: a local symbol over the stage name and the year, drawn
 * on a 1200 px canvas. Our own artwork.
 */
const INK = '#17233b';
const S = 1200;
let g: CanvasRenderingContext2D;
type Pt = number[];
type Draw = () => void;
const P = (
  pts: Pt[],
  fill: string | null,
  stroke?: string | null,
  w = 0,
  close = true,
) => {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (close) g.closePath();
  if (fill) {
    g.fillStyle = fill;
    g.fill();
  }
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = w;
    g.stroke();
  }
};
const R = (x: number, y: number, w: number, h: number, fill: string) => (
  (g.fillStyle = fill),
  g.fillRect(x, y, w, h)
);
const C = (
  x: number,
  y: number,
  r: number,
  fill: string,
  a0 = 0,
  a1 = Math.PI * 2,
) => {
  g.beginPath();
  g.arc(x, y, r, a0, a1);
  g.fillStyle = fill;
  g.fill();
};
const cut = (fn: Draw) => {
  g.save();
  g.globalCompositeOperation = 'destination-out';
  fn();
  g.restore();
};
const cross = (x: number, y: number, h: number, c: string, t = 9) => {
  R(x - t / 2, y - h, t, h, c);
  R(x - h * 0.3, y - h * 0.74, h * 0.6, t, c);
};
const waves = (x0: number, x1: number, y: number, c: string, n = 3) => {
  g.strokeStyle = c;
  g.lineWidth = 14;
  g.lineCap = 'round';
  for (let k = 0; k < n; k++) {
    const a = x0 + k * 60,
      b = x1 - k * 60;
    g.beginPath();
    for (let x = a; x <= b; x += 8) {
      const yy = y + k * 36 + Math.sin((x - a) / 34) * 7;
      if (x === a) g.moveTo(x, yy);
      else g.lineTo(x, yy);
    }
    g.stroke();
  }
  g.lineCap = 'butt';
};
// The Stone Bridge, after the Vodno mural (graffiti-art.ts): deck rising to the guard tower, round river arches.
function vodno(acc: string) {
  P(
    [
      [90, 540],
      [170, 440],
      [360, 270],
      [440, 262],
      [640, 420],
      [860, 370],
      [1110, 500],
      [1110, 560],
      [90, 560],
    ],
    acc,
  );
  cross(400, 272, 82, acc, 12);
  const RX = (x: number) => 90 + ((x - 60) * 1020) / 1630;
  const Y = (y: number) => 350 + (y - 174) * 1.45;
  const deck = [
    [60, 300],
    [850, 252],
    [1255, 222],
    [1690, 266],
  ];
  const top = (x: number) => {
    let i = 0;
    while (i + 2 < deck.length && x > deck[i + 1][0]) i++;
    const [[xa, ya], [xb, yb]] = [deck[i], deck[i + 1]];
    const t = Math.min(1, Math.max(0, (x - xa) / (xb - xa)));
    return ya + (yb - ya) * (0.5 - 0.5 * Math.cos(Math.PI * t));
  };
  const body: Pt[] = [];
  for (let x = 60; x <= 1690; x += 10) body.push([RX(x), Y(top(x)) - 14]);
  body.push([RX(1690), Y(410)], [RX(60), Y(410)]);
  // gap between hill and bridge
  cut(() => P(body, '#000', '#000', 26));
  P(body, INK);
  for (const [cx, w] of [
    [150, 70],
    [300, 115],
    [465, 160],
    [705, 180],
    [915, 180],
    [1130, 180],
    [1378, 175],
    [1560, 115],
  ]) {
    const x = RX(cx),
      r = (w * 1020) / 1630 / 2,
      spring = Y(top(cx) + 14) + r + 8;
    cut(() => {
      C(x, spring, r, '#000', Math.PI, 0);
      R(x - r, spring - 1, r * 2, Y(410) - spring + 3, '#000');
    });
  }
  const tx = RX(1255),
    ty = Y(top(1255)) - 18;
  R(tx - 24, ty - 62, 48, 70, INK);
  P(
    [
      [tx - 34, ty - 60],
      [tx, ty - 98],
      [tx + 34, ty - 60],
    ],
    INK,
  );
  cut(() => R(tx - 7, ty - 44, 14, 26, '#000'));
  waves(150, 1050, Y(410) + 22, acc, 2);
}

// Ajvatovci Hill, big, the church of St. Peter and St. Paul and its bell tower on top, the switchbacks up to it.
function ajvatovci(acc: string) {
  const hill = [
    [90, 720],
    [210, 640],
    [330, 500],
    [440, 392],
    [600, 362],
    [760, 392],
    [870, 500],
    [990, 640],
    [1110, 720],
  ];
  P(hill, acc);
  cut(() => {
    g.lineJoin = 'round';
    g.lineCap = 'round';
    P(
      [
        [600, 382],
        [690, 440],
        [470, 505],
        [780, 580],
        [390, 660],
        [620, 735],
      ],
      null,
      '#000',
      26,
      false,
    );
    g.lineCap = 'butt';
  });
  const church = () => {
    g.save();
    g.translate(600, 366);
    g.scale(0.72, 0.72);
    g.translate(-600, -545);
    R(330, 300, 110, 250, INK);
    P(
      [
        [312, 305],
        [385, 222],
        [458, 305],
      ],
      INK,
    );
    R(490, 410, 330, 140, INK);
    P(
      [
        [476, 414],
        [540, 368],
        [780, 368],
        [834, 414],
      ],
      INK,
    );
    C(820, 545, 62, INK, Math.PI * 1.5, 0);
    R(820, 483, 62, 66, INK);
    R(590, 300, 120, 80, INK);
    C(650, 305, 68, INK, Math.PI, 0);
    cut(() => {
      R(362, 330, 46, 50, '#000');
      C(385, 330, 23, '#000', Math.PI, 0);
      R(372, 440, 26, 40, '#000');
      for (const x of [520, 590, 710, 775]) {
        C(x, 456, 15, '#000', Math.PI, 0);
        R(x - 15, 455, 30, 40, '#000');
      }
      for (const x of [618, 650, 682]) R(x - 7, 318, 14, 40, '#000');
      C(650, 492, 26, '#000', Math.PI, 0);
      R(624, 491, 52, 56, '#000');
    });
    g.restore();
  };
  church();
  // wheat ears
  for (const [x, dir] of [
    [150, -1],
    [1050, 1],
  ]) {
    P(
      [
        [x, 600],
        [x + dir * 18, 360],
      ],
      null,
      INK,
      10,
      false,
    );
    for (let k = 0; k < 6; k++) {
      const y = 370 + k * 30,
        cx = x + dir * (17 - k * 2);
      for (const s of [-1, 1]) {
        g.beginPath();
        g.ellipse(cx + s * 17, y, 9, 24, s * 0.55, 0, Math.PI * 2);
        g.fillStyle = acc;
        g.fill();
      }
    }
    C(x + dir * 18, 344, 11, acc);
  }
}

// Kuklica, the stone figures near Kratovo: earth pillars under cap stones, the hills behind.
function petralica(acc: string) {
  P(
    [
      [100, 660],
      [330, 390],
      [480, 500],
      [720, 270],
      [1100, 660],
    ],
    acc,
  );
  const pillar = (x: number, top: number, w: number, cap: number) => {
    const body = [
      [x - w * 0.45, top + 30],
      [x - w * 0.3, top + 100],
      [x - w * 0.55, top + 190],
      [x - w * 0.75, 690],
      [x + w * 0.75, 690],
      [x + w * 0.5, top + 200],
      [x + w * 0.28, top + 110],
      [x + w * 0.42, top + 30],
    ];
    const capPts = [
      [x - cap, top + 22],
      [x - cap * 0.6, top - 22],
      [x + cap * 0.5, top - 30],
      [x + cap, top + 12],
      [x + cap * 0.55, top + 40],
      [x - cap * 0.6, top + 42],
    ];
    cut(() => (P(body, '#000', '#000', 24), P(capPts, '#000', '#000', 24)));
    P(body, INK);
    P(capPts, INK);
  };
  pillar(330, 430, 100, 66);
  pillar(880, 405, 105, 70);
  pillar(470, 320, 120, 82);
  pillar(745, 345, 115, 76);
  pillar(605, 225, 140, 96);
  R(100, 688, 1000, 16, INK);
}

// Lake Ohrid under the Galichica ridge.
function galichica(acc: string) {
  const ridge = [
    [90, 570],
    [250, 430],
    [330, 465],
    [560, 215],
    [690, 355],
    [780, 300],
    [1110, 570],
  ];
  P(ridge, INK);
  // snow / limestone on the tops, the far shoulder lighter
  cut(() => {
    P(
      [
        [470, 312],
        [560, 215],
        [650, 311],
        [610, 290],
        [575, 330],
        [535, 288],
        [505, 325],
      ],
      '#000',
    );
    P(
      [
        [724, 340],
        [780, 300],
        [850, 357],
        [808, 344],
        [782, 372],
        [755, 342],
      ],
      '#000',
    );
  });
  // the lake: one sheet of water with its ripples cut out
  g.fillStyle = acc;
  g.beginPath();
  g.ellipse(600, 668, 510, 82, 0, 0, Math.PI * 2);
  g.fill();
  cut(() => {
    waves(255, 700, 632, '#000', 1);
    waves(505, 950, 672, '#000', 1);
    waves(300, 760, 712, '#000', 1);
  });
}

// Manhattan: One WTC, the Empire State and the Chrysler over a few blocks, the river below.
function jackie(acc: string) {
  C(600, 420, 250, acc);
  const sky: Pt[][] = [];
  const tower = (pts: Pt[]) => sky.push(pts);
  const block = (x: number, y: number, w: number) =>
    tower([
      [x, 640],
      [x, y],
      [x + w, y],
      [x + w, 640],
    ]);
  block(130, 500, 80);
  block(205, 440, 70);
  // One World Trade Center: a tapering prism with a mast.
  tower([
    [290, 640],
    [315, 270],
    [395, 270],
    [420, 640],
  ]);
  R(351, 160, 8, 115, INK);
  block(425, 470, 75);
  // Empire State Building: setbacks, crown and mast.
  tower([
    [505, 640],
    [505, 470],
    [530, 470],
    [530, 330],
    [555, 330],
    [555, 285],
    [578, 285],
    [578, 250],
    [592, 235],
    [592, 130],
    [608, 130],
    [608, 235],
    [622, 250],
    [622, 285],
    [645, 285],
    [645, 330],
    [670, 330],
    [670, 470],
    [695, 470],
    [695, 640],
  ]);
  block(700, 430, 80);
  // Chrysler Building: stepped arches and spire.
  tower([
    [790, 640],
    [790, 340],
    [800, 340],
    [806, 300],
    [818, 296],
    [824, 262],
    [834, 258],
    [840, 225],
    [844, 140],
    [848, 225],
    [854, 258],
    [864, 262],
    [870, 296],
    [882, 300],
    [888, 340],
    [898, 340],
    [898, 640],
  ]);
  block(903, 470, 75);
  block(975, 520, 90);
  for (const pts of sky) {
    cut(() => P(pts, '#000', '#000', 14));
    P(pts, INK);
  }
  cut(() => {
    for (const [x0, x1, y0] of [
      [148, 196, 525],
      [220, 260, 465],
      [338, 380, 330],
      [444, 482, 495],
      [545, 655, 350],
      [720, 762, 455],
      [810, 880, 365],
      [922, 960, 495],
      [995, 1045, 545],
    ])
      for (let x = x0; x < x1; x += 24)
        for (let y = y0; y < 615; y += 32) R(x, y, 9, 17, '#000');
    for (let k = 0; k < 3; k++)
      C(844, 318 - k * 36, 26 - k * 7, '#000', Math.PI, 0);
  });
  R(110, 640, 980, 18, INK);
  waves(190, 1010, 690, acc, 2);
}

// A: the pine forest of the Tioga hills, the gravel road winding into it.
function rattler(acc: string) {
  C(600, 330, 200, acc);
  const back = [
    [150, 560, 230],
    [240, 545, 270],
    [335, 530, 250],
    [435, 525, 330],
    [555, 515, 290],
    [665, 515, 360],
    [775, 525, 300],
    [875, 535, 340],
    [970, 550, 260],
    [1060, 565, 220],
  ];
  for (const [x, y, h] of back) pine(x, y, h, INK);
  // the road, narrowing as it winds up into the trees
  g.beginPath();
  g.moveTo(430, 736);
  g.bezierCurveTo(520, 690, 660, 690, 650, 655);
  g.bezierCurveTo(642, 625, 560, 615, 585, 560);
  g.lineTo(625, 560);
  g.bezierCurveTo(620, 605, 730, 620, 750, 655);
  g.bezierCurveTo(770, 695, 690, 705, 700, 736);
  g.closePath();
  g.fillStyle = acc;
  g.fill();
  R(90, 735, 1020, 14, INK);
}
function pine(x: number, y: number, h: number, c: string, gap?: boolean) {
  const tiers = 4;
  const shape = [[x, y - h]];
  for (let k = 1; k <= tiers; k++) {
    const yy = y - h * 0.86 * (1 - k / tiers) - h * 0.14,
      w = h * 0.1 + h * 0.15 * (k / tiers);
    shape.push([x + w, yy]);
    if (k < tiers) shape.push([x + w * 0.45, yy - h * 0.04]);
  }
  for (let i = shape.length - 1; i > 0; i--)
    shape.push([2 * x - shape[i][0], shape[i][1]]);
  if (gap)
    cut(
      () => (
        P(shape, '#000', '#000', 18),
        R(x - h * 0.03 - 8, y - h * 0.16, h * 0.06 + 16, h * 0.16, '#000')
      ),
    );
  P(shape, c);
  R(x - h * 0.028, y - h * 0.16, h * 0.056, h * 0.16, c);
}

// A mountain of glass (cut facets with glints) and the brook at its foot: Glas-bach.
function glasbach(acc: string) {
  const top = [600, 170],
    l1 = [455, 385],
    l2 = [330, 420],
    lf = [110, 670],
    r1 = [720, 330],
    r2 = [860, 440],
    rf = [1090, 670];
  const m1 = [560, 470],
    m2 = [420, 670],
    m3 = [700, 670],
    m4 = [790, 520];
  const facets: [Pt[], string][] = [
    [[top, l1, m1], '#bfe3da'],
    [[top, m1, r1], acc],
    [[l1, l2, m1], '#7fc3b4'],
    [[l2, lf, m2], '#bfe3da'],
    [[l2, m2, m1], acc],
    [[m1, m2, m3], '#7fc3b4'],
    [[m1, m3, m4], '#bfe3da'],
    [[m1, m4, r1], '#7fc3b4'],
    [[r1, m4, r2], '#bfe3da'],
    [[r2, m4, rf], acc],
    [[m4, m3, rf], '#7fc3b4'],
  ];
  g.lineJoin = 'round';
  for (const [pts, fill] of facets) P(pts, fill, INK, 13);
  P([top, l1, l2, lf, m2, m3, rf, r2, r1], null, INK, 20);
  // glints
  g.lineCap = 'round';
  for (const [a, b] of [
    [
      [560, 300],
      [515, 368],
    ],
    [
      [585, 318],
      [568, 344],
    ],
    [
      [300, 540],
      [245, 620],
    ],
    [
      [820, 500],
      [858, 545],
    ],
  ])
    P([a, b], null, '#ffffff', 16, false);
  g.lineCap = 'butt';
  for (const [x, y, r] of [
    [790, 215, 52],
    [355, 260, 36],
    [905, 330, 26],
  ]) {
    P(
      [
        [x, y - r],
        [x + r * 0.2, y - r * 0.2],
        [x + r, y],
        [x + r * 0.2, y + r * 0.2],
        [x, y + r],
        [x - r * 0.2, y + r * 0.2],
        [x - r, y],
        [x - r * 0.2, y - r * 0.2],
      ],
      INK,
    );
  }
  waves(160, 1040, 712, acc, 2);
}

const LOGOS: Record<
  string,
  [name: string, sub: string, ink: string, Draw: (acc: string) => void]
> = {
  vodno: ['VODNO', '', '#c8402f', vodno],
  ajvatovci: ['AJVATOVCI', '', '#d8982a', ajvatovci],
  petralica: ['PETRALICA', '', '#b9652f', petralica],
  galichica_west: ['GALICHICA', '', '#1b7fb5', galichica],
  jackie: ['THE JACKIE', '', '#e0892c', jackie],
  jackie_westbound: ['THE JACKIE', 'WESTBOUND', '#3f8f8a', jackie],
  rattler: ['RATTLER', '', '#d69a2d', rattler],
  glasbach: ['GLASBACH', '', '#3f7a4c', glasbach],
  // (hidden stages last: the released ones take every livery between them)
  galichica_east: ['GALICHICA', '', '#1b7fb5', galichica],
  prespa_ohrid: ['GALICHICA', '', '#1b7fb5', galichica],
};

export const EVENT_LOGO_STAGES: readonly string[] = Object.keys(LOGOS);
export const EVENT_LOGO_SIZE = S;
export const EVENT_LOGO_FONT = '700 100px "Barlow Condensed"';
const FONT = (px: number) => `700 ${px}px "Barlow Condensed", sans-serif`;

/** A heavier cut of the game's condensed face. */
function lettering(text: string, x: number, y: number, weight: number): void {
  g.lineWidth = weight;
  g.strokeStyle = INK;
  g.lineJoin = 'round';
  g.strokeText(text, x, y);
  g.fillText(text, x, y);
}

/** The logo of a stage on its own transparent canvas; undefined for a stage without one. */
export function eventLogo(
  stageId: string,
  year = 2026,
): HTMLCanvasElement | undefined {
  const logo = LOGOS[stageId];
  if (!logo) return undefined;
  const [name, sub, acc, draw] = logo;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  g = c.getContext('2d')!;
  draw(acc);
  g.fillStyle = INK;
  g.textAlign = 'center';
  let size = 240;
  g.font = FONT(size);
  while (g.measureText(name).width > 1020) g.font = FONT((size -= 4));
  lettering(name, 600, 940, 8);
  g.font = FONT(108);
  g.letterSpacing = '12px';
  const line = sub ? `${sub} ${year}` : `${year}`;
  const w = g.measureText(line).width;
  lettering(line, 606, 1062, 4);
  g.letterSpacing = '0px';
  const gap = w / 2 + 34;
  const rule = 510 - gap;
  if (rule > 40) {
    R(600 - gap - rule, 1018, rule, 14, acc);
    R(600 + gap, 1018, rule, 14, acc);
  }
  return c;
}
