import {
  Color,
  NoToneMapping,
  SRGBColorSpace,
  type Camera,
  type Fog,
  type DirectionalLight,
  type Material,
  type PMREMGenerator as WebGLPmrem,
  type Scene,
  type Texture,
  type ToneMapping,
  type WebGLRenderer,
  type WebGLRendererParameters,
} from 'three';
import {
  EnvironmentNode,
  NodeMaterial,
  PMREMGenerator,
  StandardNodeLibrary,
  WebGPURenderer,
  type NodeBuilder,
} from 'three/webgpu';
import {
  max,
  mix,
  positionView,
  renderGroup,
  smoothstep,
  sRGBTransferOETF,
  toneMapping,
  toneMappingExposure,
  uniform,
  vec4,
} from 'three/tsl';
import { alwaysFresh, hooked } from './hooks';
import { placeInstances } from './instancing';
import {
  compileNow,
  fineDerivatives,
  limits,
  packBuffers,
  steady,
  uploadRows,
} from './renderer';
import { freeWhenLeft } from './leaving';
import { gpuRecipe, RENDERER } from './switch';
import type { F, V3, V4 } from './types';

/**
 * The WebGPU backend of the games with three's own lighting (Hole Island, Kabooom; rally has its own on the same parts).
 * Each material tone maps, encodes and fogs its own colour, as in WebGL: edges and see-through layers mix as the eye sees
 * them, straight into the canvas, with no buffer of light in between.
 */

/** Builds the counterpart of a patched material (`gpuMaterial`): on top of three's own, or whole. */
export type Recipe =
  | { apply(node: NodeMaterial, src: Material, data: unknown): void }
  | { make(src: Material, data: unknown): NodeMaterial };
export type Recipes = Record<string, Recipe>;

/** Materials drawn as nothing because they have no counterpart, by name. */
export const unported = new Set<string>();

const setting = <T>(value: T) => uniform(value as never).setGroup(renderGroup);

/** The scene's `Fog`: WebGL lays it over the finished picture, in the fog colour as the screen shows it. */
const fog = {
  color: setting(new Color()) as unknown as V3 & { value: Color },
  near: setting(0) as unknown as F & { value: number },
  far: setting(1) as unknown as F & { value: number },
};

type Output = { getRenderTarget(): unknown; toneMapping: ToneMapping };
/** What a shader depends on besides its material: 0 = light for a render target, else the picture by this tone mapping. */
const outputKey = (r: Output): number =>
  r.getRenderTarget() ? 0 : 1 + r.toneMapping;

const done = new WeakSet<Material>();
/** A material whose colour is the picture already (`gl_FragColor` without three's output chunks). */
export const raw = <M extends Material>(node: M): M => {
  done.add(node);
  return node;
};

/** A picture behind the scene is shown as it is, like WebGL's (three hangs it on a material of its own). */
const isBackdrop = (node: NodeMaterial, b: NodeBuilder): boolean =>
  node.name === 'Background.material' &&
  ((b as unknown as { scene: Scene }).scene.background as Texture | null)
    ?.colorSpace === SRGBColorSpace;

/** `node`'s light turned into the picture. */
function finish(node: NodeMaterial): NodeMaterial {
  if (done.has(node)) return node;
  done.add(node);
  const h = node as unknown as {
    setupOutput(b: NodeBuilder, out: V4): V4;
    setupPremultipliedAlpha(b: NodeBuilder, out: V4): V4;
  };
  h.setupOutput = (b, out) => {
    const r = b.renderer as unknown as Output;
    const c = vec4(out).toVar();
    if (!r.getRenderTarget()) {
      let rgb = c.rgb as unknown as V3;
      if (
        node.toneMapped &&
        r.toneMapping !== NoToneMapping &&
        !isBackdrop(node, b)
      )
        rgb = (
          toneMapping(
            r.toneMapping,
            toneMappingExposure,
            rgb as never,
          ) as unknown as { rgb: V3 }
        ).rgb;
      rgb = sRGBTransferOETF(max(rgb, 0) as never) as unknown as V3;
      if ((b as unknown as { fogNode: unknown }).fogNode && node.fog)
        rgb = mix(
          rgb,
          fog.color,
          smoothstep(fog.near, fog.far, positionView.z.negate()),
        ) as unknown as V3;
      c.assign(vec4(rgb, c.a));
    }
    return node.premultipliedAlpha
      ? h.setupPremultipliedAlpha(b, c as unknown as V4)
      : (c as unknown as V4);
  };
  return node;
}

/** Values of the material's own (`uniformsOf`), which change while the object stands still. */
const hasOwn = (data: unknown): boolean =>
  !!(data as { uniforms?: unknown } | undefined)?.uniforms;

class PictureLibrary extends StandardNodeLibrary {
  constructor(private readonly recipes: Recipes) {
    super();
  }

  fromMaterial(src: Material): NodeMaterial {
    if ((src as { isNodeMaterial?: boolean }).isNodeMaterial)
      return finish(src as NodeMaterial);
    const named = gpuRecipe(src);
    const recipe = named && this.recipes[named.kind];
    if (recipe && 'make' in recipe) {
      const node = recipe.make(src, named.data);
      if (hasOwn(named.data)) alwaysFresh(node);
      node.name = src.name;
      return finish(node);
    }
    if ((src as { isShaderMaterial?: boolean }).isShaderMaterial) {
      unported.add(named?.kind ?? src.name);
      return nothing();
    }
    const node = (
      StandardNodeLibrary.prototype as unknown as {
        fromMaterial(m: Material): NodeMaterial;
      }
    ).fromMaterial.call(this, src);
    if (!node) return node;
    placeInstances(node);
    if ((src as { isMeshLambertMaterial?: boolean }).isMeshLambertMaterial)
      skyLit(node);
    if (recipe) {
      recipe.apply(node, src, named.data);
      if (hasOwn(named.data)) alwaysFresh(node);
    } else if (Object.prototype.hasOwnProperty.call(src, 'onBeforeCompile'))
      unported.add(named?.kind ?? src.name);
    return finish(node);
  }
}

