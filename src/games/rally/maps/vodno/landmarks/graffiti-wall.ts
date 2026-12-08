import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from 'three';
import type { StaticCollider } from '../../../physics/types';
import wordmarkUrl from '../../../wordmark.svg';
import { CONC_TS, weatheredConcrete } from '../../../world/weathered-concrete';
import type { Local, V3 } from './common';
import { turnedBoxCollider } from './common';
import {
  ATLAS_H,
  ATLAS_W,
  drawGraffiti,
  MURAL_PX,
  MURAL_Y,
  ROW5_Y,
  ROW_PX,
} from './graffiti-art';
import type { Site } from './sites';

/**
 * The concrete retaining wall on the right of the road at 296-386 m, from the drive videos: about 3 m of grey cast
 * concrete in panels, close behind the road's edge, bare (the graffiti is on the crossroad's wall, `PAINT_LINE`). Its face line runs 0.8 m past
 * the road edge (sampled every 2 m along the road), its base on the ground there.
 */
export const WALL_LINE: number[] = [
  1616.32, -942.67, 1618.22, -942.03, 1620.12, -941.39, 1622.01, -940.76,
  1623.91, -940.13, 1625.81, -939.5, 1627.71, -938.87, 1629.61, -938.24,
  1631.51, -937.61, 1633.41, -936.98, 1635.31, -936.35, 1637.2, -935.72, 1639.1,
  -935.09, 1641.0, -934.45, 1642.9, -933.81, 1644.79, -933.16, 1646.68, -932.5,
  1648.57, -931.83, 1650.46, -931.15, 1652.35, -930.48, 1654.23, -929.8,
  1656.12, -929.12, 1658.0, -928.43, 1659.89, -927.75, 1661.77, -927.07,
  1663.65, -926.38, 1665.53, -925.69, 1667.41, -925.0, 1669.28, -924.29,
  1671.13, -923.53, 1672.97, -922.73, 1674.79, -921.89, 1676.59, -921.0,
  1678.36, -920.07, 1680.11, -919.09, 1681.82, -918.06, 1683.5, -916.98,
  1685.13, -915.85, 1686.72, -914.68, 1688.27, -913.46, 1689.77, -912.19,
  1691.22, -910.88, 1692.62, -909.53, 1693.96, -908.13, 1695.25, -906.69,
];

/**
 * The graffiti's wall: the crossroad's retaining wall on the right at 398-492 m (`road.cutWalls`, map.ts), about 4 m of
 * old cast concrete. Its face line every 2 m along the road (x, z) and the face's foot (y, the road's level there less
 * 0.2 m, where the cut wall's face starts), read from the built wall's face rows (cut-wall-mesh.ts, the face fitted to where
 * the land rises). The vodno test checks it against the built face: re-read it when the wall moves, or the paint floats.
 */
export const PAINT_LINE: number[] = [
  1707.39, -901.56, 1.33, 1708.95, -900.36, 1.5, 1710.5, -899.14, 1.69, 1712.04,
  -897.91, 1.9, 1713.57, -896.66, 2.11, 1715.09, -895.41, 2.32, 1716.6, -894.15,
  2.54, 1718.1, -892.88, 2.76, 1719.59, -891.61, 2.98, 1721.08, -890.32, 3.2,
  1722.55, -889.03, 3.42, 1724.01, -887.74, 3.64, 1725.45, -886.44, 3.86,
  1726.89, -885.14, 4.08, 1728.31, -883.83, 4.3, 1729.71, -882.53, 4.52,
  1731.08, -881.22, 4.74, 1732.43, -879.89, 4.96, 1733.77, -878.54, 5.18,
  1735.08, -877.16, 5.4, 1736.38, -875.75, 5.62, 1737.65, -874.32, 5.84,
  1738.92, -872.87, 6.06, 1740.18, -871.4, 6.28, 1741.43, -869.9, 6.5, 1742.67,
  -868.39, 6.72, 1743.92, -866.86, 6.92, 1745.17, -865.31, 7.12, 1746.41,
  -863.78, 7.31, 1747.65, -862.28, 7.48, 1748.88, -860.8, 7.66, 1750.1, -859.32,
  7.82, 1751.29, -857.83, 7.97, 1752.45, -856.32, 8.12, 1753.56, -854.78, 8.25,
  1754.62, -853.2, 8.37, 1755.62, -851.62, 8.48, 1756.61, -850.03, 8.58,
  1757.61, -848.39, 8.66, 1758.61, -846.73, 8.74, 1759.6, -845.04, 8.81, 1760.6,
  -843.33, 8.87, 1761.59, -841.59, 8.92, 1762.58, -839.82, 8.98, 1763.56,
  -838.03, 9.04, 1764.54, -836.26, 9.1, 1764.01, -833.67, 12.53,
];

