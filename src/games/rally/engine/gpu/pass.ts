import {
  NoBlending,
  Scene,
  type Blending,
  type Matrix4,
  type RenderTarget,
  type Vector2,
  type Vector3,
} from 'three';
import {
  NodeMaterial,
  QuadMesh,
  type Node,
  type WebGPURenderer,
} from 'three/webgpu';
import { renderGroup, uniform, vec4 } from 'three/tsl';
import { raw } from './output';

type Own<N extends string, T> = Node<N> & { value: T };
/** A pass's setting, read again at every render. */
export function own(value: number): Own<'float', number>;
export function own(value: Vector2): Own<'vec2', Vector2>;
export function own(value: Vector3): Own<'vec3', Vector3>;
export function own(value: Matrix4): Own<'mat4', Matrix4>;
export function own(value: unknown): unknown {
  return uniform(value as never).setGroup(renderGroup);
}

/** A full-screen pass: `fragment` for every pixel of the target it renders into. */
export class ScreenPass {
  readonly material = raw(new NodeMaterial());
  private readonly quad = new QuadMesh(this.material);
  private scene?: Scene;

  constructor(
    name: string,
    fragment: unknown,
    blending: Blending = NoBlending,
  ) {
    const m = this.material;
    m.name = name;
    m.fragmentNode = vec4(fragment as never);
    m.depthTest = m.depthWrite = false;
    m.fog = false;
    m.blending = blending;
    m.transparent = blending !== NoBlending;
    this.quad.name = name;
  }

  /** Into `target` (null: the canvas), left as the current one. */
  render(renderer: unknown, target: RenderTarget | null): void {
    const r = renderer as WebGPURenderer;
    r.setRenderTarget(target);
    this.quad.render(r);
  }

  /**
   * Onto the canvas, for a page that then draws more on top. A quad drawn alone goes past the canvas's own samples, and
   * the next draw would bring back what they last held.
   */
  renderUnder(renderer: unknown): void {
    const r = renderer as WebGPURenderer;
    this.quad.frustumCulled = false;
    this.scene ??= new Scene().add(this.quad);
    r.setRenderTarget(null);
    r.render(this.scene, this.quad.camera);
  }

  dispose(): void {
    this.material.dispose();
  }
}
