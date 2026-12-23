import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  AmbientLight,
  Color,
  DirectionalLight,
  SpotLight,
  DoubleSide,
  HemisphereLight,
  Matrix3,
  NeutralToneMapping,
  Vector3,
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
import { gradeColor, gradeUniforms, type ResolvedGrade } from '../grade';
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
import { packAttributes } from './instancing';
import { Unchanged } from './unchanged';
import { renderDepth, shadowTwin, twinKey, twinOf } from './depth';
import { GroundOcclusion } from './ground-ao';
import { GpuDepthOfField, GpuPostFx, LINEAR_FOG } from './post';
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

// --- display colours in scene light ---------------------------------------------------------

const ACES_IN = new Matrix3().set(
  0.59719,
  0.35458,
  0.04823,
  0.076,
  0.90834,
  0.01566,
  0.0284,
  0.13383,
  0.83777,
);
const ACES_OUT = new Matrix3().set(
  1.60475,
  -0.53108,
  -0.07367,
  -0.10208,
  1.10813,
  -0.00605,
  -0.00327,
  -0.07276,
  1.07602,
);
const TO_2020 = new Matrix3().set(
  0.6274,
  0.3293,
  0.0433,
  0.0691,
  0.9195,
  0.0113,
  0.0164,
  0.088,
  0.8956,
);
const FROM_2020 = new Matrix3().set(
  1.6605,
  -0.5876,
  -0.0728,
  -0.1246,
  1.1329,
  -0.0083,
  -0.0182,
  -0.1006,
  1.1187,
);
const AGX_IN = new Matrix3().set(
  0.856627153315983,
  0.0951212405381588,
  0.0482516061458583,
  0.137318972929847,
  0.761241990602591,
  0.101439036467562,
  0.11189821299995,
  0.0767994186031903,
  0.811302368396859,
);
const AGX_OUT = new Matrix3().set(
  1.1271005818144368,
  -0.11060664309660323,
  -0.016493938717834573,
  -0.1413297634984383,
  1.157823702216272,
  -0.016493938717834257,
  -0.14132976349843826,
  -0.11060664309660294,
  1.2519364065950405,
);

/** Scene light -> what the screen shows of it (linear), before the grade. */
function shown(v: Vector3, tone: number, exposure: number): Vector3 {
  v.multiplyScalar(exposure);
  const each = (f: (x: number) => number) => v.set(f(v.x), f(v.y), f(v.z));
  if (tone === ACESFilmicToneMapping) {
    v.divideScalar(0.6).applyMatrix3(ACES_IN);
    each(
      (x) =>
        (x * (x + 0.0245786) - 0.000090537) /
        (x * (0.983729 * x + 0.432951) + 0.238081),
    );
    v.applyMatrix3(ACES_OUT);
  } else if (tone === AgXToneMapping) {
    v.applyMatrix3(TO_2020).applyMatrix3(AGX_IN);
    each((x) => {
      const l = (Math.log2(Math.max(x, 1e-10)) + 12.47393) / 16.5;
      const t = Math.min(1, Math.max(0, l));
      const t2 = t * t;
      const t4 = t2 * t2;
      return (
        15.5 * t4 * t2 -
        40.14 * t4 * t +
        31.96 * t4 -
        6.868 * t2 * t +
        0.4298 * t2 +
        0.1191 * t -
        0.00232
      );
    });
    v.applyMatrix3(AGX_OUT);
    each((x) => Math.max(0, x) ** 2.2);
    v.applyMatrix3(FROM_2020);
  }
  return each((x) => Math.min(1, Math.max(0, x)));
}

const probe = new Vector3();
/** The light that shows as `c` once it is tone mapped and graded (a few steps towards it, channel by channel). */
function lightFor(
  c: Color,
  tone: number,
  exposure: number,
  grade: ResolvedGrade,
  out: Color,
): void {
  const goal = [c.r, c.g, c.b].map((x) => Math.min(0.96, Math.max(0, x)));
  const v = goal.map((x) => Math.max(1e-5, x / Math.max(1e-3, exposure)));
  for (let i = 0; i < 24; i++) {
    shown(probe.set(v[0], v[1], v[2]), tone, exposure);
    const s = gradeColor([probe.x, probe.y, probe.z], grade);
    for (let k = 0; k < 3; k++) {
      const r = (goal[k] + 1e-5) / (Math.max(0, s[k]) + 1e-5);
      v[k] = Math.min(1e3, v[k] * Math.min(4, Math.max(0.25, r)) ** 0.8);
    }
  }
  out.setRGB(v[0], v[1], v[2]);
}

let fogKey = '';
/** The scene's fog and the fog layer, their display colours as the light that shows them (`applyFog`). */
function syncFog(scene: Scene, renderer: WebGPURenderer): void {
  const fog = scene.fog as FogExp2 | null;
  fogScene.density.value = fog?.density ?? 0;
  const layer = worldUniforms.wsFogLayerColor.value;
  const g = gradeUniforms;
  const c = fog?.color;
  if (c) fogScene.plain.value.copy(c);
  // Night with post effects: they tone map after the fog, so it stays the light it is (post-fx.ts `display`).
  const plain = renderer.getRenderTarget()?.texture?.name === LINEAR_FOG;
  const key = [
    plain,
    c?.r,
    c?.g,
    c?.b,
    layer.r,
    layer.g,
    layer.b,
    renderer.toneMapping,
    renderer.toneMappingExposure.toFixed(4),
    ...g.rgGrade.value.toArray(),
    ...g.rgBalance.value.toArray(),
  ].join();
  if (key === fogKey) return;
  fogKey = key;
  const grade: ResolvedGrade = {
    on: g.rgGrade.value.x > 0.5,
    contrast: g.rgGrade.value.y,
    saturation: g.rgGrade.value.z,
    vibrance: g.rgGrade.value.w,
    balance: g.rgBalance.value.toArray(),
    shadow: g.rgShadow.value.toArray(),
    highlight: g.rgHighlight.value.toArray(),
    vignette: 0,
  };
  const to = (from: Color, u: { value: unknown }) => {
    if (plain) (u.value as Color).copy(from);
    else
      lightFor(
        from,
        renderer.toneMapping,
        renderer.toneMappingExposure,
        grade,
        u.value as Color,
      );
  };
  if (c) to(c, fogScene.color);
  to(layer, fogScene.layer);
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
      syncFog(scene, this);
    super.render(scene, camera);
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
      _nodes: { getCustomProgramCacheKey(m: Material, s: Scene): string };
    }
  )._nodes;
  const keys = new WeakMap<Material, { v: number; key: string }>();
  const plain = nodes.getCustomProgramCacheKey.bind(nodes);
  nodes.getCustomProgramCacheKey = (m, s) => {
    if (m === s.overrideMaterial) return plain(m, s);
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
  r.render(scene, cam);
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