const HEIGHT = 2.9;
const THICK = 0.35;
const FOOT = 0.4;
const CONCRETE = '#e6ddcc';

const pts = (): [number, number][] =>
  Array.from({ length: WALL_LINE.length / 2 }, (_, i) => [
    WALL_LINE[2 * i],
    WALL_LINE[2 * i + 1],
  ]);

/** Unit normal away from the road at point i (the road is on the wall line's left). */
function awayAt(p: [number, number][], i: number): [number, number] {
  const a = p[Math.max(0, i - 1)];
  const b = p[Math.min(p.length - 1, i + 1)];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  return [-dz / l, dx / l];
}

/** The wall in 10 m stretches: a site at each stretch's start, x along it, +z away from the road. */
export function wallStretches(): { site: Site; len: number }[] {
  const p = pts();
  const out: { site: Site; len: number }[] = [];
  for (let i = 0; i + 1 < p.length; i += 5) {
    const j = Math.min(p.length - 1, i + 5);
    const dx = p[j][0] - p[i][0];
    const dz = p[j][1] - p[i][1];
    out.push({
      site: { x: p[i][0], z: p[i][1], yaw: Math.atan2(dz, dx) },
      len: Math.hypot(dx, dz),
    });
  }
  return out;
}

/** Thin boxes along the wall, one per 4 m of its line (the line bends with the road). */
export function graffitiWallColliders(
  ground: (x: number, z: number) => number,
): StaticCollider[] {
  const p = pts();
  const out: StaticCollider[] = [];
  for (let i = 0; i + 1 < p.length; i += 2) {
    const j = Math.min(p.length - 1, i + 2);
    const dx = p[j][0] - p[i][0];
    const dz = p[j][1] - p[i][1];
    const len = Math.hypot(dx, dz);
    const site: Site = { x: p[i][0], z: p[i][1], yaw: Math.atan2(dz, dx) };
    out.push(
      turnedBoxCollider(
        site,
        len / 2,
        THICK / 2,
        0,
        len / 2,
        THICK / 2,
        Math.min(ground(p[i][0], p[i][1]), ground(p[j][0], p[j][1])) - FOOT,
        HEIGHT + FOOT + 1,
      ),
    );
  }
  return out;
}

/** The wall's own frame: its first point, unturned (the wall is drawn from world points). */
export const WALL_SITE: Site = { x: WALL_LINE[0], z: WALL_LINE[1], yaw: 0 };

/**
 * The concrete: face, top and back between the line's points and the ends closed, in the culverts' weathered concrete
 * (blotchy wear, rain streaks down the face, soil splashed up its foot, moss on top), one world-space mesh.
 */
