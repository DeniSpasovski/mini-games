/**
 * Splits a built car GLB's body into panels: each edge is rounded over like pressed metal, so it catches the light on one
 * side and turns into shade on the other, and the slot between two edges darkens with depth.
 *
 *   node scripts/car-model/glb-cut-gaps.mjs <car>/model.source.json [in.glb]      (last, after park-lods.mjs)
 *
 * The `shutLines` block (model space, metres):
 *
 *   seams    one line each:
 *              view     the plane it is drawn in: "side" (z, y), "top" (z, x), "rear" / "front" (x, y)
 *              path     [[a, b], ...] in that plane. End a line beyond the edge it runs into, or it fades out short of it.
 *                       Where the model already splits its panels (a hairline, the edges folded down), keep to within
 *                       4 mm of the split; elsewhere keep 8 mm clear of ledges
 *              mirror   true: the same line on the other side of the car too
 *              box      { x, y, z }: only triangles that reach into it (side / top view: x counts from the middle
 *                       towards the seam's side)
 *              edge     radius (m) of the rounded panel edges
 *              wide     half the extra width (m) of the slot: over 0 = wider, under 0 = narrower
 *              round    radius (m) for the path's sharp corners
 *
 * A band along each line is taken out of the skin and built again; the rest of the body stays as it was. The shaded inside
 * goes to the part "recess": the car's paint (CarModel.recessMaterial) times COLOR_0, how open that point is to the sky.
 * It does not run twice on one file: rebuild with stl-to-glb.mjs first.
 */
import fs from 'node:fs';

const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const file = process.argv[3] ?? cfg.output;
const lines = cfg.shutLines;

const glb = fs.readFileSync(file);
const jsonLength = glb.readUInt32LE(12);
const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
const bin = glb.subarray(28 + jsonLength);
if (json.asset.extras?.shutLines)
  throw new Error(`${file}: the gaps are already cut`);

const TYPES = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3 };
function read(i) {
  const a = json.accessors[i];
  const view = json.bufferViews[a.bufferView];
  const Type = TYPES[a.componentType];
  const n = WIDTH[a.type];
  if (view.byteStride && view.byteStride !== n * Type.BYTES_PER_ELEMENT)
    throw new Error('interleaved GLB');
  const at = bin.byteOffset + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return new Type(
    bin.buffer.slice(at, at + a.count * n * Type.BYTES_PER_ELEMENT),
  );
}

const prims = json.meshes[0].primitives.map((p) => ({
  name: json.materials[p.material].name,
  material: p.material,
  position: read(p.attributes.POSITION),
  normal: read(p.attributes.NORMAL),
  uv: read(p.attributes.TEXCOORD_0),
  // A lamp's shade and light (glb-tail-lamp.py), kept as they are.
  more: ['TEXCOORD_1', 'COLOR_0']
    .filter((k) => p.attributes[k] !== undefined)
    .map((k) => [
      k,
      read(p.attributes[k]),
      json.accessors[p.attributes[k]].type,
    ]),
  indices: read(p.indices),
}));

/** An indexed primitive as a triangle soup. */
const soup = (p) => {
  const out = { position: [], normal: [], uv: [] };
  for (const i of p.indices) {
    for (let k = 0; k < 3; k++) out.position.push(p.position[i * 3 + k]);
    for (let k = 0; k < 3; k++) out.normal.push(p.normal[i * 3 + k]);
    for (let k = 0; k < 2; k++) out.uv.push(p.uv[i * 2 + k]);
  }
  return out;
};

/** A triangle soup back to indexed arrays (equal corners shared). */
const weld = ({ position, normal, uv, open }) => {
  const at = new Map();
  const out = { position: [], normal: [], uv: [], open: [], indices: [] };
  for (let v = 0; v < position.length / 3; v++) {
    const corner = [
      ...position.slice(v * 3, v * 3 + 3),
      ...normal.slice(v * 3, v * 3 + 3),
      ...uv.slice(v * 2, v * 2 + 2),
      open[v],
    ];
    const key = corner.map((x) => Math.round(x * 2e4)).join(',');
    let i = at.get(key);
    if (i === undefined) {
      at.set(key, (i = at.size));
      out.position.push(...corner.slice(0, 3));
      out.normal.push(...corner.slice(3, 6));
      out.uv.push(...corner.slice(6, 8));
      out.open.push(corner[8]);
    }
    out.indices.push(i);
  }
  return out;
};

