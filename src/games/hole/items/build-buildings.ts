import type { Builder } from './build-small';
import { Mesher, PAL as C, type Vec3 } from './kit';

/**
 * City buildings. The camera looks down from the south, so roofs, then the +Z front, carry the detail. The simple
 * mesh (far, shadows) keeps walls, roof shapes and the biggest roof parts; the rest is full detail only.
 */

/** A sharp part (10 triangles): the default for everything small on a building. */
const HARD = { hard: true } as const;

const SIDES = [-1, 1] as const;

/** Roof membrane and trim colours. */
const R = {
  gravel: 0x8f8d86,
  tar: 0x5d636b,
  white: 0xd9dbd8,
  terracotta: 0xb8684a,
  green: 0x74b255,
  teal: 0x4f8f8a,
  unit: 0xc4c9cc,
  panel: 0x2f4d80,
  water: 0x55b7e8,
  gold: 0xe0b447,
  frame: 0xf4f1ea,
} as const;

// ------------------------------------------------------------------ roof furniture (full detail)

/** A low wall round a flat roof, its top `h` above y. */
function parapet(
  m: Mesher,
  cx: number,
  cz: number,
  w: number,
  d: number,
  y: number,
  color: number,
  h = 0.8,
  t = 0.4,
) {
  for (const s of SIDES) {
    m.box(cx, y, cz + s * (d / 2 - t / 2), w, h, t, color, HARD);
    m.box(cx + s * (w / 2 - t / 2), y, cz, t, h - 0.03, d - 2 * t, color, HARD);
  }
}

/** Air-conditioning unit with its fan. */
function ac(m: Mesher, x: number, y: number, z: number, w = 2, d = 1.4) {
  m.box(x, y, z, w, 0.85, d, R.unit, HARD);
  if (m.lod) return;
  const r = Math.min(w, d) * 0.36;
  m.cyl(x, y + 0.85, z, r, r, 0.08, 8, C.dark, HARD);
  m.box(x, y + 0.2, z + d / 2 + 0.01, w * 0.7, 0.45, 0.03, C.grey, HARD);
}

/** A row of small round vents. */
function vents(m: Mesher, x: number, y: number, z: number, n = 3) {
  if (m.lod) return;
  for (let i = 0; i < n; i++) {
    m.cyl(x + i * 0.9, y, z, 0.18, 0.18, 0.6, 6, C.chrome, HARD);
    m.cyl(x + i * 0.9, y + 0.6, z, 0.32, 0.1, 0.22, 6, C.grey, HARD);
  }
}

/** Stair / lift house with a door to the roof. */
function stairs(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  color: number,
  w = 3,
  d = 2.6,
  h = 2.4,
) {
  m.box(x, y, z, w, h, d, color, HARD);
  m.box(x, y + h, z, w + 0.3, 0.2, d + 0.3, C.dark, HARD);
  if (!m.lod)
    m.box(x - w * 0.15, y, z + d / 2 + 0.01, 0.9, h * 0.75, 0.05, C.dark, HARD);
}

/** Wooden water tank on legs with a pointed lid. */
function tank(m: Mesher, x: number, y: number, z: number, r = 1.3, h = 1.8) {
  if (m.lod) {
    m.cyl(x, y, z, r, r, h + 0.8, 8, C.wood, HARD);
    return;
  }
  for (const sx of SIDES)
    for (const sz of SIDES)
      m.box(
        x + sx * r * 0.6,
        y,
        z + sz * r * 0.6,
        0.18,
        0.9,
        0.18,
        C.dark,
        HARD,
      );
  m.cyl(x, y + 0.9, z, r, r, h, 10, C.wood, HARD);
  for (const dy of [1.15, h + 0.55])
    m.cyl(x, y + dy, z, r + 0.05, r + 0.05, 0.12, 10, C.dark, {
      hard: true,
      caps: false,
    });
  m.cyl(x, y + h + 0.9, z, r + 0.2, 0.05, 0.9, 10, C.roof, HARD);
}

/** Rows of tilted solar panels on a flat roof. */
function solar(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  cols: number,
  rows: number,
) {
  if (m.lod) return;
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++)
      m.xf(
        x + (i - (cols - 1) / 2) * 2.1,
        y + 0.45,
        z + (j - (rows - 1) / 2) * 1.8,
        () => {
          m.box(0, 0, 0, 1.9, 0.1, 1.35, R.panel, {
            hard: true,
            mat: 'glass',
          });
          m.box(0, 0.1, 0, 0.06, 0.02, 1.35, R.unit, HARD);
        },
        0,
        0.38,
      );
}

/** Roof garden: a lawn bed with shrubs. */
function garden(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
) {
  m.box(x, y, z, w, 0.3, d, R.green, { hard: true, surf: 'grass' });
  if (m.lod) return;
  const n = Math.max(2, Math.round(w / 2.2));
  for (let i = 0; i < n; i++) {
    const px = x - w / 2 + (w / n) * (i + 0.5);
    const pz = z + (i % 2 ? 0.22 : -0.22) * d;
    const r = 0.45 + (i % 3) * 0.13;
    m.ball(
      px,
      y + 0.25 + r * 0.6,
      pz,
      r,
      r * 0.85,
      r,
      i % 2 ? C.leaf : C.leafDark,
      {
        seg: 6,
        rings: 4,
        hard: true,
        mat: 'foliage',
      },
    );
  }
}

/** Helipad: dark disc, yellow ring and a white H. */
function helipad(m: Mesher, x: number, y: number, z: number, r: number) {
  const n = m.lod ? 8 : 20;
  m.cyl(x, y, z, r + 0.35, r + 0.35, 0.3, n, R.gold, HARD);
  m.cyl(x, y + 0.02, z, r, r, 0.34, n, R.tar, HARD);
  const t = r * 0.16;
  for (const s of SIDES)
    m.box(x + s * r * 0.32, y + 0.3, z, t, 0.1, r * 1.05, C.white, HARD);
  m.box(x, y + 0.3, z, r * 0.64 - t, 0.09, t, C.white, HARD);
}

/** Glass skylight ridge. */
function skylight(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
) {
  m.box(x, y, z, w, 0.35, d, R.frame, HARD);
  m.box(x, y + 0.34, z, w - 0.3, 0.5, d - 0.3, C.glass, {
    hard: true,
    taper: 0.55,
  });
}

// ------------------------------------------------------------------ facades

function win(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  w = 0.9,
  h = 1.1,
  shutter?: number,
) {
  if (!m.lod)
    m.box(x, y - 0.08, z - 0.01, w + 0.18, h + 0.16, 0.05, R.frame, HARD);
  m.box(x, y, z + 0.02, w, h, 0.05, C.glassDark, HARD);
  if (m.lod) return;
  m.box(x, y, z + 0.052, 0.06, h - 0.01, 0.02, R.frame, HARD);
  m.box(x, y - 0.14, z + 0.06, w + 0.28, 0.09, 0.16, R.frame, HARD);
  if (shutter !== undefined)
    for (const s of SIDES)
      m.box(x + s * (w / 2 + 0.24), y, z + 0.015, 0.26, h, 0.05, shutter, HARD);
}

function door(
  m: Mesher,
  x: number,
  z: number,
  w = 1.0,
  h = 2.0,
  c: number = C.woodDark,
) {
  m.box(x, 0, z, w, h, 0.08, c, HARD);
  if (m.lod) return;
  m.box(x + w * 0.3, h * 0.45, z + 0.06, 0.09, 0.09, 0.06, R.gold, HARD);
  m.box(x, h * 0.62, z + 0.045, w * 0.5, h * 0.24, 0.02, C.glass, HARD);
}

