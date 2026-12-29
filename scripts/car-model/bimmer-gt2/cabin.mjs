/**
 * The Bimmer GT2's race cabin, our own geometry (the source model is an empty shell): lined shell, floor and bulkheads,
 * roll cage, dash with its display, bucket seat with belts, steering wheel.
 *
 *   node scripts/car-model/bimmer-gt2/cabin.mjs [car.glb]      (after stl-to-glb.mjs; default the game's bimmer_gt2.glb)
 *
 * Adds its parts to the GLB as materials the game already has. Sizes are model space, metres (+x left, +y up, +z nose);
 * the driver's seat and wheel here are `model.cockpit` in cars/bimmer-gt2/bimmer-gt2.ts. It does not run twice on one
 * file: rebuild with stl-to-glb.mjs first.
 */
import fs from 'node:fs';
import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CurvePath,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  LineCurve3,
  Matrix4,
  QuadraticBezierCurve3,
  Shape,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const file = process.argv[2] ?? 'public/models/cars/bimmer_gt2.glb';

/** Driver (left) and the wheel: keep in step with `model.cockpit`. */
const SEAT_X = 0.37;
const WHEEL = { at: [SEAT_X, 0.79, 0.2], r: 0.16, tilt: 14 };

// ---- shapes -----------------------------------------------------------------------------------------------------

const parts = new Map();
/** Keep a geometry's triangles under a part name. */
function add(name, geometry, matrix) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (matrix) g.applyMatrix4(matrix);
  const to = parts.get(name) ?? { position: [], normal: [] };
  for (const v of g.getAttribute('position').array) to.position.push(v);
  for (const v of g.getAttribute('normal').array) to.normal.push(v);
  parts.set(name, to);
}

const V = (p) => new Vector3(...p);

/** A polyline with its corners rounded by `r`, as a curve. */
function path(points, r = 0.07) {
  const out = new CurvePath();
  let from = V(points[0]);
  for (let i = 1; i + 1 < points.length; i++) {
    const [a, b, c] = [V(points[i - 1]), V(points[i]), V(points[i + 1])];
    const t = Math.min(r, a.distanceTo(b) * 0.45, c.distanceTo(b) * 0.45);
    const s = b.clone().add(a.sub(b).setLength(t));
    const e = b.clone().add(c.sub(b).setLength(t));
    out.add(new LineCurve3(from, s));
    out.add(new QuadraticBezierCurve3(s, b, e));
    from = e;
  }
  out.add(new LineCurve3(from, V(points[points.length - 1])));
  return out;
}

/** A tube along a polyline, its ends capped. */
function tube(name, points, radius, sides = 10, corner = 0.07) {
  const curve = path(points, corner);
  const steps = Math.max(2, Math.ceil(curve.getLength() / 0.035));
  add(name, new TubeGeometry(curve, steps, radius, sides));
  for (const [at, next] of [
    [points[0], points[1]],
    [points[points.length - 1], points[points.length - 2]],
  ]) {
    const axis = V(at).sub(V(next)).normalize();
    const cap = new CylinderGeometry(radius, radius, 0.002, sides);
    const m = new Matrix4().makeBasis(...basis(axis)).setPosition(V(at));
    add(name, cap, m);
  }
}

/** Right-handed axes with `y` as the second one. */
function basis(y) {
  const x = new Vector3(0, 0, 1).cross(y);
  if (x.lengthSq() < 1e-6) x.set(1, 0, 0).cross(y);
  x.normalize();
  return [x, y.clone(), x.clone().cross(y)];
}

/** A rounded box: centre, size, lean about x (rad). */
function box(name, at, size, lean = 0, radius = 0.008) {
  const g =
    radius > 0
      ? new RoundedBoxGeometry(...size, 1, Math.min(radius, ...size) / 2.01)
      : new BoxGeometry(...size);
  add(name, g, new Matrix4().makeRotationX(lean).setPosition(V(at)));
}

