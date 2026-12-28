import { Vector4 } from 'three';
import {
  PhongLightingModel,
  type NodeBuilder,
  type NodeMaterial,
  type Node,
} from 'three/webgpu';
import {
  attribute,
  BRDF_Lambert,
  cameraViewMatrix,
  diffuseColor,
  Discard,
  exp,
  float,
  floor,
  If,
  int,
  length,
  mix,
  mod,
  normalGeometry,
  normalView,
  positionGeometry,
  positionView,
  positionViewDirection,
  positionWorld,
  reflect,
  renderGroup,
  screenCoordinate,
  screenSize,
  select,
  smoothstep,
  step,
  texture,
  uniform,
  uniformArray,
  uv,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
  vertexColor,
} from 'three/tsl';
import { after, gradientNoise, hooked } from '../../../../shared/gpu/hooks';
import type { Recipes } from '../../../../shared/gpu/picture';
import { MATERIALS } from '../../items/kit';
import { SURFACES, SURFACE_METRES } from '../../items/surfaces';
import { holeFade, holeSky, MATERIAL_LOOKS, SHOULDER } from '../materials';
import { surfaceAtlas } from '../surfaces';

/**
 * WebGPU counterparts of the patched materials in `../materials.ts`: items (paint, glow, glass, the fade over the
 * hole, material classes, surface tiles) and the ground's surface tiles. Keep the two in step.
 */

const place = uniform(holeFade.uHoleFade.value).setGroup(renderGroup);
const margin = uniform(0)
  .setGroup(renderGroup)
  .onRenderUpdate(() => holeFade.uFadeMargin.value);
const skyLight = uniform(holeSky.uSkyLight.value).setGroup(renderGroup);
const groundLight = uniform(holeSky.uGroundLight.value).setGroup(renderGroup);
const looks = uniformArray(
  MATERIALS.map((m) => new Vector4(...MATERIAL_LOOKS[m])),
  'vec4',
);
const perMetre = uniformArray(
  SURFACES.map((s) => 1 / SURFACE_METRES[s]),
  'float',
);

/** `diffuseColor` shaded by surface tile `tile` at `at` (metres). */
function lay(at: Node<'vec2'>, tile: Node<'int'>): void {
  const detail = texture(
    surfaceAtlas(),
    at.mul(perMetre.element(tile) as unknown as Node<'float'>),
  ).depth(tile);
  diffuseColor.rgb.mulAssign(detail.r.mul(1.9922));
}

/** Lambert plus wrapped light, a highlight, the sky in glossy parts and a pale rim on soft ones. */
class ToyLightingModel extends PhongLightingModel {
  constructor(
    private readonly look: Node<'vec4'>,
    private readonly metal: Node<'bool'>,
  ) {
    super(false);
  }

  direct(data: Parameters<PhongLightingModel['direct']>[0]): void {
    const { lightDirection, lightColor, reflectedLight } = data as unknown as {
      lightDirection: Node<'vec3'>;
      lightColor: Node<'vec3'>;
      reflectedLight: { directDiffuse: Node<'vec3'> };
    };
    const look = this.look;
    const nl = normalView.dot(lightDirection);
    const wrap = look.w.mul(0.4);
    reflectedLight.directDiffuse.addAssign(
      nl
        .add(wrap)
        .div(wrap.add(1))
        .clamp()
        .mul(lightColor)
        .mul(
          BRDF_Lambert({
            diffuseColor: diffuseColor.rgb,
          }) as unknown as Node<'vec3'>,
        ),
    );
    const halfway = lightDirection.add(positionViewDirection).normalize();
    reflectedLight.directDiffuse.addAssign(
      lightColor.mul(
        normalView
          .dot(halfway)
          .clamp()
          .pow(look.y)
          .mul(look.x)
          .mul(0.3)
          .mul(step(0, nl)),
      ),
    );
  }

  indirect(builder: NodeBuilder): void {
    super.indirect(builder);
    const { reflectedLight } = builder.context as unknown as {
      reflectedLight: { indirectDiffuse: Node<'vec3'> };
    };
    const look = this.look;
    const edge = normalView.dot(positionViewDirection).clamp().oneMinus();
    const up = reflect(positionViewDirection.negate(), normalView).dot(
      cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz,
    );
    const sky = mix(groundLight, skyLight, smoothstep(-0.15, 0.6, up));
    const tint = select(
      this.metal,
      mix(vec3(1), diffuseColor.rgb, 0.6),
      vec3(1),
    );
    const fresnel = edge.mul(edge).mul(edge).mul(0.7).add(0.3);
    reflectedLight.indirectDiffuse.addAssign(
      (sky as unknown as Node<'vec3'>)
        .mul(tint as unknown as Node<'vec3'>)
        .mul(look.z.mul(fresnel).mul(0.6)),
    );
    reflectedLight.indirectDiffuse.addAssign(
      diffuseColor.rgb.mul(edge.mul(edge).mul(look.w).mul(0.35)),
    );
  }
}

/** WebGPU counterpart of `patchItem` (../materials.ts). */
function item(node: NodeMaterial, src: unknown, data: unknown): void {
  const { windows, detail } = data as {
    windows: boolean;
    detail: () => boolean;
  };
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
  if (!detail()) return;

  const vLook = varying(attribute('look', 'vec2'));
  const own = int(vLook.x.add(0.5));
  const map = (src as { map: Parameters<typeof texture>[0] | null }).map;
  // window panes of the building tiles are the bluish pixels: they shine like glass
  const pane = windows && map ? texture(map, uv()) : null;
  const kind = pane
    ? select(
        pane.b.sub(pane.r).greaterThan(0.08),
        int(MATERIALS.indexOf('glass')),
        own,
      )
    : own;
  const klass = int(kind as unknown as Node<'int'>);
  const at = varying(positionGeometry);
  const n = varying(normalGeometry).abs();
  after(node, 'setupDiffuseColor', () => {
    const p = select(
      n.y.greaterThanEqual(n.x).and(n.y.greaterThanEqual(n.z)),
      at.xz,
      select(n.x.greaterThan(n.z), at.zy, at.xy),
    );
    lay(p as unknown as Node<'vec2'>, int(vLook.y.add(0.5)));
  });
  const h = hooked(node) as unknown as {
    setupLightingModel(b: NodeBuilder): unknown;
    setupLighting(b: NodeBuilder): Node<'vec3'>;
  };
  h.setupLightingModel = () =>
    new ToyLightingModel(
      looks.element(klass) as unknown as Node<'vec4'>,
      klass.equal(MATERIALS.indexOf('metal')),
    );
  const lit = h.setupLighting.bind(node);
  h.setupLighting = (b) => {
    const light = lit(b).toVar();
    const soft = exp(
      light
        .sub(SHOULDER)
        .div(1 - SHOULDER)
        .negate(),
    )
      .oneMinus()
      .mul(1 - SHOULDER)
      .add(SHOULDER);
    return mix(light, soft, step(SHOULDER, light));
  };
}

/** WebGPU counterpart of `patchGround`. */
function ground(node: NodeMaterial): void {
  after(node, 'setupDiffuseColor', (b) => {
    if (!b.geometry?.hasAttribute('surf')) return;
    const tile = varying(attribute('surf', 'float'));
    lay(positionWorld.xz, int(tile.add(0.5)));
  });
}

export const RECIPES: Recipes = {
  paint: { apply: item },
  ground: { apply: ground },
};