export function wallMesh(ground: (x: number, z: number) => number): Mesh {
  const p = pts();
  const pos: number[] = [];
  const uv: number[] = [];
  const hgt: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const c = new Color(CONCRETE);
  /** A quad (a, b, c, d counter-clockwise seen from its front), its uv from `map`. */
  const quad = (
    q: V3[],
    n: [number, number, number],
    map: (v: V3) => [number, number],
  ): void => {
    // Wound to face `n` (the material is double-sided, so a back-facing triangle would flip its normal).
    const e1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]];
    const e2 = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
    const facing =
      (e1[1] * e2[2] - e1[2] * e2[1]) * n[0] +
      (e1[2] * e2[0] - e1[0] * e2[2]) * n[1] +
      (e1[0] * e2[1] - e1[1] * e2[0]) * n[2];
    for (const k of facing >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
      const v = q[k];
      pos.push(...v);
      const [u, w] = map(v);
      uv.push(u / CONC_TS, w / CONC_TS);
      hgt.push(v[1] - ground(v[0], v[2]));
      nrm.push(...n);
      col.push(c.r, c.g, c.b);
    }
  };
  const back = (i: number): [number, number] => {
    const [nx, nz] = awayAt(p, i);
    return [p[i][0] + nx * THICK, p[i][1] + nz * THICK];
  };
  const foot = (x: number, z: number): number => ground(x, z) - FOOT;
  /** The wall's top over line point i (level across the wall). */
  const top = (i: number): number => ground(p[i][0], p[i][1]) + HEIGHT;
  let s = 0;
  for (let i = 0; i + 1 < p.length; i++) {
    const [a, b] = [p[i], p[i + 1]];
    const [ba, bb] = [back(i), back(i + 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [nx, nz] = awayAt(p, i);
    const along = (v: V3, o: [number, number]): [number, number] => [
      s + Math.hypot(v[0] - o[0], v[2] - o[1]),
      v[1],
    ];
    // Face (to the road), top, back.
    quad(
      [
        [b[0], foot(b[0], b[1]), b[1]],
        [a[0], foot(a[0], a[1]), a[1]],
        [a[0], top(i), a[1]],
        [b[0], top(i + 1), b[1]],
      ],
      [-nx, 0, -nz],
      (v) => along(v, a),
    );
    quad(
      [
        [a[0], top(i), a[1]],
        [ba[0], top(i), ba[1]],
        [bb[0], top(i + 1), bb[1]],
        [b[0], top(i + 1), b[1]],
      ],
      [0, 1, 0],
      (v) => [v[0], v[2]],
    );
    quad(
      [
        [ba[0], foot(ba[0], ba[1]), ba[1]],
        [bb[0], foot(bb[0], bb[1]), bb[1]],
        [bb[0], top(i + 1), bb[1]],
        [ba[0], top(i), ba[1]],
      ],
      [nx, 0, nz],
      (v) => along(v, ba),
    );
    s += len;
  }
  for (const i of [0, p.length - 1]) {
    const bk = back(i);
    const [nx, nz] = awayAt(p, i);
    const side = i === 0 ? -1 : 1;
    const ends: V3[] = [
      [p[i][0], foot(p[i][0], p[i][1]), p[i][1]],
      [bk[0], foot(bk[0], bk[1]), bk[1]],
      [bk[0], top(i), bk[1]],
      [p[i][0], top(i), p[i][1]],
    ];
    quad(ends, [side * nz, 0, -side * nx], (v) => [v[0] + v[2], v[1]]);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('cwH', new BufferAttribute(new Float32Array(hgt), 1));
  g.computeBoundingSphere();
  const m = new Mesh(g, weatheredConcrete());
  m.name = 'vodno graffiti wall';
  m.castShadow = true;
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  return m;
}

/** A dark joint between the cast panels down the face, every other line point (4 m). */
export function buildGraffitiWall(
  l: Local,
  ground: (x: number, z: number) => number,
): void {
  const p = pts();
  const at = (x: number, z: number, dy: number): V3 => [
    x - l.site.x,
    ground(x, z) - l.baseY + dy,
    z - l.site.z,
  ];
  for (let i = 2; i + 1 < p.length; i += 2) {
    const [a, b] = [p[i], p[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [nx, nz] = awayAt(p, i);
    const o = 0.012;
    const [x0, z0] = [a[0] - nx * o, a[1] - nz * o];
    const t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    l.fan(
      'paint',
      [
        at(x0 - t[0] * 0.02, z0 - t[1] * 0.02, -FOOT),
        at(x0 + t[0] * 0.02, z0 + t[1] * 0.02, -FOOT),
        at(x0 + t[0] * 0.02, z0 + t[1] * 0.02, HEIGHT),
        at(x0 - t[0] * 0.02, z0 - t[1] * 0.02, HEIGHT),
      ],
      '#6f6c66',
      [-nx, 0, -nz],
      (q) => [q[0], q[1]],
    );
  }
}

/**
 * Where the pieces go: the atlas row (0 at its top, 4 = the mural, 5 = the row under it) and the span u0..u1 m of it (12 m a row), painted
 * from `s` m along the wall, their bottom `y` m over its foot, at `k` times the atlas size (smaller repeats fill the gaps
 * between the big pieces, the way tags pile up on a real wall).
 */
const PIECES: {
  row: number;
  u0: number;
  u1: number;
  s: number;
  y: number;
  k?: number;
}[] = [
  { row: 0, u0: 0.3, u1: 11.7, s: 3, y: 0.7 },
  { row: 1, u0: 0.3, u1: 5.8, s: 16, y: 0.8 },
  { row: 3, u0: 6.0, u1: 11.9, s: 22, y: 0.4, k: 0.6 },
  { row: 2, u0: 0.6, u1: 11.4, s: 26.5, y: 0.6 },
  { row: 4, u0: 0.05, u1: 11.95, s: 38.5, y: 0.5, k: 1.15 },
  { row: 3, u0: 0.4, u1: 5.6, s: 53.5, y: 0.5 },
  { row: 5, u0: 1.0, u1: 5.0, s: 60, y: 0.7, k: 1.6 },
  { row: 3, u0: 6.0, u1: 11.9, s: 67.5, y: 0.9 },
  { row: 1, u0: 6.1, u1: 11.9, s: 74.5, y: 0.7 },
  { row: 3, u0: 6.0, u1: 11.9, s: 81, y: 1.5, k: 0.55 },
  { row: 1, u0: 0.3, u1: 5.8, s: 85, y: 0.5, k: 0.45 },
];
/** The pieces' middle over the crossroad wall's foot (m): about half way up, as painted by someone standing on the road. */
const MID = 2.5;
/** Atlas metres: 12 m across its width, the same scale down. */
const PX_M = ATLAS_W / 12;
const ATLAS_M = 12;

let texture: CanvasTexture | undefined;

/** The atlas texture: drawn now without the wordmark, again once it has loaded. */
function graffitiTexture(): CanvasTexture {
  if (texture) return texture;
  const c = document.createElement('canvas');
  c.width = ATLAS_W;
  c.height = ATLAS_H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const LOGO_ASPECT = 5237 / 1020; // wordmark.svg viewBox
  drawGraffiti(ctx, null, LOGO_ASPECT);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  const img = new Image();
  img.onload = () => {
    drawGraffiti(ctx, img, LOGO_ASPECT);
    t.needsUpdate = true;
  };
  img.src = wordmarkUrl;
  texture = t;
  return t;
}

/** The paint over the wall's face: one strip of quads per piece, following the wall and its foot. */
export function graffitiMesh(): Mesh {
  const p: [number, number][] = [];
  const foot: number[] = [];
  for (let i = 0; i < PAINT_LINE.length; i += 3) {
    p.push([PAINT_LINE[i], PAINT_LINE[i + 1]]);
    foot.push(PAINT_LINE[i + 2]);
  }
  const cum = [0];
  for (let i = 1; i < p.length; i++)
    cum.push(
      cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]),
    );
  /** The face point `s` m along (pushed 2 cm towards the road) and the face's foot there. */
  const along = (s: number): [number, number, number] => {
    let i = 0;
    while (i + 2 < p.length && cum[i + 1] < s) i++;
    const t = (s - cum[i]) / (cum[i + 1] - cum[i]);
    const [nx, nz] = awayAt(p, i);
    return [
      p[i][0] + (p[i + 1][0] - p[i][0]) * t - nx * 0.02,
      p[i][1] + (p[i + 1][1] - p[i][1]) * t - nz * 0.02,
      foot[i] + (foot[i + 1] - foot[i]) * t,
    ];
  };
  const pos: number[] = [];
  const uv: number[] = [];
  for (const pc of PIECES) {
    const k = pc.k ?? 1;
    const len = (pc.u1 - pc.u0) * k;
    const [top, tall] =
      pc.row < 4
        ? [pc.row * ROW_PX, ROW_PX]
        : pc.row === 4
          ? [MURAL_Y, MURAL_PX]
          : [ROW5_Y, ROW_PX];
    const h = (tall / PX_M) * k;
    // Centred about MID over the foot, each piece a little up or down by its own `y` (the wall is ~4.5 m tall).
    const lift = MID - h / 2 + (pc.y - 0.7) * 0.5;
    const n = Math.ceil(len / 1);
    for (let i = 0; i < n; i++) {
      const s0 = pc.s + (len * i) / n;
      const s1 = pc.s + (len * (i + 1)) / n;
      const [ax, az, fa] = along(s0);
      const [bx, bz, fb] = along(s1);
      const ya = fa + lift;
      const yb = fb + lift;
      // Seen from the road the wall runs from right to left: the piece's start is at its far end.
      const ua = (pc.u1 - (s0 - pc.s) / k) / ATLAS_M;
      const ub = (pc.u1 - (s1 - pc.s) / k) / ATLAS_M;
      const va = 1 - (top + tall) / ATLAS_H;
      const vb = 1 - top / ATLAS_H;
      // Two triangles facing the road (the wall line's left).
      const quad: [number, number, number, number, number][] = [
        [ax, ya, az, ua, va],
        [bx, yb, bz, ub, va],
        [bx, yb + h, bz, ub, vb],
        [ax, ya + h, az, ua, vb],
      ];
      for (const idx of [0, 2, 1, 0, 3, 2]) {
        const q = quad[idx];
        pos.push(q[0], q[1], q[2]);
        uv.push(q[3], q[4]);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const m = new Mesh(
    g,
    new MeshStandardMaterial({
      map: typeof document === 'undefined' ? null : graffitiTexture(),
      transparent: true,
      depthWrite: false,
      roughness: 0.8,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    }),
  );
  m.name = 'vodno graffiti';
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  return m;
}