/** Half the width of the slot between two panels (plus the seam's `wide`). */
const SLOT = 0.0017;
/** Radius of the rounded panel edges (a seam's `edge`). */
const EDGE = 0.004;
/** The rounded edge as [degrees turned, how open to the sky]; it is plain paint up to `PLAIN`, shaded paint from there. */
const ROLL = [
  [20, 1],
  [40, 1],
  [60, 0.62],
  [80, 0.34],
];
const PLAIN = 2;
/** The walls below it: [depth under the edge (m), how open]. The floor spans between the two feet. */
const WALL = [
  [0.002, 0.18],
  [0.005, 0.07],
  [0.009, 0.03],
];
/** A gap that ends on the panel runs out over this length. */
const RUN_OUT = 0.006;
/** Points of a line closer together than this are one. */
const CLOSE = 4e-5;
/** How far beside a point of the cut edge the skin's height is also asked. */
const STEP = 6e-4;
/** The model axis each view looks along. */
const AXIS = { side: 0, top: 1, rear: 2, front: 2 };

const sub = (a, b) => a.map((v, i) => v - b[i]);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return a.map((v) => v / l);
};
const lerp = (a, b, t) => ({
  p: mix(a.p, b.p, t),
  uv: mix(a.uv, b.uv, t),
  n: mix(a.n, b.n, t),
});

/** Two neighbouring points whose paint lies further apart than they do (a chart spans metres, so under 1 per metre). */
const otherChart = (a, b) =>
  Math.hypot(...sub(a.uv, b.uv)) > Math.hypot(...sub(a.p, b.p)) + 0.004;

/** Cut a convex polygon where `f` is zero. */
function divide(poly, f) {
  const values = poly.map((c) => {
    const x = f(c);
    return Math.abs(x) < 1e-5 ? 0 : x;
  });
  if (!values.some((x) => x > 0) || !values.some((x) => x < 0)) return [poly];
  const sides = [[], []];
  poly.forEach((c, i) => {
    const j = (i + 1) % poly.length;
    const [x, y] = [values[i], values[j]];
    if (x >= 0) sides[0].push(c);
    if (x <= 0) sides[1].push(c);
    if (x * y < 0) {
      const at = lerp(c, poly[j], x / (x - y));
      sides[0].push(at);
      sides[1].push(at);
    }
  });
  return sides;
}

const middle = (poly) =>
  [0, 1, 2].map((k) => poly.reduce((sum, c) => sum + c.p[k], 0) / poly.length);

