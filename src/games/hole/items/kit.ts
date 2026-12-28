import { BufferGeometry, Color, Float32BufferAttribute, Matrix4 } from 'three';
import { SURFACES, type Surface } from './surfaces';

/**
 * Toy geometry kit. Items are built from soft-edged boxes, cylinders / cones,
 * balls, lofts, lathes and roofs, with vertex colours. Everything merges into
 * one non-indexed BufferGeometry per item, pivot at the ground centre.
 *
 * Every shape is built at a level of detail (`Mesher.lod`): 0 = full (chamfered
 * edges, more facets), 1 = simple (hard boxes, few facets; also the shadow
 * caster). Both come from the same builder, so builders never branch on it.
 *
 * Attributes: position, normal, color, uv (window tiles), paint (0 plain,
 * 1 instance colour, 2 glow, 3 glass dither), look (material class, surface tile).
 *
 * Conventions: +Y up, vehicles / long items run along X and face +X, people
 * and facades face +Z.
 */
export type Vec3 = [number, number, number];

/** Material classes; the index is the value stored per vertex (`render/materials.ts` has the looks). */
export const MATERIALS = [
  'matte',
  'plastic',
  'metal',
  'glass',
  'plush',
  'foliage',
] as const;
export type Mat = (typeof MATERIALS)[number];

/** Options every shape takes. */
export interface PartOpts {
  /** Material class (default: by colour, else the item group's `Mesher.defaultMat`). */
  mat?: Mat;
  /** Surface detail tile laid over the colour (`items/surfaces.ts`). */
  surf?: Surface;
  /** Keep the part faceted and sharp: no chamfer, flat shading, the facet count as given. */
  hard?: boolean;
}

export interface BoxOpts extends PartOpts {
  /** Part receives the per-instance paint colour. */
  paint?: boolean;
  /** Part glows: its colour is added on top of the lighting (screens, lamps, robot eyes); see `render/materials.ts`. */
  glow?: boolean;
  /** See-through part (domes, panes): drawn as a 50 % screen-door dither, see `render/materials.ts`. */
  glass?: boolean;
  /** Chamfer width (m) of the soft edges. Default from the box size; 0 = sharp. */
  bevel?: number;
  /** Side faces use the window-tile UVs of the building materials. */
  wall?: boolean;
  /** Scale of the top face (1 = straight box, <1 = taper). */
  taper?: number;
  /** Skip the bottom face (default true). */
  bottom?: boolean;
}

export interface CylOpts extends PartOpts {
  paint?: boolean;
  /** Glowing part (see BoxOpts.glow). */
  glow?: boolean;
  /** See-through part (domes, panes): drawn as a 50 % screen-door dither, see `render/materials.ts`. */
  glass?: boolean;
  /** Cylinder axis. Default 'y'. */
  axis?: 'x' | 'y' | 'z';
  /** Close the ends (default true; the bottom cap of 'y' cylinders is skipped). */
  caps?: boolean;
  /** Window UVs on the side (towers). */
  wall?: boolean;
  /** Rim chamfer width (m). Default from the size; 0 = sharp. */
  bevel?: number;
}

export interface BallOpts extends PartOpts {
  paint?: boolean;
  /** Glowing part (see BoxOpts.glow). */
  glow?: boolean;
  /** See-through part (domes, panes): drawn as a 50 % screen-door dither, see `render/materials.ts`. */
  glass?: boolean;
  /** Facets around (default from `roundDetail`). */
  seg?: number;
  /** Latitude rows, pole to pole (default from `roundDetail`). */
  rings?: number;
  /** 0..~0.5: the top narrows towards the pole, which makes an egg (point up; rotate with `xf` for a body). */
  taper?: number;
  /** Keep only the upper half (a dome); `cy` is its base. */
  half?: boolean;
  /** With `half`: close the flat bottom (default open, like a box without a bottom). */
  bottom?: boolean;
  /** 0..~0.3 seeded radius noise per vertex (boulders, bush and tree crowns). */
  jitter?: number;
  /** Seed of the jitter, so two crowns of one tree differ. */
  seed?: number;
  /** Superellipse exponent: 2 = ellipsoid (default), 3..8 = a rounder and rounder box (pillows, plush heads). */
  square?: number;
  /** Colour towards the top (and on the tips of `leaves`); `color` stays at the bottom. */
  top?: number;
  /** 0..~0.3: the full mesh is bumpy all over, like a cloud of leaves; the simple one stays round. */
  leaves?: number;
}

export interface SweepOpts extends PartOpts {
  paint?: boolean;
  glow?: boolean;
  glass?: boolean;
  /** Facets around at full detail (default from the radius). */
  seg?: number;
  /** Close the ends (default true; a lathe's bottom end on the 'y' axis stays open). */
  caps?: boolean;
}

export interface LatheOpts extends SweepOpts {
  axis?: 'x' | 'y' | 'z';
}

/** One cross-section of a `loft`. */
export interface Section {
  /** Position along the loft axis (m). */
  at: number;
  /** Size across: `w` = the horizontal side (z for an x loft, x for y / z lofts), `h` = the other one. */
  w: number;
  h: number;
  /** Bottom of the section (x / z lofts) or its z centre (y lofts). Default 0. */
  y?: number;
  /** Sideways offset of the centre (z for an x loft, x otherwise). Default 0. */
  side?: number;
  /** 1 = elliptic (default), 0 = almost rectangular. */
  round?: number;
}

export interface LoftOpts extends SweepOpts {
  /** Direction the sections follow each other. Default 'x' (vehicles, boats, animals). */
  axis?: 'x' | 'y' | 'z';
}

/**
 * Facets for a round part by its biggest radius (m): tiny parts stay cheap, giants get smooth.
 * Simple detail: 6x3 = 24 triangles up to 12x8 = 168; full detail: 8x4 = 48 up to 18x11 = 360.
 */
export function roundDetail(
  r: number,
  lod: 0 | 1 = 1,
): { seg: number; rings: number } {
  if (lod === 0) {
    if (r < 0.1) return { seg: 8, rings: 4 };
    if (r < 0.4) return { seg: 10, rings: 6 };
    if (r < 1.5) return { seg: 12, rings: 7 };
    if (r < 6) return { seg: 14, rings: 9 };
    return { seg: 18, rings: 11 };
  }
  if (r < 0.1) return { seg: 6, rings: 3 };
  if (r < 0.4) return { seg: 6, rings: 4 };
  if (r < 1.5) return { seg: 8, rings: 5 };
  if (r < 6) return { seg: 10, rings: 6 };
  return { seg: 12, rings: 8 };
}

