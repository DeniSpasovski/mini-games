import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { clamp, creasedNormals, type P2, type V3 } from './mesh-kit';

/**
 * Panel gaps cut into a hand-built body: the triangles beside each shut line are split along the gap's
 * cross-section and pushed in, so a gap has rolled edges that catch the light, walls and a dark floor (a line
 * painted on the skin reads as a drawing). DOM-free.
 */

export interface Seam {
  /** The shut line, in the plane `plane` reads off a model-space point. Round its corners before passing it in. */
  path: P2[];
  closed?: boolean;
  plane: (p: V3) => P2;
  /**
   * The surface it is cut into, asked per triangle (centroid, unit normal). Keep its limits well away from the
   * line itself: a triangle left out beside the gap would not follow it.
   */
  on: (c: V3, n: V3) => boolean;
  /** Half the extra width (m), for a wider gap than the usual one. */
  wide?: number;
}

/**
 * Cross-section: [distance from the middle, depth] (m), from the floor's edge outwards - near-vertical walls,
 * then the edge rolling over.
 */
const PROFILE: P2[] = [
  [0.0022, 0.008],
  [0.0025, 0.0022],
  [0.0033, 0.0007],
  [0.0048, 0],
];
const REACH = PROFILE[PROFILE.length - 1][0];
/** Inside this distance the walls and the floor are unpainted. */
const DARK = 0.0025;
/** A gap that ends on the panel runs out over this length (m) instead of stopping dead. */
const RUN_OUT = 0.006;

/** Depth of the cross-section at distance `d` from the middle. */
function depthAt(d: number): number {
  if (d <= PROFILE[0][0]) return PROFILE[0][1];
  for (let i = 1; i < PROFILE.length; i++) {
    const [x1, y1] = PROFILE[i];
    if (d > x1) continue;
    const [x0, y0] = PROFILE[i - 1];
    return y0 + ((y1 - y0) * (d - x0)) / (x1 - x0);
  }
  return 0;
}

/** Fall of the depth per metre outwards: on the piece of the profile holding `mid`, smoothed at `d`. */
function slopeAt(d: number, mid: number): number {
  const slope = (i: number) =>
    i < 1 || i >= PROFILE.length
      ? 0
      : (PROFILE[i][1] - PROFILE[i - 1][1]) /
        (PROFILE[i][0] - PROFILE[i - 1][0]);
  let i = 0;
  while (i < PROFILE.length && PROFILE[i][0] < mid) i++;
  // The floor and the foot of the wall stay a sharp corner; the rolled edge is shaded smooth.
  if (i <= 1) return slope(i);
  for (const [k, side] of [
    [i - 1, i - 1],
    [i, i + 1],
  ])
    if (Math.abs(d - PROFILE[k][0]) < 1e-4 && k > 0)
      return (slope(i) + slope(side)) / 2;
  return slope(i);
}

interface Segment {
  /** Start, unit direction, left normal. */
  a: P2;
  d: P2;
  n: P2;
  /** Mitre tangents at both ends: the segment's strip lies between the lines through its ends square to them. */
  t0: P2;
  t1: P2;
  end: P2;
  /** Arc length at the start. */
  at: number;
  lo: P2;
  hi: P2;
}

interface Line {
  seam: Seam;
  segments: Segment[];
  length: number;
}

const unit = ([x, y]: P2): P2 => {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
};
const along = (p: P2, o: P2, d: P2) =>
  (p[0] - o[0]) * d[0] + (p[1] - o[1]) * d[1];

function prepare(seam: Seam): Line {
  const pts = seam.path.filter((p, i, all) => {
    const q = all[(i + all.length - 1) % all.length];
    return (
      (i === 0 && !seam.closed) || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4
    );
  });
  if (seam.closed) pts.push(pts[0]);
  const dirs = pts
    .slice(1)
    .map((p, i) => unit([p[0] - pts[i][0], p[1] - pts[i][1]]));
  const n = dirs.length;
  const mitre = (i: number): P2 => {
    const before = seam.closed
      ? dirs[(i + n - 1) % n]
      : dirs[Math.max(0, i - 1)];
    const after = seam.closed ? dirs[i % n] : dirs[Math.min(n - 1, i)];
    return unit([before[0] + after[0], before[1] + after[1]]);
  };
  const pad = REACH + (seam.wide ?? 0);
  let at = 0;
  const segments = dirs.map((d, i): Segment => {
    const a = pts[i];
    const end = pts[i + 1];
    const s: Segment = {
      a,
      end,
      d,
      n: [-d[1], d[0]],
      t0: mitre(i),
      t1: mitre(i + 1),
      at,
      lo: [Math.min(a[0], end[0]) - pad, Math.min(a[1], end[1]) - pad],
      hi: [Math.max(a[0], end[0]) + pad, Math.max(a[1], end[1]) + pad],
    };
    at += Math.hypot(end[0] - a[0], end[1] - a[1]);
    return s;
  });
  return { seam, segments, length: at };
}

/** Is `q` in the strip of this segment? */
const inStrip = (s: Segment, q: P2) =>
  along(q, s.a, s.t0) >= -1e-5 && along(q, s.end, s.t1) <= 1e-5;

