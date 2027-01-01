import { Matrix4 } from 'three';
import { Out, panel, roofUv, shade, type V3 } from './kew-draw';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';
import type { RowHouseStyle, ShopRowStyle } from './kew-styles';

/**
 * The row of 82nd Avenue above the parkway by Myrtle Avenue, fronts to the road: two-family brick houses in pairs
 * (red tile eaves, a gable each beside the party wall, a tiled porch across the pair, a brick stoop) and the flat
 * brick shop fronts at its west end. Modelled after the street, placed on each building's surveyed footprint.
 */

/** The survey record fields used: min-area rectangle, footprint ring (flat x, z, h) and roof polygons. */
export interface RowShape {
  bin: number;
  rect: number[];
  foot: number[];
  roofs: number[][];
}

/** The porch's depth: the front of the surveyed footprint is the porch, the house wall this far behind it. */
const PORCH = 1.25;
/** Walls reach this far below the lowest ground point. */
const FOOT = 2.5;
const WHITE = '#e9e6de';
const STONE = '#c4bbab';
const IRON = '#26282a';
const FRAME = '#efece4';
/** The roofs' courses: the pale brick scan tinted to clay (the roof tile scan is far redder than these roofs). */
const TILE: MatKey = 'paleBrick';

interface House {
  /** Local frame: x along the wall (+x = right, seen from the street), y up from the ground, z out of the wall. */
  m: Matrix4;
  /** Half width, depth back from the front wall, roof height. */
  hw: number;
  depth: number;
  roof: number;
}

function houseOf(s: RowShape, base: number, porch: number): House {
  const [cx, cz, long, short, angle] = s.rect;
  // The long side runs from the street to the back; point it at the street (south-east).
  let nx = Math.cos(angle);
  let nz = Math.sin(angle);
  if (nx * 0.5 + nz * 0.866 < 0) {
    nx = -nx;
    nz = -nz;
  }
  let front = -Infinity;
  for (let i = 0; i < s.foot.length; i += 3)
    front = Math.max(front, (s.foot[i] - cx) * nx + (s.foot[i + 1] - cz) * nz);
  const wall = front - porch;
  const m = new Matrix4().set(
    nz,
    0,
    nx,
    cx + nx * wall,
    0,
    1,
    0,
    base,
    -nx,
    0,
    nz,
    cz + nz * wall,
    0,
    0,
    0,
    1,
  );
  const roof = Math.max(
    ...s.roofs.flatMap((r) => r.filter((_, i) => i % 3 === 2)),
  );
  return { m, hw: short / 2, depth: wall + long / 2, roof };
}

/** A box between two corners given in any order. */
function box(
  o: Out,
  m: Matrix4,
  key: MatKey,
  x: [number, number],
  y: [number, number],
  z: [number, number],
  color: string,
): void {
  o.box(
    key,
    [Math.min(...x), y[0], z[0]],
    [Math.max(...x), y[1], z[1]],
    color,
    m,
  );
}

/** A tiled slope from the line (y0, z0) on the wall down to (y1, z1), between x0 and x1. */
function slope(
  o: Out,
  m: Matrix4,
  [x0, x1]: [number, number],
  [y0, z0]: [number, number],
  [y1, z1]: [number, number],
  color: string,
): void {
  const pts: V3[] = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  const want: V3 = [0, z1 - z0, y0 - y1];
  o.poly(TILE, pts, color, want, m, roofUv(pts, want));
  // The underside, seen from the street.
  o.poly('paint', pts, '#7d746a', [0, -want[1], -want[2]], m);
}

