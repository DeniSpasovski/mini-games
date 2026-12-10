import { ShapeUtils, Vector2 } from 'three';
import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import type { World } from '../../../world/world';
import { cylinderCollider, placeAt, type Local, type V3 } from './common';
import { inPolygon, type Area, type Site } from './sites';
import { lotAsphalt } from './start-lot';

/**
 * The big hairpin's channelised junction (~2 000 m), traced on the aerial view and matched to the owner's photos: the
 * outer lane round the stage road's exit leg (the network's lanes, network-patches.json) runs behind a thin curved
 * island of grey concrete pavers in a white kerb, pointed at both ends; between the lanes at the junction with the
 * closed side road a painted triangle and a kerbed triangle island with a yellow-black bollard and a blue keep-right
 * sign on its tip, a keep-right sign on the paver island's end and a give-way sign on the triangle island; up the side
 * road a hatched wedge between its lanes. World metres.
 */

/** The brick-paved island between the stage road and the outer lane (world x, z outline). */
export const BRICK_ISLAND: number[] = [
  2124.5, -56.6, 2127.5, -56.1, 2130, -55.8, 2133, -55.6, 2136, -55.5, 2139,
  -55.45, 2142, -55.5, 2145, -55.6, 2148, -55.7, 2151, -55.8, 2154, -55.8, 2157,
  -55.65, 2159.4, -55.4, 2157.5, -55.1, 2154, -54.8, 2151, -54.2, 2148, -53.6,
  2145, -53.35, 2142, -53.2, 2139, -53.2, 2136, -53.3, 2133, -53.55, 2130,
  -53.9, 2128, -54.4, 2126.3, -55.3,
];
/** The hatched wedge between the side road's lanes below the junction (world x, z outline). */
export const CHEVRON_AREA: number[] = [
  2170.7, -27.5, 2172.3, -18, 2172.4, -12, 2171.1, -8, 2169.8, -12, 2169.7, -18,
];
/** The wedge's slanted bars (x0, z0, x1, z1): every 1.6 m, clipped to the wedge. */
export const CHEVRON_BARS: number[][] = (() => {
  const out: number[][] = [];
  const ring = CHEVRON_AREA;
  const n = ring.length / 2;
  for (let c = -30; c <= -6; c += 1.6) {
    // a bar along z = c + 0.6 (x - 2171): where it crosses the outline
    const hits: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const ax = ring[i * 2];
      const az = ring[i * 2 + 1];
      const bx = ring[((i + 1) % n) * 2];
      const bz = ring[((i + 1) % n) * 2 + 1];
      const fa = az - (c + 0.6 * (ax - 2171));
      const fb = bz - (c + 0.6 * (bx - 2171));
      if (fa * fb > 0 || fa === fb) continue;
      const t = fa / (fa - fb);
      hits.push([ax + (bx - ax) * t, az + (bz - az) * t]);
    }
    if (hits.length === 2) out.push([...hits[0], ...hits[1]]);
  }
  return out;
})();
/** The kerbed triangle island at the side road's mouth (world x, z outline): its tip with the bollard faces the outer lane. */
export const TRIANGLE: number[] = [2162.6, -52.4, 2159.2, -49.4, 2163.0, -45.4];
/** The painted triangle between the stage road and the lane down, at the junction (world x, z outline). */
export const PAINTED_TRIANGLE: number[] = [
  2156.6, -67.6, 2159.2, -61.2, 2153.9, -61.2,
];

/**
 * The asphalt between the stage road and the lanes round the apex that the network's ribbons leave bare (the aerial: one
 * paved surface from the stage road's outer edge to the lanes): the gap's outline from the network's paving, 0.5 m in
 * under the ribbons at its rim (world x, z). The land under it is level (`NetworkDef.levelBetween`, map.ts).
 */