interface Corner {
  p: V3;
  uv: P2;
  n: V3;
}

/** A convex piece of one of the skin's triangles (same winding). */
interface Piece {
  v: Corner[];
  /** The seams whose surface that triangle belongs to. */
  lines: Line[];
}

const mix = (a: Corner, b: Corner, t: number): Corner => ({
  p: [
    a.p[0] + (b.p[0] - a.p[0]) * t,
    a.p[1] + (b.p[1] - a.p[1]) * t,
    a.p[2] + (b.p[2] - a.p[2]) * t,
  ],
  uv: [a.uv[0] + (b.uv[0] - a.uv[0]) * t, a.uv[1] + (b.uv[1] - a.uv[1]) * t],
  n: [
    a.n[0] + (b.n[0] - a.n[0]) * t,
    a.n[1] + (b.n[1] - a.n[1]) * t,
    a.n[2] + (b.n[2] - a.n[2]) * t,
  ],
});

/** Split a piece where `f` (linear over it) is zero. */
function split(piece: Piece, f: (c: Corner) => number, out: Piece[]): void {
  const values = piece.v.map((c) => {
    const x = f(c);
    return Math.abs(x) < 2e-5 ? 0 : x;
  });
  if (!values.some((x) => x > 0) || !values.some((x) => x < 0)) {
    out.push(piece);
    return;
  }
  const sides: [Corner[], Corner[]] = [[], []];
  piece.v.forEach((c, i) => {
    const j = (i + 1) % piece.v.length;
    const x = values[i];
    const y = values[j];
    if (x >= 0) sides[0].push(c);
    if (x <= 0) sides[1].push(c);
    if (x * y < 0) {
      const at = mix(c, piece.v[j], x / (x - y));
      sides[0].push(at);
      sides[1].push(at);
    }
  });
  for (const v of sides) out.push({ v, lines: piece.lines });
}

const cut = (pieces: Piece[], f: (c: Corner) => number): Piece[] => {
  const out: Piece[] = [];
  for (const p of pieces) split(p, f, out);
  return out;
};

/** Does a piece come within the gap of this segment (by boxes, then by its distance from the line)? */
function meets(piece: Piece, line: Line, s: Segment): boolean {
  const q = piece.v.map((c) => line.seam.plane(c.p));
  for (const k of [0, 1] as const) {
    const x = q.map((p) => p[k]);
    if (Math.min(...x) > s.hi[k] || Math.max(...x) < s.lo[k]) return false;
  }
  const reach = REACH + (line.seam.wide ?? 0);
  const off = q.map((p) => along(p, s.a, s.n));
  return Math.min(...off) < reach && Math.max(...off) > -reach;
}

const centroid = (v: Corner[]): V3 => {
  const c: V3 = [0, 0, 0];
  for (const { p } of v) for (let k = 0; k < 3; k++) c[k] += p[k] / v.length;
  return c;
};

/** Split the pieces of one triangle along every line of a seam's cross-section. */
function divide(pieces: Piece[], line: Line): Piece[] {
  const { seam, segments } = line;
  const wide = seam.wide ?? 0;
  const offsets = PROFILE.flatMap(([d]) => [-(d + wide), d + wide]);
  for (const s of segments) {
    const near: Piece[] = [];
    const far: Piece[] = [];
    for (const p of pieces) (meets(p, line, s) ? near : far).push(p);
    if (!near.length) continue;
    let inside = cut(near, (c) => along(seam.plane(c.p), s.a, s.t0));
    inside = cut(inside, (c) => along(seam.plane(c.p), s.end, s.t1));
    let strip: Piece[] = [];
    for (const p of inside)
      (inStrip(s, seam.plane(centroid(p.v))) ? strip : far).push(p);
    for (const off of offsets)
      strip = cut(strip, (c) => along(seam.plane(c.p), s.a, s.n) - off);
    pieces = far.concat(strip);
  }
  return pieces;
}

/** Where a point lies against a seam: distance from the middle, its segment, the run-out factor. */
function locate(line: Line, p: V3) {
  const q = line.seam.plane(p);
  const wide = line.seam.wide ?? 0;
  let best: { d: number; side: number; seg: Segment; share: number } | null =
    null;
  for (const s of line.segments) {
    if (!inStrip(s, q)) continue;
    const off = along(q, s.a, s.n);
    const d = Math.abs(off) - wide;
    if (d >= REACH + 1e-5 || (best && d >= best.d)) continue;
    const u = s.at + along(q, s.a, s.d);
    const share = line.seam.closed
      ? 1
      : clamp(Math.min(u, line.length - u) / RUN_OUT, 0, 1);
    best = { d, side: off < 0 ? -1 : 1, seg: s, share };
  }
  return best;
}

const key = (p: V3) =>
  `${Math.round(p[0] * 2e4)},${Math.round(p[1] * 2e4)},${Math.round(p[2] * 2e4)}`;