/** Double-hung sashes in a 12 cm reveal, side by side when wide, some with a blind half down. */
function sash(
  o: Out,
  m: Matrix4,
  x: number,
  w: number,
  [y0, y1]: [number, number],
  wall: string,
): void {
  const d = -0.12;
  const [s0, s1] = [x - w / 2, x + w / 2];
  const rc = shade(wall, 0.8);
  const quad = (key: MatKey, pts: V3[], color: string, want: V3) =>
    o.poly(key, pts, color, want, m);
  for (const [sx, n] of [
    [s0, 1],
    [s1, -1],
  ])
    quad(
      'paint',
      [
        [sx, y0, 0],
        [sx, y1, 0],
        [sx, y1, d],
        [sx, y0, d],
      ],
      rc,
      [n, 0, 0],
    );
  quad(
    'paint',
    [
      [s0, y1, 0],
      [s1, y1, 0],
      [s1, y1, d],
      [s0, y1, d],
    ],
    shade(rc, 0.7),
    [0, -1, 0],
  );
  quad(
    'paint',
    [
      [s0, y0, 0],
      [s1, y0, 0],
      [s1, y0, d],
      [s0, y0, d],
    ],
    STONE,
    [0, 1, 0],
  );
  o.poly(
    'glass',
    [
      [s0, y0, d],
      [s1, y0, d],
      [s1, y1, d],
      [s0, y1, d],
    ],
    '#ffffff',
    [0, 0, 1],
    m,
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  );
  const n = w > 1.6 ? 3 : w > 1.05 ? 2 : 1;
  const mid = (y0 + y1) / 2;
  const z = d + 0.03;
  const f = 0.06;
  for (let i = 0; i < n; i++) {
    const a = s0 + (w * i) / n;
    const b = a + w / n;
    for (const [px0, px1, py0, py1] of [
      [a, a + f, y0, y1],
      [b - f, b, y0, y1],
      [a, b, y0, y0 + f],
      [a, b, y1 - f, y1],
      [a, b, mid - 0.03, mid + 0.03],
    ])
      o.face('paint', px0, py0, px1, py1, z, FRAME, m);
    // (a blind or curtain: how far down differs from window to window)
    const down = (Math.abs(Math.round(a * 37 + y0 * 11)) % 5) / 5;
    if (down > 0)
      o.face('paint', a + f, y1 - f - down * (y1 - y0) * 0.6, b - f, y1 - f, d + 0.012, '#cfcabd', m); // prettier-ignore
  }
}

/** A window hole with its stone sill and brick head, drawn `z` out of the wall. */
function window_(
  o: Out,
  m: Matrix4,
  x: number,
  w: number,
  [y0, y1]: [number, number],
  wall: string,
  z = 0,
): void {
  const at = z ? m.clone().multiply(new Matrix4().makeTranslation(0, 0, z)) : m;
  sash(o, at, x, w, [y0, y1], wall);
  box(
    o,
    at,
    'paint',
    [x - w / 2 - 0.1, x + w / 2 + 0.1],
    [y0 - 0.13, y0 - 0.06],
    [0, 0.1],
    STONE,
  );
  box(
    o,
    at,
    'paleBrick',
    [x - w / 2 - 0.08, x + w / 2 + 0.08],
    [y1, y1 + 0.24],
    [0, 0.035],
    shade(wall, 0.8),
  );
}

const hole = (x: number, w: number, [y0, y1]: [number, number]) =>
  [
    [x - w / 2, y0],
    [x + w / 2, y0],
    [x + w / 2, y1],
    [x - w / 2, y1],
  ] as [number, number][];

