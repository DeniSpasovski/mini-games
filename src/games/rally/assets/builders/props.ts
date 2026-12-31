import {
  BoxGeometry,
  BufferAttribute,
  Color,
  CylinderGeometry,
  BufferGeometry,
  IcosahedronGeometry,
  LatheGeometry,
  PlaneGeometry,
  Vector2,
  Vector3,
} from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { Rng } from '../../../../shared/rng';
import { cylindricalUV, merge, paint, planarUV, shade } from '../../engine/geo';
import { getMaterial, STRAW_SIZE } from '../../engine/materials';
import type { AssetBuilder } from '../types';

/** Road-side props. Front of every prop faces +Z. */

const box = (
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: string,
  rng?: Rng,
) => {
  const g = new BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return planarUV(paint(g, color, rng, rng ? 0.04 : 0), 1.3);
};

/**
 * Round straw bale (1.2 m wide, ~1.3 m across) lying on its side: a lathe with rounded rim edges and slightly domed
 * ends that show the rolled layers, on the straw material (a scanned bale side at its real scale).
 */
export const hayBale: AssetBuilder = ({ seed, lod }) => {
  const rng = new Rng(seed);
  const r = rng.range(0.6, 0.7);
  const hw = 0.6;
  const e = 0.09; // rim rounding
  // Profile (radius, axial position) from the centre of one end, over the rim, along the barrel to the other end.
  const prof: [number, number][] = [];
  const rings = lod === 0 ? 3 : 1;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    prof.push([t * (r - e), -hw - 0.02 * (1 - t * t)]);
  }
  const arc = lod === 0 ? 2 : 1;
  for (let i = 1; i <= arc; i++) {
    const a = (i / (arc + 1)) * (Math.PI / 2);
    prof.push([r - e + Math.sin(a) * e, -hw + e - Math.cos(a) * e]);
  }
  const mid = prof.length;
  for (let i = mid - 1; i >= 0; i--) prof.push([prof[i][0], -prof[i][1]]);
  prof.splice(mid, 0, [r, -hw + e], [r, hw - e]);
  const segs = lod === 0 ? 16 : 10;
  const g = new LatheGeometry(
    prof.map(([x, y]) => new Vector2(Math.max(x, 1e-4), y)),
    segs,
  );
  // Straw at its real size: u around the bale, v along the profile (metres / tile size).
  const uv = g.getAttribute('uv');
  let len = 0;
  const along = prof.map((pt, i) => {
    if (i) len += Math.hypot(pt[0] - prof[i - 1][0], pt[1] - prof[i - 1][1]);
    return len;
  });
  for (let i = 0; i < uv.count; i++) {
    const ring = Math.floor(i / prof.length);
    const k = i % prof.length;
    uv.setXY(
      i,
      ((ring / segs) * Math.PI * 2 * r) / STRAW_SIZE[0],
      along[k] / STRAW_SIZE[1],
    );
  }
  g.rotateZ(Math.PI / 2);
  g.translate(0, r, 0);
  const p = paint(g, rng.pick(['#f6d898', '#efcf8c']), rng, 0.05);
  // Rolled layers on the ends (rings of light and dark straw), darker underside.
  shade(p, (x, y, z) => {
    const end = Math.abs(x) > hw - 0.01;
    const rr = Math.hypot(y - r, z) / r;
    const layers = end
      ? 0.9 + 0.1 * Math.cos(Math.PI * Math.round((rr * rings * r) / (r - e)))
      : 1;
    return layers * (0.72 + 0.28 * Math.min(1, y / r));
  });
  return { parts: [{ geometry: p, material: getMaterial('hay') }] };
};

/**
 * Stack of small square straw bales (1.0 x 0.46 x 0.36 m each, long side along X): two side by side, one on top
 * (variant 1 turns the top one a little). Chamfered edges, the straw tile at its real size on every face.
 */
export const hayBaleSquare: AssetBuilder = ({ seed, variant, lod }) => {
  const rng = new Rng(seed);
  const [L, W, H] = [1.0, 0.46, 0.36];
  const bale = (x: number, y: number, z: number, turn: number) => {
    const g =
      lod === 0
        ? chamferBox(L, H, W, 0.018)
        : new BoxGeometry(L, H, W).toNonIndexed();
    g.rotateY(turn);
    g.translate(x, y + H / 2, z);
    const p = paint(g, rng.pick(['#f6d898', '#efcf8c', '#f8deaa']), rng, 0.04);
    // Box-mapped straw: each face projected along its main axis, the tile's long side along the bale.
    const pos = p.getAttribute('position');
    const n = p.getAttribute('normal');
    const uv = p.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      const [ax, ay, az] = [
        Math.abs(n.getX(i)),
        Math.abs(n.getY(i)),
        Math.abs(n.getZ(i)),
      ];
      const [px, py, pz] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      if (ay >= ax && ay >= az)
        uv.setXY(i, px / STRAW_SIZE[0], pz / STRAW_SIZE[1]);
      else if (ax >= az) uv.setXY(i, pz / STRAW_SIZE[0], py / STRAW_SIZE[1]);
      else uv.setXY(i, px / STRAW_SIZE[0], py / STRAW_SIZE[1]);
    }
    return p;
  };
  const parts = [
    bale(0, 0, -W / 2 - 0.01, rng.range(-0.04, 0.04)),
    bale(0.03, 0, W / 2 + 0.01, rng.range(-0.04, 0.04)),
    bale(
      rng.range(-0.06, 0.06),
      H,
      rng.range(-0.05, 0.05),
      variant === 1 ? rng.range(0.15, 0.3) : rng.range(-0.05, 0.05),
    ),
  ];
  const g = merge(parts);
  // Darker underside and inner faces.
  shade(g, (_x, y) => 0.75 + 0.25 * Math.min(1, y / (H * 1.5)));
  return { parts: [{ geometry: g, material: getMaterial('hay') }] };
};

/** Box (w along X, h, d along Z) centred on the origin with its edges cut at 45 degrees by `c`, flat-shaded. */
function chamferBox(
  w: number,
  h: number,
  d: number,
  c: number,
): BufferGeometry {
  const pts: Vector3[] = [];
  const [a, b, e] = [w / 2, h / 2, d / 2];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1])
        pts.push(
          new Vector3(sx * a, sy * (b - c), sz * (e - c)),
          new Vector3(sx * (a - c), sy * b, sz * (e - c)),
          new Vector3(sx * (a - c), sy * (b - c), sz * e),
        );
  return new ConvexGeometry(pts);
}

/**
 * Both faces of a one-sided sheet (the props material is front-side): the sheet + a copy with every triangle's
 * winding (position, colour, uv) reversed, normals recomputed. Non-indexed input.
 */