/** Deterministic 0..1 noise from three integers. */
function hash2(a: number, b: number, seed: number): number {
  let h =
    (Math.imul(a + 1, 374761393) ^
      Math.imul(b + 7, 668265263) ^
      Math.imul(seed + 13, 2246822519)) >>>
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** UV of a plain wall pixel in the window tiles (also used for roofs / trims). */
export const SOLID_UV: [number, number] = [0.03, 0.03];
/** World metres per window tile. */
export const BAY = 3;
export const FLOOR = 3.2;

const tmpColor = new Color();

/** `a` -> `b` (0xRRGGBB) by `t`. */
function mixHex(a: number, b: number, t: number): number {
  const at = (shift: number): number =>
    Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t) <<
    shift;
  return at(16) | at(8) | at(0);
}

/** Twelve directions spread evenly round a ball, turned by the seed: where its clumps of leaves sit. */
function clumpCentres(seed: number): Vec3[] {
  const turn = hash2(seed, 7, 3) * Math.PI * 2;
  return Array.from({ length: 12 }, (_, k): Vec3 => {
    const y = 1 - ((k + 0.5) / 12) * 2;
    const r = Math.sqrt(1 - y * y);
    const a = k * 2.39996 + turn;
    return [r * Math.cos(a), y, r * Math.sin(a)];
  });
}

/** 0 between clumps .. 1 on the middle of one, for the unit direction (x, y, z). */
function clump(centres: Vec3[], x: number, y: number, z: number): number {
  let best = 0;
  for (const c of centres) {
    const angle = Math.acos(Math.min(1, c[0] * x + c[1] * y + c[2] * z));
    const k = 1 - (angle / 0.75) ** 2;
    if (k > best) best = k;
  }
  return Math.sqrt(best);
}

/** Distance (m) a coplanar face is pulled in by `Mesher.decoplanar`; above the clip checker's 4 mm. */
const DECOPLANAR_GAP = 0.0058;

export class Mesher {
  /** Debug: record the builder call site of every triangle (clip checker); slow, off by default. */
  static trace = false;
  /**
   * Opt-in (Toy Emporium builders): when a new axis-aligned box has a face in the same plane as an
   * earlier box's face (same direction, overlapping), pull that face in by `DECOPLANAR_GAP` so the two
   * never z-fight. City builders keep it off and avoid coplanar faces by hand.
   */
  static decoplanar = false;
  private placed: [number, number, number, number, number, number][] = [];
  /** Call site ("file:line") of each triangle, only filled while `Mesher.trace` is on. */
  readonly sites: string[] = [];
  /** Primitive number (box / cylinder / roof call) of each triangle, only filled while `Mesher.trace` is on. */
  readonly prims: number[] = [];
  private primCount = 0;
  private pos: number[] = [];
  private col: number[] = [];
  private uv: number[] = [];
  private paintAttr: number[] = [];
  /** Vertex normals in model space; NaN = take the face normal. */
  private nrm: number[] = [];
  private look: number[] = [];
  private matNow = 0;
  private surfNow = 0;
  /** Level of detail this Mesher builds: 0 = full, 1 = simple. */
  readonly lod: 0 | 1;
  /** Material class of parts that name none (by item group, `items/builders.ts`). */
  defaultMat: Mat = 'matte';
  /** Chamfers narrower than this (m) are left out: too small to see on this item. */
  minBevel = 0.006;
  /** Normal matrix (columns) of `m`, recomputed when `m` changes. */
  private nm: number[] | null = null;
  /** Set while a `glow` box / cylinder is emitted: its vertices get paint attribute 2. */
  private glowNow = false;
  /** Set while a `glass` part is emitted: its vertices get paint attribute 3 (see-through dither in the item material). */
  private glassNow = false;
  private stack: Matrix4[] = [];
  private m = new Matrix4();

  constructor(lod: 0 | 1 = 0) {
    this.lod = lod;
  }

  /** Run `fn` with a local transform (translate, then yaw, pitch(x), roll(z)). */
  xf(
    x: number,
    y: number,
    z: number,
    fn: () => void,
    rotY = 0,
    rotX = 0,
    rotZ = 0,
  ): void {
    this.stack.push(this.m.clone());
    const t = new Matrix4()
      .makeTranslation(x, y, z)
      .multiply(new Matrix4().makeRotationY(rotY))
      .multiply(new Matrix4().makeRotationX(rotX))
      .multiply(new Matrix4().makeRotationZ(rotZ));
    this.m.multiply(t);
    this.nm = null;
    fn();
    this.m = this.stack.pop()!;
    this.nm = null;
  }

  /**
   * Build `fn` so that its bounding box is exactly w x d x h (footprint centred on x / z, standing on y = 0):
   * the shape is built once into a scratch Mesher to measure it, then again scaled to fit. Lets rigs
   * (animals) be designed by proportion while the built size equals the catalog size.
   */
  fitted(w: number, d: number, h: number, fn: (m: Mesher) => void): void {
    const probe = new Mesher(this.lod);
    probe.defaultMat = this.defaultMat;
    probe.minBevel = this.minBevel;
    probe.primCount = 0;
    fn(probe);
    const bb = probe.build().boundingBox!;
    const sx = w / Math.max(1e-6, bb.max.x - bb.min.x);
    const sy = h / Math.max(1e-6, bb.max.y - bb.min.y);
    const sz = d / Math.max(1e-6, bb.max.z - bb.min.z);
    this.stack.push(this.m.clone());
    const t = new Matrix4()
      .makeTranslation(
        (-(bb.max.x + bb.min.x) / 2) * sx,
        -bb.min.y * sy,
        (-(bb.max.z + bb.min.z) / 2) * sz,
      )
      .multiply(new Matrix4().makeScale(sx, sy, sz));
    this.m.multiply(t);
    this.nm = null;
    // chamfers are measured before the transform: scale the threshold into the builder's units
    const bevel = this.minBevel;
    this.minBevel = bevel / Math.max(1e-6, Math.cbrt(sx * sy * sz));
    fn(this);
    this.minBevel = bevel;
    this.m = this.stack.pop()!;
    this.nm = null;
  }

  private v(p: Vec3): Vec3 {
    const e = this.m.elements;
    const [x, y, z] = p;
    return [
      e[0] * x + e[4] * y + e[8] * z + e[12],
      e[1] * x + e[5] * y + e[9] * z + e[13],
      e[2] * x + e[6] * y + e[10] * z + e[14],
    ];
  }

  /** Normal matrix of `m`: the inverse transpose of its upper 3x3 (up to scale). */
  private normal(n: Vec3): Vec3 {
    let c = this.nm;
    if (!c) {
      const e = this.m.elements;
      const a: Vec3 = [e[0], e[1], e[2]];
      const b: Vec3 = [e[4], e[5], e[6]];
      const d: Vec3 = [e[8], e[9], e[10]];
      const det = dot(a, cross(b, d)) < 0 ? -1 : 1;
      c = this.nm = [...cross(b, d), ...cross(d, a), ...cross(a, b)].map(
        (v) => v * det,
      );
    }
    const x = c[0] * n[0] + c[3] * n[1] + c[6] * n[2];
    const y = c[1] * n[0] + c[4] * n[1] + c[7] * n[2];
    const z = c[2] * n[0] + c[5] * n[1] + c[8] * n[2];
    const l = Math.hypot(x, y, z);
    return l > 1e-12 ? [x / l, y / l, z / l] : [NaN, NaN, NaN];
  }