/** The sides, back and flat roof behind the street front. */
function shell(o: Out, h: House, brick: string, party: number): void {
  const { m, hw, depth, roof } = h;
  const side = '#cdbfa2';
  for (const s of [-1, 1]) {
    // Plane frame of a side wall: x runs away from the street on the right side, towards it on the left.
    const sm = m
      .clone()
      .multiply(
        new Matrix4()
          .makeRotationY((s * Math.PI) / 2)
          .setPosition(s * hw, 0, -depth / 2),
      );
    const L = depth / 2;
    // (the party wall is hidden by the other house: left blank)
    const cols = s === party ? [] : [-0.62, -0.2, 0.22, 0.64].map((k) => k * L);
    const rows: [number, number][] = [
      [1.9, 3.3],
      [4.8, 6.2],
    ];
    panel(
      o,
      'render',
      [
        [-L, -FOOT],
        [L, -FOOT],
        [L, roof],
        [-L, roof],
      ],
      cols.flatMap((x) => rows.map((r) => hole(x, 0.85, r))),
      side,
      sm,
    );
    for (const x of cols)
      for (const [y0, y1] of rows) sash(o, sm, x, 0.85, [y0, y1], side);
  }
  const bm = m
    .clone()
    .multiply(new Matrix4().makeRotationY(Math.PI).setPosition(0, 0, -depth));
  const back: [number, number][] = [
    [1.9, 3.3],
    [4.8, 6.2],
  ];
  panel(
    o,
    'paleBrick',
    [
      [-hw, -FOOT],
      [hw, -FOOT],
      [hw, roof],
      [-hw, roof],
    ],
    [-1.3, 1.3].flatMap((x) => back.map((r) => hole(x, 1.1, r))),
    brick,
    bm,
  );
  for (const x of [-1.3, 1.3])
    for (const [y0, y1] of back) sash(o, bm, x, 1.1, [y0, y1], brick);
  o.poly(
    'paint',
    [
      [-hw, roof - 0.05, 0],
      [hw, roof - 0.05, 0],
      [hw, roof - 0.05, -depth],
      [-hw, roof - 0.05, -depth],
    ],
    '#d4d1ca',
    [0, 1, 0],
    m,
  );
  // Coping round the sides and back.
  for (const x of [-hw, hw - 0.18])
    box(
      o,
      m,
      'paint',
      [x, x + 0.18],
      [roof - 0.05, roof + 0.16],
      [-depth, -0.3],
      '#c9c2b5',
    );
  box(
    o,
    m,
    'paint',
    [-hw, hw],
    [roof - 0.05, roof + 0.16],
    [-depth, -depth + 0.18],
    '#c9c2b5',
  );
}

/** The basement window, the stoop, the low front wall and its railing. */
function frontYard(o: Out, h: House, st: RowHouseStyle, p: number): void {
  const { m, hw } = h;
  // Stoop: five steps down from the porch floor.
  const steps = 5;
  for (let i = 0; i < steps; i++) {
    const y = 1.45 - ((i + 1) * 1.45) / (steps + 1);
    const z = PORCH + i * 0.26;
    const x: [number, number] = [p * 1.2, p * (hw - 0.12)];
    box(o, m, 'paleBrick', x, [-FOOT, y - 0.05], [z, z + 0.26], '#8a5446');
    box(o, m, 'paint', x, [y - 0.05, y], [z, z + 0.3], '#b4aa9e');
  }
  // Iron handrail down the outer side of the stoop.
  const rx = p * 1.24;
  for (const [y, z] of [
    [1.45, PORCH + 0.05],
    [0.75, PORCH + 0.65],
    [0.24, PORCH + 1.2],
  ])
    box(
      o,
      m,
      'paint',
      [rx - 0.02, rx + 0.02],
      [y, y + 0.92],
      [z, z + 0.04],
      IRON,
    );
  o.poly(
    'paint',
    [
      [rx, 2.37, PORCH + 0.05],
      [rx, 1.16, PORCH + 1.22],
      [rx, 1.11, PORCH + 1.22],
      [rx, 2.32, PORCH + 0.05],
    ],
    IRON,
    [-p, 0, 0],
    m,
  );
  // The front garden's low brick wall and railing, up to the stoop.
  const yard: [number, number] = [-p * hw, p * 1.1];
  box(
    o,
    m,
    'paleBrick',
    yard,
    [-FOOT, 0.42],
    [2.3, 2.46],
    shade(st.brick, 0.95),
  );
  box(o, m, 'paint', yard, [0.42, 0.48], [2.28, 2.48], STONE);
  box(o, m, 'paint', yard, [0.92, 0.95], [2.36, 2.4], IRON);
  for (let x = Math.min(...yard) + 0.1; x < Math.max(...yard); x += 0.22)
    box(o, m, 'paint', [x - 0.012, x + 0.012], [0.48, 1.0], [2.37, 2.39], IRON);
}