/** A side profile [[z, y], ...] extruded across x from `x0` to `x1`, with a small bevel. */
function prism(name, profile, x0, x1, bevel = 0.006) {
  const shape = new Shape(profile.map(([z, y]) => new Vector2(z, y)));
  const g = new ExtrudeGeometry(shape, {
    depth: Math.max(0.001, x1 - x0 - 2 * bevel),
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
    steps: 1,
  });
  // The shape's (x, y) are (z, y); its depth runs along the car's x.
  g.applyMatrix4(
    new Matrix4().set(0, 0, 1, x0 + bevel, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1),
  );
  // That swap mirrors the shape: turn every triangle back.
  const soup = g.index ? g.toNonIndexed() : g;
  const p = soup.getAttribute('position').array;
  for (let i = 0; i < p.length; i += 9)
    for (let k = 0; k < 3; k++)
      [p[i + 3 + k], p[i + 6 + k]] = [p[i + 6 + k], p[i + 3 + k]];
  soup.computeVertexNormals();
  add(name, soup);
}

/** A flat strap along points, `width` across x. */
function strap(name, points, width, thick = 0.005) {
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [V(points[i - 1]), V(points[i])];
    const along = b.clone().sub(a);
    const length = along.length();
    along.normalize();
    const across = new Vector3(1, 0, 0)
      .addScaledVector(along, -along.x)
      .normalize();
    const m = new Matrix4()
      .makeBasis(across, along, across.clone().cross(along))
      .setPosition(a.add(b).multiplyScalar(0.5));
    add(name, new BoxGeometry(width, length + 0.004, thick), m);
  }
}

// ---- floor and bulkheads ----------------------------------------------------------------------------------------

/** Flat floor, firewall, the wall behind the seat and the deck under the rear window. */
function shell() {
  prism(
    'carbonmatte',
    [
      [-0.98, 0.22],
      [0.9, 0.22],
      [0.9, 0.245],
      [-0.98, 0.245],
    ],
    -0.84,
    0.84,
  );
  // tunnel over the prop shaft
  prism(
    'carbonmatte',
    [
      [-0.96, 0.23],
      [0.88, 0.23],
      [0.88, 0.5],
      [0.45, 0.44],
      [-0.96, 0.36],
    ],
    -0.13,
    0.13,
  );
  // firewall
  box('carbonmatte', [0, 0.45, 0.9], [1.66, 0.44, 0.02]);
  // wall behind the seat and the deck to the rear window
  box('interior', [0, 0.51, -0.99], [1.68, 0.56, 0.02]);
  prism(
    'interior',
    [
      [-0.99, 0.77],
      [-0.99, 0.79],
      [-1.45, 0.91],
      [-1.95, 0.9],
      [-1.95, 0.88],
      [-1.45, 0.89],
    ],
    -0.72,
    0.72,
    0.004,
  );
  // door cards, which also hide the light through the skin's panel splits, and a bin at the foot
  for (const s of [1, -1]) {
    box('carbonmatte', [s * 0.795, 0.515, -0.07], [0.012, 0.57, 1.5]);
    box('carbonmatte', [s * 0.77, 0.34, 0.08], [0.04, 0.13, 0.95]);
  }
}

// ---- roll cage --------------------------------------------------------------------------------------------------

function cage() {
  const R = 0.022;
  const both = (points, r = R) => {
    for (const s of [1, -1])
      tube(
        'cage',
        points.map(([x, y, z]) => [s * x, y, z]),
        r,
      );
  };
  // main hoop behind the seat
  tube(
    'cage',
    [
      [0.67, 0.23, -0.82],
      [0.66, 0.86, -0.82],
      [0.52, 1.22, -0.82],
      [-0.52, 1.22, -0.82],
      [-0.66, 0.86, -0.82],
      [-0.67, 0.23, -0.82],
    ],
    R,
    10,
    0.11,
  );
  // front legs: along the roof edge, down the screen pillar to the floor
  both([
    [0.52, 1.22, -0.82],
    [0.5, 1.21, -0.1],
    [0.64, 0.95, 0.46],
    [0.71, 0.8, 0.66],
    [0.72, 0.23, 0.72],
  ]);
  tube(
    'cage',
    [
      [0.5, 1.205, -0.1],
      [-0.5, 1.205, -0.1],
    ],
    R,
  );
  // roof and hoop diagonals, harness bar, dash bar
  tube(
    'cage',
    [
      [0.51, 1.22, -0.82],
      [-0.49, 1.2, -0.11],
    ],
    R * 0.85,
  );
  tube(
    'cage',
    [
      [0.66, 0.3, -0.83],
      [-0.51, 1.21, -0.83],
    ],
    R * 0.85,
  );
  tube(
    'cage',
    [
      [0.66, 0.84, -0.82],
      [-0.66, 0.84, -0.82],
    ],
    R * 0.85,
  );
  tube(
    'cage',
    [
      [0.71, 0.68, 0.68],
      [-0.71, 0.68, 0.68],
    ],
    R * 0.85,
  );
  // rear stays to the deck
  both([
    [0.5, 1.22, -0.84],
    [0.56, 0.86, -1.34],
  ]);
  // door bars, crossed
  both(
    [
      [0.7, 0.34, 0.71],
      [0.76, 0.56, 0],
      [0.68, 0.76, -0.81],
    ],
    R * 0.9,
  );
  both(
    [
      [0.7, 0.72, 0.69],
      [0.745, 0.54, 0],
      [0.68, 0.32, -0.81],
    ],
    R * 0.9,
  );
}

