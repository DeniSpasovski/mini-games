import {
  Color,
  CylinderGeometry,
  IcosahedronGeometry,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import { hash3 } from '../../../../../shared/rng';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';
import { placeAt, type Local, type V2, type V3 } from './common';

/**
 * Small park and lot furniture for the Vodno car parks, from the Ajvatovci kit (`Local` boxes / fans): timber gazebos
 * and towers, picnic tables, benches, lamps, signs, bins, rail fences, rusty bollards, a lattice tower. Every piece
 * stands at local (x, z) of a site with its base at height `y` (relative to the site's base) and turns by `yaw`
 * (three.js, about Y: a piece's +x runs along the lot's direction `phi` with yaw = -phi). Rough shapes and flat colours.
 */
export const WOOD = '#6d4a2b';
export const LOG = '#5e3a20';
export const DARK_WOOD = '#4a3320';
/** The gazebos' low plank walls: dark red-brown stain over the timber boards. */
const BOARDS = '#8a4a3a';
const GREY = '#9ba1a5';
const WHITE = '#ecece6';
const BLUE = '#1d4fa3';
const GREEN = '#2f6a3b';

const GLOBE = new IcosahedronGeometry(1, 1);
const TUFT = new IcosahedronGeometry(1, 0);

/** A box strut from `a` to `b` (local metres), `t` thick: rails, braces, legs, leaning posts. */
export function strut(
  l: Local,
  a: V3,
  b: V3,
  t: number,
  key: MatKey,
  color: string,
): void {
  const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  if (len < 1e-4) return;
  const q = new Quaternion().setFromUnitVectors(
    new Vector3(0, 0, 1),
    d.clone().divideScalar(len),
  );
  const m = new Matrix4().compose(
    new Vector3(a[0], a[1], a[2]),
    q,
    new Vector3(1, 1, 1),
  );
  l.box(key, [-t / 2, -t / 2, 0], [t / 2, t / 2, len], color, m);
}

/** A vertical square post from y0 to y1. */
export function post(
  l: Local,
  x: number,
  z: number,
  y0: number,
  y1: number,
  t: number,
  key: MatKey,
  color: string,
): void {
  l.box(key, [x - t / 2, y0, z - t / 2], [x + t / 2, y1, z + t / 2], color);
}

/** A horizontal board between two local points (x, z), y0..y1 tall, `t` thick. */
export function wallSeg(
  l: Local,
  a: V2,
  b: V2,
  y0: number,
  y1: number,
  t: number,
  key: MatKey,
  color: string,
): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.01) return;
  const yaw = -Math.atan2(b[1] - a[1], b[0] - a[0]);
  l.box(
    key,
    [-len / 2, y0, -t / 2],
    [len / 2, y1, t / 2],
    color,
    placeAt((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2, yaw),
  );
}

/** A turned point of a piece frame (x right, z across) in the site's frame. */
export const turn =
  (cx: number, cz: number, yaw: number) =>
  (px: number, pz: number): V2 => [
    cx + px * Math.cos(yaw) + pz * Math.sin(yaw),
    cz - px * Math.sin(yaw) + pz * Math.cos(yaw),
  ];

/** A timber picnic table with two benches, 2 m long along the piece's x. */
export function picnicTable(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
): void {
  const m = placeAt(x, y, z, yaw);
  l.box('timber', [-1, 0.74, -0.4], [1, 0.8, 0.4], WOOD, m);
  for (const s of [-1, 1]) {
    l.box(
      'timber',
      [-1, 0.42, s * 0.78 - 0.14],
      [1, 0.47, s * 0.78 + 0.14],
      WOOD,
      m,
    );
    for (const e of [-0.8, 0.8])
      l.box(
        'timberPost',
        [e - 0.04, 0, s * 0.78 - 0.04],
        [e + 0.04, 0.42, s * 0.78 + 0.04],
        DARK_WOOD,
        m,
      );
  }
  for (const e of [-0.7, 0.7])
    l.box(
      'timberPost',
      [e - 0.04, 0, -0.34],
      [e + 0.04, 0.74, 0.34],
      DARK_WOOD,
      m,
    );
}