/** One house of a pair. */
export function buildRow(
  o: Out,
  s: RowShape,
  base: number,
  st: RowHouseStyle,
): void {
  const h = houseOf(s, base, PORCH);
  const { m, hw, roof } = h;
  // +1 = the party wall (and so the porch, door and gable) on the right.
  const p = st.party === 'right' ? 1 : -1;
  const brick = st.brick;
  shell(o, h, brick, p);

  const gx = p * 1.6;
  const outer = -p * 1.15;
  const ground: [number, number] = [1.88, 3.62];
  const upper: [number, number] = [4.78, 6.38];
  const cellar: [number, number] = [0.4, 0.92];
  panel(
    o,
    'paleBrick',
    [
      [-hw, -FOOT],
      [hw, -FOOT],
      [hw, roof],
      [-hw, roof],
    ],
    [
      hole(outer, 2.1, ground),
      hole(outer, 2.0, upper),
      hole(outer, 0.9, cellar),
      hole(p * 1.85, 0.8, upper),
    ],
    brick,
    m,
  );
  window_(o, m, outer, 2.1, ground, brick);
  window_(o, m, outer, 2.0, upper, brick);
  window_(o, m, outer, 0.9, cellar, brick);
  if (st.awning) {
    const x: [number, number] = [outer - 1.15, outer + 1.15];
    const pts: V3[] = [
      [x[0], 6.82, 0.02],
      [x[1], 6.82, 0.02],
      [x[1], 6.28, 0.62],
      [x[0], 6.28, 0.62],
    ];
    o.poly('paint', pts, st.awning, [0, 0.74, 0.67], m);
    o.poly('paint', pts, shade(st.awning, 0.7), [0, -0.74, -0.67], m);
    box(o, m, 'paint', x, [6.14, 6.28], [0.6, 0.63], st.awning);
  }
  // Brick band between the floors.
  box(o, m, 'paleBrick', [-hw, hw], [4.3, 4.52], [0, 0.04], shade(brick, 0.82));

  // The gable over the inner window: its own face a little proud, running up past the eaves to a tiled peak.
  const face =
    st.gable === 'cream' ? '#c9b490' : st.gable === 'white' ? '#e4e0d4' : brick;
  const key: MatKey = st.gable === 'brick' ? 'paleBrick' : 'render';
  const eave = roof - 0.12;
  const peak = roof + 1.12;
  const gw = 1.08;
  const gm = m.clone().multiply(new Matrix4().makeTranslation(0, 0, 0.1));
  const wx = p * 1.85;
  panel(
    o,
    key,
    [
      [gx - gw, 4.52],
      [gx + gw, 4.52],
      [gx + gw, eave],
      [gx, peak],
      [gx - gw, eave],
    ],
    [hole(wx, 0.8, upper)],
    face,
    gm,
  );
  window_(o, m, wx, 0.8, upper, face, 0.1);
  // The blind arch over that window.
  const fan = (r: number, z: number, color: string) => {
    const pts: V3[] = [];
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI;
      pts.push([wx + Math.cos(a) * r, 6.62 + Math.sin(a) * r, z]);
    }
    o.poly('paint', pts, color, [0, 0, 1], m);
  };
  fan(0.55, 0.115, shade(brick, 0.85));
  fan(0.43, 0.13, st.gable === 'brick' ? WHITE : '#d8d2c2');
  // Its little roof: two tiled slopes running back into the flat roof, with white barge boards on the face.
  for (const d of [-1, 1]) {
    const x0 = gx + d * (gw + 0.16);
    const want: V3 = [d * (peak - eave), gw, 0];
    const pts: V3[] = [
      [x0, eave - 0.06, 0.34],
      [gx, peak + 0.12, 0.34],
      [gx, peak + 0.12, -1.3],
      [x0, eave - 0.06, -1.3],
    ];
    o.poly(TILE, pts, st.tiles, want, m, roofUv(pts, want));
    o.poly('paint', pts, '#7d746a', [-want[0], -want[1], 0], m);
    o.poly(
      'paint',
      [
        [x0, eave - 0.06, 0.34],
        [gx, peak + 0.12, 0.34],
        [gx, peak - 0.06, 0.34],
        [x0, eave - 0.24, 0.34],
      ],
      WHITE,
      [0, 0, 1],
      m,
    );
  }

  // Red tile eaves along the top of the front, either side of the gable.
  for (const [x0, x1] of [
    [-hw, gx - gw - 0.1],
    [gx + gw + 0.1, hw],
  ] as [number, number][]) {
    if (x1 - x0 < 0.1) continue;
    slope(o, m, [x0, x1], [roof + 0.34, 0], [roof - 0.5, 0.5], st.tiles);
    box(
      o,
      m,
      'paint',
      [x0, x1],
      [roof - 0.62, roof - 0.5],
      [0.42, 0.52],
      WHITE,
    );
  }
  box(
    o,
    m,
    'paleBrick',
    [-hw, hw],
    [roof - 0.05, roof + 0.3],
    [-0.3, 0],
    brick,
  );

  // The porch: this house's half of the pair's tiled roof, on brick piers, with the door under it.
  const inner = p * hw;
  const half: [number, number] = [p * 0.62, inner];
  const x: [number, number] = [Math.min(...half), Math.max(...half)];
  slope(o, m, x, [4.92, 0], [4.0, PORCH + 0.25], st.tiles);
  box(o, m, 'paint', x, [3.89, 3.99], [PORCH + 0.16, PORCH + 0.27], WHITE);
  box(o, m, 'paint', x, [3.89, 3.95], [0, PORCH + 0.16], '#d9d4c8');
  const end = p * 0.62;
  o.poly(
    'paint',
    [
      [end, 4.92, 0],
      [end, 4.0, PORCH + 0.25],
      [end, 3.89, PORCH + 0.25],
      [end, 3.89, 0],
    ],
    WHITE,
    [-p, 0, 0],
    m,
  );
  for (const [px, w] of [
    [p * 0.95, 0.44],
    [inner - p * 0.12, 0.24],
  ])
    box(
      o,
      m,
      'paleBrick',
      [px - w / 2, px + w / 2],
      [-FOOT, 3.82],
      [PORCH - 0.42, PORCH],
      brick,
    );
  // Porch floor on its brick base.
  box(o, m, 'paleBrick', x, [-FOOT, 1.4], [0, PORCH - 0.02], shade(brick, 0.9));
  box(o, m, 'paint', x, [1.4, 1.45], [0, PORCH], '#aaa196');
  const dx = p * 1.9;
  box(o, m, 'paint', [dx - 0.55, dx + 0.55], [1.45, 3.62], [0, 0.04], WHITE);
  box(
    o,
    m,
    'paint',
    [dx - 0.47, dx + 0.47],
    [1.45, 3.5],
    [0.04, 0.07],
    st.door,
  );
  box(
    o,
    m,
    'glass',
    [dx - 0.26, dx + 0.26],
    [2.95, 3.3],
    [0.07, 0.08],
    '#ffffff',
  );
  box(
    o,
    m,
    'paint',
    [dx + 0.3, dx + 0.36],
    [2.4, 2.5],
    [0.07, 0.12],
    '#b5a06a',
  );

  // Downpipe by the party wall, and the pair's shared chimney.
  box(
    o,
    m,
    'paint',
    [inner - p * 0.14, inner - p * 0.06],
    [4.7, roof - 0.5],
    [0.02, 0.11],
    st.gable === 'white' ? '#6f8a72' : WHITE,
  );
  if (st.chimney) {
    const c: [number, number] = [inner, inner - p * 0.34];
    box(
      o,
      m,
      'paleBrick',
      c,
      [roof - 0.05, roof + 1.3],
      [-0.85, -0.3],
      shade(brick, 0.9),
    );
    box(o, m, 'paint', c, [roof + 1.3, roof + 1.4], [-0.9, -0.26], STONE);
  }

  frontYard(o, h, st, p);
}

