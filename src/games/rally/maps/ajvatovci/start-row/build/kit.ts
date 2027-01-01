import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Matrix3,
  Matrix4,
  type Material,
  Mesh,
  ShapeUtils,
  Vector2,
  Vector3,
  type ColorRepresentation,
} from 'three';
import { shareCorners } from '../../../../engine/geo';
import type { TextureId } from '../../../../engine/textures';
import { ORIGIN } from '../frame';
import { fitPlane, type Plane } from '../yard-surfaces';
import {
  castsShadow,
  groupCastsShadow,
  groupMaterial,
  groupOf,
  layersOf,
  lotMatOf,
  lotMaterial,
  tileOf,
  type MatGroup,
  type MatKey,
} from './materials';

/**
 * Geometry toolkit of the start row: pieces (boxes, quads, flat polygons, sweeps, any three.js
 * geometry) are written into per-material "soups" with the paint baked into vertex colours, so the
 * whole row ends up as a few dozen meshes (merged per 128 m tile and material group, materials.ts).
 *
 * Pieces are built in *site* metres (x east, z south, y up above the lot's ground, see frame.ts).
 * A `Frame` moves them into the world: translate by the site origin, then shear y onto the lot's
 * graded plane (a lot is a level pad on a slope along the street, so walls stay vertical and
 * every edge keeps its length). Street dressing has no plane and drapes itself on the terrain.
 */

// (the yard planes: ../yard-surfaces.ts, shared with the physics)
export { fitPlane, type Plane };

/** Growing arrays of one mesh: positions, normals, uvs and vertex colours (all triangles; the mesh made shares corners). */
export class Soup {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  /** Vertex alpha, for a see-through material: from pieces added with a 4-component `color` (all of the soup's). */
  alpha: number[] = [];

  get triangles(): number {
    return this.pos.length / 9;
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(this.pos), 3),
    );
    g.setAttribute(
      'normal',
      new BufferAttribute(new Float32Array(this.nor), 3),
    );
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    const col = this.alpha.length
      ? this.alpha.flatMap((a, i) => [...this.col.slice(i * 3, i * 3 + 3), a])
      : this.col;
    g.setAttribute(
      'color',
      new BufferAttribute(new Float32Array(col), this.alpha.length ? 4 : 3),
    );
    g.computeBoundingSphere();
    return shareCorners(g);
  }
}

/** All soups of a build, by tile and material. */
export class Bucket {
  private tiles = new Map<string, Map<MatKey, Soup>>();
  /** Triangles of the meshes made. */
  private built = 0;

  soup(tile: string, key: MatKey): Soup {
    let t = this.tiles.get(tile);
    if (!t) this.tiles.set(tile, (t = new Map()));
    let s = t.get(key);
    if (!s) t.set(key, (s = new Soup()));
    return s;
  }

  /** Total triangles written so far. */
  get triangles(): number {
    let n = this.built;
    for (const t of this.tiles.values())
      for (const s of t.values()) n += s.triangles;
    return n;
  }

  /**
   * `plain`: grouped keys get the untextured group material (no lot texture array to build). `own`: they get a texture
   * array of just the textures used here, for a map with no other lots (the shared array holds every map's); a list of keys
   * = the one array all the lots of a map share. `indexed`: equal corners are kept once (half the memory; a smaller load on
   * a phone).
   */
  build(
    name: string,
    o: {
      plain?: boolean;
      own?: boolean | readonly MatKey[];
      indexed?: boolean;
    } = {},
  ): Group {
    const own = new Map<MatGroup, TextureId[]>();
    if (Array.isArray(o.own)) {
      const ids = layersOf(o.own as MatKey[]);
      for (const group of ['solid', 'ground', 'patch'] as const)
        own.set(group, ids);
    } else if (o.own) {
      const used = new Set<MatKey>();
      for (const soups of this.tiles.values())
        for (const [key, soup] of soups) if (soup.pos.length) used.add(key);
      for (const group of ['solid', 'ground', 'patch'] as const) {
        const keys = [...used].filter((k) => groupOf(k) === group).sort();
        own.set(group, layersOf(keys));
      }
    }
    const group = new Group();
    group.name = name;
    const add = (
      tile: string,
      label: string,
      g: BufferGeometry,
      mat: Material,
      shadow: boolean,
    ) => {
      const mesh = new Mesh(o.indexed ? indexed(g) : g, mat);
      mesh.name = `${tile} ${label}`;
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    };
    for (const [tile, soups] of this.tiles) {
      // Grouped keys: one mesh per tile and group (materials.ts `groupMaterial`).
      const grouped = new Map<MatGroup, [MatKey, Soup][]>();
      for (const [key, soup] of soups) {
        if (!soup.pos.length) continue;
        const gr = groupOf(key);
        if (gr) {
          const list = grouped.get(gr) ?? [];
          list.push([key, soup]);
          grouped.set(gr, list);
        } else
          add(tile, key, soup.geometry(), lotMaterial(key), castsShadow(key));
      }
      for (const [gr, list] of grouped)
        add(
          tile,
          gr,
          mergeSoups(list, own.get(gr)),
          groupMaterial(gr, o.plain, own.get(gr)),
          groupCastsShadow(gr),
        );
    }
    // (what is written goes: a hook of the stage's may keep the bucket itself, tens of MB on Ajvatovci)
    this.built = this.triangles;
    this.tiles.clear();
    return group;
  }
}