function twoSided(front: BufferGeometry): BufferGeometry[] {
  front.computeVertexNormals();
  const back = front.clone();
  for (const name of ['position', 'color', 'uv']) {
    const attr = back.getAttribute(name);
    const arr = attr.array as Float32Array;
    const n = attr.itemSize;
    for (let t = 0; t < attr.count; t += 3)
      for (let k = 0; k < n; k++) {
        const s = arr[(t + 1) * n + k];
        arr[(t + 1) * n + k] = arr[(t + 2) * n + k];
        arr[(t + 2) * n + k] = s;
      }
  }
  back.computeVertexNormals();
  return [front, back];
}

/** Colour every triangle of a non-indexed geometry by its centroid (crisp pattern edges on the mesh grid). */
function colourTriangles(
  g: BufferGeometry,
  f: (x: number, y: number) => Color,
): void {
  const p = g.getAttribute('position');
  const col = g.getAttribute('color');
  for (let t = 0; t < p.count; t += 3) {
    const c = f(
      (p.getX(t) + p.getX(t + 1) + p.getX(t + 2)) / 3,
      (p.getY(t) + p.getY(t + 1) + p.getY(t + 2)) / 3,
    );
    for (let k = 0; k < 3; k++) col.setXYZ(t + k, c.r, c.g, c.b);
  }
}

const TAPE_RED = new Color('#d8231b');
const TAPE_WHITE = new Color('#f2f2ee');

/** Thin post, 1.05 m: the tape (`tapeSpan`) ties to its top. */
export const tapePost: AssetBuilder = () => {
  const post = new CylinderGeometry(0.025, 0.03, 1.05, 5, 3);
  post.translate(0, 0.52, 0);
  const pp = paint(post, '#f2f2f2');
  shade(pp, (_x, y) => (Math.floor(y * 4) % 2 ? 1 : 0.25));
  return { parts: [{ geometry: pp, material: getMaterial('props') }] };
};

/**
 * One run of red / white tape from post to post: 1 m long along local X, scaled to the gap (world/tape.ts) and tilted
 * to the slope. Origin at the post tops (0.92 m up); it hangs 11 cm at the middle and turns up to ~50 deg about its
 * length on the way (plastic tape twists between the knots), so the light catches it in bands.
 */
export const tapeSpan: AssetBuilder = ({ lod }) => {
  // 24 stripes (about 20 cm at a 5 m gap; 12 at the far LOD, still reads as striped).
  const n = lod === 0 ? 24 : 12;
  const tape = paint(new PlaneGeometry(1, 0.08, n, 1), '#ffffff');
  colourTriangles(tape, (x) =>
    Math.floor((x + 0.5) * n) % 2 ? TAPE_WHITE : TAPE_RED,
  );
  const tp = tape.getAttribute('position');
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i);
    const u = Math.abs(x) * 2;
    const twist = 0.85 * Math.sin(Math.PI * (x + 0.5)) * Math.cos(5 * x);
    const y = tp.getY(i);
    tp.setXYZ(
      i,
      x,
      y * Math.cos(twist) - 0.11 * (1 - u * u),
      y * Math.sin(twist),
    );
  }
  return {
    parts: [
      { geometry: merge(twoSided(tape)), material: getMaterial('props') },
    ],
  };
};

/** Fan flag colours and patterns (generic, no national or club flags): [pattern, colours]. */
const FLAGS: [
  'check' | 'halves' | 'band' | 'stripe' | 'hoist',
  string,
  string,
][] = [
  ['check', '#f2f2ee', '#1a1a1a'],
  ['stripe', '#f2c018', '#1f55c4'],
  ['hoist', '#ee6a12', '#f2f2ee'],
  ['band', '#d62a22', '#f2f2ee'],
  ['halves', '#1f55c4', '#ee6a12'],
  ['stripe', '#2a9a3a', '#f2c018'],
  ['halves', '#d62a22', '#1a1a1a'],
  ['band', '#f2c018', '#d62a22'],
];

/**
 * Fan flag on a pole stuck in the ground (2.3-2.9 m): a rippled cloth in saturated colours, flying along +X (in the game
 * it turns downwind and flutters: the `fan_flag` material).
 * Variant = design (`FLAGS`). The cloth is two one-sided sheets (opposite windings), the props material is front-side.
 */
export const fanFlag: AssetBuilder = ({ seed, variant, lod }) => {
  const rng = new Rng(seed);
  const [pattern, a, b] = FLAGS[variant % FLAGS.length];
  const H = rng.range(2.3, 2.9);
  const W = 1.15;
  const FH = 0.75;
  const pole = new CylinderGeometry(0.018, 0.024, H, lod === 0 ? 5 : 3);
  pole.translate(0, H / 2, 0);
  const seg = lod === 0 ? 6 : 3;
  const front = paint(new PlaneGeometry(W, FH, seg * 2, seg), '#ffffff');
  const ca = new Color(a);
  const cb = new Color(b);
  const pick = (u: number, v: number): Color => {
    switch (pattern) {
      case 'check':
        return (Math.floor(u * 4) + Math.floor(v * 3)) % 2 ? ca : cb;
      case 'halves':
        return v > 0.5 ? ca : cb;
      case 'band':
        return Math.abs(v - 0.5) < 0.17 ? cb : ca;
      case 'stripe':
        return Math.abs(u - 0.5) < 0.17 ? cb : ca;
      case 'hoist':
        return u < 0.25 ? cb : ca;
    }
  };
  // Colour per triangle (crisp pattern edges on the 12 x 6 / 6 x 3 grid), then ripple: waves grow towards the free
  // end, the tip droops.
  colourTriangles(front, (x, y) => pick(x / W + 0.5, y / FH + 0.5));
  const p = front.getAttribute('position');
  const phase = rng.range(0, Math.PI * 2);
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / W + 0.5;
    p.setXYZ(
      i,
      u * W,
      p.getY(i) + H - FH / 2 - 0.04 - u * u * 0.12,
      Math.sin(u * 7 + phase) * 0.09 * u,
    );
  }
  return {
    parts: [
      { geometry: paint(pole, '#d8d8d4'), material: getMaterial('props') },
      { geometry: merge(twoSided(front)), material: getMaterial('fan_flag') },
    ],
  };
};

/**
 * Flagpole with the flag of North Macedonia (a national flag on a 11 m mast, as on the Sredno Vodno car park): the yellow
 * eight-ray sun on red, 2:1, flying along +X. The cloth carries the printed flag (the `flag_mk` texture, official geometry
 * drawn in `engine/textures.ts`), so it ripples as one surface: a separate sun laid over it tore where the wind shader's
 * ripples out-ran the vertex spacing. It is its own part (the `flag` material): in the game it turns downwind and flutters
 * with the wind the foliage sways in.
 */