/** A park bench, 1.7 m long along the piece's x, its back towards -z. */
export function bench(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
  color = GREEN,
): void {
  const m = placeAt(x, y, z, yaw);
  for (const k of [0, 1, 2])
    l.box(
      'paint',
      [-0.85, 0.44, -0.2 + k * 0.14],
      [0.85, 0.48, -0.08 + k * 0.14],
      color,
      m,
    );
  for (const k of [0, 1])
    l.box(
      'paint',
      [-0.85, 0.62 + k * 0.14, -0.24],
      [0.85, 0.7 + k * 0.14, -0.2],
      color,
      m,
    );
  for (const e of [-0.75, 0.75]) {
    l.box('metal', [e - 0.03, 0, -0.22], [e + 0.03, 0.46, -0.16], '#3a3d3f', m);
    l.box('metal', [e - 0.03, 0, 0.12], [e + 0.03, 0.46, 0.18], '#3a3d3f', m);
  }
}

/**
 * A street lamp: a pole `h` m tall with an arm of `reach` m towards +z of the piece (over the lot) and a lamp head.
 */
export function lampPost(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
  h = 6.5,
  reach = 1.7,
): void {
  const m = placeAt(x, y, z, yaw);
  l.box('metal', [-0.07, -0.3, -0.07], [0.07, h, 0.07], GREY, m);
  l.box('metal', [-0.05, h - 0.1, -0.05], [0.05, h, reach], GREY, m);
  l.box(
    'metal',
    [-0.2, h - 0.2, reach - 0.5],
    [0.2, h - 0.1, reach + 0.3],
    '#d9dcde',
    m,
  );
}

/** A solar lamp on a green pole: a curved arm with a globe, a small solar panel on the pole. */
export function solarLamp(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
  h = 3.6,
): void {
  const m = placeAt(x, y, z, yaw);
  l.box('metal', [-0.05, -0.3, -0.05], [0.05, h, 0.05], GREEN, m);
  // The arm bends over in three straight pieces.
  const arm: V3[] = [
    [0, h - 0.4, 0],
    [0.2, h + 0.05, 0],
    [0.65, h + 0.3, 0],
    [1.05, h + 0.2, 0],
  ];
  for (let i = 0; i + 1 < arm.length; i++) {
    const a = arm[i];
    const b = arm[i + 1];
    const d = new Vector3(b[0] - a[0], b[1] - a[1], 0);
    const len = d.length();
    const ang = Math.atan2(d.y, d.x);
    l.box(
      'metal',
      [0, -0.025, -0.025],
      [len, 0.025, 0.025],
      GREEN,
      m
        .clone()
        .multiply(new Matrix4().makeTranslation(a[0], a[1], a[2]))
        .multiply(new Matrix4().makeRotationZ(ang)),
    );
  }
  l.add(
    'paint',
    GLOBE,
    '#f2f2ea',
    m
      .clone()
      .multiply(
        new Matrix4().compose(
          new Vector3(1.05, h - 0.05, 0),
          new Quaternion(),
          new Vector3(0.2, 0.2, 0.2),
        ),
      ),
  );
  // A solar panel on a tilted bracket at the top of the pole.
  l.box(
    'solar',
    [-0.3, 0, -0.2],
    [0.3, 0.04, 0.2],
    '#ffffff',
    m
      .clone()
      .multiply(new Matrix4().makeTranslation(-0.15, h + 0.1, 0))
      .multiply(new Matrix4().makeRotationZ(0.45)),
  );
}

/** The blue parking sign on a pole (a white P from boxes). */
export function parkingSign(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
): void {
  const m = placeAt(x, y, z, yaw);
  l.box('metal', [-0.03, -0.3, -0.03], [0.03, 2.5, 0.03], GREY, m);
  l.box('paint', [-0.32, 1.9, 0.03], [0.32, 2.54, 0.05], BLUE, m);
  const w = (x0: number, y0: number, x1: number, y1: number) =>
    l.box('paint', [x0, y0, 0.05], [x1, y1, 0.062], WHITE, m);
  w(-0.17, 1.98, -0.1, 2.46);
  w(-0.17, 2.38, 0.1, 2.46);
  w(-0.17, 2.2, 0.1, 2.28);
  w(0.1, 2.2, 0.17, 2.46);
}

/** A pay-and-display style information board: two grey poles and a two-part panel (orange header, white body). */
export function infoBoard(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
): void {
  const m = placeAt(x, y, z, yaw);
  for (const s of [-0.5, 0.5])
    l.box('metal', [s - 0.03, -0.3, -0.03], [s + 0.03, 2.3, 0.03], GREY, m);
  l.box('paint', [-0.62, 1.3, 0.03], [0.04, 2.3, 0.07], '#2d6fb6', m);
  l.box('paint', [-0.62, 1.95, 0.07], [0.04, 2.25, 0.075], '#d9632b', m);
  l.box('paint', [-0.62, 1.34, 0.07], [0.04, 1.9, 0.075], WHITE, m);
  l.box('paint', [0.06, 1.3, 0.03], [0.68, 2.3, 0.07], WHITE, m);
  l.box('paint', [0.06, 2.0, 0.07], [0.68, 2.25, 0.075], '#d9632b', m);
}

