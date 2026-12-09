import { ShapeUtils, Vector2 } from 'three';
import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import type { World } from '../../../world/world';
import { cylinderCollider, placeAt, type Local, type V3 } from './common';
import { inPolygon, type Area, type Site } from './sites';

/**
 * The big hairpin's channelised junction (~2 000 m; the owner's photos and the aerial view): the outer lane round the
 * stage road's exit leg (the network's lanes, network-patches.json) parts from it at painted chevrons, then runs behind
 * a long curved island of grey concrete pavers in a white kerb, which widens to the junction with the closed side road;
 * there a kerbed triangle island with a yellow-black bollard and a blue keep-right sign on its tip, a keep-right sign
 * on the paver island's end and a give-way sign at the side road's corner.
 * World metres; the outlines are the gaps between the lanes' pavements (laid out from the network's geometry).
 */

// prettier-ignore
/** The brick-paved island between the stage road and the outer lane (world x, z outline). */
export const BRICK_ISLAND: number[] = [2071.44, -109.5, 2075.42, -107.94, 2079.17, -106.29, 2082.84, -104.38, 2084.62, -103.28, 2087.99, -100.89, 2091.19, -98.38, 2094.3, -95.74, 2097.28, -92.92, 2100.09, -89.88, 2102.6, -86.57, 2108.14, -78.16, 2113.26, -69.7, 2120.12, -60.08, 2121.31, -58.68, 2122.62, -57.39, 2125.53, -55.12, 2128.77, -53.38, 2132.24, -52.1, 2134.04, -51.65, 2137.71, -51.12, 2141.4, -51.12, 2145.12, -51.71, 2147.96, -52.32, 2148.57, -52.7, 2149.27, -52.71, 2156.4, -56.01, 2158.15, -57.59, 2158.45, -58.2, 2158.45, -59.59, 2157.76, -60.68, 2150.76, -65.05, 2150.57, -64.95, 2149.54, -63.36, 2148.0, -61.59, 2146.28, -60.0, 2144.42, -58.59, 2142.38, -57.4, 2140.08, -56.47, 2137.71, -55.9, 2135.31, -55.68, 2132.81, -55.82, 2130.4, -56.37, 2128.17, -57.2, 2126.07, -58.29, 2124.14, -59.6, 2120.86, -62.51, 2119.38, -64.06, 2116.63, -67.26, 2114.12, -70.74, 2108.94, -79.33, 2103.51, -87.54, 2101.23, -90.53, 2100.0, -91.95, 2095.96, -95.99, 2093.05, -98.53, 2088.48, -102.15, 2085.37, -104.34, 2082.16, -106.24, 2076.99, -108.7, 2071.97, -110.63, 2071.69, -110.52, 2071.42, -109.71];
/** The painted chevron area where the outer lane splits off (world x, z outline) and its bars (x0, z0, x1, z1). */
export const CHEVRON_AREA: number[] = [
  2016.51, -120.42, 2019.5, -117.79, 2020.88, -116.95, 2022.29, -116.57,
  2025.98, -116.8, 2036.04, -117.03, 2040.16, -116.91, 2042.24, -116.69,
  2050.22, -115.21, 2058.06, -113.38, 2063.9, -111.74, 2071.15, -109.38,
  2071.66, -110.9, 2064.2, -113.16, 2060.45, -114.02, 2056.61, -114.72, 2034.83,
  -117.87, 2024.91, -119.77, 2021.25, -120.61,
];
export const CHEVRON_BARS: number[][] = [
  [2071.38, -110.44, 2071.0, -110.98],
  [2070.05, -109.86, 2068.78, -111.65],
  [2067.79, -110.6, 2066.56, -112.32],
  [2065.52, -111.34, 2064.34, -112.99],
  [2063.29, -112.04, 2062.25, -113.48],
  [2061.11, -112.65, 2060.18, -113.95],
  [2058.94, -113.26, 2058.19, -114.31],
  [2056.82, -113.79, 2056.2, -114.66],
  [2054.73, -114.28, 2054.26, -114.94],
  [2052.65, -114.77, 2052.32, -115.22],
  [2050.56, -115.25, 2050.39, -115.5],
  [2037.06, -117.12, 2036.82, -117.46],
  [2035.31, -117.13, 2034.88, -117.74],
  [2033.6, -117.09, 2032.87, -118.12],
  [2031.89, -117.06, 2030.85, -118.51],
  [2030.18, -117.02, 2028.84, -118.89],
  [2028.47, -116.98, 2026.83, -119.28],
  [2026.76, -116.94, 2024.81, -119.67],
  [2025.08, -116.86, 2022.73, -120.15],
  [2023.41, -116.76, 2020.76, -120.47],
  [2021.59, -116.88, 2019.07, -120.4],
  [2018.39, -118.93, 2017.38, -120.33],
];
/** The triangle island at the side road's mouth (world x, z outline): its tip with the bollard faces the outer lane. */
export const TRIANGLE: number[] = [
  2158.75, -48.01, 2161.18, -45.88, 2161.6, -45.66, 2161.85, -45.77, 2162.36,
  -47.55, 2162.14, -48.85, 2160.9, -52.12, 2159.66, -53.04, 2159.21, -53.03,
  2157.05, -51.78, 2155.86, -51.25, 2155.46, -50.64, 2155.53, -50.44, 2156.95,
  -49.02, 2158.16, -48.22,
];