export const flagpole: AssetBuilder = ({ lod }) => {
  const H = 11;
  const W = 3.6;
  const FH = W / 2;
  const pole = new CylinderGeometry(0.06, 0.1, H, lod === 0 ? 8 : 4);
  pole.translate(0, H / 2, 0);
  const ball = new IcosahedronGeometry(0.11, 0);
  ball.translate(0, H + 0.1, 0);
  const cloth = paint(
    new PlaneGeometry(W, FH, lod === 0 ? 48 : 16, lod === 0 ? 24 : 8),
    '#ffffff',
  );
  const phase = 0.6;
  const p = cloth.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / W + 0.5;
    p.setXYZ(
      i,
      u * W + 0.06,
      p.getY(i) + H - FH / 2 - 0.2 - u * u * 0.15,
      Math.sin(u * 6 + phase) * 0.14 * u,
    );
  }
  return {
    parts: [
      {
        geometry: merge([paint(pole, '#d8d8d4'), paint(ball, '#c9a227')]),
        material: getMaterial('props'),
      },
      { geometry: merge(twoSided(cloth)), material: getMaterial('flag') },
    ],
  };
};

/** Clip a convex polygon (x, y pairs) to the half-plane `nx * x + ny * y <= c`. */
function clip(
  poly: [number, number][],
  nx: number,
  ny: number,
  c: number,
): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const dp = nx * p[0] + ny * p[1] - c;
    const dq = nx * q[0] + ny * q[1] - c;
    if (dp <= 0) out.push(p);
    if (dp * dq < 0) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

/**
 * A board L x h (m), t thick, centred on x, bottom at y: red / white stripes at 45 degrees on both faces (`w` m apart
 * along the board), white edges. Non-indexed, vertex coloured.
 */
function stripedBoard(
  L: number,
  h: number,
  t: number,
  y: number,
  w: number,
): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const red = new Color('#c8231b');
  const white = new Color('#f1f0ea');
  const rect: [number, number][] = [
    [-L / 2, 0],
    [L / 2, 0],
    [L / 2, h],
    [-L / 2, h],
  ];
  for (let i = -1; (i - 1) * w - h <= L; i++) {
    // Band i: c0 <= x - y + L / 2 <= c0 + w.
    const c0 = i * w;
    let poly = clip(rect, -1, 1, -(c0 - L / 2));
    poly = clip(poly, 1, -1, c0 + w - L / 2);
    if (poly.length < 3) continue;
    const c = i % 2 ? white : red;
    for (const side of [1, -1])
      for (let k = 1; k < poly.length - 1; k++) {
        const tri = side > 0 ? [0, k, k + 1] : [0, k + 1, k];
        for (const j of tri) {
          pos.push(poly[j][0], y + poly[j][1], (side * t) / 2);
          col.push(c.r, c.g, c.b);
        }
      }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute(
    'uv',
    new BufferAttribute(new Float32Array((pos.length / 3) * 2), 2),
  );
  g.computeVertexNormals();
  // Edges: thin white top and bottom, the ends capped.
  return merge([
    g,
    box(L, 0.012, t, 0, y + h - 0.006, 0, '#f1f0ea'),
    box(L, 0.012, t, 0, y + 0.006, 0, '#f1f0ea'),
    box(0.012, h, t, -L / 2 + 0.006, y + h / 2, 0, '#f1f0ea'),
    box(0.012, h, t, L / 2 - 0.006, y + h / 2, 0, '#f1f0ea'),
  ]);
}

/**
 * Police / marshal road-closed barrier: two boards striped red and white at 45 degrees, bolted to galvanised tube legs
 * standing in flat steel feet. 2.2 m long along local X, front (+Z) faces the stage road.
 */
export const roadBarrier: AssetBuilder = ({ lod }) => {
  const L = 2.2;
  const seg = lod === 0 ? 8 : 5;
  const parts: BufferGeometry[] = [
    stripedBoard(L, 0.25, 0.03, 0.75, 0.25),
    stripedBoard(L, 0.2, 0.03, 0.38, 0.25),
  ];
  for (const x of [-L / 2 + 0.18, L / 2 - 0.18]) {
    const leg = new CylinderGeometry(0.024, 0.024, 1.0, seg, 1);
    leg.translate(x, 0.53, -0.04);
    parts.push(cylindricalUV(paint(leg, '#a4a8ac'), 0.3));
    const cap = new CylinderGeometry(0.03, 0.03, 0.02, seg, 1);
    cap.translate(x, 1.04, -0.04);
    parts.push(paint(cap, '#2b2b2b'));
    // Foot: a flat bar across the barrier with a short socket.
    parts.push(box(0.08, 0.035, 0.62, x, 0.018, -0.04, '#3c3f44'));
    parts.push(box(0.07, 0.1, 0.07, x, 0.08, -0.04, '#3c3f44'));
    // Clamps where the boards meet the leg.
    for (const y of [0.875, 0.48])
      parts.push(box(0.07, 0.05, 0.02, x, y, -0.025, '#8d9196'));
  }
  return {
    parts: [{ geometry: merge(parts), material: getMaterial('props') }],
  };
};

/**
 * Road-edge delineator: a white post 1.05 m tall with a rounded-triangle section (apex towards the road, local -X),
 * a top cut sloping down to the road, a black band under it and a reflector set into the band on each sloping face.
 * Placed along the road (scatter.ts `alongRoad`), so the faces look up and down the road.
 */
const POST_PROFILE: [number, number][] = (() => {
  // Corners of the triangle (x across the road, z along it) and their rounding radius.
  const corners: [number, number][] = [
    [-0.07, 0],
    [0.05, 0.055],
    [0.05, -0.055],
  ];
  const r = 0.014;
  const out: [number, number][] = [];
  corners.forEach(([cx, cz], i) => {
    const [px, pz] = corners[(i + 2) % 3];
    const [nx, nz] = corners[(i + 1) % 3];
    // Pull the corner in along both edges and round it with three points.
    const a = Math.atan2(pz - cz, px - cx);
    const b = Math.atan2(nz - cz, nx - cx);
    const pa: [number, number] = [
      cx + Math.cos(a) * r * 1.6,
      cz + Math.sin(a) * r * 1.6,
    ];
    const pb: [number, number] = [
      cx + Math.cos(b) * r * 1.6,
      cz + Math.sin(b) * r * 1.6,
    ];
    const mid: [number, number] = [
      ((pa[0] + pb[0]) / 2) * 0.6 + cx * 0.4,
      ((pa[1] + pb[1]) / 2) * 0.6 + cz * 0.4,
    ];
    out.push(pa, mid, pb);
  });
  return out;
})();

/** A post's reflector: one upright rectangle, or two round ones over each other (Germany's left-hand side). */
interface PostReflector {
  shape: 'bar' | 'dots';
  color: string;
}

/**
 * `front` = the reflector facing traffic with the post on its right, `back` = on its left. `cap` = the white head over
 * the black band (m); 0 = the band runs up over the slanted top.
 */