/** Take a band out of the skin along one seam and build the gap that fills it. */
function splitPanels(polys, seam, rolled, dark) {
  const axis = AXIS[seam.view];
  const out = seam.view === 'rear' ? -1 : seam.view === 'side' ? seam.side : 1;
  /** Which two model axes the seam's plane reads. */
  const axes = [0, 1].map((i) =>
    [0, 1, 2].findIndex((k) => seam.plane([0, 1, 2].map((j) => +(j === k)))[i]),
  );
  const slot = SLOT + (seam.wide ?? 0);
  const edge = seam.edge ?? EDGE;
  const half = slot + edge + 0.0004;
  const path = seam.path;
  let length = 0;
  const legs = path.slice(1).map((end, i) => {
    const a = path[i];
    const d = unit(sub(end, a));
    const leg = { a, end, d, n: [-d[1], d[0]], at: length };
    leg.length = Math.hypot(...sub(end, a));
    length += leg.length;
    return leg;
  });
  legs.forEach((leg, i) => {
    // Mitre lines at both ends: the leg's strip lies between them.
    leg.t0 = unit(mix((legs[i - 1] ?? leg).d, leg.d, 0.5));
    leg.t1 = unit(mix(leg.d, (legs[i + 1] ?? leg).d, 0.5));
  });
  const legAt = (u) => legs.findLast((leg) => leg.at <= u) ?? legs[0];
  /** The plane point `off` to the left of the path, at arc length `u`. */
  const beside = (u, off) => {
    const leg = legAt(u);
    return [0, 1].map(
      (i) => leg.a[i] + leg.d[i] * (u - leg.at) + leg.n[i] * off,
    );
  };

  const near = polys.filter(
    (poly) =>
      (seam.inBox(middle(poly)) || poly.some((c) => seam.inBox(c.p))) &&
      [0, 1].every((i) => {
        const q = poly.map((c) => seam.plane(c.p)[i]);
        const line = path.map((p) => p[i]);
        return (
          Math.min(...q) < Math.max(...line) + 2 * half &&
          Math.max(...q) > Math.min(...line) - 2 * half
        );
      }),
  );
  // The outer skin a line of sight meets at a point of the plane.
  const facing = near.flatMap((poly) =>
    poly
      .slice(2)
      .map((c, i) => [poly[0], poly[i + 1], c])
      .filter((t) => {
        const n = unit(cross(sub(t[1].p, t[0].p), sub(t[2].p, t[0].p)));
        return n[axis] * out >= 0.15;
      }),
  );
  /** With `level`: the skin nearest to that height instead, where one panel stands proud of the other. */
  const ray = (q, level) => {
    let best = null;
    for (const t of facing) {
      const [a, b, c] = t.map((v) => seam.plane(v.p));
      const area =
        (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (!area) continue;
      const v =
        ((q[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (q[1] - a[1])) / area;
      const w =
        ((b[0] - a[0]) * (q[1] - a[1]) - (q[0] - a[0]) * (b[1] - a[1])) / area;
      if (v < -1e-6 || w < -1e-6 || v + w > 1 + 1e-6) continue;
      const share = [1 - v - w, v, w];
      const at = (name) =>
        t[0][name].map((_, k) =>
          share.reduce((sum, s, j) => sum + s * t[j][name][k], 0),
        );
      const hit = { p: at('p'), uv: at('uv'), n: at('n') };
      const over = (h) =>
        level === undefined ? h.p[axis] * out : -Math.abs(h.p[axis] - level);
      if (!best || over(hit) > over(best)) best = hit;
    }
    return best;
  };
  /** The skin just outside the band at `u`, on the left (1) or right (-1). */
  const beyond = (u, side) =>
    ray(beside(u, side * (half + 0.0004))) ??
    ray(beside(u, side * (half + 0.002)));

  const inNear = new Set(near);
  const kept = polys.filter((poly) => !inNear.has(poly));
  const edges = { 1: [], [-1]: [] };
  let pieces = near;
  for (const leg of legs) {
    const q = (c) => sub(seam.plane(c.p), leg.a);
    const off = (c) => dot(q(c), leg.n);
    const far = [];
    let close = [];
    for (const poly of pieces) {
      const u = poly.map((c) => dot(q(c), leg.d));
      const v = poly.map(off);
      const apart =
        Math.min(...u) > leg.length + 2 * half ||
        Math.max(...u) < -2 * half ||
        Math.min(...v) >= half ||
        Math.max(...v) <= -half;
      (apart ? far : close).push(poly);
    }
    const t0 = (c) => dot(q(c), leg.t0);
    const t1 = (c) => dot(sub(seam.plane(c.p), leg.end), leg.t1);
    close = close.flatMap((p) => divide(p, t0)).flatMap((p) => divide(p, t1));
    const within = (c) => t0(c) >= -2e-5 && t1(c) <= 2e-5;
    const strip = [];
    for (const poly of close) {
      const c = { p: middle(poly) };
      (within(c) ? strip : far).push(poly);
    }
    const sliced = strip
      .flatMap((p) => divide(p, (c) => off(c) - half))
      .flatMap((p) => divide(p, (c) => off(c) + half));
    for (const poly of sliced) {
      const c = { p: middle(poly) };
      const u = leg.at + dot(q(c), leg.d);
      if (Math.abs(off(c)) < half) {
        // Only the outer skin and the walls folded down from it, not anything far behind.
        const top = [1, -1]
          .map((side) => beyond(u, side))
          .filter(Boolean)
          .map((hit) => hit.p[axis] * out);
        if (!top.length || c.p[axis] * out > Math.max(...top) - 0.025) continue;
      } else {
        for (const corner of poly)
          if (Math.abs(Math.abs(off(corner)) - half) < 3e-5)
            edges[Math.sign(off(corner))].push({
              ...corner,
              u: leg.at + dot(q(corner), leg.d),
            });
      }
      far.push(poly);
    }
    pieces = far;
  }

  // The new rim follows the cut skin corner for corner, so nothing shows between them.
  const grid = [
    ...legs.map((leg) => leg.at),
    length,
    RUN_OUT,
    length - RUN_OUT,
  ];
  for (let u = 0; u < length; u += 0.02) {
    grid.push(u);
    // Closer steps where a side's skin starts or ends.
    if ([1, -1].some((side) => !beyond(u, side) !== !beyond(u + 0.02, side)))
      for (let k = 1; k < 10; k++) grid.push(u + k * 0.002);
  }
  for (const side of [1, -1]) {
    edges[side] = edges[side].filter((e) => {
      // Also right beside it along the line: both ends of a step in the skin count.
      return [0, STEP, -STEP].some((step) => {
        const hit = beyond(e.u + step, side);
        return hit && Math.abs(hit.p[axis] - e.p[axis]) < 0.002;
      });
    });
    edges[side].sort((a, b) => a.u - b.u);
    for (const e of edges[side]) grid.push(e.u);
  }
  const at = [...grid]
    .filter((u) => u >= 0 && u <= length)
    .sort((a, b) => a - b)
    .filter((u, i, all) => !i || u - all[i - 1] > CLOSE);

  const rim = (u, side) => {
    const hit = beyond(u, side);
    if (!hit) return null;
    const list = edges[side];
    const next = list.findIndex((e) => e.u >= u - CLOSE);
    if (next < 0) return hit;
    const b = list[next];
    if (b.u - u < CLOSE) return b;
    const a = list[next - 1];
    if (!a) return hit;
    const c = lerp(a, b, (u - a.u) / (b.u - a.u));
    if (otherChart(a, b)) c.uv = hit.uv;
    return Math.abs(c.p[axis] - hit.p[axis]) < 0.002 ? c : hit;
  };

  // On the thin ledge of a crease the skin's normal says nothing about the panel: the gap takes its neighbour's.
  const steep = (skin) => Math.abs(skin.n[axis]) < 0.6;
  const rims = (side) => {
    const list = at.map((u) => rim(u, side));
    return list.map((skin, i) => {
      if (!skin || !steep(skin)) return skin;
      const best = list
        .map((other, j) => ({ other, far: Math.abs(at[j] - at[i]) }))
        .filter(({ other, far }) => other && far < 0.015 && !steep(other))
        .sort((a, b) => a.far - b.far)[0];
      return best ? { ...skin, n: best.other.n } : skin;
    });
  };
  const lefts = rims(1);
  const rights = rims(-1);
  /** Past the end of its own skin (at a slanted wheel arch) a side stops there: the row whose half it repeats. */
  const last = (list, i) => {
    const has = list.flatMap((skin, j) => (skin ? [j] : []));
    if (!has.length) return i;
    return Math.min(Math.max(i, has[0]), has[has.length - 1]);
  };

  const built = at.map((u, row) => {
    let left = lefts[row];
    let right = rights[row];
    if (!left && !right) return null;
    const share = Math.min(1, Math.min(u, length - u) / RUN_OUT);
    const leg = legAt(u);
    const corner = Math.abs(u - leg.at) < 2e-4 && u > 0;
    const m = corner ? [-leg.t0[1], leg.t0[0]] : leg.n;
    const stretch = 1 / Math.max(0.5, dot(m, leg.n));
    /** A point of the gap on one side: at `d` from the middle, `depth` into that side's skin. */
    const point = (skin, side, d, depth, roll, open = 1) => {
      const plane = [0, 1].map(
        (i) => beside(u, 0)[i] + side * d * stretch * m[i],
      );
      const n = unit(skin.n);
      const p = [0, 0, 0];
      p[axes[0]] = plane[0];
      p[axes[1]] = plane[1];
      // On the surface: its own height there, else the slope carried on from the edge (over the split).
      const slope = Math.max(0.35, Math.abs(n[axis])) * out;
      const flat =
        skin.p[axis] -
        axes.reduce((sum, k) => sum + n[k] * (p[k] - skin.p[k]), 0) / slope;
      const hit = ray(plane, flat);
      p[axis] =
        hit && Math.abs(hit.p[axis] - flat) < 0.002 ? hit.p[axis] : flat;
      // Into the metal, not along the view: a line also runs over skin that turns away.
      for (let k = 0; k < 3; k++) p[k] -= n[k] * depth * share;
      const g = [0, 0, 0];
      g[axes[0]] = -side * m[0];
      g[axes[1]] = -side * m[1];
      const across = unit(
        sub(
          g,
          n.map((v) => v * dot(g, n)),
        ),
      );
      const a = (roll * share * Math.PI) / 180;
      return {
        p,
        uv: skin.uv,
        open: 1 - (1 - open) * share,
        n: unit(n.map((v, i) => v * Math.cos(a) + across[i] * Math.sin(a))),
      };
    };
    // Where one side has no skin of this part (a lamp, a hole), it mirrors the other's depth.
    const mirrored = (skin, side) => ({
      ...skin,
      p: point(skin, side, half, 0, 0).p,
    });
    left ??= mirrored(right, 1);
    right ??= mirrored(left, -1);
    // Both walls go down the same way, or they would cross where the two panels lean differently.
    const down = unit(unit(left.n).map((v, i) => v + unit(right.n)[i]));
    const half3 = (skin, side) => [
      { ...skin, open: 1, n: unit(skin.n) },
      ...ROLL.map(([turn, open]) => {
        const a = (turn * Math.PI) / 180;
        const d = slot + edge * (1 - Math.sin(a));
        return point(skin, side, d, edge * (1 - Math.cos(a)), turn, open);
      }),
      ...WALL.map(([depth, open]) => {
        const foot = point(skin, side, slot, edge, 88, open);
        return {
          ...foot,
          p: foot.p.map((v, i) => v - down[i] * depth * share),
        };
      }),
    ];
    return {
      m,
      cross: [...half3(left, 1), ...half3(right, -1).reverse()],
    };
  });

  const count = 2 * (1 + ROLL.length + WALL.length);
  const rows = built.map((row, i) => {
    if (!row) return null;
    const [l, k] = [built[last(lefts, i)], built[last(rights, i)]];
    if (!l || !k) return row;
    return {
      m: row.m,
      cross: [...l.cross.slice(0, count / 2), ...k.cross.slice(count / 2)],
    };
  });
  for (let i = 1; i < rows.length; i++) {
    if (!rows[i - 1] || !rows[i]) continue;
    for (let k = 0; k + 1 < count; k++) {
      const floor = k === count / 2 - 1;
      let [a, b] = [rows[i - 1].cross[k], rows[i - 1].cross[k + 1]];
      let [c, d] = [rows[i].cross[k], rows[i].cross[k + 1]];
      // One face stays on one chart of the paint: across two it would show whatever is painted between them.
      if (floor) {
        b = { ...b, uv: a.uv };
        d = { ...d, uv: c.uv };
      }
      if (otherChart(a, c)) {
        c = { ...c, uv: a.uv };
        d = { ...d, uv: b.uv };
      }
      // Faces from the skin inwards, on either side.
      const deep = Math.min(k, count - 2 - k);
      // Which way the face has to look: the floor out of the car, the rest where its corners' normals point.
      const look = [a, b, c, d].reduce(
        (sum, q) => sum.map((v, n) => v + q.n[n]),
        [0, 0, 0],
      );
      if (floor)
        look.splice(0, 3, ...[0, 1, 2].map((n) => +(n === axis) * out));
      for (let tri of [
        [a, b, d],
        [a, d, c],
      ]) {
        const n = cross(sub(tri[1].p, tri[0].p), sub(tri[2].p, tri[0].p));
        if (Math.hypot(...n) < 1e-10) continue;
        if (dot(n, look) < 0) tri = [tri[0], tri[2], tri[1]];
        (deep < PLAIN ? rolled : dark).push(tri);
      }
    }
  }
  return kept.concat(pieces);
}

/** A soup as polygons, and polygons (fanned) back into a soup. */
const polygons = ({ position, normal, uv }) =>
  Array.from({ length: position.length / 9 }, (_, f) =>
    [0, 1, 2].map((k) => ({
      p: position.slice(f * 9 + k * 3, f * 9 + k * 3 + 3),
      n: normal.slice(f * 9 + k * 3, f * 9 + k * 3 + 3),
      uv: uv.slice(f * 6 + k * 2, f * 6 + k * 2 + 2),
    })),
  );
const triangles = (polys) => {
  const out = { position: [], normal: [], uv: [], open: [] };
  for (const poly of polys)
    for (let i = 2; i < poly.length; i++)
      for (const c of [poly[0], poly[i - 1], poly[i]]) {
        out.position.push(...c.p);
        out.normal.push(...unit(c.n));
        out.uv.push(...c.uv);
        out.open.push(c.open ?? 1);
      }
  return out;
};

/** Corners closer together than this are one point, and a corner this close to another face's edge lies on it. */
const SAME = 6e-5;
/** Give every corner that nearly meets another the very same position, and split the edges other corners lie on: else pinholes
 * show between the faces. */
function stitch(polys, others) {
  const size = 0.02;
  const cells = new Map();
  const cellAt = (p) => p.map((v) => Math.floor(v / size));
  const near = (p) => {
    const found = [];
    const [lo, hi] = [-SAME, SAME].map((d) => cellAt(p.map((v) => v + d)));
    for (let x = lo[0]; x <= hi[0]; x++)
      for (let y = lo[1]; y <= hi[1]; y++)
        for (let z = lo[2]; z <= hi[2]; z++)
          found.push(...(cells.get(`${x},${y},${z}`) ?? []));
    return found;
  };
  const snap = (c) => {
    let p = near(c.p).find((q) => Math.hypot(...sub(q, c.p)) < SAME);
    if (!p) {
      p = c.p;
      const key = cellAt(p).join();
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(p);
    }
    return { ...c, p };
  };
  const snapped = polys.map((poly) => poly.map(snap));
  others.forEach((poly, i) => (others[i] = poly.map(snap)));
  return snapped.flatMap((poly) => {
    const ring = poly.flatMap((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const along = sub(b.p, a.p);
      const length = Math.hypot(...along);
      const on = new Map();
      const steps = Math.ceil(length / (size / 4));
      const seen = new Set();
      for (let k = 0; k <= steps; k++) {
        const cell = cellAt(mix(a.p, b.p, k / steps));
        for (let n = 0; n < 27; n++) {
          const key = [n % 3, ((n / 3) | 0) % 3, (n / 9) | 0]
            .map((d, j) => cell[j] + d - 1)
            .join();
          if (seen.has(key)) continue;
          seen.add(key);
          for (const p of cells.get(key) ?? []) {
            const t = dot(sub(p, a.p), along) / length ** 2;
            if (t * length < SAME || (1 - t) * length < SAME) continue;
            if (Math.hypot(...sub(p, mix(a.p, b.p, t))) < SAME) on.set(p, t);
          }
        }
      }
      return [
        a,
        ...[...on]
          .sort((x, y) => x[1] - y[1])
          .map(([p, t]) => ({ ...lerp(a, b, t), p })),
      ];
    });
    if (ring.length === poly.length) return [poly];
    // Fanned from its middle: from a corner, faces along a split edge would be flat.
    const mean = (name) =>
      poly[0][name].map(
        (_, k) => poly.reduce((sum, c) => sum + c[name][k], 0) / poly.length,
      );
    const centre = { p: mean('p'), uv: mean('uv'), n: mean('n') };
    return ring.map((c, i) => [centre, c, ring[(i + 1) % ring.length]]);
  });
}

/** The path with its corners (over 20 degrees) rounded by `r`. */
function rounded(path, r) {
  if (!r) return path;
  const out = [path[0]];
  for (let i = 1; i + 1 < path.length; i++) {
    const [a, b, c] = [path[i - 1], path[i], path[i + 1]];
    const u = [a[0] - b[0], a[1] - b[1]];
    const v = [c[0] - b[0], c[1] - b[1]];
    const lu = Math.hypot(...u);
    const lv = Math.hypot(...v);
    const turn = Math.PI - Math.acos((u[0] * v[0] + u[1] * v[1]) / (lu * lv));
    if (turn < Math.PI / 9) {
      out.push(b);
      continue;
    }
    const t = Math.min(r * Math.tan(turn / 2), lu * 0.45, lv * 0.45);
    const s = [b[0] + (u[0] / lu) * t, b[1] + (u[1] / lu) * t];
    const e = [b[0] + (v[0] / lv) * t, b[1] + (v[1] / lv) * t];
    // Quadratic curve with the corner as its control point.
    for (let k = 0; k <= 5; k++) {
      const q = k / 5;
      out.push(
        [0, 1].map(
          (j) => (1 - q) ** 2 * s[j] + 2 * q * (1 - q) * b[j] + q * q * e[j],
        ),
      );
    }
  }
  out.push(path[path.length - 1]);
  return out;
}

const PLANE = {
  side: (p) => [p[2], p[1]],
  top: (p) => [p[2], p[0]],
  rear: (p) => [p[0], p[1]],
  front: (p) => [p[0], p[1]],
};

const seams = (lines.seams ?? []).flatMap((s) => {
  if (!PLANE[s.view]) throw new Error(`shutLines: unknown view ${s.view}`);
  return (s.mirror ? [1, -1] : [1]).map((side) => {
    // The x coordinate of the path flips on the other side; a side view's sits in (z, y) and needs no flip.
    const xAt = s.view === 'top' ? 1 : s.view === 'side' ? -1 : 0;
    const path = rounded(s.path, s.round).map((p) =>
      p.map((v, i) => (i === xAt ? v * side : v)),
    );
    const sided = s.view === 'side' || s.view === 'top';
    const inBox = (c) => {
      const at = [sided ? c[0] * side : Math.abs(c[0]), c[1], c[2]];
      return ['x', 'y', 'z'].every(
        (k, i) => !s.box?.[k] || (at[i] >= s.box[k][0] && at[i] <= s.box[k][1]),
      );
    };
    const { view, wide, edge } = s;
    return { view, side, path, plane: PLANE[view], inBox, wide, edge };
  });
});

const body = prims.find((p) => p.name === 'body');
if (!body) throw new Error(`${file} has no part "body"`);
if (prims.some((p) => p.name === 'recess'))
  throw new Error(`${file} already has a part "recess"`);
const before = body.indices.length / 3;
let polys = polygons(soup(body));
const rolled = [];
const dark = [];
for (const seam of seams) polys = splitPanels(polys, seam, rolled, dark);
polys = stitch(polys.concat(rolled), dark);
Object.assign(body, weld(triangles(polys)), { open: undefined });
const material = json.materials.push({ name: 'recess' }) - 1;
prims.push({ name: 'recess', material, ...weld(triangles(dark)) });

// Write the file again with fresh buffers (same layout as stl-to-glb.mjs).
const out = {
  asset: { ...json.asset, extras: { ...json.asset.extras, shutLines: true } },
  scene: json.scene,
  scenes: json.scenes,
  nodes: json.nodes,
  meshes: [{ name: json.meshes[0].name, primitives: [] }],
  materials: json.materials,
  buffers: [{ byteLength: 0 }],
  bufferViews: [],
  accessors: [],
};
const chunks = [];
let offset = 0;
function add(array, type, componentType, target, bounds) {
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
      POSITION: add(position, 'VEC3', 5126, 34962, { min, max }),
      NORMAL: add(new Float32Array(p.normal), 'VEC3', 5126, 34962),
      TEXCOORD_0: add(new Float32Array(p.uv), 'VEC2', 5126, 34962),
      ...(p.open && {
        COLOR_0: add(
          Float32Array.from(p.open.flatMap((v) => [v, v, v])),
          'VEC3',
          5126,
          34962,
        ),
      }),
      ...Object.fromEntries(
        (p.more ?? []).map(([k, values, type]) => [
          k,
          add(values, type, 5126, 34962),
        ]),
      ),
    },
    indices: add(indices, 'SCALAR', wide ? 5125 : 5123, 34963),
    material: p.material,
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
  `${seams.length} seams cut: body ${before} -> ${body.indices.length / 3} triangles, recess ${dark.length}; wrote ${file}`,
);