// prettier-ignore
export const ASPHALT_FILL: number[][] = [
  [2150.2, -51.6, 2150.6, -52.0, 2153.0, -52.0, 2153.6, -52.5, 2155.1, -52.5, 2155.6, -53.0, 2157.6, -53.0, 2158.1, -53.5, 2158.6, -53.5, 2159.6, -54.5, 2161.2, -55.1, 2163.5, -57.5, 2162.5, -58.5, 2161.0, -58.5, 2160.4, -58.0, 2158.5, -58.1, 2158.5, -61.0, 2158.0, -61.6, 2158.5, -62.5, 2158.5, -65.5, 2158.0, -66.1, 2158.0, -71.5, 2157.5, -72.1, 2157.5, -75.0, 2157.0, -75.6, 2157.0, -78.0, 2156.0, -79.6, 2156.0, -80.6, 2155.0, -81.6, 2154.9, -82.2, 2153.6, -83.5, 2152.5, -82.6, 2152.5, -82.0, 2153.5, -80.4, 2153.5, -79.4, 2154.5, -77.9, 2154.5, -76.5, 2155.0, -75.9, 2155.0, -74.0, 2155.5, -73.4, 2155.5, -69.6, 2155.0, -69.0, 2155.0, -67.1, 2154.5, -66.5, 2154.5, -65.1, 2154.0, -64.6, 2154.0, -64.1, 2153.0, -62.6, 2153.0, -62.1, 2152.0, -61.1, 2152.0, -60.6, 2150.9, -59.5, 2150.4, -59.5, 2148.9, -58.0, 2148.4, -58.0, 2147.4, -57.0, 2146.9, -57.0, 2145.4, -56.0, 2143.9, -56.0, 2143.4, -55.5, 2141.0, -55.5, 2140.4, -55.0, 2136.1, -55.0, 2135.5, -55.5, 2133.1, -55.5, 2132.5, -56.0, 2130.6, -56.0, 2130.1, -56.5, 2129.1, -56.5, 2128.6, -57.0, 2128.1, -57.0, 2127.6, -57.5, 2127.1, -57.5, 2125.6, -58.5, 2125.1, -58.5, 2124.1, -59.5, 2123.6, -59.5, 2120.6, -62.5, 2119.5, -61.6, 2119.6, -60.8, 2123.4, -57.0, 2123.9, -57.0, 2124.9, -56.0, 2126.4, -55.5, 2126.9, -55.0, 2127.9, -55.0, 2128.5, -54.5, 2129.4, -54.5, 2129.9, -54.0, 2131.4, -54.0, 2131.9, -53.5, 2133.4, -53.5, 2134.0, -53.0, 2144.4, -53.0, 2145.5, -52.0, 2148.4, -52.0, 2149.0, -51.5],
  [2093.2, -164.1, 2094.0, -164.9, 2094.0, -165.9, 2094.5, -166.4, 2094.5, -168.5, 2094.0, -169.1, 2094.0, -170.0, 2093.7, -170.4, 2092.5, -170.5, 2092.0, -170.0, 2092.0, -165.0, 2092.8, -164.1],
  // (where the two straight lanes meet the junction)
  [2158.4, -58.3, 2163.4, -58.3, 2163.4, -61, 2159.6, -61],
  [2164.3, -62.3, 2165.7, -62.3, 2165.7, -63.7, 2164.3, -63.7],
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
const PAINTED = ring(PAINTED_TRIANGLE);
const FILLS = ASPHALT_FILL.map(ring);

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
/** The give-way sign on the triangle island, facing traffic coming down the side road to the junction. */
const GIVE_WAY = { x: 2162.3, z: -47.1, yaw: Math.atan2(0.2, 1) };

export const HAIRPIN_ISLAND_AREAS: Area[] = [
  ...[...ISLANDS, ...FILLS].map((poly) => ({
    site: { x: 0, z: 0, yaw: 0 },
    poly,
  })),
];

const inFill = (x: number, z: number): boolean =>
  FILLS.some((p) => inPolygon(p, x, z));

const inIsland = (x: number, z: number): boolean =>
  ISLANDS.some((p) => inPolygon(p, x, z));

/** The raised paving the car drives on (NaN off the islands). */
export function hairpinGround(
  ground: TerrainSampler,
): (x: number, z: number) => number {
  return (x, z) => (inIsland(x, z) ? ground.height(x, z) + KERB : NaN);
}

/**
 * The hairpin's lanes are one road with the stage road (the downhill lanes, the link into the side road): no closure
 * row across them where they part from it - the piles up the side road close it (trail-lot.ts).
 */
export const hairpinKeepsClear = (x: number, z: number): boolean =>
  (x > 2080 && x < 2180 && z > -185 && z < -42) ||
  (x > 2005 && x < 2035 && z > -135 && z < -110);

export const hairpinSurface = (x: number, z: number) =>
  inIsland(x, z)
    ? ('concrete' as const)
    : inFill(x, z)
      ? ('tarmac' as const)
      : undefined;

/** The asphalt in the gaps (`ASPHALT_FILL`): the re-laid stage road's lineless tile, 2 cm over the levelled land. */
export const hairpinAsphalt = (ground: (x: number, z: number) => number) =>
  lotAsphalt(
    'hairpin asphalt',
    FILLS,
    ground,
    0.02,
    'road_tarmac_new_junction',
  );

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

/** The painted chevron area (its white outline and the slanted bars) and the painted triangle (paint 1 cm over the asphalt). */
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
  // the painted triangle: its outline only (the aerial)
  for (let i = 0; i < PAINTED.length; i++) {
    const [x0, z0] = PAINTED[i];
    const [x1, z1] = PAINTED[(i + 1) % PAINTED.length];
    band(x0, z0, x1, z1, 0.25);
  }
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
