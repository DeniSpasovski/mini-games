import {
  BufferAttribute,
  CatmullRomCurve3,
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
  smoothstep,
  vtx,
  type P2,
  type V3,
  type Vtx,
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
  face,
  frame,
  plane,
  rrect,
  slab,
  walls,
  type Plane,
} from '../zastava-101/lamps';
import { uvFront, uvRear, uvSide } from '../zastava-101/paint';
import { uvFlap, uvRed, uvSteel, uvStrip } from './paint';

/**
 * Zastava 101 Rally Edition: the road car's shell (cars/zastava-101/body.ts, so its fixes carry over) with the rally
 * kit on it - wide bolt-on arches, air dam, splitter and canards, side skirts, diffuser and twin exhaust, rear wing,
 * the round-lamp nose with four driving lamps, vents, roof scoop, roll cage, bucket seats and mud flaps.
 * Model space as the road car: +X left, +Y up from the ground, +Z forward.
 */

/**
 * The two-door body is 10 cm shorter than the road car: taken out from the back of the door to the rear wheel, once
 * everything is built (the kit below is written on the road car's own positions).
 */
const CUT = { from: -0.5, to: -1, by: 0.1 };
export const shorten = (z: number): number =>
  z + CUT.by * clamp((CUT.from - z) / (CUT.from - CUT.to), 0, 1);
function shortened(g: BufferGeometry): BufferGeometry {
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const squash = 1 - CUT.by / (CUT.from - CUT.to);
  const n = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z < CUT.from && z > CUT.to && nrm) {
      n.fromBufferAttribute(nrm, i);
      n.z /= squash;
      n.normalize();
      nrm.setXYZ(i, n.x, n.y, n.z);
    }
    pos.setZ(i, shorten(z));
  }
  return g;
}

/** Outer face of the arch flares, and of the side skirts between them (half widths). */
const FLARE_X = 0.848;
const SKIRT_X = 0.812;
/** Ground clearance of the splitter and the air dam's lower edge. */
const SPLITTER_Y = 0.222;

/** Mud flaps (z before `shorten`, bottom, top): rubber that bends over a bump, so not part of the collision hull. */
export const MUD_FLAPS: [z: number, y0: number, y1: number][] = [
  [0.55, 0.11, 0.3],
  [-1.875, 0.1, 0.316],
];

/** Bolt-on arch: outer edge on the body side, front bottom -> rear bottom, and the opening's radius. */
interface Flare {
  z: number;
  r: number;
  /** Smooth runs of the edge (z, y); they meet at corners. */
  edge: P2[][];
  /** Where it turns from a flare that blends into the body into a box that stands off it: from z, fully a box at z. */
  box?: P2;
}
const FLARES: Flare[] = [
  {
    z: B.AXLE_F,
    r: 0.335,
    edge: [
      [
        [1.4, 0.24],
        [1.385, 0.42],
        [1.325, 0.585],
        [1.205, 0.695],
        [1.05, 0.738],
        [0.9, 0.735],
        [0.77, 0.675],
        [0.65, 0.53],
        [0.575, 0.37],
        [0.54, 0.2],
      ],
    ],
  },
  {
    z: B.AXLE_R,
    r: 0.318,
    box: [-1.46, -1.84],
    edge: [
      [
        [-1.015, 0.2],
        [-1.05, 0.37],
        [-1.12, 0.53],
        [-1.225, 0.66],
        [-1.36, 0.72],
        [-1.52, 0.735],
      ],
      // Behind the wheel it runs on to the tail lamps as a box: a flat back face, open as a vent, down to the
      // bumper's lower edge.
      [
        [-1.52, 0.735],
        [-1.65, 0.724],
        [-1.79, 0.707],
        [-1.87, 0.697],
        [-1.9, 0.684],
        [-1.913, 0.65],
        [-1.919, 0.52],
        [-1.914, 0.4],
        [-1.905, 0.35],
        [-1.885, 0.322],
        [-1.845, 0.31],
      ],
    ],
  },
];