/** The 3D direction in which a seam's signed distance grows, along a surface with normal `n`. */
function across(line: Line, p: V3, seg: Segment, n: Vector3): Vector3 {
  const q = line.seam.plane(p);
  const g = new Vector3();
  for (let k = 0; k < 3; k++) {
    const moved: V3 = [...p];
    moved[k] += 0.01;
    const r = line.seam.plane(moved);
    g.setComponent(
      k,
      ((r[0] - q[0]) * seg.n[0] + (r[1] - q[1]) * seg.n[1]) / 0.01,
    );
  }
  return g.addScaledVector(n, -g.dot(n)).normalize();
}

export interface Grooved {
  /** The painted skin with its gaps (position, uv, normal). */
  skin: BufferGeometry;
  /** Walls and floors of the gaps, for an unpainted material. */
  dark: BufferGeometry;
}

/** Cut `seams` into a triangle soup of positions and UVs (and normals: without them they are made by crease angle). */
export function cutPanelGaps(
  pos: readonly number[],
  uv: readonly number[],
  seams: Seam[],
  creaseDeg = 35,
  normals?: readonly number[],
): Grooved {
  const flat = new Float32Array(pos);
  // Shading normals of the uncut skin: the pieces inherit them, so nothing changes outside the gaps.
  const smooth = normals ?? creasedNormals(flat, creaseDeg);
  const lines = seams.map(prepare);
  const pieces: Piece[] = [];
  for (let f = 0; f < pos.length / 9; f++) {
    const corner = (c: number): Corner => {
      const i = f * 9 + c * 3;
      const j = f * 6 + c * 2;
      return {
        p: [pos[i], pos[i + 1], pos[i + 2]],
        uv: [uv[j], uv[j + 1]],
        n: [smooth[i], smooth[i + 1], smooth[i + 2]],
      };
    };
    const v = [corner(0), corner(1), corner(2)];
    const [a, b, c] = v.map(({ p }) => new Vector3(...p));
    const n = b.sub(a).cross(c.sub(a)).normalize();
    const at = centroid(v);
    const whole: Piece = { v, lines: [] };
    // Only the stretches of each seam that reach this triangle: the pieces cut from it need no others.
    for (const l of lines) {
      if (!l.seam.on(at, [n.x, n.y, n.z])) continue;
      const segments = l.segments.filter((s) => meets(whole, l, s));
      if (segments.length) whole.lines.push({ ...l, segments });
    }
    let own = [whole];
    for (const l of whole.lines) own = divide(own, l);
    pieces.push(...own);
  }

  // One displacement per position, so that the triangles sharing it stay together.
  const moves = new Map<string, { depth: number; n: Vector3 }>();
  for (const t of pieces) {
    for (const c of t.v) {
      const k = key(c.p);
      let m = moves.get(k);
      if (!m) moves.set(k, (m = { depth: 0, n: new Vector3() }));
      m.n.add(new Vector3(...c.n));
      for (const line of t.lines) {
        const hit = locate(line, c.p);
        if (hit)
          m.depth = Math.max(m.depth, depthAt(Math.max(0, hit.d)) * hit.share);
      }
    }
  }
  for (const m of moves.values()) m.n.normalize();

  const out = {
    skin: { pos: [] as number[], uv: [] as number[], n: [] as number[] },
    dark: { pos: [] as number[], uv: [] as number[], n: [] as number[] },
  };
  for (const t of pieces) {
    // The gap this piece lies in (if any): the deepest at its middle.
    const at = centroid(t.v);
    let gap: { line: Line; d: number; side: number; seg: Segment } | null =
      null;
    let share = 0;
    let deepest = 0;
    for (const line of t.lines) {
      const hit = locate(line, at);
      if (!hit) continue;
      const depth = depthAt(Math.max(0, hit.d)) * hit.share;
      if (depth <= deepest) continue;
      deepest = depth;
      share = hit.share;
      gap = { line, d: hit.d, side: hit.side, seg: hit.seg };
    }
    const to = gap && gap.d < DARK && share > 0.3 ? out.dark : out.skin;
    // Fanned into triangles; the flat ones stay, they close the skin once their corners move apart.
    const fan = t.v.slice(2).flatMap((c, i) => [t.v[0], t.v[i + 1], c]);
    for (const c of fan) {
      const m = moves.get(key(c.p))!;
      to.pos.push(
        ...new Vector3(...c.p).addScaledVector(m.n, -m.depth).toArray(),
      );
      to.uv.push(...c.uv);
      const n = new Vector3(...c.n).normalize();
      if (gap) {
        const d = Math.abs(
          along(gap.line.seam.plane(c.p), gap.seg.a, gap.seg.n),
        );
        const wide = gap.line.seam.wide ?? 0;
        const fall = slopeAt(d - wide, Math.max(0, gap.d));
        if (fall) {
          // The wall of a gap faces its middle.
          const g = across(gap.line, c.p, gap.seg, n);
          n.addScaledVector(g, fall * share * gap.side).normalize();
        }
      }
      to.n.push(n.x, n.y, n.z);
    }
  }
  const geometry = (s: typeof out.skin) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(s.pos), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(s.uv), 2));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(s.n), 3));
    return g;
  };
  return { skin: geometry(out.skin), dark: geometry(out.dark) };
}
