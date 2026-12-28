import {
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

/** Items smaller than this (m) get no patch: it would be a pixel or two. */
export const SHADE_MIN_SIZE = 0.35;
/** The patch reaches this much past the footprint. */
const SPREAD = 1.3;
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

  constructor(count: number) {
    const geo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = applyHoleCut(
      new MeshBasicMaterial({
        color: 0x000000,
        alphaMap: patchTexture(),
        transparent: true,
        opacity: 0.34,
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

  /** Patch `slot` under an item at (x, z) turned `yaw`, footprint w x d; `on` = it stands on the ground. */
  set(
    slot: number,
    on: boolean,
    x: number,
    z: number,
    yaw: number,
    w: number,
    d: number,
  ): void {
    this.q.setFromAxisAngle(UP, yaw);
    const k = on ? SPREAD : 0;
    this.m.compose(
      this.p.set(x, HEIGHT, z),
      this.q,
      this.s.set(w * k, 1, d * k),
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