/** `n` points evenly spaced along a smooth curve through `pts`. */
function smoothLine(pts: V3[], n: number): V3[] {
  const curve = new CatmullRomCurve3(
    pts.map((p) => new Vector3(...p)),
    false,
    'centripetal',
  );
  return curve.getSpacedPoints(n - 1).map((p) => p.toArray());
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

/**
 * Turned part round (a, b) of a plane: profile = [radius, depth] from the back up the outside, over the rim and
 * down the inside (its surface lies on the left of that path).
 */
function lathe(
  soup: Soup,
  pl: Plane,
  a: number,
  b: number,
  profile: P2[],
  segs = 40,
): void {
  const at = (i: number, [r, d]: P2): Vtx => {
    const t = (i / segs) * Math.PI * 2;
    const [ca, cb] = [a + r * Math.cos(t), b + r * Math.sin(t)];
    const p = pl.o.map(
      (o, k) => o + pl.a[k] * ca + pl.b[k] * cb + pl.n[k] * d,
    ) as V3;
    return vtx(...p);
  };
  for (let i = 0; i < segs; i++) {
    const t = ((i + 0.5) / segs) * Math.PI * 2;
    for (let j = 0; j + 1 < profile.length; j++) {
      const [p, q] = [profile[j], profile[j + 1]];
      const nr = q[1] - p[1];
      const nd = p[0] - q[0];
      const out = pl.n.map(
        (n, k) => n * nd + (pl.a[k] * Math.cos(t) + pl.b[k] * Math.sin(t)) * nr,
      ) as V3;
      soup.quad(at(i, p), at(i + 1, p), at(i + 1, q), at(i, q), out);
    }
  }
}

interface Kit {
  paint: Soup;
  trim: Soup;
  /** Dark insides of the arches and tail pipes: one-sided and without `trim`'s depth offset, which draws hairlines through the paint. */
  lining: Soup;
  carbon: Soup;
  chromeSoup: Soup;
  lens: Soup;
  trimParts: BufferGeometry[];
  cage: BufferGeometry[];
  chrome: BufferGeometry[];
  lights: BufferGeometry[];
  interiorParts: BufferGeometry[];
  paintParts: BufferGeometry[];
  reverse: BufferGeometry[];
  headDish: Soup;
  amberRefl: Soup;
  amberLens: Soup;
}

/** A part whose every vertex takes one atlas texel (harness, rivets). */
function oneColour(g: BufferGeometry, [u, v]: P2): BufferGeometry {
  const at = g.getAttribute('uv');
  for (let i = 0; i < at.count; i++) at.setXY(i, u, v);
  return g;
}

/** Across a flare: [share of the way from its edge to the opening, share of its rise off the body]. */
const RISE: P2[] = [
  [0, 0.05],
  [0.1, 0.065],
  [0.16, 0.12],
  [0.23, 0.26],
  [0.31, 0.46],
  [0.39, 0.65],
  [0.48, 0.81],
  [0.58, 0.92],
  [0.69, 0.98],
  [0.8, 1],
  [0.89, 0.995],
  [0.95, 0.97],
  [1, 0.91],
];
/** The same across the box behind the rear wheel: high from its edge, turned over in a short radius. Point for point with `RISE`. */
const BOX_RISE: P2[] = [
  [0, 0.78],
  [0.01, 0.825],
  [0.025, 0.87],
  [0.045, 0.91],
  [0.07, 0.94],
  [0.105, 0.965],
  [0.15, 0.985],
  [0.22, 0.998],
  [0.4, 1],
  [0.6, 1],
  [0.8, 1],
  [0.92, 1],
  [1, 1],
];

/** Body side at (z, y), clamped to where the side has one. */
const skin = (z: number, y: number) =>
  sideX(z, clamp(y, B.lowerEdge(z), B.shoulder(z) - 0.03));

/** Lower edge of the side skirts. */
const SKIRT_Y = 0.226;
/**
 * The skirt at z: its outer face, the crease along its top, and where the slope above that meets the body. Ahead of
 * the rear wheel it steps up in a straight line; towards both wheels it swells out and runs in under the arches.
 */
function skirtAt(z: number) {
  const rise = clamp((-0.72 - z) / 0.22, 0, 1);
  const blend = Math.max(smoothstep(0.3, 0.58, z), rise);
  const shoulder = 0.294 + 0.078 * rise;
  return {
    blend,
    face: lerp(SKIRT_X, FLARE_X - 0.013, blend),
    shoulder,
    foot: shoulder + 0.034,
  };
}
/** How far the skirt stands off the body side at (z, y). */
function skirtOff(z: number, y: number): number {
  const { face, shoulder, foot } = skirtAt(z);
  const under = 0.014 * clamp((0.25 - y) / 0.024, 0, 1) ** 2;
  return (
    lerp(
      face - skin(z, y),
      -0.003,
      clamp((y - shoulder) / (foot - shoulder), 0, 1),
    ) - under
  );
}
/** The open vent in the back of the rear arches: its height there, and the height and inner side of its duct at the wheel. */
const VENT = { y: [0.49, 0.664], in: [0.405, 0.59], inner: 0.67 } as const;

function arches(k: Kit): void {
  for (const f of FLARES) {
    /** Is (z, y) on the skirt's side of this wheel? */
    const bySkirt = (z: number) => (f.z > 0 ? z < f.z - 0.2 : z > f.z + 0.2);
    /** How much of a box the edge is at z: 0 = blends into the body, 1 = stands off it. */
    const boxAt = (z: number) =>
      f.box ? smoothstep(-f.box[0], -f.box[1], -z) : 0;
    const runs = f.edge.map((run) =>
      smoothLine(
        run.map(([z, y]): V3 => [z, y, 0]),
        run.length * 7,
      ).map(([z, y]): V3 => [z, y, boxAt(z)]),
    );
    for (const s of [1, -1]) {
      const section = ([z, y, box]: V3) => {
        const dz = z - f.z;
        const dy = y - B.WHEEL_R;
        const d = Math.hypot(dz, dy);
        const lip: P2 = [f.z + (dz / d) * f.r, B.WHEEL_R + (dy / d) * f.r];
        const x0 = skin(z, y);
        const pts = RISE.map(([flareT, h], i): V3 => {
          // Point by point from one shape to the other: mixing their heights would leave a groove where the box begins.
          const t = lerp(flareT, BOX_RISE[i][0], box);
          const up = lerp(h, BOX_RISE[i][1], box);
          const over = h * (1 - box);
          const px = lerp(x0, FLARE_X, up) + (h > 0.9 ? 0 : 0.002 * over);
          const pz = lerp(z, lip[0], t);
          const py = lerp(y, lip[1], t);
          return [s * px, bySkirt(pz) ? Math.max(py, SKIRT_Y) : py, pz];
        });
        const foot: V3 = [s * (x0 - 0.004), y, z];
        const back: V3 = [
          s * (f.z > 0 ? skin(...lip) - 0.03 : 0.54),
          lip[1],
          lip[0],
        ];
        return { pts, foot, back };
      };
      const uvAt = ([x, y, z]: V3) => vtx(x, y, z, uvSide(s, z, y));
      const all = runs.map((run) => run.map(section));
      for (const secs of all) {
        k.paint.grid(
          secs.map(({ pts }) => pts.map(uvAt)),
          [s, 0.2, 0],
        );
        // The edge's own thickness, or the box's wall, down to the body.
        const vented = (y: number, z: number) =>
          z < -1.89 && y > VENT.y[0] - 0.02 && y < VENT.y[1] + 0.012;
        const wall = secs.filter(({ foot }) => vented(foot[1], foot[2]));
        if (wall.length) vent(k, s, f, wall);
        for (let i = 0; i + 1 < secs.length; i++) {
          const [a, b] = [secs[i], secs[i + 1]];
          if (wall.includes(a) && wall.includes(b)) continue;
          const out: V3 = [
            0,
            a.foot[1] - B.WHEEL_R + (b.foot[1] - B.WHEEL_R),
            a.foot[2] - f.z + (b.foot[2] - f.z),
          ];
          k.paint.quad(
            uvAt(a.foot),
            uvAt(b.foot),
            uvAt(b.pts[0]),
            uvAt(a.pts[0]),
            out,
          );
        }
        // Underside of the lip, open where the vent's duct comes through.
        const d0 = wall.length ? VENT.inner : 0;
        const d1 = wall.length ? ductX(wall)[1] : 0;
        const under = secs.map(({ pts, back }) => {
          const at = (x: number) => vtx(s * x, back[1], back[2]);
          const [x, y, z] = pts[pts.length - 1];
          return [vtx(x, y, z), at(d1 || 0.8), at(d0 || 0.75), vtx(...back)];
        });
        for (let i = 0; i + 1 < secs.length; i++) {
          const [a, b] = [secs[i].back, secs[i + 1].back];
          const duct =
            wall.length > 0 &&
            a[2] < f.z &&
            a[1] < VENT.in[1] &&
            b[1] > VENT.in[0];
          k.lining.grid(
            [under[i], under[i + 1]],
            [0, B.WHEEL_R - (a[1] + b[1]) / 2, f.z - (a[2] + b[2]) / 2],
            (_, j) => duct && j === 1,
          );
        }
      }
      // The two lower ends.
      const ends = all.flat();
      for (const e of [ends[0], ends[ends.length - 1]])
        for (let j = 0; j + 1 < e.pts.length; j++)
          k.trim.tri(vtx(...e.back), vtx(...e.pts[j]), vtx(...e.pts[j + 1]));
      // Rivets along the flange.
      const line = runs
        .flat()
        .filter(
          ([z, y, box]) =>
            box < 0.05 && y > (bySkirt(z) ? skirtAt(z).foot + 0.02 : 0.36),
        );
      for (let i = 2; i < line.length; i += 4) {
        const { pts } = section(line[i]);
        const [a, b] = [pts[0], pts[1]];
        // A domed head.
        const head = new SphereGeometry(
          0.0062,
          8,
          3,
          0,
          Math.PI * 2,
          0,
          Math.PI / 2,
        );
        head.scale(1, 0.6, 1);
        head.rotateZ(-s * (Math.PI / 2));
        head.translate(
          (a[0] + b[0]) / 2 - s * 0.0005,
          (a[1] + b[1]) / 2,
          (a[2] + b[2]) / 2,
        );
        k.paintParts.push(oneColour(flat(head), uvSteel));
      }
    }
  }
}

/** One cross-section of an arch: over it from the edge to the wheel opening, its foot on the body, its inner end. */
interface ArchSection {
  pts: V3[];
  foot: V3;
  back: V3;
}
/** The vent's inner and outer edge (half widths) in the box's back wall. */
const ductX = (wall: ArchSection[]): P2 => [
  Math.max(...wall.map(({ foot }) => Math.abs(foot[0]))) + 0.01,
  Math.min(...wall.map(({ pts }) => Math.abs(pts[0][0]))) - 0.006,
];

/**
 * The back wall of a rear arch's box, with an open slot in it: a rolled lip and a wire mesh, behind it a
 * duct in body colour down to the wheel opening, so the tyre and the arch show through.
 */
function vent(k: Kit, s: number, f: Flare, wall: ArchSection[]): void {
  const [x0, x1] = ductX(wall);
  const [y0, y1] = VENT.y;
  /** z of the wall at height y (its sections run from the top down). */
  const zAt = (y: number) => {
    const i = clamp(
      wall.findIndex(({ foot }) => foot[1] <= y),
      1,
      wall.length - 1,
    );
    const [a, b] = [wall[i - 1].foot, wall[i].foot];
    return lerp(a[2], b[2], (y - a[1]) / (b[1] - a[1]));
  };
  const at = (x: number, y: number, d = 0) =>
    vtx(s * x, y, zAt(y) + d, uvSide(s, zAt(y) + d, y));
  // The wall is curved: short steps down the hole's sides, and a row of the wall for each.
  const hole = roundedPoly(
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
    0.026,
    6,
  ).flatMap((p, i, all): P2[] => {
    const q = all[(i + 1) % all.length];
    const n = Math.max(1, Math.round(Math.abs(q[1] - p[1]) / 0.02));
    return Array.from({ length: n }, (_, j) => [
      lerp(p[0], q[0], j / n),
      lerp(p[1], q[1], j / n),
    ]);
  });
  const edges = wall.map(({ foot, pts }): V3 => [
    foot[1],
    Math.abs(foot[0]),
    Math.abs(pts[0][0]),
  ]);
  const heights = [...edges.map(([y]) => y), ...hole.map(([, y]) => y)]
    .sort((a, b) => a - b)
    .filter((y, i, all) => !i || y - all[i - 1] > 1e-4);
  const inHole = (y: number) => y > y0 - 1e-4 && y < y1 + 1e-4;
  k.paint.grid(
    heights.map((y) => {
      const i = clamp(
        edges.findIndex((e) => e[0] <= y + 1e-6),
        1,
        edges.length - 1,
      );
      const [a, b] = [edges[i - 1], edges[i]];
      const t = clamp((y - a[0]) / (b[0] - a[0]), 0, 1);
      const [from, to] = across(
        hole,
        [(x0 + x1) / 2, clamp(y, y0 + 1e-4, y1 - 1e-4)],
        [1, 0],
      )!;
      return [
        at(lerp(a[1], b[1], t), y),
        at(Math.min(from[0], to[0]), y),
        at(Math.max(from[0], to[0]), y),
        at(lerp(a[2], b[2], t), y),
      ];
    }),
    [0, 0, -1],
    (i, j) => j === 1 && inHole(heights[i]) && inHole(heights[i + 1]),
  );
  const c: P2 = [(x0 + x1) / 2, (y0 + y1) / 2];
  hole.forEach((p, i) => {
    const q = hole[(i + 1) % hole.length];
    const into: V3 = [s * (2 * c[0] - p[0] - q[0]), 2 * c[1] - p[1] - q[1], 0];
    const l = Math.hypot(...into);
    into[0] /= l;
    into[1] /= l;
    k.paint.quad(at(...p), at(...q), at(...q, 0.012), at(...p, 0.012), into);
    const inner = ([x, y]: P2) => {
      const yy = lerp(...VENT.in, (y - y0) / (y1 - y0));
      const zz = f.z - Math.sqrt(f.r ** 2 - (yy - B.WHEEL_R) ** 2);
      // It opens inwards to the tyre (`opened` cuts the road car's arch out of its way).
      const xx = lerp(VENT.inner, x1, (x - x0) / (x1 - x0));
      return vtx(s * xx, yy, zz, uvPlain);
    };
    const lip = (v: P2) => {
      const { p: at3 } = at(...v, 0.012);
      return vtx(...at3, uvPlain);
    };
    // Painted where it catches the light, dark underseal towards the wheel.
    const [a, b, c1, d1] = [lip(p), lip(q), inner(q), inner(p)];
    const half = (u: Vtx, v: Vtx) =>
      vtx(
        lerp(u.p[0], v.p[0], 0.55),
        lerp(u.p[1], v.p[1], 0.55),
        lerp(u.p[2], v.p[2], 0.55),
        uvPlain,
      );
    k.paint.quad(a, b, half(b, c1), half(a, d1), into);
    k.lining.quad(half(a, d1), half(b, c1), c1, d1, into);
  });
  // The mesh: two layers of wires across each other, cut to the hole.
  const W = 0.0011;
  const reach = x1 - x0 + y1 - y0;
  for (const dir of [1, -1])
    for (let u = -reach; u < reach; u += 0.0135) {
      const o: P2 = [c[0] + u, c[1]];
      const run = across(hole, o, [Math.SQRT1_2 * dir, Math.SQRT1_2]);
      if (!run) continue;
      const [a, b] = run;
      const d = 0.005 + 0.0012 * dir;
      const N = 6; // the wall is curved
      k.trim.grid(
        Array.from({ length: N + 1 }, (_, i) => {
          const [x, y] = [lerp(a[0], b[0], i / N), lerp(a[1], b[1], i / N)];
          return [at(x - W * 1.4, y, d), at(x + W * 1.4, y, d)];
        }),
        [0, 0, -1],
      );
    }
}

/** The piece of the line through `o` along `d` that lies inside a convex outline. */
function across(poly: P2[], o: P2, d: P2): [P2, P2] | undefined {
  const hits: number[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const e: P2 = [q[0] - p[0], q[1] - p[1]];
    const det = e[0] * d[1] - e[1] * d[0];
    if (Math.abs(det) < 1e-12) return;
    const w: P2 = [o[0] - p[0], o[1] - p[1]];
    const v = (w[0] * d[1] - w[1] * d[0]) / det;
    if (v >= 0 && v < 1) hits.push((w[0] * e[1] - w[1] * e[0]) / det);
  });
  if (hits.length < 2) return undefined;
  const at = (t: number): P2 => [o[0] + d[0] * t, o[1] + d[1] * t];
  return [at(Math.min(...hits)), at(Math.max(...hits))];
}

