import type {
  EnvironmentNode,
  LightingModel,
  NodeBuilder,
  NodeMaterial,
} from 'three/webgpu';
import {
  dot,
  float,
  Fn,
  fract,
  int,
  materialReference,
  screenCoordinate,
  vec2,
} from 'three/tsl';

/** Everything of a node material the recipes and the world shading hook into. */
export interface Hooked {
  lights: boolean;
  fog: boolean;
  defines?: Record<string, unknown>;
  setupPosition(b: NodeBuilder): unknown;
  setupDiffuseColor(b: NodeBuilder): void;
  setupVariants(b: NodeBuilder): void;
  setupNormal(b: NodeBuilder): unknown;
  setupLightingModel(b: NodeBuilder): LightingModel | null;
  setupEnvironment(b: NodeBuilder): EnvironmentNode | null;
  setupFog(b: NodeBuilder, out: unknown): unknown;
}
export const hooked = (m: NodeMaterial): Hooked => m as unknown as Hooked;

/** `f` after the material's own step. */
export function after<
  K extends 'setupPosition' | 'setupDiffuseColor' | 'setupVariants',
>(node: NodeMaterial, step: K, f: (b: NodeBuilder) => void): void {
  const h = hooked(node);
  const own = (h[step] as (b: NodeBuilder) => unknown).bind(node);
  (h as unknown as Record<string, unknown>)[step] = (b: NodeBuilder) => {
    const r = own(b);
    f(b);
    return r;
  };
}

/** Uploads the object's uniforms at every draw (three does when the object itself changed). */
export function alwaysFresh(node: NodeMaterial): void {
  const h = node as unknown as {
    setupObserver(b: unknown): { hasNode: boolean };
  };
  const own = h.setupObserver.bind(node);
  h.setupObserver = (b) => Object.assign(own(b), { hasNode: true });
}

/** The material's colour alone: its recipe lays the picture itself (three reads `map` off the source material). */
export function plainColour(node: NodeMaterial): void {
  (node as unknown as { colorNode: unknown }).colorNode = materialReference(
    'color',
    'color',
  );
}

/** Interleaved gradient noise 0..1 of this pixel: an edge thinned out without blending. */
export const gradientNoise = () =>
  fract(
    fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(
      52.9829189,
    ),
  );

/** 8 x 8 ordered dither 0..1 of this pixel (`BAYER_DITHER_8`). */
export const bayer8 = Fn(() => {
  const x = int(screenCoordinate.x).bitAnd(7).toVar();
  const y = int(screenCoordinate.y).bitAnd(7).toVar();
  const xy = x.bitXor(y).toVar();
  const b = xy
    .bitAnd(1)
    .shiftLeft(5)
    .bitOr(x.bitAnd(1).shiftLeft(4))
    .bitOr(xy.bitAnd(2).shiftLeft(2))
    .bitOr(x.bitAnd(2).shiftLeft(1))
    .bitOr(xy.bitAnd(4).shiftRight(1))
    .bitOr(x.bitAnd(4).shiftRight(2));
  return float(b).add(0.5).div(64);
});