const delineator =
  (front: PostReflector, back: PostReflector, cap = 0.04): AssetBuilder =>
  () => {
    const top = (x: number) => 1.0 + (x + 0.07) * 0.42; // 1.0 m at the road side, 1.05 m at the back
    // Heights of the ring bands: white shaft, black band, white head.
    const BAND = 0.21;
    const bands: [(x: number) => number, (x: number) => number, string][] = [
      [() => 0, (x) => top(x) - cap - BAND, '#f4f4f0'],
      [(x) => top(x) - cap - BAND, (x) => top(x) - cap, '#151515'],
    ];
    if (cap) bands.push([(x) => top(x) - cap, top, '#f4f4f0']);
    const n = POST_PROFILE.length;
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const normalAt = (i: number): [number, number] => {
      // Smooth normal: average of the two edge normals at a profile point (profile runs clockwise seen from above).
      const [x0, z0] = POST_PROFILE[(i + n - 1) % n];
      const [x1, z1] = POST_PROFILE[i];
      const [x2, z2] = POST_PROFILE[(i + 1) % n];
      const e1 = [z1 - z0, -(x1 - x0)];
      const e2 = [z2 - z1, -(x2 - x1)];
      const l1 = Math.hypot(e1[0], e1[1]) || 1;
      const l2 = Math.hypot(e2[0], e2[1]) || 1;
      const nx = e1[0] / l1 + e2[0] / l2;
      const nz = e1[1] / l1 + e2[1] / l2;
      const l = Math.hypot(nx, nz) || 1;
      return [nx / l, nz / l];
    };
    // Outward sign: the centroid must sit on the inner side of the first edge.
    const [ax, az] = POST_PROFILE[0];
    const [bx, bz] = POST_PROFILE[1];
    const flip = (bz - az) * (0 - ax) - (bx - ax) * (0 - az) > 0 ? -1 : 1;
    for (const [lo, hi, hex] of bands) {
      const c = new Color(hex);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const [x0, z0] = POST_PROFILE[i];
        const [x1, z1] = POST_PROFILE[j];
        const n0 = normalAt(i).map((v) => v * flip);
        const n1 = normalAt(j).map((v) => v * flip);
        const v = [
          [x0, lo(x0), z0, n0],
          [x1, lo(x1), z1, n1],
          [x1, hi(x1), z1, n1],
          [x0, hi(x0), z0, n0],
        ] as [number, number, number, number[]][];
        const quad = flip > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
        for (const k of quad) {
          const [x, y, z, nn] = v[k];
          pos.push(x, y, z);
          nor.push(nn[0], 0, nn[1]);
          col.push(c.r, c.g, c.b);
        }
      }
    }
    // Sloping top cap (fan), facing up.
    const capC = new Color(cap ? '#e8e8e4' : '#1b1b1b');
    for (let i = 1; i < n - 1; i++) {
      const tri = flip > 0 ? [0, i + 1, i] : [0, i, i + 1];
      for (const k of tri) {
        const [x, z] = POST_PROFILE[k];
        pos.push(x, top(x), z);
        nor.push(-0.39, 0.92, 0);
        col.push(capC.r, capC.g, capC.b);
      }
    }
    const post = new BufferGeometry();
    post.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(pos), 3),
    );
    post.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
    post.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
    post.setAttribute(
      'uv',
      new BufferAttribute(new Float32Array((pos.length / 3) * 2), 2),
    );
    planarUV(post, 1.3);
    // Reflectors: set into the black band on the two sloping faces (their own material, so they light up in the car's
    // low beam at night). +Z faces the traffic that has the post on its right (scatter.ts `alongRoad`).
    const reflector = (side: 1 | -1, r: PostReflector) => {
      const [x0, z0] = [-0.07, 0];
      const [x1, z1] = [0.05, 0.055 * side];
      const shapes =
        r.shape === 'bar'
          ? [new BoxGeometry(0.04, 0.13, 0.006)]
          : [0.05, -0.05].map((y) =>
              new CylinderGeometry(0.028, 0.028, 0.006, 14)
                .rotateX(Math.PI / 2)
                .translate(0, y, 0),
            );
      const g = shapes.length > 1 ? merge(shapes) : shapes[0];
      // Face normal of the sloping face, pointing out (away from the post's centre).
      const fx = -(z1 - z0) * side;
      const fz = (x1 - x0) * side;
      const fl = Math.hypot(fx, fz);
      g.rotateY(Math.atan2(fx, fz));
      g.translate(
        (x0 + x1) / 2 + (fx / fl) * 0.001,
        top((x0 + x1) / 2) - cap - BAND / 2,
        (z0 + z1) / 2 + (fz / fl) * 0.001,
      );
      return planarUV(paint(g, r.color), 1.3);
    };
    return {
      parts: [
        { geometry: post, material: getMaterial('props') },
        {
          geometry: merge([reflector(1, front), reflector(-1, back)]),
          material: getMaterial('reflector'),
        },
      ],
    };
  };

const bar = (color: string): PostReflector => ({ shape: 'bar', color });
const REFLECT_WHITE = '#f4f4f0';

export const markerPost = delineator(bar('#ff8a00'), bar('#ff2a00'));
/** North Macedonia: red on the right-hand side of the road, white on the left, the head black. */
export const markerPostMk = delineator(bar('#ff1a10'), bar(REFLECT_WHITE), 0);
/** Germany (Leitpfosten, sign 620): one white bar on the right, two white dots on the left, a white head. */
export const markerPostDe = delineator(
  bar(REFLECT_WHITE),
  { shape: 'dots', color: REFLECT_WHITE },
  0.13,
);
/** United States, an undivided road: a flat flexible white post, a 3 inch white reflective square near its top each way. */
export const markerPostUs: AssetBuilder = () => ({
  parts: [
    {
      geometry: merge([
        box(0.095, 1.05, 0.01, 0, 0.525, 0, '#e9e9e4'),
        // (a dark edge round the sheeting, or white on white does not read)
        box(0.09, 0.1, 0.013, 0, 0.95, 0, '#3a3a3a'),
      ]),
      material: getMaterial('props'),
    },
    {
      geometry: planarUV(
        paint(
          new BoxGeometry(0.076, 0.086, 0.017).translate(0, 0.95, 0),
          REFLECT_WHITE,
        ),
        1.3,
      ),
      material: getMaterial('reflector'),
    },
  ],
});

/**
 * Corner chevron board: a 1.3 x 0.62 m aluminium sign plate with its edge folded back, riveted to two horizontal
 * omega rails that clamp to a pair of galvanised tube posts. Sheeting on the front only (`sheeting`: the European
 * red / white chevrons, or the US yellow large-arrow board); the back is bare metal.
 */