  private push(
    p: Vec3,
    color: number,
    paint: boolean,
    uv: [number, number],
    n?: Vec3,
  ): void {
    const w = this.v(p);
    this.pos.push(w[0], w[1], w[2]);
    if (n) this.nrm.push(...this.normal(n));
    else this.nrm.push(NaN, NaN, NaN);
    // paint parts are white so the per-instance colour shows through (x ambient occlusion)
    tmpColor.setHex(paint ? 0xffffff : color);
    this.col.push(tmpColor.r, tmpColor.g, tmpColor.b);
    this.uv.push(uv[0], uv[1]);
    // paint attribute: 0 = plain, 1 = takes the instance colour, 2 = glows (emissive), 3 = glass (see-through dither)
    this.paintAttr.push(this.glowNow ? 2 : this.glassNow ? 3 : paint ? 1 : 0);
    this.look.push(this.matNow, this.surfNow);
  }

  /** Material, surface, glow and glass of the part about to be emitted. */
  private style(
    color: number,
    o: PartOpts & { paint?: boolean; glow?: boolean; glass?: boolean },
  ): void {
    this.primCount++;
    this.glowNow = !!o.glow;
    this.glassNow = !!o.glass;
    const byColor = o.paint ? undefined : COLOR_MATS.get(color);
    const mat = o.mat ?? (o.glass ? 'glass' : (byColor ?? this.defaultMat));
    this.matNow = MATERIALS.indexOf(mat);
    this.surfNow = o.surf ? SURFACES.indexOf(o.surf) : 0;
  }

  private unstyle(): void {
    this.glowNow = false;
    this.glassNow = false;
    this.matNow = MATERIALS.indexOf(this.defaultMat);
    this.surfNow = 0;
  }

  /** Triangle, wound so its normal points along `hint` (outward); `ns` = smooth vertex normals. */
  tri(
    a: Vec3,
    b: Vec3,
    c: Vec3,
    color: number,
    hint: Vec3,
    paint = false,
    uvs: [number, number][] = [SOLID_UV, SOLID_UV, SOLID_UV],
    ns?: Vec3[],
    cs?: number[],
  ): void {
    if (Mesher.trace) {
      this.sites.push(callSite());
      this.prims.push(this.primCount);
    }
    const n = cross(sub(b, a), sub(c, a));
    for (const i of dot(n, hint) < 0 ? [0, 2, 1] : [0, 1, 2])
      this.push(
        i === 0 ? a : i === 1 ? b : c,
        cs?.[i] ?? color,
        paint,
        uvs[i],
        ns?.[i],
      );
  }

  quad(
    a: Vec3,
    b: Vec3,
    c: Vec3,
    d: Vec3,
    color: number,
    hint: Vec3,
    paint = false,
    uvs: [number, number][] = [SOLID_UV, SOLID_UV, SOLID_UV, SOLID_UV],
    ns?: Vec3[],
  ): void {
    this.tri(a, b, c, color, hint, paint, [uvs[0], uvs[1], uvs[2]], ns);
    this.tri(
      a,
      c,
      d,
      color,
      hint,
      paint,
      [uvs[0], uvs[2], uvs[3]],
      ns && [ns[0], ns[2], ns[3]],
    );
  }

  /** Box centred on (cx, cz), standing on y0. */
  box(
    cx: number,
    y0: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    color: number,
    o: BoxOpts = {},
  ): void {
    this.style(color, o);
    if (Mesher.decoplanar && (o.taper ?? 1) === 1) {
      const e = this.m.elements;
      const plain =
        Math.abs(e[0] - 1) < 1e-9 &&
        Math.abs(e[5] - 1) < 1e-9 &&
        Math.abs(e[10] - 1) < 1e-9 &&
        Math.abs(e[1]) + Math.abs(e[2]) + Math.abs(e[4]) + Math.abs(e[6]) <
          1e-9;
      if (plain) {
        const ox = e[12];
        const oy = e[13];
        const oz = e[14];
        const bb = this.separate([
          ox + cx - w / 2,
          ox + cx + w / 2,
          oy + y0,
          oy + y0 + h,
          oz + cz - d / 2,
          oz + cz + d / 2,
        ]);
        this.placed.push(bb);
        cx = (bb[0] + bb[1]) / 2 - ox;
        w = bb[1] - bb[0];
        y0 = bb[2] - oy;
        h = bb[3] - bb[2];
        cz = (bb[4] + bb[5]) / 2 - oz;
        d = bb[5] - bb[4];
      }
    }
    const hw = w / 2;
    const hd = d / 2;
    const tp = o.taper ?? 1;
    const y1 = y0 + h;
    // soft edges: full detail only, never on window walls, panes or spikes
    if (this.lod === 0 && !o.hard && !o.wall && !o.glass && tp > 0.3) {
      const min = Math.min(w, h, d);
      const bevel = Math.min(
        o.bevel ?? Math.min(min * 0.28, Math.max(w, h, d) * 0.07, 0.35),
        min * 0.45,
        Math.min(w, d) * tp * 0.45,
      );
      if (bevel >= this.minBevel) {
        this.softBox(cx, y0, cz, w, h, d, tp, bevel, color, !!o.paint, o);
        this.unstyle();
        return;
      }
    }
    const b: Vec3[] = [
      [cx - hw, y0, cz - hd],
      [cx + hw, y0, cz - hd],
      [cx + hw, y0, cz + hd],
      [cx - hw, y0, cz + hd],
    ];
    const t: Vec3[] = [
      [cx - hw * tp, y1, cz - hd * tp],
      [cx + hw * tp, y1, cz - hd * tp],
      [cx + hw * tp, y1, cz + hd * tp],
      [cx - hw * tp, y1, cz + hd * tp],
    ];
    const paint = !!o.paint;
    const centre: Vec3 = [cx, y0 + h / 2, cz];
    const side = (i: number, j: number) => {
      const mid: Vec3 = [
        (b[i][0] + b[j][0]) / 2,
        centre[1],
        (b[i][2] + b[j][2]) / 2,
      ];
      const hint = sub(mid, centre);
      const alongX = Math.abs(b[i][2] - b[j][2]) < 1e-6;
      const u0 = alongX ? b[i][0] : b[i][2];
      const u1 = alongX ? b[j][0] : b[j][2];
      const uvs: [number, number][] = o.wall
        ? [
            [u0 / BAY, y0 / FLOOR],
            [u1 / BAY, y0 / FLOOR],
            [u1 / BAY, y1 / FLOOR],
            [u0 / BAY, y1 / FLOOR],
          ]
        : [SOLID_UV, SOLID_UV, SOLID_UV, SOLID_UV];
      this.quad(b[i], b[j], t[j], t[i], color, hint, paint, uvs);
    };
    side(0, 1);
    side(1, 2);
    side(2, 3);
    side(3, 0);
    this.quad(t[0], t[1], t[2], t[3], color, [0, 1, 0], paint);
    if (o.bottom) this.quad(b[0], b[1], b[2], b[3], color, [0, -1, 0], paint);
    this.unstyle();
  }

