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
import { weatheredConcrete } from '../../../world/culvert-mesh';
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
 * concrete in panels, close behind the road's edge, covered in graffiti (graffiti-art.ts). Its face line runs 0.8 m past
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

/** Concrete texture repeat (m): the culverts' and bridges' cast-concrete scan. */
const CONC_TS = 4;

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
  { row: 1, u0: 0.3, u1: 5.8, s: 18, y: 0.8 },
  { row: 3, u0: 6.0, u1: 11.9, s: 24, y: 0.4, k: 0.6 },
  { row: 2, u0: 0.6, u1: 11.4, s: 28, y: 0.6 },
  { row: 4, u0: 0.05, u1: 11.95, s: 43.2, y: 0.2, k: 0.82 },
  { row: 3, u0: 0.4, u1: 5.6, s: 56, y: 0.5 },
  { row: 5, u0: 1.0, u1: 5.0, s: 62.4, y: 0.6, k: 1.15 },
  { row: 3, u0: 6.0, u1: 11.9, s: 68, y: 0.9 },
  { row: 1, u0: 6.1, u1: 11.9, s: 74.6, y: 0.7 },
  { row: 3, u0: 6.0, u1: 11.9, s: 80.6, y: 1.5, k: 0.55 },
  { row: 1, u0: 0.3, u1: 5.8, s: 83.8, y: 0.5, k: 0.45 },
];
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
export function graffitiMesh(ground: (x: number, z: number) => number): Mesh {
  const p = pts();
  const cum = [0];
  for (let i = 1; i < p.length; i++)
    cum.push(
      cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]),
    );
  /** The face point `s` m along (pushed 2 cm towards the road). */
  const along = (s: number): [number, number] => {
    let i = 0;
    while (i + 2 < p.length && cum[i + 1] < s) i++;
    const t = (s - cum[i]) / (cum[i + 1] - cum[i]);
    const [nx, nz] = awayAt(p, i);
    return [
      p[i][0] + (p[i + 1][0] - p[i][0]) * t - nx * 0.02,
      p[i][1] + (p[i + 1][1] - p[i][1]) * t - nz * 0.02,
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
    const n = Math.ceil(len / 1);
    for (let i = 0; i < n; i++) {
      const s0 = pc.s + (len * i) / n;
      const s1 = pc.s + (len * (i + 1)) / n;
      const [ax, az] = along(s0);
      const [bx, bz] = along(s1);
      const ya = ground(ax, az) + pc.y;
      const yb = ground(bx, bz) + pc.y;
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