const chevronBoard =
  (sheeting: 'chevron' | 'chevron_us'): AssetBuilder =>
  ({ variant, lod }) => {
    const [W, H, Y] = [1.3, 0.62, 1.3];
    const seg = lod === 0 ? 8 : 5;
    const metal: BufferGeometry[] = [];
    for (const x of [-0.42, 0.42]) {
      const post = new CylinderGeometry(0.03, 0.03, 1.66, seg, 1);
      post.translate(x, 0.83, -0.075);
      metal.push(cylindricalUV(paint(post, '#a7abaf'), 0.3));
      const cap = new CylinderGeometry(0.034, 0.034, 0.03, seg, 1);
      cap.translate(x, 1.67, -0.075);
      metal.push(paint(cap, '#3a3a3a'));
      // U-bolt clamps round the post on each rail.
      for (const y of [Y - 0.2, Y + 0.2])
        metal.push(box(0.085, 0.05, 0.075, x, y, -0.075, '#8e9297'));
    }
    // Omega rails across the back, and the plate's back with its folded rim.
    for (const y of [Y - 0.2, Y + 0.2])
      metal.push(box(W - 0.08, 0.06, 0.03, 0, y, -0.03, '#b9bcbf'));
    metal.push(box(W, H, 0.004, 0, Y, -0.004, '#c4c6c8'));
    for (const [w, h, x, y] of [
      [W, 0.02, 0, Y + H / 2 - 0.01],
      [W, 0.02, 0, Y - H / 2 + 0.01],
      [0.02, H, -W / 2 + 0.01, Y],
      [0.02, H, W / 2 - 0.01, Y],
    ] as const)
      metal.push(box(w, h, 0.018, x, y, -0.011, '#b2b5b8'));
    const front = new PlaneGeometry(W, H);
    if (variant === 1) {
      const uv = front.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    }
    front.translate(0, Y, 0.001);
    return {
      parts: [
        { geometry: merge(metal), material: getMaterial('props') },
        { geometry: front.toNonIndexed(), material: getMaterial(sheeting) },
      ],
    };
  };
export const chevronSign = chevronBoard('chevron');
export const chevronSignUs = chevronBoard('chevron_us');

/**
 * The US freeway curve chevron (one bold chevron, portrait, the freeway size 36 x 48 in: 0.91 x 1.22 m) on one square
 * post, its foot ~1.5 m up so the row reads over a Jersey barrier. Variant 0 points left, 1 points right.
 */
export const chevronSignW18: AssetBuilder = ({ variant, lod }) => {
  const [W, H, Y] = [0.91, 1.22, 2.11];
  const metal: BufferGeometry[] = [];
  metal.push(
    box(
      0.065,
      Y + H / 2 - 0.05,
      0.065,
      0,
      (Y + H / 2 - 0.05) / 2,
      -0.06,
      '#a7abaf',
    ),
  );
  for (const y of [Y - 0.35, Y + 0.35])
    metal.push(box(W - 0.06, 0.05, 0.025, 0, y, -0.025, '#b9bcbf'));
  metal.push(box(W, H, 0.004, 0, Y, -0.004, '#c4c6c8'));
  if (lod === 0)
    for (const [w, h, x, y] of [
      [W, 0.02, 0, Y + H / 2 - 0.01],
      [W, 0.02, 0, Y - H / 2 + 0.01],
      [0.02, H, -W / 2 + 0.01, Y],
      [0.02, H, W / 2 - 0.01, Y],
    ] as const)
      metal.push(box(w, h, 0.018, x, y, -0.011, '#b2b5b8'));
  const front = new PlaneGeometry(W, H);
  if (variant === 1) {
    const uv = front.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
  }
  front.translate(0, Y, 0.001);
  return {
    parts: [
      { geometry: merge(metal), material: getMaterial('props') },
      { geometry: front.toNonIndexed(), material: getMaterial('chevron_w18') },
    ],
  };
};

/**
 * US post-mounted road signs, one per variant, their faces from the `us_signs` atlas (256 px cells, 4 x 2): 0-3 the
 * green EXIT 2-5 sign at a gore nose on two posts (EXIT 2 with the yellow 25 MPH plate under it), 4 SPEED LIMIT 45,
 * 5 the curve-right and 6 the winding-road diamond with the 25 MPH plate, on one post. The gore sign's posts carry a
 * yellow object marker each. Aluminium backs, galvanised
 * square posts; the face toward +Z.
 */
export const usRoadSign: AssetBuilder = ({ variant }) => {
  const v = variant % 7;
  const metal: BufferGeometry[] = [];
  const faces: BufferGeometry[] = [];
  // a face: w x h m centred at (0, y), its texture the px rectangle [u0, v0, uw, vh] of the 1024 x 512 atlas
  const face = (
    w: number,
    h: number,
    y: number,
    cell: [number, number, number, number],
  ) => {
    const g = new PlaneGeometry(w, h);
    const uv = g.getAttribute('uv');
    const [cx, cy, cw, ch] = cell;
    for (let i = 0; i < uv.count; i++)
      uv.setXY(
        i,
        (cx + uv.getX(i) * cw) / 1024,
        1 - (cy + (1 - uv.getY(i)) * ch) / 512,
      );
    g.translate(0, y, 0.012);
    faces.push(g);
    metal.push(box(w * 0.98, h * 0.98, 0.006, 0, y, 0.006, '#c4c6c8'));
  };
  const post = (x: number, top: number) =>
    metal.push(box(0.065, top, 0.065, x, top / 2, -0.04, '#a7abaf'));
  if (v < 4) {
    face(1.4, 1.12, 2.3, [v * 256, 0, 256, 205]);
    for (const x of [-0.45, 0.45]) {
      post(x, 2.8);
      // a yellow object marker (OM diamond) on each post at the gore (drive videos 1:46, 3:25)
      const om = new BoxGeometry(0.22, 0.22, 0.012);
      om.rotateZ(Math.PI / 4);
      om.translate(x, 0.8, 0.0);
      metal.push(planarUV(paint(om, '#e9b512'), 1.3));
    }
    if (v === 0) face(0.55, 0.55, 1.4, [768, 256, 256, 256]);
  } else if (v === 4) {
    face(0.62, 0.78, 1.9, [0, 256, 205, 256]);
    post(0, 2.25);
  } else {
    // (the diamond's cell is drawn edge to edge: the sign's square turned 45 degrees, 0.9 m a side)
    face(1.27, 1.27, 2.15, [(v - 4) * 256, 256, 256, 256]);
    face(0.5, 0.5, 1.2, [768, 256, 256, 256]);
    post(0, 2.6);
  }
  return {
    parts: [
      { geometry: merge(metal), material: getMaterial('props') },
      {
        geometry: merge(faces.map((g) => g.toNonIndexed())),
        material: getMaterial('us_signs'),
      },
    ],
  };
};

/**
 * Small forest-road signs (no wording, plain colours). Plates nailed to a trunk (variants 0-3: the plate's back at the
 * origin plane z = 0, its centre 1.7 m up, front +Z; place it against a tree): 0 small yellow square, 1 blue square,
 * 2 green upright plate, 3 pale yellow-white square. On their own posts (4-7): 4 whitish plate on a short brown wooden
 * post, 5 round blue marker on a white stake, 6 narrow upright white sign on a post with a thin metal post beside it,
 * 7 dark wooden post with a small dark green plate.
 */