  /**
   * A box with its top and upright edges chamfered and shaded round: the flat faces keep their normals,
   * each chamfer blends from one to the other. The bottom stays sharp (the camera looks down).
   */
  private softBox(
    cx: number,
    y0: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    tp: number,
    b: number,
    color: number,
    paint: boolean,
    o: BoxOpts,
  ): void {
    const hw = w / 2;
    const hd = d / 2;
    const y1 = y0 + h;
    const yb = y1 - b;
    const at = (x: number, y: number, z: number): Vec3 => {
      const k = 1 + (tp - 1) * ((y - y0) / h);
      return [cx + x * k, y, cz + z * k];
    };
    const sx = (hw * (1 - tp)) / h;
    const sz = (hd * (1 - tp)) / h;
    const up: Vec3 = [0, 1, 0];
    const face = (p: Vec3[], n: Vec3[]): void => {
      const hint: Vec3 = [0, 1, 2].map((k) =>
        n.reduce((sum, v) => sum + v[k], 0),
      ) as Vec3;
      if (p.length === 3)
        this.tri(p[0], p[1], p[2], color, hint, paint, undefined, n);
      else this.quad(p[0], p[1], p[2], p[3], color, hint, paint, undefined, n);
    };
    for (const s of [-1, 1]) {
      const X: Vec3 = [s, sx, 0];
      const Z: Vec3 = [0, sz, s];
      const e = hd - b;
      const f = hw - b;
      face(
        [
          at(s * hw, y0, -e),
          at(s * hw, y0, e),
          at(s * hw, yb, e),
          at(s * hw, yb, -e),
        ],
        [X, X, X, X],
      );
      face(
        [
          at(-f, y0, s * hd),
          at(f, y0, s * hd),
          at(f, yb, s * hd),
          at(-f, yb, s * hd),
        ],
        [Z, Z, Z, Z],
      );
      face(
        [
          at(s * hw, yb, -e),
          at(s * hw, yb, e),
          at(s * f, y1, e),
          at(s * f, y1, -e),
        ],
        [X, X, up, up],
      );
      face(
        [
          at(-f, yb, s * hd),
          at(f, yb, s * hd),
          at(f, y1, s * e),
          at(-f, y1, s * e),
        ],
        [Z, Z, up, up],
      );
      for (const t of [-1, 1]) {
        const T: Vec3 = [0, sz, t];
        face(
          [
            at(s * hw, y0, t * e),
            at(s * f, y0, t * hd),
            at(s * f, yb, t * hd),
            at(s * hw, yb, t * e),
          ],
          [X, T, T, X],
        );
        face(
          [at(s * hw, yb, t * e), at(s * f, yb, t * hd), at(s * f, y1, t * e)],
          [X, T, up],
        );
      }
    }
    const e = hd - b;
    const f = hw - b;
    face(
      [at(-f, y1, -e), at(f, y1, -e), at(f, y1, e), at(-f, y1, e)],
      [up, up, up, up],
    );
    if (o.bottom) {
      const dn: Vec3 = [0, -1, 0];
      face(
        [at(-hw, y0, -hd), at(hw, y0, -hd), at(hw, y0, hd), at(-hw, y0, hd)],
        [dn, dn, dn, dn],
      );
    }
  }

