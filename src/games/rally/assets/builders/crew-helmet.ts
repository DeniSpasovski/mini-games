import { BufferAttribute, BufferGeometry, Color } from 'three';
import type { CrewLivery } from '../../cars/shared/livery';
import { CREW_HELMET, type HelmetMesh } from '../../engine/crew-helmet.data';
import { dataView } from '../../../../shared/data-bin';
import { clip, join, normals, seal, type Surf } from './people-surf';

/**
 * A full-face helmet with its visor down, painted in the car's colours. The shell, visor, vents and hinges are a
 * modelled helmet (scripts/crew/helmet.py + pack-helmet.mjs; credits: THIRD-PARTY.md); the designs are cut into
 * its surface here (people-surf.ts `clip`), so every paint edge is sharp at any mesh density. Head frame: the origin is
 * the centre of the head, +Z the face, +Y up, metres. Of the head only the neck shows, under the back of the shell.
 */

export interface HelmetParts {
  /** The painted shell and the visor: vertex colours, for a glossy material. */
  shell: BufferGeometry;
  /** Rubber edges: vertex colours, matt. */
  trim: BufferGeometry;
}

/** Top of the shell above the centre of the head (m): the room a helmet needs under a roof. */
export const HELMET_TOP = 0.162;
/** The back of the shell behind the centre of the head, at the height of the neck restraint's collar (m). */
export const HELMET_BACK = 0.152;
/** Where the head restraint's tethers clip on, either side at the back (the left one; mirror x). */
export const HELMET_POST: [number, number, number] = [0.102, -0.07, -0.088];

const RUBBER = '#141518';
/** A dark smoke visor. */
const VISOR = '#0b0d12';
/** Metres per radian round the shell at the height of the visor (outlines are drawn in this unrolled plane). */
const WRAP = 0.14;
/** Depth of the rolled edge round the openings of the shell. */
const ROLL = 0.009;

/** A packed part as a surface; null when this level leaves it out. */
function surfOf(m: HelmetMesh | null): Surf | null {
  if (!m) return null;
  const pos = dataView(m.position);
  const nor = dataView(m.normal);
  const idx = dataView(m.index);
  const n = m.position.length / 12;
  return {
    n,
    a: {
      pos: Float32Array.from({ length: n * 3 }, (_, i) =>
        pos.getFloat32(i * 4, true),
      ),
      nor: Float32Array.from({ length: n * 3 }, (_, i) => nor.getInt8(i) / 127),
    },
    idx: Array.from({ length: m.index.length / 2 }, (_, i) =>
      idx.getUint16(i * 2, true),
    ),
  };
}

/** The value per direction round the head (`bins` of them) that `pick` keeps of the points' heights. */
function rim(
  s: Surf,
  pick: (a: number, b: number) => number,
): (x: number, z: number) => number {
  const BINS = 24;
  const at = (x: number, z: number): number =>
    ((Math.atan2(x, z) / (Math.PI * 2) + 1) % 1) * BINS;
  const out: (number | undefined)[] = new Array(BINS).fill(undefined);
  const p = s.a.pos;
  for (let i = 0; i < s.n; i++) {
    const b = Math.round(at(p[i * 3], p[i * 3 + 2])) % BINS;
    const y = p[i * 3 + 1];
    out[b] = out[b] === undefined ? y : pick(out[b]!, y);
  }
  // A direction with no point takes its neighbour's.
  for (let k = 0; k < BINS * 2; k++)
    out[k % BINS] ??= out[(k + BINS - 1) % BINS];
  return (x, z) => {
    const u = at(x, z);
    const i = Math.floor(u);
    const t = u - i;
    return out[i % BINS]! * (1 - t) + out[(i + 1) % BINS]! * t;
  };
}

