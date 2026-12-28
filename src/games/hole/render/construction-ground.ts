import {
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshLambertMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';
import { hash3, Rng } from '../../../shared/rng';
import { Mesher } from '../items/kit';
import type { Surface } from '../items/surfaces';
import { SITE_COLORS } from '../map/construction/generate';
import {
  LANE,
  MINE,
  ROAD_W,
  plots,
  roadStrips,
  type Plot,
} from '../map/construction/layout';
import type { MapData, ZoneInfo } from '../map/types';
import { createGroundMaterial, getItemMaterials } from './materials';
import { Soup } from './soup';
import { SIGN_Y, signMaterial } from './toy-signs';

/** Level of the ground outside the fence (below the site, so the hoarding stands on something). */
export const OUTSIDE_Y = -0.9;

const CAP = 0xf4f1ea;
const POST = 0x6e543b;
const HOARD_H = 7;
const LOW_H = 1.6;
const T = 0.6;
const GATE_HALF = 10;

/** Ground colours. All mid-tones with little contrast, so the things to eat stand out. */
const C = {
  dirt: 0xab8a68,
  dirtDry: 0xbb9d78,
  dirtDamp: 0x93745a,
  outside: 0x97805f,
  gate: 0xb2aa9b,
  brickyard: 0xb89079,
  asphalt: 0x666970,
  asphaltNew: 0x575a62,
  lawn: 0x8aa862,
  lawnDark: 0x789553,
  soil: 0x9d7a59,
  mud: 0x86674d,
  mudDark: 0x72563f,
  concrete: 0xc0bdb4,
  concreteWarm: 0xc6c1b5,
  concreteCool: 0xb6b7b3,
  joint: 0x9c9990,
  road: 0xa29b8f,
  roadCrown: 0xaea79a,
  shoulder: 0x998a75,
  rut: 0x827a6d,
  lineWhite: 0xe6e2d6,
  lineYellow: 0xd9b348,
  lineGreen: 0x6f9a72,
  water: 0x76898e,
  waterSky: 0xa8bcc2,
  wet: 0x6c5440,
  stain: 0x7f7b72,
  mine: [0xb78660, 0xa97753, 0x9b6a49, 0x8d5e41, 0x80543a],
  mineFace: 0x6b432d,
  mineCrest: 0xcfa27a,
} as const;

type P = [number, number];
type ColorAt = (x: number, z: number) => number;

function mix(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ch = (s: number) =>
    Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k) << s;
  return ch(16) | ch(8) | ch(0);
}

/** Smooth value noise 0..1 with `cell` metres between lattice points. */
function noise(x: number, z: number, cell: number, seed: number): number {
  const u = x / cell;
  const v = z / cell;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fu = u - i;
  const fv = v - j;
  const a = fu * fu * (3 - 2 * fu);
  const b = fv * fv * (3 - 2 * fv);
  const at = (p: number, q: number) => hash3(p, q, seed) / 4294967296;
  return (
    (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) +
    (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
  );
}

/** A colour with soft blotches of a lighter and a darker tone. */
function mottle(
  base: number,
  light: number,
  dark: number,
  cell = 17,
  seed = 1,
): ColorAt {
  return (x, z) => {
    const n =
      noise(x, z, cell, seed) * 0.7 + noise(x, z, cell * 0.37, seed + 9) * 0.3;
    return n > 0.5
      ? mix(base, light, (n - 0.5) * 2.6)
      : mix(base, dark, (0.5 - n) * 2.6);
  };
}

/** Chunk size of the ground meshes, so only what is on screen is drawn. */
const CHUNK_X = 180;
const CHUNK_Z = 140;

/** Ground triangles with a colour per corner, sorted into chunks. */
class Ground {
  private chunks = new Map<string, Soup>();

  tri(
    a: P,
    b: P,
    c: P,
    y: number,
    ca: number,
    cb: number,
    cc: number,
    surf: Surface,
  ): void {
    // wind so the face points up
    if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) {
      [b, c] = [c, b];
      [cb, cc] = [cc, cb];
    }
    const key = `${Math.floor((a[0] + b[0] + c[0]) / 3 / CHUNK_X)},${Math.floor((a[1] + b[1] + c[1]) / 3 / CHUNK_Z)}`;
    let s = this.chunks.get(key);
    if (!s) this.chunks.set(key, (s = new Soup()));
    s.surf = surf;
    const at = s.col.length;
    s.tri([a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], ca);
    paint(s, at + 3, cb);
    paint(s, at + 6, cc);
  }

  quad(
    p: [P, P, P, P],
    y: number,
    col: number | [number, number, number, number],
    surf: Surface = 'none',
  ): void {
    const c = typeof col === 'number' ? [col, col, col, col] : col;
    this.tri(p[0], p[1], p[2], y, c[0], c[1], c[2], surf);
    this.tri(p[0], p[2], p[3], y, c[0], c[2], c[3], surf);
  }

  rect(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y: number,
    color: number,
    surf: Surface = 'none',
  ): void {
    this.quad(
      [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
      ],
      y,
      color,
      surf,
    );
  }

  /** A rectangle cut into cells with a colour per corner (tone variation). */
  field(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y: number,
    col: ColorAt,
    surf: Surface,
    cell = 8,
  ): void {
    const nx = Math.max(1, Math.round((x1 - x0) / cell));
    const nz = Math.max(1, Math.round((z1 - z0) / cell));
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const xa = x0 + ((x1 - x0) * i) / nx;
        const xb = x0 + ((x1 - x0) * (i + 1)) / nx;
        const za = z0 + ((z1 - z0) * j) / nz;
        const zb = z0 + ((z1 - z0) * (j + 1)) / nz;
        this.quad(
          [
            [xa, za],
            [xb, za],
            [xb, zb],
            [xa, zb],
          ],
          y,
          [col(xa, za), col(xb, za), col(xb, zb), col(xa, zb)],
          surf,
        );
      }
  }

  /** A soft round patch that fades into `under` at its ragged edge. */
  blob(
    x: number,
    z: number,
    rx: number,
    rz: number,
    y: number,
    color: number,
    under: ColorAt,
    surf: Surface,
    seed: number,
    n = 11,
    core = 0.6,
  ): void {
    const rim = (k: number, f: number): P => {
      const a = (k / n) * Math.PI * 2;
      // two slow waves: an uneven outline without spikes
      const j =
        1 + 0.16 * Math.sin(2 * a + seed) + 0.1 * Math.sin(3 * a + seed * 2.7);
      return [x + Math.cos(a) * rx * f * j, z + Math.sin(a) * rz * f * j];
    };
    for (let k = 0; k < n; k++) {
      const a = rim(k, core);
      const b = rim(k + 1, core);
      const c = rim(k + 1, 1);
      const d = rim(k, 1);
      this.tri([x, z], a, b, y, color, color, color, surf);
      this.tri(a, d, c, y, color, under(d[0], d[1]), under(c[0], c[1]), surf);
      this.tri(a, c, b, y, color, under(c[0], c[1]), color, surf);
    }
  }

  /** A flat strip along a polyline; `col(i)` colours point i. */
  ribbon(
    pts: P[],
    width: number,
    y: number,
    col: (i: number) => number,
    surf: Surface = 'none',
  ): void {
    const side = pts.map((_, i): P => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [
        (-(b[1] - a[1]) / l) * width * 0.5,
        ((b[0] - a[0]) / l) * width * 0.5,
      ];
    });
    for (let i = 0; i + 1 < pts.length; i++) {
      const [p, q] = [pts[i], pts[i + 1]];
      const [s, t] = [side[i], side[i + 1]];
      this.quad(
        [
          [p[0] - s[0], p[1] - s[1]],
          [q[0] - t[0], q[1] - t[1]],
          [q[0] + t[0], q[1] + t[1]],
          [p[0] + s[0], p[1] + s[1]],
        ],
        y,
        [col(i), col(i + 1), col(i + 1), col(i)],
        surf,
      );
    }
  }

  meshes(): Mesh[] {
    const material = createGroundMaterial();
    return [...this.chunks.values()].map((s) => {
      const mesh = new Mesh(s.geometry(), material);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      return mesh;
    });
  }
}

