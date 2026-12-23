import type { Material } from 'three';
import {
  NodeMaterial,
  StandardNodeLibrary,
  type EnvironmentNode,
} from 'three/webgpu';
import {
  attribute,
  clamp,
  diffuseColor,
  diffuseContribution,
  Discard,
  If,
  mix,
  positionGeometry,
  positionLocal,
  positionView,
  positionWorld,
  output,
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
  lightEnd,
} from './lights';
import { depthPush, farForest, horizon } from './backdrop';
import { asphalt } from './asphalt';
import { placeInstances } from './instancing';
import * as cars from './cars';
import * as effects from './effects';
import { grassCards } from './grass';
import * as props from './props';
import { water } from './water';
import { gravelRoad } from './gravel';
import { after, bayer8, hooked } from './hooks';
import { skyMaterial } from './sky';
import { terrain } from './terrain';
import { onlyDepth, twinOf } from './depth';
import { layered } from './layers';
import { gpuRecipe } from './switch';
import { wetLambert, wetPhysical, wetStage } from './wet';
import { applyFog, windSway, ws, type F, type V3 } from './world';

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

/** Uploads the object's uniforms at every draw. */
function alwaysFresh(node: NodeMaterial): void {
  const h = node as unknown as {
    setupObserver(b: unknown): { hasNode: boolean };
  };
  const own = h.setupObserver.bind(node);
  h.setupObserver = (b) => Object.assign(own(b), { hasNode: true });
}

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
  steel: applied(props.steel),
  verge: applied(props.verge),
  paving: applied(props.paving),
  'edge kerb': applied(props.edgeKerb),
  ballast: applied(props.ballast),
  'hand flag': applied(props.handFlag),
  skin: applied(props.skin),
  masked: applied(props.masked),
  'pack tint': applied(props.packTint),
  water: applied(water),
  'gpu grass': applied(grassCards),
  unlit: applied(cars.unlit),
  bulbs: applied(cars.bulbs),
  'lamp depth': applied(cars.lampDepth),
  'dark back': applied(cars.darkBack),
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

/** What the shared chunks add to every material (`install` in engine/world-shading.ts). */
function worldShading(node: NodeMaterial, cast: boolean): void {
  const h = hooked(node);
  const defs = definesOf(node);
  if ('RALLY_WIND' in defs) {
    const far = Number(defs.RALLY_WIND_FAR) || undefined;
    after(node, 'setupPosition', () => {
      const s = windSway(
        positionLocal as unknown as V3,
        positionGeometry.y as unknown as F,
        Number(defs.RALLY_WIND) || 1,
        far,
      );
      positionLocal.addAssign(vec3(s.x, 0, s.y));
    });
  }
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
      return m;
    };
    if ('RALLY_GROUND' in defs)
      after(node, 'setupVariants', () => {
        const k = forestShare(positionWorld as unknown as V3).toVar();
        diffuseColor.rgb.assign(mix(diffuseColor.rgb, ws.forest.xyz, k));
        if (lit.isMeshStandardNodeMaterial)
          diffuseContribution.assign(
            mix(diffuseContribution, ws.forest.xyz, k),
          );
      });
  }
  if ('RALLY_CAR_DIRT' in defs && lit.isMeshStandardNodeMaterial)
    cars.carDirt(node);
  if (wetStage()) {
    if ('RALLY_CAR_WET' in defs && lit.isMeshStandardNodeMaterial)
      cars.carBeads(node);
    if (lit.isMeshStandardNodeMaterial) wetPhysical(node);
    else if (lit.isMeshLambertNodeMaterial)
      wetLambert(node, node.userData.groundCard === true);
  }
  if (lit.isMeshStandardNodeMaterial) {
    const env = h.setupEnvironment.bind(node);
    h.setupEnvironment = (b) => {
      const e = env(b) as unknown as { envNode: unknown } | null;
      if (!e) return null;
      const r = new RallyEnvironmentNode(e.envNode as never);
      if (node.userData.carEnv) r.reflect = cars.carReflection;
      return r as unknown as EnvironmentNode;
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
  const additive = 'RALLY_ADDITIVE' in defs;
  h.setupFog = (b, out) => {
    if (!(b as unknown as { fogNode: unknown }).fogNode) return out;
    output.assign(out as never);
    return vec4(
      applyFog(
        output.rgb as unknown as V3,
        positionWorld as unknown as V3,
        positionView.z.negate() as unknown as F,
        additive,
      ),
      output.a,
    );
  };
}

/** Materials whose WebGL hook has no WebGPU counterpart yet: they draw with three's plain shading (`__gpuUnported`). */
export const unported = new Map<string, number>();
const own = (m: Material) =>
  Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile');

export class RallyNodeLibrary extends StandardNodeLibrary {
  fromMaterial(src: Material): NodeMaterial {
    if ((src as { isNodeMaterial?: boolean }).isNodeMaterial)
      return src as NodeMaterial;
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
      if (named.kind !== 'sun glare') layered(node, src);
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
    worldShading(node, cast);
    if (recipe) recipe.apply(node, src, named.data);
    for (const { kind, data } of named?.more ?? []) {
      const r = RECIPES[kind];
      if (r && 'apply' in r) r.apply(node, src, data);
    }
    if (!cast) layered(node, src);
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
  const scale = (to: unknown, by: number) =>
    (to as { mulAssign(v: unknown): void }).mulAssign(by);
  end.push((l) => {
    scale(l.indirectDiffuse, 0.95);
    scale(l.directDiffuse, 0.96);
  });
  lightEnd.set(node, end);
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
