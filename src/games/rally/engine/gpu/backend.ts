import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  AmbientLight,
  Color,
  DirectionalLight,
  SpotLight,
  DoubleSide,
  HemisphereLight,
  NeutralToneMapping,
  type Camera,
  type FogExp2,
  type InstancedMesh,
  type Material,
  type Scene,
  type WebGLCubeRenderTarget,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import {
  CubeRenderTarget,
  NodeMaterial,
  PMREMGenerator,
  WebGPURenderer,
  type Node,
} from 'three/webgpu';
import {
  acesFilmicToneMapping,
  agxToneMapping,
  Discard,
  dot,
  floor,
  Fn,
  fract,
  If,
  max,
  min,
  neutralToneMapping,
  pow,
  positionWorld,
  screenUV,
  sin,
  smoothstep,
  vec3,
  vec4,
} from 'three/tsl';
import { gradeUniforms } from '../grade';
import { SkyProbe } from '../sky-probe';
import { worldUniforms } from '../world-shading';
import {
  RallyAmbientLightNode,
  RallyHemisphereLightNode,
  RallySunLightNode,
  SkyProbeNode,
} from './lights';
import { RallyNodeLibrary, unported } from './materials';
import { RallySpotLightNode } from './cars';
import { GpuGrass } from './grass';
import { GpuParticles } from './particles';
import { packAttributes, placeInstances } from './instancing';
import { Unchanged } from './unchanged';
import { renderDepth, shadowTwin, twinKey, twinOf } from './depth';
import { GroundOcclusion } from './ground-ao';
import { isScreen, outputKey } from './output';
import { GpuDepthOfField, GpuPostFx } from './post';
import { gpuRecipe, RENDERER } from './switch';
import {
  fogScene,
  syncWorldTextures,
  uniformOf,
  type F,
  type V3,
} from './world';

/**
 * The WebGPU renderer (`?renderer=webgpu`, engine/gpu/switch.ts): three's `WebGPURenderer` with the game's materials,
 * lights, fog and colour grade. It is typed as the `WebGLRenderer` the rest of the game knows; what it has no counterpart
 * for (the GL context, `capabilities`, `extensions`) is behind `isGpu` / `glOf`.
 */

DirectionalLight.registerNode(RallySunLightNode as never);
HemisphereLight.registerNode(RallyHemisphereLightNode as never);
AmbientLight.registerNode(RallyAmbientLightNode as never);
SpotLight.registerNode(RallySpotLightNode as never);
(SkyProbe as unknown as { registerNode(c: unknown): void }).registerNode(
  SkyProbeNode,
);

type Tone = (color: V3, exposure: F) => V3;

/** `rallyGrade` (engine/grade.ts) round a tone mapping function. */
function graded(tone: Tone): Tone {
  const on = uniformOf(gradeUniforms.rgGrade, 'vec4');
  const balance = uniformOf(gradeUniforms.rgBalance, 'vec3');
  const shadow = uniformOf(gradeUniforms.rgShadow, 'vec3');
  const highlight = uniformOf(gradeUniforms.rgHighlight, 'vec3');
  const vignette = uniformOf(gradeUniforms.rgVignette, 'vec3');
  return Fn(([color, exposure]: [V3, F]) => {
    const c = vec3(tone(color, exposure)).toVar();
    If(on.x.greaterThan(0.5), () => {
      const p = pow(max(c.mul(balance), 0), vec3(1 / 2.2)).toVar();
      p.assign(p.sub(0.46).mul(on.y).add(0.46));
      const l = dot(p, vec3(0.2126, 0.7152, 0.0722)).toVar();
      const sat = max(max(p.r, p.g), p.b)
        .sub(min(min(p.r, p.g), p.b))
        .clamp(0, 1);
      p.assign(
        vec3(l).add(p.sub(l).mul(on.z.mul(sat.oneMinus().mul(on.w).add(1)))),
      );
      const lt = l.clamp(0, 1);
      p.addAssign(
        shadow
          .mul(smoothstep(0, 0.55, lt).oneMinus())
          .add(highlight.mul(smoothstep(0.45, 1, lt))),
      );
      const uv = screenUV.sub(0.5);
      p.mulAssign(
        vignette.x.mul(smoothstep(0.2, 1, dot(uv, uv).mul(2))).oneMinus(),
      );
      c.assign(pow(max(p, 0), vec3(2.2)));
    });
    return c;
  }) as unknown as Tone;
}

/** The scene's fog and the fog layer, for `applyHaze` and `applyFog`. */
function syncFog(scene: Scene): void {
  const fog = scene.fog as FogExp2 | null;
  fogScene.density.value = fog?.density ?? 0;
  if (fog) fogScene.color.value.copy(fog.color);
  fogScene.layer.value.copy(worldUniforms.wsFogLayerColor.value);
}

