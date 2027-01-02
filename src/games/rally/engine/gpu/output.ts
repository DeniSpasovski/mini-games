import {
  MultiplyBlending,
  NoToneMapping,
  type Material,
  type ToneMapping,
} from 'three';
import type { NodeBuilder, NodeMaterial, WebGPURenderer } from 'three/webgpu';
import {
  max,
  positionView,
  positionWorld,
  sRGBTransferOETF,
  toneMapping,
  toneMappingExposure,
  vec4,
} from 'three/tsl';
import {
  applyFog,
  applyFogLayer,
  applyHaze,
  applyPlants,
  applyTreeLook,
  type F,
  type V3,
  type V4,
} from './world';

/**
 * How a material's light becomes the picture. three's `WebGPURenderer` draws the scene's light into a buffer and tone
 * maps that at the end; edges are then averaged as light, where one sample of bright sky outweighs the rest of the
 * pixel (wires and grass tips break up), and see-through layers mix as light too. Here each material tone maps, encodes
 * and fogs its own colour, as in WebGL: edges and layers mix as the eye sees them, straight into the canvas.
 */

/** Name of a target that holds the picture as the canvas does; any other target gets the scene's light. */
export const SCREEN = 'screen';
/**
 * Name of a target that takes the scene's light with its haze, for the effects to tone map (post.ts): by day with `?raw=1`,
 * and whenever the lamps are on (dusk and rain have the day's haze; at night its weight is 0).
 */
export const LIGHT = 'light';
type Target = { texture?: { name?: string } | null } | null;
export const isScreen = (r: { getRenderTarget(): unknown }): boolean => {
  const t = r.getRenderTarget() as Target;
  return !t || t.texture?.name === SCREEN;
};
const isLight = (r: { getRenderTarget(): unknown }): boolean =>
  (r.getRenderTarget() as Target)?.texture?.name === LIGHT;
interface Inner {
  _renderContexts: {
    get(target: Target, ...a: unknown[]): { buildKey: string };
  };
  backend: {
    utils: {
      getPreferredCanvasFormat(): string;
      getCurrentColorSpace(c: { textures: { name?: string }[] | null }): string;
    };
  };
  outputColorSpace: string;
}
/**
 * Lets a `SCREEN` target draw with the canvas's shaders and pipelines. three makes new ones for a target of another
 * kind, and the picture goes there the moment an effect or a lower render scale starts: a freeze of seconds on the road.
 */
export function shareScreen(renderer: WebGPURenderer): void {
  const r = renderer as unknown as Inner;
  const contexts = r._renderContexts;
  const get = contexts.get.bind(contexts);
  contexts.get = (target, ...a) => {
    const c = get(target, ...a);
    if (target?.texture?.name === SCREEN)
      c.buildKey = c.buildKey.replace(/^[^-]*/, 'default');
    return c;
  };
  const { utils } = r.backend;
  const space = utils.getCurrentColorSpace.bind(utils);
  utils.getCurrentColorSpace = (c) =>
    c.textures?.[0]?.name === SCREEN ? r.outputColorSpace : space(c);
}
/** The canvas's pixel format, for a `SCREEN` target. */
export function screenFormat(renderer: unknown): string {
  return (renderer as Inner).backend.utils.getPreferredCanvasFormat();
}

/** What a shader depends on besides its material: 0 = the scene's light (-1: with its haze), else the picture by this tone mapping. */
export const outputKey = (r: WebGPURenderer): number =>
  isScreen(r) ? 1 + r.toneMapping : isLight(r) ? -1 : 0;

const shown = (c: V3, tone: ToneMapping): V3 =>
  sRGBTransferOETF(
    max(
      tone === NoToneMapping
        ? c
        : (
            toneMapping(tone, toneMappingExposure, c as never) as unknown as {
              rgb: V3;
            }
          ).rgb,
      0,
    ) as never,
  ) as unknown as V3;

export interface Fogged {
  additive: boolean;
  /** Where the surface is, if not where the material's own position says. */
  at?: V3;
  depth?: F;
  /** Dust: its fog is laid before the tone mapping. */
  first?: boolean;
  /** A plant, or land that can be green: colour comes off it (`applyPlants`). A tree's leaves: `applyTreeLook`. */
  plant?: 'leaf' | 'land' | 'tree';
  /** A tree's picture: 1 leaf .. 0 bark. */
  leaf?: F;
}

const done = new WeakSet<Material>();
/** A material whose colour is not the scene's light (a full-screen pass, a glare made as screen brightness). */
export const raw = <M extends Material>(node: M): M => {
  done.add(node);
  return node;
};

/** `node`'s colour turned into the picture, fogged as `fog` says (none: never fogged). */
export function finish(node: NodeMaterial, fog?: Fogged): void {
  if (done.has(node)) return;
  done.add(node);
  const h = node as unknown as {
    setupOutput(b: NodeBuilder, out: V4): V4;
    setupPremultipliedAlpha(b: NodeBuilder, out: V4): V4;
  };
  h.setupOutput = (b, out) => {
    const r = b.renderer as unknown as WebGPURenderer;
    const screen = isScreen(r);
    const c = vec4(out).toVar();
    const set = (v: V3) => c.assign(vec4(v, c.a));
    const rgb = () => c.rgb as unknown as V3;
    // A filter (a lamp's red cover) multiplies the finished picture behind it: neither tone mapped nor fogged, as in WebGL.
    if (node.blending === MultiplyBlending) {
      if (screen) set(shown(rgb(), NoToneMapping));
      return h.setupPremultipliedAlpha(b, c as unknown as V4);
    }
    const on =
      fog && ((b as unknown as { fogNode: unknown }).fogNode || fog.first);
    const at = fog?.at ?? (positionWorld as unknown as V3);
    const depth = fog?.depth ?? (positionView.z.negate() as unknown as F);
    const lay = () => {
      if (on) set(applyFog(rgb(), at, depth, fog.additive));
    };
    if (fog?.first) lay();
    // (all in the scene's light and on every target: with the lamps lit by day, rain or dusk, the effects tone map later)
    if (fog?.plant === 'tree') set(applyTreeLook(rgb(), !screen, fog.leaf));
    else if (fog?.plant) set(applyPlants(rgb(), fog.plant === 'land'));
    if (on) {
      set(applyHaze(rgb(), at, depth, fog.additive));
      set(applyFogLayer(rgb(), at, fog.additive));
    }
    if (screen) set(shown(rgb(), r.toneMapping));
    if (!fog?.first) lay();
    return node.premultipliedAlpha
      ? h.setupPremultipliedAlpha(b, c as unknown as V4)
      : (c as unknown as V4);
  };
}