/** A two-storey shop front: a brick parapet with a stone diamond, stone-ended lintels, a shutter and a sign band. */
export function buildShop(
  o: Out,
  s: RowShape,
  base: number,
  st: ShopRowStyle,
): void {
  const h = houseOf(s, base, 0);
  const { m, hw, roof } = h;
  const brick = st.brick;
  shell(o, h, brick, 0);
  const upper: [number, number] = [4.6, 6.15];
  const shop = hole(-0.55, hw * 2 - 2.1, [0.05, 2.95]);
  const door = hole(hw - 0.7, 0.95, [0.05, 2.4]);
  panel(
    o,
    'paleBrick',
    [
      [-hw, -FOOT],
      [hw, -FOOT],
      [hw, roof],
      [-hw, roof],
    ],
    [shop, door, hole(-1.25, 1.35, upper), hole(1.35, 0.85, upper)],
    brick,
    m,
  );
  for (const [x, w] of [
    [-1.25, 1.35],
    [1.35, 0.85],
  ]) {
    window_(o, m, x, w, upper, brick);
    for (const e of [-1, 1])
      box(
        o,
        m,
        'paint',
        [x + e * (w / 2) - 0.12, x + e * (w / 2) + 0.12],
        [upper[1], upper[1] + 0.24],
        [0, 0.06],
        STONE,
      );
  }
  // The shopfront: a ribbed roller shutter or a glazed front, set back 12 cm.
  const sw = hw * 2 - 2.1;
  const sx: [number, number] = [-0.55 - sw / 2, -0.55 + sw / 2];
  if (st.shutter) {
    box(o, m, 'paint', sx, [0.05, 2.95], [-0.16, -0.12], st.shutter);
    for (let y = 0.2; y < 2.9; y += 0.13)
      box(
        o,
        m,
        'paint',
        sx,
        [y, y + 0.025],
        [-0.12, -0.105],
        shade(st.shutter, 0.82),
      );
  } else {
    box(o, m, 'glass', sx, [0.05, 2.95], [-0.16, -0.14], '#ffffff');
    for (let i = 0; i <= 3; i++) {
      const x = sx[0] + (sw * i) / 3;
      box(
        o,
        m,
        'paint',
        [x - 0.03, x + 0.03],
        [0.05, 2.95],
        [-0.14, -0.1],
        '#8d9093',
      );
    }
    box(o, m, 'paint', sx, [2.35, 2.42], [-0.14, -0.1], '#8d9093');
  }
  const dx = hw - 0.7;
  box(
    o,
    m,
    'paint',
    [dx - 0.475, dx + 0.475],
    [0.05, 2.4],
    [-0.1, -0.06],
    WHITE,
  );
  box(
    o,
    m,
    'glass',
    [dx - 0.25, dx + 0.25],
    [1.75, 2.15],
    [-0.06, -0.05],
    '#ffffff',
  );
  // Sign band and, on some, an awning under it.
  box(o, m, 'paint', [-hw + 0.1, hw - 0.1], [3.1, 4.05], [0.02, 0.14], st.sign);
  if (st.awning) {
    const pts: V3[] = [
      [-hw + 0.15, 3.1, 0.14],
      [hw - 0.15, 3.1, 0.14],
      [hw - 0.15, 2.65, 0.95],
      [-hw + 0.15, 2.65, 0.95],
    ];
    o.poly('paint', pts, st.awning, [0, 0.87, 0.48], m);
    o.poly('paint', pts, shade(st.awning, 0.65), [0, -0.87, -0.48], m);
    box(
      o,
      m,
      'paint',
      [-hw + 0.15, hw - 0.15],
      [2.45, 2.65],
      [0.93, 0.96],
      st.awning,
    );
  }
  // Parapet: a raised middle with stone coping and the diamond.
  box(o, m, 'paleBrick', [-hw, hw], [roof, roof + 0.42], [-0.3, 0], brick);
  box(
    o,
    m,
    'paleBrick',
    [-1.5, 1.5],
    [roof + 0.42, roof + 0.7],
    [-0.3, 0],
    brick,
  );
  for (const [x0, x1, y] of [
    [-hw, -1.5, roof + 0.42],
    [-1.55, 1.55, roof + 0.7],
    [1.5, hw, roof + 0.42],
  ])
    box(o, m, 'paint', [x0, x1], [y, y + 0.1], [-0.34, 0.05], STONE);
  o.poly(
    'paint',
    [
      [-0.2, roof + 0.15, 0.02],
      [0, roof - 0.07, 0.02],
      [0.2, roof + 0.15, 0.02],
      [0, roof + 0.37, 0.02],
    ],
    '#d6d0c0',
    [0, 0, 1],
    m,
  );
  for (const y of [roof - 0.22, roof + 0.44])
    box(
      o,
      m,
      'paleBrick',
      [-1.6, 1.6],
      [y, y + 0.07],
      [0, 0.05],
      shade(brick, 0.8),
    );
}