// --- the renderer ---------------------------------------------------------------------------

let ids = 0;
const idOf = new WeakMap<object, number>();
const id = (o: object): number => {
  let n = idOf.get(o);
  if (n === undefined) idOf.set(o, (n = ++ids));
  return n;
};
/** What a material's shader depends on besides its properties: its defines and its recipe. */
function shaderKey(m: Material): string {
  const cast = twinOf(m);
  if (cast) return twinKey(cast, shaderKey);
  const r = gpuRecipe(m);
  const own = (m as Material & { gpuKey?: string }).gpuKey ?? '';
  return `${m.customProgramCacheKey()}|${JSON.stringify(m.defines ?? null)}|${
    r
      ? [r, ...(r.more ?? [])]
          .map(
            (x) =>
              x.kind +
              (x.data
                ? ((x.data as { sameShader?: string }).sameShader ??
                  id(x.data as object))
                : ''),
          )
          .join() + (r.variants ? ' variants' : '')
      : ''
  }|${m.type === 'ShaderMaterial' ? id(m) : ''}|${m.userData.carEnv ? 'car' : ''}|${own}`;
}

class RallyRenderer extends WebGPURenderer {
  private nested = 0;
  /** Set once the renderer has started (`prepare`). */
  unchanged: Unchanged | null = null;

  render(scene: Scene, camera: Camera): void {
    // three moves skinned models once per browser frame: here once per picture, however many a browser frame draws.
    if (!this.nested) {
      const { nodeFrame } = (
        this as unknown as { _nodes: { nodeFrame: { frameId: number } } }
      )._nodes;
      nodeFrame.frameId++;
    }
    this.nested++;
    try {
      this.draw(scene, camera);
    } finally {
      this.nested--;
    }
  }

  private draw(scene: Scene, camera: Camera): void {
    syncWorldTextures();
    // (a depth pass inside the frame's render leaves the frame's fog as it is)
    if (scene.fog && !scene.overrideMaterial && !this.getRenderObjectFunction())
      syncFog(scene);
    // A plain background is cleared to, past any shader: encoded as the picture is.
    const back = scene.background as Color | null;
    const plain = back?.isColor && isScreen(this) ? back : null;
    if (plain) scene.background = plain.clone().convertLinearToSRGB();
    try {
      super.render(scene, camera);
    } finally {
      if (plain) scene.background = plain;
    }
  }

  /** The materials make the picture (output.ts): no buffer of light in between. */
  get needsFrameBufferTarget(): boolean {
    return false;
  }

  renderObject(...args: Parameters<WebGPURenderer['renderObject']>): void {
    const [, scene, , , material] = args;
    const over = scene.overrideMaterial as
      (Material & { isShadowPassMaterial?: boolean }) | null;
    if (over?.isShadowPassMaterial && material.allowOverride)
      args[4] = shadowTwin(material) ?? material;
    if (this.unchanged?.draw(args)) return;
    super.renderObject(...args);
  }
}

/** More textures and buffers a shader than WebGPU promises everywhere, where the graphics card has them. */
async function limits(): Promise<Record<string, number>> {
  const gpu = (navigator as { gpu?: GPU }).gpu;
  const has = (await gpu?.requestAdapter())?.limits as unknown as
    Record<string, number> | undefined;
  const want = {
    maxTextureArrayLayers: 2048,
    maxVertexAttributes: 30,
    maxSampledTexturesPerShaderStage: 32,
    maxStorageBuffersPerShaderStage: 10,
    maxStorageBufferBindingSize: 1 << 30,
    maxBufferSize: 1 << 30,
  };
  return Object.fromEntries(
    Object.entries(want)
      .filter(([k]) => has && k in has)
      .map(([k, v]) => [k, Math.min(v, has![k])]),
  );
}

let spare: { r: RallyRenderer; antialias: boolean } | null = null;

function make(
  antialias: boolean,
  requiredLimits: Record<string, number>,
): RallyRenderer {
  const r = new RallyRenderer({
    antialias,
    powerPreference: 'high-performance',
    forceWebGL: RENDERER === 'webgl2',
    trackTimestamp: false,
    requiredLimits,
  });
  const lib = new RallyNodeLibrary();
  const tones = (lib as unknown as { toneMappingNodes: Map<number, Tone> })
    .toneMappingNodes;
  for (const [k, f] of [
    [ACESFilmicToneMapping, acesFilmicToneMapping],
    [AgXToneMapping, agxToneMapping],
    [NeutralToneMapping, neutralToneMapping],
  ] as const)
    tones.set(k, graded(f as unknown as Tone));
  (r as unknown as { library: unknown }).library = lib;
  return r;
}