// ---- dash -------------------------------------------------------------------------------------------------------

function dash() {
  // flocked top under the screen
  prism(
    'interior',
    [
      [0.46, 0.66],
      [0.9, 0.66],
      [0.9, 0.82],
      [0.76, 0.85],
      [0.5, 0.845],
      [0.45, 0.81],
    ],
    -0.72,
    0.72,
    0.012,
  );
  // binnacle and data display in front of the driver
  prism(
    'carbonmatte',
    [
      [0.4, 0.83],
      [0.56, 0.83],
      [0.56, 0.905],
      [0.5, 0.92],
      [0.41, 0.9],
    ],
    SEAT_X - 0.13,
    SEAT_X + 0.13,
    0.008,
  );
  box('gloss', [SEAT_X, 0.868, 0.395], [0.17, 0.06, 0.008], 0.12, 0.004);
  for (let i = 0; i < 9; i++)
    box(
      i < 4 ? 'flagblue' : i < 7 ? 'amber' : 'flagred',
      [SEAT_X + 0.06 - i * 0.015, 0.906, 0.402],
      [0.009, 0.006, 0.006],
      0,
      0,
    );
  // centre console with its switch panel, down to the tunnel
  prism(
    'carbonmatte',
    [
      [0.36, 0.44],
      [0.6, 0.45],
      [0.6, 0.72],
      [0.45, 0.72],
    ],
    -0.14,
    0.15,
    0.008,
  );
  const lean = Math.atan2(0.09, 0.28);
  const on = (x, t, out = 0.012) => [x, 0.44 + 0.28 * t, 0.36 + 0.09 * t - out];
  box('lamphousing', on(0.005, 0.5, 0.004), [0.24, 0.24, 0.008], lean, 0.004);
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < 4; col++) {
      const x = 0.085 - col * 0.053;
      const t = 0.24 + row * 0.25;
      if (row === 2)
        box(
          ['flagred', 'amber', 'gloss', 'flagblue'][col],
          on(x, t),
          [0.028, 0.028, 0.012],
          lean,
        );
      else box('steel', on(x, t, 0.018), [0.009, 0.026, 0.02], lean - 0.3, 0);
    }
  // extinguisher on the passenger's floor
  tube(
    'flagred',
    [
      [-0.6, 0.31, 0.42],
      [-0.28, 0.31, 0.42],
    ],
    0.062,
    16,
  );
  for (const x of [-0.54, -0.34])
    tube(
      'steel',
      [
        [x - 0.012, 0.31, 0.42],
        [x + 0.012, 0.31, 0.42],
      ],
      0.065,
      16,
    );
  tube(
    'gloss',
    [
      [-0.28, 0.31, 0.42],
      [-0.22, 0.31, 0.42],
    ],
    0.022,
  );
  // electronics box beside the passenger's footwell
  box('lamphousing', [-0.46, 0.3, 0.72], [0.3, 0.1, 0.2]);
  // rear-view mirror on the header bar
  box('gloss', [0.02, 1.15, -0.06], [0.22, 0.055, 0.03], 0, 0.02);
  tube(
    'gloss',
    [
      [0.02, 1.16, -0.07],
      [0.02, 1.2, -0.1],
    ],
    0.008,
  );
}

// ---- seat -------------------------------------------------------------------------------------------------------