/** Set the colour of the vertex whose colour starts at `at` in the soup. */
function paint(s: Soup, at: number, color: number): void {
  rgb.setHex(color);
  s.col[at] = rgb.r;
  s.col[at + 1] = rgb.g;
  s.col[at + 2] = rgb.b;
}
const rgb = new Color();

// ------------------------------------------------------------------------------------------- pieces

/**
 * A district floor with a ragged, faded border: a field inset by `f`, then a ring out to the plot edge
 * that blends into the ground under it (colour `under`, surface `edge`), so no tile ends in a hard line.
 */
function floor(
  g: Ground,
  q: { x0: number; z0: number; x1: number; z1: number },
  col: ColorAt,
  under: ColorAt,
  surf: Surface,
  y = 0.008,
  f = 2.2,
  edge: Surface = 'dirt',
): void {
  const x0 = q.x0 + f;
  const z0 = q.z0 + f;
  const x1 = q.x1 - f;
  const z1 = q.z1 - f;
  g.field(x0, z0, x1, z1, y, col, surf);
  const ring: { in: P; out: P }[] = [];
  const side = (a: P, b: P, n: P) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(2, Math.round(len / 4.5));
    for (let i = 0; i < steps; i++) {
      const x = a[0] + ((b[0] - a[0]) * i) / steps;
      const z = a[1] + ((b[1] - a[1]) * i) / steps;
      const r = f * (0.5 + noise(x, z, 3.1, 31) * 1.5);
      ring.push({
        in: [x, z],
        out: [x + n[0] * r, z + n[1] * r],
      });
    }
  };
  side([x0, z0], [x1, z0], [0, -1]);
  side([x1, z0], [x1, z1], [1, 0]);
  side([x1, z1], [x0, z1], [0, 1]);
  side([x0, z1], [x0, z0], [-1, 0]);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const ia = col(a.in[0], a.in[1]);
    const ib = col(b.in[0], b.in[1]);
    g.tri(
      a.in,
      a.out,
      b.out,
      y,
      ia,
      under(a.out[0], a.out[1]),
      under(b.out[0], b.out[1]),
      edge,
    );
    g.tri(a.in, b.out, b.in, y, ia, under(b.out[0], b.out[1]), ib, edge);
  });
}

/** Cast concrete: slabs of their own tone over a darker base, which shows as the expansion joints. */
function slabs(
  g: Ground,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  size: number,
  color: number,
  y: number,
): void {
  g.rect(x0, z0, x1, z1, y, C.joint);
  const nx = Math.max(1, Math.round((x1 - x0) / size));
  const nz = Math.max(1, Math.round((z1 - z0) / size));
  const w = (x1 - x0) / nx;
  const d = (z1 - z0) / nz;
  const gap = 0.07;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const x = x0 + i * w;
      const z = z0 + j * d;
      const t = hash3(Math.round(x), Math.round(z), 77) / 4294967296;
      const tone =
        t > 0.5
          ? mix(color, 0xffffff, (t - 0.5) * 0.22)
          : mix(color, 0x6d6a62, (0.5 - t) * 0.22);
      g.quad(
        [
          [x + gap, z + gap],
          [x + w - gap, z + gap],
          [x + w - gap, z + d - gap],
          [x + gap, z + d - gap],
        ],
        y + 0.003,
        [tone, tone, mix(tone, 0x6d6a62, 0.08), tone],
        'sand',
      );
    }
}