/** Derivatives a pixel, as WebGL has them: WebGPU's own are one value for each 2 x 2 pixels, and relief shows them as blocks. */
function fineDerivatives(r: RallyRenderer): void {
  if (!canCompute(r)) return;
  const backend = r.backend as unknown as {
    createNodeBuilder(...a: unknown[]): {
      getMethod(method: string, output?: string | null): string;
    };
  };
  const create = backend.createNodeBuilder.bind(backend);
  backend.createNodeBuilder = (...args) => {
    const b = create(...args);
    const own = b.getMethod.bind(b);
    b.getMethod = (method, output) =>
      method === 'dFdx'
        ? 'dpdxFine'
        : method === 'dFdy'
          ? '- dpdyFine'
          : own(method, output);
    return b;
  };
}

/** Hooks `packAttributes` into every mesh the renderer draws. */
function packBuffers(r: RallyRenderer): void {
  const { _objects: objects, _attributes: buffers } = r as unknown as {
    _objects: { createRenderObject(...a: unknown[]): object };
    _attributes: { delete(a: unknown): void };
  };
  const create = objects.createRenderObject.bind(objects);
  type Drawn = Parameters<typeof packAttributes>[0] & {
    getAttributes(): unknown;
  };
  objects.createRenderObject = (...args) => {
    const o = create(...args) as Drawn;
    const own = o.getAttributes.bind(o);
    o.getAttributes = () => {
      if (o.attributes) return o.attributes;
      own();
      packAttributes(o, (b) => buffers.delete(b));
      return o.attributes;
    };
    return o;
  };
}

let driving = false;
/** On the road a shader the loading missed compiles in the background; its object joins some frames later. */
export function compileInBackground(on: boolean): void {
  driving = on;
}

/** Habits of three's that make a drive stutter, undone. */
function steady(r: RallyRenderer): void {
  const { _pipelines, _nodes, _attributes } = r as unknown as {
    _pipelines: {
      _releasePipeline(p: unknown): void;
      _releaseProgram(p: unknown): void;
    };
    _nodes: { nodeBuilderCache: { delete(k: unknown): boolean } };
    _attributes: {
      get(a: unknown): { version?: number };
      update(a: { version: number; usage: number }, type: number): void;
    };
  };
  // A shader is freed with the last object drawing it, so what the loading warmed up (one-instance stand-ins) compiled
  // again on the road: kept, there is a bounded number of them.
  _pipelines._releasePipeline = _pipelines._releaseProgram = () => {};
  _nodes.nodeBuilderCache.delete = () => false;
  const { backend } = r as unknown as {
    backend: {
      createRenderPipeline(o: { object: object }, wait: unknown): void;
    };
  };
  const build = backend.createRenderPipeline.bind(backend);
  backend.createRenderPipeline = (o, wait) =>
    build(o, wait ?? (driving && !('isQuadMesh' in o.object) ? [] : null));
  // Every buffer marked as changing is uploaded each frame, changed or not: only when its version says so.
  const update = _attributes.update.bind(_attributes);
  _attributes.update = (a, type) => {
    const had = _attributes.get(a).version;
    if (had === undefined || had < a.version) update(a, type);
  };
}

/** Makes and starts the page's next renderer (`createRenderer` is synchronous, a WebGPU device is not). */
export async function prepare(antialias: boolean): Promise<void> {
  if (spare?.antialias === antialias) return;
  const r = make(antialias, RENDERER === 'webgl2' ? {} : await limits());
  await r.init();
  packBuffers(r);
  fineDerivatives(r);
  steady(r);
  r.unchanged = new Unchanged(r);
  const nodes = (
    r as unknown as {
      _nodes: {
        getCustomProgramCacheKey(m: Material, s: Scene): string;
        getCacheKey(...a: unknown[]): number;
      };
    }
  )._nodes;
  const keys = new WeakMap<Material, { v: number; key: string }>();
  const plain = nodes.getCustomProgramCacheKey.bind(nodes);
  nodes.getCustomProgramCacheKey = (m, s) => {
    if (m === s.overrideMaterial) return plain(m, s);
    return outputKey(r) + own(m);
  };
  const scenes = nodes.getCacheKey.bind(nodes);
  nodes.getCacheKey = (...a) =>
    scenes(...a) ^ Math.imul(outputKey(r), 0x9e3779);
  const own = (m: Material): string => {
    const was = keys.get(m);
    if (was?.v === m.version) return was.key;
    const key = shaderKey(m);
    keys.set(m, { v: m.version, key });
    return key;
  };
  spare = { r, antialias };
}