/** The same triangles with every corner that is equal in all its attributes kept once. */
export function indexed(g: BufferGeometry): BufferGeometry {
  const names = Object.keys(g.attributes);
  const from = names.map((k) => g.attributes[k] as BufferAttribute);
  const n = from[0].count;
  const bits = from.map(
    (a) => new Uint32Array((a.array as Float32Array).buffer),
  );
  // (open addressing over the corners kept so far)
  let size = 1;
  while (size < n * 2) size *= 2;
  const slots = new Int32Array(size).fill(-1);
  const kept: number[] = [];
  const index = new Uint32Array(n);
  const same = (a: number, b: number): boolean =>
    from.every(({ itemSize: s }, k) => {
      for (let c = 0; c < s; c++)
        if (bits[k][a * s + c] !== bits[k][b * s + c]) return false;
      return true;
    });
  for (let i = 0; i < n; i++) {
    let h = 2166136261;
    from.forEach(({ itemSize: s }, k) => {
      for (let c = 0; c < s; c++) {
        h = Math.imul(h ^ bits[k][i * s + c], 16777619);
        h ^= h >>> 15;
      }
    });
    let slot = (h >>> 0) % size;
    while (slots[slot] >= 0 && !same(kept[slots[slot]], i))
      slot = (slot + 1) % size;
    if (slots[slot] < 0) {
      slots[slot] = kept.length;
      kept.push(i);
    }
    index[i] = slots[slot];
  }
  const out = new BufferGeometry();
  names.forEach((name, k) => {
    const { itemSize: s, array } = from[k];
    const to = new Float32Array(kept.length * s);
    kept.forEach((v, i) => {
      for (let c = 0; c < s; c++) to[i * s + c] = array[v * s + c];
    });
    out.setAttribute(name, new BufferAttribute(to, s));
  });
  out.setIndex(
    new BufferAttribute(
      kept.length > 65535 ? index : new Uint16Array(index),
      1,
    ),
  );
  out.boundingSphere = g.boundingSphere;
  return out;
}

