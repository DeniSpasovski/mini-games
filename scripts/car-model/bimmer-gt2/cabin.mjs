/**
 * A race cabin of our own geometry, for a model that is an empty shell (made for the Bimmer GT2): lined shell, floor and
 * bulkheads, roll cage, dash with its display, bucket seat with belts, steering wheel.
 *
 *   node scripts/car-model/bimmer-gt2/cabin.mjs [car.glb] [model.source.json]   (after stl-to-glb.mjs; default the game's
 *                                                                               bimmer_gt2.glb, left-hand drive, one seat)
 *
 * The config's `cabin` block fits it to another car of about this size: `{"rhd": true, "codriver": true}` puts the wheel
 * on the right and a second seat beside the driver's (the extinguisher moves behind them). `"wells": {"x", "y", "z"}` pulls
 * everything forward of z and below y in to |x| (and leaves the lining out there), where the car's front wheels turn.
 * `"roof": {"up", "back"}` = how far the cage's roof bars go up, and the one behind the windscreen back, under a higher roof.
 * `"deck": {"x", "back"}` = half width and rear end of the deck under the rear window, for a car that narrows sooner.
 *
 * Adds its parts to the GLB: carbon, and every plain finish in the one `cabin` material (cars/shared/cabin-swatches.ts). Sizes are model space, metres (+x left, +y up, +z nose);
 * the driver's seat and wheel here are `model.cockpit` in cars/bimmer-gt2/bimmer-gt2.ts. It does not run twice on one
 * file: rebuild with stl-to-glb.mjs first.
 */
import fs from 'node:fs';
import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  CurvePath,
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

import { swatchUv } from '../../../src/games/rally/cars/shared/cabin-swatches.ts';