/** A big brown notice board on two log posts with a green cap. */
export function woodBoard(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
  width = 2.8,
): void {
  const m = placeAt(x, y, z, yaw);
  const h = width / 2;
  for (const s of [-h + 0.1, h - 0.1])
    l.box('paint', [s - 0.1, -0.4, -0.1], [s + 0.1, 3.1, 0.1], LOG, m);
  l.box('paint', [-h, 1.8, 0.1], [h, 2.9, 0.18], '#5b3a24', m);
  l.box('paint', [-h - 0.06, 2.9, 0.06], [h + 0.06, 3.02, 0.24], '#2d5a3a', m);
}

/** A waste bin on a post. */
export function bin(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
  color = GREEN,
): void {
  const m = placeAt(x, y, z, yaw);
  l.box('metal', [-0.03, -0.3, -0.03], [0.03, 0.55, 0.03], GREY, m);
  l.box('paint', [-0.24, 0.55, -0.22], [0.24, 1.02, 0.22], color, m);
  l.box('paint', [-0.26, 1.02, -0.24], [0.26, 1.07, 0.24], '#233a28', m);
}

/** A row of wheeled waste containers (green) with a recycling bell (teal) at one end, `n` containers along +x. */
export function containers(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
  n = 4,
): void {
  const m = placeAt(x, y, z, yaw);
  l.box('paint', [-0.55, 0, -0.5], [0.55, 1.6, 0.5], '#2c8a86', m);
  l.box('paint', [-0.5, 1.6, -0.45], [0.5, 1.72, 0.45], '#237370', m);
  for (let i = 0; i < n; i++) {
    const cx = 1.5 + i * 1.12;
    l.box(
      'paint',
      [cx - 0.52, 0.12, -0.42],
      [cx + 0.52, 1.15, 0.42],
      '#2f6d3b',
      m,
    );
    l.box(
      'paint',
      [cx - 0.55, 1.15, -0.45],
      [cx + 0.55, 1.22, 0.45],
      '#244f2d',
      m,
    );
    l.box('metal', [cx - 0.5, 0, -0.3], [cx + 0.5, 0.12, 0.3], '#2a2c2e', m);
  }
}

/** A log rail fence along a polyline (site local x, z): posts every ~2 m, two rails. `yAt` = ground height there. */
export function logRail(
  l: Local,
  pts: V2[],
  yAt: (x: number, z: number) => number,
  h = 1.05,
  /** A diagonal brace in every bay, leaning one way then the other (the road fences). */
  braced = false,
): void {
  // Posts every 2 m along the polyline (and at its ends).
  const posts: V3[] = [];
  let next = 0;
  let run = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    for (; next <= run + len; next += 2) {
      const t = (next - run) / (len || 1);
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      posts.push([x, yAt(x, z), z]);
    }
    run += len;
  }
  const last = pts[pts.length - 1];
  if (next - 2 < run - 0.3)
    posts.push([last[0], yAt(last[0], last[1]), last[1]]);
  for (const [x, y, z] of posts)
    post(l, x, z, y - 0.35, y + h, 0.14, 'paint', LOG);
  for (let i = 0; i + 1 < posts.length; i++) {
    const a = posts[i];
    const b = posts[i + 1];
    for (const k of [0.5, 0.95])
      strut(
        l,
        [a[0], a[1] + k * h, a[2]],
        [b[0], b[1] + k * h, b[2]],
        0.08,
        'paint',
        WOOD,
      );
    if (braced) {
      const [p, q] = i % 2 ? [a, b] : [b, a];
      strut(
        l,
        [p[0], p[1] + 0.08 * h, p[2]],
        [q[0], q[1] + 0.95 * h, q[2]],
        0.07,
        'paint',
        WOOD,
      );
    }
  }
}

/**
 * A pitched pyramid roof over a regular `n`-gon: eave ring at `y0` (radius `r`), apex at `apex`. The sheets run down
 * each slope (UVs along the eave and up the slope), with a cap along every hip.
 */