/** Painted line, a little worn: segments of slightly different strength over the floor colour. */
function line(
  g: Ground,
  a: P,
  b: P,
  width: number,
  color: number,
  under: ColorAt,
  y = 0.018,
): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.round(len / 3));
  const pts: P[] = [];
  for (let i = 0; i <= n; i++)
    pts.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
  g.ribbon(pts, width, y, (i) => {
    const [x, z] = pts[i];
    return mix(color, under(x, z), noise(x, z, 2.3, 41) * 0.55);
  });
}

/** Two wheel tracks along a smooth curve: a faint pressed strip with tread bars on it, faded ends. */
function tracks(
  g: Ground,
  from: P,
  mid: P,
  to: P,
  gauge: number,
  width: number,
  color: number,
  under: ColorAt,
  y: number,
  tread = 1,
): void {
  const len =
    Math.hypot(mid[0] - from[0], mid[1] - from[1]) +
    Math.hypot(to[0] - mid[0], to[1] - mid[1]);
  const at = (t: number): P => [
    (1 - t) ** 2 * from[0] + 2 * t * (1 - t) * mid[0] + t * t * to[0],
    (1 - t) ** 2 * from[1] + 2 * t * (1 - t) * mid[1] + t * t * to[1],
  ];
  /** Unit direction of travel and the point `off` metres to its side. */
  const side = (t: number, off: number): { p: P; dir: P } => {
    const p = at(t);
    const q = at(Math.min(1, t + 0.01));
    const r = at(Math.max(0, t - 0.01));
    const l = Math.hypot(q[0] - r[0], q[1] - r[1]) || 1;
    const dir: P = [(q[0] - r[0]) / l, (q[1] - r[1]) / l];
    return { p: [p[0] - dir[1] * off, p[1] + dir[0] * off], dir };
  };
  const fade = (t: number) => Math.min(1, Math.min(t, 1 - t) * 5);
  const n = Math.max(5, Math.round(len / 4));
  const bars = Math.max(4, Math.round(len / (0.75 * tread)));
  for (const s of [-0.5, 0.5]) {
    const lift = y + (s > 0 ? 0.0002 : 0);
    const pts = Array.from(
      { length: n + 1 },
      (_, i) => side(i / n, gauge * s).p,
    );
    g.ribbon(pts, width, lift, (i) =>
      mix(under(...pts[i]), color, 0.26 * fade(i / n)),
    );
    for (let i = 0; i < bars; i++) {
      const t = (i + 0.5) / bars;
      const { p, dir } = side(t, gauge * s);
      const [dx, dz] = dir;
      const h = width * 0.5;
      const l = 0.13 * tread;
      const skew = 0.2 * tread;
      const c = mix(under(...p), color, 0.6 * fade(t));
      g.quad(
        [
          [p[0] - dx * l + dz * h, p[1] - dz * l - dx * h],
          [p[0] + dx * l + dz * h, p[1] + dz * l - dx * h],
          [p[0] + dx * (l + skew) - dz * h, p[1] + dz * (l + skew) + dx * h],
          [p[0] + dx * (skew - l) - dz * h, p[1] + dz * (skew - l) + dx * h],
        ],
        lift + 0.0006,
        c,
      );
    }
  }
}

/** A puddle: a damp rim, still water and a strip of reflected sky. */
function puddle(
  g: Ground,
  x: number,
  z: number,
  r: number,
  under: ColorAt,
  seed: number,
): void {
  g.blob(x, z, r * 1.5, r * 1.15, 0.0345, C.wet, under, 'dirt', seed, 18, 0.7);
  const wet: ColorAt = () => C.wet;
  g.blob(x, z, r, r * 0.7, 0.036, C.water, wet, 'none', seed + 1, 18, 0.88);
  const water: ColorAt = () => C.water;
  g.blob(
    x - r * 0.22,
    z - r * 0.2,
    r * 0.55,
    r * 0.17,
    0.0375,
    C.waterSky,
    water,
    'none',
    seed + 2,
    8,
    0.4,
  );
}

// ------------------------------------------------------------------------------------------ districts

/** Scattered soft patches and curved wheel tracks over a plot. */
function wear(
  g: Ground,
  rng: Rng,
  q: Plot,
  under: ColorAt,
  o: {
    patches?: [number, Surface, number][];
    tracks?: number;
    trackColor?: number;
    puddles?: number;
  },
): void {
  const px = () => rng.range(q.x0 + 8, q.x1 - 8);
  const pz = () => rng.range(q.z0 + 8, q.z1 - 8);
  // separate heights per layer: overlapping patches never share a plane
  let lift = 0;
  for (const [color, surf, count] of o.patches ?? [])
    for (let i = 0; i < count; i++) {
      const r = rng.range(2.5, 7);
      g.blob(
        px(),
        pz(),
        r,
        r * rng.range(0.5, 0.9),
        0.0105 + (lift++ % 12) * 0.00035,
        color,
        under,
        surf,
        rng.int(0, 9999),
      );
    }
  for (let i = 0; i < (o.tracks ?? 0); i++) {
    const a: P = [px(), pz()];
    const clamp = (v: number, lo: number, hi: number) =>
      Math.max(lo, Math.min(hi, v));
    const b: P = [
      clamp(a[0] + rng.range(-30, 30), q.x0 + 6, q.x1 - 6),
      clamp(a[1] + rng.range(-30, 30), q.z0 + 6, q.z1 - 6),
    ];
    // too short a run would fold back on itself
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 18) continue;
    const bend = rng.range(-9, 9);
    const m: P = [(a[0] + b[0]) / 2 + bend, (a[1] + b[1]) / 2 - bend];
    tracks(
      g,
      a,
      m,
      b,
      2.1,
      0.55,
      o.trackColor ?? C.rut,
      under,
      0.0165 + i * 0.0006,
    );
  }
  for (let i = 0; i < (o.puddles ?? 0); i++)
    puddle(g, px(), pz(), rng.range(1.4, 3.2), under, rng.int(0, 9999));
}