/** One geometry from the soups of a material group, each vertex tagged with its key's `lotMat`. */
function mergeSoups(
  list: [MatKey, Soup][],
  layers?: TextureId[],
): BufferGeometry {
  let n = 0;
  for (const [, s] of list) n += s.pos.length / 3;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const col = new Float32Array(n * 3);
  const mat = new Float32Array(n * 4);
  let v = 0;
  for (const [key, s] of list) {
    const m = lotMatOf(key, layers);
    const k = s.pos.length / 3;
    pos.set(s.pos, v * 3);
    nor.set(s.nor, v * 3);
    uv.set(s.uv, v * 2);
    col.set(s.col, v * 3);
    for (let i = 0; i < k; i++) mat.set(m, (v + i) * 4);
    v += k;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.setAttribute('lotMat', new BufferAttribute(mat, 4));
  g.computeBoundingSphere();
  return shareCorners(g);
}

/** Tile key (128 m) of a site point: one mesh per tile and material (group); bigger tiles = fewer draw calls. */
export const tileKey = (x: number, z: number): string =>
  `${Math.floor((x + ORIGIN.x) / 128)},${Math.floor((z + ORIGIN.z) / 128)}`;

type V3 = [number, number, number];

const colorCache = new Map<string, Color>();
const colorOf = (c: ColorRepresentation): Color => {
  if (typeof c !== 'string') return new Color(c);
  let v = colorCache.get(c);
  if (!v) colorCache.set(c, (v = new Color(c)));
  return v;
};

const _p = new Vector3();
const _n = new Vector3();
const _c = new Color();

/** Options shared by the emit helpers. */
export interface EmitOptions {
  /** Local matrix (rigid: rotation + translation) applied before the frame transform. */
  matrix?: Matrix4;
}

/**
 * Where pieces go: one tile of the bucket, one lot's plane (or none: the pieces carry their own
 * heights). All coordinates in and out are site metres; `y` is above the plane.
 */
export class Frame {
  constructor(
    readonly bucket: Bucket,
    readonly tile: string,
    readonly plane?: Plane,
    /** World position of site (0, 0): the start row's origin unless another landmark reuses the kit. */
    readonly origin: { x: number; z: number } = ORIGIN,
  ) {}

  /** A derived frame on another tile of the same bucket (long street runs are split). */
  onTile(tile: string): Frame {
    return new Frame(this.bucket, tile, this.plane, this.origin);
  }

  private write(
    soup: Soup,
    p: V3,
    n: V3,
    uv: [number, number],
    c: Color,
    m?: Matrix4,
    nm?: Matrix3,
  ): void {
    _p.set(p[0], p[1], p[2]);
    _n.set(n[0], n[1], n[2]);
    if (m) {
      _p.applyMatrix4(m);
      _n.applyMatrix3(nm!).normalize();
    }
    const X = _p.x + this.origin.x;
    const Z = _p.z + this.origin.z;
    let Y = _p.y;
    if (this.plane) {
      Y += this.plane.a * X + this.plane.b * Z + this.plane.c;
      // Normal of a sheared surface: (nx - a ny, ny, nz - b ny).
      _n.set(
        _n.x - this.plane.a * _n.y,
        _n.y,
        _n.z - this.plane.b * _n.y,
      ).normalize();
    }
    soup.pos.push(X, Y, Z);
    soup.nor.push(_n.x, _n.y, _n.z);
    soup.uv.push(uv[0], uv[1]);
    soup.col.push(c.r, c.g, c.b);
  }

  /**
   * One triangle (counter-clockwise seen from the front). `uv` in metres (divided by the
   * material's tile here) unless `rawUv`, then 0..1 as given.
   */
  tri(
    key: MatKey,
    a: V3,
    b: V3,
    c: V3,
    color: ColorRepresentation,
    uv: [[number, number], [number, number], [number, number]],
    o: EmitOptions & { rawUv?: boolean } = {},
  ): void {
    const soup = this.bucket.soup(this.tile, key);
    const [tu, tv] = o.rawUv ? [1, 1] : tileOf(key);
    const col = colorOf(color);
    const n = normalOf(a, b, c);
    const nm = o.matrix ? new Matrix3().getNormalMatrix(o.matrix) : undefined;
    [a, b, c].forEach((p, i) =>
      this.write(soup, p, n, [uv[i][0] / tu, uv[i][1] / tv], col, o.matrix, nm),
    );
  }

  /** A quad p0 p1 p2 p3 (counter-clockwise seen from the front). */
  quad(
    key: MatKey,
    p0: V3,
    p1: V3,
    p2: V3,
    p3: V3,
    color: ColorRepresentation,
    uv: [number, number][] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    o: EmitOptions & { rawUv?: boolean } = {},
  ): void {
    this.tri(key, p0, p1, p2, color, [uv[0], uv[1], uv[2]], o);
    this.tri(key, p0, p2, p3, color, [uv[0], uv[2], uv[3]], o);
  }

  /** Axis-aligned box with metre UVs taken from its own local coordinates (u along x / z, v up). */
  box(
    key: MatKey,
    [x0, y0, z0]: V3,
    [x1, y1, z1]: V3,
    color: ColorRepresentation,
    o: EmitOptions & { bottom?: boolean; top?: boolean } = {},
  ): void {
    const q = (a: V3, b: V3, c: V3, d: V3, uv: [number, number][]): void =>
      this.quad(key, a, b, c, d, color, uv, o);
    // +z (front), -z, +x, -x, +y, -y. UV: wall faces (x or z, y); top / bottom (x, z).
    q(
      [x0, y0, z1],
      [x1, y0, z1],
      [x1, y1, z1],
      [x0, y1, z1],
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ],
    );
    q(
      [x1, y0, z0],
      [x0, y0, z0],
      [x0, y1, z0],
      [x1, y1, z0],
      [
        [x1, y0],
        [x0, y0],
        [x0, y1],
        [x1, y1],
      ],
    );
    q(
      [x1, y0, z1],
      [x1, y0, z0],
      [x1, y1, z0],
      [x1, y1, z1],
      [
        [z1, y0],
        [z0, y0],
        [z0, y1],
        [z1, y1],
      ],
    );
    q(
      [x0, y0, z0],
      [x0, y0, z1],
      [x0, y1, z1],
      [x0, y1, z0],
      [
        [z0, y0],
        [z1, y0],
        [z1, y1],
        [z0, y1],
      ],
    );
    if (o.top !== false)
      q(
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
        [x0, y1, z0],
        [
          [x0, z1],
          [x1, z1],
          [x1, z0],
          [x0, z0],
        ],
      );
    if (o.bottom !== false)
      q(
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
        [
          [x0, z0],
          [x1, z0],
          [x1, z1],
          [x0, z1],
        ],
      );
  }

  /**
   * Any three.js geometry (cylinders, lathes, icospheres...): positions / normals / uvs copied
   * (uvs scaled by 1 / tile), indexed or not; a `color` attribute multiplies `color` per vertex.
   */
  add(
    key: MatKey,
    g: BufferGeometry,
    color: ColorRepresentation = '#ffffff',
    o: EmitOptions = {},
  ): void {
    const soup = this.bucket.soup(this.tile, key);
    const col = colorOf(color);
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const vc = g.getAttribute('color');
    const index = g.getIndex();
    const count = index ? index.count : pos.count;
    const nm = o.matrix ? new Matrix3().getNormalMatrix(o.matrix) : undefined;
    for (let i = 0; i < count; i++) {
      const v = index ? index.getX(i) : i;
      this.write(
        soup,
        [pos.getX(v), pos.getY(v), pos.getZ(v)],
        nor ? [nor.getX(v), nor.getY(v), nor.getZ(v)] : [0, 1, 0],
        uv ? [uv.getX(v), uv.getY(v)] : [0, 0],
        vc
          ? _c.setRGB(
              col.r * vc.getX(v),
              col.g * vc.getY(v),
              col.b * vc.getZ(v),
            )
          : col,
        o.matrix,
        nm,
      );
      if (vc?.itemSize === 4) soup.alpha.push(vc.getW(v));
    }
  }

  /**
   * A flat polygon (outline in site x, z; optional holes) at height `y`, facing up, UVs planar in
   * metres. `lift(x, z)` adds a height per vertex (draped surfaces); big polygons are subdivided
   * first when it is given.
   */
  polygon(
    key: MatKey,
    outline: Vector2[],
    y: number,
    color: ColorRepresentation,
    o: {
      holes?: Vector2[][];
      lift?: (x: number, z: number) => number;
      step?: number;
    } = {},
  ): void {
    const soup = this.bucket.soup(this.tile, key);
    const [tu, tv] = tileOf(key);
    const col = colorOf(color);
    const holes = o.holes ?? [];
    // (Earcut inside three copes with either winding.)
    const faces = ShapeUtils.triangulateShape(outline, holes);
    const all = [...outline, ...holes.flat()];
    let tris: [Vector2, Vector2, Vector2][] = faces.map(([a, b, c]) => [
      all[a],
      all[b],
      all[c],
    ]);
    if (o.lift && o.step) tris = tris.flatMap((t) => subdivide(t, o.step!));
    for (const t of tris) {
      // Face up: flip when the winding comes out downwards.
      const cross =
        (t[1].x - t[0].x) * (t[2].y - t[0].y) -
        (t[1].y - t[0].y) * (t[2].x - t[0].x);
      const order = cross > 0 ? [t[0], t[2], t[1]] : t;
      for (const p of order)
        this.write(
          soup,
          [p.x, y + (o.lift ? o.lift(p.x, p.y) : 0), p.y],
          [0, 1, 0],
          [(p.x + this.origin.x) / tu, (p.y + this.origin.z) / tv],
          col,
        );
    }
  }

  /**
   * Sweeps a cross-section along a polyline (site x, z). `section` is (offset to the left of the
   * direction of travel, height) pairs; each segment of it becomes a strip facing up / out of the
   * left. `lift(x, z)` drapes the line over the terrain. UVs: u along the line, v across, metres.
   * `caps`: close both ends with the section, down to this far (m) under its lowest point (a kerb or a sidewalk that
   * stops at a driveway is a solid block, not an open shell). `endX`: end at the x of the line's ends across the
   * whole section (the street's gates are x ranges), not square to the line.
   */
  sweep(
    key: MatKey,
    line: Vector2[],
    section: [number, number][],
    color: ColorRepresentation,
    o: {
      lift?: (x: number, z: number) => number;
      closed?: boolean;
      caps?: number;
      endX?: boolean;
      /** `lift` every point where it is, not at the line: the strip follows ground that falls across it. */
      drape?: boolean;
    } = {},
  ): void {
    if (line.length < 2) return;
    const soup = this.bucket.soup(this.tile, key);
    const [tu, tv] = tileOf(key);
    const col = colorOf(color);
    const left = line.map((_, i) => {
      const a = line[Math.max(0, i - 1)];
      const b = line[Math.min(line.length - 1, i + 1)];
      const d = b.clone().sub(a).normalize();
      return new Vector2(d.y, -d.x);
    });
    const along = [0];
    for (let i = 1; i < line.length; i++)
      along.push(along[i - 1] + line[i].distanceTo(line[i - 1]));
    const last = line.length - 1;
    // For `endX`: the neighbour an end slides towards (or away from) along the offset line - at least 0.5 m away,
    // so a clipped end a hair from a sample does not swing the slide's direction.
    const far = (i: number, dir: number) => {
      let j = i + dir;
      while (j > 0 && j < last && line[j].distanceTo(line[i]) < 0.5) j += dir;
      return j;
    };
    const ends = o.endX ? [far(0, 1), far(last, -1)] : [];
    const at = (i: number, k: number): V3 => {
      const [off, h] = section[k];
      let x = line[i].x + left[i].x * off;
      let z = line[i].y + left[i].y * off;
      let y = o.lift ? o.lift(line[i].x, line[i].y) : 0;
      if (o.endX && (i === 0 || i === last)) {
        const j = ends[i === 0 ? 0 : 1];
        const jx = line[j].x + left[j].x * off;
        const jz = line[j].y + left[j].y * off;
        if (Math.abs(jx - x) > 1e-6) {
          const t = (line[i].x - x) / (jx - x);
          z += (jz - z) * t;
          x = line[i].x;
          if (o.lift) y += (o.lift(line[j].x, line[j].y) - y) * t;
        }
      }
      if (o.drape && o.lift) y = o.lift(x, z);
      return [x, h + y, z];
    };
    const acrossAt = [0];
    for (let k = 1; k < section.length; k++)
      acrossAt.push(
        acrossAt[k - 1] +
          Math.hypot(
            section[k][0] - section[k - 1][0],
            section[k][1] - section[k - 1][1],
          ),
      );
    for (let k = 0; k < section.length - 1; k++) {
      const across0 = acrossAt[k];
      const across1 = acrossAt[k + 1];
      for (let i = 0; i < line.length - 1; i++) {
        const p0 = at(i, k);
        const p1 = at(i + 1, k);
        const p2 = at(i + 1, k + 1);
        const p3 = at(i, k + 1);
        // Face: to the left of travel / upwards. Pick the winding whose normal has the larger
        // component along the strip's intended facing (up for flat strips, left for walls).
        const nrm = normalOf(p0, p3, p2);
        const flip =
          nrm[1] < -0.0001 ||
          (Math.abs(nrm[1]) < 0.0001 &&
            nrm[0] * left[i].x + nrm[2] * left[i].y < 0);
        const uvs: [number, number][] = [
          [along[i] / tu, across0 / tv],
          [along[i + 1] / tu, across0 / tv],
          [along[i + 1] / tu, across1 / tv],
          [along[i] / tu, across1 / tv],
        ];
        const emit = (
          a: V3,
          b: V3,
          c: V3,
          ua: [number, number],
          ub: [number, number],
          uc: [number, number],
        ) => {
          const n = normalOf(a, b, c);
          [a, b, c].forEach((p, j) =>
            this.write(soup, p, n, [ua, ub, uc][j], col),
          );
        };
        if (!flip) {
          emit(p0, p3, p2, uvs[0], uvs[3], uvs[2]);
          emit(p0, p2, p1, uvs[0], uvs[2], uvs[1]);
        } else {
          emit(p0, p2, p3, uvs[0], uvs[2], uvs[3]);
          emit(p0, p1, p2, uvs[0], uvs[1], uvs[2]);
        }
      }
    }
    if (o.caps !== undefined)
      this.sweepCaps(soup, line, section, col, at, o.caps);
  }

  /** The end faces of a sweep (see `sweep`'s `caps`): its section closed underneath, facing out of each end. */
  private sweepCaps(
    soup: Soup,
    line: Vector2[],
    section: [number, number][],
    col: Color,
    at: (i: number, k: number) => V3,
    depth: number,
  ): void {
    const low = Math.min(...section.map((s) => s[1])) - depth;
    const last = line.length - 1;
    for (const [i, j] of [
      [0, 1],
      [last, last - 1],
    ] as const) {
      // Out of the end: along the line, away from its neighbour.
      const ox = line[i].x - line[j].x;
      const oz = line[i].y - line[j].y;
      const top = section.map((_, k) => at(i, k));
      const n = top.length - 1;
      const drop = (p: V3, k: number): V3 => [
        p[0],
        p[1] - section[k][1] + low,
        p[2],
      ];
      const pts: V3[] = [...top, drop(top[n], n), drop(top[0], 0)];
      const uvs = [
        ...section.map(([off, h]): [number, number] => [off, h]),
        [section[n][0], low] as [number, number],
        [section[0][0], low] as [number, number],
      ];
      const c: V3 = [0, 0, 0];
      for (const p of pts)
        for (let k = 0; k < 3; k++) c[k] += p[k] / pts.length;
      const cu: [number, number] = [
        uvs.reduce((s, u) => s + u[0], 0) / uvs.length,
        uvs.reduce((s, u) => s + u[1], 0) / uvs.length,
      ];
      pts.forEach((a, k) => {
        const b = pts[(k + 1) % pts.length];
        let tri: [V3, V3, V3] = [c, a, b];
        let uv = [cu, uvs[k], uvs[(k + 1) % uvs.length]];
        const nr = normalOf(...tri);
        if (nr[0] * ox + nr[2] * oz < 0) {
          tri = [c, b, a];
          uv = [cu, uv[2], uv[1]];
        }
        const nn = normalOf(...tri);
        tri.forEach((p, m) => this.write(soup, p, nn, uv[m], col));
      });
    }
  }
}

/** Triangle normal (counter-clockwise front). */
function normalOf(a: V3, b: V3, c: V3): V3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

/** Splits a triangle (x, z points) until every edge is shorter than `step`. */
export function subdivide(
  t: [Vector2, Vector2, Vector2],
  step: number,
): [Vector2, Vector2, Vector2][] {
  const edges = [
    t[0].distanceTo(t[1]),
    t[1].distanceTo(t[2]),
    t[2].distanceTo(t[0]),
  ];
  if (Math.max(...edges) <= step) return [t];
  const mid = (a: Vector2, b: Vector2) => a.clone().add(b).multiplyScalar(0.5);
  const [a, b, c] = t;
  const ab = mid(a, b);
  const bc = mid(b, c);
  const ca = mid(c, a);
  return [
    ...subdivide([a, ab, ca], step),
    ...subdivide([ab, b, bc], step),
    ...subdivide([ca, bc, c], step),
    ...subdivide([ab, bc, ca], step),
  ];
}