function pyramidRoof(
  l: Local,
  at: (px: number, pz: number) => V2,
  y0: number,
  r: number,
  apex: number,
  n: number,
  key: MatKey,
  color: string,
  under: string,
  /** The hip caps' colour (none: bare hips). */
  cap?: string,
): void {
  const ring: V2[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    ring.push(at(Math.cos(a) * r, Math.sin(a) * r));
  }
  const c = at(0, 0);
  for (let k = 0; k < n; k++) {
    const a = ring[k];
    const b = ring[(k + 1) % n];
    // The slope's frame: u along the eave, v up the slope (metres).
    const eave = new Vector3(b[0] - a[0], 0, b[1] - a[1]).normalize();
    const mid = new Vector3((a[0] + b[0]) / 2, y0, (a[1] + b[1]) / 2);
    const up = new Vector3(c[0], apex, c[1]).sub(mid).normalize();
    const uvOf = (p: V3): V2 => {
      const d = new Vector3(p[0] - a[0], p[1] - y0, p[2] - a[1]);
      return [d.dot(eave), d.dot(up)];
    };
    l.fan(
      key,
      [
        [a[0], y0, a[1]],
        [b[0], y0, b[1]],
        [c[0], apex, c[1]],
      ],
      color,
      [0, 1, 0],
      uvOf,
    );
    l.fan(
      'timber',
      [
        [a[0], y0 - 0.1, a[1]],
        [b[0], y0 - 0.1, b[1]],
        [c[0], apex - 0.1, c[1]],
      ],
      under,
      [0, -1, 0],
      (p) => [p[0], p[2]],
    );
    // The eave edge, so the roof is a slab.
    const out: V3 = [(a[0] + b[0]) / 2 - c[0], 0, (a[1] + b[1]) / 2 - c[1]];
    l.fan(
      'paint',
      [
        [a[0], y0, a[1]],
        [b[0], y0, b[1]],
        [b[0], y0 - 0.1, b[1]],
        [a[0], y0 - 0.1, a[1]],
      ],
      color,
      out,
      () => [0, 0],
    );
    if (cap) {
      // (starting a little in from the eave corner, so the cap's end sits on the sheets)
      const t = 0.04;
      const sx = a[0] + (c[0] - a[0]) * t;
      const sz = a[1] + (c[1] - a[1]) * t;
      strut(
        l,
        [sx, y0 + (apex - y0) * t + 0.03, sz],
        [c[0], apex + 0.03, c[1]],
        0.1,
        'paint',
        cap,
      );
    }
  }
}

export interface GazeboOptions {
  /** Distance from the centre to a side (m). */
  apothem: number;
  /** Roof colour and material. */
  roof: string;
  roofKey?: MatKey;
  /** Corner posts, one between each two sides (default 8). */
  posts?: number;
  /** Sides (0..`posts` - 1, side k faces angle k * 360 / `posts` deg of the piece) left open. */
  open?: number[];
  /** A low log rail on the closed sides instead of the plank wall: an open pavilion. */
  rail?: boolean;
  /** Picnic tables inside. */
  tables?: number;
  /** The ground's height at a point (the piece's frame, same origin as `y`): the posts reach down to it on a slope. */
  ground?: (x: number, z: number) => number;
}

/**
 * A timber gazebo, octagonal unless `posts` says otherwise: log posts at the corners, a low plank wall (or `rail`) on the
 * closed sides, a pitched pyramid roof and picnic tables inside. Local site frame, centre (cx, cz), base height `y`.
 */
