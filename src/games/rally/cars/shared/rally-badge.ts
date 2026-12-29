import {
  BufferGeometry,
  CanvasTexture,
  Euler,
  Float32BufferAttribute,
  Matrix3,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import type { CarDef } from './types';

/**
 * Rally door badge: the event plate every entry carries on both front doors -
 * our own design in the style of the ARA plates: game emblem top left, the car
 * number on the right, a chequered strip, and the rally name on an amber band.
 *
 * The plate is a decal projected onto the painted body (any body: procedural
 * loft, hand-built shell or imported GLB), so it follows the door's curvature.
 * Placement: `CarModelDef.doorBadge` (model space, metres). A livery can carry the
 * same number on the bonnet too (`CarPaint.bonnetNumber`, below).
 */
export interface RallyBadge {
  /** Car (start) number, 1..99 - player option. */
  number: number;
  /** Rally name, from the map (see rallyName). */
  rally: string;
}

export const MIN_CAR_NUMBER = 1;
export const MAX_CAR_NUMBER = 99;

/** Plate aspect = canvas aspect (width / height). */
/** Plate width in metres - the same on every car; only the position (`doorBadge`) is per car. */
const BADGE_WIDTH = 0.6;
const CANVAS_W = 768;
const CANVAS_H = 416;
const AMBER = '#f0a020';
const INK = '#15171b';

/** Event title for a map: "Petralica" -> "PETRALICA RALLY" (kept as is if it already says rally). */
export function rallyName(mapName: string): string {
  const name = mapName.trim().toUpperCase();
  return /\bRALLY\b/.test(name) ? name : `${name} RALLY`;
}

export function clampCarNumber(n: number): number {
  return Math.min(
    MAX_CAR_NUMBER,
    Math.max(MIN_CAR_NUMBER, Math.round(Number.isFinite(n) ? n : 1)),
  );
}

/** Where the plate sits: centre (z, y) on the door (`model.doorBadge`), size in metres. */
export function badgePlacement(def: CarDef): {
  z: number;
  y: number;
  tilt: number;
  width: number;
  height: number;
} {
  const { z, y, tilt = 0 } = def.model.doorBadge;
  return {
    z,
    y,
    tilt: (tilt * Math.PI) / 180,
    width: BADGE_WIDTH,
    height: (BADGE_WIDTH * CANVAS_H) / CANVAS_W,
  };
}

// --- texture ------------------------------------------------------------------------------

/** Paint the plate (transparent outside the rounded corners). */
export function paintBadge(
  ctx: CanvasRenderingContext2D,
  badge: RallyBadge,
): void {
  const W = ctx.canvas.width;
  const k = W / CANVAS_W;
  ctx.save();
  ctx.scale(k, k);
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

  // White rim + black plate.
  ctx.fillStyle = '#f4f4f2';
  roundRect(ctx, 0, 0, CANVAS_W, CANVAS_H, 34);
  ctx.fill();
  ctx.fillStyle = INK;
  roundRect(ctx, 10, 10, CANVAS_W - 20, CANVAS_H - 20, 26);
  ctx.fill();

  // Rally name band (amber, bottom, clipped to the plate's rounded corners).
  const bandY = 300;
  ctx.save();
  roundRect(ctx, 10, 10, CANVAS_W - 20, CANVAS_H - 20, 26);
  ctx.clip();
  ctx.fillStyle = AMBER;
  ctx.fillRect(10, bandY, CANVAS_W - 20, CANVAS_H - bandY);
  ctx.fillStyle = '#f4f4f2';
  ctx.fillRect(10, bandY - 8, CANVAS_W - 20, 8);
  ctx.restore();
  fitText(ctx, badge.rally, CANVAS_W / 2, bandY + 58, CANVAS_W - 70, 70, INK);

  // Number panel on the right, split off by a white rule.
  const nx0 = 486;
  ctx.fillStyle = '#f4f4f2';
  ctx.fillRect(nx0 - 8, 30, 6, bandY - 58);
  fitText(
    ctx,
    String(badge.number),
    (nx0 + CANVAS_W - 14) / 2,
    bandY / 2 + 12,
    CANVAS_W - 14 - nx0 - 30,
    250,
    '#ffffff',
  );

  // Emblem: three amber slashes (gravel spray) + "GRAVEL / RALLY".
  ctx.fillStyle = AMBER;
  for (let i = 0; i < 3; i++) {
    const x = 34 + i * 30;
    ctx.beginPath();
    ctx.moveTo(x + 34, 38);
    ctx.lineTo(x + 56, 38);
    ctx.lineTo(x + 22, 172);
    ctx.lineTo(x, 172);
    ctx.closePath();
    ctx.fill();
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `italic 900 70px "Arial Black", Impact, sans-serif`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText('GRAVEL', 152, 100, nx0 - 176);
  ctx.fillStyle = AMBER;
  ctx.fillText('RALLY', 152, 170, nx0 - 176);

  // Chequered strip under the emblem.
  const cy = 200;
  const cs = 20;
  for (let i = 0; 34 + (i + 1) * cs <= nx0 - 30; i++)
    for (let j = 0; j < 3; j++) {
      ctx.fillStyle = (i + j) % 2 ? INK : '#f4f4f2';
      ctx.fillRect(34 + i * cs, cy + j * cs, cs, cs);
    }
  ctx.restore();
}

/** Bold condensed text centred on (x, y), squeezed horizontally to fit maxW. */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.font = `900 ${size}px Impact, "Arial Black", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width;
  ctx.translate(x, y);
  if (w > maxW) ctx.scale(maxW / w, 1);
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Badge material (owns its texture: dispose both). */
export function badgeMaterial(badge: RallyBadge): MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  paintBadge(canvas.getContext('2d')!, badge);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return new MeshStandardMaterial({
    map,
    roughness: 0.38,
    metalness: 0.05,
    alphaTest: 0.5,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
}

// --- geometry -----------------------------------------------------------------------------

/** A painted body mesh to project onto: geometry + its transform into body (model) space. */
export interface BadgeTarget {
  geometry: BufferGeometry;
  matrix: Matrix4;
}

/** Sample points on a decal (fractions of its size from the centre). */
const SAMPLES = [
  [0, 0],
  [-0.4, -0.4],
  [0.4, -0.4],
  [-0.4, 0.4],
  [0.4, 0.4],
] as const;

/** Where a decal goes: seen along `out` (the axis it faces), centred on `at` of the other two axes. */
interface DecalPlace {
  /** The axis the decal faces and which way. */
  out: { axis: 'x' | 'y'; sign: 1 | -1 };
  /** Centre and size along the two axes across it (m). */
  u: { axis: 'x' | 'z'; at: number; size: number };
  v: { axis: 'y' | 'z'; at: number; size: number };
  turn: Euler;
  /** How deep it reaches into the car (m). */
  depth: number;
  /** One normal for the whole decal (a stiff plate), else it follows the paint's own (a sticker). */
  stiff: boolean;
}

/** Height of triangle (a, b, c) along `out` at (u, v) if it covers that point seen along `out`, else undefined. */
function surfaceAt(
  a: Vector3,
  b: Vector3,
  c: Vector3,
  p: DecalPlace,
  u: number,
  v: number,
): number | undefined {
  const [U, V, O] = [p.u.axis, p.v.axis, p.out.axis];
  const d = (b[U] - a[U]) * (c[V] - a[V]) - (c[U] - a[U]) * (b[V] - a[V]);
  if (Math.abs(d) < 1e-9) return undefined;
  const s = ((u - a[U]) * (c[V] - a[V]) - (c[U] - a[U]) * (v - a[V])) / d;
  const t = ((b[U] - a[U]) * (v - a[V]) - (u - a[U]) * (b[V] - a[V])) / d;
  if (s < 0 || t < 0 || s + t > 1) return undefined;
  return a[O] + (b[O] - a[O]) * s + (c[O] - a[O]) * t;
}

/** How far a decal floats above the paint (m). */
const LIFT = 0.004;

/**
 * A decal laid on the car's paint, in body space. Only paint near it that faces its way is projected, so the cabin / far
 * side never catch it. Empty geometry if no body surface is there.
 */
function buildDecal(targets: BadgeTarget[], place: DecalPlace): BufferGeometry {
  const { u, v, out } = place;
  const margin = 0.08;
  const pos: number[] = [];
  const nrm: number[] = [];
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const n = new Vector3();
  const e1 = new Vector3();
  const e2 = new Vector3();
  const vn = new Vector3();
  const misses = (k: DecalPlace['u'] | DecalPlace['v']) =>
    Math.max(a[k.axis], b[k.axis], c[k.axis]) < k.at - k.size / 2 - margin ||
    Math.min(a[k.axis], b[k.axis], c[k.axis]) > k.at + k.size / 2 + margin;
  // Outermost paint under the decal (any kept vertex if none falls inside it).
  let surf = -Infinity;
  let surfAny = -Infinity;
  for (const t of targets) {
    const p = t.geometry.getAttribute('position');
    if (!p) continue;
    const vNormal = t.geometry.getAttribute('normal');
    const nm = new Matrix3().getNormalMatrix(t.matrix);
    const idx = t.geometry.index;
    const count = idx ? idx.count : p.count;
    const at = (i: number) => (idx ? idx.getX(i) : i);
    for (let i = 0; i + 2 < count; i += 3) {
      a.fromBufferAttribute(p, at(i)).applyMatrix4(t.matrix);
      b.fromBufferAttribute(p, at(i + 1)).applyMatrix4(t.matrix);
      c.fromBufferAttribute(p, at(i + 2)).applyMatrix4(t.matrix);
      if (misses(u) || misses(v)) continue;
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
      if (n[out.axis] * out.sign < 0.02) continue;
      // Big skin triangles can cover the decal with no vertex under it: sample the surface at its corners / centre.
      for (const [du, dv] of SAMPLES) {
        const h = surfaceAt(
          a,
          b,
          c,
          place,
          u.at + du * u.size,
          v.at + dv * v.size,
        );
        if (h !== undefined) surf = Math.max(surf, h * out.sign);
      }
      for (const [w, k] of [
        [a, i],
        [b, i + 1],
        [c, i + 2],
      ] as const) {
        pos.push(w.x, w.y, w.z);
        if (vNormal)
          vn.fromBufferAttribute(vNormal, at(k)).applyMatrix3(nm).normalize();
        else vn.copy(n);
        nrm.push(vn.x, vn.y, vn.z);
        const h = w[out.axis] * out.sign;
        surfAny = Math.max(surfAny, h);
        if (
          Math.abs(w[u.axis] - u.at) < u.size / 2 &&
          Math.abs(w[v.axis] - v.at) < v.size / 2
        )
          surf = Math.max(surf, h);
      }
    }
  }
  if (!pos.length) return new BufferGeometry();
  if (!Number.isFinite(surf)) surf = surfAny;

  const near = new BufferGeometry();
  near.setAttribute('position', new Float32BufferAttribute(pos, 3));
  near.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  const centre = new Vector3();
  centre[u.axis] = u.at;
  centre[v.axis] = v.at;
  centre[out.axis] = out.sign * (surf + 0.05 - place.depth / 2);
  const decal = new DecalGeometry(
    new Mesh(near),
    centre,
    place.turn,
    new Vector3(u.size, v.size, place.depth),
  );
  near.dispose();
  // One averaged way for the whole decal: it lifts off the paint in one piece (per-vertex normals would tear it open
  // along panel creases).
  const dp = decal.getAttribute('position');
  const dn = decal.getAttribute('normal');
  if (dn) {
    const avg = new Vector3();
    for (let i = 0; i < dn.count; i++) avg.add(vn.fromBufferAttribute(dn, i));
    avg.normalize();
    for (let i = 0; i < dp.count; i++) {
      dp.setXYZ(
        i,
        dp.getX(i) + avg.x * LIFT,
        dp.getY(i) + avg.y * LIFT,
        dp.getZ(i) + avg.z * LIFT,
      );
      if (place.stiff) dn.setXYZ(i, avg.x, avg.y, avg.z);
    }
  }
  return decal;
}

/** Plate geometry on one side (+1 = left / +X, -1 = right), in body space. */
export function buildBadgeGeometry(
  targets: BadgeTarget[],
  def: CarDef,
  side: 1 | -1,
): BufferGeometry {
  const { z, y, tilt, width, height } = badgePlacement(def);
  return buildDecal(targets, {
    out: { axis: 'x', sign: side },
    u: { axis: 'z', at: z, size: width },
    v: { axis: 'y', at: y, size: height },
    turn: new Euler(0, (side * Math.PI) / 2, side * tilt),
    depth: 0.3,
    stiff: true,
  });
}

// --- bonnet number ----------------------------------------------------------------------

/**
 * The player's car number on a livery's bonnet (`CarPaint.bonnetNumber`), read from the front: a sticker that follows
 * the panel, on the cars that carry one in real life.
 */
export interface BonnetNumber {
  /** Middle of the number along the car (model space, m). */
  z: number;
  /** Sideways from the middle (m, + = the car's left; default 0). */
  x?: number;
  /** Height of the digits (m). */
  height: number;
  color: string;
  /** Colour of a round disc behind the digits (default: none). */
  disc?: string;
  /** Colour of a ring round the disc's edge (default: none). */
  ring?: string;
}

/** Digit height as a share of the disc's diameter. */
const DISC_DIGITS = 0.56;
/** Widest a number gets, in digit heights (two digits are squeezed into it). */
const NUMBER_WIDTH = 1.15;
const NUMBER_PX = 768;

/** Size of the sticker (m): the disc, or the digits' box. */
export function bonnetNumberSize(n: BonnetNumber): [number, number] {
  return n.disc
    ? [n.height / DISC_DIGITS, n.height / DISC_DIGITS]
    : [n.height * (NUMBER_WIDTH + 0.04), n.height * 1.04];
}

/** Sticker material (owns its texture: dispose both). */
export function bonnetNumberMaterial(
  n: BonnetNumber,
  number: number,
  matte: boolean,
): MeshStandardMaterial {
  const [w, h] = bonnetNumberSize(n);
  const canvas = document.createElement('canvas');
  canvas.width = NUMBER_PX;
  canvas.height = Math.round((NUMBER_PX * h) / w);
  const ctx = canvas.getContext('2d')!;
  const mid = [canvas.width / 2, canvas.height / 2] as const;
  if (n.disc) {
    ctx.fillStyle = n.disc;
    ctx.beginPath();
    ctx.arc(...mid, NUMBER_PX / 2 - 2, 0, Math.PI * 2);
    ctx.fill();
    if (n.ring) {
      ctx.strokeStyle = n.ring;
      ctx.lineWidth = NUMBER_PX * 0.03;
      ctx.beginPath();
      ctx.arc(...mid, NUMBER_PX * 0.48, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  // The digits' own box, whatever font the device has: exactly `height` tall and centred.
  const text = String(number);
  ctx.font = '900 400px Impact, "Arial Black", sans-serif';
  const m = ctx.measureText(text);
  const tall = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  const wide = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const ky = (n.height / h) * (canvas.height / tall);
  const kx = Math.min(ky, (NUMBER_WIDTH * n.height * canvas.width) / w / wide);
  ctx.translate(...mid);
  ctx.scale(kx, ky);
  ctx.fillStyle = n.color;
  ctx.fillText(
    text,
    (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2,
    (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2,
  );
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return new MeshStandardMaterial({
    map,
    roughness: matte ? 0.7 : 0.3,
    metalness: 0,
    // Blended, not cut: the digits' curves stay smooth from any distance.
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
}

/** The sticker on the bonnet, in body space. */
export function buildBonnetNumberGeometry(
  targets: BadgeTarget[],
  n: BonnetNumber,
): BufferGeometry {
  const [w, h] = bonnetNumberSize(n);
  return buildDecal(targets, {
    out: { axis: 'y', sign: 1 },
    u: { axis: 'x', at: n.x ?? 0, size: w },
    v: { axis: 'z', at: n.z, size: h },
    turn: new Euler(-Math.PI / 2, 0, 0),
    depth: 0.4,
    stiff: false,
  });
}