function seat() {
  const x = SEAT_X;
  // carbon bucket: base and back in one shell, side bolsters, head wings
  prism(
    'carbonmatte',
    [
      [0.04, 0.27],
      [0.04, 0.34],
      [-0.05, 0.34],
      [-0.36, 0.3],
      [-0.44, 0.34],
      [-0.52, 0.62],
      [-0.63, 1.05],
      [-0.73, 1.07],
      [-0.73, 0.95],
      [-0.55, 0.27],
    ],
    x - 0.18,
    x + 0.18,
    0.02,
  );
  for (const s of [-1, 1]) {
    const [a, b] = [x + s * 0.18, x + s * 0.225].sort((p, q) => p - q);
    prism(
      'carbonmatte',
      [
        [-0.04, 0.27],
        [-0.04, 0.4],
        [-0.28, 0.42],
        [-0.39, 0.56],
        [-0.44, 0.68],
        [-0.52, 0.78],
        [-0.58, 0.84],
        [-0.66, 0.84],
        [-0.55, 0.27],
      ],
      a,
      b,
      0.018,
    );
    const [c, d] = [x + s * 0.14, x + s * 0.19].sort((p, q) => p - q);
    prism(
      'carbonmatte',
      [
        [-0.56, 0.88],
        [-0.53, 0.94],
        [-0.55, 1.05],
        [-0.63, 1.08],
        [-0.72, 1.06],
        [-0.65, 0.88],
      ],
      c,
      d,
      0.016,
    );
    // padding on the bolsters
    box('interior', [x + s * 0.165, 0.4, -0.2], [0.05, 0.08, 0.24], 0, 0.03);
    box(
      'interior',
      [x + s * 0.165, 0.62, -0.485],
      [0.05, 0.3, 0.06],
      -0.25,
      0.03,
    );
  }
  // cushions
  box('interior', [x, 0.325, -0.19], [0.28, 0.05, 0.33], -0.1, 0.03);
  box('interior', [x, 0.56, -0.478], [0.27, 0.34, 0.05], -0.25, 0.03);
  box('interior', [x, 0.88, -0.56], [0.25, 0.22, 0.05], -0.22, 0.03);
  box('interior', [x, 1.01, -0.6], [0.2, 0.09, 0.05], -0.2, 0.03);
  // six-point belts: shoulders from the harness bar, laps, crotch
  for (const s of [-1, 1]) {
    strap(
      'flagred',
      [
        [x + s * 0.08, 0.86, -0.8],
        [x + s * 0.075, 0.99, -0.62],
        [x + s * 0.07, 0.9, -0.525],
        [x + s * 0.07, 0.68, -0.475],
        [x + s * 0.045, 0.44, -0.39],
      ],
      0.05,
    );
    strap(
      'flagred',
      [
        [x + s * 0.17, 0.33, -0.33],
        [x + s * 0.04, 0.38, -0.3],
      ],
      0.05,
    );
  }
  strap(
    'flagred',
    [
      [x, 0.34, -0.08],
      [x, 0.39, -0.28],
    ],
    0.045,
  );
  box('steel', [x, 0.392, -0.305], [0.065, 0.05, 0.02], -0.5);
}

// ---- steering wheel ---------------------------------------------------------------------------------------------