function district(g: Ground, rng: Rng, q: Plot, dirt: ColorAt): void {
  const w = q.x1 - q.x0;
  const d = q.z1 - q.z0;
  const cx = (q.x0 + q.x1) / 2;
  const cz = (q.z0 + q.z1) / 2;
  const inner = { x0: q.x0 + 1, z0: q.z0 + 1, x1: q.x1 - 1, z1: q.z1 - 1 };
  switch (q.district) {
    case 'gate': {
      const col = mottle(C.gate, 0xbdb6a7, 0xa49b8b, 14, 2);
      floor(g, inner, col, dirt, 'asphalt');
      // parked-up pads of cast slabs, then the wear over the gravel
      for (let i = 0; i < 4; i++) {
        const x = q.x0 + 12 + i * ((w - 40) / 3);
        const z = cz + (i % 2 ? 1 : -1) * d * 0.2;
        slabs(g, x - 6, z - 4.5, x + 6, z + 4.5, 3, 0xbcb7ab, 0.0098);
      }
      wear(g, rng, q, col, {
        patches: [
          [0xc3bcab, 'asphalt', 14],
          [0x9f937f, 'dirt', 14],
        ],
        tracks: 9,
        trackColor: 0x857d6f,
        puddles: 3,
      });
      // a painted walkway between the cabins
      const x = q.x1 - 14;
      g.rect(x - 1.7, q.z0 + 5, x + 1.7, q.z1 - 5, 0.0235, C.lineGreen, 'sand');
      for (const s of [-1.85, 1.85])
        line(
          g,
          [x + s, q.z0 + 5],
          [x + s, q.z1 - 5],
          0.22,
          C.lineWhite,
          col,
          0.025,
        );
      break;
    }
    case 'brickyard': {
      const col = mottle(C.brickyard, 0xc49d86, 0xa67c66, 15, 3);
      floor(g, inner, col, dirt, 'dirt');
      wear(g, rng, q, col, {
        patches: [
          [0xaf826a, 'sand', 6],
          [0xc7a48c, 'sand', 5],
        ],
        tracks: 4,
        trackColor: 0x8f6a56,
        puddles: 1,
      });
      // two laying-down pads of old slabs
      for (const s of [-1, 1]) {
        const x = cx + s * w * 0.22;
        const z = cz + s * d * 0.2;
        slabs(g, x - 8, z - 6, x + 8, z + 6, 4, 0xbaa596, 0.024);
      }
      break;
    }
    case 'roadworks': {
      // a gravel apron with freshly laid lanes on it
      const col = mottle(0xa49c8e, 0xb0a99b, 0x958c7d, 13, 4);
      floor(g, inner, col, dirt, 'asphalt');
      wear(g, rng, q, col, {
        patches: [[0x8d8578, 'asphalt', 5]],
        tracks: 3,
      });
      const lanes = 3;
      const lw = 9;
      for (let i = 0; i < lanes; i++) {
        const z = q.z0 + 12 + i * ((d - 24 - lw) / (lanes - 1));
        const x0 = q.x0 + 6 + i * 4;
        const x1 = q.x1 - 6 - (lanes - 1 - i) * 7;
        const fresh = i === 1 ? C.asphaltNew : C.asphalt;
        const tar = mottle(fresh, 0x707379, 0x54575d, 9, 5);
        g.rect(x0 - 0.5, z - 0.5, x1 + 0.5, z + lw + 0.5, 0.022, 0x7d776d);
        g.field(x0, z, x1, z + lw, 0.024, tar, 'asphalt', 7);
        // smooth roller passes
        for (const off of [2.2, 6.6])
          g.ribbon(
            [
              [x0 + 1, z + off],
              [x1 - 4, z + off],
            ],
            1.8,
            0.0255,
            () => mix(fresh, 0x8a8e96, 0.22),
          );
        if (i === 1) continue;
        for (let x = x0 + 2; x < x1 - 4; x += 7)
          line(
            g,
            [x, z + lw / 2],
            [x + 3.4, z + lw / 2],
            0.25,
            C.lineWhite,
            tar,
            0.027,
          );
        line(
          g,
          [x0 + 1, z + 0.5],
          [x1 - 1, z + 0.5],
          0.22,
          C.lineYellow,
          tar,
          0.027,
        );
      }
      break;
    }
    case 'housing': {
      const col = mottle(C.lawn, 0x99b46c, C.lawnDark, 11, 6);
      floor(g, inner, col, dirt, 'grass');
      wear(g, rng, q, col, {
        patches: [
          [0x7d9a56, 'grass', 7],
          [0x9fae70, 'grass', 4],
        ],
      });
      // building plots stripped back to soil, a paved street between the two rows
      const pw = (w - 24) / 3;
      const soil = mottle(C.soil, 0xad8b69, 0x8b6a4c, 9, 7);
      for (let i = 0; i < 3; i++)
        for (const s of [-1, 1]) {
          const x0 = q.x0 + 7 + i * (pw + 5);
          const z0 = s < 0 ? q.z0 + 8 : cz + 8;
          const plot = { x0, z0, x1: x0 + pw, z1: z0 + d / 2 - 16 };
          floor(g, plot, soil, col, 'dirt', 0.0175, 1.3, 'grass');
          const gx = x0 + pw * (0.3 + 0.4 * rng.next());
          tracks(
            g,
            [gx, s < 0 ? cz - 3 : cz + 3],
            [gx + rng.range(-2, 2), (cz + z0 + (d / 2 - 16) / 2) / 2],
            [gx + rng.range(-4, 4), z0 + (d / 2 - 16) / 2],
            1.6,
            0.45,
            C.mudDark,
            soil,
            0.019 + i * 0.0005,
          );
        }
      slabs(g, q.x0 + 3, cz - 3, q.x1 - 3, cz + 3, 3, 0xbcb3a4, 0.022);
      break;
    }
    case 'yard':
    case 'depot': {
      const base = q.district === 'yard' ? C.concreteWarm : C.concreteCool;
      const col: ColorAt = () => base;
      g.rect(q.x0 + 0.6, q.z0 + 0.6, q.x1 - 0.6, q.z1 - 0.6, 0.006, 0x9d968a);
      slabs(g, q.x0 + 2, q.z0 + 2, q.x1 - 2, q.z1 - 2, 6.5, base, 0.008);
      wear(g, rng, q, col, {
        patches: [[C.stain, 'sand', q.district === 'depot' ? 3 : 2]],
        tracks: 2,
        trackColor: 0x8b877e,
      });
      if (q.district === 'depot') {
        // parking bays along the north and south edges
        for (const [za, zb] of [
          [q.z0 + 4, q.z0 + 16],
          [q.z1 - 16, q.z1 - 4],
        ]) {
          for (let x = q.x0 + 6; x <= q.x1 - 6; x += 7)
            line(g, [x, za], [x, zb], 0.3, C.lineWhite, col);
          const back = za < cz ? za : zb;
          line(
            g,
            [q.x0 + 6, back],
            [q.x1 - 7, back],
            0.3,
            C.lineWhite,
            col,
            0.0185,
          );
        }
        for (const z of [q.z0 + 19, q.z1 - 19])
          line(g, [q.x0 + 4, z], [q.x1 - 4, z], 0.45, C.lineYellow, col);
      } else {
        // storage bays boxed in yellow, a green walkway past them
        const bw = (w - 16) / 3;
        for (let i = 0; i < 3; i++) {
          const x0 = q.x0 + 6 + i * (bw + 2);
          const x1 = x0 + bw;
          for (const [z0, z1] of [
            [q.z0 + 7, cz - 6],
            [cz + 6, q.z1 - 7],
          ]) {
            const corners: P[] = [
              [x0, z0],
              [x1, z0],
              [x1, z1],
              [x0, z1],
            ];
            corners.forEach((a, k) =>
              line(
                g,
                a,
                corners[(k + 1) % 4],
                0.35,
                C.lineYellow,
                col,
                0.018 + (k % 2) * 0.0006,
              ),
            );
          }
        }
        g.rect(q.x0 + 4, cz - 1.6, q.x1 - 4, cz + 1.6, 0.02, C.lineGreen);
        for (const s of [-1.8, 1.8])
          line(
            g,
            [q.x0 + 4, cz + s],
            [q.x1 - 4, cz + s],
            0.22,
            C.lineWhite,
            col,
            0.022,
          );
      }
      break;
    }
    case 'foundations': {
      const col = mottle(C.mud, 0x9a7a5c, C.mudDark, 12, 8);
      floor(g, inner, col, dirt, 'dirt');
      wear(g, rng, q, col, {
        patches: [
          [0x73583f, 'dirt', 8],
          [0x9d7f60, 'sand', 5],
        ],
        tracks: 7,
        trackColor: 0x624a36,
        puddles: 3,
      });
      // a hardcore access strip
      const z = cz + rng.range(-12, 12);
      floor(
        g,
        { x0: q.x0 + 3, z0: z - 4, x1: q.x1 - 3, z1: z + 4 },
        mottle(0x968d7e, 0xa39b8c, 0x857c6e, 6, 9),
        col,
        'asphalt',
        0.022,
        1.5,
      );
      break;
    }
    case 'towers': {
      const base = C.concrete;
      const col = mottle(0xa89e8d, 0xb5ac9b, 0x988d7c, 12, 10);
      floor(g, inner, col, dirt, 'asphalt');
      // the poured deck around the towers, gravel showing round it
      const m = 7 + rng.int(0, 2) * 2;
      slabs(g, q.x0 + m, q.z0 + m, q.x1 - m, q.z1 - m, 8, base, 0.0095);
      wear(g, rng, q, () => base, {
        patches: [
          [0xaaa598, 'sand', 3],
          [0xa89b86, 'dirt', 2],
        ],
        tracks: 2,
        trackColor: 0x8b867c,
      });
      break;
    }
  }
}

