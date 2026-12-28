import {
  CylinderGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import {
  box,
  cyl,
  mergeAll,
  rbox,
  type CarPartGeometry,
} from '../shared/car-parts';
import {
  Soup,
  clamp,
  lerp,
  roundedPoly,
  vtx,
  type P2,
  type V3,
} from '../shared/mesh-kit';
import * as B from '../zastava-101/blueprint';
import {
  bonnetY,
  buildZastavaBody,
  SEAT_DROP,
  sideX,
} from '../zastava-101/body';
import {
  bulb,
  dish,
  face,
  frame,
  plane,
  rrect,
  slab,
  walls,
  type Plane,
} from '../zastava-101/lamps';
import { uvFront, uvSide, uvTop } from '../zastava-101/paint';
import { uvRed, uvStrip } from './paint';

/**
 * Zastava 101 Rally Edition: the road car's shell (cars/zastava-101/body.ts, so its fixes carry over) with the rally
 * kit on it - wide bolt-on arches, air dam, splitter and canards, side skirts, diffuser and twin exhaust, rear wing,
 * the early round-lamp nose with four covered driving lamps, vents, roof scoop, roll cage, bucket seats and mud flaps.
 * Model space as the road car: +X left, +Y up from the ground, +Z forward.
 */

/** Outer face of the arch flares, and of the side skirts (half widths). */
const FLARE_X = 0.848;
const SKIRT_X = 0.812;

/** Bolt-on arch: outer outline on the body side (z, y), front bottom -> rear bottom, and the opening's radius. */
interface Flare {
  z: number;
  r: number;
  outline: P2[];
}
const FLARES: Flare[] = [
  {
    z: B.AXLE_F,
    r: 0.335,
    outline: [
      [1.37, 0.25],
      [1.355, 0.46],
      [1.27, 0.63],
      [1.14, 0.705],
      [0.8, 0.705],
      [0.67, 0.625],
      [0.565, 0.43],
      [0.55, 0.23],
    ],
  },
  {
    z: B.AXLE_R,
    r: 0.318,
    outline: [
      [-1.08, 0.23],
      [-1.095, 0.42],
      [-1.19, 0.59],
      [-1.31, 0.682],
      [-1.63, 0.682],
      [-1.76, 0.6],
      [-1.84, 0.44],
      [-1.86, 0.27],
    ],
  },
];

/** `n` points evenly spaced along an open polyline. */
function resample(pts: P2[], n: number): P2[] {
  const at = [0];
  for (let i = 1; i < pts.length; i++)
    at.push(
      at[i - 1] +
        Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]),
    );
  return Array.from({ length: n }, (_, k) => {
    const d = (k / (n - 1)) * at[at.length - 1];
    let i = 0;
    while (i + 2 < pts.length && at[i + 1] < d) i++;
    const t = clamp((d - at[i]) / (at[i + 1] - at[i]), 0, 1);
    return [
      lerp(pts[i][0], pts[i + 1][0], t),
      lerp(pts[i][1], pts[i + 1][1], t),
    ];
  });
}

const UP = new Vector3(0, 1, 0);
/** Round tube (or rod) from a to b. */
function tube(a: V3, b: V3, r: number, segs = 8): BufferGeometry {
  const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  const g = new CylinderGeometry(r, r, len, segs, 1);
  g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  const out = g.toNonIndexed();
  g.dispose();
  return out;
}

const flat = (g: BufferGeometry): BufferGeometry => {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  return out;
};

/** A flat plate: outline in a 2D space, `map(a, b, side)` puts its two faces (side 0 / 1) in the model. */
function plate(
  soup: Soup,
  outline: P2[],
  map: (a: number, b: number, side: number) => V3,
): void {
  const v = (a: number, b: number, side: number) => vtx(...map(a, b, side));
  for (const side of [0, 1]) soup.polygon(outline, [], (a, b) => v(a, b, side));
  outline.forEach(([a, b], i) => {
    const [c, d] = outline[(i + 1) % outline.length];
    soup.quad(v(a, b, 0), v(c, d, 0), v(c, d, 1), v(a, b, 1));
  });
}