/** Kerb height of the islands over the asphalt (m) and the kerb's top band (m). */
const KERB = 0.15;
const KERB_W = 0.16;
const PAVERS = '#b8b4ab';
const KERB_COLOR = '#d9d6cf';
const PAINT = '#f2f2ec';
const SIGN_BLUE = '#1d4fa3';
const POLE = '#9ba1a5';

const ring = (pts: number[]): [number, number][] => {
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length; i += 2) out.push([pts[i], pts[i + 1]]);
  return out;
};
const ISLANDS = [ring(BRICK_ISLAND), ring(TRIANGLE)];
const CHEVRONS = ring(CHEVRON_AREA);

/** The bollard on the triangle's tip (its point nearest the outer lane's end, 0.7 m in) and the way it faces. */
const BOLLARD = (() => {
  const t = ISLANDS[1];
  const cx = t.reduce((s, p) => s + p[0], 0) / t.length;
  const cz = t.reduce((s, p) => s + p[1], 0) / t.length;
  // (the outer lane comes from the west: its tip is the westmost point)
  const tip = t.reduce((a, p) => (p[0] < a[0] ? p : a));
  const dx = cx - tip[0];
  const dz = cz - tip[1];
  const l = Math.hypot(dx, dz) || 1;
  return {
    x: tip[0] + (dx / l) * 0.7,
    z: tip[1] + (dz / l) * 0.7,
    yaw: Math.atan2(-dx, -dz),
  };
})();
/** The keep-right sign on the paver island's end (its easternmost point, 0.6 m in), facing the outer lane's traffic. */
const ISLAND_SIGN = (() => {
  const t = ISLANDS[0];
  const tip = t.reduce((a, p) => (p[0] > a[0] ? p : a));
  return { x: tip[0] - 0.9, z: tip[1] + 0.1, yaw: Math.atan2(-1, 0) };
})();
/** The give-way sign on the side road's corner, facing traffic coming down it to the junction. */
const GIVE_WAY = { x: 2170.2, z: -52.5, yaw: Math.atan2(0.2, 1) };

export const HAIRPIN_ISLAND_AREAS: Area[] = [
  ...ISLANDS.map((poly) => ({ site: { x: 0, z: 0, yaw: 0 }, poly })),
];

const inIsland = (x: number, z: number): boolean =>
  ISLANDS.some((p) => inPolygon(p, x, z));

/** The raised paving the car drives on (NaN off the islands). */
export function hairpinGround(
  ground: TerrainSampler,
): (x: number, z: number) => number {
  return (x, z) => (inIsland(x, z) ? ground.height(x, z) + KERB : NaN);
}

export const hairpinSurface = (x: number, z: number) =>
  inIsland(x, z) ? ('concrete' as const) : undefined;

export function hairpinColliders(ground: TerrainSampler): StaticCollider[] {
  return [BOLLARD, ISLAND_SIGN, GIVE_WAY].map((p, i) =>
    cylinderCollider(
      { x: 0, z: 0, yaw: 0 },
      p.x,
      p.z,
      ground.height(p.x, p.z) - 0.3,
      i === 0 ? 0.16 : 0.05,
      i === 0 ? 1.5 : 2.6,
    ),
  );
}

/** The paved surface's height at (x, z): the network's paving where it lies, else the ground. */
function paveHeight(world: World, ground: (x: number, z: number) => number) {
  const f = world.gen.netField;
  return (x: number, z: number): number => {
    const top = f?.top(x, z)?.h;
    return Math.max(ground(x, z), top ?? -Infinity);
  };
}