// ---------------------------------------------------------------------------------------------- mine

/** A rounded, uneven outline round the mine centre, `inset` metres inside its edge. */
function contour(inset: number, seed: number, n = 72): P[] {
  const cx = (MINE.x0 + MINE.x1) / 2;
  const cz = (MINE.z0 + MINE.z1) / 2;
  const rx = (MINE.x1 - MINE.x0) / 2 - inset;
  const rz = (MINE.z1 - MINE.z0) / 2 - inset * 0.8;
  return Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2;
    const pow = (v: number) => Math.sign(v) * Math.abs(v) ** 0.5;
    const x = cx + pow(Math.cos(a)) * rx;
    const z = cz + pow(Math.sin(a)) * rz;
    const j = (noise(x, z, 19, seed) - 0.5) * 7;
    return [x + Math.cos(a) * j, z + Math.sin(a) * j];
  });
}

/** The open pit: benches stepping down to the middle, each with a lit lip and a shaded face. */
function mine(g: Ground, rng: Rng, dirt: ColorAt): void {
  const q = { r: 0, c: 3, ...MINE, district: 'mine' as const };
  const rim = mottle(C.mine[0], 0xc29570, 0xa87a57, 16, 11);
  floor(g, q, rim, dirt, 'dirt', 0.008, 3);
  const cx = (MINE.x0 + MINE.x1) / 2;
  const cz = (MINE.z0 + MINE.z1) / 2;
  let under: ColorAt = rim;
  [13, 29, 45, 61].forEach((inset, k) => {
    const base = C.mine[k + 1];
    const col = mottle(base, mix(base, 0xd2a67e, 0.3), C.mine[k + 1], 14, 12);
    const out = contour(inset, 20 + k);
    const y = 0.01 + k * 0.0025;
    // the face under the lip: the far (north) wall is the one the camera sees
    const depth = out.map(([, z]) =>
      z < cz ? 2 + 4 * Math.min(1, (cz - z) / 40) : 1.8,
    );
    const toward = ([x, z]: P, m: number): P => {
      const l = Math.hypot(cx - x, cz - z) || 1;
      return [x + ((cx - x) / l) * m, z + ((cz - z) / l) * m];
    };
    const low = out.map((p, i) => toward(p, depth[i]));
    const crest = out.map((p) => toward(p, -1.4));
    for (let i = 0; i < out.length; i++) {
      const j = (i + 1) % out.length;
      const north = out[i][1] < cz;
      g.tri(
        [cx, cz],
        low[i],
        low[j],
        y,
        col(cx, cz),
        col(...low[i]),
        col(...low[j]),
        'dirt',
      );
      const face = mix(C.mineFace, base, north ? 0.1 : 0.45);
      g.quad(
        [out[i], out[j], low[j], low[i]],
        y + 0.0008,
        [
          mix(face, base, 0.35),
          mix(face, base, 0.35),
          mix(face, col(...low[j]), 0.55),
          mix(face, col(...low[i]), 0.55),
        ],
        'sand',
      );
      g.quad(
        [crest[i], crest[j], out[j], out[i]],
        y + 0.0008,
        [under(...crest[i]), under(...crest[j]), C.mineCrest, C.mineCrest],
        'dirt',
      );
    }
    under = col;
  });
  // the haul ramp down from the west side, and the loop round the floor
  const ramp: P[] = [
    [MINE.x0 + 2, cz + 34],
    [MINE.x0 + 46, cz + 30],
    [MINE.x0 + 88, cz + 6],
    [cx, cz],
  ];
  const rampColor: ColorAt = () => 0xab805d;
  for (let i = 0; i + 1 < ramp.length; i++) {
    const [a, b] = [ramp[i], ramp[i + 1]];
    g.ribbon([a, b], 11, 0.0215 + i * 0.0004, () => 0xab805d, 'asphalt');
    g.blob(
      b[0],
      b[1],
      6.5,
      6.5,
      0.0206 - i * 0.0002,
      0xab805d,
      rampColor,
      'asphalt',
      i,
      14,
    );
    tracks(
      g,
      a,
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      b,
      4,
      1.3,
      0x7e573d,
      rampColor,
      0.0232 + i * 0.0004,
      2.6,
    );
  }
  const floorColor: ColorAt = () => C.mine[3];
  for (let i = 0; i < 16; i++) {
    const x = rng.range(MINE.x0 + 20, MINE.x1 - 20);
    const z = rng.range(MINE.z0 + 18, MINE.z1 - 18);
    const b: P = [x + rng.range(-40, 40), z + rng.range(-28, 28)];
    tracks(
      g,
      [x, z],
      [(x + b[0]) / 2 + rng.range(-16, 16), (z + b[1]) / 2],
      b,
      4.4,
      1.2,
      0x6f4a33,
      floorColor,
      0.025 + i * 0.0003,
      2.6,
    );
  }
  for (let i = 0; i < 5; i++)
    puddle(
      g,
      cx + rng.range(-55, 55),
      cz + rng.range(-32, 32),
      rng.range(2.5, 4.5),
      floorColor,
      rng.int(0, 9999),
    );
}