function skirts(k: Kit): void {
  /** z of a wheel opening's edge at height y, just inside the arch. */
  const opening = (f: Flare, dir: number) => (y: number) =>
    f.z + dir * (Math.sqrt(f.r ** 2 - (y - B.WHEEL_R) ** 2) + 0.003);
  const front = opening(FLARES[0], -1);
  const rear = opening(FLARES[1], 1);
  const zs = [
    0.6, 0.55, 0.5, 0.45, 0.4, 0.35, 0.3, 0.15, 0, -0.2, -0.4, -0.6, -0.714,
    -0.726, -0.78, -0.86, -0.934, -0.946, -1.02, -1.1,
  ];
  for (const s of [1, -1]) {
    k.paint.grid(
      [front, ...zs.map((z) => () => z), rear].map((at) => {
        const { shoulder, foot } = skirtAt(at(0.3));
        // Two rows close to the crease: a crisp edge that still catches a thin highlight.
        return [
          SKIRT_Y,
          0.231,
          0.238,
          0.25,
          shoulder - 0.004,
          shoulder + 0.0025,
          foot,
        ].map((y) => {
          const z = at(y);
          return vtx(s * (skin(z, y) + skirtOff(z, y)), y, z, uvSide(s, z, y));
        });
      }),
      [s, 0.4, 0],
    );
    // A carbon blade under it, on to both wheel openings.
    k.carbon.grid(
      Array.from({ length: 31 }, (_, i) => {
        const z = lerp(0.648, -1.16, i / 30);
        const { face, blend } = skirtAt(z);
        const x = face + 0.013 * blend;
        return [
          vtx(s * (x - 0.016), SKIRT_Y + 0.001, z),
          vtx(s * (x + 0.002), 0.221, z),
          vtx(s * (x + 0.002), 0.211, z),
          vtx(s * 0.69, 0.216, z),
        ];
      }),
    );
  }
}