/** The outermost point of a surface in the direction `phi` (0 = the front, + = the left) at height `y`. */
function onShell(s: Surf, phi: number, y: number): [number, number, number] {
  const p = s.a.pos;
  const dx = Math.sin(phi);
  const dz = Math.cos(phi);
  let far = 0;
  // Ray against every triangle (Moller-Trumbore), from the axis of the head outwards.
  for (let f = 0; f < s.idx.length; f += 3) {
    const a = s.idx[f] * 3;
    const b = s.idx[f + 1] * 3;
    const c = s.idx[f + 2] * 3;
    const ux = p[b] - p[a];
    const uy = p[b + 1] - p[a + 1];
    const uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a];
    const vy = p[c + 1] - p[a + 1];
    const vz = p[c + 2] - p[a + 2];
    const hx = -dz * vy;
    const hy = dz * vx - dx * vz;
    const hz = dx * vy;
    const det = ux * hx + uy * hy + uz * hz;
    if (Math.abs(det) < 1e-12) continue;
    const u = -(p[a] * hx + (p[a + 1] - y) * hy + p[a + 2] * hz) / det;
    if (u < 0 || u > 1) continue;
    const tx = -p[a];
    const ty = y - p[a + 1];
    const tz = -p[a + 2];
    const qx = ty * uz - tz * uy;
    const qy = tz * ux - tx * uz;
    const qz = tx * uy - ty * ux;
    const v = (dx * qx + dz * qz) / det;
    if (v < 0 || u + v > 1) continue;
    far = Math.max(far, (vx * qx + vy * qy + vz * qz) / det);
  }
  return [dx * far, y, dz * far];
}

type At = (x: number, y: number, z: number) => number;

const fieldOf = (s: Surf, f: At): Float32Array => {
  const out = new Float32Array(s.n);
  const p = s.a.pos;
  for (let i = 0; i < s.n; i++) {
    const v = f(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    // A vertex an earlier cut left on this line by rounding is on it (else every cut slivers the same triangles).
    out[i] = Math.abs(v) < 1e-6 ? 0 : v;
  }
  return out;
};

/** The two sides of a cut: where `f` >= 0 and where it is < 0. */
function cut(s: Surf, f: At): [Surf, Surf] {
  const v = fieldOf(s, f);
  return [
    clip(s, v),
    clip(
      s,
      v.map((x) => -x),
    ),
  ];
}

interface Painted {
  s: Surf;
  color: string;
}

/**
 * Paints the part of every piece where `f` >= 0 (a list: where all of them are, cut one after the other, so each edge
 * is as exact as a single cut and a band narrower than a triangle is not lost).
 */
function tint(pieces: Painted[], f: At | At[], color: string): Painted[] {
  const fs = Array.isArray(f) ? f : [f];
  const out: Painted[] = [];
  for (const p of pieces) {
    let inside = p.s;
    for (const fk of fs) {
      const [a, rest] = cut(inside, fk);
      if (rest.idx.length) out.push({ s: rest, color: p.color });
      inside = a;
      if (!inside.idx.length) break;
    }
    if (inside.idx.length) out.push({ s: inside, color });
  }
  return out;
}

/** Distance round the shell from the front centre (m, signed), for outlines drawn on it. */
const round = (x: number, z: number): number => Math.atan2(x, z) * WRAP;

/** A grid surface: `rows` of `cols` points, closed round. */
function tube(rows: [number, number, number][][]): Surf {
  const nr = rows.length;
  const nc = rows[0].length;
  const pos = new Float32Array(nr * nc * 3);
  rows.forEach((r, j) => r.forEach((p, i) => pos.set(p, (j * nc + i) * 3)));
  const idx: number[] = [];
  for (let j = 0; j < nr - 1; j++)
    for (let i = 0; i < nc; i++) {
      const a = j * nc + i;
      const b = j * nc + ((i + 1) % nc);
      const c = a + nc;
      const d = b + nc;
      idx.push(a, c, b, b, c, d);
    }
  const s: Surf = { n: nr * nc, a: { pos, nor: new Float32Array(0) }, idx };
  s.a.nor = normals(s);
  return s;
}

/** The faces `idx` of `s` with only the vertices they use. */
function compact(s: Surf, idx: number[]): Surf {
  const map = new Map<number, number>();
  const out = idx.map((i) => {
    let j = map.get(i);
    if (j === undefined) map.set(i, (j = map.size));
    return j;
  });
  const a: Record<string, Float32Array> = {};
  for (const [name, col] of Object.entries(s.a)) {
    const st = col.length / s.n;
    const to = new Float32Array(map.size * st);
    for (const [i, j] of map)
      for (let q = 0; q < st; q++) to[j * st + q] = col[i * st + q];
    a[name] = to;
  }
  return { n: map.size, a, idx: out };
}

function geometry(pieces: Painted[]): BufferGeometry {
  const s = join(
    pieces.map((p) => {
      const c = new Color(p.color);
      const color = new Float32Array(p.s.n * 3);
      for (let i = 0; i < p.s.n; i++) color.set([c.r, c.g, c.b], i * 3);
      return {
        n: p.s.n,
        a: { pos: p.s.a.pos, nor: p.s.a.nor, color },
        idx: p.s.idx,
      };
    }),
  );
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(s.a.pos, 3));
  g.setAttribute('normal', new BufferAttribute(s.a.nor, 3));
  g.setAttribute('color', new BufferAttribute(s.a.color, 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(s.n * 2), 2));
  g.setIndex(s.idx);
  return g;
}

