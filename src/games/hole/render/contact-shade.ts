import {
  type BufferGeometry,
  DataTexture,
  DynamicDrawUsage,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  RGBAFormat,
  Vector3,
} from 'three';
import { applyHoleCut } from './materials';

/** Darkness of the two kinds of patch: items that fill their footprint, and slighter ones. */
export const SHADE_OPACITY = [0.34, 0.17] as const;
/** The patch reaches this share of the footprint's narrow side past every edge. */
const MARGIN = 0.18;

/** Where the patch goes under an item: its kind (index in `SHADE_OPACITY`), centre and size in item space. */
export interface GroundPatch {
  kind: 0 | 1;
  x: number;
  z: number;
  w: number;
  d: number;
}

/** 0 below `a`, 1 above `b`. */
const ramp = (x: number, a: number, b: number): number =>
  Math.max(0, Math.min(1, (x - a) / (b - a)));

/**
 * The patch for an item mesh (indexed, standing on y = 0), or null. It is laid round what is near the ground (wheels,
 * legs, a trunk), and fades out for items that are flat, very small, or thin (mostly gaps seen from above: a shovel,
 * a hammer, a fence), which would otherwise sit in a dark box.
 */
export function groundPatch(g: BufferGeometry): GroundPatch | null {
  const pos = g.getAttribute('position');
  const index = g.getIndex()!;
  if (!g.boundingBox) g.computeBoundingBox();
  const height = g.boundingBox!.max.y;
  const low = Math.max(0.25, height * 0.35);
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > low) continue;
    x0 = Math.min(x0, pos.getX(i));
    x1 = Math.max(x1, pos.getX(i));
    z0 = Math.min(z0, pos.getZ(i));
    z1 = Math.max(z1, pos.getZ(i));
  }
  const w = x1 - x0;
  const d = z1 - z0;
  if (!(w > 0.01 && d > 0.01)) return null;

  // how much of that rectangle the item covers seen from above, on a coarse grid
  const N = 12;
  const hit = new Uint8Array(N * N);
  for (let t = 0; t < index.count; t += 3) {
    const [ax, bx, cx] = [0, 1, 2].map(
      (k) => ((pos.getX(index.getX(t + k)) - x0) / w) * N - 0.5,
    );
    const [az, bz, cz] = [0, 1, 2].map(
      (k) => ((pos.getZ(index.getX(t + k)) - z0) / d) * N - 0.5,
    );
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(area) < 1e-6) continue;
    for (
      let j = Math.max(0, Math.ceil(Math.min(az, bz, cz)));
      j <= Math.min(N - 1, Math.floor(Math.max(az, bz, cz)));
      j++
    )
      for (
        let i = Math.max(0, Math.ceil(Math.min(ax, bx, cx)));
        i <= Math.min(N - 1, Math.floor(Math.max(ax, bx, cx)));
        i++
      ) {
        const u = ((bx - i) * (cz - j) - (cx - i) * (bz - j)) / area;
        const v = ((cx - i) * (az - j) - (ax - i) * (cz - j)) / area;
        if (u >= -0.01 && v >= -0.01 && u + v <= 1.01) hit[j * N + i] = 1;
      }
  }
  const fill = hit.reduce((sum, v) => sum + v, 0) / hit.length;

  // the item's own size, as the game measures it
  const box = g.boundingBox!;
  const size = Math.max(
    box.max.x - box.min.x,
    box.max.z - box.min.z,
    height * 0.25,
  );
  const strength =
    ramp(height, 0.22, 0.55) * ramp(size, 0.3, 0.8) * ramp(fill, 0.15, 0.55);
  if (strength < 0.2) return null;
  const margin = 2 * MARGIN * Math.min(w, d);
  return {
    kind: strength > 0.6 ? 0 : 1,
    x: (x0 + x1) / 2,
    z: (z0 + z1) / 2,
    w: w + margin,
    d: d + margin,
  };
}
const HEIGHT = 0.02;
const UP = new Vector3(0, 1, 0);

/** Soft rounded square, dark in the middle, fading out at the rim (alpha from the green channel). */
function patchTexture(): DataTexture {
  const S = 64;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = Math.abs((x + 0.5) / S - 0.5) * 2;
      const v = Math.abs((y + 0.5) / S - 0.5) * 2;
      const r = (u ** 4 + v ** 4) ** 0.25;
      const t = Math.max(0, Math.min(1, (1 - r) / 0.45));
      const a = Math.round(255 * t * t * (3 - 2 * t));
      data.set([a, a, a, 255], (y * S + x) * 4);
    }
  const tex = new DataTexture(data, S, S, RGBAFormat);
  tex.magFilter = tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Untouched floats an upload may carry along to join two ranges (256 items). */
const UPLOAD_GAP = 256 * 16;

/**
 * The dark contact patch under every item that stands on the ground: one instanced quad mesh (one draw call),
 * so items sit on the floor even where no shadow map is drawn. Cut by the hole like the ground.
 */
export class ContactShade {
  readonly mesh: InstancedMesh;
  private m = new Matrix4();
  private q = new Quaternion();
  private p = new Vector3();
  private s = new Vector3();

  constructor(count: number, opacity: number) {
    const geo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = applyHoleCut(
      new MeshBasicMaterial({
        color: 0x000000,
        alphaMap: patchTexture(),
        transparent: true,
        opacity,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    this.mesh = new InstancedMesh(geo, mat, Math.max(1, count));
    this.mesh.count = count;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'contact shade';
    this.mesh.raycast = () => {};
  }

  /** Patch `slot` under an item at (x, z) turned `yaw`; `on` = it stands on the ground. */
  set(
    slot: number,
    on: boolean,
    x: number,
    z: number,
    yaw: number,
    patch: GroundPatch,
  ): void {
    this.q.setFromAxisAngle(UP, yaw);
    const k = on ? 1 : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    this.m.compose(
      this.p.set(
        x + patch.x * cos + patch.z * sin,
        HEIGHT,
        z - patch.x * sin + patch.z * cos,
      ),
      this.q,
      this.s.set(patch.w * k, 1, patch.d * k),
    );
    this.mesh.setMatrixAt(slot, this.m);
    this.touch(slot * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Mark 16 floats for upload, growing a range nearby: a few bigger uploads cost less than one per moved item. */
  private touch(start: number): void {
    const ranges = this.mesh.instanceMatrix.updateRanges; // emptied by three.js once uploaded
    for (const r of ranges) {
      const lo = Math.min(r.start, start);
      const hi = Math.max(r.start + r.count, start + 16);
      if (hi - lo - r.count - 16 > UPLOAD_GAP) continue;
      r.start = lo;
      r.count = hi - lo;
      return;
    }
    this.mesh.instanceMatrix.addUpdateRange(start, 16);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    const mat = this.mesh.material as MeshBasicMaterial;
    mat.alphaMap?.dispose();
    mat.dispose();
    this.mesh.dispose();
  }
}