// --------------------------------------------------------------------------------------------- roads

/** Haul roads: faded shoulders, a lighter crown, two wheel ruts per lane. */
function roads(g: Ground, rng: Rng, under: ColorAt): void {
  const h = ROAD_W / 2;
  for (const s of roadStrips()) {
    const lift = s.axis === 'z' ? 0.0022 : 0;
    const at = (along: number, across: number): P =>
      s.axis === 'x' ? [s.at + across, along] : [along, s.at + across];
    const n = Math.max(1, Math.round((s.b - s.a) / 6));
    const along = Array.from(
      { length: n + 1 },
      (_, i) => s.a + ((s.b - s.a) * i) / n,
    );
    const tone = (v: number, k: number, color: number) => {
      const [x, z] = at(v, k);
      return mix(color, 0x8b8275, (noise(x, z, 9, 13) - 0.45) * 0.9);
    };
    for (let i = 0; i < n; i++) {
      const [a, b] = [along[i], along[i + 1]];
      const band = (
        k0: number,
        k1: number,
        c0: number,
        c1: number,
        y: number,
      ) =>
        g.quad(
          [at(a, k0), at(b, k0), at(b, k1), at(a, k1)],
          y,
          [tone(a, k0, c0), tone(b, k0, c0), tone(b, k1, c1), tone(a, k1, c1)],
          'asphalt',
        );
      band(-h, 0, C.road, C.roadCrown, 0.028 + lift);
      band(0, h, C.roadCrown, C.road, 0.028 + lift);
      for (const side of [-1, 1]) {
        const e0 = h + 0.8 + noise(...at(a, side * h), 4, 14) * 1.6;
        const e1 = h + 0.8 + noise(...at(b, side * h), 4, 14) * 1.6;
        const o0 = at(a, side * e0);
        const o1 = at(b, side * e1);
        g.quad(
          [at(a, side * h), at(b, side * h), o1, o0],
          0.027 + lift,
          [C.shoulder, C.shoulder, under(...o1), under(...o0)],
          'dirt',
        );
      }
    }
    for (const k of [-1, 1])
      for (const off of [LANE - 0.9, LANE + 0.9]) {
        const m = Math.max(1, Math.round((s.b - s.a) / 2.6));
        const pts: P[] = [];
        for (let i = 0; i <= m; i++) {
          const v = s.a + ((s.b - s.a) * i) / m;
          pts.push(at(v, k * off + (noise(v, off * k, 11, 15) - 0.5) * 0.35));
        }
        g.ribbon(pts, 0.6, 0.033 + lift * 0.5, (i) =>
          mix(C.road, C.rut, i % 2 ? 1 : 0.6),
        );
      }
  }
  // mud dragged out where vehicles turn
  const strips = roadStrips();
  for (const a of strips)
    for (const b of strips) {
      if (a.axis !== 'x' || b.axis !== 'z') continue;
      if (b.at < a.a || b.at > a.b || a.at < b.a || a.at > b.b) continue;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          if (rng.chance(0.7))
            tracks(
              g,
              [a.at + sx * LANE, b.at + sz * 11],
              [a.at + sx * LANE, b.at + sz * LANE],
              [a.at + sx * 11, b.at + sz * LANE],
              1.8,
              0.55,
              C.rut,
              () => C.road,
              0.0345 + rng.next() * 0.001,
            );
    }
}