const file = process.argv[2] ?? 'public/models/cars/bimmer_gt2.glb';
const options = process.argv[3]
  ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).cabin
  : {};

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
  const steps = points.length > 2 ? Math.ceil(curve.getLength() / 0.035) : 1;
  add(name, new TubeGeometry(curve, steps, radius, sides));
  for (const [at, next] of [
    [points[0], points[1]],
    [points[points.length - 1], points[points.length - 2]],
  ]) {
    const axis = V(at).sub(V(next)).normalize();
    const [x, y, z] = basis(axis);
    const cap = new CircleGeometry(radius, sides);
    const m = new Matrix4().makeBasis(z, x, y).setPosition(V(at));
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
function prism(name, profile, x0, x1, bevel = 0.006, round = 1) {
  const shape = new Shape(profile.map(([z, y]) => new Vector2(z, y)));
  const g = new ExtrudeGeometry(shape, {
    depth: Math.max(0.001, x1 - x0 - 2 * bevel),
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: round,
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

/** A smooth skin over sections of equal length (points down one side each), lined up along +x, its ends closed. */
function loft(name, sections) {
  const n = sections[0].length;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(sections.flat(2), 3));
  const index = [];
  for (let c = 1; c < sections.length; c++)
    for (let r = 1; r < n; r++) {
      const [a, b] = [(c - 1) * n + r - 1, c * n + r - 1];
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  g.setIndex(index);
  g.computeVertexNormals();
  add(name, g);
  for (const [section, turn] of [
    [sections[0], false],
    [sections[sections.length - 1], true],
  ]) {
    const mid = [0, 1, 2].map(
      (k) => section.reduce((sum, p) => sum + p[k], 0) / n,
    );
    const fan = [];
    for (let r = 0; r < n; r++) {
      const [p, q] = [section[r], section[(r + 1) % n]];
      fan.push(...mid, ...(turn ? q : p), ...(turn ? p : q));
    }
    const cap = new BufferGeometry();
    cap.setAttribute('position', new Float32BufferAttribute(fan, 3));
    cap.computeVertexNormals();
    add(name, cap);
  }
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
  const deck = options.deck ?? { x: 0.72, back: 1.95 };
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
      [-deck.back, 0.9],
      [-deck.back, 0.88],
      [-1.45, 0.89],
    ],
    -deck.x,
    deck.x,
    0.004,
  );
  // door cards, which also hide the light through the skin's panel splits, and a bin at the foot
  for (const s of [1, -1]) {
    box('carbonmatte', [s * 0.795, 0.515, -0.07], [0.012, 0.57, 1.5]);
    box('carbonmatte', [s * 0.77, 0.34, 0.08], [0.04, 0.13, 0.95]);
    if (!options.wells)
      box('carbonmatte', [s * 0.795, 0.485, 0.78], [0.012, 0.51, 0.25]);
    // over the back of the vent behind the door
    box('interior', [s * 0.772, 0.51, -0.895], [0.012, 0.56, 0.2]);
  }
}

// ---- roll cage --------------------------------------------------------------------------------------------------

function cage() {
  const R = 0.022;
  const { up, back } = options.roof ?? { up: 0, back: 0 };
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
      [0.52, 1.22 + up, -0.82],
      [-0.52, 1.22 + up, -0.82],
      [-0.66, 0.86, -0.82],
      [-0.67, 0.23, -0.82],
    ],
    R,
    10,
    0.11,
  );
  // front legs: along the roof edge, down the screen pillar to the floor
  both([
    [0.52, 1.22 + up, -0.82],
    [0.5, 1.21 + up, -0.1 - back],
    [0.64, 0.95, 0.46],
    [0.71, 0.8, 0.66],
    [0.72, 0.23, 0.72],
  ]);
  tube(
    'cage',
    [
      [0.5, 1.205 + up, -0.1 - back],
      [-0.5, 1.205 + up, -0.1 - back],
    ],
    R,
  );
  // roof and hoop diagonals, harness bar, dash bar
  tube(
    'cage',
    [
      [0.51, 1.22 + up, -0.82],
      [-0.49, 1.2 + up, -0.11 - back],
    ],
    R * 0.85,
  );
  tube(
    'cage',
    [
      [0.66, 0.3, -0.83],
      [-0.51, 1.21 + up, -0.83],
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
    [0.5, 1.22 + up, -0.84],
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

/** Seven-segment digit `n`, `h` tall, centred: `draw(u, v, w, h)` lays one bar. */
function digit(n, draw, h, at = 0) {
  const w = h * 0.55;
  const t = h * 0.13;
  const lit = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd'][n];
  const bars = {
    a: [0, h / 2, w, t],
    g: [0, 0, w, t],
    d: [0, -h / 2, w, t],
    f: [-w / 2, h / 4, t, h / 2],
    b: [w / 2, h / 4, t, h / 2],
    e: [-w / 2, -h / 4, t, h / 2],
    c: [w / 2, -h / 4, t, h / 2],
  };
  for (const k of lit) {
    const [u, v, bw, bh] = bars[k];
    // A mirrored cabin would read its digits backwards.
    draw((options.rhd ? -1 : 1) * (at + u), v, bw, bh);
  }
}

/**
 * After stills of the real car's onboard cameras: the road car's soft one-piece dash with a hood over the display, and a
 * switch pod that comes back beside the steering wheel, from the dash down to the tunnel.
 */
function dash() {
  const ease = (t) => {
    const k = Math.min(1, Math.max(0, t));
    return k * k * (3 - 2 * k);
  };
  const columns = [];
  for (let i = 0; i <= 42; i++) {
    const x = -0.735 + 0.035 * i;
    const h = 1 - ease((Math.abs(x - SEAT_X) - 0.1) / 0.13); // the hood
    const side = 0.03 * ease((Math.abs(x) - 0.6) / 0.135); // lower towards the doors
    const curve = new CatmullRomCurve3(
      [
        [0.94, 0.815],
        [0.8, 0.848],
        [0.66, 0.852 + 0.028 * h],
        [0.54, 0.846 + 0.066 * h],
        [0.45, 0.834 + 0.072 * h],
        [0.415, 0.81 + 0.076 * h],
        [0.405, 0.785 + 0.05 * h],
        [0.408, 0.75 + 0.02 * h],
        [0.43, 0.69],
        [0.49, 0.62],
        [0.6, 0.58],
        [0.8, 0.57],
      ].map(([z, y]) => new Vector3(x, y - side, z)),
      false,
      'centripetal',
    );
    columns.push(curve.getPoints(33).map((p) => p.toArray()));
  }
  loft('interior', columns);

  // display under the hood: bezel, screen, gear and bars, shift lights along its top
  const tilt = 0.16;
  const face = (u, v, out = 0) => [
    SEAT_X - u,
    0.834 + v * Math.cos(tilt) + out * Math.sin(tilt),
    0.398 + v * Math.sin(tilt) - out * Math.cos(tilt),
  ];
  box('carbonmatte', face(0, 0.004), [0.19, 0.082, 0.024], tilt, 0.008);
  box('gloss', face(0, -0.004, 0.012), [0.16, 0.056, 0.004], tilt, 0.002);
  const segment = (name, u, v, w, h) =>
    box(name, face(u, v, 0.0145), [w, h, 0.001], tilt, 0);
  digit(3, (u, v, w, h) => segment('flagwhite', u, v - 0.004, w, h), 0.034);
  for (const [side, rows] of [
    [-1, [0.034, 0.026, 0.03]],
    [1, [0.03, 0.036, 0.022]],
  ])
    rows.forEach((w, row) =>
      segment('flagwhite', side * 0.048, 0.012 - row * 0.016, w, 0.005),
    );
  for (let i = 0; i < 9; i++)
    box(
      i < 3 ? 'winggreen' : i < 6 ? 'amber' : 'flagred',
      face(-0.064 + i * 0.016, 0.034, 0.012),
      [0.009, 0.006, 0.005],
      tilt,
      0,
    );

  // switch pod beside the wheel, its panel turned to the driver
  prism(
    'interior',
    [
      [0.6, 0.835],
      [0.33, 0.838],
      [0.285, 0.81],
      [0.25, 0.46],
      [0.3, 0.38],
      [0.66, 0.38],
      [0.66, 0.8],
    ],
    0.02,
    0.168,
    0.018,
    4,
  );
  const lean = Math.atan2(0.035, 0.35);
  const on = (u, t, out = 0) => [
    0.094 - u,
    0.49 + 0.3 * t + out * Math.sin(lean),
    0.253 + 0.03 * t - out * Math.cos(lean),
  ];
  const stub = (name, u, t, r, from, to) =>
    tube(name, [on(u, t, from), on(u, t, to)], r, 14);
  box('blackpanel', on(0, 0.5, 0.001), [0.118, 0.29, 0.006], lean, 0.004);
  // fire button and warning lamps
  stub('flagwhite', 0.032, 0.9, 0.014, 0, 0.006);
  stub('flagred', 0.032, 0.9, 0.0105, 0.004, 0.012);
  for (const [i, name] of ['winggreen', 'amber', 'flagblue'].entries())
    stub(name, -0.044 + i * 0.024, 0.9, 0.006, 0, 0.008);
  // toggles: nut, lever, some up and some down
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < 4; col++) {
      const u = -0.042 + col * 0.028;
      const t = 0.73 - row * 0.17;
      const up = (row * 5 + col * 3) % 4 ? 0.035 : -0.035;
      stub('satin', u, t, 0.0065, 0, 0.007);
      tube('satin', [on(u, t, 0.005), on(u, t + up, 0.024)], 0.0028, 8);
    }
  // rotary knobs
  for (const u of [-0.032, 0, 0.032]) {
    stub('lamphousing', u, 0.17, 0.0125, 0, 0.016);
    box('flagwhite', on(u, 0.195, 0.0165), [0.002, 0.009, 0.001], lean, 0);
  }

  // pedals, hinged on the floor
  for (const [x, w, y] of [
    [0.265, 0.05, 0.37],
    [0.365, 0.075, 0.38],
    [0.465, 0.06, 0.38],
  ]) {
    box('satin', [x, y, 0.7], [w, 0.085, 0.008], 0.35, 0.003);
    tube(
      'satin',
      [
        [x, y - 0.01, 0.71],
        [x, 0.25, 0.74],
      ],
      0.009,
      8,
    );
  }

  // extinguisher on the passenger's floor, or across the floor behind the seats when someone sits there
  const [y, z] = options.codriver ? [0.31, -0.9] : [0.31, 0.42];
  tube(
    'flagred',
    [
      [-0.6, y, z],
      [-0.28, y, z],
    ],
    0.062,
    16,
  );
  for (const x of [-0.54, -0.34])
    tube(
      'steel',
      [
        [x - 0.012, y, z],
        [x + 0.012, y, z],
      ],
      0.065,
      16,
    );
  tube(
    'gloss',
    [
      [-0.28, y, z],
      [-0.22, y, z],
    ],
    0.022,
  );
  // electronics box beside the passenger's footwell
  box('blackpanel', [-0.46, 0.3, 0.72], [0.3, 0.1, 0.2]);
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

function seat(x) {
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
  // round suede rim, flat along the bottom
  const rim = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    rim.push(V(at(Math.sin(a) * R, Math.max(Math.cos(a), -0.84) * R)));
  }
  add(
    'rubber',
    new TubeGeometry(
      new CatmullRomCurve3(rim, true, 'centripetal'),
      72,
      0.0145,
      12,
      true,
    ),
  );
  const m = new Matrix4().makeBasis(right, up, axis.clone().negate());
  const flat = (name, u, v, w, h, depth, back = 0) =>
    add(
      name,
      new RoundedBoxGeometry(w, h, depth, 1, Math.min(w, h, depth) / 2.5),
      m.clone().setPosition(V(at(u, v, back))),
    );
  /** A round stub on the hub, `from` and `to` toward the driver. */
  const stub = (name, u, v, r, from, to, sides = 14) =>
    tube(name, [at(u, v, -from), at(u, v, -to)], r, sides);
  /** A plate cut to an outline [[u, v], ...], `depth` thick. */
  const plate = (name, outline, depth, back) => {
    const g = new ExtrudeGeometry(
      new Shape(outline.map(([u, v]) => new Vector2(u, v))),
      { depth, bevelEnabled: false },
    );
    add(name, g, m.clone().setPosition(V(at(0, 0, back))));
  };
  // three spokes, wide at the rim
  for (const s of [-1, 1])
    plate(
      'blackpanel',
      [
        [s * 0.03, -0.014],
        [s * 0.1, -0.012],
        [s * 0.152, -0.034],
        [s * 0.158, 0.022],
        [s * 0.1, 0.022],
        [s * 0.03, 0.024],
      ],
      0.008,
      0.006,
    );
  plate(
    'blackpanel',
    [
      [-0.017, -0.04],
      [-0.017, -0.1],
      [-0.03, -0.132],
      [0.03, -0.132],
      [0.017, -0.1],
      [0.017, -0.04],
    ],
    0.008,
    0.006,
  );
  // hub plate with a lobe under each button
  stub('blackpanel', 0, 0, 0.055, -0.004, 0.007, 32);
  for (const [u, v, name] of [
    [-0.064, 0.047, 'flagwhite'],
    [-0.04, 0.045, 'winggreen'],
    [0, 0.036, 'amber'],
    [0.04, 0.045, 'winggreen'],
    [0.064, 0.047, 'flagred'],
    [-0.062, -0.018, 'flagblue'],
    [-0.051, -0.043, 'amber'],
    [0.062, -0.018, 'interiorgrey'],
    [0.051, -0.043, 'flagred'],
    [-0.016, -0.057, 'gloss'],
    [0.016, -0.057, 'gloss'],
  ]) {
    stub('blackpanel', u, v, 0.0125, -0.003, 0.0065);
    stub('gloss', u, v, 0.0082, 0.006, 0.0105);
    stub(name, u, v, 0.0062, 0.008, 0.014);
  }
  // rotary on each side spoke, plain cap in the middle
  for (const s of [-1, 1]) stub('gloss', s * 0.083, 0.005, 0.009, 0, 0.017);
  stub('satin', 0, 0, 0.0195, 0.005, 0.0085, 24);
  stub('gloss', 0, 0, 0.0175, 0.006, 0.0095, 24);
  // small red display over a row of lights
  flat('blackpanel', 0, 0.071, 0.056, 0.036, 0.016, -0.006);
  flat('gloss', 0, 0.075, 0.044, 0.02, 0.002, -0.0145);
  [1, 0, 4].forEach((n, i) =>
    digit(
      n,
      (u, v, w, h) =>
        add(
          'flagred',
          new BoxGeometry(w, h, 0.001),
          m.clone().setPosition(V(at(u, v + 0.075, -0.016))),
        ),
      0.013,
      (i - 1) * 0.013,
    ),
  );
  for (let i = 0; i < 9; i++)
    stub('interiorgrey', -0.02 + i * 0.005, 0.0585, 0.0016, 0.012, 0.0155, 6);
  // shift paddles
  for (const s of [-1, 1])
    plate(
      'gloss',
      [
        [s * 0.07, -0.02],
        [s * 0.112, -0.036],
        [s * 0.126, 0.02],
        [s * 0.118, 0.052],
        [s * 0.098, 0.03],
        [s * 0.07, 0.02],
      ],
      0.003,
      0.034,
    );
  // column and its shroud into the dash (clear of the wheel's own depth, or it would turn with it)
  tube('steel', [at(0, 0, 0.056), at(0, 0, 0.25)], 0.018, 12);
  tube('carbonmatte', [at(0, 0, 0.14), at(0, 0, 0.27)], 0.04, 14);
}

shell();
cage();
dash();
seat(SEAT_X);
if (options.codriver) seat(-SEAT_X);
wheel();
/** In a front wheel well (the `wells` option). */
const inWell = (x, y, z) => {
  const w = options.wells;
  return !!w && z > w.z && y < w.y && Math.abs(x) > w.x;
};
if (options.wells)
  for (const { position } of parts.values())
    for (let i = 0; i < position.length; i += 3)
      if (inWell(position[i], position[i + 1], position[i + 2]))
        position[i] = Math.sign(position[i]) * options.wells.x;
if (options.rhd)
  for (const { position, normal } of parts.values()) {
    for (const of of [position, normal])
      for (let i = 0; i < of.length; i += 3) of[i] = -of[i];
    // The mirror turned every triangle over: turn each back.
    for (const of of [position, normal])
      for (let i = 0; i < of.length; i += 9)
        for (let k = 3; k < 6; k++)
          [of[i + k], of[i + k + 3]] = [of[i + k + 3], of[i + k]];
  }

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
    !(z > 0.65 && y > 0.8 && Math.abs(x) < 0.72) && // the cowl: the dash covers it
    z < (y > 0.86 ? 0.95 : 0.9);
  for (let i = 0; i < body.indices.length; i += 3) {
    const corners = [0, 1, 2].map((k) => body.indices[i + k]);
    const p = corners.map((v) => [...body.position.slice(v * 3, v * 3 + 3)]);
    const n = corners.map((v) => [...body.normal.slice(v * 3, v * 3 + 3)]);
    const mid = [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3);
    const facing = [0, 1, 2].map((k) => n[0][k] + n[1][k] + n[2][k]);
    // Only skin that looks outwards, away from a line down the middle of the cabin.
    const away = facing[0] * mid[0] + facing[1] * (mid[1] - 0.6);
    if (!inCabin(mid) || inWell(...mid) || away <= 0) continue;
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
  for (let z = -0.82; z < 0.7; z += 0.04) {
    let top = 0.8;
    while (skin(top + 0.004, z) !== null) top += 0.004;
    if (top < 0.82) continue; // on the split itself: its neighbours span it
    columns.push(
      [0, 0.5, 1].map((t) => {
        const y = 0.795 + (top - 0.795) * t;
        const inset = z > 0.4 ? 0.026 : 0.012; // the mirror's foot comes through the skin there
        return [Math.min(0.795, skin(y, z) - inset), y, z];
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
  if (!c) return 1; // no carbon panels of the model's own to match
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

/** A part's triangle soup as an indexed primitive, its uv box-projected or all on its `swatch`. */
function weld({ position, normal }, swatch) {
  const at = new Map();
  const out = { position: [], normal: [], uv: [], indices: [] };
  for (let v = 0; v < position.length / 3; v++) {
    const p = position.slice(v * 3, v * 3 + 3);
    const n = normal.slice(v * 3, v * 3 + 3);
    const big = n.map(Math.abs).indexOf(Math.max(...n.map(Math.abs)));
    const [a, b] = [0, 1, 2].filter((k) => k !== big);
    const uv = swatch ?? [p[a] * scale, p[b] * scale];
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
for (const [finish, soup] of parts) {
  triangles += soup.position.length / 9;
  // Plain finishes share the `cabin` material (one draw call); carbon keeps its weave.
  const swatch = swatchUv(finish);
  const name = swatch ? 'cabin' : finish;
  const part = weld(soup, swatch);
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