/** Plate standing fore-and-aft at x, `t` thick: outline (z, y). */
const finPlate = (soup: Soup, outline: P2[], x: number, t: number) =>
  plate(soup, outline, (z, y, side) => [x + (side - 0.5) * t, y, z]);

interface Kit {
  paint: Soup;
  /** Painted parts whose UVs come from the roof's chart. */
  roof: Soup;
  trim: Soup;
  carbon: Soup;
  trimParts: BufferGeometry[];
  cage: BufferGeometry[];
  chrome: BufferGeometry[];
  lights: BufferGeometry[];
  interiorParts: BufferGeometry[];
  paintParts: BufferGeometry[];
  headDish: Soup;
  lensParts: BufferGeometry[];
  amberRefl: Soup;
  amberLens: Soup;
}

/** A part whose every vertex takes one atlas texel (red flaps and harness). */
function red(g: BufferGeometry): BufferGeometry {
  const at = g.getAttribute('uv');
  for (let i = 0; i < at.count; i++) at.setXY(i, uvRed[0], uvRed[1]);
  return g;
}

/** Map a part onto the atlas's top chart (plain paint up on the roof). */
function roofUvs(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position');
  const at = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) at.setXY(i, ...uvTop(p.getZ(i), p.getX(i)));
  return g;
}

function arches(k: Kit): void {
  for (const f of FLARES) {
    const outline = resample(f.outline, 34);
    for (const s of [1, -1]) {
      /** Body side at (z, y), clamped to where the side has one. */
      const skin = (z: number, y: number) =>
        sideX(z, clamp(y, B.lowerEdge(z), B.shoulder(z) - 0.03));
      /** Cross-section at one outline point: body -> crest -> lip of the opening. */
      const section = ([z, y]: P2) => {
        const dz = z - f.z;
        const dy = y - B.WHEEL_R;
        const d = Math.hypot(dz, dy);
        const lip: P2 = [f.z + (dz / d) * f.r, B.WHEEL_R + (dy / d) * f.r];
        const at = (t: number): P2 => [lerp(z, lip[0], t), lerp(y, lip[1], t)];
        const x0 = skin(z, y) - 0.006;
        const pts: V3[] = (
          [
            [0, x0],
            [0.07, lerp(x0, FLARE_X, 0.55)],
            [0.2, FLARE_X - 0.012],
            [0.45, FLARE_X],
            [0.86, FLARE_X],
            [1, FLARE_X - 0.008],
          ] as const
        ).map(([t, x]) => {
          const [pz, py] = at(t);
          return [s * x, py, pz];
        });
        const back: V3 = [s * (skin(...lip) - 0.03), lip[1], lip[0]];
        return { pts, back, at };
      };
      const secs = outline.map(section);
      k.paint.grid(
        secs.map(({ pts }) =>
          pts.map(([x, y, z]) => vtx(x, y, z, uvSide(s, z, y))),
        ),
        [s, 0.2, 0],
      );
      // Underside of the lip, and the two lower ends.
      k.trim.grid(secs.map(({ pts, back }) => [vtx(...pts[5]), vtx(...back)]));
      for (const e of [secs[0], secs[secs.length - 1]])
        for (let j = 0; j + 1 < e.pts.length; j++)
          k.trim.tri(vtx(...e.back), vtx(...e.pts[j]), vtx(...e.pts[j + 1]));
      // Rivets along the joint.
      for (const [z, y] of resample(f.outline, 14).slice(1, -1)) {
        const { at } = section([z, y]);
        const [pz, py] = at(0.16);
        k.chrome.push(cyl(0.0065, 0.012, 8, s * (FLARE_X - 0.02), py, pz, 'x'));
      }
    }
  }
  // Brake-duct louvres on the back of the rear arches.
  for (const s of [1, -1])
    for (let i = 0; i < 6; i++) {
      const y = 0.4 + i * 0.027;
      const z = -1.82 - (0.6 - y) * 0.14 + 0.012;
      k.trimParts.push(box(0.045, 0.012, 0.02, s * 0.795, y, z));
    }
}