/** Matte materials take the diffuse light of the scene's environment too, as in WebGL (three's own node leaves it out). */
function skyLit(node: NodeMaterial): void {
  const h = hooked(node);
  const own = h.setupEnvironment.bind(node);
  h.setupEnvironment = (b) => {
    const env = (b as unknown as { environmentNode: unknown }).environmentNode;
    return own(b) ?? (env ? new EnvironmentNode(env as never) : null);
  };
}

function nothing(): NodeMaterial {
  const m = raw(new NodeMaterial());
  m.vertexNode = vec4(2, 2, 2, 1);
  m.fragmentNode = vec4(0);
  m.depthWrite = false;
  m.transparent = true;
  return m;
}

let ids = 0;
const known = new WeakMap<object, number>();
const id = (o: object): number => {
  let n = known.get(o);
  if (n === undefined) known.set(o, (n = ++ids));
  return n;
};
function shaderKey(m: Material): string {
  const r = gpuRecipe(m);
  const data = r?.data as (object & { sameShader?: string }) | undefined;
  return [
    m.customProgramCacheKey(),
    m.toneMapped,
    r?.kind,
    data && (data.sameShader ?? id(data)),
    (m as { isShaderMaterial?: boolean }).isShaderMaterial && !data && id(m),
  ].join('|');
}

class PictureRenderer extends WebGPURenderer {
  private nested = false;
  /** Scenes whose lights have been told to keep their shadow maps. */
  private readonly kept = new WeakSet<Scene>();

  /**
   * `shadowMap.autoUpdate` / `needsUpdate` as `WebGLRenderer` has them: a game with a still sun asks for a new shadow map
   * when something breaks (here it is each light's own setting).
   */
  private stillShadows(scene: Scene): void {
    const map = this.shadowMap as unknown as {
      enabled: boolean;
      autoUpdate?: boolean;
      needsUpdate?: boolean;
    };
    if (!map.enabled || map.autoUpdate !== false) return;
    if (!map.needsUpdate && this.kept.has(scene)) return;
    let cast = false;
    scene.traverse((o) => {
      const { shadow } = o as DirectionalLight;
      if (!shadow || !o.castShadow) return;
      cast = true;
      shadow.autoUpdate = false;
      shadow.needsUpdate = true;
    });
    // (a scene without such a light leaves the request to the next)
    if (!cast) return;
    map.needsUpdate = false;
    this.kept.add(scene);
  }

  render(scene: Scene, camera: Camera): void {
    // three draws shadows and moves skinned models once per browser frame: here once per picture.
    if (!this.nested)
      (this as unknown as { _nodes: { nodeFrame: { frameId: number } } })._nodes
        .nodeFrame.frameId++;
    if (!this.nested) this.stillShadows(scene);
    const f = scene.fog as Fog | null;
    if (f?.isFog) {
      fog.color.value.copy(f.color).convertLinearToSRGB();
      fog.near.value = f.near;
      fog.far.value = f.far;
    }
    // A plain background is cleared to, past any shader: encoded as the picture is.
    const back = scene.background as Color | null;
    const plain = back?.isColor && !this.getRenderTarget() ? back : null;
    if (plain) scene.background = plain.clone().convertLinearToSRGB();
    const outer = this.nested;
    this.nested = true;
    try {
      super.render(scene, camera);
    } finally {
      this.nested = outer;
      if (plain) scene.background = plain;
    }
  }

  get needsFrameBufferTarget(): boolean {
    return false;
  }
}

/** A started renderer, typed as the `WebGLRenderer` the games know. */
export async function start(
  options: WebGLRendererParameters,
  recipes: Recipes,
): Promise<WebGLRenderer> {
  const r = new PictureRenderer({
    alpha: false,
    ...(options as object),
    forceWebGL: RENDERER === 'webgl2',
    requiredLimits: RENDERER === 'webgl2' ? {} : await limits(),
  });
  (r as unknown as { library: unknown }).library = new PictureLibrary(recipes);
  await r.init();
  freeWhenLeft(r);
  packBuffers(r);
  fineDerivatives(r);
  steady(r);
  uploadRows(r);
  const nodes = (
    r as unknown as {
      _nodes: {
        getCustomProgramCacheKey(m: Material, s: Scene): string;
        getCacheKey(...a: unknown[]): number;
      };
    }
  )._nodes;
  const plain = nodes.getCustomProgramCacheKey.bind(nodes);
  nodes.getCustomProgramCacheKey = (m, s) =>
    m === s.overrideMaterial ? plain(m, s) : `${outputKey(r)}|${shaderKey(m)}`;
  const scenes = nodes.getCacheKey.bind(nodes);
  nodes.getCacheKey = (...a) =>
    scenes(...a) ^ Math.imul(outputKey(r), 0x9e3779);
  return r as unknown as WebGLRenderer;
}

export { compileNow };
export const newPmrem = (renderer: WebGLRenderer): WebGLPmrem =>
  new PMREMGenerator(renderer as never) as unknown as WebGLPmrem;

if (import.meta.env.DEV)
  (globalThis as { __gpuUnported?: unknown }).__gpuUnported = unported;
