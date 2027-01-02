import {
  AdditiveBlending,
  Color,
  DataTexture,
  LinearFilter,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RGBAFormat,
  Vector3,
  type Camera,
  type Object3D,
} from 'three';

/** How wide the glow is (m) at the lamp, and how much wider for each metre to the camera (more lit drops in between). */
const HEAD_SIZE = 1.5;
const TAIL_SIZE = 1;
const SPREAD = 0.05;
/** Its strength in thick air. The head lamps' by day only: at night their lit beam in the air (`Headlights`) is their glow. */
const HEAD_LEVEL = 0.15;
const TAIL_LEVEL = 0.15;

/** Light scattered by droplets round a lamp: a bright middle and a long, faint skirt, gone at the quad's edge. */
function glowTexture(): DataTexture {
  const S = 64;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const r = Math.hypot((x + 0.5) / S - 0.5, (y + 0.5) / S - 0.5) * 2;
      const a =
        (0.45 * Math.exp(-r * 9) + 0.55 * Math.exp(-r * 3.2)) *
        (1 - MathUtils.smoothstep(r, 0.35, 1));
      data.set([255, 255, 255, Math.round(a * 255)], (y * S + x) * 4);
    }
  const t = new DataTexture(data, S, S, RGBAFormat);
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

interface Lamp {
  mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  /** The lamp in the car's own space (m) and which way it shines (+1 front, -1 rear). */
  at: Vector3;
  facing: number;
}

/**
 * The air round the car's lit lamps in rain and fog: the drops between lamp and camera scatter its light into a soft glow
 * far wider than the lamp (its own small glare: cars/shared/lamp-halo.ts). One additive quad a lamp, turned to the camera.
 */
export class LampGlow {
  private readonly lamps: Lamp[] = [];
  private readonly tmp = new Vector3();
  private readonly fwd = new Vector3();
  private readonly tex = glowTexture();
  private readonly level: number;
  private readonly g = new PlaneGeometry(1, 1);

  /**
   * `head` / `tail`: a lamp of each pair in the car's space (`x` = half their spacing). `level` = how lit the lamps are,
   * `haze` 0..1 = how much there is in the air, `day` = a day's lights (`carLights`).
   */
  constructor(
    private readonly car: Object3D,
    head: { x: number; y: number; z: number },
    tail: { x: number; y: number; z: number },
    level: number,
    haze: number,
    day: boolean,
  ) {
    this.level = level * haze;
    for (const side of [-1, 1]) {
      if (day)
        this.add(new Vector3(side * head.x, head.y, head.z), 1, [1, 0.93, 0.8]);
      this.add(
        new Vector3(side * Math.max(0.5, head.x), tail.y, tail.z),
        -1,
        [1, 0.05, 0.02],
      );
    }
  }

  private add(at: Vector3, facing: number, c: [number, number, number]): void {
    const mat = new MeshBasicMaterial({
      color: new Color(...c),
      map: this.tex,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    mat.defines = { RALLY_ADDITIVE: 1 };
    const mesh = new Mesh(this.g, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    this.car.parent?.add(mesh);
    this.lamps.push({ mesh, at, facing });
  }

  /** The glow on the car's own tail lamps (`CarModel.onTaillamps`): x = half their spacing, y, z (car space). */
  moveTail(at: { x: number; y: number; z: number }): void {
    for (const l of this.lamps)
      if (l.facing < 0) l.at.set(Math.sign(l.at.x) * at.x, at.y, at.z);
  }

  /** Every frame, after the car moved. `brake` 0..1: the pedal. */
  update(cam: Camera, brake: number): void {
    const m = this.car.matrixWorld;
    this.fwd.set(0, 0, 1).transformDirection(m);
    for (const { mesh, at, facing } of this.lamps) {
      const p = mesh.position.copy(at).applyMatrix4(m);
      const to = this.tmp.subVectors(cam.position, p);
      const d = to.length();
      to.divideScalar(Math.max(d, 1e-3));
      // Full looking into the lamp, none from behind it. (too near: the camera is inside the glow)
      const face =
        MathUtils.smoothstep(to.dot(this.fwd) * facing, -0.1, 0.9) *
        MathUtils.smoothstep(d, 0.8, 2.5);
      mesh.material.opacity =
        this.level *
        face *
        (facing > 0 ? HEAD_LEVEL : TAIL_LEVEL * (0.6 + 0.9 * brake));
      mesh.visible = mesh.material.opacity > 0.01;
      if (!mesh.visible) continue;
      const size = (facing > 0 ? HEAD_SIZE : TAIL_SIZE) + SPREAD * d;
      mesh.scale.setScalar(size);
      mesh.quaternion.copy(cam.quaternion);
      // (in front of the body round the lamp, or it cuts the glow)
      p.addScaledVector(to, Math.min(0.5 * size, 0.4 * d));
    }
  }

  dispose(): void {
    for (const { mesh } of this.lamps) {
      mesh.removeFromParent();
      mesh.material.dispose();
    }
    this.g.dispose();
    this.tex.dispose();
  }
}