function skirts(k: Kit): void {
  const profile: P2[] = [
    [0.69, 0.315],
    [0.775, 0.305],
    [SKIRT_X - 0.008, 0.28],
    [SKIRT_X, 0.215],
    [SKIRT_X - 0.012, 0.198],
  ];
  const zs = [0.6, 0.2, -0.2, -0.65, -1.12];
  for (const s of [1, -1]) {
    k.paint.grid(
      zs.map((z) => profile.map(([x, y]) => vtx(s * x, y, z, uvSide(s, z, y)))),
      [s, 0.6, 0],
    );
    k.carbon.grid(
      zs.map((z) => [
        vtx(s * (SKIRT_X - 0.012), 0.198, z),
        vtx(s * (SKIRT_X + 0.004), 0.19, z),
        vtx(s * (SKIRT_X + 0.004), 0.178, z),
        vtx(s * 0.69, 0.19, z),
      ]),
    );
  }
}

/** Half of the air dam's outline in plan (x, z), from beside the front wheel to the centre. */
const DAM: P2[] = [
  [0.8, 1.34],
  [0.8, 1.47],
  [0.775, 1.565],
  [0.71, 1.615],
  [0.6, 1.64],
  [0.3, 1.652],
  [0, 1.655],
];

function airDam(k: Kit): void {
  const path: P2[] = [
    ...DAM,
    ...DAM.slice(0, -1)
      .reverse()
      .map(([x, z]): P2 => [-x, z]),
  ];
  // Cross-section: [inset from the outline, height]; the top shelf runs back to the nose panel.
  const section: P2[] = [
    [0.03, 0.165],
    [0, 0.185],
    [0, 0.355],
    [0.014, 0.378],
    [0.15, 0.4],
  ];
  k.paint.grid(
    path.map(([x, z]) =>
      section.map(([inset, y]) => {
        // Inset towards the car: sideways on the ends, backwards across the front.
        const end = clamp((1.62 - z) / 0.12, 0, 1);
        const px = x - Math.sign(x) * inset * end;
        const pz = z - inset * (1 - end);
        return vtx(px, y, pz, uvFront(px, y));
      }),
    ),
    [0, 0.1, 1],
  );
  // Radiator intake in the middle, brake ducts at the corners.
  const front = plane([0, 0, 1.656], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
  const intake = rrect(0, 0.278, 0.6, 0.108, 0.018);
  frame(
    k.trim,
    front,
    rrect(0, 0.278, 0.63, 0.132, 0.026),
    intake,
    -0.004,
    0.004,
    -0.002,
  );
  // A core behind a coarse stone guard.
  face(k.trim, front, intake, [], -0.001);
  for (let i = -9; i <= 9; i++)
    k.trimParts.push(box(0.004, 0.108, 0.004, i * 0.031, 0.278, 1.657));
  for (let i = -1; i <= 1; i++)
    k.trimParts.push(box(0.6, 0.004, 0.004, 0, 0.278 + i * 0.027, 1.658));
  for (const s of [1, -1])
    face(k.trim, front, rrect(s * 0.54, 0.235, 0.13, 0.048, 0.01), [], 0.003);
  // Tow strap.
  k.paintParts.push(red(box(0.04, 0.1, 0.012, -0.44, 0.235, 1.663)));
  // Splitter: a carbon plate under the dam, proud of it all round.
  const lip: P2[] = [
    [0.83, 1.335],
    [0.845, 1.52],
    [0.815, 1.62],
    [0.72, 1.685],
    [0.45, 1.712],
    [0, 1.72],
  ];
  const outline: P2[] = [
    ...lip,
    ...lip
      .slice(0, -1)
      .reverse()
      .map(([x, z]): P2 => [-x, z]),
    [-0.72, 1.335],
    [-0.6, 1.5],
    [0.6, 1.5],
    [0.72, 1.335],
  ];
  plate(k.carbon, outline, (x, z, side) => [x, 0.145 + side * 0.018, z]);
  // Canards: two on each corner, rising towards the rear.
  for (const s of [1, -1])
    for (const [y, out] of [
      [0.215, 0.085],
      [0.32, 0.07],
    ])
      plate(
        k.carbon,
        [
          [0.77, 1.6],
          [0.8 + out, 1.45],
          [0.8 + out, 1.37],
          [0.77, 1.38],
        ],
        (x, z, side) => [s * x, y + (1.6 - z) * 0.32 + side * 0.008, z],
      );
}

/** Height of the hatch's surface near its sides (what the wing's legs stand on). */
const deck = (z: number) => B.hatchEdge(z) - 0.01;

function rearEnd(k: Kit): void {
  // Diffuser: a floor with strakes, two tail pipes in the middle.
  plate(
    k.carbon,
    [
      [-0.58, -1.9],
      [0.58, -1.9],
      [0.58, -2.2],
      [-0.58, -2.2],
    ],
    (x, z, side) => [x, 0.255 + (-1.9 - z) * 0.14 + side * 0.012, z],
  );
  for (const x of [-0.56, -0.38, -0.2, 0.2, 0.38, 0.56])
    finPlate(
      k.carbon,
      [
        [-1.9, 0.265],
        [-2.215, 0.305],
        [-2.215, 0.17],
        [-2.02, 0.185],
      ],
      x,
      0.01,
    );
  plate(
    k.carbon,
    [
      [-0.58, 0.29],
      [0.58, 0.29],
      [0.58, 0.345],
      [-0.58, 0.345],
    ],
    (x, y, side) => [x, y, -2.12 - side * 0.02],
  );
  for (const x of [0.056, -0.056]) {
    k.chrome.push(cyl(0.046, 0.14, 18, x, 0.275, -2.185, 'z', true));
    const rim = new TorusGeometry(0.043, 0.005, 6, 20);
    rim.translate(x, 0.275, -2.255);
    k.chrome.push(flat(rim));
    k.trimParts.push(cyl(0.04, 0.004, 16, x, 0.275, -2.2, 'z'));
  }
  // Lip on the tail edge.
  plate(
    k.carbon,
    [
      [-2.06, 0.766],
      [-2.138, 0.8],
      [-2.14, 0.786],
      [-2.1, 0.752],
    ],
    (z, y, side) => [(side - 0.5) * 1.1, y, z],
  );
  // Rear wing: two legs off the hatch, end plates, blade with a gurney flap.
  for (const s of [1, -1]) {
    finPlate(
      k.carbon,
      [
        [-1.78, deck(-1.78)],
        [-1.985, 1.11],
        [-2.175, 1.14],
        [-2.09, 0.97],
        [-2.02, deck(-2.02)],
      ],
      s * 0.605,
      0.018,
    );
    finPlate(
      k.carbon,
      roundedPoly(
        [
          [-1.905, 1.06],
          [-2.235, 1.085],
          [-2.235, 1.228],
          [-1.99, 1.222],
        ],
        0.015,
        3,
      ),
      s * 0.708,
      0.012,
    );
  }
  const foil: P2[] = [
    [-1.93, 1.11],
    [-1.958, 1.13],
    [-2.07, 1.152],
    [-2.2, 1.178],
    [-2.2, 1.17],
    [-2.07, 1.124],
    [-1.958, 1.102],
  ];
  plate(k.carbon, foil, (z, y, side) => [(side - 0.5) * 1.41, y, z]);
  k.trimParts.push(box(1.41, 0.022, 0.004, 0, 1.188, -2.2));
}

/** Point of the leaning nose face: a = x, b = up the face from y = 0.6, d = out of it. */
function nosePlane(): Plane {
  const cl = Math.cos(B.NOSE_LEAN);
  const sl = Math.sin(B.NOSE_LEAN);
  return plane(
    [0, 0.6, B.Z_TIP - B.noseSetback(0.6)],
    [1, 0, 0],
    [0, cl, sl],
    [0, -sl, cl],
  );
}
const noseZ = (y: number) => B.Z_TIP - B.noseSetback(y);

/** A covered driving lamp facing forward, its face at z. */
function spotLamp(k: Kit, x: number, y: number, z: number): void {
  const r = 0.087;
  const back = new SphereGeometry(r, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  back.rotateX(-Math.PI / 2);
  back.scale(1, 1, 0.75);
  back.translate(x, y, z - 0.035);
  k.trimParts.push(flat(back), cyl(r, 0.036, 22, x, y, z - 0.018, 'z', true));
  const ring = new TorusGeometry(r - 0.003, 0.006, 6, 26);
  ring.translate(x, y, z);
  k.trimParts.push(flat(ring));
  // The white cover, gently domed, with a blank black mark.
  const cover = new SphereGeometry(
    r - 0.006,
    24,
    6,
    0,
    Math.PI * 2,
    0,
    Math.PI / 2,
  );
  cover.rotateX(Math.PI / 2);
  cover.scale(1, 1, 0.22);
  cover.translate(x, y, z);
  k.cage.push(flat(cover));
  k.trimParts.push(rbox(0.04, 0.032, 0.006, 0.008, x - 0.014, y, z + 0.018));
  k.trimParts.push(box(0.034, 0.008, 0.004, x + 0.03, y, z + 0.016));
}

function nose(k: Kit): void {
  const n = nosePlane();
  const nb = (y: number) => (y - 0.6) / Math.cos(B.NOSE_LEAN);
  const gB0 = nb(B.GRILLE_Y0);
  const gB1 = nb(B.GRILLE_Y1);
  const gC = (gB0 + gB1) / 2;
  const gH = gB1 - gB0;
  const opening = rrect(0, gC, 2 * B.GRILLE_X, gH, 0);
  walls(
    k.paint,
    { ...n, uv: ([x, y]) => uvFront(x, y) },
    opening,
    -0.012,
    0,
    true,
  );
  const surround = rrect(0, gC, 2 * B.GRILLE_X - 0.012, gH - 0.012, 0.07);
  face(k.trim, n, opening, [surround], -0.008);
  walls(k.trim, n, surround, -0.008, -0.05, true);
  face(k.trim, n, surround, [], -0.05);
  for (let i = 1; i < 10; i++) {
    const b = lerp(gC - gH / 2 + 0.008, gC + gH / 2 - 0.008, i / 10);
    slab(k.trim, n, -0.4, 0.4, b - 0.003, b + 0.003, -0.044, -0.016);
  }
  // Blank shield in the middle.
  const shield = rrect(0, gC, 0.048, 0.07, 0.012);
  const shieldIn = rrect(0, gC, 0.036, 0.056, 0.008);
  walls(k.trim, n, shield, -0.04, -0.008);
  const chrome = new Soup();
  face(chrome, n, shield, [shieldIn], -0.008);
  walls(chrome, n, shieldIn, -0.008, -0.012, true);
  k.chrome.push(chrome.geometry(30));
  face(k.trim, n, shieldIn, [], -0.012);
  for (const s of [1, -1]) {
    // Round headlamp: chrome ring, reflector and bulb, domed glass.
    const x = s * 0.497;
    const y = 0.6 + gC * Math.cos(B.NOSE_LEAN);
    const z = noseZ(y);
    dish(k.headDish, n, x, gC, 0.15, 0.15, 0.075, -0.006, 0.042, 5);
    const ring = new TorusGeometry(0.08, 0.008, 8, 30);
    ring.rotateX(-B.NOSE_LEAN);
    ring.translate(x, y, z);
    k.chrome.push(flat(ring));
    k.lights.push(bulb(n, x, gC, -0.032, 0.012));
    const lens = new SphereGeometry(0.13, 24, 6, 0, Math.PI * 2, 0, 0.617);
    lens.rotateX(Math.PI / 2 - B.NOSE_LEAN);
    const out = 0.004 - 0.106;
    lens.translate(x, y - out * Math.sin(B.NOSE_LEAN), z + out);
    k.lensParts.push(flat(lens));
    // Indicator outboard of the grille.
    const ix = s * 0.63;
    frame(
      k.trim,
      n,
      rrect(ix, gC, 0.072, 0.122, 0.014),
      rrect(ix, gC, 0.06, 0.108, 0.01),
      -0.02,
      0.01,
      0.003,
    );
    const ribs = { along: 'b' as const, pitch: 0.008, amp: 0.001 };
    slab(
      k.amberRefl,
      n,
      ix - 0.03,
      ix + 0.03,
      gC - 0.054,
      gC + 0.054,
      -0.004,
      0.003,
    );
    slab(
      k.amberLens,
      n,
      ix - 0.03,
      ix + 0.03,
      gC - 0.054,
      gC + 0.054,
      0.003,
      0.012,
      ribs,
    );
    // The four driving lamps: two over the grille, two lower on brackets over the dam.
    spotLamp(k, s * 0.252, y, noseZ(y) + 0.075);
    spotLamp(k, s * 0.375, 0.445, 1.655);
    k.trimParts.push(
      tube([s * 0.375, 0.37, 1.63], [s * 0.375, 0.4, 1.6], 0.012),
      tube(
        [s * 0.252, y - 0.085, noseZ(y)],
        [s * 0.252, y - 0.07, noseZ(y) + 0.05],
        0.01,
      ),
    );
  }
  // Cooling slots under the grille.
  for (const x of [-0.195, -0.065, 0.065, 0.195])
    face(
      k.trim,
      plane([0, 0.47, noseZ(0.47) + 0.003], [1, 0, 0], [0, 1, 0], [0, 0, 1]),
      rrect(x, 0, 0.1, 0.028, 0.012),
      [],
      0,
    );
}

/** A patch of a surface y = at(x, z), `lift` above it. */
function patch(
  soup: Soup,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  lift: number,
  at: (x: number, z: number) => number,
): void {
  soup.grid(
    [z1, (z0 + z1) / 2, z0].map((z) =>
      [x0, (x0 + x1) / 2, x1].map((x) => vtx(x, at(x, z) + lift, z)),
    ),
    [0, 1, 0],
  );
}

/** Raised scoop: a wedge with its mouth at the front. */
function scoop(
  soup: Soup,
  dark: Soup,
  x: number,
  w: number,
  zFront: number,
  zBack: number,
  h: number,
  yFront: number,
  yBack: number,
): void {
  finPlate(
    soup,
    [
      [zFront, yFront],
      [zFront, yFront + h],
      [zBack, yBack + 0.004],
      [zBack, yBack - 0.004],
    ],
    x,
    w,
  );
  dark.quad(
    vtx(x - w * 0.42, yFront + h * 0.18, zFront + 0.002),
    vtx(x + w * 0.42, yFront + h * 0.18, zFront + 0.002),
    vtx(x + w * 0.42, yFront + h * 0.8, zFront + 0.002),
    vtx(x - w * 0.42, yFront + h * 0.8, zFront + 0.002),
  );
}

function topSide(k: Kit): void {
  for (const s of [1, -1]) {
    // Bonnet louvres near the front corners.
    const [x0, x1] = s > 0 ? [0.445, 0.605] : [-0.605, -0.445];
    patch(k.trim, x0, x1, 0.93, 1.24, 0.003, bonnetY);
    for (let i = 0; i < 7; i++) {
      const z = 0.95 + i * 0.043;
      patch(k.carbon, x0 + 0.01, x1 - 0.01, z, z + 0.02, 0.011, bonnetY);
    }
    // Small scoops by the scuttle.
    scoop(
      k.carbon,
      k.trim,
      s * 0.27,
      0.16,
      0.81,
      0.69,
      0.028,
      bonnetY(0.27, 0.81),
      bonnetY(0.27, 0.69),
    );
    // Bonnet pins.
    const y = bonnetY(0.55, 1.42);
    k.chrome.push(
      cyl(0.022, 0.004, 14, s * 0.55, y + 0.003, 1.42, 'y'),
      tube([s * 0.55, y, 1.42], [s * 0.55, y + 0.022, 1.42], 0.004),
    );
  }
  // Roof scoop and aerial.
  scoop(
    k.roof,
    k.trim,
    0,
    0.19,
    0.08,
    -0.13,
    0.038,
    B.centre(0.08) - 0.003,
    B.centre(-0.13),
  );
  k.trimParts.push(
    cyl(0.014, 0.012, 10, 0, B.centre(-0.22) + 0.004, -0.22, 'y'),
    tube([0, B.centre(-0.22), -0.22], [0, 1.66, -0.4], 0.0035, 5),
  );
  // Windscreen sun strip: just in front of the glass, along its top.
  const [s0, s1] = B.SCREEN;
  const [a0, a1] = B.A_PILLAR;
  const fs = [0.79, 0.86, 0.93];
  const us = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
  k.paint.grid(
    fs.map((f, j) => {
      // The screen's surface as body.ts builds it (a crowned line from pillar to pillar).
      const z = lerp(a0[0], a1[0], f);
      const y = lerp(a0[1], a1[1], f);
      const cz = lerp(s0[0], s1[0], f);
      const cy = lerp(s0[1], s1[1], f);
      const half = B.cabinX(z, y) * 0.945;
      return us.map((u) => {
        const a = Math.abs(u) * 0.945;
        const px = u * half;
        const py = y + (cy - y) * (1 - a ** 2) + 0.0005;
        const pz = z + (cz - z) * (1 - a * a) + 0.001;
        // The reader, in front of the car, sees the car's right (-x) on their left.
        return vtx(px, py, pz, uvStrip((u + 1) / 2, 1 - j / (fs.length - 1)));
      });
    }),
    [0, 0.71, 0.7],
  );
}

function cabin(k: Kit): void {
  const R = 0.021;
  const run = (...pts: V3[]) => {
    for (let i = 0; i + 1 < pts.length; i++)
      k.cage.push(tube(pts[i], pts[i + 1], R));
    for (const p of pts) {
      const g = new SphereGeometry(R, 8, 6);
      g.translate(...p);
      k.cage.push(flat(g));
    }
  };
  for (const s of [1, -1]) {
    // Front leg up the A pillar, roof bar back, main hoop, rear stay, door bars.
    run(
      [s * 0.63, 0.37, 0.47],
      [s * 0.64, 0.86, 0.45],
      [s * 0.53, 1.27, 0.08],
      [s * 0.54, 1.285, -0.57],
      [s * 0.6, 0.9, -0.59],
      [s * 0.61, 0.37, -0.6],
    );
    run([s * 0.53, 1.27, -0.59], [s * 0.53, 0.9, -1.45]);
    run([s * 0.645, 0.8, 0.44], [s * 0.62, 0.52, -0.57]);
    run([s * 0.645, 0.5, 0.44], [s * 0.63, 0.8, -0.57]);
    // The cross behind the seats, seen through the rear screen.
    run([s * 0.53, 1.26, -0.6], [-s * 0.53, 0.9, -1.4]);
  }
  run([-0.53, 1.27, 0.08], [0.53, 1.27, 0.08]);
  run([-0.54, 1.285, -0.57], [0.54, 1.285, -0.57]);
  run([0.53, 1.27, 0.08], [-0.54, 1.285, -0.57]);
  run([-0.6, 0.9, -0.6], [0.6, 0.9, -0.6]);
  // Bucket seats, as low as the road car's rally fit, with harness straps.
  for (const x of [0.34, -0.34]) {
    const d = SEAT_DROP;
    k.interiorParts.push(
      rbox(0.4, 0.11, 0.46, 0.04, x, 0.49 - d, -0.16),
      rbox(0.4, 0.62, 0.08, 0.035, x, 0.81 - d, -0.46, -0.2),
      rbox(0.22, 0.19, 0.08, 0.035, x, 1.17 - d, -0.53, -0.2),
    );
    for (const e of [1, -1])
      k.interiorParts.push(
        rbox(0.07, 0.16, 0.44, 0.03, x + e * 0.21, 0.53 - d, -0.15),
        rbox(0.075, 0.46, 0.15, 0.035, x + e * 0.2, 0.8 - d, -0.42, -0.2),
        rbox(0.055, 0.2, 0.13, 0.025, x + e * 0.13, 1.15 - d, -0.49, -0.2),
      );
    for (const e of [0.075, -0.075])
      k.paintParts.push(
        red(box(0.045, 0.46, 0.006, x + e, 0.86 - d, -0.415, -0.2)),
      );
  }
  // Rear wheel housings, closed over the coil-overs (seen through the rear windows).
  for (const s of [1, -1])
    k.interiorParts.push(rbox(0.23, 0.2, 0.66, 0.06, s * 0.6, 0.6, -1.45));
  // Mud flaps behind all four wheels.
  for (const s of [1, -1])
    for (const [z, y0, y1] of [
      [0.55, 0.11, 0.3],
      [-1.875, 0.1, 0.33],
    ])
      k.paintParts.push(
        red(box(0.2, y1 - y0, 0.014, s * 0.73, (y0 + y1) / 2, z, 0.08)),
      );
}

export function buildZastavaRallyBody(): {
  paint: BufferGeometry;
  parts: CarPartGeometry;
} {
  const base = buildZastavaBody(true);
  const k: Kit = {
    paint: new Soup(),
    roof: new Soup(),
    trim: new Soup(),
    carbon: new Soup(),
    trimParts: [],
    cage: [],
    chrome: [],
    lights: [],
    interiorParts: [],
    paintParts: [],
    headDish: new Soup(),
    lensParts: [],
    amberRefl: new Soup(),
    amberLens: new Soup(),
  };
  arches(k);
  skirts(k);
  airDam(k);
  rearEnd(k);
  nose(k);
  topSide(k);
  cabin(k);
  const p = base.parts;
  const add = (
    a: BufferGeometry | undefined,
    ...more: BufferGeometry[]
  ): BufferGeometry => mergeAll(a ? [a, ...more] : more);
  return {
    paint: mergeAll([
      base.paint,
      k.paint.geometry(35),
      roofUvs(k.roof.geometry(30)),
      ...k.paintParts,
    ]),
    parts: {
      ...p,
      trim: add(p.trim, k.trim.geometry(40), ...k.trimParts),
      carbon: add(p.carbon, k.carbon.geometry(30)),
      lights: add(p.lights, ...k.lights),
      interior: add(p.interior, ...k.interiorParts),
      cage: add(p.cage, ...k.cage),
      chrome: add(p.chrome, ...k.chrome),
      headReflector: add(p.headReflector, k.headDish.geometry(30)),
      lens: add(p.lens, ...k.lensParts),
      amberReflector: add(p.amberReflector, k.amberRefl.geometry(20)),
      amberLens: add(p.amberLens, k.amberLens.geometry(30)),
      amber: p.amber,
    },
  };
}