export function gazebo(
  l: Local,
  cx: number,
  y: number,
  cz: number,
  yaw: number,
  o: GazeboOptions,
): void {
  const at = turn(cx, cz, yaw);
  const n = o.posts ?? 8;
  const R = o.apothem / Math.cos(Math.PI / n);
  const H = 2.5;
  // The roof: its eave (top) at the beams' height, its sheets 10 cm thick. The posts and the wall plate on them stop
  // under the sheets (the roof's underside over a point at distance `rad` from the centre), so none pokes through.
  const eaveR = R + 0.75;
  const eaveA = eaveR * Math.cos(Math.PI / n);
  const apexY = y + H + 1.9;
  const underAt = (rad: number): number =>
    y + H - 0.1 + (eaveA - rad) * ((apexY - (y + H)) / eaveA) - 0.03;
  const corner = (k: number): V2 => {
    const a = (k / n) * Math.PI * 2 + Math.PI / n;
    return at(Math.cos(a) * R, Math.sin(a) * R);
  };
  const open = new Set(o.open ?? []);
  for (let k = 0; k < n; k++) {
    const c = corner(k);
    post(
      l,
      c[0],
      c[1],
      Math.min(y - 0.4, (o.ground?.(c[0], c[1]) ?? y) - 0.3),
      underAt(R + 0.16),
      0.22,
      'timberPost',
      LOG,
    );
    if (!open.has(k)) {
      const d = corner((k + 1) % n);
      if (o.rail) {
        wallSeg(l, c, d, y + 0.42, y + 0.5, 0.08, 'timber', LOG);
        wallSeg(l, c, d, y + 0.88, y + 0.98, 0.12, 'timber', LOG);
      } else {
        // Low plank wall with a rail on top.
        wallSeg(l, c, d, y + 0.2, y + 1.15, 0.07, 'timber', BOARDS);
        wallSeg(l, c, d, y + 1.15, y + 1.22, 0.14, 'timber', WOOD);
      }
    }
    const d2 = corner((k + 1) % n);
    // The wall plate on the posts' tops, up to the roof.
    wallSeg(
      l,
      c,
      d2,
      underAt(R + 0.1) - 0.3,
      underAt(R + 0.1),
      0.16,
      'timber',
      LOG,
    );
  }
  // Floor: packed earth, a little over the ground.
  const floor: V3[] = [];
  for (let k = 0; k < n; k++)
    floor.push([corner(k)[0], y + 0.04, corner(k)[1]]);
  l.fan('paint', floor, '#5b4a3a', [0, 1, 0], (p) => [p[0], p[2]]);
  pyramidRoof(
    l,
    at,
    y + H,
    eaveR,
    apexY,
    n,
    o.roofKey ?? 'sheet',
    o.roof,
    '#8a6a50',
    // (the hip caps: the roof's colour, darker)
    `#${new Color(o.roof).multiplyScalar(0.55).getHexString()}`,
  );
  l.box(
    'timberPost',
    [cx - 0.1, y + H + 1.8, cz - 0.1],
    [cx + 0.1, y + H + 2.2, cz + 0.1],
    DARK_WOOD,
  );
  const tables = o.tables ?? 2;
  for (let i = 0; i < tables; i++) {
    const a = (i / Math.max(1, tables)) * Math.PI * 2 + 0.4;
    const [tx, tz] = at(
      Math.cos(a) * o.apothem * 0.45,
      Math.sin(a) * o.apothem * 0.45,
    );
    picnicTable(l, tx, y, tz, yaw - a + Math.PI / 2);
  }
}

/** A timber watch tower with a hip roof (the entrance of the park): four log posts, X bracing, a platform, a roof. */
export function timberTower(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
): void {
  const at = turn(x, z, yaw);
  const h = 0.8;
  const corners: V2[] = [at(-h, -h), at(h, -h), at(h, h), at(-h, h)];
  for (const c of corners)
    post(l, c[0], c[1], y - 0.4, y + 5.2, 0.28, 'paint', LOG);
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    for (const lv of [0, 1]) {
      const y0 = y + 0.5 + lv * 2;
      const y1 = y0 + 2;
      strut(l, [a[0], y0, a[1]], [b[0], y1, b[1]], 0.14, 'paint', WOOD);
      strut(l, [a[0], y1, a[1]], [b[0], y0, b[1]], 0.14, 'paint', WOOD);
      wallSeg(l, a, b, y1 - 0.08, y1 + 0.08, 0.2, 'paint', LOG);
    }
  }
  // The platform and the roof.
  l.fan(
    'paint',
    corners.map((c): V3 => [c[0], y + 4.5, c[1]]),
    '#5b3a24',
    [0, 1, 0],
    (p) => [p[0], p[2]],
  );
  pyramidRoof(l, at, y + 5.0, 1.75, y + 6.7, 4, 'tiles', '#8b4a42', '#4a3a30');
  // A notice on one face.
  const a = corners[0];
  const b = corners[1];
  wallSeg(
    l,
    [a[0] + (b[0] - a[0]) * 0.2, a[1] + (b[1] - a[1]) * 0.2],
    [a[0] + (b[0] - a[0]) * 0.8, a[1] + (b[1] - a[1]) * 0.8],
    y + 1.1,
    y + 1.9,
    0.2,
    'paint',
    '#e6e2d6',
  );
}