/** A GT wheel: flattened rim with thick side grips, carbon centre with its small display and buttons, on a column. */
function wheel() {
  const t = (WHEEL.tilt * Math.PI) / 180;
  const axis = new Vector3(0, -Math.sin(t), Math.cos(t));
  const up = new Vector3(0, Math.cos(t), Math.sin(t));
  const right = new Vector3(-1, 0, 0);
  const c = V(WHEEL.at);
  /** A point of the wheel's plane: `u` to the driver's right, `v` up, `h` toward the dash. */
  const at = (u, v, h = 0) =>
    c
      .clone()
      .addScaledVector(right, u)
      .addScaledVector(up, v)
      .addScaledVector(axis, h)
      .toArray();
  const R = WHEEL.r;
  const loop = (points, radius, name, closed) => {
    const curve = new CatmullRomCurve3(
      points.map(([u, v]) => V(at(u, v))),
      closed,
      'centripetal',
    );
    add(name, new TubeGeometry(curve, 48, radius, 10, closed));
  };
  loop(
    [
      [-0.7, 0.62],
      [0, 0.7],
      [0.7, 0.62],
      [0.98, 0.15],
      [0.9, -0.45],
      [0.55, -0.7],
      [0, -0.72],
      [-0.55, -0.7],
      [-0.9, -0.45],
      [-0.98, 0.15],
    ].map(([u, v]) => [u * R, v * R]),
    0.013,
    'rubber',
    true,
  );
  for (const s of [-1, 1])
    loop(
      [
        [s * 0.82 * R, 0.48 * R],
        [s * 0.98 * R, 0.12 * R],
        [s * 0.93 * R, -0.36 * R],
      ],
      0.019,
      'interiorgrey',
      false,
    );
  const m = new Matrix4().makeBasis(right, up, axis.clone().negate());
  const flat = (name, u, v, w, h, depth, back = 0) =>
    add(
      name,
      new RoundedBoxGeometry(w, h, depth, 1, Math.min(w, h, depth) / 2.5),
      m.clone().setPosition(V(at(u, v, back))),
    );
  flat('carbonmatte', 0, -0.006, 0.21, 0.092, 0.022);
  flat('carbonmatte', 0, -0.068, 0.07, 0.09, 0.014, 0.004);
  flat('gloss', 0, 0.012, 0.085, 0.042, 0.006, -0.013);
  for (const [u, v, name] of [
    [-0.082, 0.024, 'flagred'],
    [-0.082, -0.018, 'amber'],
    [0.082, 0.024, 'flagblue'],
    [0.082, -0.018, 'flagred'],
    [-0.035, -0.035, 'steel'],
    [0.035, -0.035, 'steel'],
  ])
    flat(name, u, v, 0.017, 0.017, 0.012, -0.014);
  // shift paddles
  for (const s of [-1, 1])
    flat('carbonmatte', s * 0.11, 0.022, 0.05, 0.06, 0.006, 0.032);
  // column and its shroud into the dash (clear of the wheel's own depth, or it would turn with it)
  tube('steel', [at(0, 0, 0.056), at(0, 0, 0.25)], 0.018, 12);
  tube('carbonmatte', [at(0, 0, 0.14), at(0, 0, 0.27)], 0.04, 14);
}

shell();
cage();
dash();
seat();
wheel();

// ---- the GLB ----------------------------------------------------------------------------------------------------

const glb = fs.readFileSync(file);
const jsonLength = glb.readUInt32LE(12);
const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
const bin = glb.subarray(28 + jsonLength);
if (json.asset.extras?.cabin) throw new Error(`${file}: it has its cabin`);

const TYPES = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3 };
function read(i) {
  const a = json.accessors[i];
  const view = json.bufferViews[a.bufferView];
  const Type = TYPES[a.componentType];
  const n = WIDTH[a.type];
  const from = bin.byteOffset + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return new Type(
    bin.buffer.slice(from, from + a.count * n * Type.BYTES_PER_ELEMENT),
  );
}
const prims = json.meshes[0].primitives.map((p) => ({
  name: json.materials[p.material].name,
  position: read(p.attributes.POSITION),
  normal: read(p.attributes.NORMAL),
  uv: read(p.attributes.TEXCOORD_0),
  indices: read(p.indices),
}));