/** The renderer `prepare` started. */
export function newRenderer(antialias: boolean): WebGLRenderer {
  const r = spare?.antialias === antialias ? spare.r : null;
  spare = null;
  if (!r) throw new Error('webgpu: call prepareRenderer before createRenderer');
  return r as unknown as WebGLRenderer;
}

export function newCube(size: number, options?: object): WebGLCubeRenderTarget {
  return new CubeRenderTarget(
    size,
    options,
  ) as unknown as WebGLCubeRenderTarget;
}

let casting: NodeMaterial | null = null;
let crowns: NodeMaterial | null = null;
/** One light's shadow map of the objects on `layer`, now (world/far-shadow.ts). */
export function renderShadow(
  renderer: WebGLRenderer,
  light: DirectionalLight,
  target: WebGLRenderTarget,
  scene: Scene,
  layer: number,
): void {
  const r = renderer as unknown as RallyRenderer;
  if (!casting) {
    casting = new NodeMaterial();
    casting.fragmentNode = vec4(0);
    casting.side = DoubleSide;
    casting.fog = false;
    crowns = new NodeMaterial();
    crowns.fog = false;
    placeInstances(crowns);
    // A crown lets some light through: a share of its texels, by place (`CROWN_DENSITY`).
    crowns.fragmentNode = Fn(() => {
      const p = floor(positionWorld.mul(1.5)).toVar();
      const h = fract(
        sin(dot(p, vec3(12.9898, 78.233, 37.719))).mul(43758.5453),
      );
      Discard(h.greaterThan(0.82));
      return vec4(0);
    })();
  }
  const cam = light.shadow.camera;
  cam.coordinateSystem = r.coordinateSystem;
  cam.updateProjectionMatrix();
  light.shadow.updateMatrices(light);
  const mask = cam.layers.mask;
  cam.layers.set(layer);
  const was = r.getRenderTarget();
  const { background, environment, fog } = scene;
  scene.background = scene.environment = scene.fog = null;
  r.setRenderObjectFunction(
    (object, s, c, geometry, material, group, lights, clip, pass) => {
      if (!object.castShadow) return;
      const m =
        (object as InstancedMesh).isInstancedMesh &&
        object.name === 'far shadow crowns'
          ? crowns!
          : casting!;
      void material;
      r.renderObject(object, s, c, geometry, m, group, lights, clip, pass);
    },
  );
  r.setRenderTarget(target as never);
  // (drawn once and kept: nothing may be missing because its shader is still compiling)
  const later = driving;
  driving = false;
  r.render(scene, cam);
  driving = later;
  r.setRenderObjectFunction(null);
  r.setRenderTarget(was);
  Object.assign(scene, { background, environment, fog });
  cam.layers.mask = mask;
}

export function newPmrem(renderer: WebGLRenderer): PMREMGenerator {
  return new PMREMGenerator(renderer as never);
}

if (import.meta.env.DEV)
  (globalThis as { __gpuUnported?: unknown }).__gpuUnported = unported;
/** Until the graphics card is through with everything handed to it: the driver finishes a shader when it is first drawn. */
export async function settled(renderer: unknown): Promise<void> {
  if (!canCompute(renderer)) return;
  const { device } = (
    renderer as {
      backend: {
        device: { queue: { onSubmittedWorkDone(): Promise<unknown> } };
      };
    }
  ).backend;
  await device.queue.onSubmittedWorkDone();
}

/** Compute passes and indirect draws (not on the WebGL 2 fallback). */
export const canCompute = (renderer: unknown): boolean =>
  !!(renderer as { backend?: { isWebGPUBackend?: boolean } }).backend
    ?.isWebGPUBackend;

export const gpuGrass = (
  ...args: ConstructorParameters<typeof GpuGrass>
): GpuGrass => new GpuGrass(...args);

export type AnyNode = Node;

export { renderDepth };
/** The ground occlusion's own passes (engine/ground-ao.ts). */
export const groundOcclusion = (
  ...a: ConstructorParameters<typeof GroundOcclusion>
) => new GroundOcclusion(...a);

/** The High quality post effects (engine/post-fx.ts `createPostFx`). At night their fog is laid in the scene's light. */
export const postFx = (
  ...a: ConstructorParameters<typeof GpuPostFx>
): GpuPostFx => new GpuPostFx(...a);

/** Dust and spray (game/dust.ts `createParticles`). */
export const particles = (
  ...a: ConstructorParameters<typeof GpuParticles>
): GpuParticles => new GpuParticles(...a);

export const depthOfField = (
  ...a: ConstructorParameters<typeof GpuDepthOfField>
): GpuDepthOfField => new GpuDepthOfField(...a);