  /** Pull faces that share a plane with an earlier box inward (see `decoplanar`). */
  private separate(
    b: [number, number, number, number, number, number],
  ): [number, number, number, number, number, number] {
    const gap = DECOPLANAR_GAP;
    const tol = 0.0045;
    const ov = (a0: number, a1: number, b0: number, b1: number) =>
      Math.min(a1, b1) - Math.max(a0, b0) > 1e-4;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      const pull = (hi: boolean, i: number): void => {
        // pull the face at index i inward (hi = the upper face of its axis)
        b[i] += hi ? -gap : gap;
        moved = true;
      };
      for (const q of this.placed) {
        // +X / -X faces overlap in (y, z); +Y in (x, z); +Z / -Z in (x, y)
        if (ov(b[2], b[3], q[2], q[3]) && ov(b[4], b[5], q[4], q[5])) {
          if (Math.abs(b[1] - q[1]) < tol && b[1] - gap > b[0]) pull(true, 1);
          if (Math.abs(b[0] - q[0]) < tol && b[0] + gap < b[1]) pull(false, 0);
        }
        if (ov(b[0], b[1], q[0], q[1]) && ov(b[4], b[5], q[4], q[5])) {
          if (Math.abs(b[3] - q[3]) < tol && b[3] - gap > b[2]) pull(true, 3);
        }
        if (ov(b[0], b[1], q[0], q[1]) && ov(b[2], b[3], q[2], q[3])) {
          if (Math.abs(b[5] - q[5]) < tol && b[5] - gap > b[4]) pull(true, 5);
          if (Math.abs(b[4] - q[4]) < tol && b[4] + gap < b[5]) pull(false, 4);
        }
      }
      if (!moved) break;
    }
    return b;
  }

  /** Cylinder / cone (rTop = 0) with `sides` sides; (cx, cz) is the centre, y0 the bottom. */
  cyl(
    cx: number,
    y0: number,
    cz: number,
    rBottom: number,
    rTop: number,
    h: number,
    sides: number,
    color: number,
    o: CylOpts = {},
  ): void {
    this.style(color, o);
    const axis = o.axis ?? 'y';
    const paint = !!o.paint;
    const caps = o.caps ?? true;
    const r = Math.max(rBottom, rTop);
    // 6 sides and up are meant to be round: shade them smooth, and add facets and rim chamfers at full detail
    const round = !o.hard && sides >= 6;
    if (round && this.lod === 0) sides = Math.max(sides, roundDetail(r, 0).seg);
    let bevel = 0;
    if (round && this.lod === 0 && !o.wall && !o.glass) {
      bevel = o.bevel ?? Math.min(h * 0.3, r * 0.16, 0.25);
      bevel = Math.min(bevel, h * 0.45);
      if (bevel < this.minBevel) bevel = 0;
    }
    const topBevel = caps && rTop > bevel * 1.5 ? bevel : 0;
    const lowBevel = caps && axis !== 'y' && rBottom > bevel * 1.5 ? bevel : 0;
    const slope = (rBottom - rTop) / Math.max(h, 1e-9);
    const build = () => {
      const ring = (r: number, y: number): Vec3[] => {
        const pts: Vec3[] = [];
        for (let i = 0; i < sides; i++) {
          const a = (i / sides) * Math.PI * 2;
          pts.push([Math.cos(a) * r, y, Math.sin(a) * r]);
        }
        return pts;
      };
      const bot = ring(rBottom - slope * lowBevel, lowBevel);
      const top = ring(rTop + slope * topBevel, h - topBevel);
      const bot0 = ring(rBottom - lowBevel, 0);
      const top0 = ring(rTop - topBevel, h);
      const normal = (i: number): Vec3 => {
        const a = (i / sides) * Math.PI * 2;
        return [Math.cos(a), slope, Math.sin(a)];
      };
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const am = ((i + 0.5) / sides) * Math.PI * 2;
        const hint: Vec3 = [Math.cos(am), 0.0, Math.sin(am)];
        const uv: [number, number][] = o.wall
          ? [
              [((i / sides) * 2 * Math.PI * rBottom) / BAY, 0],
              [(((i + 1) / sides) * 2 * Math.PI * rBottom) / BAY, 0],
              [(((i + 1) / sides) * 2 * Math.PI * rTop) / BAY, h / FLOOR],
              [((i / sides) * 2 * Math.PI * rTop) / BAY, h / FLOOR],
            ]
          : [SOLID_UV, SOLID_UV, SOLID_UV, SOLID_UV];
        const ni = round ? normal(i) : undefined;
        const nj = round ? normal(i + 1) : undefined;
        if (rTop < 1e-6)
          this.tri(
            bot[i],
            bot[j],
            top[i],
            color,
            hint,
            paint,
            [uv[0], uv[1], uv[3]],
            ni && [ni, nj!, round ? normal(i + 0.5) : ni],
          );
        else
          this.quad(
            bot[i],
            bot[j],
            top[j],
            top[i],
            color,
            hint,
            paint,
            uv,
            ni && [ni, nj!, nj!, ni],
          );
        const up: Vec3 = [0, 1, 0];
        const dn: Vec3 = [0, -1, 0];
        if (topBevel)
          this.quad(
            top[i],
            top[j],
            top0[j],
            top0[i],
            color,
            [hint[0], 1, hint[2]],
            paint,
            undefined,
            [ni!, nj!, up, up],
          );
        if (lowBevel)
          this.quad(
            bot0[i],
            bot0[j],
            bot[j],
            bot[i],
            color,
            [hint[0], -1, hint[2]],
            paint,
            undefined,
            [dn, dn, nj!, ni!],
          );
      }
      if (caps && rTop > 1e-6) {
        for (let i = 1; i < sides - 1; i++)
          this.tri(top0[0], top0[i], top0[i + 1], color, [0, 1, 0], paint);
      }
      if (caps && axis !== 'y') {
        for (let i = 1; i < sides - 1; i++)
          this.tri(bot0[0], bot0[i], bot0[i + 1], color, [0, -1, 0], paint);
      }
    };
    const rotAxis =
      axis === 'x'
        ? { z: -Math.PI / 2 }
        : axis === 'z'
          ? { x: Math.PI / 2 }
          : {};
    if (axis === 'y') {
      this.xf(cx, y0, cz, build);
    } else {
      // axis cylinders are centred on (cx, y0, cz): y0 is the centre height of the axis
      this.xf(
        cx,
        y0,
        cz,
        () => this.xf(0, -h / 2, 0, build),
        0,
        (rotAxis as { x?: number }).x ?? 0,
        (rotAxis as { z?: number }).z ?? 0,
      );
    }
    this.unstyle();
  }

  /**
   * Ball / egg / dome: an ellipsoid with radii (rx, ry, rz) centred on (cx, cy, cz), shaded smooth (faceted
   * with `hard`). Triangles = 2 x seg x (rings - 1) (a dome: about half); `seg` / `rings` are the simple
   * detail, full detail raises them to `roundDetail(r, 0)`. A `half` dome keeps the upper half and `cy` is
   * its base height.
   */
  ball(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    color: number,
    o: BallOpts = {},
  ): void {
    this.style(color, o);
    const paint = !!o.paint;
    const r = Math.max(rx, ry, rz);
    const det = roundDetail(r);
    const simple = {
      seg: Math.max(3, o.seg ?? det.seg),
      rings: Math.max(2, o.rings ?? det.rings),
    };
    let { seg, rings } = simple;
    const leaves = this.lod === 0 && !o.hard ? (o.leaves ?? 0) : 0;
    if (this.lod === 0 && !o.hard) {
      const full = roundDetail(r, 0);
      seg = Math.max(seg, full.seg, leaves ? 13 : 0);
      rings = Math.max(rings, full.rings, leaves ? 10 : 0);
    }
    const clumps = leaves ? clumpCentres(o.seed ?? 1) : [];
    const taper = o.taper ?? 0;
    const jitter = o.jitter ?? 0;
    const seed = o.seed ?? 1;
    const k2 = 2 / (o.square ?? 2);
    const pow = (v: number): number => Math.sign(v) * Math.abs(v) ** k2;
    // latitude rows from the top pole (k = 0) down to the bottom pole, or to the equator for a dome
    const half = (n: number): number =>
      o.half ? Math.max(2, Math.ceil(n / 2)) : n;
    const rows = half(rings);
    const rows1 = half(simple.rings);
    const phiMax = o.half ? Math.PI / 2 : Math.PI;
    const isPole = (k: number, n: number): boolean =>
      k === 0 || (k === n && !o.half);
    // jitter is drawn on the simple grid and interpolated, so both details have the same silhouette
    const bump = (k: number, i: number): number =>
      isPole(k, rows1)
        ? 0
        : (hash2(k, i % simple.seg, seed) - 0.5) * 2 * jitter;
    const radial = (k: number, i: number): number => {
      const u = (k / rows) * rows1;
      const v = (i / seg) * simple.seg;
      const u0 = Math.min(rows1 - 1, Math.floor(u));
      const v0 = Math.floor(v + 1e-9);
      const a = u - u0;
      const b = Math.max(0, v - v0);
      return (
        (bump(u0, v0) * (1 - b) + bump(u0, v0 + 1) * b) * (1 - a) +
        (bump(u0 + 1, v0) * (1 - b) + bump(u0 + 1, v0 + 1) * b) * a
      );
    };
    const vert = (k: number, i: number): Vec3 => {
      const phi = (k / rows) * phiMax;
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      const a = (i / seg) * Math.PI * 2;
      let f = 1 - taper * (cp * 0.5 + 0.5);
      if (jitter > 0 && !isPole(k, rows)) f *= 1 + radial(k, i % seg);
      // the tip of a clump reaches the radius, never past it
      if (leaves)
        f *=
          (1 +
            leaves *
              (clump(clumps, sp * Math.cos(a), cp, sp * Math.sin(a)) - 0.6)) /
          (1 + 0.4 * leaves);
      let y = ry * pow(cp);
      if (jitter > 0 && isPole(k, rows))
        y *= 1 + (hash2(k === 0 ? 0 : rows1, 0, seed) - 0.5) * 2 * jitter;
      return [
        cx + rx * pow(sp) * pow(Math.cos(a)) * f,
        cy + y,
        cz + rz * pow(sp) * pow(Math.sin(a)) * f,
      ];
    };
    // gradient of |x/rx|^e + ... = 1
    const e1 = (o.square ?? 2) - 1;
    const grad = (v: number, radius: number): number =>
      (Math.sign(v) * Math.abs(v / radius) ** e1) / radius;
    const normal = (p: Vec3): Vec3 => [
      grad(p[0] - cx, rx),
      grad(p[1] - cy, ry),
      grad(p[2] - cz, rz),
    ];
    const centre: Vec3 = [cx, cy, cz];
    const out = (p: Vec3, q: Vec3, t: Vec3): Vec3 =>
      sub(
        [
          (p[0] + q[0] + t[0]) / 3,
          (p[1] + q[1] + t[1]) / 3,
          (p[2] + q[2] + t[2]) / 3,
        ],
        centre,
      );
    // a bumpy surface takes its normals from the neighbouring vertices
    const bumpy = (k: number, i: number): Vec3 => {
      if (k === 0) return [0, 1, 0];
      if (k === rows && !o.half) return [0, -1, 0];
      const n = cross(
        sub(vert(k, i + 1), vert(k, i + seg - 1)),
        sub(vert(Math.min(rows, k + 1), i), vert(k - 1, i)),
      );
      return dot(n, sub(vert(k, i), centre)) < 0 ? [-n[0], -n[1], -n[2]] : n;
    };
    const shadeAt = (p: Vec3): number => {
      if (o.top === undefined || paint) return color;
      const d = sub(p, centre);
      const reach = Math.hypot(d[0] / rx, d[1] / ry, d[2] / rz);
      // higher up is lighter, and so is the tip of a clump
      const t = 0.5 + (d[1] / ry) * 0.5 + (leaves ? (reach - 1) * 2 : 0);
      return mixHex(color, o.top, Math.max(0, Math.min(1, t)));
    };
    type At = [number, number];
    const face = (a: At, b: At, c: At): void => {
      const pts = [vert(...a), vert(...b), vert(...c)];
      const [p, q, t] = pts;
      this.tri(
        p,
        q,
        t,
        color,
        out(p, q, t),
        paint,
        undefined,
        o.hard
          ? undefined
          : leaves
            ? [bumpy(...a), bumpy(...b), bumpy(...c)]
            : [normal(p), normal(q), normal(t)],
        pts.map(shadeAt),
      );
    };
    for (let k = 0; k < rows; k++) {
      for (let i = 0; i < seg; i++) {
        const a: At = [k, i];
        const b: At = [k, i + 1];
        const c: At = [k + 1, i + 1];
        const d: At = [k + 1, i];
        if (k === 0) face(a, c, d);
        else if (k === rows - 1 && !o.half && rows > 1) face(a, b, d);
        else {
          face(a, b, c);
          face(a, c, d);
        }
      }
    }
    if (o.half && o.bottom) {
      for (let i = 1; i < seg - 1; i++)
        this.tri(
          vert(rows, 0),
          vert(rows, i + 1),
          vert(rows, i),
          color,
          [0, -1, 0],
          paint,
        );
    }
    this.unstyle();
  }

  /**
   * Turned shape: `profile` = [radius, height] points from one end to the other, spun around the axis
   * through (cx, y0, cz). Shaded smooth except at sharp turns (> 50 degrees) and repeated points.
   * Heights start at y0; with `axis` 'x' / 'z' they run along that axis from (cx, cz), y0 = axis height.
   */
  lathe(
    cx: number,
    y0: number,
    cz: number,
    profile: [number, number][],
    color: number,
    o: LatheOpts = {},
  ): void {
    const axis = o.axis ?? 'y';
    if (axis === 'x')
      return this.xf(
        cx,
        y0,
        cz,
        () => this.spin(profile, color, o, false),
        0,
        0,
        -Math.PI / 2,
      );
    if (axis === 'z')
      return this.xf(
        cx,
        y0,
        cz,
        () => this.spin(profile, color, o, false),
        0,
        Math.PI / 2,
      );
    this.xf(cx, y0, cz, () => this.spin(profile, color, o, true));
  }

  private spin(
    profile: [number, number][],
    color: number,
    o: SweepOpts,
    openBottom: boolean,
    normals?: [number, number][],
  ): void {
    this.style(color, o);
    const paint = !!o.paint;
    const r = Math.max(...profile.map((p) => p[0]));
    let seg = o.seg ?? roundDetail(r, 0).seg;
    if (this.lod === 1) seg = Math.min(seg, Math.max(6, roundDetail(r).seg));
    // profile normals (radial, axial) per segment
    const flat = profile.slice(1).map(([r1, h1], i): [number, number] => {
      const [r0, h0] = profile[i];
      const l = Math.hypot(r1 - r0, h1 - h0);
      return l < 1e-9 ? [0, 0] : [(h1 - h0) / l, (r0 - r1) / l];
    });
    /** Normal of segment `i` at its end towards segment `j`. */
    const blend = (i: number, j: number): [number, number] => {
      const a = flat[i];
      const b = flat[j];
      if (o.hard || !b || a[0] * b[0] + a[1] * b[1] < 0.64) return a;
      return [a[0] + b[0], a[1] + b[1]];
    };
    const at = (i: number, k: number): Vec3 => {
      const a = (k / seg) * Math.PI * 2;
      return [
        Math.cos(a) * profile[i][0],
        profile[i][1],
        Math.sin(a) * profile[i][0],
      ];
    };
    const spun = (n: [number, number], k: number): Vec3 => {
      const a = (k / seg) * Math.PI * 2;
      return [Math.cos(a) * n[0], n[1], Math.sin(a) * n[0]];
    };
    for (let i = 0; i < flat.length; i++) {
      if (flat[i][0] === 0 && flat[i][1] === 0) continue;
      const n0 = normals && !o.hard ? normals[i] : blend(i, i - 1);
      const n1 = normals && !o.hard ? normals[i + 1] : blend(i, i + 1);
      for (let k = 0; k < seg; k++) {
        const hint = spun(flat[i], k + 0.5);
        const corners: [Vec3, Vec3][] = [
          [at(i, k), spun(n0, k)],
          [at(i, k + 1), spun(n0, k + 1)],
          [at(i + 1, k + 1), spun(n1, k + 1)],
          [at(i + 1, k), spun(n1, k)],
        ];
        const face = (...c: number[]): void =>
          this.tri(
            corners[c[0]][0],
            corners[c[1]][0],
            corners[c[2]][0],
            color,
            hint,
            paint,
            undefined,
            o.hard ? undefined : c.map((j) => corners[j][1]),
          );
        // a ring of radius 0 is a point: skip the empty triangle
        if (profile[i][0] > 1e-9) face(0, 1, 2);
        if (profile[i + 1][0] > 1e-9) face(0, 2, 3);
      }
    }
    if (o.caps ?? true) {
      const up = profile[profile.length - 1][1] >= profile[0][1] ? 1 : -1;
      const cap = (i: number, dir: number): void => {
        if (profile[i][0] < 1e-9) return;
        for (let k = 1; k < seg - 1; k++)
          this.tri(at(i, 0), at(i, k), at(i, k + 1), color, [0, dir, 0], paint);
      };
      if (!openBottom) cap(0, -up);
      cap(profile.length - 1, up);
    }
    this.unstyle();
  }

  /** Rounded rod from point `a` to point `b` (limbs, pipes, handles): radius `r`, half balls at both ends. */
  capsule(a: Vec3, b: Vec3, r: number, color: number, o: SweepOpts = {}): void {
    const d = sub(b, a);
    const len = Math.hypot(...d);
    const rings = this.lod === 0 ? 3 : 1;
    const profile: [number, number][] = [];
    const normals: [number, number][] = [];
    for (const [end, from, to] of [
      [0, -1, 0],
      [len, 0, 1],
    ])
      for (let k = 0; k <= rings; k++) {
        const t = (from + (to - from) * (k / rings)) * (Math.PI / 2);
        // exactly 0 at the tips, so they are one point
        const radial = Math.abs(t) > 1.57 ? 0 : Math.cos(t);
        profile.push([r * radial, end + r * Math.sin(t)]);
        normals.push([radial, Math.sin(t)]);
      }
    // turn +y onto a -> b: pitch about x, then yaw
    const pitch = Math.acos(
      Math.max(-1, Math.min(1, len > 0 ? d[1] / len : 1)),
    );
    const yaw = Math.atan2(d[0], d[2]);
    this.xf(
      a[0],
      a[1],
      a[2],
      () => this.spin(profile, color, o, false, normals),
      yaw,
      pitch,
    );
  }

  /**
   * Skin over cross-sections along an axis: car bodies, boats, animals, cushions. Each section is a
   * rounded rectangle / ellipse (`Section`); repeat a section for a crease; a section of size 0 closes
   * the shape to a point.
   */
  loft(sections: Section[], color: number, o: LoftOpts = {}): void {
    this.style(color, o);
    const paint = !!o.paint;
    const axis = o.axis ?? 'x';
    const big = Math.max(...sections.map((s) => Math.max(s.w, s.h))) / 2;
    let seg = o.seg ?? Math.max(12, roundDetail(big, 0).seg);
    if (this.lod === 1) seg = 8;
    seg += seg % 2;
    const ring = sections.map((s): Vec3[] => {
      const e = 2 / (2 + (1 - (s.round ?? 1)) * 6);
      const pow = (v: number): number => Math.sign(v) * Math.abs(v) ** e;
      return Array.from({ length: seg }, (_, k) => {
        const a = (k / seg) * Math.PI * 2;
        const u = (pow(Math.cos(a)) * s.w) / 2 + (s.side ?? 0);
        const v = (pow(Math.sin(a)) * s.h) / 2;
        if (axis === 'y') return [u, s.at, v + (s.y ?? 0)];
        const y = (s.y ?? 0) + s.h / 2 + v;
        return axis === 'x' ? [s.at, y, u] : [u, y, s.at];
      });
    });
    const centre = ring.map(
      (r): Vec3 =>
        [0, 1, 2].map((c) => r.reduce((t, p) => t + p[c], 0) / seg) as Vec3,
    );
    const n = sections.length;
    const along: Vec3 =
      axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 1, 0] : [0, 0, 1];
    const dir = sections[n - 1].at >= sections[0].at ? 1 : -1;
    const same = (i: number, j: number): boolean =>
      ring[i].every((p, k) => Math.hypot(...sub(p, ring[j][k])) < 1e-9);
    /** Direction along the ring at point k (a closed tip borrows its neighbour's). */
    const round = (i: number, k: number): Vec3 => {
      const r =
        Math.min(sections[i].w, sections[i].h) > 1e-9
          ? ring[i]
          : ring[i === 0 ? 1 : i - 1];
      return sub(r[(k + 1) % seg], r[(k + seg - 1) % seg]);
    };
    /** Direction along the skin at point k; a repeated section is a crease, seen from one side only. */
    const run = (i: number, k: number): Vec3 => {
      const lo = i > 0 && !same(i - 1, i) ? i - 1 : i;
      const hi = i < n - 1 && !same(i, i + 1) ? i + 1 : i;
      return sub(ring[hi][k], ring[lo][k]);
    };
    // which way `round x run` points: the same everywhere, so it is measured once over the whole skin
    let turn = 0;
    for (let i = 0; i < n; i++)
      for (let k = 0; k < seg; k++)
        turn += dot(cross(round(i, k), run(i, k)), sub(ring[i][k], centre[i]));
    const normal = (i: number, k: number): Vec3 => {
      const v = cross(round(i, k), run(i, k));
      const f = turn < 0 ? -1 : 1;
      return [v[0] * f, v[1] * f, v[2] * f];
    };
    for (let i = 0; i + 1 < n; i++) {
      if (same(i, i + 1)) continue;
      const j = i + 1;
      for (let k = 0; k < seg; k++) {
        const l = (k + 1) % seg;
        const p = [ring[i][k], ring[i][l], ring[j][l], ring[j][k]];
        const hint = sub(
          [0, 1, 2].map(
            (c) => (p[0][c] + p[1][c] + p[2][c] + p[3][c]) / 4,
          ) as Vec3,
          [0, 1, 2].map((c) => (centre[i][c] + centre[j][c]) / 2) as Vec3,
        );
        const ns = o.hard
          ? undefined
          : [normal(i, k), normal(i, l), normal(j, l), normal(j, k)];
        const face = (a: number, b: number, c: number): void => {
          if (Math.hypot(...cross(sub(p[b], p[a]), sub(p[c], p[a]))) < 1e-12)
            return;
          this.tri(
            p[a],
            p[b],
            p[c],
            color,
            hint,
            paint,
            undefined,
            ns && [ns[a], ns[b], ns[c]],
          );
        };
        face(0, 1, 2);
        face(0, 2, 3);
      }
    }
    if (o.caps ?? true)
      for (const [i, s] of [
        [0, -dir],
        [n - 1, dir],
      ]) {
        if (Math.min(sections[i].w, sections[i].h) < 1e-9) continue;
        const hint: Vec3 = [along[0] * s, along[1] * s, along[2] * s];
        for (let k = 1; k < seg - 1; k++)
          this.tri(ring[i][0], ring[i][k], ring[i][k + 1], color, hint, paint);
      }
    this.unstyle();
  }

  /** Rounded (barrel) roof or lid: ridge along X, footprint w x d, eave at y0, `rise` to the top. */
  vault(
    cx: number,
    y0: number,
    cz: number,
    w: number,
    d: number,
    rise: number,
    color: number,
    o: SweepOpts & { endColor?: number } = {},
  ): void {
    this.style(color, o);
    const paint = !!o.paint;
    const steps = this.lod === 0 ? (o.seg ?? 10) : 4;
    const hw = w / 2;
    const at = (k: number, x: number): Vec3 => {
      const a = (k / steps) * Math.PI;
      return [cx + x, y0 + Math.sin(a) * rise, cz - (Math.cos(a) * d) / 2];
    };
    const normal = (k: number): Vec3 => {
      const a = (k / steps) * Math.PI;
      return [0, Math.sin(a) / Math.max(rise, 1e-6), (-Math.cos(a) * 2) / d];
    };
    for (let k = 0; k < steps; k++) {
      const n0 = normal(k);
      const n1 = normal(k + 1);
      this.quad(
        at(k, -hw),
        at(k, hw),
        at(k + 1, hw),
        at(k + 1, -hw),
        color,
        normal(k + 0.5),
        paint,
        undefined,
        o.hard ? undefined : [n0, n0, n1, n1],
      );
      for (const s of [-1, 1])
        this.tri(
          [cx + s * hw, y0, cz],
          at(k, s * hw),
          at(k + 1, s * hw),
          o.endColor ?? color,
          [s, 0, 0],
          paint,
        );
    }
    this.unstyle();
  }

  /** Gable roof: ridge along X. (cx, cz) centre, y0 eave height, rh ridge rise. */
  gable(
    cx: number,
    y0: number,
    cz: number,
    w: number,
    d: number,
    rh: number,
    color: number,
    paint = false,
    endColor = color,
  ): void {
    this.style(color, { paint });
    const hw = w / 2;
    const hd = d / 2;
    const a: Vec3 = [cx - hw, y0, cz - hd];
    const b: Vec3 = [cx + hw, y0, cz - hd];
    const c: Vec3 = [cx + hw, y0, cz + hd];
    const e: Vec3 = [cx - hw, y0, cz + hd];
    const r0: Vec3 = [cx - hw, y0 + rh, cz];
    const r1: Vec3 = [cx + hw, y0 + rh, cz];
    this.quad(a, b, r1, r0, color, [0, 1, -hd / Math.max(rh, 0.01)], paint);
    this.quad(e, c, r1, r0, color, [0, 1, hd / Math.max(rh, 0.01)], paint);
    this.tri(a, e, r0, endColor, [-1, 0, 0], paint);
    this.tri(b, c, r1, endColor, [1, 0, 0], paint);
    this.unstyle();
  }

  /** Hip roof / pyramid frustum: footprint w x d, top scaled by `top` (0 = point). */
  hip(
    cx: number,
    y0: number,
    cz: number,
    w: number,
    d: number,
    h: number,
    top: number,
    color: number,
    paint = false,
    o: PartOpts = {},
  ): void {
    this.box(cx, y0, cz, w, h, d, color, {
      ...o,
      paint,
      taper: Math.max(top, 0.001),
    });
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    const col = this.col.slice();
    darkenBase(this.pos, col);
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('paint', new Float32BufferAttribute(this.paintAttr, 1));
    g.setAttribute('look', new Float32BufferAttribute(this.look, 2));
    g.computeVertexNormals();
    // smooth parts bring their own normals
    const normal = g.getAttribute('normal');
    for (let i = 0; i < normal.count; i++)
      if (!Number.isNaN(this.nrm[i * 3]))
        normal.setXYZ(
          i,
          this.nrm[i * 3],
          this.nrm[i * 3 + 1],
          this.nrm[i * 3 + 2],
        );
    g.computeBoundingBox();
    if (Mesher.trace) {
      g.userData.sites = this.sites;
      g.userData.prims = this.prims;
    }
    return g;
  }
}