/** Half of the air dam's lower edge in plan (x, z), from beside the front wheel to the centre. */
const DAM = smoothLine(
  [
    [FLARE_X - 0.002, 0, 1.325],
    [FLARE_X - 0.002, 0, 1.42],
    [0.828, 0, 1.515],
    [0.77, 0, 1.59],
    [0.67, 0, 1.63],
    [0.5, 0, 1.65],
    [0.34, 0, 1.655],
  ],
  22,
).map(([x, , z]): P2 => [x, z]);
/** The dam's surface: [share of the way in to the body, height]. */
const DAM_SECTION: P2[] = [
  [0.07, SPLITTER_Y + 0.004],
  [0.02, SPLITTER_Y + 0.01],
  [0, SPLITTER_Y + 0.02],
  [0.015, SPLITTER_Y + 0.034],
  [0.215, 0.372],
  [0.25, 0.386],
  [0.31, 0.395],
  [1, 0.408],
];
/** A point of the dam: from its lower edge towards the body behind. */
const onDam = ([x, z]: P2, inset: number, y: number): V3 => [
  lerp(x, clamp(x, -0.69, 0.69), inset),
  y,
  lerp(z, Math.min(z, 1.5), inset),
];

function airDam(k: Kit): void {
  const path: P2[] = [
    ...DAM,
    [0.17, 1.655],
    [0, 1.655],
    [-0.17, 1.655],
    ...[...DAM].reverse().map(([x, z]): P2 => [-x, z]),
  ];
  k.paint.grid(
    path.map((p) =>
      DAM_SECTION.map(([inset, y]) => {
        const v = onDam(p, inset, y);
        return vtx(...v, uvFront(clamp(v[0], -0.8, 0.8), y));
      }),
    ),
    [0, 0.1, 1],
  );
  // The leaning front face between the two bends: radiator intake in the middle, brake ducts at the corners.
  const [i0, y0] = DAM_SECTION[3];
  const [i1, y1] = DAM_SECTION[4];
  const lean = Math.atan2((i1 - i0) * 0.155, y1 - y0);
  const frontAt = (x: number, z: number, ry = 0) =>
    plane(
      onDam([x, z], i0, y0),
      [Math.cos(ry), 0, -Math.sin(ry)],
      [0, Math.cos(lean), -Math.sin(lean)],
      [
        Math.sin(ry) * Math.cos(lean),
        Math.sin(lean),
        Math.cos(ry) * Math.cos(lean),
      ],
    );
  const front = frontAt(0, 1.655);
  const intake = rrect(0, 0.062, 0.62, 0.086, 0.014);
  frame(
    k.trim,
    front,
    rrect(0, 0.062, 0.644, 0.104, 0.022),
    intake,
    -0.004,
    0.006,
    0.001,
  );
  // A core behind a fine stone guard.
  face(k.trim, front, intake, [], 0.001);
  for (let i = -21; i <= 21; i++)
    slab(
      k.carbon,
      front,
      i * 0.0143 - 0.0012,
      i * 0.0143 + 0.0012,
      0.02,
      0.104,
      0.001,
      0.0036,
    );
  for (let i = -2; i <= 2; i++)
    slab(
      k.carbon,
      front,
      -0.308,
      0.308,
      0.062 + i * 0.0145 - 0.0012,
      0.062 + i * 0.0145 + 0.0012,
      0.001,
      0.0042,
    );
  for (const s of [1, -1]) {
    const duct = frontAt(s * 0.545, 1.6462, s * 0.09);
    const hole = rrect(0, 0.03, 0.12, 0.042, 0.012);
    frame(
      k.trim,
      duct,
      rrect(0, 0.03, 0.132, 0.054, 0.018),
      hole,
      -0.004,
      0.009,
      0.006,
    );
    face(k.trim, duct, hole, [], 0.006);
  }
  // Splitter: a carbon plate under the dam, proud of it all round.
  const lip = smoothLine(
    [
      [0.862, 0, 1.325],
      [0.866, 0, 1.45],
      [0.845, 0, 1.56],
      [0.775, 0, 1.65],
      [0.6, 0, 1.692],
      [0.3, 0, 1.708],
      [0, 0, 1.71],
    ],
    26,
  ).map(([x, , z]): P2 => [x, z]);
  const outline: P2[] = [
    ...lip,
    ...lip
      .slice(0, -1)
      .reverse()
      .map(([x, z]): P2 => [-x, z]),
    [-0.72, 1.325],
    [-0.6, 1.5],
    [0.6, 1.5],
    [0.72, 1.325],
  ];
  plate(k.carbon, outline, (x, z, side) => [
    x,
    SPLITTER_Y - 0.012 + side * 0.014,
    z,
  ]);
  for (const s of [1, -1]) {
    // A fence at the splitter's rear corner.
    finPlate(
      k.carbon,
      [
        [1.328, SPLITTER_Y],
        [1.328, 0.318],
        [1.36, 0.312],
        [1.5, SPLITTER_Y],
      ],
      s * 0.854,
      0.007,
    );
    // Canard: a winglet sweeping up round the corner, its outer edge turned up.
    const rows = DAM.slice(0, 12).map((p, i, all) => {
      const u = 1 - i / (all.length - 1);
      const q = all[Math.min(all.length - 1, i + 1)];
      const o = all[Math.max(0, i - 1)];
      const l = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1;
      // Outwards in plan (the path runs from the wheel to the centre).
      const n: P2 = [(q[1] - o[1]) / l, -(q[0] - o[0]) / l];
      const y = 0.3 + 0.1 * u ** 1.7;
      const inset = lerp(
        DAM_SECTION[3][0],
        DAM_SECTION[4][0],
        clamp((y - y0) / (y1 - y0), 0, 1.1),
      );
      const base = onDam(p, inset + 0.05, y);
      const w = 0.01 + 0.06 * smoothstep(0, 0.55, u);
      const at = (out: number, up: number) =>
        vtx(s * (base[0] + n[0] * out), y + up, base[2] + n[1] * out);
      return [
        at(0, 0),
        at(w, 0.003),
        at(w + 0.005, 0.02 * u + 0.004),
        at(w, 0.02 * u + 0.004),
        at(w - 0.004, 0.009),
        at(0, 0.006),
      ];
    });
    k.carbon.grid(rows);
    for (const e of [rows[0], rows[rows.length - 1]])
      for (let j = 1; j + 1 < e.length; j++) k.carbon.tri(e[0], e[j], e[j + 1]);
  }
}

