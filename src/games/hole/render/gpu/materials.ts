import type { NodeMaterial } from 'three/webgpu';
import {
  attribute,
  Discard,
  float,
  floor,
  If,
  length,
  mix,
  mod,
  positionView,
  renderGroup,
  screenCoordinate,
  screenSize,
  select,
  smoothstep,
  uniform,
  varying,
  varyingProperty,
  vec2,
  vec4,
  vertexColor,
} from 'three/tsl';
import { after, gradientNoise } from '../../../../shared/gpu/hooks';
import type { Recipes } from '../../../../shared/gpu/picture';
import { holeFade } from '../materials';

const place = uniform(holeFade.uHoleFade.value).setGroup(renderGroup);
const margin = uniform(0)
  .setGroup(renderGroup)
  .onRenderUpdate(() => holeFade.uFadeMargin.value);

/** WebGPU counterpart of `patchPaint` (../materials.ts): paint, glow and glass parts, and the fade over the hole. */
function paint(node: NodeMaterial): void {
  const part = attribute('paint', 'float');
  const painted = part.greaterThan(0.5).and(part.lessThan(1.5));
  after(node, 'setupPosition', (b) => {
    const o = b.object as {
      isBatchedMesh?: boolean;
      _colorsTexture?: unknown;
      instanceColor?: unknown;
    };
    const only = (name: string, type: 'vec3' | 'vec4') => {
      const c = varyingProperty(type, name);
      c.assign(select(painted, c, vec4(1) as never) as never);
    };
    if (o.isBatchedMesh && o._colorsTexture) only('vBatchColor', 'vec4');
    if (o.instanceColor) only('vInstanceColor', 'vec3');
  });
  const glow = varying(
    select(part.greaterThan(1.5).and(part.lessThan(2.5)), float(1), float(0)),
  );
  const glass = varying(select(part.greaterThan(2.5), float(1), float(0)));
  (node as unknown as { emissiveNode: unknown }).emissiveNode = vertexColor()
    .rgb.mul(glow)
    .mul(0.85);
  after(node, 'setupDiffuseColor', () => {
    // (the hole's place is in pixels from the bottom left, as WebGL counts them)
    const pixel = vec2(
      screenCoordinate.x,
      screenSize.y.sub(screenCoordinate.y),
    ).toVar();
    const nearer = place.z.add(positionView.z);
    If(place.w.greaterThan(0).and(nearer.greaterThan(margin)), () => {
      const f = smoothstep(
        place.w.mul(0.55),
        place.w,
        length(pixel.sub(place.xy)),
      )
        .oneMinus()
        .mul(smoothstep(margin, margin.mul(2), nearer));
      Discard(gradientNoise().greaterThan(mix(1, 0.12, f)));
    });
    Discard(
      glass
        .greaterThan(0.5)
        .and(mod(floor(pixel.x).add(floor(pixel.y)), 2).lessThan(0.5)),
    );
  });
}

export const RECIPES: Recipes = { paint: { apply: paint } };