/** Striped awning sloping down from a wall at (x, y, z), `dep` deep. */
function awning(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  w: number,
  dep: number,
  color: number,
) {
  const n = m.lod ? 1 : Math.max(3, Math.round(w / 0.55));
  for (let i = 0; i < n; i++)
    m.xf(
      x - w / 2 + (w / n) * (i + 0.5),
      y,
      z + dep / 2,
      () => {
        const c = i % 2 ? R.frame : color;
        m.box(0, 0, 0, w / n, 0.09, dep, c, { hard: true, bottom: true });
        if (!m.lod) m.box(0, -0.22, dep / 2 - 0.03, w / n, 0.22, 0.05, c, HARD);
      },
      0,
      0.32,
    );
}

/** Piers on the four corners of a shaft, proud of the walls. */
function piers(
  m: Mesher,
  cx: number,
  cz: number,
  w: number,
  d: number,
  y0: number,
  y1: number,
  color: number,
  s = 1.4,
) {
  for (const sx of SIDES)
    for (const sz of SIDES)
      m.box(
        cx + (sx * w) / 2,
        y0,
        cz + (sz * d) / 2,
        s,
        y1 - y0,
        s,
        color,
        HARD,
      );
}

/** Spandrel bands round a shaft at the given heights. */
function bands(
  m: Mesher,
  cx: number,
  cz: number,
  w: number,
  d: number,
  ys: number[],
  color: number,
  h = 0.6,
) {
  for (const y of ys) m.box(cx, y, cz, w + 0.24, h, d + 0.24, color, HARD);
}

/** Vertical fins up the front and back faces. */
function fins(
  m: Mesher,
  cx: number,
  cz: number,
  w: number,
  d: number,
  y0: number,
  y1: number,
  n: number,
  color: number,
) {
  for (let i = 1; i < n; i++)
    m.box(
      cx - w / 2 + (w / n) * i,
      y0,
      cz,
      0.34,
      y1 - y0,
      d + 0.36,
      color,
      HARD,
    );
}

/** Lobby: tall glazing, a canopy and two posts in front of a plinth whose front is at z. */
function entrance(
  m: Mesher,
  z: number,
  w: number,
  h: number,
  color: number,
  x = 0,
) {
  m.box(x, 0, z + 0.02, w, h - 0.4, 0.1, C.glass, HARD);
  m.box(x, h - 0.4, z + 1.0, w + 1.2, 0.35, 2.0, color, HARD);
  if (m.lod) return;
  for (const s of SIDES) {
    m.box(
      x + s * (w / 2 + 0.35),
      0,
      z + 1.7,
      0.22,
      h - 0.4,
      0.22,
      C.chrome,
      HARD,
    );
    m.box(x + s * w * 0.17, 0, z + 0.09, 0.1, h - 0.4, 0.06, R.frame, HARD);
  }
  m.box(x, 0, z + 0.8, w, 0.08, 1.4, C.stone, HARD);
}

interface TowerOpts {
  wall: number;
  /** Plinth (ground floor) height and colour. */
  base?: number;
  baseColor?: number;
  paint?: boolean;
  roofColor?: number;
  /** Parapet colour (default the roof colour); none when false. */
  trim?: number | false;
  /** Skip the roof cap (something bigger sits on top of it). */
  noCap?: boolean;
}

/**
 * Window-tiled tower: plinth + shaft + roof slab with a parapet. (cx, cz) centre, y0 start; the roof surface
 * is at y0 + h + 0.35.
 */
function tower(
  m: Mesher,
  cx: number,
  cz: number,
  w: number,
  d: number,
  y0: number,
  h: number,
  o: TowerOpts,
) {
  const base = o.base ?? 0;
  if (base > 0)
    m.box(cx, y0, cz, w + 0.4, base, d + 0.4, o.baseColor ?? C.dark, HARD);
  m.box(cx, y0 + base, cz, w, h - base, d, o.wall, {
    wall: true,
    paint: o.paint,
  });
  if (o.noCap) return;
  m.box(cx, y0 + h, cz, w + 0.3, 0.35, d + 0.3, o.roofColor ?? R.gravel, HARD);
  if (m.lod || o.trim === false) return;
  parapet(m, cx, cz, w + 0.26, d + 0.26, y0 + h + 0.3, o.trim ?? R.white);
}

/** Pitched roof with tiles and overhang, ridge along X, eave at y0; gable ends in the wall colour. */
function pitched(
  m: Mesher,
  cx: number,
  cz: number,
  w: number,
  d: number,
  y0: number,
  rise: number,
  color: number,
  wall: number,
  paint?: boolean,
  over = 0.4,
) {
  const a = Math.atan2(rise, d / 2);
  const len = (d / 2 + over) / Math.cos(a);
  const y = y0 + (rise - over * Math.tan(a)) / 2;
  for (const s of SIDES)
    m.xf(
      cx,
      y,
      cz + (s * (d / 2 + over)) / 2,
      () =>
        m.box(0, 0, 0, w + 2 * over, 0.17, len, color, {
          surf: 'roof',
          hard: true,
          bottom: true,
        }),
      0,
      s * a,
    );
  for (const s of SIDES) {
    const x = cx + (s * w) / 2;
    const p: Vec3[] = [
      [x, y0, cz - d / 2],
      [x, y0, cz + d / 2],
      [x, y0 + rise, cz],
    ];
    m.tri(p[0], p[1], p[2], wall, [s, 0, 0], paint);
  }
  m.box(
    cx,
    y0 + rise + 0.06,
    cz,
    w + 2 * over + 0.06,
    0.2,
    0.34,
    C.darkRed,
    HARD,
  );
}

/** Hipped tile roof with eaves and a ridge. */
function hipped(
  m: Mesher,
  cx: number,
  cz: number,
  w: number,
  d: number,
  y0: number,
  rise: number,
  color: number,
) {
  m.box(cx, y0 - 0.05, cz, w + 0.5, 0.2, d + 0.5, R.frame, HARD);
  m.hip(cx, y0 + 0.15, cz, w + 0.6, d + 0.6, rise - 0.15, 0.22, color, false, {
    surf: 'roof',
    hard: true,
  });
  m.box(
    cx,
    y0 + rise - 0.06,
    cz,
    (w + 0.6) * 0.25,
    0.18,
    (d + 0.6) * 0.14,
    C.darkRed,
    HARD,
  );
}

function chimney(m: Mesher, x: number, y0: number, z: number, h: number) {
  m.box(x, y0, z, 0.8, h, 0.8, C.brick, { hard: true, surf: 'brick' });
  if (m.lod) return;
  m.box(x, y0 + h, z, 1.0, 0.16, 1.0, C.stone, HARD);
  m.cyl(x, y0 + h + 0.16, z, 0.2, 0.17, 0.26, 6, C.darkRed, HARD);
}

/** Small gabled window standing out of a front roof slope. */
function dormer(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  wall: number,
  roof: number,
  paint?: boolean,
) {
  if (m.lod) return;
  m.box(x, y, z - 0.45, 1.25, 0.95, 1.1, wall, { paint, hard: true });
  m.box(x, y + 0.14, z + 0.11, 0.7, 0.62, 0.04, C.glassDark, HARD);
  for (const s of SIDES)
    m.xf(
      x + s * 0.38,
      y + 1.12,
      z - 0.45,
      () =>
        m.box(0, 0, 0, 0.95, 0.12, 1.34 + s * 0.016, roof, {
          hard: true,
          surf: 'roof',
        }),
      0,
      0,
      -s * 0.52,
    );
}