/** Height of the hatch's surface near its sides (what the wing's legs stand on). */
const deck = (z: number) => B.hatchEdge(z) - 0.01;

/** Half the width of the gap in the diffuser for the tail pipes. */
const PIPES_X = 0.15;

/** Half of the rear bumper's crease in plan (x, z): from under the arch, round the corner, to the exhaust cut-out. */
const TAIL = smoothLine(
  [
    [0.795, 0, -1.805],
    [0.824, 0, -1.86],
    [0.828, 0, -1.95],
    [0.82, 0, -2.05],
    [0.782, 0, -2.135],
    [0.7, 0, -2.19],
    [0.55, 0, -2.218],
    [0.3, 0, -2.232],
    [0.18, 0, -2.235],
  ],
  30,
).map(([x, , z]): P2 => [x, z]);
/** Its section, bottom to top: [share of the way in to the body, height]. The face leans out to a crease. */
const TAIL_SECTION: P2[] = [
  [0.95, 0.33],
  [0.2, 0.32],
  [0.16, 0.321],
  [0.14, 0.328],
  [0.012, 0.396],
  [0.012, 0.403],
  [0.19, 0.452],
  [0.22, 0.459],
  [0.27, 0.463],
  [1, 0.474],
];
const TAIL_CREASE = 0.4;

/** Fibreglass rear bumper in body colour: one piece from arch to arch, cut out round the exhaust. */
function rearBumper(k: Kit): void {
  const half: [p: P2, notch: number][] = [
    ...TAIL.map((p): [P2, number] => [p, 0]),
    [[0.168, -2.235], 0],
    [[0.158, -2.2355], 0.12],
    [[0.148, -2.236], 0.6],
    [[0.14, -2.236], 0.9],
    [[0.128, -2.236], 1],
    [[0, -2.238], 1],
  ];
  const at = ([x, z]: P2, inset: number, y: number): V3 => [
    lerp(x, clamp(x, -0.66, 0.66), inset),
    y,
    lerp(z, Math.max(z, -2.1), inset),
  ];
  const cols = [
    ...half,
    ...half
      .slice(0, -1)
      .reverse()
      .map(([[x, z], notch]): [P2, number] => [[-x, z], notch]),
  ].map(([p, notch]) =>
    TAIL_SECTION.map(([inset, y]) => {
      const up = y < TAIL_CREASE ? 1 - 0.7 * notch : 1;
      const v = at(p, inset, TAIL_CREASE + (y - TAIL_CREASE) * up);
      return vtx(...v, uvRear(clamp(v[0], -0.8, 0.8), v[1]));
    }),
  );
  // Side by side, each piece told which way it faces: underside, face and ledge of both flanks and the back.
  const SIDE = 15;
  for (const [from, to, out] of [
    [0, SIDE, [1, 0, -0.4]],
    [SIDE, cols.length - 1 - SIDE, [0, 0, -1]],
    [cols.length - 1 - SIDE, cols.length - 1, [-1, 0, -0.4]],
  ] as [number, number, V3][])
    for (const [r0, r1, facing] of [
      [0, 2, [0, -1, 0]],
      [2, 8, out],
      [8, 9, [0, 1, 0]],
    ] as [number, number, V3][])
      k.paint.grid(
        cols.slice(from, to + 1).map((c) => c.slice(r0, r1 + 1)),
        facing,
      );
  for (const x of [-0.6, -0.25, 0.25, 0.6]) {
    const i = TAIL.findIndex(([tx]) => tx < Math.abs(x));
    const v = at([x, TAIL[i][1]], 0.11, 0.43);
    k.trimParts.push(cyl(0.007, 0.008, 6, v[0], v[1], v[2], 'z'));
  }
}