/**
 * The paint of a shell, as layers over its base colour (a later one covers an earlier one). Layouts after the classic
 * ones of racing helmets - bands round the shell, stripes over the crown, a block of leaning stripes, a two-colour
 * split, a wedge rising from the chin to the back, a crown cap with its pin ring - each carrying the motif of the
 * livery in its colours; `strip` is the sun strip along the top of the visor. Shapes only: no lettering or emblems.
 * Drawn in the unrolled plane (`u` = distance round the shell from the front centre, y = height) and, on the crown, in
 * plan.
 */
function design(
  { main, second, third, motif }: CrewLivery,
  hi: boolean,
): {
  base: string;
  layers: [At[], string][];
  strip: string;
} {
  const layers: [At[], string][] = [];
  const u = (x: number, z: number): number => Math.abs(round(x, z));
  /** A band of a measure of the unrolled plane. */
  const band = (
    m: (u: number, y: number) => number,
    lo: number,
    hi: number,
  ): At[] => [(x, y, z) => m(u(x, z), y) - lo, (x, y, z) => hi - m(u(x, z), y)];
  const paint = (f: At[], color: string): void => {
    layers.push([f, color]);
  };
  /** Pin lines and the thinnest stripes: on the close-up mesh only. */
  const fine = (f: At[], color: string): void => {
    if (hi) layers.push([f, color]);
  };
  /** A crown cap with a pin ring under it. */
  const cap = (color: string, ring: string, y0 = 0.146): void => {
    paint([(_x, y) => y - y0], color);
    fine([(_x, y) => y - (y0 - 0.009), (_x, y) => y0 - 0.004 - y], ring);
  };
  /** A wedge from under the chin rising to the back, a pin line along its edge. */
  const wedge = (color: string, line: string, y0 = -0.088, k = 0.3): void => {
    const w = (uu: number, y: number): number => y0 + k * uu - y;
    paint([(x, y, z) => w(u(x, z), y)], color);
    fine(band(w, -0.016, -0.009), line);
  };

  switch (motif) {
    case 'plain': {
      // Bands round the shell: a broad one above the port between two pin lines, the wedge under it.
      paint(
        band((_u, y) => y, 0.066, 0.1),
        main,
      );
      fine(
        band((_u, y) => y, 0.106, 0.112),
        third,
      );
      wedge(main, third);
      cap(main, third);
      return { base: second, layers, strip: main };
    }
    case 'stripes': {
      // Twin stripes over the crown from brow to nape between pin lines, two straight lines back from the port.
      paint(
        band((_u, y) => y, -0.034, -0.01),
        second,
      );
      fine(
        band((_u, y) => y, -0.046, -0.04),
        third,
      );
      paint([(_x, y) => -0.12 - y], third);
      const twin: [number, number, string][] = [
        [0.009, 0.036, second],
        [0.043, 0.048, third],
      ];
      // Each side on its own: |x| is not straight across a triangle on the middle, and cut the edges ragged.
      for (const [lo, hi2, c] of twin)
        for (const sd of [1, -1])
          (c === third ? fine : paint)(
            [(x) => sd * x - lo, (x) => hi2 - sd * x],
            c,
          );
      return { base: main, layers, strip: main };
    }
    case 'slant': {
      // A block of leaning stripes on each side that thin out to the back, under a crown cap.
      const lean = (uu: number, y: number): number => uu + 0.5 * y;
      const stripes: [number, number, string][] = [
        [0.2, 0.262, second],
        [0.277, 0.314, third],
        [0.329, 0.352, second],
        [0.364, 0.376, third],
        [0.388, 0.395, second],
      ];
      stripes.forEach(([lo, hi2, c], k) =>
        (k < 3 ? paint : fine)(band(lean, lo, hi2), c),
      );
      paint([(_x, y) => y - 0.112], main);
      // The chin the other way: a bib that runs out towards the sides.
      const bib = (uu: number, y: number): number => -0.064 - 0.3 * uu - y;
      paint([(x, y, z) => bib(u(x, z), y)], second);
      fine(band(bib, -0.015, -0.008), third);
      cap(second, third, 0.132);
      return { base: main, layers, strip: second };
    }
    case 'split': {
      // Two colours on a leaning line with a band of the third between: the face one, the back the other; a square in
      // a square on the crown.
      const lean = (uu: number, y: number): number => uu + 0.45 * y;
      paint([(x, y, z) => 0.212 - lean(u(x, z), y)], second);
      paint(band(lean, 0.19, 0.212), third);
      fine(band(lean, 0.226, 0.233), third);
      paint([(_x, y) => -0.126 - y], third);
      const square = (w: number, z0: number, z1: number): At[] => [
        (x) => w - Math.abs(x),
        (_x, _y, z) => z - z0,
        (_x, _y, z) => z1 - z,
        (_x, y) => y - 0.1,
      ];
      paint(square(0.052, -0.075, 0.029), third);
      paint(square(0.028, -0.051, 0.005), main);
      return { base: main, layers, strip: second };
    }
    case 'peaks': {
      // A mountain range round the shell: the far one in the third colour, the near one in the second over it.
      const peak = (u0: number, y0: number, k: number): At[] => [
        (x, y, z) => y0 - y - k * (u(x, z) - u0),
        (x, y, z) => y0 - y + k * (u(x, z) - u0),
      ];
      for (const [u0, y0] of [
        [0.28, 0.04],
        [0.39, 0.066],
      ])
        paint(peak(u0, y0, 1.25), third);
      paint([(_x, y) => -0.098 - y], second);
      fine(peak(0.105, -0.066, 0.7), second);
      for (const [u0, y0] of [
        [0.225, -0.028],
        [0.335, 0.004],
        [0.44, -0.02],
      ])
        paint(peak(u0, y0, 1.15), second);
      // A chevron over the crown, pointing ahead.
      const v = (x: number, z: number): number => z + 0.9 * Math.abs(x);
      paint(
        [
          (x, _y, z) => v(x, z) + 0.065,
          (x, _y, z) => -0.03 - v(x, z),
          (_x, y) => y - 0.09,
        ],
        third,
      );
      fine(
        [
          (x, _y, z) => v(x, z) + 0.02,
          (x, _y, z) => -0.008 - v(x, z),
          (_x, y) => y - 0.09,
        ],
        second,
      );
      return { base: main, layers, strip: second };
    }
    case 'swoosh': {
      // A swoosh of three crescents on each side, from the chin up to the back.
      const arcs = (deep: number, flat: number): At[] => {
        const p = [0.02, -0.122];
        const q = [0.44, 0.07];
        const c = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        const n = [(q[1] - p[1]) / c, -(q[0] - p[0]) / c];
        const arc = (sag: number): number[] => {
          const r = (c * c) / (8 * sag) + sag / 2;
          return [mid[0] + n[0] * (sag - r), mid[1] + n[1] * (sag - r), r];
        };
        const a = arc(deep);
        const b = arc(flat);
        return [
          (x, y, z) => a[2] - Math.hypot(u(x, z) - a[0], y - a[1]),
          (x, y, z) => Math.hypot(u(x, z) - b[0], y - b[1]) - b[2],
        ];
      };
      paint(arcs(0.05, 0.012), second);
      fine(arcs(0.066, 0.058), third);
      fine(arcs(0.082, 0.076), second);
      cap(second, third);
      return { base: main, layers, strip: second };
    }
    case 'checker': {
      // A band of checkers round the shell above the port, between pin lines; the wedge under it.
      const n = 15;
      const du = (Math.PI * WRAP) / n;
      const rows = [0.058, 0.084, 0.11];
      for (let r = 0; r < 2; r++)
        for (let k = 0; k < n; k++)
          if ((k + r) % 2 === 0)
            // The row first: only that is then cut along the cell's edges.
            paint(
              [
                (_x, y) => y - rows[r],
                (_x, y) => rows[r + 1] - y,
                ...band((uu) => uu, k * du, (k + 1) * du),
              ],
              second,
            );
      fine(
        band((_u, y) => y, 0.048, 0.054),
        third,
      );
      fine(
        band((_u, y) => y, 0.114, 0.12),
        third,
      );
      wedge(second, third);
      cap(second, third);
      return { base: main, layers, strip: second };
    }
  }
}