export const forestSign: AssetBuilder = ({ variant, seed }) => {
  const v = variant % 8;
  const rng = new Rng(seed);
  const parts: BufferGeometry[] = [];
  const plate = (w: number, h: number, y: number, z: number, color: string) => {
    parts.push(box(w, h, 0.008, 0, y, z + 0.004, color, rng));
    // two nail heads
    for (const dy of [h / 2 - 0.025, -h / 2 + 0.025])
      parts.push(box(0.008, 0.008, 0.004, 0, y + dy, z + 0.01, '#6d6a66'));
  };
  const wood = (w: number, top: number, x = 0) =>
    parts.push(box(w, top, w, x, top / 2, 0, '#5b4632', rng));
  if (v === 0) plate(0.13, 0.13, 1.7, 0, '#e8c21e');
  else if (v === 1) plate(0.15, 0.15, 1.7, 0, '#2a63b8');
  else if (v === 2) plate(0.17, 0.24, 1.7, 0, '#2f7a3e');
  else if (v === 3) plate(0.2, 0.2, 1.7, 0, '#efe9c4');
  else if (v === 4) {
    wood(0.08, 0.95);
    plate(0.32, 0.24, 0.8, 0.04, '#e9e7df');
  } else if (v === 5) {
    parts.push(box(0.04, 1.0, 0.025, 0, 0.5, 0, '#efefea', rng));
    const disc = new CylinderGeometry(0.06, 0.06, 0.008, 14);
    disc.rotateX(Math.PI / 2);
    disc.translate(0, 0.9, 0.018);
    parts.push(planarUV(paint(disc, '#1f5fc4'), 1.3));
  } else if (v === 6) {
    parts.push(box(0.05, 1.9, 0.05, 0, 0.95, -0.03, '#a7abaf'));
    parts.push(box(0.022, 1.3, 0.022, 0.32, 0.65, 0, '#9a9ea2'));
    plate(0.22, 0.62, 1.45, 0, '#f1f1ec');
  } else {
    wood(0.12, 1.75);
    plate(0.42, 0.24, 1.5, 0.06, '#2c5a3a');
  }
  return {
    parts: [{ geometry: merge(parts), material: getMaterial('props') }],
  };
};

/**
 * Village street lamp: a tapered galvanised pole on a base flange (service door at knee height), an arm bent out over
 * the road (+Z = road side) and a flat LED head with its lens underneath.
 */
export const streetLamp: AssetBuilder = ({ seed, lod }) => {
  const rng = new Rng(seed);
  const H = rng.range(7.5, 8.5);
  const ZINC = '#a9aeb2';
  const HEAD = '#70767b';
  const near = lod === 0;
  const parts: BufferGeometry[] = [];
  const pole = new CylinderGeometry(0.05, 0.1, H, near ? 8 : 5);
  pole.translate(0, H / 2, 0);
  parts.push(cylindricalUV(paint(pole, ZINC, rng, 0.03), 0.5, 2));
  // The arm: straight pieces along a bend from the pole top to the head (one piece far off).
  const bend: [number, number][] = near
    ? [
        [H - 0.06, 0],
        [H + 0.14, 0.2],
        [H + 0.23, 0.55],
        [H + 0.25, 1.1],
      ]
    : [
        [H - 0.06, 0],
        [H + 0.25, 1.1],
      ];
  for (let i = 1; i < bend.length; i++) {
    const [y0, z0] = bend[i - 1];
    const [y1, z1] = bend[i];
    const piece = new CylinderGeometry(
      0.04,
      0.045,
      Math.hypot(y1 - y0, z1 - z0) + 0.04,
      6,
    );
    piece.rotateX(Math.atan2(z1 - z0, y1 - y0));
    piece.translate(0, (y0 + y1) / 2, (z0 + z1) / 2);
    parts.push(paint(piece, ZINC));
  }
  parts.push(box(0.3, 0.08, 0.66, 0, H + 0.24, 1.42, HEAD));
  if (near) {
    const flange = new CylinderGeometry(0.17, 0.17, 0.03, 8);
    flange.translate(0, 0.015, 0);
    parts.push(paint(flange, ZINC));
    parts.push(
      box(0.09, 0.3, 0.02, 0, 0.75, 0.095, '#959a9e'),
      box(0.16, 0.1, 0.24, 0, H + 0.25, 1.0, HEAD),
      box(0.22, 0.03, 0.4, 0, H + 0.295, 1.46, HEAD),
    );
  }
  // The lens glows at night (its own material, also on the far LOD: a village's lamps show from afar).
  const lens = box(0.24, 0.03, 0.5, 0, H + 0.19, 1.44, '#ffdc9a');
  return {
    parts: [
      { geometry: merge(parts), material: getMaterial('props') },
      { geometry: lens, material: getMaterial('lamp_lens') },
    ],
  };
};

/**
 * Highway cobra-head lamp: a tall tapered galvanised mast on a flange, a long arm rising out over the lanes (+Z = road
 * side) and the cobra head - a long rounded housing with its lens underneath (the parkway drive videos: ~10 m masts,
 * ~3 m arms over the right lane).
 */
export const cobraLamp: AssetBuilder = ({ seed, lod }) => {
  const rng = new Rng(seed);
  const H = rng.range(9.4, 10.2);
  const REACH = rng.range(2.9, 3.4);
  const ZINC = '#a2a7aa';
  const HEAD = '#8a8f92';
  const near = lod === 0;
  const parts: BufferGeometry[] = [];
  const pole = new CylinderGeometry(0.07, 0.15, H, near ? 10 : 6);
  pole.translate(0, H / 2, 0);
  parts.push(cylindricalUV(paint(pole, ZINC, rng, 0.03), 0.5, 2));
  // the arm: out from the mast near its top, a gentle rise to the head
  const bend: [number, number][] = near
    ? [
        [H - 0.35, 0],
        [H - 0.05, 0.5],
        [H + 0.2, 1.4],
        [H + 0.32, REACH],
      ]
    : [
        [H - 0.35, 0],
        [H + 0.32, REACH],
      ];
  for (let i = 1; i < bend.length; i++) {
    const [y0, z0] = bend[i - 1];
    const [y1, z1] = bend[i];
    const piece = new CylinderGeometry(
      0.045,
      0.055,
      Math.hypot(y1 - y0, z1 - z0) + 0.04,
      6,
    );
    piece.rotateX(Math.atan2(z1 - z0, y1 - y0));
    piece.translate(0, (y0 + y1) / 2, (z0 + z1) / 2);
    parts.push(paint(piece, ZINC));
  }
  // the cobra head: a long low housing, a little nose-down, past the arm end
  const head = new BoxGeometry(0.34, 0.16, 0.8);
  head.rotateX(0.06);
  head.translate(0, H + 0.3, REACH + 0.36);
  parts.push(paint(head, HEAD));
  if (near) {
    const top = new BoxGeometry(0.24, 0.06, 0.6);
    top.rotateX(0.06);
    top.translate(0, H + 0.4, REACH + 0.33);
    parts.push(paint(top, HEAD));
    const flange = new CylinderGeometry(0.24, 0.24, 0.04, 8);
    flange.translate(0, 0.02, 0);
    parts.push(paint(flange, ZINC));
    parts.push(box(0.1, 0.34, 0.02, 0, 0.8, 0.14, '#959a9e'));
  }
  const lens = box(0.26, 0.04, 0.56, 0, H + 0.2, REACH + 0.4, '#ffd690');
  return {
    parts: [
      { geometry: merge(parts), material: getMaterial('props') },
      { geometry: lens, material: getMaterial('lamp_lens') },
    ],
  };
};