/** A mesh crowd barrier panel (2.2 m) between two local points; `n` panels along. */
export function crowdBarrier(
  l: Local,
  a: V2,
  b: V2,
  yAt: (x: number, z: number) => number,
): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.round(len / 2.2));
  for (let i = 0; i < n; i++) {
    const p0: V2 = [
      a[0] + ((b[0] - a[0]) * i) / n,
      a[1] + ((b[1] - a[1]) * i) / n,
    ];
    const p1: V2 = [
      a[0] + ((b[0] - a[0]) * (i + 1)) / n,
      a[1] + ((b[1] - a[1]) * (i + 1)) / n,
    ];
    const y = yAt((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
    wallSeg(l, p0, p1, y + 0.05, y + 0.1, 0.04, 'metal', '#8d9296');
    wallSeg(l, p0, p1, y + 1.05, y + 1.1, 0.04, 'metal', '#8d9296');
    wallSeg(l, p0, p1, y + 0.1, y + 1.05, 0.02, 'fence', '#9ba1a5');
    for (const p of [p0, p1])
      post(l, p[0], p[1], y, y + 1.1, 0.05, 'metal', '#8d9296');
  }
}

const BOLLARD = new CylinderGeometry(0.05, 0.05, 1, 10);
const BOLLARD_CAP = new CylinderGeometry(0.035, 0.055, 1, 10);

/** A round post from `a` to `b` (local metres): `geo` is a unit-high cylinder along Y. */
function roundPost(
  l: Local,
  a: V3,
  b: V3,
  geo: CylinderGeometry,
  key: MatKey,
  color: string,
): void {
  const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  if (len < 1e-4) return;
  const q = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    d.divideScalar(len),
  );
  const m = new Matrix4().compose(
    new Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2),
    q,
    new Vector3(1, len, 1),
  );
  l.add(key, geo, color, m);
}

/** A rusty round steel bollard sticking out of the asphalt (once white, a black cap), leaning by `lean` rad towards `dir`. */
export function bollard(
  l: Local,
  x: number,
  y: number,
  z: number,
  dir: number,
  lean: number,
  h = 0.95,
): void {
  const top: V3 = [
    x + Math.cos(dir) * Math.sin(lean) * h,
    y + Math.cos(lean) * h,
    z + Math.sin(dir) * Math.sin(lean) * h,
  ];
  roundPost(l, [x, y - 0.1, z], top, BOLLARD, 'rustPost', '#ffffff');
  const k = 0.06 / h;
  roundPost(
    l,
    [
      top[0] - (top[0] - x) * k,
      top[1] - (top[1] - y) * k,
      top[2] - (top[2] - z) * k,
    ],
    [
      top[0] + (top[0] - x) * k * 0.6,
      top[1] + (top[1] - y) * k * 0.6,
      top[2] + (top[2] - z) * k * 0.6,
    ],
    BOLLARD_CAP,
    'paint',
    '#2a2a2a',
  );
}

/** A coin-operated binocular viewer on a ring base (the Vidikovec's). */
export function binocular(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
): void {
  const m = placeAt(x, y, z, yaw);
  l.box('metal', [-0.1, 0, -0.1], [0.1, 1.5, 0.1], '#1d1f21', m);
  l.box('paint', [-0.16, 1.4, -0.08], [0.16, 1.62, 0.12], '#1d1f21', m);
  for (const [x0, x1, z0, z1] of [
    [-0.5, 0.5, -0.5, -0.45],
    [-0.5, 0.5, 0.45, 0.5],
    [-0.5, -0.45, -0.5, 0.5],
    [0.45, 0.5, -0.5, 0.5],
  ])
    l.box('metal', [x0, 0.08, z0], [x1, 0.13, z1], '#7d8286', m);
}

/** Hex colour `a` mixed towards `b` by `t` (0..1). */
function mixHex(a: string, b: string, t: number): string {
  const ch = (h: string, i: number): number =>
    parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  let out = '#';
  for (let i = 0; i < 3; i++)
    out += Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t)
      .toString(16)
      .padStart(2, '0');
  return out;
}

const TOWER_PAINT = '#cfa526';
const TOWER_FADED = '#b8a066';
const TOWER_RUST = '#8a573b';
const TOWER_RUST_DARK = '#5c3622';

/**
 * A weathered yellow steel member from `a` to `b`: cut into pieces about 0.7 m long, each faded paint, a rust stain or
 * bare rust (more near the ground and where members meet), so the old paint reads patchy from the lot.
 */