// ------------------------------------------------------------------------------------- floor lettering

/** Stencilled paint lettering: bridged letters, worn through in places. */
function stencilTexture(text: string, color: string): CanvasTexture {
  const W = 1024;
  const H = 192;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = 150;
  const font = () =>
    `900 ${size}px "Arial Black", "Helvetica Neue", system-ui, sans-serif`;
  g.font = font();
  const max = W - 60;
  const w = g.measureText(text).width;
  if (w > max) {
    size = Math.floor((size * max) / w);
    g.font = font();
  }
  g.fillStyle = color;
  g.fillText(text, W / 2, H / 2 + size * 0.04);
  g.globalCompositeOperation = 'destination-out';
  // stencil bridge and wear
  g.fillRect(0, H / 2 - 3, W, 5);
  const rng = new Rng(text.length * 977 + text.charCodeAt(0));
  for (let i = 0; i < 900; i++) {
    g.globalAlpha = rng.range(0.25, 0.8);
    g.beginPath();
    g.ellipse(
      rng.range(0, W),
      rng.range(0, H),
      rng.range(1, 7),
      rng.range(1, 3.5),
      rng.range(0, 3),
      0,
      Math.PI * 2,
    );
    g.fill();
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Paint colour that reads on each floor. */
const LETTERING: Record<string, string> = {
  'Site Gate': '#fbf6e8',
  Brickyard: '#fbf1e2',
  'Road Works': '#f0c748',
  'Housing Estate': '#fbf6e8',
  'Material Yard': '#575c63',
  Foundations: '#f2d9a0',
  'Plant Depot': '#575c63',
  'High-Rise Row': '#575c63',
  'Open-Pit Mine': '#fbe8cc',
};

function lettering(zones: ZoneInfo[]): Mesh[] {
  const biggest = new Map<string, ZoneInfo>();
  const area = (z: ZoneInfo) => (z.x1 - z.x0) * (z.z1 - z.z0);
  for (const z of zones) {
    const cur = biggest.get(z.name);
    if (!cur || area(z) > area(cur)) biggest.set(z.name, z);
  }
  return [...biggest.values()].map((z) => {
    const w = Math.max(
      34,
      Math.min((z.x1 - z.x0) * 0.66, (z.z1 - z.z0) * 1.6, 90),
    );
    const h = (w * 3) / 16;
    const material = signMaterial(
      stencilTexture(z.name.toUpperCase(), LETTERING[z.name] ?? '#fbf6e8'),
      true,
    );
    material.opacity = 0.82;
    const sign = new Mesh(
      new PlaneGeometry(w, h).rotateX(-Math.PI / 2),
      material,
    );
    sign.position.set((z.x0 + z.x1) / 2, SIGN_Y, z.z1 - h * 0.7 - 6);
    sign.renderOrder = 2;
    return sign;
  });
}

// ------------------------------------------------------------------------------------------ hoarding

/** Hoarding: plywood panels in alternating site colours with a white cap; low on the camera side, gate at x = 0. */
function buildHoarding(hx: number, hz: number): Mesher {
  const m = new Mesher(1); // flat panels: no chamfers to pay for
  /** `ax` = the panel runs along x; `face` = the side of the site it looks at. */
  const panel = (
    x: number,
    z: number,
    len: number,
    ax: boolean,
    face: number,
    h: number,
    i: number,
  ) => {
    const box = (
      along: number,
      y: number,
      across: number,
      l: number,
      hh: number,
      t: number,
      color: number,
    ) =>
      ax
        ? m.box(x + along, y, z + across, l, hh, t, color)
        : m.box(x + across, y, z + along, t, hh, l, color);
    const color = SITE_COLORS.hoarding[i % 2];
    box(0, 0, 0, len - 0.12, h, T, color);
    box(0, h, 0, len, 0.3, T + 0.2, CAP);
    box(-len / 2 + 0.15, 0, face * (T / 2 + 0.06), 0.3, h - 0.05, 0.1, POST);
    box(0.12, h * 0.62, face * (T / 2 + 0.02), len - 0.6, h * 0.1, 0.05, CAP);
  };
  const PW = 12;
  // north, west, east: tall
  for (let i = 0, x = -hx; x < hx - 0.1; i++, x += PW)
    panel(x + PW / 2, -hz - T / 2, PW, true, 1, HOARD_H, i);
  for (const s of [-1, 1])
    for (let i = 0, z = -hz; z < hz - 0.1; i++, z += PW)
      panel(s * (hx + T / 2), z + PW / 2, PW, false, -s, HOARD_H, i);
  // south: low, with the gate gap; posts frame it and a header spans it
  for (const s of [-1, 1])
    for (let i = 0, x = GATE_HALF; x < hx; i++, x += PW) {
      const w = Math.min(PW, hx - x);
      panel(s * (x + w / 2), hz + T / 2, w, true, -1, LOW_H, i);
    }
  for (const s of [-1, 1]) {
    m.box(s * GATE_HALF, 0, hz + T / 2, 1.2, 8.6, 1.2, POST);
    m.box(s * GATE_HALF, 2.4, hz + T / 2, 1.4, 0.8, 1.4, 0xf2c230);
  }
  m.box(0, 7.4, hz + T / 2, 2 * GATE_HALF + 1.2, 1.4, 1.0, POST);
  m.box(0, 8.8, hz + T / 2, 2 * GATE_HALF + 1.6, 0.3, 1.2, CAP);
  return m;
}

// ---------------------------------------------------------------------------------------------- build

/**
 * Ground for Construction Site, derived from the floor plan (`map/construction/layout.ts`): dirt with tone
 * patches, one floor per district, haul roads, the stepped mine pit, a skirt under the fence, the ground
 * outside, the hoarding (non-edible, item material) and the stencilled district names. All ground uses the
 * stencil-cut material, so the hole opens through it.
 */
export function buildConstructionGround(map: MapData): Group {
  const group = new Group();
  const { hx, hz } = map.bounds ?? { hx: 270, hz: 210 };
  const rng = new Rng(9173);
  const g = new Ground();

  const dirt = mottle(C.dirt, C.dirtDry, C.dirtDamp, 23, 1);
  g.field(-hx, -hz, hx, hz, 0, dirt, 'dirt', 10);
  for (const q of plots()) if (q.district !== 'mine') district(g, rng, q, dirt);
  mine(g, rng, dirt);
  roads(g, rng, dirt);

  // the gate apron: a slab pad with a hazard-striped threshold
  slabs(g, -15, hz - 15, 15, hz - 0.4, 5, C.concrete, 0.036);
  for (let x = -15; x < 14; x += 3)
    g.quad(
      [
        [x, hz - 16.2],
        [x + 1.5, hz - 16.2],
        [x + 2.7, hz - 15.1],
        [x + 1.2, hz - 15.1],
      ],
      0.042,
      C.lineYellow,
    );
  group.add(...g.meshes());

  const skirt = new Soup();
  const d = -2.6;
  for (const [x0, z0, x1, z1] of [
    [-hx, -hz, hx, -hz],
    [hx, -hz, hx, hz],
    [hx, hz, -hx, hz],
    [-hx, hz, -hx, -hz],
  ]) {
    skirt.tri([x0, 0.008, z0], [x1, 0.008, z1], [x1, d, z1], C.dirtDamp);
    skirt.tri([x0, 0.008, z0], [x1, d, z1], [x0, d, z0], C.dirtDamp);
  }
  group.add(
    new Mesh(
      skirt.geometry(),
      new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
    ),
  );

  // outside the fence: plain earth, and the public road past the gate
  const outside = new Soup();
  outside.surf = 'dirt';
  outside.flat(-3000, -3000, 3000, 3000, OUTSIDE_Y, C.outside);
  outside.surf = 'asphalt';
  outside.flat(-600, hz + 16, 600, hz + 30, OUTSIDE_Y + 0.03, C.asphalt);
  outside.flat(-9, hz, 9, hz + 16, OUTSIDE_Y + 0.02, C.road);
  outside.surf = 'none';
  for (let x = -600; x < 600; x += 9)
    outside.flat(x, hz + 22.8, x + 4, hz + 23.2, OUTSIDE_Y + 0.05, C.lineWhite);
  group.add(new Mesh(outside.geometry(), createGroundMaterial()));

  const fence = new Mesh(
    buildHoarding(hx, hz).build(),
    getItemMaterials().prop,
  );
  fence.castShadow = true;
  fence.receiveShadow = true;
  group.add(fence);

  group.add(...lettering(map.zones ?? []));
  return group;
}