/** The body's inner face round the cabin: roof, pillars and doors would else be see-through from inside. */
function lining() {
  const body = prims.find((p) => p.name === 'body');
  // One way inwards per position, or the lining would crack open along the skin's hard edges.
  const spot = (v) =>
    [...body.position.slice(v * 3, v * 3 + 3)]
      .map((x) => Math.round(x * 1e4))
      .join(',');
  const push = new Map();
  for (let v = 0; v < body.position.length / 3; v++) {
    const sum = push.get(spot(v)) ?? [0, 0, 0];
    push.set(
      spot(v),
      sum.map((x, k) => x + body.normal[v * 3 + k]),
    );
  }
  const out = { position: [], normal: [] };
  const inCabin = ([x, y, z]) =>
    Math.abs(x) < 0.93 &&
    y < 1.36 &&
    y > (z < -0.95 ? 0.72 : 0.22) &&
    z > -2.05 &&
    z < (y > 0.86 ? 0.95 : 0.9);
  for (let i = 0; i < body.indices.length; i += 3) {
    const corners = [0, 1, 2].map((k) => body.indices[i + k]);
    const p = corners.map((v) => [...body.position.slice(v * 3, v * 3 + 3)]);
    const n = corners.map((v) => [...body.normal.slice(v * 3, v * 3 + 3)]);
    const mid = [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3);
    const facing = [0, 1, 2].map((k) => n[0][k] + n[1][k] + n[2][k]);
    // Only skin that looks outwards, away from a line down the middle of the cabin.
    const away = facing[0] * mid[0] + facing[1] * (mid[1] - 0.6);
    if (!inCabin(mid) || away <= 0) continue;
    for (const k of [0, 2, 1]) {
      const way = push.get(spot(corners[k]));
      const long = Math.hypot(...way) || 1;
      for (let j = 0; j < 3; j++)
        out.position.push(p[k][j] - (way[j] / long) * 0.007);
      for (let j = 0; j < 3; j++) out.normal.push(-n[k][j]);
    }
  }
  return out;
}
/**
 * Top of the door card up to the window sill, 12 mm inside the skin and across its panel split: the lining is open there
 * and let a line of daylight through.
 */