/** An egg of a head inside the shell. */
function head(around: number, down: number): Surf {
  return tube(
    Array.from({ length: down + 1 }, (_, j) => {
      const th = 0.05 + (j / down) * (Math.PI - 0.1);
      return Array.from(
        { length: around },
        (_c, i): [number, number, number] => {
          const a = (i / around) * Math.PI * 2;
          return [
            Math.sin(a) * Math.sin(th) * 0.108,
            Math.cos(th) * 0.128 - 0.004,
            Math.cos(a) * Math.sin(th) * 0.138 + 0.012,
          ];
        },
      );
    }),
  );
}

/** The helmet round a head (its centre at the origin). `hi` = the close-up mesh. */
export function helmet(paint: CrewLivery, hi: boolean): HelmetParts {
  const lod = hi ? 0 : 1;
  const bare = surfOf(CREW_HELMET.shell[lod])!;
  const look = design(paint, hi);
  const matt: Painted[] = [];
  // A rolled edge round the openings (the neck, the eye port): the shell's own faces stay first.
  const sealed = seal(bare, ROLL);
  const faces = bare.idx.length;
  let gloss: Painted[] = [
    { s: { ...sealed, idx: sealed.idx.slice(0, faces) }, color: look.base },
  ];
  matt.push({ s: compact(sealed, sealed.idx.slice(faces)), color: RUBBER });
  // The rubber along the bottom edge.
  const bottom = rim(bare, Math.min);
  {
    const rest: Painted[] = [];
    for (const p of gloss) {
      const [inside, out] = cut(p.s, (x, y, z) => bottom(x, z) + 0.01 - y);
      if (out.idx.length) rest.push({ s: out, color: p.color });
      if (inside.idx.length) matt.push({ s: inside, color: RUBBER });
    }
    gloss = rest;
  }
  // The chin vents' surrounds are part of the shell: painted with it.
  const vents = surfOf(CREW_HELMET.vents[lod]);
  if (vents) gloss.push({ s: vents, color: look.base });
  for (const [f, color] of look.layers) gloss = tint(gloss, f, color);
  // The visor, its sun strip along the top.
  {
    const visor = surfOf(CREW_HELMET.visor[lod])!;
    // The close-up outline at both levels: the far one has too few points to say where its top edge runs.
    const top = rim(surfOf(CREW_HELMET.visor[0])!, Math.max);
    gloss.push(
      ...tint(
        [{ s: visor, color: VISOR }],
        (x, y, z) => y - (top(x, z) - 0.017),
        look.strip,
      ),
    );
  }
  const fitted: [HelmetMesh | null, string, Painted[]][] = [
    [CREW_HELMET.hinges[lod], '#17191d', gloss],
  ];
  for (const [mesh, color, to] of fitted) {
    const s = surfOf(mesh);
    if (s) to.push({ s, color });
  }

  // The head in its balaclava, dark: what the vents and the edges of the eye port show.
  matt.push({ s: head(hi ? 10 : 8, hi ? 6 : 5), color: '#0d0e11' });

  /** A small domed boss standing on the shell, `phi` round from the front at height `y`. */
  const boss = (
    phi: number,
    y: number,
    r: number,
    color: string,
    to: Painted[],
  ): void => {
    const at = onShell(bare, phi, y);
    const l = Math.hypot(at[0], at[2]);
    const n: [number, number, number] = [at[0] / l, 0, at[2] / l];
    const t: [number, number, number] = [-n[2], 0, n[0]];
    const disc = (radius: number, out: number) =>
      Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return [
          at[0] + n[0] * out + t[0] * Math.cos(a) * radius,
          at[1] + Math.sin(a) * radius,
          at[2] + n[2] * out + t[2] * Math.cos(a) * radius,
        ] as [number, number, number];
      });
    to.push({
      s: tube([disc(r, 0), disc(r * 0.9, r / 2), disc(r / 24, r * 0.54)]),
      color,
    });
  };

  // Tether posts of the head restraint either side at the back, and (close up) the model's button below each pivot.
  for (const sd of [1, -1]) {
    const [px, py, pz] = HELMET_POST;
    boss(Math.atan2(px * sd, pz), py, 0.012, '#b9bcc2', gloss);
    if (hi) boss(1.5 * sd, -0.041, 0.008, '#17191d', gloss);
  }

  // Close up: the intercom plug low on the left at the back with its lead.
  if (hi) {
    const at = onShell(bare, 2.05, -0.08);
    const l = Math.hypot(at[0], at[2]);
    const n = [at[0] / l, at[2] / l];
    const ringAt = (r: number, d: number): [number, number, number][] =>
      Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return [
          at[0] + n[0] * d - n[1] * Math.cos(a) * r,
          at[1] + Math.sin(a) * r,
          at[2] + n[1] * d + n[0] * Math.cos(a) * r,
        ];
      });
    matt.push({
      s: tube([
        ringAt(0.0075, 0),
        ringAt(0.0062, 0.008),
        ringAt(0.0005, 0.009),
      ]),
      color: '#2b2e34',
    });
    // The lead: out of the plug and down past the lower edge of the shell.
    const to = onShell(bare, 2.15, -0.135);
    const cable = Array.from({ length: 5 }, (_, j) => {
      const t = j / 4;
      // It hangs clear of the shell, bowing out on the way down.
      const out = 0.008 + 0.01 * Math.sin(Math.PI * t * 0.8);
      const base = at.map((q, k) => q + (to[k] - q) * t);
      const k = 1 + out / Math.hypot(base[0], base[2]);
      return Array.from({ length: 6 }, (_c, i): [number, number, number] => {
        const a = (-i / 6) * Math.PI * 2;
        return [
          base[0] * k + Math.cos(a) * 0.003,
          base[1],
          base[2] * k + Math.sin(a) * 0.003,
        ];
      });
    });
    matt.push({ s: tube(cable), color: '#15161a' });
  }

  return { shell: geometry(gloss), trim: geometry(matt) };
}
