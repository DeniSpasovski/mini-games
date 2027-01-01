import {
  DepthTexture,
  Matrix4,
  NearestFilter,
  RenderTarget,
  Vector4,
  type DirectionalLight,
  type LightShadow,
} from 'three';
import {
  clamp,
  cos,
  float,
  Fn,
  If,
  int,
  ivec2,
  interleavedGradientNoise,
  min,
  reference,
  renderGroup,
  screenCoordinate,
  sin,
  sqrt,
  texture,
  uniform,
  uniformTexture,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { carMapUsed, carSun, carSunSharp } from './car-shadow';
import type { F, V2, V3, V4 } from './world';

/**
 * The sun's near shadow map, for what asks outside a material's own lighting: the sun rays and contact shadows
 * (post-real.ts) and the dust (particles.ts).
 */

const blank = new DepthTexture(1, 1);
blank.minFilter = blank.magFilter = NearestFilter;
new RenderTarget(1, 1).depthTexture = blank;

const at = new Matrix4();
/** x: 1 once a map is there, y: its size in texels, z: the light's own bias, w: how strongly the dust goes by it. */
const state = new Vector4(0, 1, 0, 0);
const matrix = uniform(at).setGroup(renderGroup);
const info = uniform(state).setGroup(renderGroup);
const map = uniformTexture(blank) as unknown as {
  value: DepthTexture;
  load(p: unknown): V4;
};

/** Takes the sun's map as it stands after the scene's draw (none yet: everything counts as lit). */
export function updateSunShadow(sun: DirectionalLight | null): void {
  const texture = sun?.castShadow ? sun.shadow.map?.depthTexture : null;
  map.value = (texture as DepthTexture | null) ?? blank;
  state.x = texture ? 1 : 0;
  if (!texture || !sun) return;
  at.copy(sun.shadow.matrix);
  state.y = sun.shadow.mapSize.x;
  state.z = sun.shadow.bias;
}

export function setDustLight(k: number): void {
  state.w = k;
}
/** How strongly the dust goes by the shadow map (0 = the `?dustlight=` flag is off). */
export const dustLight = info.w as unknown as F;

/** x: 1 in the sun, 0 in shadow; y: 1 where the near map covers the point at all. */
export const nearSun = Fn(([wp]: [V3]) => {
  const out = vec2(1, 0).toVar();
  If(info.x.greaterThan(0), () => {
    const c = matrix.mul(vec4(wp, 1)).toVar();
    If(
      c.x
        .greaterThan(0)
        .and(c.x.lessThan(1))
        .and(c.y.greaterThan(0))
        .and(c.y.lessThan(1))
        .and(c.z.lessThan(1)),
      () => {
        const last = int(info.y).sub(1).toVar();
        // (a texture's first row is its top one here)
        const p = ivec2(vec2(c.x, float(1).sub(c.y)).mul(info.y)).toVar();
        const depth = map.load(
          clamp(p as never, ivec2(0) as never, ivec2(last) as never) as never,
        ).r;
        const z = c.z.add(info.z).toVar();
        out.assign(
          vec2(
            z
              .lessThanEqual(depth)
              .select(
                carMapUsed() ? carSunSharp(vec3(c.x, float(1).sub(c.y), z)) : 1,
                0,
              ),
            float(1),
          ),
        );
      },
    );
  });
  return out;
});

const TAPS = 5;
const turned = uniform(0).setGroup(renderGroup);

/**
 * Which way a pixel's shadow samples lie this frame (0..1 of a turn). With anti-aliasing over time it changes with every
 * frame: the frames together have the whole disc, where one fixed turn a pixel shows as a mesh in every soft edge.
 */
export function setShadowTurn(turn: number): void {
  turned.value = turn;
}

const sizes = new WeakMap<LightShadow, { size: V2; radius: F }>();
/** A map's size and softness: one pair for all materials (a pair each would be a block of uniforms each to upload a frame). */
function sizesOf(shadow: LightShadow): { size: V2; radius: F } {
  let s = sizes.get(shadow);
  if (!s) {
    const of = (key: string, type: string) =>
      reference(key, type, shadow).setGroup(renderGroup);
    s = {
      size: of('mapSize', 'vec2') as unknown as V2,
      radius: of('radius', 'float') as unknown as F,
    };
    sizes.set(shadow, s);
  }
  return s;
}

/** three's `PCFShadowFilter` (five samples in a disc, turned by a pixel's own noise), turned on with every frame, and the car's own map. */
export const turningShadow = Fn(
  ({
    depthTexture,
    shadowCoord,
    shadow,
  }: {
    depthTexture: DepthTexture;
    shadowCoord: V3;
    shadow: LightShadow;
  }) => {
    const { size, radius } = sizesOf(shadow);
    const reach = vec2(radius).div(size);
    const first = interleavedGradientNoise(screenCoordinate.xy as never)
      .add(turned)
      .mul(2 * Math.PI)
      .toVar();
    const lit = float(0).toVar();
    for (let i = 0; i < TAPS; i++) {
      const a = first.add(i * 2.399963).toVar();
      const at = vec2(cos(a), sin(a)).mul(sqrt((i + 0.5) / TAPS));
      lit.addAssign(
        texture(
          depthTexture,
          shadowCoord.xy.add(at.mul(reach)) as never,
        ).compare(shadowCoord.z as never) as unknown as F,
      );
    }
    const sun = lit.div(TAPS);
    return carMapUsed() ? min(sun, carSun(shadowCoord, first)) : sun;
  },
);
