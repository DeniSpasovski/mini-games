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
 * Placement: `CarModelDef.doorBadge` (model space, metres). `doorBadge.round` = the older kind, a number disc.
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
  const { z, y, tilt = 0, round } = def.model.doorBadge;
  return {
    z,
    y,
    tilt: (tilt * Math.PI) / 180,
    width: round?.size ?? BADGE_WIDTH,
    height: round?.size ?? (BADGE_WIDTH * CANVAS_H) / CANVAS_W,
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

/** The number disc: white, a black ring, the number (transparent outside). */
export function paintRoundel(
  ctx: CanvasRenderingContext2D,
  badge: RallyBadge,
): void {
  const S = ctx.canvas.width;
  ctx.clearRect(0, 0, S, S);
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.49, 0, Math.PI * 2);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.462, 0, Math.PI * 2);
  ctx.fillStyle = '#f7f7f4';
  ctx.fill();
  fitText(
    ctx,
    String(badge.number),
    S / 2,
    S * 0.53,
    S * 0.66,
    Math.round(S * 0.62),
    INK,
  );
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
export function badgeMaterial(
  badge: RallyBadge,
  round = false,
): MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = round ? CANVAS_H : CANVAS_W;
  canvas.height = CANVAS_H;
  (round ? paintRoundel : paintBadge)(canvas.getContext('2d')!, badge);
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

/** Plate sample points (fractions of its size from the centre). */
const PLATE_SAMPLES = [
  [0, 0],
  [-0.4, -0.4],
  [0.4, -0.4],
  [-0.4, 0.4],
  [0.4, 0.4],
] as const;

/** x of triangle (a, b, c) at (z, y) if the triangle covers that point seen from the side, else undefined. */
function surfaceX(
  a: Vector3,
  b: Vector3,
  c: Vector3,
  z: number,
  y: number,
): number | undefined {
  const d = (b.z - a.z) * (c.y - a.y) - (c.z - a.z) * (b.y - a.y);
  if (Math.abs(d) < 1e-9) return undefined;
  const u = ((z - a.z) * (c.y - a.y) - (c.z - a.z) * (y - a.y)) / d;
  const v = ((b.z - a.z) * (y - a.y) - (z - a.z) * (b.y - a.y)) / d;
  if (u < 0 || v < 0 || u + v > 1) return undefined;
  return a.x + (b.x - a.x) * u + (c.x - a.x) * v;
}

/** How far the plate floats above the paint (m). */
const LIFT = 0.004;

/**
 * Plate geometry on one side (+1 = left / +X, -1 = right), in body space. Only
 * outward-facing paint near the door is projected, so the cabin / far side never
 * catch it. Empty geometry if no body surface is there.
 */
export function buildBadgeGeometry(
  targets: BadgeTarget[],
  def: CarDef,
  side: 1 | -1,
): BufferGeometry {
  const { z, y, tilt, width, height } = badgePlacement(def);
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
  // Outermost paint x under the plate (any kept vertex if none falls inside it).
  let surfX = -Infinity;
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
      if (
        Math.max(a.z, b.z, c.z) < z - width / 2 - margin ||
        Math.min(a.z, b.z, c.z) > z + width / 2 + margin ||
        Math.max(a.y, b.y, c.y) < y - height / 2 - margin ||
        Math.min(a.y, b.y, c.y) > y + height / 2 + margin
      )
        continue;
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
      if (n.x * side < 0.02) continue;
      // Big skin triangles can cover the plate with no vertex under it: sample the surface at the plate's corners / centre.
      for (const [dz, dy] of PLATE_SAMPLES) {
        const x = surfaceX(a, b, c, z + dz * width, y + dy * height);
        if (x !== undefined) surfX = Math.max(surfX, x * side);
      }
      for (const [v, k] of [
        [a, i],
        [b, i + 1],
        [c, i + 2],
      ] as const) {
        pos.push(v.x, v.y, v.z);
        if (vNormal)
          vn.fromBufferAttribute(vNormal, at(k)).applyMatrix3(nm).normalize();
        else vn.copy(n);
        nrm.push(vn.x, vn.y, vn.z);
        surfAny = Math.max(surfAny, v.x * side);
        if (Math.abs(v.z - z) < width / 2 && Math.abs(v.y - y) < height / 2)
          surfX = Math.max(surfX, v.x * side);
      }
    }
  }
  if (!pos.length) return new BufferGeometry();
  if (!Number.isFinite(surfX)) surfX = surfAny;

  const near = new BufferGeometry();
  near.setAttribute('position', new Float32BufferAttribute(pos, 3));
  near.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  const depth = 0.3;
  const decal = new DecalGeometry(
    new Mesh(near),
    new Vector3(side * (surfX + 0.05 - depth / 2), y, z),
    new Euler(0, (side * Math.PI) / 2, side * tilt),
    new Vector3(width, height, depth),
  );
  near.dispose();
  // One averaged normal for the whole plate: it lifts the plate off the paint in one piece
  // (per-vertex normals would tear it open along panel creases) and lights it evenly.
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
      dn.setXYZ(i, avg.x, avg.y, avg.z);
    }
  }
  return decal;
}

/**
 * The number disc on the bonnet or the tail (`doorBadge.round.extra`), in body space: projected straight down, or
 * straight forward onto the tail.
 */
export function buildRoundelGeometry(
  targets: BadgeTarget[],
  disc: NonNullable<
    NonNullable<CarDef['model']['doorBadge']['round']>['extra']
  >[number],
): BufferGeometry {
  const { face, at, size } = disc;
  const out = face === 'top' ? new Vector3(0, 1, 0) : new Vector3(0, 0, -1);
  const reach = size / 2 + 0.05;
  const pos: number[] = [];
  const nrm: number[] = [];
  const v = [new Vector3(), new Vector3(), new Vector3()];
  const n = new Vector3();
  const e1 = new Vector3();
  const e2 = new Vector3();
  const centre = new Vector3(...at);
  for (const t of targets) {
    const p = t.geometry.getAttribute('position');
    if (!p) continue;
    const idx = t.geometry.index;
    const count = idx ? idx.count : p.count;
    for (let i = 0; i + 2 < count; i += 3) {
      for (let k = 0; k < 3; k++)
        v[k]
          .fromBufferAttribute(p, idx ? idx.getX(i + k) : i + k)
          .applyMatrix4(t.matrix);
      // Only the skin that faces the disc and passes close to it (never the far end of the car).
      n.crossVectors(
        e1.subVectors(v[1], v[0]),
        e2.subVectors(v[2], v[0]),
      ).normalize();
      if (n.dot(out) < 0.35) continue;
      if (v.every((c) => c.distanceTo(centre) > reach * 3)) continue;
      for (const c of v) {
        pos.push(c.x, c.y, c.z);
        nrm.push(n.x, n.y, n.z);
      }
    }
  }
  if (!pos.length) return new BufferGeometry();
  const near = new BufferGeometry();
  near.setAttribute('position', new Float32BufferAttribute(pos, 3));
  near.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  const decal = new DecalGeometry(
    new Mesh(near),
    centre,
    face === 'top' ? new Euler(-Math.PI / 2, 0, 0) : new Euler(0, Math.PI, 0),
    new Vector3(size, size, 0.16),
  );
  near.dispose();
  const dp = decal.getAttribute('position');
  for (let i = 0; i < dp.count; i++)
    dp.setXYZ(
      i,
      dp.getX(i) + out.x * LIFT,
      dp.getY(i) + out.y * LIFT,
      dp.getZ(i) + out.z * LIFT,
    );
  return decal;
}
