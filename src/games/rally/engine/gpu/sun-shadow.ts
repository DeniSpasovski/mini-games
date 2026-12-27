import {
  DepthTexture,
  Matrix4,
  NearestFilter,
  RenderTarget,
  Vector4,
  type DirectionalLight,
} from 'three';
import {
  clamp,
  float,
  Fn,
  If,
  int,
  ivec2,
  renderGroup,
  uniform,
  uniformTexture,
  vec2,
  vec4,
} from 'three/tsl';
import type { F, V3, V4 } from './world';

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
        out.assign(
          vec2(c.z.add(info.z).lessThanEqual(depth).select(1, 0), float(1)),
        );
      },
    );
  });
  return out;
});