function sill() {
  const body = prims.find((p) => p.name === 'body');
  const near = [];
  for (let i = 0; i < body.indices.length; i += 3) {
    const t = [0, 1, 2].map((k) => {
      const v = body.indices[i + k] * 3;
      return [...body.position.slice(v, v + 3)];
    });
    if (t.every(([x, y]) => x > 0.65 && y > 0.7 && y < 1)) near.push(t);
  }
  /** The skin's half width at a height and length, or null beside it. */
  const skin = (y, z) => {
    let inner = null;
    for (const [a, b, c] of near) {
      const d = (b[1] - c[1]) * (a[2] - c[2]) + (c[2] - b[2]) * (a[1] - c[1]);
      if (Math.abs(d) < 1e-10) continue;
      const u = ((b[1] - c[1]) * (z - c[2]) + (c[2] - b[2]) * (y - c[1])) / d;
      const v = ((c[1] - a[1]) * (z - c[2]) + (a[2] - c[2]) * (y - c[1])) / d;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const x = u * a[0] + v * b[0] + (1 - u - v) * c[0];
      inner = Math.min(inner ?? x, x);
    }
    return inner;
  };
  const columns = [];
  for (let z = -0.82; z < 0.5; z += 0.04) {
    let top = 0.8;
    while (skin(top + 0.004, z) !== null) top += 0.004;
    if (top < 0.82) continue; // on the split itself: its neighbours span it
    columns.push(
      [0, 0.5, 1].map((t) => {
        const y = 0.795 + (top - 0.795) * t;
        return [Math.min(0.795, skin(y, z) - 0.012), y, z];
      }),
    );
  }
  const position = [];
  for (let c = 1; c < columns.length; c++)
    for (let r = 0; r < 2; r++) {
      const [a, b] = [columns[c - 1][r], columns[c][r]];
      const [d, e] = [columns[c - 1][r + 1], columns[c][r + 1]];
      for (const [x, y, z] of [a, b, e, a, e, d]) position.push(x, y, z);
      for (const [x, y, z] of [a, e, b, a, d, e]) position.push(-x, y, z);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.computeVertexNormals();
  add('interior', g);
}
sill();
const lined = lining();
const inner = parts.get('interior');
for (const name of ['position', 'normal'])
  for (const v of lined[name]) inner[name].push(v);

/** uv per metre of the model's carbon parts, so that our panels wear the weave at the same size. */
function weaveScale() {
  const c = prims.find((p) => p.name === 'carbon');
  const ratios = [];
  for (let i = 0; i < c.indices.length; i += 3) {
    const [a, b] = [c.indices[i], c.indices[i + 1]];
    const d = Math.hypot(
      ...[0, 1, 2].map((k) => c.position[a * 3 + k] - c.position[b * 3 + k]),
    );
    const t = Math.hypot(
      c.uv[a * 2] - c.uv[b * 2],
      c.uv[a * 2 + 1] - c.uv[b * 2 + 1],
    );
    if (d > 0.01 && t > 0) ratios.push(t / d);
  }
  return ratios.sort((a, b) => a - b)[ratios.length >> 1];
}
const scale = weaveScale();

/** A part's triangle soup as an indexed primitive, its uv box-projected. */
function weld({ position, normal }) {
  const at = new Map();
  const out = { position: [], normal: [], uv: [], indices: [] };
  for (let v = 0; v < position.length / 3; v++) {
    const p = position.slice(v * 3, v * 3 + 3);
    const n = normal.slice(v * 3, v * 3 + 3);
    const big = n.map(Math.abs).indexOf(Math.max(...n.map(Math.abs)));
    const [a, b] = [0, 1, 2].filter((k) => k !== big);
    const uv = [p[a] * scale, p[b] * scale];
    const key = [...p, ...n, ...uv].map((x) => Math.round(x * 2e4)).join(',');
    let i = at.get(key);
    if (i === undefined) {
      at.set(key, (i = at.size));
      out.position.push(...p);
      out.normal.push(...n);
      out.uv.push(...uv);
    }
    out.indices.push(i);
  }
  return out;
}

/** Indices per part before the cabin: park-lods.mjs draws only those (a parked car has no cabin). */
const shellOnly = Object.fromEntries(
  prims.map((p) => [p.name, p.indices.length]),
);
let triangles = 0;
for (const [name, soup] of parts) {
  triangles += soup.position.length / 9;
  const part = weld(soup);
  const own = prims.find((p) => p.name === name);
  if (!own) {
    prims.push({ name, ...part });
    continue;
  }
  const base = own.position.length / 3;
  for (const key of ['position', 'normal', 'uv'])
    own[key] = [...own[key], ...part[key]];
  own.indices = [...own.indices, ...part.indices.map((i) => i + base)];
}

// Write the file again with fresh buffers (same layout as stl-to-glb.mjs).
const materials = [...json.materials];
for (const p of prims)
  if (!materials.some((m) => m.name === p.name))
    materials.push({ name: p.name });
const out = {
  asset: { ...json.asset, extras: { ...json.asset.extras, cabin: shellOnly } },
  scene: json.scene,
  scenes: json.scenes,
  nodes: json.nodes,
  meshes: [{ name: json.meshes[0].name, primitives: [] }],
  materials,
  buffers: [{ byteLength: 0 }],
  bufferViews: [],
  accessors: [],
};
const chunks = [];
let offset = 0;
function store(array, type, componentType, target, bounds) {
  const bytes = Buffer.from(array.buffer);
  const pad = (4 - (bytes.length % 4)) % 4;
  out.bufferViews.push({
    buffer: 0,
    byteOffset: offset,
    byteLength: bytes.length,
    target,
  });
  chunks.push(bytes, Buffer.alloc(pad));
  offset += bytes.length + pad;
  out.accessors.push({
    bufferView: out.bufferViews.length - 1,
    componentType,
    count: array.length / WIDTH[type],
    type,
    ...bounds,
  });
  return out.accessors.length - 1;
}
for (const p of prims) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const position = new Float32Array(p.position);
  position.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v);
    max[i % 3] = Math.max(max[i % 3], v);
  });
  const wide = position.length / 3 > 65535;
  const indices = new (wide ? Uint32Array : Uint16Array)(p.indices);
  out.meshes[0].primitives.push({
    attributes: {
      POSITION: store(position, 'VEC3', 5126, 34962, { min, max }),
      NORMAL: store(new Float32Array(p.normal), 'VEC3', 5126, 34962),
      TEXCOORD_0: store(new Float32Array(p.uv), 'VEC2', 5126, 34962),
    },
    indices: store(indices, 'SCALAR', wide ? 5125 : 5123, 34963),
    material: materials.findIndex((m) => m.name === p.name),
  });
}
const data = Buffer.concat(chunks);
out.buffers[0].byteLength = data.length;
let text = Buffer.from(JSON.stringify(out));
text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
const head = (...words) => Buffer.from(new Uint32Array(words).buffer);
fs.writeFileSync(
  file,
  Buffer.concat([
    head(0x46546c67, 2, 28 + text.length + data.length),
    head(text.length, 0x4e4f534a),
    text,
    head(data.length, 0x004e4942),
    data,
  ]),
);
console.log(
  `cabin: ${triangles} triangles (${lined.position.length / 9} of them lining); wrote ${file}`,
);
