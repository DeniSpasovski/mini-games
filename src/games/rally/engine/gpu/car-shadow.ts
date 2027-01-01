import {
  DepthTexture,
  DirectionalLight,
  Matrix4,
  NearestFilter,
  Object3D,
  RenderTarget,
  Scene,
  Vector3,
  Vector4,
  type Box3,
  type Camera,
  type Mesh,
} from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import {
  clamp,
  cos,
  float,
  Fn,
  If,
  ivec2,
  max,
  min,
  renderGroup,
  sin,
  sqrt,
  uniform,
  uniformTexture,
  vec2,
} from 'three/tsl';
import { compileNow } from '../../../../shared/gpu/renderer';
import { shadowCasterLayers } from '../layers';
import { shadowTwin } from './depth';
import type { F, V2, V3, V4 } from './world';

/**
 * The player's car in a sun shadow map of its own, fitted to the car (WebGPU, High, by day; flag `carshadow`,
 * engine/real-fx.ts): about 5 mm a texel, so tyres and sills meet the road in a clean line. The sun's own map, soft
 * enough for the crowns of trees, leaves the car out while this one is on.
 *
 * Both maps look along the sun, so a place in the sun's map is one in this by a stretch and a shift (`stretch`,
 * `shift`): whatever a material does to find its place in the sun's map counts here too.
 */

const SIZE = 1024;
/** From the light to the middle of the car (m), and the depth of the map. */
const AWAY = 10;
const DEPTH = 2 * AWAY;
/** A shadow's edge is this much wider each way for every metre from what casts it (the sun's half width, and some haze). */
const SPREAD = 0.006;
/** What is nearer to the sun than a place by less than this (m) does not shade it. */
const CLOSE = 0.012;
const LOOKS = 5;
const TAPS = 8;

/** One map for the page, there from the first shader on: a draw that is kept (unchanged.ts) keeps the texture it began with. */
const depth = new DepthTexture(SIZE, SIZE);
depth.minFilter = depth.magFilter = NearestFilter;
depth.name = 'car shadow';
const target = new RenderTarget(SIZE, SIZE);
target.depthTexture = depth;
const map = uniformTexture(depth) as unknown as {
  load(p: unknown): V4;
};
let used = false;
/**
 * Whether the page's shaders read the map at all, said before the first is built. One texture more in everything the sun
 * lights: only where it is drawn, and never on a card that offers no more than the 16 every card has (the stage road is
 * close to that).
 */
export function useCarMap(renderer: unknown, on: boolean): void {
  const { backend } = renderer as {
    backend?: { device?: { limits: Record<string, number> } };
  };
  used =
    on && (backend?.device?.limits.maxSampledTexturesPerShaderStage ?? 0) > 16;
}
export const carMapUsed = (): boolean => used;

/** w: 1 while the map is there; how wide one metre is in it. */
const stretchAt = new Vector4(1, 1, 1, 0);
const shiftAt = new Vector4();
const stretch = uniform(stretchAt).setGroup(renderGroup);
const shift = uniform(shiftAt).setGroup(renderGroup);

const depthAt = (uv: V2): F =>
  map.load(ivec2(clamp(uv.mul(SIZE), vec2(0), vec2(SIZE - 1))))
    .r as unknown as F;
/** What has to be nearer to the sun to shade a place. (past the end of the map: nothing drawn there is no shadow) */
const depthOf = (p: V3): F =>
  min(p.z.sub(CLOSE / DEPTH), 0.9999) as unknown as F;
const inside = (p: V3) =>
  stretch.w
    .greaterThan(0)
    .and(p.x.greaterThan(0))
    .and(p.x.lessThan(1))
    .and(p.y.greaterThan(0))
    .and(p.y.lessThan(1));

/**
 * The sun the car leaves at a place in the sun's map (`c`: across, down, depth), 0..1. `turn` (rad): which way the samples
 * lie.
 */
export const carSun = Fn(([c, turn]: [V3, F]) => {
  const lit = float(1).toVar();
  const p = c.mul(stretch.xyz).add(shift.xyz).toVar() as unknown as V3;
  If(inside(p), () => {
    const z = depthOf(p).toVar();
    const at = (i: number, n: number, reach: F): V2 => {
      const a = turn.add(i * 2.399963).toVar();
      return p.xy.add(
        vec2(cos(a), sin(a))
          .mul(sqrt((i + 0.5) / n))
          .mul(reach),
      ) as unknown as V2;
    };
    // How far off what shades it is: first as far as the car's far side can be, then as it is found.
    const texel = 1 / SIZE;
    const wide = (metres: F): F =>
      max(metres.mul(SPREAD).mul(stretch.w), 1.2 * texel) as unknown as F;
    const reach = wide(max(p.z.mul(DEPTH).sub(AWAY - 3), 0) as unknown as F);
    const sum = float(0).toVar();
    const n = float(0).toVar();
    for (let i = 0; i < LOOKS; i++) {
      const d = depthAt(at(i, LOOKS, reach)).toVar();
      If(d.lessThan(z), () => {
        sum.addAssign(d);
        n.addAssign(1);
      });
    }
    If(n.greaterThan(0), () => {
      const soft = wide(p.z.sub(sum.div(n)).mul(DEPTH) as unknown as F).toVar();
      const open = float(0).toVar();
      for (let i = 0; i < TAPS; i++)
        open.addAssign(
          depthAt(at(i, TAPS, soft as unknown as F))
            .lessThan(z)
            .select(0, 1),
        );
      lit.assign(open.div(TAPS));
    });
  });
  return lit;
}).setLayout({
  name: 'wsCarSun',
  type: 'float',
  inputs: [
    { name: 'c', type: 'vec3' },
    { name: 'turn', type: 'float' },
  ],
}) as unknown as (c: unknown, turn: unknown) => F;

