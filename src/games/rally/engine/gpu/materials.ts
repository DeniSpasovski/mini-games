import type { Material } from 'three';
import {
  NodeMaterial,
  StandardNodeLibrary,
  type EnvironmentNode,
  type LightingModel,
  type NodeBuilder,
} from 'three/webgpu';
import {
  atan,
  attribute,
  clamp,
  cos,
  diffuseColor,
  diffuseContribution,
  Discard,
  dot,
  float,
  If,
  max,
  mix,
  modelWorldMatrix,
  normalize,
  normalLocal,
  positionGeometry,
  positionLocal,
  positionViewDirection,
  positionWorld,
  pow,
  saturate,
  sin,
  step,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { LOD_FADE_TIME } from '../../world/lod-fade';
import {
  definesOf,
  dressModel,
  forestShare,
  RallyEnvironmentNode,
  gridShare,
  lampHooks,
  lightEnd,
  plantLamp,
  skyOf,
  standLights,
} from './lights';
import { depthPush, farForest, horizon } from './backdrop';
import { asphalt } from './asphalt';
import {
  before,
  instanceOf,
  placed,
  placeInstances,
} from '../../../../shared/gpu/instancing';
import * as cars from './cars';
import * as effects from './effects';
import * as props from './props';
import { plantBlades, type BladeData } from './blades';
import { water } from './water';
import { gravelRoad } from './gravel';
import {
  after,
  alwaysFresh,
  bayer8,
  hooked,
} from '../../../../shared/gpu/hooks';
import { skyMaterial } from './sky';
import { terrain } from './terrain';
import { onlyDepth, twinOf } from './depth';
import { finish, type Fogged } from './output';
import { gpuRecipe } from './switch';
import { cardWet, wetLambert, wetPhysical, wetStage } from './wet';
import { windSway, ws, type F, type V3 } from './world';

/**
 * The game's materials for `WebGPURenderer`. three turns every plain material into a node material when it first draws
 * (`NodeLibrary.fromMaterial`); this library adds the world's shading by the material's `defines` (the switches its GLSL
 * has), then what its recipe says (`gpuMaterial`, engine/gpu/switch.ts).
 */

/** A recipe: changes the converted material, or makes one from scratch (a `ShaderMaterial`'s). */
export type Recipe =
  | {
      apply(node: NodeMaterial, src: Material, data: unknown): void;
      /** Reads values of its own that change while the object stands still (`userData`): three compares only its own. */
      live?: boolean;
    }
  | { make(src: never, data: unknown): NodeMaterial };

/** The recipes that change a converted material, by name. */
const applied = <T>(
  f: (node: NodeMaterial, data: T, src: Record<string, unknown>) => void,
): Recipe => ({
  apply: (node, src, data) =>
    f(node, data as T, src as unknown as Record<string, unknown>),
});

export const RECIPES: Record<string, Recipe> = {
  plain: { apply: () => {} },
  card: applied(props.card),
  layered: applied(props.layered),
  lot: applied(props.lot),
  house: applied(props.house),
  'night glow': applied(props.nightGlow),
  'weathered concrete': applied(props.weatheredConcrete),
  formwork: applied(props.formwork),
  'stained stone': applied(props.stainedStone),
  steel: applied(props.steel),
  verge: applied(props.verge),
  paving: applied(props.paving),
  wear: applied(props.wear),
  lawn: applied(props.lawn),
  'edge kerb': applied(props.edgeKerb),
  ballast: applied(props.ballast),
  cable: applied(props.cable),
  'hand flag': applied(props.handFlag),
  skin: applied(props.skin),
  cast: applied(props.cast),
  suit: applied(props.suit),
  masked: applied(props.masked),
  'pack tint': applied(props.packTint),
  'scape strip': applied(props.scapeStrip),
  'scape ground': applied(props.scapeGround),
  water: applied(water),
  'plant blades': applied<BladeData>(plantBlades),
  unlit: applied(cars.unlit),
  bulbs: applied(cars.bulbs),
  'lamp depth': applied(cars.lampDepth),
  'dark back': applied(cars.darkBack),
  'joined parts': applied(cars.joinedParts),
  'panel gap': applied(cars.panelGap),
  tyre: { ...applied(cars.tyre), live: true },
  sky: { make: (src) => skyMaterial(src) },
  'lamp glare': { make: effects.lampGlare },
  'lamp corona': { make: effects.lampCorona },
  'lamp halo': { make: effects.lampHalo },
  beam: { make: effects.beam },
  rain: { make: effects.rainDrops },
  'rain curtain': { make: effects.rainCurtain },
  'night dome': { make: effects.nightDome },
  'night points': { make: effects.nightPoints },
  'real night': { make: effects.realNight },
  stars: { make: effects.stars },
  'sun glare': { make: effects.sunGlare },
  'far forest': {
    apply: (node, _src, data) => farForest(node, data as never),
  },
  horizon: { apply: (node, _src, data) => horizon(node, data as never) },
  asphalt: { apply: (node, _src, data) => asphalt(node, data as never) },
  gravel: { apply: (node, _src, data) => gravelRoad(node, data as never) },
  'depth push': { make: (src, data) => depthPush(src, data as never) },
  terrain: { apply: (node, _src, data) => terrain(node, data as never) },
};

/** The world's light, fog and wetness for a material that is written as nodes (trees/gpu/). */
export const dressNode = (node: NodeMaterial): void =>
  worldShading(node, false);

/** What the shared chunks add to every material (`install` in engine/world-shading.ts). */
function worldShading(node: NodeMaterial, cast: boolean): void {
  const h = hooked(node);
  const defs = definesOf(node);
  if ('RALLY_WIND' in defs) {
    const far = Number(defs.RALLY_WIND_FAR) || undefined;
    before(node, (b) => {
      const s = windSway(
        rootOf(b),
        positionGeometry.y as unknown as F,
        Number(defs.RALLY_WIND) || 1,
        far,
      );
      positionLocal.addAssign(vec3(s.x, 0, s.y));
    });
  }
  if ('RALLY_FLAG' in defs) flagCloth(node, Number(defs.RALLY_FLAG) || 1);
  if ('RALLY_LOD_FADE' in defs) {
    const inst = attribute('instFade', 'vec2');
    const f = clamp(ws.time.sub(inst.x).div(LOD_FADE_TIME), 0, 1);
    // (a shadow is not dithered: the outgoing level casts until halfway, then the incoming one)
    const k = cast ? step(0.5, f) : f;
    const keep = inst.y
      .lessThan(1.5)
      .select(vec2(0, 2), inst.y.lessThan(2.5).select(vec2(k, 2), vec2(0, k)));
    after(node, 'setupPosition', () => {
      If(keep.y.sub(keep.x).lessThan(1 / 128), () => {
        positionLocal.assign(vec3(0, -1e4, 0));
      });
    });
    if (!cast) {
      const v = keep.toVarying('vLodKeep');
      after(node, 'setupDiffuseColor', () => {
        const d = bayer8().toVar();
        Discard(d.lessThan(v.x).or(d.greaterThanEqual(v.y)));
      });
    }
  }
  const lit = node as unknown as {
    isMeshStandardNodeMaterial?: boolean;
    isMeshLambertNodeMaterial?: boolean;
    isMeshPhongNodeMaterial?: boolean;
  };
  if (
    lit.isMeshStandardNodeMaterial ||
    lit.isMeshLambertNodeMaterial ||
    lit.isMeshPhongNodeMaterial
  ) {
    const model = h.setupLightingModel.bind(node);
    h.setupLightingModel = (b) => {
      const m = model(b);
      if (m) dressModel(m, node);
      if (m && node.userData.groundCard) cardSun(m);
      return m;
    };
  }
  if ('RALLY_CAR_DIRT' in defs && lit.isMeshStandardNodeMaterial)
    cars.carDirt(node);
  if (wetStage()) {
    if (lit.isMeshStandardNodeMaterial) wetPhysical(node);
    else if (lit.isMeshLambertNodeMaterial)
      wetLambert(node, node.userData.groundCard === true);
    // (after the film: the drops stand on it)
    if ('RALLY_CAR_WET' in defs && lit.isMeshStandardNodeMaterial)
      cars.carBeads(node);
  }
  // (the tall grass ends before the far forest begins)
  if ('RALLY_GROUND' in defs && !cast)
    after(node, 'setupVariants', () => {
      if (standLights.has(node)) return;
      const k = forestShare(positionWorld as unknown as V3).toVar();
      diffuseColor.rgb.assign(mix(diffuseColor.rgb, ws.forest.xyz, k));
      if (lit.isMeshStandardNodeMaterial)
        diffuseContribution.assign(mix(diffuseContribution, ws.forest.xyz, k));
    });
  if (lit.isMeshStandardNodeMaterial) {
    const env = h.setupEnvironment.bind(node);
    h.setupEnvironment = (b) => {
      const e = env(b) as unknown as { envNode: unknown } | null;
      if (!e) return null;
      const r = new RallyEnvironmentNode(e.envNode as never);
      Object.assign(r, skyOf.get(node));
      if (node.userData.carEnv) r.reflect = cars.reflectionOf(node);
      return r as unknown as EnvironmentNode;
    };
  }
  if (lit.isMeshLambertNodeMaterial) {
    // (three's own node leaves the scene's sky light out; WebGL's matte material has it)
    const env = h.setupEnvironment.bind(node);
    h.setupEnvironment = (b) => {
      const sky = (b as unknown as { environmentNode: unknown })
        .environmentNode;
      return (
        env(b) ??
        (sky
          ? (new RallyEnvironmentNode(
              sky as never,
            ) as unknown as EnvironmentNode)
          : null)
      );
    };
  }
  if (node.userData.carEnv && lit.isMeshStandardNodeMaterial) {
    const end = lightEnd.get(node) ?? [];
    end.push((l, b) => {
      (
        l.indirectDiffuse as unknown as { mulAssign(v: unknown): void }
      ).mulAssign(cars.carSky(gridShare(b)));
    });
    lightEnd.set(node, end);
  }
  if (!cast)
    finish(node, {
      additive: 'RALLY_ADDITIVE' in defs,
      plant: plantOf(defs, node),
      leaf: node.userData.leafShare as Fogged['leaf'],
    });
}

/** As `WS_PLANT` / `WS_PLANT_LAND` in engine/world-shading.ts; the GPU grass says so itself (`userData.plant`). */
function plantOf(
  defs: Record<string, unknown>,
  node: NodeMaterial,
): 'leaf' | 'land' | 'tree' | undefined {
  if ('RALLY_TURF' in defs || 'HZ_LAND' in defs) return 'land';
  if ('TREE_SPRITE' in defs || 'TREE_IMPOSTOR' in defs) return 'tree';
  const leaf = 'RALLY_FOLIAGE' in defs || 'RALLY_LEAVES' in defs;
  return leaf || node.userData.plant ? 'leaf' : undefined;
}

/** Materials whose WebGL hook has no WebGPU counterpart yet: they draw with three's plain shading (`__gpuUnported`). */
export const unported = new Map<string, number>();
const own = (m: Material) =>
  Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile');

export class RallyNodeLibrary extends StandardNodeLibrary {
  fromMaterial(src: Material): NodeMaterial {
    if ((src as { isNodeMaterial?: boolean }).isNodeMaterial) {
      finish(src as NodeMaterial);
      return src as NodeMaterial;
    }
    const cast = twinOf(src);
    if (cast) {
      const node = this.convert(cast, src, true);
      if (node) onlyDepth(node, cast);
      return node;
    }
    return this.convert(src, src);
  }

  /** `src` with its recipe, made from `props` (`src`, or the depth twin of it). */
  private convert(src: Material, props: Material, cast = false): NodeMaterial {
    const named = gpuRecipe(src);
    const recipe = named && RECIPES[named.kind];
    if (recipe && 'make' in recipe) {
      const node = recipe.make(src as never, named.data);
      node.name = src.name;
      finish(node);
      return node;
    }
    if ((src as { isShaderMaterial?: boolean }).isShaderMaterial) {
      note(named?.kind ?? src.name ?? 'shader');
      return nothing(src);
    }
    if (!recipe && own(src)) note(named?.kind ?? (src.name || src.type));
    const node = (
      StandardNodeLibrary.prototype as unknown as {
        fromMaterial(m: Material): NodeMaterial;
      }
    ).fromMaterial.call(this, props);
    if (!node) return node;
    placeInstances(node);
    const card = named?.kind === 'card';
    if (
      card &&
      (src as { isMeshLambertMaterial?: boolean }).isMeshLambertMaterial
    )
      groundCard(node);
    if (card)
      after(node, 'setupDiffuseColor', (b) => {
        lampHooks.set(b.material!, plantLamp(positionWorld as unknown as V3));
      });
    worldShading(node, cast);
    if (recipe) recipe.apply(node, src, named.data);
    for (const { kind, data } of named?.more ?? []) {
      const r = RECIPES[kind];
      if (r && 'apply' in r) r.apply(node, src, data);
    }
    // (a card's depth pass: only what it covers counts)
    if (!cast && card && !src.colorWrite) onlyDepth(node, src);
    if (recipe && 'live' in recipe && recipe.live) alwaysFresh(node);
    if (named?.variants)
      after(node, 'setupPosition', () => {
        const other = attribute('variantId', 'float')
          .sub(attribute('instVariant', 'float'))
          .abs()
          .greaterThan(0.5);
        If(other, () => {
          positionLocal.assign(vec3(0, -1e4, 0));
        });
      });
    return node;
  }
}
/** Crop cards (`groundLitCard` on lambert): a rough surface's share of the sky and the sun, not a flat card's all. */
function groundCard(node: NodeMaterial): void {
  node.userData.groundCard = true;
  const end = lightEnd.get(node) ?? [];
  end.push((l) => {
    (l.indirectDiffuse as unknown as { mulAssign(v: unknown): void }).mulAssign(
      wetStage() ? float(0.95).sub(cardWet.mul(0.1)) : 0.95,
    );
  });
  lightEnd.set(node, end);
}
/** Its sun, less what the surface reflects off its top (`RE_Direct_Card`). */
function cardSun(model: LightingModel): void {
  const own = model.direct.bind(model);
  model.direct = (light, b) => {
    const l = light as unknown as { lightDirection: V3; lightColor: V3 };
    const half = normalize(l.lightDirection.add(positionViewDirection));
    const f = saturate(dot(positionViewDirection, half)).oneMinus();
    own(
      {
        ...light,
        lightColor: l.lightColor.mul(pow(f, 5).oneMinus().mul(0.96)),
      } as never,
      b,
    );
  };
}

/** Where the plant or pole of a vertex stands in the world. */
const rootOf = (b: NodeBuilder): V3 =>
  modelWorldMatrix.mul(vec4(instanceOf(b).at, 1)).xyz as unknown as V3;

/** Flag cloth (`FLAG_VERTEX`, `FLAG_NORMAL`): turned about its pole to fly downwind, rippling towards its free end. */
function flagCloth(node: NodeMaterial, size: number): void {
  before(node, (b) => {
    const placedAt = (b.object as { isInstancedMesh?: boolean })
      ?.isInstancedMesh
      ? modelWorldMatrix.mul(placed)
      : modelWorldMatrix;
    const along = placedAt.mul(vec4(1, 0, 0, 0)).xz.toVar();
    const root = rootOf(b).toVar();
    const phase = dot(root.xz, vec2(0.011, 0.007)).toVar();
    If(ws.wind.z.greaterThan(0), () => {
      const turn = atan(along.y, along.x)
        .sub(atan(ws.wind.y, ws.wind.x))
        .sub(sin(ws.time.mul(0.17).add(phase)).mul(0.25))
        .toVar();
      const x = max(positionGeometry.x.sub(0.05), 0).toVar();
      const kx = x.div(size).toVar();
      const gust = sin(ws.time.mul(0.31).add(phase)).mul(0.4).add(0.6);
      const t = ws.time.mul(ws.wind.w).mul(2.2).toVar();
      const amp = ws.wind.z.mul(0.09).mul(gust).mul(x).toVar();
      const wave = sin(kx.mul(5.5).sub(t)).toVar();
      const p = positionLocal
        .add(
          vec3(
            amp.mul(wave.mul(0.5).add(0.5)).mul(-0.18),
            amp.mul(0.5).mul(cos(kx.mul(4).sub(t.mul(0.9)).add(0.7))),
            amp.mul(
              wave.add(sin(kx.mul(10).sub(t.mul(1.7)).add(1.3)).mul(0.4)),
            ),
          ),
        )
        .toVar();
      const c = cos(turn).toVar();
      const s = sin(turn).toVar();
      const turned = (v: V3) =>
        vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
      positionLocal.assign(turned(p as unknown as V3));
      normalLocal.assign(turned(normalLocal as unknown as V3));
    });
  });
}
function note(what: string): void {
  unported.set(what, (unported.get(what) ?? 0) + 1);
}

/** Draws nothing: a shader without a counterpart yet. */
function nothing(src: Material): NodeMaterial {
  const m = new NodeMaterial();
  m.name = src.name;
  m.vertexNode = vec4(2, 2, 2, 1);
  m.fragmentNode = vec4(0);
  m.depthWrite = false;
  m.transparent = true;
  return m;
}