function rustyStrut(
  l: Local,
  a: V3,
  b: V3,
  t: number,
  seed: number,
  ground: number,
): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const n = Math.max(1, Math.round(len / 0.7));
  const at = (u: number): V3 => [
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u,
    a[2] + (b[2] - a[2]) * u,
  ];
  for (let k = 0; k < n; k++) {
    const r = (hash3(seed, k, 31, 7211) % 1000) / 1000;
    const r2 = (hash3(seed, k, 37, 7213) % 1000) / 1000;
    const mid = at((k + 0.5) / n);
    const low = Math.max(0, 1 - (mid[1] - ground) / 3);
    const joint = k === 0 || k === n - 1 ? 0.18 : 0;
    const rust = r + low * 0.35 + joint;
    let color = mixHex(TOWER_PAINT, TOWER_FADED, r2 * 0.6);
    if (rust > 1.05) color = mixHex(TOWER_RUST, TOWER_RUST_DARK, r2);
    else if (rust > 0.8) color = mixHex(color, TOWER_RUST, 0.45 + r2 * 0.3);
    strut(
      l,
      at(k / n),
      at((k + 1) / n),
      t,
      rust > 0.8 ? 'paint' : 'metal',
      color,
    );
  }
}

/** A yellow steel lattice tower (the Vidikovec lookout), its paint old and rusting: tapered, four legs, X bracing, a top platform and a solar panel. */
export function latticeTower(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
  height = 9,
): void {
  const at = turn(x, z, yaw);
  let member = 0;
  const steel = (a: V3, b: V3, t: number): void =>
    rustyStrut(l, a, b, t, member++, y);
  const half = (v: number): number => 1.15 - 0.45 * (v / height);
  const level = (v: number): V3[] =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([sx, sz]) => {
      const p = at(sx * half(v), sz * half(v));
      return [p[0], y + v, p[1]];
    });
  const base = level(-0.3);
  const top = level(height);
  const bays = 4;
  for (let b = 0; b < bays; b++) {
    const v0 = (height * b) / bays;
    const v1 = (height * (b + 1)) / bays;
    const lo = level(v0);
    const hi = level(v1);
    // (the legs bay by bay: one straight line, base to top, as before)
    const legLo = b === 0 ? base : lo;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      steel(legLo[i], hi[i], 0.12);
      steel(lo[i], hi[j], 0.05);
      steel(lo[j], hi[i], 0.05);
      steel(hi[i], hi[j], 0.06);
    }
  }
  // The top platform, a rail, a solar panel on a mast.
  l.fan(
    'metal',
    top.map((p): V3 => [p[0], p[1] + 0.02, p[2]]),
    '#5a5d60',
    [0, 1, 0],
    (p) => [p[0], p[2]],
  );
  for (let i = 0; i < 4; i++) {
    const a = top[i];
    const b = top[(i + 1) % 4];
    steel([a[0], a[1] + 1, a[2]], [b[0], b[1] + 1, b[2]], 0.05);
  }
  const mast = at(0, 0);
  strut(
    l,
    [mast[0], y + height, mast[1]],
    [mast[0], y + height + 1.8, mast[1]],
    0.07,
    'metal',
    '#6b6f72',
  );
  l.box(
    'solar',
    [-0.45, 0, -0.3],
    [0.45, 0.05, 0.3],
    '#ffffff',
    new Matrix4()
      .makeTranslation(mast[0], y + height + 1.7, mast[1])
      .multiply(new Matrix4().makeRotationY(yaw))
      .multiply(new Matrix4().makeRotationZ(0.5)),
  );
}

/** A concrete utility pole with a cross arm and three insulators. */
export function utilityPole(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
): void {
  const m = placeAt(x, y, z, yaw);
  l.box('paint', [-0.14, -0.5, -0.14], [0.14, 9, 0.14], '#a9a8a2', m);
  l.box('paint', [-1.1, 8.3, -0.06], [1.1, 8.45, 0.06], '#5f5f5c', m);
  for (const s of [-0.9, 0, 0.9])
    l.box(
      'paint',
      [s - 0.04, 8.45, -0.04],
      [s + 0.04, 8.65, 0.04],
      '#3d6b6a',
      m,
    );
}