/**
 * Median highway lamp: a tall galvanised mast standing on the median barrier with two arms, one out over each
 * carriageway (+Z and -Z), each with a flat LED head (the drive videos past the Queens Blvd tunnel: ~12 m twin-arm masts).
 */
export const twinLamp: AssetBuilder = ({ seed, lod }) => {
  const rng = new Rng(seed);
  const H = rng.range(11.6, 12.4);
  const REACH = rng.range(2.6, 3.0);
  const ZINC = '#a2a7aa';
  const HEAD = '#8a8f92';
  const near = lod === 0;
  const parts: BufferGeometry[] = [];
  const pole = new CylinderGeometry(0.08, 0.17, H, near ? 10 : 6);
  pole.translate(0, H / 2, 0);
  parts.push(cylindricalUV(paint(pole, ZINC, rng, 0.03), 0.5, 2));
  const lenses: BufferGeometry[] = [];
  for (const sg of [1, -1]) {
    const bend: [number, number][] = near
      ? [
          [H - 0.3, 0],
          [H, 0.45 * sg],
          [H + 0.18, 1.3 * sg],
          [H + 0.26, REACH * sg],
        ]
      : [
          [H - 0.3, 0],
          [H + 0.26, REACH * sg],
        ];
    for (let i = 1; i < bend.length; i++) {
      const [y0, z0] = bend[i - 1];
      const [y1, z1] = bend[i];
      const piece = new CylinderGeometry(
        0.045,
        0.055,
        Math.hypot(y1 - y0, z1 - z0) + 0.04,
        6,
      );
      piece.rotateX(Math.atan2(z1 - z0, y1 - y0));
      piece.translate(0, (y0 + y1) / 2, (z0 + z1) / 2);
      parts.push(paint(piece, ZINC));
    }
    const head = new BoxGeometry(0.36, 0.12, 0.72);
    head.translate(0, H + 0.26, (REACH + 0.32) * sg);
    parts.push(paint(head, HEAD));
    lenses.push(
      box(0.28, 0.03, 0.56, 0, H + 0.19, (REACH + 0.34) * sg, '#ffd690'),
    );
  }
  if (near) {
    const flange = new CylinderGeometry(0.26, 0.26, 0.05, 8);
    flange.translate(0, 0.025, 0);
    parts.push(paint(flange, ZINC));
  }
  return {
    parts: [
      { geometry: merge(parts), material: getMaterial('props') },
      { geometry: merge(lenses), material: getMaterial('lamp_lens') },
    ],
  };
};

/**
 * City traffic signal: a grey pole with a mast arm over the road (+Z), two three-lamp heads facing +X (the traffic coming
 * from +X sees them) - one on the arm, one on the pole - and a pedestrian head. Generic, no signs.
 */
export const trafficSignal: AssetBuilder = ({ lod }) => {
  const grey = '#7d8286';
  const parts: BufferGeometry[] = [];
  const pole = new CylinderGeometry(0.09, 0.12, 6, lod === 0 ? 10 : 6);
  pole.translate(0, 3, 0);
  parts.push(cylindricalUV(paint(pole, grey), 0.5, 2));
  const arm = new CylinderGeometry(0.06, 0.08, 5, 6);
  arm.rotateX(Math.PI / 2);
  arm.translate(0, 5.6, 2.5);
  parts.push(paint(arm, grey));
  const head = (z: number, y: number) => {
    parts.push(box(0.36, 1.05, 0.36, 0.1, y, z, '#2c3e34'));
    if (lod === 0)
      for (const [dy, c] of [
        [0.33, '#b03024'],
        [0, '#b88a20'],
        [-0.33, '#2f8a4a'],
      ] as const)
        parts.push(box(0.04, 0.22, 0.22, 0.3, y + dy, z, c));
  };
  head(4.4, 5.1);
  head(0, 3.3);
  // Pedestrian head on the pole, facing the crosswalk (+Z side).
  parts.push(box(0.32, 0.5, 0.3, 0, 2.6, 0.3, '#2c3e34'));
  return {
    parts: [{ geometry: merge(parts), material: getMaterial('props') }],
  };
};

/**
 * Street tree pit: a 1.3 m square of dark soil with a low granite edging, centred on the tree (lies flat on the
 * sidewalk, y = 0 = the sidewalk top). The sides run along X / Z (turned with the street).
 */
export const treePit: AssetBuilder = ({ seed }) => {
  const rng = new Rng(seed);
  const s = 1.3;
  const e = 0.1;
  const parts: BufferGeometry[] = [
    box(s - 2 * e, 0.02, s - 2 * e, 0, 0.0, 0, '#3b2f24', rng),
    box(s, 0.05, e, 0, 0.015, (s - e) / 2, '#9a9893'),
    box(s, 0.05, e, 0, 0.015, -(s - e) / 2, '#9a9893'),
    box(e, 0.05, s - 2 * e, (s - e) / 2, 0.015, 0, '#9a9893'),
    box(e, 0.05, s - 2 * e, -(s - e) / 2, 0.015, 0, '#9a9893'),
  ];
  return {
    parts: [{ geometry: merge(parts), material: getMaterial('props') }],
  };
};
/** Maps a plane's UVs into the quarter of the texture that starts at `v0`. */
function quarterUv(g: BufferGeometry, v0: number): void {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + uv.getY(i) * 0.25);
}

/** Village name board on two posts (front faces +Z), variant 0 Ajvatovci, 1 Ginovci; the back plate has the red slash. */
export const villageSign: AssetBuilder = ({ variant }) => {
  const posts = merge([
    box(0.08, 2.4, 0.08, -0.9, 1.2, 0, '#8d9096'),
    box(0.08, 2.4, 0.08, 0.9, 1.2, 0, '#8d9096'),
  ]);
  // Board: 2.1 x 0.79 m, two plates. The front shows the name; the back (seen when leaving)
  // shows it struck through with a red slash. The texture holds each village's front over its back.
  const board = new PlaneGeometry(2.1, 0.79).translate(0, 2.0, 0.05);
  const back = new PlaneGeometry(2.1, 0.79)
    .rotateY(Math.PI)
    .translate(0, 2.0, -0.05);
  const top = 1 - 0.5 * (variant % 2);
  quarterUv(board, top - 0.25);
  quarterUv(back, top - 0.5);
  const bg = merge([paint(board, '#ffffff'), paint(back, '#ffffff')]);
  return {
    parts: [
      { geometry: posts, material: getMaterial('props') },
      { geometry: bg, material: getMaterial('village_sign') },
    ],
  };
};