export const BUILDING_BUILDERS: Record<string, Builder> = {
  // ---------------------------------------------------------------- harbour
  water_tower(m) {
    for (const x of SIDES)
      for (const z of SIDES)
        m.box(x * 2.2, 0, z * 2.2, 0.36, 8.2, 0.36, C.dark, HARD);
    for (const y of [2.5, 5.2]) {
      for (const s of SIDES) {
        m.box(0, y, s * 2.2, 4.4, 0.18, 0.18, C.dark, HARD);
        // a hair lower, so their tops never share a plane with the X rails
        m.box(s * 2.2, y + 0.01, 0, 0.18, 0.16, 4.4, C.dark, HARD);
      }
    }
    m.box(0, 8.0, 0, 5.2, 0.4, 5.2, C.woodDark, { surf: 'wood' });
    const n = m.lod ? 8 : 16;
    m.cyl(0, 8.4, 0, 2.95, 2.95, 3.6, n, C.red, { surf: 'wood' });
    for (const y of m.lod ? [] : [8.9, 10.3, 11.5])
      m.cyl(0, y, 0, 3.0, 3.0, 0.2, n, C.dark, { caps: false, mat: 'metal' });
    m.cyl(0, 12.0, 0, 3.15, 0.2, 1.8, n, C.roofGrey, { surf: 'roof' });
    if (!m.lod) m.ball(0, 13.8, 0, 0.22, 0.2, 0.22, R.gold, { mat: 'metal' });
    // ladder up one side
    for (const s of SIDES)
      m.box(3.0, 0, s * 0.3, 0.1, 11.0, 0.1, C.chrome, HARD);
    if (m.lod) return;
    for (let y = 0.5; y < 11; y += 0.55)
      m.box(3.0, y, 0, 0.07, 0.07, 0.5, C.chrome, HARD);
  },
  lighthouse(m) {
    const n = m.lod ? 8 : 16;
    const bands4 = [C.white, C.red, C.white, C.red];
    bands4.forEach((c, i) =>
      m.cyl(0, i * 4, 0, 2.95 - i * 0.28, 2.95 - (i + 1) * 0.28, 4, n, c, {
        mat: 'plastic',
        bevel: 0,
      }),
    );
    m.cyl(0, 0, 0, 3.0, 3.0, 0.7, n, C.stone);
    m.cyl(0, 16, 0, 2.4, 2.4, 0.4, n, C.dark);
    for (let i = 0; i < (m.lod ? 0 : 12); i++) {
      const a = (i / 12) * Math.PI * 2;
      m.box(
        Math.cos(a) * 2.2,
        16.4,
        Math.sin(a) * 2.2,
        0.1,
        0.9,
        0.1,
        C.dark,
        HARD,
      );
    }
    if (!m.lod)
      m.cyl(0, 17.25, 0, 2.28, 2.28, 0.12, n, C.dark, { caps: false });
    m.cyl(0, 16.4, 0, 1.2, 1.2, 2.2, m.lod ? 8 : 10, C.lamp, { glow: true });
    for (let i = 0; i < (m.lod ? 0 : 5); i++) {
      const a = (i / 5) * Math.PI * 2;
      m.box(
        Math.cos(a) * 1.22,
        16.4,
        Math.sin(a) * 1.22,
        0.14,
        2.2,
        0.14,
        C.dark,
        HARD,
      );
    }
    m.cyl(0, 18.6, 0, 1.65, 0.05, 1.3, n, C.red, { mat: 'plastic' });
    if (!m.lod) m.ball(0, 19.85, 0, 0.18, 0.16, 0.18, R.gold, { mat: 'metal' });
    door(m, 0, 2.97, 0.95, 1.7);
    if (m.lod) return;
    for (const [y, z] of [
      [6, 2.52],
      [10, 2.24],
      [13.5, 2.0],
    ])
      m.box(0, y, z, 0.55, 0.75, 0.16, C.glassDark, HARD);
  },
  // ---------------------------------------------------------------- houses
  house_small(m, v) {
    const wall = C.cream;
    m.box(0, 0, 0, 7.4, 3.2, 6.2, wall, { paint: true });
    m.box(0, 0, 0, 7.6, 0.35, 6.4, C.stone, HARD);
    // variant 1: a gable roof (ridge along X) and the chimney on the other side
    if (v === 1) {
      pitched(m, 0, 0, 7.4, 6.2, 3.2, 2.45, C.roof, wall, true);
      dormer(m, 1.6, 3.75, 2.2, wall, C.roof, true);
    } else {
      hipped(m, 0, 0, 7.4, 6.2, 3.2, 2.75, C.roof);
      dormer(m, -0.2, 3.7, 2.5, wall, C.roof, true);
    }
    chimney(m, v === 1 ? -2.2 : 2.2, 4.0, -1.2, 2.1);
    door(m, -1.4, 3.13);
    for (const x of [1.3, -3.0, 2.9])
      win(
        m,
        x,
        1.15,
        3.12,
        x === 1.3 ? 1.1 : 0.7,
        1.15,
        x === 1.3 ? C.darkGreen : undefined,
      );
    // porch: step, posts and a little tiled roof
    m.box(-1.4, 0, 3.45, 2.1, 0.22, 0.7, C.concrete, HARD);
    m.xf(
      -1.4,
      2.35,
      3.55,
      () =>
        m.box(0, 0, 0, 2.2, 0.13, 1.0, C.roof, {
          surf: 'roof',
          hard: true,
          bottom: true,
        }),
      0,
      0.34,
    );
    if (m.lod) return;
    for (const s of SIDES)
      m.box(-1.4 + s * 0.95, 0.2, 3.85, 0.12, 2.0, 0.12, R.frame, HARD);
    // flower boxes and a shrub by the wall
    m.box(1.3, 0.69, 3.24, 1.3, 0.22, 0.24, C.woodDark, HARD);
    for (let i = 0; i < 4; i++)
      m.box(
        0.85 + i * 0.3,
        0.88,
        3.24,
        0.2,
        0.18,
        0.18,
        i % 2 ? C.red : C.yellow,
        HARD,
      );
    m.ball(3.55, 0.45, 3.0, 0.42, 0.45, 0.42, C.leaf, {
      seg: 7,
      rings: 5,
      mat: 'foliage',
    });
    for (const s of SIDES)
      m.box(s * 3.72, 1.15, -0.4, 0.05, 1.1, 1.1, C.glassDark, HARD);
  },
  house(m, v) {
    const wall = C.cream;
    m.box(-1.0, 0, 0, 7.3, 5.0, 8.6, wall, { paint: true });
    m.box(-1.0, 0, 0, 7.5, 0.35, 8.8, C.stone, HARD);
    // garage wing with a flat terrace roof
    m.box(3.65, 0, 0.5, 2.1, 2.75, 7.76, wall, { paint: true });
    m.box(3.74, 2.75, 0.5, 2.25, 0.25, 8.1, C.roofGrey, HARD);
    m.box(3.68, 0, 4.42, 1.8, 2.3, 0.08, R.frame, HARD);
    // variant 1: a gable roof (ridge along X) instead of the hip
    if (v === 1) {
      pitched(m, -1.0, 0, 7.3, 8.6, 5.0, 2.75, C.roof, wall, true);
      dormer(m, -3.0, 5.55, 3.25, wall, C.roof, true);
      dormer(m, 0.8, 5.55, 3.25, wall, C.roof, true);
    } else {
      hipped(m, -1.0, 0, 7.3, 8.6, 5.0, 2.95, C.roof);
      dormer(m, -1.0, 5.5, 3.7, wall, C.roof, true);
    }
    chimney(m, 0.5, 6.0, -2.0, 2.1);
    door(m, -2.0, 4.33);
    for (const x of [0.8, -3.6]) win(m, x, 1.25, 4.32, 1.1, 1.2, C.darkBlue);
    for (const x of [0.8, -2.0, -3.6])
      win(m, x, 3.3, 4.32, x === -2.0 ? 0.7 : 1.1, 1.1);
    m.box(-2.0, 0, 4.6, 1.9, 0.22, 0.6, C.concrete, HARD);
    awning(m, -2.0, 2.45, 4.3, 1.8, 0.65, C.darkBlue);
    if (m.lod) return;
    for (let i = 0; i < 4; i++)
      m.box(3.68, 0.5 + i * 0.5, 4.47, 1.66, 0.04, 0.03, C.grey, HARD);
    // terrace rail and planter on the garage roof
    for (const z of [-3.3, -1.3, 0.7, 2.7, 4.3])
      m.box(4.68, 3.0, z, 0.08, 0.7, 0.08, C.dark, HARD);
    m.box(4.68, 3.68, 0.5, 0.1, 0.08, 7.7, C.dark, HARD);
    m.box(3.7, 3.0, -2.6, 1.2, 0.35, 0.6, C.woodDark, HARD);
    m.ball(3.7, 3.55, -2.6, 0.55, 0.32, 0.3, C.leaf, {
      seg: 7,
      rings: 4,
      mat: 'foliage',
    });
    for (const x of [-4.2, 1.6])
      m.ball(x, 0.45, 4.3, 0.4, 0.45, 0.3, C.leafDark, {
        seg: 7,
        rings: 5,
        mat: 'foliage',
      });
    for (const s of SIDES) win(m, -1.0 + s * 1.8, 3.3, -4.42);
    for (const z of [-2.2, 1.6])
      for (const y of [1.25, 3.3])
        m.box(-4.68, y, z, 0.05, 1.1, 1.1, C.glassDark, HARD);
  },
  corner_shop(m) {
    const wall = C.cream;
    m.box(0, 0, 0, 9.9, 4.2, 7.9, wall, { paint: true });
    m.box(0, 4.2, 0, 10.0, 0.25, 8.0, R.tar, HARD);
    // display window with mullions, a door at the side, striped awning and sign
    m.box(-1.0, 0.55, 3.97, 6.4, 2.15, 0.08, C.glass, HARD);
    m.box(-1.0, 0, 3.98, 6.6, 0.55, 0.14, C.woodDark, HARD);
    door(m, 3.5, 3.99, 1.3, 2.4, C.dark);
    awning(m, -0.2, 2.8, 3.95, 9.4, 1.2, C.red);
    m.box(-0.6, 3.25, 4.02, 6.2, 0.85, 0.16, C.darkGreen, HARD);
    for (let i = 0; i < 6; i++)
      m.box(-2.9 + i * 0.9, 3.45, 4.12, 0.55, 0.42, 0.05, C.lamp, {
        glow: true,
        hard: true,
      });
    parapet(m, 0, 0, 9.96, 7.96, 4.4, R.white, 0.55, 0.3);
    ac(m, 2.8, 4.45, -2.0, 1.8, 1.3);
    skylight(m, -2.2, 4.45, -0.4, 3.0, 2.4);
    if (m.lod) return;
    for (let i = 0; i <= 4; i++)
      m.box(-4.1 + i * 1.55, 0.55, 4.02, 0.09, 2.15, 0.05, R.frame, HARD);
    // crates of fruit under the window
    for (const [x, c] of [
      [-3.4, C.red],
      [-2.3, C.orange],
      [-1.2, C.green],
    ]) {
      m.box(x, 0, 4.4, 0.9, 0.45, 0.6, C.wood, HARD);
      for (const dx of [-0.24, 0, 0.24])
        m.ball(x + dx, 0.48, 4.4, 0.14, 0.13, 0.22, c, {
          seg: 6,
          rings: 3,
          mat: 'plastic',
        });
    }
    vents(m, 1.2, 4.45, 2.2, 3);
    for (const s of SIDES)
      m.box(s * 4.96, 1.3, -0.8, 0.05, 1.5, 2.6, C.glassDark, HARD);
  },
  townhouse_row(m) {
    const cols = [C.brick, 0xe9c06a, 0x6fa5c7];
    const roofs = [C.roofGrey, C.roof, 0x51606e];
    cols.forEach((c, i) => {
      const x = -4 + i * 4;
      // each house a bit taller and deeper than the last, so no two share a plane
      const h = 6.0 + i * 0.3;
      const d = 7.0 + i * 0.25;
      m.box(x, 0, 0, 3.96, h, d, c, i === 0 ? { surf: 'brick' } : {});
      pitched(m, x, 0, 3.82 - i * 0.02, d, h, 2.45, roofs[i], c, false, 0.12);
      door(
        m,
        x - 0.8,
        d / 2 + 0.03,
        0.9,
        1.9,
        i === 1 ? C.darkGreen : C.woodDark,
      );
      for (const [wx, wy] of [
        [0.85, 1.0],
        [-0.85, 3.6],
        [0.85, 3.6],
      ])
        win(m, x + wx, wy, d / 2 + 0.02, 0.95, 1.25);
      chimney(m, x + 1.2, h + 0.9, -1.4, 1.6);
      dormer(m, x - 0.5, h + 0.55, d / 2 - 0.9, c, roofs[i]);
      m.box(x - 0.8, 0, d / 2 + 0.35, 1.3, 0.2, 0.6, C.stone, HARD);
      if (!m.lod)
        m.box(x - 0.8, 2.1, d / 2 + 0.3, 1.4, 0.12, 0.55, C.dark, HARD);
      m.box(x + 0.85, 0.72, d / 2 + 0.16, 1.2, 0.22, 0.24, C.woodDark, HARD);
      if (!m.lod)
        m.box(x + 0.85, 0.92, d / 2 + 0.16, 1.05, 0.18, 0.2, C.leaf, HARD);
    });
  },
  gas_station(m) {
    for (const x of SIDES)
      for (const z of SIDES)
        m.box(x * 5.2, 0, z * 3.4, 0.35, 4.4, 0.35, C.white, HARD);
    // canopy with a red fascia
    m.box(0, 4.4, 0, 11.9, 0.6, 8.9, R.frame, { bevel: 0.18 });
    for (const s of SIDES) {
      m.box(0, 4.5, s * 4.47, 12.0, 0.36, 0.08, C.red, HARD);
      m.box(s * 5.97, 4.51, 0, 0.08, 0.34, 8.8, C.red, HARD);
    }
    parapet(m, 0, 0, 11.4, 8.4, 4.96, R.white, 0.2, 0.3);
    solar(m, 0, 4.6, 1.4, 5, 2);
    // pumps on islands
    for (const x of [-2.5, 2.5]) {
      m.box(x, 0, 0.6, 0.9, 0.2, 2.2, C.concrete, HARD);
      m.box(x, 0.2, 0.6, 0.62, 1.45, 0.45, C.red, { mat: 'plastic' });
      m.box(x, 1.05, 0.85, 0.42, 0.36, 0.04, C.glass, HARD);
      m.box(x, 1.65, 0.6, 0.7, 0.24, 0.52, R.frame, HARD);
      if (m.lod) continue;
      for (const s of SIDES)
        m.box(x + s * 0.4, 0.55, 0.6, 0.1, 0.7, 0.16, C.dark, HARD);
    }
    // shop at the back
    m.box(0, 0, -3.0, 6.4, 3.0, 2.8, C.cream);
    m.box(0, 0, -3.0, 6.6, 0.2, 3.0, C.stone, HARD);
    m.box(-0.8, 0.5, -1.57, 3.6, 1.8, 0.06, C.glass, HARD);
    door(m, 2.2, -1.56, 1.1, 2.2, C.dark);
    m.box(0, 3.0, -3.0, 6.7, 0.35, 3.1, C.red, HARD);
    // price sign
    m.box(-5.5, 0, 4.2, 0.16, 2.4, 0.16, C.dark, HARD);
    m.box(-5.45, 2.3, 4.2, 1.0, 1.4, 0.22, C.red, HARD);
    if (m.lod) return;
    for (let i = 0; i < 3; i++)
      m.box(-5.45, 2.5 + i * 0.38, 4.33, 0.74, 0.22, 0.03, C.lamp, {
        glow: true,
        hard: true,
      });
    for (const x of [-2.5, 2.5])
      m.box(x, 0.02, 0.6, 1.6, 0.04, 3.0, C.yellow, HARD);
    m.box(4.6, 0, -3.2, 1.3, 1.1, 1.0, C.blue);
  },
  // ---------------------------------------------------------------- mid buildings
  apartment_block(m) {
    tower(m, 0, 0, 13.8, 11.6, 0, 13.2, {
      wall: C.brick,
      base: 3.2,
      baseColor: C.stone,
      paint: true,
      roofColor: R.tar,
    });
    m.box(0, 3.2, 0, 14.3, 0.3, 12.1, R.frame, HARD);
    door(m, 0, 6.05, 1.8, 2.5, C.dark);
    awning(m, 0, 2.8, 5.95, 3.0, 0.8, C.darkGreen);
    // balconies up the front
    for (let f = 0; f < 3; f++)
      for (const x of [-4.2, 4.2]) {
        const y = 4.6 + f * 3.05;
        m.box(x, y, 6.15, 3.0, 0.16, 0.8, R.frame, HARD);
        m.box(x, y + 0.16, 6.48, 2.9, 0.75, 0.08, C.dark, HARD);
        if (m.lod) continue;
        for (const s of SIDES)
          m.box(x + s * 1.45, y + 0.16, 6.1, 0.08, 0.73, 0.66, C.dark, HARD);
        if ((f + (x > 0 ? 1 : 0)) % 2 === 0) {
          m.box(x - 0.8, y + 0.9, 6.45, 1.0, 0.18, 0.2, C.leaf, HARD);
        }
      }
    if (!m.lod)
      for (const x of [-4.6, -1.9, 1.9, 4.6]) win(m, x, 0.9, 6.02, 1.3, 1.5);
    stairs(m, -4, 13.55, -2.4, C.cream);
    tank(m, 3.9, 13.55, -2.2, 1.35, 1.1);
    ac(m, 1.0, 13.55, 3.0);
    ac(m, 4.0, 13.55, 3.0);
    vents(m, -5.2, 13.55, 3.4, 3);
  },
  shop_row(m) {
    tower(m, 0, 0, 14, 10, 0, 7, {
      wall: 0xdcc9a3,
      base: 3.6,
      baseColor: C.dark,
      roofColor: R.gravel,
      paint: true,
    });
    m.box(0, 3.6, 0, 14.5, 0.3, 10.5, R.frame, HARD);
    const cols = [C.red, C.blue, C.green];
    cols.forEach((c, i) => {
      const x = -4.6 + i * 4.6;
      // the plinth front is at z = 5.2: shop glass and doors go in front of it
      m.box(x - 0.45, 0.5, 5.23, 2.7, 2.1, 0.06, C.glass, HARD);
      door(m, x + 1.45, 5.25, 0.9, 2.5, C.woodDark);
      awning(m, x, 2.75, 5.2, 4.1 - i * 0.02, 1.0, c);
      m.box(x, 3.0, 5.27, 3.2, 0.55, 0.12, c, HARD);
      if (!m.lod)
        for (let k = 0; k < 4; k++)
          m.box(x - 0.9 + k * 0.6, 3.14, 5.35, 0.36, 0.28, 0.04, R.frame, HARD);
    });
    ac(m, -4.2, 7.35, -1.8);
    ac(m, -1.6, 7.35, -1.8, 1.6, 1.3);
    stairs(m, 3.8, 7.35, -2.2, 0xdcc9a3, 3, 2.6, 1.2);
    skylight(m, -2.6, 7.35, 1.8, 4.2, 2.6);
    garden(m, 3.6, 7.35, 2.6, 5.0, 2.6);
    vents(m, 1.0, 7.35, -3.6, 2);
  },
  office_lowrise(m) {
    tower(m, 0, 0, 15.6, 15.6, 0, 19.5, {
      wall: C.light,
      base: 4.0,
      baseColor: C.dark,
      roofColor: R.tar,
    });
    piers(m, 0, 0, 15.6, 15.6, 4.0, 20.9, R.frame, 1.0);
    bands(m, 0, 0, 15.6, 15.6, [7.0, 10.2, 13.4, 16.6], R.teal, 0.45);
    entrance(m, 8.0, 5.0, 3.9, R.frame);
    m.box(0, 4.0, 0, 16.2, 0.4, 16.2, R.frame, HARD);
    solar(m, -3.2, 19.85, 3.2, 4, 4);
    skylight(m, 4.2, 19.85, 3.0, 4.0, 5.5);
    stairs(m, -3.6, 19.85, -4.6, C.light, 3.6, 3.0);
    ac(m, 1.4, 19.85, -4.6, 2.4, 1.8);
    ac(m, 4.6, 19.85, -4.6, 2.4, 1.8);
    vents(m, 1.0, 19.85, -2.0, 4);
  },
  school(m) {
    tower(m, 0, 0, 15.7, 11.6, 0, 5.5, {
      wall: C.brick,
      base: 0.9,
      baseColor: C.stone,
      roofColor: R.terracotta,
      trim: C.cream,
    });
    // clock tower with a pointed roof over the entrance
    m.box(0, 5.85, 3.2, 4.2, 1.75, 5.4, C.brick, { wall: true });
    m.box(0, 7.6, 3.2, 4.6, 0.3, 5.8, C.cream, HARD);
    m.hip(0, 7.9, 3.2, 4.7, 5.9, 1.1, 0.05, C.roof, false, {
      surf: 'roof',
      hard: true,
    });
    m.cyl(0, 6.75, 5.96, 0.78, 0.78, 0.14, 14, C.white, { axis: 'z' });
    m.box(0, 6.75, 6.06, 0.09, 0.55, 0.02, C.black, HARD);
    m.box(0.18, 6.72, 6.075, 0.42, 0.09, 0.02, C.black, HARD);
    // entrance porch with columns and steps
    door(m, 0, 6.03, 2.4, 2.8, C.dark);
    m.box(0, 3.1, 6.1, 4.6, 0.35, 1.1, C.cream, HARD);
    for (const x of [-1.9, 1.9]) m.cyl(x, 0, 6.4, 0.22, 0.2, 3.1, 8, C.cream);
    m.box(0, 0, 6.35, 4.6, 0.2, 0.9, C.stone, HARD);
    for (const x of [-6, -3.6, 3.6, 6])
      for (const y of [1.4, 3.6]) win(m, x, y, 5.83, 1.5, 1.4);
    solar(m, -5, 5.85, -1.4, 3, 3);
    ac(m, 4.0, 5.85, -3.0);
    ac(m, 6.0, 5.85, -3.0, 1.4, 1.2);
    // a painted roof court
    m.box(4.9, 5.85, 1.0, 4.8, 0.08, 3.4, R.teal, HARD);
    if (m.lod) return;
    m.box(4.9, 5.9, 1.0, 0.1, 0.06, 3.3, C.white, HARD);
    m.cyl(4.9, 5.85, 1.0, 0.7, 0.7, 0.13, 12, C.white, HARD);
    vents(m, -1.6, 5.85, -4.2, 4);
  },
  parking_garage(m) {
    for (let f = 0; f < 4; f++) {
      m.box(0, f * 3, 0, 18.8, 0.4, 17.8, C.light, HARD);
      for (const z of SIDES)
        m.box(0, f * 3 + 0.4, z * 8.8, 18.9, 0.9, 0.4, C.concrete, HARD);
      for (const x of SIDES)
        m.box(x * 9.3, f * 3 + 0.4, 0, 0.4, 0.9, 17.2, C.concrete, HARD);
      // columns between the decks
      if (f < 3)
        for (let i = 0; i < 5; i++)
          m.box(
            -8.8 + i * 4.4,
            f * 3 + 1.3,
            8.7,
            0.5,
            1.7,
            0.45,
            C.concrete,
            HARD,
          );
    }
    m.box(0, 11.6, 0, 18.8, 0.4, 17.8, R.tar, { hard: true, surf: 'asphalt' });
    for (const s of SIDES) {
      m.box(0, 11.9, s * 8.8, 18.9, 0.85, 0.4, C.concrete, HARD);
      m.box(s * 9.3, 11.9, 0, 0.4, 0.83, 17.2, C.concrete, HARD);
    }
    m.box(7, 0, 8.72, 3.6, 2.6, 0.5, C.black, HARD);
    m.box(0, 9.6, 9.02, 5, 1.2, 0.08, C.blue, HARD);
    m.box(0, 9.85, 9.08, 0.8, 0.7, 0.03, C.white, HARD);
    for (const [x, c] of [
      [-6, C.yellow],
      [2, C.orange],
    ])
      m.box(x, 4.0, -9.02, 4, 1.4, 0.08, c, HARD);
    // the top deck: bays and parked cars
    stairs(m, -7.4, 12.0, -6.8, C.concrete, 3.2, 3.0, 0.9);
    const cars: [number, number, number][] = [
      [-2.6, -5.4, C.red],
      [0.6, -5.4, C.white],
      [7.0, -5.4, C.blue],
      [-5.8, 5.4, C.yellow],
      [0.6, 5.4, C.green],
      [3.8, 5.4, C.dark],
    ];
    for (const [x, z, c] of cars) {
      m.box(x, 12.05, z, 1.8, 0.6, 3.6, c, { bevel: 0.25, mat: 'plastic' });
      m.box(x, 12.6, z + 0.15, 1.6, 0.55, 1.9, C.glassDark, {
        hard: m.lod === 1,
        taper: 0.8,
      });
      if (!m.lod) m.box(x, 13.09, z + 0.15, 1.3, 0.09, 1.4, c, HARD);
    }
    if (m.lod) return;
    for (const z of SIDES)
      for (let i = 0; i < 6; i++)
        m.box(-7.4 + i * 3.2, 12.0, z * 5.6, 0.12, 0.03, 4.6, C.white, HARD);
    for (const x of [-4.4, 4.4]) {
      m.box(x, 12.0, 0, 0.18, 1.0, 0.18, C.dark, HARD);
      m.box(x, 12.95, 0, 1.1, 0.16, 0.4, C.lamp, { glow: true, hard: true });
    }
    m.box(0, 12.0, 0, 6.0, 0.035, 0.18, C.yellow, HARD);
  },
  apartment_tower(m) {
    tower(m, 0, 0, 17.6, 17.6, 0, 34, {
      wall: C.cream,
      base: 4.0,
      baseColor: C.dark,
      paint: true,
      roofColor: R.terracotta,
    });
    // balcony slabs on the front, piers at the corners
    piers(m, 0, 0, 17.6, 17.6, 4.0, 35.4, R.frame, 1.0);
    for (let f = 0; f < 8; f++) {
      const y = 6.2 + f * 3.5;
      for (const x of [-4.4, 4.4]) {
        m.box(x, y, 9.1, 5.6, 0.22, 0.9, R.frame, HARD);
        if (!m.lod) m.box(x, y + 0.22, 9.48, 5.5, 0.8, 0.09, R.teal, HARD);
      }
    }
    entrance(m, 9.0, 4.4, 3.9, C.darkRed);
    tower(m, 0, -2.0, 10, 9, 34.35, 5.2, {
      wall: C.cream,
      paint: true,
      roofColor: R.tar,
    });
    stairs(m, -1.5, 39.9, -3.0, C.cream, 3, 2.4);
    tank(m, 6.2, 34.35, -5.6, 1.6);
    garden(m, -2.6, 34.35, 5.6, 10.0, 4.2);
    ac(m, 5.6, 34.35, 5.4, 2.6, 2.0);
    ac(m, -6.6, 34.35, -4.0, 2.2, 1.8);
    ac(m, 2.2, 39.9, -0.4);
    m.box(3.5, 39.9, -4.5, 0.2, 2.2, 0.2, C.dark, HARD);
  },
  // ---------------------------------------------------------------- skyscrapers
  hotel(m) {
    const wall = 0xe8d9bf;
    const trim = 0xb4553f;
    tower(m, 0, 0, 21.6, 17.6, 0, 45, {
      wall,
      base: 5.0,
      baseColor: C.dark,
      roofColor: R.white,
      trim,
    });
    piers(m, 0, 0, 21.6, 17.6, 5.0, 46.6, trim, 1.2);
    bands(m, 0, 0, 21.6, 17.6, [14.6, 24.2, 33.8, 43.2], trim, 0.5);
    // the middle bay stands out, under a rounded crest
    m.box(0, 5.0, 8.9, 6.4, 40.6, 0.5, wall, { wall: true });
    m.vault(0, 45.6, 8.9, 6.8, 0.7, 1.6, trim);
    m.box(0, 5.0, 0, 22.4, 0.5, 18.4, R.frame, HARD);
    entrance(m, 9.0, 7.0, 4.8, C.red);
    // roof: pool with a deck, loungers, the lift house carrying the sign
    m.box(-3.6, 45.35, 2.2, 11.4, 0.45, 8.0, C.wood, {
      hard: true,
      surf: 'wood',
    });
    m.box(-3.6, 45.8, 2.2, 8.6, 0.06, 5.4, R.water, { glow: true, hard: true });
    m.box(6.4, 45.35, -3.4, 7.0, 3.6, 8.0, wall, HARD);
    m.box(6.4, 48.95, -3.4, 7.4, 0.3, 8.4, trim, HARD);
    for (let i = 0; i < 5; i++)
      m.box(3.9 + i * 1.25, 46.6, 0.66, 0.85, 1.5, 0.12, C.lamp, {
        glow: true,
        hard: true,
      });
    garden(m, -4.0, 45.35, -5.8, 10.0, 3.0);
    ac(m, 7.0, 49.25, -5.0, 2.4, 1.8);
    if (m.lod) return;
    for (const [x, c] of [
      [-7.0, C.red],
      [-4.2, C.yellow],
      [-1.4, C.blue],
    ]) {
      m.box(x, 45.8, 5.6, 0.9, 0.35, 1.1, c, HARD);
      m.cyl(x + 1.3, 45.8, 5.6, 0.06, 0.06, 1.5, 6, C.chrome, HARD);
      m.cyl(x + 1.3, 47.2, 5.6, 1.0, 0.05, 0.45, 10, c, HARD);
    }
    ac(m, 5.6, 45.35, 4.4, 2.4, 1.8);
    vents(m, 3.6, 45.35, 6.6, 4);
  },
  skyscraper_slim(m) {
    const wall = 0x9fc4e0;
    tower(m, 0, 0, 19.2, 19.2, 0, 69, {
      wall,
      base: 4.0,
      baseColor: C.dark,
      roofColor: R.tar,
    });
    piers(m, 0, 0, 19.2, 19.2, 4.0, 71.4, C.white, 1.5);
    fins(m, 0, 0, 19.2, 19.2, 4.0, 69.2, 3, C.white);
    entrance(m, 9.8, 6.0, 4.0, C.white);
    tower(m, 0, 0, 13, 13, 69.35, 7.6, { wall, roofColor: R.tar });
    piers(m, 0, 0, 13, 13, 69.35, 78.6, C.white, 1.2);
    helipad(m, 0, 77.3, 0, 4.6);
    for (const x of SIDES) {
      ac(m, x * 7.8, 69.35, 5.0, 2.2, 2.6);
      ac(m, x * 7.8, 69.35, 1.4, 2.2, 2.6);
    }
    m.box(0, 69.35, -8.0, 6, 1.6, 2.0, R.unit, HARD);
    m.cyl(5.6, 77.3, -5.6, 0.18, 0.08, 2.7, 6, C.chrome, HARD);
  },
  skyscraper_glass(m) {
    const wall = 0x8fb8d8;
    const mull = 0xdfe8ee;
    tower(m, 0, 0, 25.4, 23.4, 0, 61, {
      wall,
      base: 5.0,
      baseColor: C.dark,
      roofColor: R.gravel,
      trim: mull,
    });
    piers(m, 0, 0, 25.4, 23.4, 5.0, 62.4, mull, 1.2);
    fins(m, 0, 0, 25.4, 23.4, 5.0, 61.2, 4, mull);
    bands(m, 0, 0, 25.4, 23.4, [21, 41], R.teal, 1.1);
    entrance(m, 11.9, 8.0, 4.9, mull);
    tower(m, 0, -1.5, 19, 16, 61.35, 21, {
      wall,
      roofColor: R.gravel,
      trim: mull,
    });
    piers(m, 0, -1.5, 19, 16, 61.35, 83.8, mull, 1.1);
    // planted terrace on the first setback
    garden(m, 0, 61.35, 9.0, 21.0, 4.0);
    garden(m, -11.1, 61.35, -1.5, 2.2, 14.0);
    ac(m, 11.0, 61.35, -6.0, 1.8, 3.0);
    ac(m, 11.0, 61.35, -1.5, 1.8, 3.0);
    // sloped glass crown
    m.box(0, 82.7, -1.5, 14, 5.6, 11, wall, { wall: true, taper: 0.72 });
    m.box(0, 88.3, -1.5, 10.4, 0.5, 8.2, mull, HARD);
    skylight(m, 0, 88.8, -1.5, 7.0, 5.0);
    ac(m, -6.0, 82.7, 5.3, 2.4, 1.6);
    ac(m, 6.0, 82.7, 5.3, 2.4, 1.6);
    m.cyl(3.8, 88.8, -4.0, 0.14, 0.08, 1.2, 6, C.chrome, HARD);
  },
  skyscraper_stepped(m) {
    const wall = 0xd9c9a8;
    const stone = 0xf0e4c8;
    const steps: [number, number, number][] = [
      // width, start, height
      [23.4, 0, 40],
      [18.6, 40.35, 27.65],
      [13.8, 68.35, 20],
      [9, 88.7, 7.6],
    ];
    steps.forEach(([w, y, h], i) => {
      tower(m, 0, 0, w, w, y, h, {
        wall,
        base: i ? 0 : 5,
        baseColor: 0x6b5a48,
        roofColor: R.terracotta,
        trim: stone,
      });
      const low = i ? y : 5;
      piers(m, 0, 0, w, w, low, y + h + 2.0, stone, 1.3 - i * 0.15);
      // tall pilasters up the middle of each face
      const tall = y + h + 1.2 - low;
      for (const a of SIDES)
        for (const b of SIDES) {
          m.box((a * w) / 4, low, (b * w) / 2, 0.7, tall, 0.5, stone, HARD);
          m.box(
            (b * w) / 2,
            low,
            (a * w) / 4,
            0.5,
            tall - 0.03,
            0.7,
            stone,
            HARD,
          );
        }
    });
    entrance(m, 11.9, 7.0, 4.9, R.gold);
    for (const x of SIDES) {
      garden(m, x * 6.5, 40.35, 10.6, 8.0, 2.2);
      ac(m, x * 10.4, 40.35, -4, 1.8, 3);
      ac(m, x * 8.0, 68.35, 3, 1.4, 2.4);
    }
    // gilded crown
    m.box(0, 96.9, 0, 6.6, 0.9, 6.6, R.gold, { mat: 'metal' });
    m.box(0, 97.7, 0, 5.0, 1.0, 5.0, stone, HARD);
    m.hip(0, 98.7, 0, 4.4, 4.4, 1.6, 0.2, R.gold, false, {
      mat: 'metal',
      hard: true,
    });
    m.cyl(0, 100.2, 0, 0.35, 0.05, 2.0, 6, R.gold, { mat: 'metal' });
  },
  skyscraper_tall(m) {
    const bay = 0x56636f;
    tower(m, 0, 0, 27, 27, 0, 96, {
      wall: C.light,
      base: 6,
      baseColor: C.dark,
      trim: bay,
    });
    // dark corner bays and refuge floors
    piers(m, 0, 0, 27, 27, 6.0, 97.6, bay, 2.6);
    bands(m, 0, 0, 27, 27, [30, 54, 78], bay, 1.4);
    fins(m, 0, 0, 27, 27, 6.0, 96.2, 3, R.frame);
    entrance(m, 13.7, 9.0, 5.8, R.frame);
    tower(m, 0, 0, 21, 21, 96.35, 16, { wall: C.light, trim: bay });
    piers(m, 0, 0, 21, 21, 96.35, 113.9, bay, 2.0);
    tower(m, 0, 0, 13, 13, 112.7, 3.8, { wall: C.dark, trim: false });
    helipad(m, 0, 116.85, 0, 6.0);
    for (const x of SIDES) {
      ac(m, x * 12.2, 96.35, 6, 2.0, 4);
      ac(m, x * 12.2, 96.35, 0, 2.0, 4);
      ac(m, x * 8.6, 112.7, -3, 2.6, 2.6);
    }
    solar(m, 0, 96.35, 12.0, 8, 1);
    m.cyl(8.6, 112.7, 8.6, 0.4, 0.1, 9.0, 6, C.chrome, HARD);
    m.box(8.6, 121.6, 8.6, 0.4, 0.4, 0.4, C.red, { glow: true, hard: true });
  },
  skyscraper_twin(m) {
    const wall = 0x9fc4e0;
    const trim = 0xe6a447;
    for (const s of SIDES) {
      const x = s * 9;
      tower(m, x, 0, 11.6, 21.6, 0, 98, {
        wall,
        base: 4,
        baseColor: C.dark,
        roofColor: R.tar,
        trim,
      });
      piers(m, x, 0, 11.6, 21.6, 4.0, 99.6, C.white, 1.2);
      bands(m, x, 0, 11.6, 21.6, [28, 50, 90], trim, 0.9);
      entrance(m, 11.0, 4.6, 3.9, trim, x);
      tower(m, x, -1.5, 7.6, 14, 98.35, 8, { wall, roofColor: R.tar, trim });
      m.cyl(x, 106.7, -1.5, 0.5, 0.15, 3.3, 6, C.chrome);
      ac(m, x - 2.0, 98.35, 8.0, 2.4, 2.2);
      ac(m, x + 2.0, 98.35, 8.0, 2.4, 2.2);
    }
    helipad(m, -9, 106.7, 2.6, 2.4);
    solar(m, 9, 106.7, 1.8, 3, 3);
    // sky bridge
    m.box(0, 62, 0, 6.4, 0.6, 12.8, C.chrome, { mat: 'metal', hard: true });
    m.box(0, 62.55, 0, 6.2, 6.5, 12, C.glassDark, HARD);
    for (const z of SIDES)
      for (const x of SIDES)
        m.box(x * 2, 62.5, z * 6.02, 0.3, 6.6, 0.14, C.chrome, HARD);
    m.vault(0, 69, 0, 6.4, 12, 1.6, trim, { endColor: trim });
  },
  skyscraper_needle(m) {
    const wall = 0x9fc4e0;
    tower(m, 0, 0, 21.6, 21.6, 0, 12, {
      wall,
      base: 4,
      baseColor: C.dark,
      roofColor: R.white,
    });
    entrance(m, 11.0, 7.0, 3.9, R.frame);
    for (const x of SIDES)
      for (const z of SIDES) garden(m, x * 8.6, 12.35, z * 8.6, 3.6, 3.6);
    m.box(0, 12.35, 0, 19, 70, 19, wall, { wall: true, taper: 0.7 });
    // ribs on the four faces, leaning in with the shaft
    for (let i = 0; i < 4; i++)
      m.xf(
        0,
        12.35,
        0,
        () => {
          m.xf(
            0,
            0,
            9.52,
            () => m.box(0, 0, 0, 1.4, 70.2, 0.7, C.white, HARD),
            0,
            -0.0406,
          );
        },
        (i * Math.PI) / 2,
      );
    for (const [y, w] of [
      [34, 18.3],
      [58, 16.3],
    ])
      m.box(0, y, 0, w, 0.9, w, R.teal, HARD);
    m.box(0, 82.35, 0, 15.4, 0.6, 15.4, R.frame, HARD);
    m.box(0, 82.9, 0, 13, 11.4, 13, wall, { wall: true, taper: 0.55 });
    // observation deck
    m.cyl(0, 93.4, 0, 4.6, 5.0, 0.8, 16, C.white);
    m.cyl(0, 94.2, 0, 4.4, 4.4, 2.8, 16, C.glassDark);
    m.cyl(0, 96.4, 0, 4.48, 4.48, 0.5, 16, C.lamp, { glow: true, caps: false });
    m.cyl(0, 97.0, 0, 5.0, 0.6, 2.4, 16, C.white, { mat: 'metal' });
    m.cyl(0, 99.35, 0, 0.55, 0.1, 28.6, 8, C.chrome);
    for (const y of [104, 111])
      m.cyl(0, y, 0, 1.3 - (y - 104) * 0.05, 0.6, 0.5, 8, C.red, HARD);
  },
  skyscraper_mega(m) {
    const wall = 0xb9bfc7;
    const spandrel = 0x3f7f8c;
    tower(m, 0, 0, 31, 31, 0, 100, {
      wall,
      base: 6,
      baseColor: C.dark,
      roofColor: R.gravel,
      trim: spandrel,
    });
    piers(m, 0, 0, 31, 31, 6.0, 101.6, R.frame, 2.2);
    bands(m, 0, 0, 31, 31, [19, 35, 51, 67, 83], spandrel, 1.5);
    fins(m, 0, 0, 31, 31, 6.0, 100.2, 4, R.frame);
    entrance(m, 15.7, 11.0, 5.9, spandrel);
    tower(m, 0, 0, 25, 25, 100.35, 24, { wall, trim: spandrel });
    piers(m, 0, 0, 25, 25, 100.35, 127.0, R.frame, 1.8);
    bands(m, 0, 0, 25, 25, [112], spandrel, 1.2);
    tower(m, 0, 0, 17, 17, 124.7, 9.6, { wall: C.dark, trim: R.gold });
    // crown pinnacles and the helipad
    piers(m, 0, 0, 16, 16, 134.6, 138.0, R.gold, 0.8);
    helipad(m, 0, 134.65, 0, 6.0);
    m.cyl(-7.2, 134.6, -7.2, 0.35, 0.08, 5.4, 6, C.chrome, HARD);
    for (const x of SIDES) {
      garden(m, x * 8, 100.35, 14.0, 9.0, 2.2);
      ac(m, x * 14, 100.35, -5, 2.0, 4.5);
      ac(m, x * 14, 100.35, 2, 2.0, 4.5);
      ac(m, x * 10.6, 124.7, -3, 2.6, 3.6);
    }
    solar(m, 0, 124.7, 10.6, 9, 1);
  },
  landmark_tower(m) {
    const wall = 0xdad3c3;
    const red = C.red;
    tower(m, 0, 0, 33.4, 29.4, 0, 14, {
      wall,
      base: 3,
      baseColor: C.dark,
      roofColor: R.white,
      trim: red,
    });
    m.box(0, 3.0, 0, 34.0, 0.5, 30.0, red, HARD);
    piers(m, 0, 0, 33.4, 29.4, 3.0, 16.0, red, 1.2);
    entrance(m, 14.9, 10.0, 6.0, red);
    for (const x of SIDES) {
      garden(m, x * 14.3, 14.35, 0, 3.4, 22.0);
      garden(m, x * 7.0, 14.35, 13.0, 9.0, 2.6);
    }
    tower(m, 0, 0, 23.4, 21.4, 14.35, 70, { wall, trim: red });
    piers(m, 0, 0, 23.4, 21.4, 14.35, 87.0, red, 1.8);
    bands(m, 0, 0, 23.4, 21.4, [32, 49, 66], R.gold, 0.9);
    fins(m, 0, 0, 23.4, 21.4, 14.35, 84.4, 3, red);
    tower(m, 0, 0, 17.4, 15.4, 84.7, 26, { wall, noCap: true });
    piers(m, 0, 0, 17.4, 15.4, 84.7, 111.0, red, 1.5);
    fins(m, 0, 0, 17.4, 15.4, 84.7, 110.6, 3, red);
    m.box(0, 110.7, 0, 20, 2, 18, red, { bevel: 0.4 });
    m.box(0, 111.4, 0, 20.3, 0.55, 18.3, R.gold, HARD);
    tower(m, 0, 0, 10, 10, 112.7, 12.2, { wall, trim: R.gold });
    piers(m, 0, 0, 10, 10, 112.7, 127.4, R.gold, 1.0);
    piers(m, 0, 0, 18, 16, 112.6, 116.4, R.gold, 1.1);
    m.cyl(0, 125.2, 0, 4.5, 0.05, 4.4, 8, red, { hard: true, mat: 'plastic' });
    m.ball(0, 129.6, 0, 0.9, 0.9, 0.9, R.gold, { mat: 'metal' });
    m.cyl(0, 130.3, 0, 0.45, 0.08, 4.7, 8, C.chrome);
  },
};