/** A globe lamp on a slim pole. */
export function globeLamp(
  l: Local,
  x: number,
  y: number,
  z: number,
  h = 4,
): void {
  l.box(
    'metal',
    [x - 0.05, y - 0.3, z - 0.05],
    [x + 0.05, y + h, z + 0.05],
    GREY,
  );
  l.add(
    'paint',
    GLOBE,
    '#f2f2ea',
    new Matrix4().compose(
      new Vector3(x, y + h + 0.16, z),
      new Quaternion(),
      new Vector3(0.2, 0.2, 0.2),
    ),
  );
}

/** A café parasol, `r` m to its eight tips: a pole, a shallow cone of cloth with a short valance, a round foot. */
export function parasol(
  l: Local,
  x: number,
  y: number,
  z: number,
  color: string,
  r = 1.6,
): void {
  l.box(
    'metal',
    [x - 0.025, y, z - 0.025],
    [x + 0.025, y + 2.75, z + 0.025],
    '#d8d6cf',
  );
  l.box(
    'concrete',
    [x - 0.25, y, z - 0.25],
    [x + 0.25, y + 0.09, z + 0.25],
    '#8f8b83',
  );
  const dark = `#${new Color(color).multiplyScalar(0.62).getHexString()}`;
  const tip = (k: number, h: number): V3 => {
    const a = (k / 8) * Math.PI * 2 + 0.2;
    return [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r];
  };
  const top: V3 = [x, y + 2.72, z];
  const uv = (p: V3): V2 => [p[0], p[2]];
  for (let k = 0; k < 8; k++) {
    const [a, b] = [tip(k, 2.18), tip(k + 1, 2.18)];
    const out: V3 = [(a[0] + b[0]) / 2 - x, 0.8, (a[2] + b[2]) / 2 - z];
    l.fan('paint', [a, b, top], color, out, uv);
    l.fan('paint', [a, b, top], dark, [-out[0], -out[1], -out[2]], uv);
    const [c, d] = [tip(k, 2.02), tip(k + 1, 2.02)];
    l.fan('paint', [a, b, d, c], color, [out[0], 0, out[2]], uv);
    l.fan('paint', [a, b, d, c], dark, [-out[0], 0, -out[2]], uv);
  }
}

/** A café table with four chairs round it. */
export function cafeTable(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
  color = '#e6e3da',
): void {
  const m = placeAt(x, y, z, yaw);
  l.box('paint', [-0.4, 0.7, -0.4], [0.4, 0.74, 0.4], color, m);
  l.box('metal', [-0.04, 0, -0.04], [0.04, 0.7, 0.04], '#5b5f62', m);
  l.box('metal', [-0.22, 0, -0.22], [0.22, 0.03, 0.22], '#5b5f62', m);
  for (let k = 0; k < 4; k++) {
    const c = placeAt(x, y, z, yaw + (k * Math.PI) / 2);
    l.box('paint', [-0.21, 0.42, 0.52], [0.21, 0.46, 0.94], '#6b4a33', c);
    l.box('paint', [-0.21, 0.5, 0.9], [0.21, 0.88, 0.94], '#6b4a33', c);
    for (const sx of [-0.18, 0.18])
      for (const sz of [0.55, 0.91])
        l.box(
          'metal',
          [sx - 0.015, 0, sz - 0.015],
          [sx + 0.015, 0.44, sz + 0.015],
          '#4b4e50',
          c,
        );
  }
}

/** Flowers in a box: low tufts of leaves along the piece's x (`half` m each way), blossom on some of them. */
export function flowers(
  l: Local,
  x: number,
  y: number,
  z: number,
  half: number,
  seed: number,
  blossom: readonly string[],
  r = 0.15,
): void {
  const n = Math.max(2, Math.round((half * 2) / (r * 1.15)));
  for (let k = 0; k < n; k++) {
    const h = hash3(k, seed, 7, 4099);
    const u = (h % 100) / 100;
    const v = ((h >>> 8) % 100) / 100;
    const s = r * (0.75 + 0.5 * u);
    const px = x - half + ((k + 0.5) * 2 * half) / n;
    const pz = z + (v - 0.5) * r;
    const put = (dy: number, size: number, color: string): void =>
      l.add(
        'leaf',
        TUFT,
        color,
        new Matrix4().compose(
          new Vector3(px, y + dy, pz),
          new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), u * 6),
          new Vector3(size, size * 0.8, size),
        ),
      );
    put(s * 0.4, s, ['#4a6330', '#55703a', '#3f5a2c'][h % 3]);
    if (v > 0.3) put(s * 0.95, s * 0.5, blossom[(h >>> 4) % blossom.length]);
  }
}