/** The same in one sample, sharp: for what marches through the air. */
export const carSunSharp = Fn(([c]: [V3]) => {
  const p = c.mul(stretch.xyz).add(shift.xyz).toVar() as unknown as V3;
  const lit = float(1).toVar();
  If(inside(p), () => {
    lit.assign(
      depthAt(p.xy as unknown as V2)
        .lessThan(depthOf(p))
        .select(0, 1),
    );
  });
  return lit;
}).setLayout({
  name: 'wsCarSunSharp',
  type: 'float',
  inputs: [{ name: 'c', type: 'vec3' }],
}) as unknown as (c: unknown) => F;

/** Across and up in a light's map, to across and down. */
const flip = new Matrix4().set(1, 0, 0, 0, 0, -1, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1);

/** The stretch and shift from the map of `from` to that of `to`, two lights that look the same way (`w` is left alone). */
export function between(
  from: Matrix4,
  to: Matrix4,
  stretch: Vector4,
  shift: Vector4,
): void {
  const m = new Matrix4()
    .multiplyMatrices(flip, to)
    .multiply(new Matrix4().multiplyMatrices(flip, from).invert());
  const e = m.elements;
  stretch.set(e[0], e[5], e[10], stretch.w);
  shift.set(e[12], e[13], e[14], shift.w);
}

export class CarShadow {
  private readonly light = new DirectionalLight();
  private readonly scene = new Scene();
  private readonly centre = new Vector3();
  private readonly dir = new Vector3();
  private readonly look = new Vector3();
  private casters: Mesh[] = [];
  private root: Object3D | null = null;
  private out = false;

  constructor() {
    shadowCasterLayers(this.light.shadow.camera);
    this.scene.matrixWorldAutoUpdate = false;
  }

  /** The car is in the sun's map again. */
  off(): void {
    stretchAt.w = 0;
    if (!this.out) return;
    this.out = false;
    for (const m of this.casters) m.castShadow = true;
  }

  /** Before a picture is drawn: `root` (its box: `box`) into the map, out of the sun's. */
  draw(
    renderer: unknown,
    sun: DirectionalLight,
    root: Object3D,
    box: Box3,
  ): void {
    if (root !== this.root) {
      this.off();
      this.root = root;
      this.casters.length = 0;
      root.traverse((o) => {
        if ((o as Mesh).isMesh && o.castShadow) this.casters.push(o as Mesh);
      });
    }
    const r = renderer as WebGPURenderer;
    // (`updateMatrixWorld` for the children: the windows' shadows move along the sun in it)
    root.updateWorldMatrix(true, false);
    root.updateMatrixWorld();
    box.getCenter(this.centre);
    const half = box.min.distanceTo(this.centre) + 0.1;
    this.centre.applyMatrix4(root.matrixWorld);
    this.dir
      .setFromMatrixPosition(sun.matrixWorld)
      .sub(this.look.setFromMatrixPosition(sun.target.matrixWorld))
      .normalize();
    const { light } = this;
    light.target.position.copy(this.centre);
    light.position.copy(this.centre).addScaledVector(this.dir, AWAY);
    light.updateMatrixWorld();
    light.target.updateMatrixWorld();
    for (const l of [sun, light]) {
      const cam = l.shadow.camera;
      cam.coordinateSystem = r.coordinateSystem;
      if (l === light) {
        cam.left = cam.bottom = -half;
        cam.right = cam.top = half;
        cam.near = 0;
        cam.far = DEPTH;
      }
      cam.updateProjectionMatrix();
      l.shadow.updateMatrices(l);
    }
    between(sun.shadow.matrix, light.shadow.matrix, stretchAt, shiftAt);
    // (the sun's map is read nearer to the sun by its bias: here every place is where it is)
    shiftAt.z -= sun.shadow.bias * stretchAt.z;
    stretchAt.w = 1 / (2 * half);
    this.cast(r, light.shadow.camera);
    this.out = true;
    for (const m of this.casters) m.castShadow = false;
  }

  private cast(r: WebGPURenderer, camera: Camera): void {
    for (const m of this.casters) m.castShadow = true;
    const was = r.getRenderTarget();
    const clears = r.autoClear;
    r.setRenderObjectFunction(
      (object, scene, c, geometry, material, group, lights, clip, pass) => {
        if (!object.castShadow || material.userData.noShadow) return;
        r.renderObject(
          object,
          scene,
          c,
          geometry,
          shadowTwin(material) ?? material,
          group,
          lights,
          clip,
          pass,
        );
      },
    );
    r.setRenderTarget(target);
    r.autoClear = true;
    // (only held for the draw: it stays a child of the world)
    this.scene.children = [this.root!];
    compileNow(() => r.render(this.scene, camera));
    this.scene.children = [];
    r.autoClear = clears;
    r.setRenderObjectFunction(null);
    r.setRenderTarget(was);
  }

  dispose(): void {
    this.off();
    target.dispose();
  }
}
