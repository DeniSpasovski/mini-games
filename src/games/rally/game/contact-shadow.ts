import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  Vector3,
} from 'three';
import type { WheelState } from '../physics/vehicle';

/** Grid of a shadow quad (vertices per side): draped over the ground so it follows slopes / road crown. */
const N = 5;
/** Darkness under the car when it sits on its wheels: in the sun, and where the light comes from the whole sky. */
const OPACITY = 0.72;
const SKY_OPACITY = 0.9;
/** The sky's share of light a car takes from the ground: how far past the body it reaches, the car's height, its clearance (m). */
const SKY_REACH = 1.5;
const CAR_HEIGHT = 1.15;
const CLEARANCE = 0.17;

/** One soft patch: a quad draped over the ground. */
interface Patch {
  mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  local: [number, number][];
  pos: Float32Array;
}

/**
 * Soft dark patch under the car (ambient-occlusion stand-in): grounds the car on every quality tier and at any
 * shadow-map resolution, where the sun shadow alone leaves a bright gap under the sills. Where the sun is hidden there is
 * no other shadow: a wider patch takes over, the sky that the body hides from the ground round it (`update`'s `sky`).
 * One small draw call each, both only while the light is mixed. Sized from the wheel mounts, draped over `groundAt` every frame, faded
 * out when the car leaves the ground.
 */
export class ContactShadow {
  readonly mesh = new Group();
  private readonly sun: Patch;
  private readonly sky: Patch;
  private rest = Infinity;
  private p = new Vector3();

  /** `vehicle`: a driven car, or just its wheel places (the menu's turntable car). */
  constructor(
    vehicle: {
      wheels: readonly {
        mount: Pick<WheelState['mount'], 'x' | 'z'>;
        radius: number;
      }[];
    },
    private groundAt: (x: number, z: number) => number,
  ) {
    let hx = 0;
    let zf = -Infinity;
    let zr = Infinity;
    let side = 0;
    for (const w of vehicle.wheels) {
      side = Math.max(side, Math.abs(w.mount.x) + 0.12);
      hx = Math.max(hx, Math.abs(w.mount.x) + w.radius * 0.9);
      zf = Math.max(zf, w.mount.z);
      zr = Math.min(zr, w.mount.z);
    }
    // Body overhang past the axles.
    this.sun = patch(hx + 0.12, zr - 0.95, zf + 0.95, shadowTexture());
    const end = 0.75 + SKY_REACH;
    this.sky = patch(
      side + SKY_REACH,
      zr - end,
      zf + end,
      skyTexture(side, (zf - zr) / 2 + 0.75),
    );
    this.mesh.name = 'car contact shadow';
    this.mesh.add(this.sun.mesh, this.sky.mesh);
  }

  /** Follow the drawn car body (`root` = interpolated model root). `sky` 0..1: how much of the light is the sky's. */
  update(root: Object3D, sky = 0): void {
    root.updateMatrixWorld();
    const e = root.matrixWorld.elements;
    // Height of the body above the ground: the lowest seen is "on its wheels"; fade as it rises (jumps, rolls).
    const p = this.p.set(e[12], e[13], e[14]);
    const h = p.y - this.groundAt(p.x, p.z);
    this.rest = Math.min(this.rest + 0.002, h);
    const down = 1 - MathUtils.smoothstep(h - this.rest, 0.25, 1.6);
    this.lay(this.sun, e, OPACITY * (1 - sky) * down);
    this.lay(this.sky, e, SKY_OPACITY * sky * down);
  }

  private lay(patch: Patch, e: ArrayLike<number>, opacity: number): void {
    const { mesh, local, pos } = patch;
    mesh.material.opacity = opacity;
    mesh.visible = opacity > 0.01;
    if (!mesh.visible) return;
    for (let k = 0; k < local.length; k++) {
      const [lx, lz] = local[k];
      // Body frame -> world (x, z only; the patch lies on the ground).
      const x = e[0] * lx + e[8] * lz + e[12];
      const z = e[2] * lx + e[10] * lz + e[14];
      pos[k * 3] = x;
      pos[k * 3 + 1] = this.groundAt(x, z) + 0.03;
      pos[k * 3 + 2] = z;
    }
    const g = mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.computeBoundingSphere();
  }

  dispose(): void {
    for (const { mesh } of [this.sun, this.sky]) {
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }
  }
}

/** A quad from -hx to hx and zr to zf (m, body frame) with its darkness in `map`. */
function patch(hx: number, zr: number, zf: number, map: CanvasTexture): Patch {
  const local: [number, number][] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      const v = j / (N - 1);
      local.push([-hx + 2 * hx * u, zr + (zf - zr) * v]);
      uv.push(u, v);
      if (i < N - 1 && j < N - 1) {
        const a = j * N + i;
        idx.push(a, a + N, a + N + 1, a, a + N + 1, a + 1);
      }
    }
  const pos = new Float32Array(N * N * 3);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  const mesh = new Mesh(
    g,
    new MeshBasicMaterial({
      color: 0x000000,
      map,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return { mesh, local, pos };
}

/** A white square texture whose alpha is `dark(u, v)`, u / v = 0 in the middle, 1 at the edges. */
function alphaTexture(
  S: number,
  dark: (u: number, v: number) => number,
): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = Math.abs((x + 0.5) / S - 0.5) * 2;
      const v = Math.abs((y + 0.5) / S - 0.5) * 2;
      const k = (y * S + x) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = 255;
      img.data[k + 3] = Math.round(dark(u, v) * 255);
    }
  ctx.putImageData(img, 0, 0);
  return new CanvasTexture(c);
}

/** Rounded-rectangle falloff: dark in the middle, soft edges. */
const shadowTexture = (): CanvasTexture =>
  alphaTexture(64, (u, v) => {
    // Superellipse distance: a car-shaped rounded box.
    const d = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), 0.25);
    const a = 1 - MathUtils.smoothstep(d, 0.45, 1);
    return a * a;
  });

/** The share of the sky a body of half width `hx` and half length `hz` (m) hides from the ground under and round it. */
const skyTexture = (hx: number, hz: number): CanvasTexture =>
  alphaTexture(128, (u, v) => {
    const ROUND = 0.35;
    const x = u * (hx + SKY_REACH) - hx + ROUND;
    const z = v * (hz + SKY_REACH) - hz + ROUND;
    // (how far outside the body's outline, below 0 = under it)
    const d =
      Math.hypot(Math.max(x, 0), Math.max(z, 0)) +
      Math.min(Math.max(x, z), 0) -
      ROUND;
    // Beside it the body is a wall: half the sky at its foot. Under it the light only comes in below the sills.
    return d > 0
      ? 0.5 *
          (1 - d / Math.hypot(d, CAR_HEIGHT)) *
          (1 - MathUtils.smoothstep(d, 0.5 * SKY_REACH, SKY_REACH))
      : 0.5 - (0.5 * d) / Math.hypot(d, CLEARANCE);
  });