/** Ambient-occlusion feel: darken the bottom of an item (`col` = linear rgb per vertex of `pos`). */
export function darkenBase(
  pos: ArrayLike<number>,
  col: { [i: number]: number },
): void {
  let maxY = 0;
  for (let i = 1; i < pos.length; i += 3) maxY = Math.max(maxY, pos[i]);
  const ao = Math.min(maxY * 0.2, 4);
  if (ao <= 0) return;
  for (let i = 0; i < pos.length / 3; i++) {
    const y = pos[i * 3 + 1];
    if (y >= ao) continue;
    const k = 0.74 + 0.26 * Math.max(0, y / ao);
    col[i * 3] *= k;
    col[i * 3 + 1] *= k;
    col[i * 3 + 2] *= k;
  }
}

/** First stack frame outside this file (the builder line that asked for the shape). */
function callSite(): string {
  const lines = (new Error().stack ?? '').split(/\r?\n/).slice(1);
  for (const l of lines) {
    if (/kit(-toy)?\.(ts|js)/.test(l)) continue;
    const m = /([\w.-]+):(\d+):\d+\)?$/.exec(l.trim());
    if (m) return `${m[1]}:${m[2]}`;
  }
  return '?';
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Named palette (hex sRGB). */
export const PAL = {
  white: 0xf4f1ea,
  cream: 0xf3e3c3,
  black: 0x25282b,
  dark: 0x3a3f45,
  grey: 0x8b9298,
  light: 0xc9cdd1,
  concrete: 0xb4b2ab,
  asphalt: 0x4a4e54,
  red: 0xd94a3a,
  darkRed: 0x9c2f2a,
  orange: 0xf08a2b,
  yellow: 0xf2c230,
  green: 0x4fa84a,
  darkGreen: 0x2f7a3a,
  leaf: 0x58b04c,
  leafDark: 0x3c8a3e,
  blue: 0x3b82d6,
  darkBlue: 0x2a4f8f,
  glass: 0x7fb6d9,
  glassDark: 0x3d6f94,
  wood: 0xa8743f,
  woodDark: 0x7a5230,
  sand: 0xe6d29a,
  stone: 0xaeb0ad,
  brick: 0xb4573c,
  roof: 0xa4452f,
  roofGrey: 0x5c646e,
  skin: 0xf0c49a,
  hair: 0x4b3425,
  rubber: 0x1f2124,
  chrome: 0xd7dadd,
  lamp: 0xfff2b0,
  water: 0x4aa3df,
} as const;

/** Palette colours that are a material by themselves, unless the part says otherwise. */
const COLOR_MATS = new Map<number, Mat>([
  [PAL.glass, 'glass'],
  [PAL.glassDark, 'glass'],
  [PAL.chrome, 'metal'],
  [PAL.rubber, 'matte'],
]);