/** Triangles (non-indexed: position, colour, uv) from quads of corner points [x, y, z] and a colour per quad. */
function quadMesh(
  quads: { p: [number, number, number][]; c: Color }[],
  uvScale = 0.5,
): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  for (const { p, c } of quads)
    for (const i of p.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) {
      pos.push(...p[i]);
      col.push(c.r, c.g, c.b);
      uv.push((p[i][0] + p[i][2]) * uvScale, p[i][1] * uvScale);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.computeVertexNormals();
  return g;
}

/**
 * Plastic greenhouse tunnel of the village gardens (front faces +Z, long axis along X): milky film over round steel
 * hoops every 2 m, sagging a little between them, buried in a soil bank along both sides, a film end with a door frame
 * at each end. 6 m wide, 2.8 m high; variant 0 is 18 m long, 1 is 12 m. The film greens with age (by seed).
 */
export const greenhouseTunnel: AssetBuilder = ({ seed, variant, lod }) => {
  const rng = new Rng(seed);
  const L = variant === 1 ? 12 : 18;
  const W = 6;
  const H = 2.8;
  const film = new Color('#d2d9ce').lerp(
    new Color('#a7baa2'),
    rng.range(0, 0.6),
  );
  const hoop = new Color('#7d877f');
  const segs = lod === 0 ? 12 : 6;
  // Arch point at angle t (0 = +Z foot, PI = -Z foot): a slightly flattened half ellipse.
  const arch = (t: number, sag: number): [number, number] => [
    (W / 2) * Math.cos(t) * (1 - sag * 0.6),
    H * Math.pow(Math.sin(t), 0.85) * (1 - sag),
  ];
  // Stations along X: hoop bands (dark, narrow) and the sagging film between them.
  const stations: { x: number; sag: number; band: boolean }[] = [];
  const bays = Math.round(L / 2);
  for (let i = 0; i <= bays; i++) {
    const x = -L / 2 + (i * L) / bays;
    if (lod === 0) {
      stations.push({ x: x - 0.04, sag: 0, band: true });
      stations.push({ x: x + 0.04, sag: 0, band: false });
      if (i < bays)
        stations.push({ x: x + L / bays / 2, sag: 0.025, band: false });
    } else stations.push({ x, sag: 0, band: false });
  }
  if (lod === 0) stations.splice(0, 1);
  stations.pop();
  stations.push({ x: L / 2, sag: 0, band: false });
  const quads: { p: [number, number, number][]; c: Color }[] = [];
  // Old film: each bay a touch lighter or greener, mud splashed up the foot (y < 0.7 m).
  const mud = new Color('#9b8a6e');
  for (let s = 0; s + 1 < stations.length; s++) {
    const a = stations[s];
    const b = stations[s + 1];
    const bay = film.clone().multiplyScalar(rng.range(0.93, 1.03));
    for (let k = 0; k < segs; k++) {
      const yMid = Math.min(
        arch((k / segs) * Math.PI, 0)[1],
        arch(((k + 1) / segs) * Math.PI, 0)[1],
      );
      const c = a.band
        ? hoop
        : yMid < 0.7
          ? bay.clone().lerp(mud, 0.35 * (1 - yMid / 0.7))
          : bay;
      const t0 = (k / segs) * Math.PI;
      const t1 = ((k + 1) / segs) * Math.PI;
      const [za0, ya0] = arch(t0, a.sag);
      const [za1, ya1] = arch(t1, a.sag);
      const [zb0, yb0] = arch(t0, b.sag);
      const [zb1, yb1] = arch(t1, b.sag);
      quads.push({
        p: [
          [a.x, ya0, za0],
          [b.x, yb0, zb0],
          [b.x, yb1, zb1],
          [a.x, ya1, za1],
        ],
        c,
      });
    }
  }
  // The film ends: a fan over the end arch, a little darker (dust), a door frame on both.
  const endFilm = film.clone().multiplyScalar(0.92);
  for (const x of [-L / 2, L / 2])
    for (let k = 0; k < segs; k++) {
      const [z0, y0] = arch((k / segs) * Math.PI, 0);
      const [z1, y1] = arch(((k + 1) / segs) * Math.PI, 0);
      quads.push({
        p:
          x > 0
            ? [
                [x, 0, 0],
                [x, y0, z0],
                [x, y1, z1],
              ]
            : [
                [x, 0, 0],
                [x, y1, z1],
                [x, y0, z0],
              ],
        c: endFilm,
      });
    }
  const parts = twoSided(quadMesh(quads));
  if (lod === 0) {
    // Door frames (1.2 x 2 m, galvanised) a hand off the end film, the soil banks over the film's foot.
    for (const x of [-L / 2 - 0.03, L / 2 + 0.03]) {
      parts.push(box(0.05, 2, 0.06, x, 1, -0.6, '#8d9296'));
      parts.push(box(0.05, 2, 0.06, x, 1, 0.6, '#8d9296'));
      parts.push(box(0.05, 0.06, 1.26, x, 2, 0, '#8d9296'));
    }
    for (const z of [-W / 2, W / 2])
      parts.push(box(L + 0.3, 0.22, 0.5, 0, 0.06, z, '#6e5a44', rng));
  }
  return {
    parts: [{ geometry: merge(parts), material: getMaterial('props') }],
  };
};

/**
 * Garden swimming pool (front faces +Z, long axis along X): 4 x 8 m of water in a 0.35 m stone coping, set a hand
 * above the yard (the yard's own paving is not modelled). Variant 1 is 3.5 x 6 m.
 */
export const swimmingPool: AssetBuilder = ({ variant, lod }) => {
  const [L, W] = variant === 1 ? [6, 3.5] : [8, 4];
  const c = 0.35;
  const parts: BufferGeometry[] = [
    box(L + 2 * c, 0.16, c, 0, 0.08, -(W + c) / 2, '#e8e4da'),
    box(L + 2 * c, 0.16, c, 0, 0.08, (W + c) / 2, '#e8e4da'),
    box(c, 0.16, W, -(L + c) / 2, 0.08, 0, '#e8e4da'),
    box(c, 0.16, W, (L + c) / 2, 0.08, 0, '#e8e4da'),
    box(L, 0.1, W, 0, 0.05, 0, '#24809f'),
  ];
  if (lod === 0)
    parts.push(box(L * 0.92, 0.02, W * 0.86, 0, 0.105, 0, '#3593b5'));
  return {
    parts: [{ geometry: merge(parts), material: getMaterial('props') }],
  };
};