function rearEnd(k: Kit): void {
  rearBumper(k);
  // A reversing lamp each side, let into the bumper's lower face.
  for (const x of [-0.53, 0.53]) {
    k.trimParts.push(box(0.12, 0.052, 0.03, x, 0.36, -2.214));
    k.reverse.push(box(0.108, 0.04, 0.014, x, 0.36, -2.226));
  }
  // Diffuser: a floor with strakes on each side of the silencer.
  for (const s of [1, -1])
    plate(
      k.carbon,
      [
        [s * PIPES_X, -1.9],
        [s * 0.58, -1.9],
        [s * 0.58, -2.2],
        [s * PIPES_X, -2.2],
      ],
      (x, z, side) => [x, 0.255 + (-1.9 - z) * 0.14 + side * 0.012, z],
    );
  for (const x of [-0.58, -0.44, -0.3, -PIPES_X, PIPES_X, 0.3, 0.44, 0.58])
    finPlate(
      k.carbon,
      [
        [-1.9, 0.265],
        [-2.215, 0.31],
        [-2.215, 0.2],
        [-2.02, 0.21],
      ],
      x,
      0.01,
    );
  // Silencer across the gap, a heat shield behind the bumper's cut-out, two tail pipes clear of both.
  k.trimParts.push(
    rbox(2 * PIPES_X - 0.05, 0.085, 0.2, 0.03, 0, 0.262, -2.005),
    box(2 * PIPES_X + 0.09, 0.17, 0.004, 0, 0.3, -2.117),
  );
  for (const x of [0.056, -0.056]) {
    k.chrome.push(cyl(0.046, 0.15, 24, x, 0.272, -2.19, 'z', true));
    const rim = new TorusGeometry(0.043, 0.005, 8, 28);
    rim.translate(x, 0.272, -2.265);
    k.chrome.push(flat(rim));
    // Inside: bare metal just behind the rim, then soot down to the bend.
    const SEGS = 28;
    const ring = (i: number, r: number, z: number): Vtx => {
      const a = (i / SEGS) * (2 * Math.PI);
      return vtx(x + r * Math.cos(a), 0.272 + r * Math.sin(a), z);
    };
    for (let i = 0; i < SEGS; i++) {
      const a = ((i + 0.5) / SEGS) * (2 * Math.PI);
      const into: V3 = [-Math.cos(a), -Math.sin(a), 0];
      const wall = (soup: Soup, z0: number, z1: number) =>
        soup.quad(
          ring(i, 0.041, z0),
          ring(i + 1, 0.041, z0),
          ring(i + 1, 0.041, z1),
          ring(i, 0.041, z1),
          into,
        );
      wall(k.chromeSoup, -2.265, -2.25);
      wall(k.lining, -2.25, -2.125);
      k.lining.tri(
        ring(i, 0.041, -2.125),
        ring(i + 1, 0.041, -2.125),
        ring(0, 0, -2.125),
        [0, 0, -1],
      );
    }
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

/** A driving lamp facing forward with its rim at z: black bowl, chrome ring, reflector, shielded bulb, clear glass. */
function spotLamp(k: Kit, x: number, y: number, z: number): void {
  const pl = plane([x, y, z], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
  const R = 0.078;
  const bowl = Array.from({ length: 6 }, (_, i): P2 => {
    const t = (i / 5) * (Math.PI / 2);
    return [0.03 + 0.056 * Math.sin(t), -0.095 + 0.06 * (1 - Math.cos(t))];
  });
  lathe(k.trim, pl, 0, 0, [
    [0, -0.095],
    ...bowl,
    [0.086, -0.012],
    [0.089, -0.01],
    [0.089, -0.002],
    [0.086, 0],
  ]);
  lathe(k.chromeSoup, pl, 0, 0, [
    [0.087, -0.002],
    [0.0868, 0.005],
    [0.0845, 0.009],
    [0.0815, 0.009],
    [0.079, 0.006],
    [R, 0.001],
  ]);
  reflector(k, pl, 0, 0, R, 0.062);
  lampGlass(k, pl, 0, 0, R, 0.014, 14);
}

/** A lamp's inside at (a, b) of a plane: a parabola `deep` m deep with a dark socket, the bulb and its chrome shield. */
function reflector(
  k: Kit,
  n: Plane,
  a: number,
  b: number,
  R: number,
  deep: number,
): void {
  lathe(
    k.headDish,
    n,
    a,
    b,
    Array.from({ length: 8 }, (_, i): P2 => {
      const r = lerp(R, 0.013, i / 7);
      return [r, 0.003 - deep * (1 - (r / R) ** 2)];
    }),
  );
  const back = 0.004 - deep;
  lathe(k.trim, n, a, b, [
    [0.014, back],
    [0, back],
  ]);
  k.lights.push(bulb(n, a, b, back + 0.018, 0.009));
  lathe(
    k.chromeSoup,
    n,
    a,
    b,
    [
      [0.0125, back + 0.02],
      [0.0125, back + 0.029],
      [0.009, back + 0.034],
      [0, back + 0.0355],
    ],
    20,
  );
}

/** A lamp's glass at (a, b) of a plane: domed `rise` m, with vertical flutes moulded in. */
function lampGlass(
  k: Kit,
  n: Plane,
  a: number,
  b: number,
  R: number,
  rise: number,
  flutes: number,
): void {
  const dome = (x: number, y: number, i: number) =>
    0.004 +
    rise * (1 - Math.min(1, (x * x + y * y) / (R * R))) -
    (i % 2 ? 0.0011 : 0);
  k.lens.grid(
    Array.from({ length: flutes + 1 }, (_, i) => {
      const x = lerp(-R, R, i / flutes) * 0.9995;
      const h = Math.sqrt(R * R - x * x);
      return Array.from({ length: 9 }, (_, j) => {
        const y = lerp(-h, h, j / 8);
        const d = dome(x, y, i);
        return vtx(
          ...(n.o.map(
            (o, c) => o + n.a[c] * (a + x) + n.b[c] * (b + y) + n.n[c] * d,
          ) as V3),
        );
      });
    }),
    n.n,
  );
}

/** Round headlamp at (a, b) of the nose: bucket, chrome ring, reflector, shielded bulb, fluted glass. */
function headlamp(k: Kit, n: Plane, a: number, b: number): void {
  const R = 0.075;
  lathe(k.trim, n, a, b, [
    [0.091, -0.052],
    [0.091, 0.001],
    [0.088, 0.006],
    [0.083, 0.006],
  ]);
  lathe(k.chromeSoup, n, a, b, [
    [0.084, 0.003],
    [0.0838, 0.009],
    [0.0815, 0.0125],
    [0.0785, 0.0125],
    [0.0755, 0.009],
    [R, 0.002],
  ]);
  reflector(k, n, a, b, R, 0.05);
  lampGlass(k, n, a, b, R, 0.012, 26);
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
  const LAMP_X = 0.45;
  face(
    k.trim,
    n,
    surround,
    [1, -1].map((s) =>
      Array.from({ length: 32 }, (_, i): P2 => {
        const t = (i / 32) * Math.PI * 2;
        return [s * LAMP_X + 0.085 * Math.cos(t), gC + 0.085 * Math.sin(t)];
      }),
    ),
    -0.05,
  );
  for (let i = 1; i < 12; i++) {
    const b = lerp(gC - gH / 2 + 0.008, gC + gH / 2 - 0.008, i / 12);
    // Up to the headlamps' buckets.
    const clear = Math.sqrt(Math.max(0, 0.09 ** 2 - (b - gC) ** 2));
    const end = LAMP_X - clear;
    slab(k.trim, n, -end, end, b - 0.0025, b + 0.0025, -0.044, -0.014);
  }
  const y = 0.6 + gC * Math.cos(B.NOSE_LEAN);
  for (const s of [1, -1]) {
    headlamp(k, n, s * LAMP_X, gC);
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
    // The four driving lamps: two over the grille, two lower in front of the dam, on brackets.
    spotLamp(k, s * 0.252, y, noseZ(y) + 0.085);
    spotLamp(k, s * 0.375, 0.452, 1.7);
    for (const e of [0.03, -0.03])
      k.trimParts.push(
        tube(
          [s * 0.375 + e, 0.39, 1.6],
          [s * 0.375 + e * 0.6, 0.4, 1.655],
          0.007,
        ),
        tube(
          [s * 0.252 + e, 0.505, noseZ(0.505)],
          [s * 0.252 + e * 0.6, y - 0.06, noseZ(y) + 0.035],
          0.007,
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

/** Raised scoop, rounded over and narrowing to the back, with an open mouth at the front. */
function scoop(
  soup: Soup,
  dark: Soup,
  x: number,
  w: number,
  zFront: number,
  zBack: number,
  h: number,
  floor: (z: number) => number,
): void {
  const ring = (t: number, inset = 0) => {
    const z = lerp(zFront, zBack, t);
    const y = floor(z) - 0.003;
    const half = (w / 2) * (1 - 0.3 * t * t) - inset;
    const top = h * (1 - t ** 1.7) - inset;
    return [
      [-1, 0],
      [-0.97, 0.55],
      [-0.9, 0.88],
      [-0.78, 1],
      [0, 1.06],
      [0.78, 1],
      [0.9, 0.88],
      [0.97, 0.55],
      [1, 0],
    ].map(([a, b]) => vtx(x + a * half, y + Math.max(0, b * top), z));
  };
  const lip = ring(0);
  const inner = ring(0, 0.006);
  soup.grid(
    Array.from({ length: 9 }, (_, i) => ring(i / 8)),
    [0, 1, 0.2],
  );
  soup.grid([lip, inner], [0, 0, 1]);
  // Inside, back to a dark wall.
  const deep = ring(0.35, 0.006);
  dark.grid([inner, deep]);
  for (let j = 1; j + 1 < deep.length; j++)
    dark.tri(deep[0], deep[j], deep[j + 1], [0, 0, 1]);
}

function topSide(k: Kit): void {
  for (const s of [1, -1]) {
    // Bonnet louvres near the front corners.
    const [x0, x1] = s > 0 ? [0.44, 0.58] : [-0.58, -0.44];
    patch(k.trim, x0, x1, 0.93, 1.24, 0.003, bonnetY);
    for (let i = 0; i < 7; i++) {
      const z = 0.95 + i * 0.043;
      patch(k.carbon, x0 + 0.01, x1 - 0.01, z, z + 0.02, 0.011, bonnetY);
    }
    // Scoops by the scuttle.
    scoop(k.carbon, k.trim, s * 0.27, 0.23, 0.83, 0.68, 0.034, (z) =>
      bonnetY(0.27, z),
    );
    // Bonnet pins.
    const y = bonnetY(0.55, 1.42);
    k.chrome.push(
      cyl(0.022, 0.004, 14, s * 0.55, y + 0.003, 1.42, 'y'),
      tube([s * 0.55, y, 1.42], [s * 0.55, y + 0.022, 1.42], 0.004),
    );
  }
  // Roof scoop and aerial.
  scoop(k.carbon, k.trim, 0, 0.27, 0.12, -0.17, 0.05, B.centre);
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
        oneColour(
          box(0.045, 0.46, 0.006, x + e, 0.86 - d, -0.415, -0.2),
          uvRed,
        ),
      );
  }
  // Rear wheel housings, closed over the coil-overs (seen through the rear windows).
  for (const s of [1, -1])
    k.interiorParts.push(rbox(0.23, 0.2, 0.5, 0.06, s * 0.6, 0.6, -1.37));
  for (const s of [1, -1]) for (const flap of MUD_FLAPS) mudFlap(k, s, flap);
}

/** Mud flap: a ribbed rubber sheet that trails back at the bottom, bolted up under an alloy strip. */
function mudFlap(k: Kit, s: number, [z, y0, y1]: (typeof MUD_FLAPS)[0]): void {
  const W = 0.2;
  const X = z > 0 ? 0.71 : 0.73;
  const RIBS = 9;
  const cols = RIBS * 4;
  const rows = 6;
  const rubber = new Soup();
  const at = (i: number, j: number, side: number): Vtx => {
    const u = i / cols;
    const v = j / rows;
    // Ribs on the face you see from behind, dying out at the edges.
    const rib =
      0.0022 *
      Math.sin(u * RIBS * Math.PI) ** 2 *
      smoothstep(0, 0.12, v) *
      smoothstep(1, 0.9, v);
    const trail = 0.03 * v * v + 0.004 * Math.sin(u * Math.PI);
    return vtx(
      s * X + (u - 0.5) * W,
      lerp(y1, y0, v),
      z - trail - side * (0.005 + rib),
      uvFlap(u, v),
    );
  };
  for (const side of [0, 1])
    rubber.grid(
      Array.from({ length: rows + 1 }, (_, j) =>
        Array.from({ length: cols + 1 }, (_, i) => at(i, j, side)),
      ),
      [0, 0, side ? -1 : 1],
    );
  for (let j = 0; j < rows; j++)
    for (const [i, x] of [
      [0, -1],
      [cols, 1],
    ])
      rubber.quad(at(i, j, 0), at(i, j + 1, 0), at(i, j + 1, 1), at(i, j, 1), [
        x,
        0,
        0,
      ]);
  for (let i = 0; i < cols; i++)
    rubber.quad(
      at(i, rows, 0),
      at(i + 1, rows, 0),
      at(i + 1, rows, 1),
      at(i, rows, 1),
      [0, -1, 0],
    );
  k.paintParts.push(rubber.geometry(50));
  const top = y1 - 0.014;
  k.chrome.push(box(W - 0.01, 0.018, 0.003, s * X, top, z - 0.0125));
  for (const e of [-0.075, 0, 0.075])
    k.trimParts.push(cyl(0.006, 0.006, 6, s * X + e, top, z - 0.016, 'z'));
}

/** Body colour, clear of stripes and dust. */
const uvPlain = uvRear(0, 0.6);

/** The shell without the pieces of the road car's rear arches that stand in the vents' way, under the wide ones. */
function opened(g: BufferGeometry, well: boolean): BufferGeometry {
  const src = flat(g);
  const pos = src.getAttribute('position');
  const keep: number[] = [];
  /** A piece of the side that reaches above the box: it stays, its lower corners drawn up under the box's top. */
  const OVER = 0.69;
  const reaches = (t: number) =>
    Math.max(pos.getY(t), pos.getY(t + 1), pos.getY(t + 2)) > OVER;
  /** One that runs on behind the box's back wall stays too, drawn back behind it. */
  const WALL = -1.916;
  const trails = (t: number) =>
    Math.min(pos.getZ(t), pos.getZ(t + 1), pos.getZ(t + 2)) < WALL;
  /** Is the triangle at `t` in the way? By its middle: the wide arch hides the ragged edge. */
  const inWay = (t: number) => {
    const mid = (get: (i: number) => number) =>
      (get(t) + get(t + 1) + get(t + 2)) / 3;
    const x = mid((i) => Math.abs(pos.getX(i)));
    const y = mid((i) => pos.getY(i));
    const z = mid((i) => pos.getZ(i));
    const d = Math.hypot(y - B.WHEEL_R, z - B.AXLE_R);
    // The old lip and lining, all the way round: the wide arch has its own.
    if (x > (well ? 0.56 : 0.68) && y > 0.25 && d > 0.29 && d < 0.345)
      return true;
    if (
      y < (well ? 0.36 : 0.33) ||
      y > (z > -1.84 ? 0.668 : 0.64) ||
      z < -1.91 ||
      z > B.AXLE_R - 0.1
    )
      return false;
    return well
      ? d < 0.34 && x > 0.4
      : d > 0.29 && x > 0.68 && !reaches(t) && !trails(t);
  };
  for (let t = 0; t < pos.count; t += 3)
    if (!inWay(t)) keep.push(t, t + 1, t + 2);
  // Corners of the pieces that stayed for reaching past the box are drawn in under it: by position, so that every
  // piece meeting at a corner moves with it and no slit opens.
  const key = (i: number) =>
    [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => v.toFixed(4)).join();
  const moved = new Map<string, [y: number, z: number]>();
  if (!well)
    for (const i of keep) {
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      if (Math.abs(x) <= 0.68 || y <= 0.4 || z >= B.AXLE_R - 0.1 || z <= -1.9)
        continue;
      const t = i - (i % 3);
      if (y < 0.655 && z < -1.84 && trails(t)) moved.set(key(i), [y, -1.905]);
      else if (y < 0.672 && reaches(t)) moved.set(key(i), [0.672, z]);
    }
  const out = src.clone();
  for (const name of Object.keys(src.attributes)) {
    const a = src.getAttribute(name);
    const data = new Float32Array(keep.length * a.itemSize);
    keep.forEach((from, i) => {
      for (let c = 0; c < a.itemSize; c++)
        data[i * a.itemSize + c] = a.getComponent(from, c);
      if (name !== 'position' || well) return;
      const to = moved.get(key(from));
      if (to) data.set(to, i * 3 + 1);
      // The last pieces of the side above a duct end over its roof instead of hanging into it.
      const [x, y, z] = data.slice(i * 3, i * 3 + 3);
      if (y > 0.5 && y < 0.652 && z < -1.82 && z > -1.88 && Math.abs(x) > 0.68)
        data[i * 3 + 1] = 0.652;
    });
    out.setAttribute(name, new BufferAttribute(data, a.itemSize));
  }
  return out;
}

export function buildZastavaRallyBody(): {
  paint: BufferGeometry;
  parts: CarPartGeometry;
} {
  const base = buildZastavaBody(true);
  const k: Kit = {
    paint: new Soup(),
    trim: new Soup(),
    lining: new Soup(),
    carbon: new Soup(),
    chromeSoup: new Soup(),
    lens: new Soup(),
    trimParts: [],
    cage: [],
    chrome: [],
    lights: [],
    interiorParts: [],
    paintParts: [],
    reverse: [],
    headDish: new Soup(),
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
  const parts: CarPartGeometry = {
    ...p,
    trim: add(
      p.trim && opened(p.trim, true),
      k.trim.geometry(40),
      ...k.trimParts,
    ),
    carbon: add(p.carbon, k.carbon.geometry(30)),
    lights: add(p.lights, ...k.lights),
    interior: add(p.interior, k.lining.geometry(40), ...k.interiorParts),
    cage: add(p.cage, ...k.cage),
    chrome: add(p.chrome, k.chromeSoup.geometry(40), ...k.chrome),
    headReflector: add(p.headReflector, k.headDish.geometry(35)),
    lens: add(p.lens, k.lens.geometry(12)),
    reverseLens: mergeAll(k.reverse),
    amberReflector: add(p.amberReflector, k.amberRefl.geometry(20)),
    amberLens: add(p.amberLens, k.amberLens.geometry(30)),
    amber: p.amber,
  };
  for (const g of new Set(Object.values(parts))) if (g) shortened(g);
  return {
    paint: shortened(
      mergeAll([
        opened(base.paint, false),
        k.paint.geometry(35),
        ...k.paintParts,
      ]),
    ),
    parts,
  };
}