export function buildHairpinIslands(
  at: (site: Site, tile: string) => Local,
  ground: (x: number, z: number) => number,
  world: World,
): void {
  const o: Site = { x: 2120, z: -80, yaw: 0 };
  const l = at(o, 'hairpin-islands');
  const py = paveHeight(world, ground);
  const y = (x: number, z: number) => py(x, z) - l.baseY;
  const L = (x: number, z: number, h: number): V3 => [
    x - o.x,
    y(x, z) + h,
    z - o.z,
  ];
  const up: V3 = [0, 1, 0];
  for (const poly of ISLANDS) island(l, poly, L, up);
  chevrons(l, L, up);
  // the bollard: a yellow-black striped post with the keep-right disc on top
  {
    const b = BOLLARD;
    const m = placeAt(b.x - o.x, y(b.x, b.z) + KERB, b.z - o.z, b.yaw);
    for (let k = 0; k < 6; k++)
      l.box(
        'paint',
        [-0.13, k * 0.17, -0.13],
        [0.13, (k + 1) * 0.17, 0.13],
        k % 2 ? '#1c1c1c' : '#f2c21a',
        m,
      );
    l.box('paint', [-0.14, 1.02, -0.14], [0.14, 1.06, 0.14], '#1c1c1c', m);
    l.box('metal', [-0.03, 1.02, -0.03], [0.03, 1.75, 0.03], POLE, m);
    keepRight(l, m, 1.75, 0.14);
  }
  {
    const s = ISLAND_SIGN;
    const m = placeAt(s.x - o.x, y(s.x, s.z) + KERB, s.z - o.z, s.yaw);
    l.box('metal', [-0.03, -0.2, -0.03], [0.03, 2.1, 0.03], POLE, m);
    keepRight(l, m, 2.1, 0.03);
  }
  {
    const g = GIVE_WAY;
    const m = placeAt(g.x - o.x, y(g.x, g.z), g.z - o.z, g.yaw);
    l.box('metal', [-0.03, -0.3, -0.03], [0.03, 2.3, 0.03], POLE, m);
    giveWay(l, m, 2.3, 0.03);
  }
}

/** A raised island: paver top KERB over the paving, a white kerb band round it and the kerb's face down to the road. */
function island(
  l: Local,
  poly: [number, number][],
  L: (x: number, z: number, h: number) => V3,
  up: V3,
): void {
  const ring = poly.map(([x, z]) => new Vector2(x, z));
  if (ShapeUtils.isClockWise(ring)) ring.reverse();
  // the pavers inside the kerb band
  const inner = inset(ring, KERB_W);
  const tri = (a: Vector2, b: Vector2, c: Vector2): void => {
    if (Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) > 1.5) {
      const ab = a.clone().add(b).multiplyScalar(0.5);
      const bc = b.clone().add(c).multiplyScalar(0.5);
      const ca = c.clone().add(a).multiplyScalar(0.5);
      tri(a, ab, ca);
      tri(ab, b, bc);
      tri(ca, bc, c);
      tri(ab, bc, ca);
      return;
    }
    l.tri(
      'pavers',
      L(a.x, a.y, KERB),
      L(b.x, b.y, KERB),
      L(c.x, c.y, KERB),
      PAVERS,
      [
        [a.x, a.y],
        [b.x, b.y],
        [c.x, c.y],
      ],
      up,
    );
  };
  for (const [i, j, k] of ShapeUtils.triangulateShape(inner, []))
    tri(inner[i], inner[j], inner[k]);
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const ai = inner[i];
    const bi = inner[(i + 1) % n];
    // the kerb's top band
    l.fan(
      'concrete',
      [
        L(a.x, a.y, KERB),
        L(b.x, b.y, KERB),
        L(bi.x, bi.y, KERB),
        L(ai.x, ai.y, KERB),
      ],
      KERB_COLOR,
      up,
      (p) => [p[0], p[2]],
    );
    // its face, outward, from under the paving up to the top
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const len = Math.hypot(dx, dz) || 1;
    const out: V3 = [dz / len, 0, -dx / len];
    l.fan(
      'concrete',
      [
        L(a.x, a.y, -0.1),
        L(b.x, b.y, -0.1),
        L(b.x, b.y, KERB),
        L(a.x, a.y, KERB),
      ],
      KERB_COLOR,
      out,
      (p) => [p[0] + p[2], p[1]],
    );
  }
}

/** The ring moved in by `d` (a counter-clockwise ring: in = to the left of each edge), corners mitred. */
function inset(ring: Vector2[], d: number): Vector2[] {
  const n = ring.length;
  return ring.map((p, i) => {
    const a = ring[(i + n - 1) % n];
    const b = ring[(i + 1) % n];
    const n0 = new Vector2(-(p.y - a.y), p.x - a.x).normalize();
    const n1 = new Vector2(-(b.y - p.y), b.x - p.x).normalize();
    const m = n0.clone().add(n1);
    const ml = m.length();
    if (ml < 1e-3) return p.clone().add(n0.multiplyScalar(d));
    m.divideScalar(ml);
    const k = Math.min(3, 1 / Math.max(0.3, m.dot(n0)));
    return p.clone().add(m.multiplyScalar(d * k));
  });
}

/** The painted chevron area: its white outline and the slanted bars (paint 1 cm over the asphalt). */
function chevrons(
  l: Local,
  L: (x: number, z: number, h: number) => V3,
  up: V3,
): void {
  const h = 0.012;
  const band = (x0: number, z0: number, x1: number, z1: number, w: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const nx = (-(z1 - z0) / len) * (w / 2);
    const nz = ((x1 - x0) / len) * (w / 2);
    l.fan(
      'marking',
      [
        L(x0 - nx, z0 - nz, h),
        L(x1 - nx, z1 - nz, h),
        L(x1 + nx, z1 + nz, h),
        L(x0 + nx, z0 + nz, h),
      ],
      PAINT,
      up,
      (p) => [p[0], p[2]],
    );
  };
  const n = CHEVRONS.length;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = CHEVRONS[i];
    const [x1, z1] = CHEVRONS[(i + 1) % n];
    band(x0, z0, x1, z1, 0.15);
  }
  for (const [x0, z0, x1, z1] of CHEVRON_BARS) band(x0, z0, x1, z1, 0.3);
}

function polyFan(
  l: Local,
  key: 'paint' | 'metal',
  pts: V3[],
  color: string,
  m: import('three').Matrix4,
  want: V3,
): void {
  const e = m.elements;
  const T = (p: V3): V3 => [
    e[0] * p[0] + e[4] * p[1] + e[8] * p[2] + e[12],
    e[1] * p[0] + e[5] * p[1] + e[9] * p[2] + e[13],
    e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14],
  ];
  const w: V3 = [
    e[0] * want[0] + e[8] * want[2],
    0,
    e[2] * want[0] + e[10] * want[2],
  ];
  l.fan(key, pts.map(T), color, w, (p) => [p[0], p[1]]);
}

/** The blue keep-right disc (white arrow pointing down to the right) on a pole top at `y`, `z0` in front of it. */
function keepRight(
  l: Local,
  m: import('three').Matrix4,
  y: number,
  z0: number,
): void {
  const cy = y - 0.32;
  // (the back: grey metal)
  ring20(l, m, cy, z0 - 0.005, 0.32, POLE, [0, 0, -1]);
  ring20(l, m, cy, z0, 0.32, SIGN_BLUE, [0, 0, 1]);
  // the arrow: a shaft from the upper left down to the lower right and its head
  const a = Math.PI / 4;
  const ux = Math.cos(a);
  const uy = -Math.sin(a);
  const sh = (s: number, t: number): V3 => [
    ux * s - uy * t,
    cy + uy * s + ux * t,
    z0 + 0.004,
  ];
  polyFan(
    l,
    'paint',
    [sh(-0.2, -0.045), sh(0.06, -0.045), sh(0.06, 0.045), sh(-0.2, 0.045)],
    PAINT,
    m,
    [0, 0, 1],
  );
  polyFan(
    l,
    'paint',
    [sh(0.06, -0.12), sh(0.2, 0), sh(0.06, 0.12)],
    PAINT,
    m,
    [0, 0, 1],
  );
}

/** The give-way sign: a white triangle, point down, in a red border, its top edge at `y`. */
function giveWay(
  l: Local,
  m: import('three').Matrix4,
  y: number,
  z0: number,
): void {
  const tri = (s: number, z: number): V3[] => [
    [-s, y - 0.02, z],
    [s, y - 0.02, z],
    [0, y - 0.02 - s * Math.sqrt(3), z],
  ];
  polyFan(l, 'metal', tri(0.45, z0 - 0.005), POLE, m, [0, 0, -1]);
  polyFan(l, 'paint', tri(0.45, z0), '#c8202a', m, [0, 0, 1]);
  const t = tri(0.3, z0 + 0.004).map(([x, yy, z]): V3 => [x, yy - 0.1, z]);
  polyFan(l, 'paint', t, PAINT, m, [0, 0, 1]);
}

function ring20(
  l: Local,
  m: import('three').Matrix4,
  cy: number,
  z: number,
  r: number,
  color: string,
  want: V3,
): void {
  const pts: V3[] = [];
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * Math.PI * 2;
    pts.push([Math.cos(a) * r, cy + Math.sin(a) * r, z]);
  }
  polyFan(l, want[2] < 0 ? 'metal' : 'paint', pts, color, m, want);
}
