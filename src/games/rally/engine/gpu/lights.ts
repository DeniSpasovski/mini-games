import type { DirectionalLight, Light, Material, SpotLight } from 'three';
import {
  AmbientLightNode,
  DirectionalLightNode,
  EnvironmentNode,
  HemisphereLightNode,
  LightingNode,
  type LightingModel,
  type NodeBuilder,
  type NodeMaterial,
} from 'three/webgpu';
import {
  cameraPosition,
  clamp,
  clearcoatNormalView,
  clearcoatRoughness,
  diffuseColor,
  dot,
  float,
  If,
  length,
  lightShadowMatrix,
  max,
  mix,
  normalize,
  normalView,
  normalWorld,
  positionViewDirection,
  positionWorld,
  roughness,
  saturate,
  shadow,
  smoothstep,
  step,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { GROUND_AO_STRENGTH } from '../ground-ao';
import { LAMP_PLANT, LAMP_THROUGH, skyGridCompiled } from '../world-shading';
import {
  canopyDark,
  canopyDarkByVertex,
  cloudShadow,
  cloudShadowNear,
  farSun,
  floorCover,
  floorCoverByVertex,
  pixelOf,
  canopyAt,
  nearWeight,
  roofAt,
  shIrradiance,
  skyGridAt,
  skyGridHere,
  terrainLight,
  trunkAt,
  worldMaps,
  ws,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

/**
 * The lights of the world for `WebGPURenderer`: what `SUN_TERMS`, `SKY_PROBE_PARS` and `lightsEnd` add to three's
 * WebGL light loop (engine/world-shading.ts), as light nodes and as a wrap round the lighting model.
 */

/** What the light nodes get from three while a material builds. */
export interface Ctx {
  irradiance: V3;
  radiance: V3;
  reflectedLight: {
    directDiffuse: V3;
    directSpecular: V3;
    indirectDiffuse: V3;
    indirectSpecular: V3;
  };
}
export const ctxOf = (b: NodeBuilder): Ctx => b.context as unknown as Ctx;
type Lights = { getLights(): Light[] };
type Building = NodeBuilder & {
  material: Material;
  object: { receiveShadow?: boolean };
  lightsNode: {
    setupDirectLight(b: NodeBuilder, l: LightingNode, d: object): void;
  };
};

/** The `defines` a material's GLSL is compiled with: the same switches steer its nodes. */
export const definesOf = (m: Material): Record<string, unknown> =>
  (m.defines as Record<string, unknown> | undefined) ?? {};

/** The daylight look (`USE_LIGHT_PROBES`): the sky's probe is in the scene. */
export function hasProbe(b: NodeBuilder): boolean {
  const lights = (b as unknown as { lightsNode?: Lights }).lightsNode;
  return !!lights
    ?.getLights()
    .some(
      (l) => (l as Light & { isLightProbeGrid?: boolean }).isLightProbeGrid,
    );
}

let grid: { a: V4; b: V3 } | null = null;
/** The sky grid at this vertex (one pair of varyings, whoever asks). */
const skyGrid = () => (grid ??= skyGridAt(positionWorld as unknown as V3));
/** How much the sky grid counts here (`WS_SKY_GRID`). */
const gridShare = (b: NodeBuilder): F =>
  (skyGridCompiled() && hasProbe(b) ? skyGrid().a.w : float(0)) as unknown as F;

/** What the sky and the sun get past the world at a point: all of it changes over metres. */
export interface WorldLight {
  /** The sun past clouds, hills and roofs, and by the far shadow map. */
  sun: F;
  far: F;
  /** The sky past the hills, the stand of trees round it, and what the ground's shade and a roof leave of it. */
  hills: F;
  stand: F;
  low: F;
}
/** `far`: where the far shadow map is read. */
export function worldLight(wp: V3, far: V3): WorldLight {
  const hills = terrainLight(wp).toVar();
  const dry = ws.dryN.greaterThan(0);
  const roof = (sun: number) =>
    dry.select(float(1).sub(roofAt(wp, float(sun))), 1);
  return {
    sun: cloudShadow(wp).mul(hills.x).mul(roof(1)) as F,
    far: farSun(far, vec3(0, 1, 0) as unknown as V3).x as unknown as F,
    hills: hills.y as unknown as F,
    stand: standAt(wp),
    low: groundShade(wp, wp.xz as unknown as V2, false).mul(roof(0)) as F,
  };
}

/** The light a plant on open ground gets from the world, worked out once for all of it (engine/gpu/blades.ts). */
export interface StandLight {
  /** The sun past clouds, hills, roofs and trunks, and by the far shadow map. */
  sun: F;
  far: F;
  /** How dark the baked tree shadows are where no shadow map reaches. */
  dark: F;
  /** The sky's glow on the ground there, and what hills, crowns, roofs and trunks leave of all the sky's light. */
  sky: V3;
  open: F;
}
/** The light of the plants a material draws, by its node material and by the one that was made from (the lights ask by that). */
export const standLights = new WeakMap<object, StandLight>();
/**
 * On ground with the normal `n` at `wp`; no lookup needs a pixel's own steps, so a compute pass may ask. A new term of the
 * world's light on the ground goes here too, or the tall grass on it stands out.
 */
export function standLight(wp: V3, n: V3): StandLight {
  const xz = wp.xz as unknown as V2;
  const hills = terrainLight(wp).toVar();
  const trunk = trunkAt(xz).toVar();
  const roof = (sun: number) =>
    ws.dryN.greaterThan(0).select(float(1).sub(roofAt(wp, float(sun))), 1);
  const far = farSun(wp, n).toVar();
  const grid = skyGridHere(wp);
  const a = grid.a.toVar() as unknown as V4;
  const under = ws.canopyAO.mul(
    smoothstep(0.05, 0.7, floorCoverByVertex(xz) as unknown as F),
  );
  return {
    sun: cloudShadowNear(wp)
      .mul(hills.x)
      .mul(roof(1))
      .mul(float(1).sub(trunk.mul(0.6))) as F,
    far: far.x as unknown as F,
    dark: canopyDarkByVertex(wp).mul(float(1).sub(far.y)) as unknown as F,
    sky: skyGlow(n, { a, b: grid.b }),
    open: mix(hills.y, 1, a.w)
      .mul(float(1).sub(under.mul(float(1).sub(a.w.mul(GRID_FLOOR)))))
      .mul(groundShade(wp, xz, true))
      .mul(roof(0))
      .mul(float(1).sub(trunk)) as unknown as F,
  };
}
/** The sky's probe (engine/sky-probe.ts) on a surface with the normal `n`, with the sky grid's changes to it. */
function skyGlow(n: V3, g: { a: V4; b: V3 } | null): V3 {
  const e = shIrradiance(n, ws.probe as never);
  const sky = g
    ? max(
        e.add(g.a.rgb.mul(0.886227)).add(dot(g.b, n.yzx).mul(1.023328)),
        e.mul(0.04),
      )
    : e;
  // (what a fog layer's air scatters back down)
  return sky.mul(ws.probeGain) as unknown as V3;
}

/** What a tree material hands the sun (its own crown's shade; trees/gpu/materials.ts). */
export interface SunHooks {
  /** The share of the sun that gets through its own crown, and whether this is a leaf (0..1). */
  self?: () => { t: F; leaf: F };
  /** The point the far shadow map is read at (out of its own crown). */
  shadowAt?: V3;
  /** The world's light here, already worked out by vertex (`worldLight`). */
  world?: WorldLight;
  /** Light through the leaves: added after the sun's own (`FOLIAGE_TERM`). */
  after?: (p: {
    color: V3;
    sun: V3;
    seen: F;
    direction: V3;
    light: Ctx['reflectedLight'];
    probe: boolean;
  }) => void;
}
export const sunHooks = new WeakMap<object, SunHooks>();

/** What a material does with the lamps' light (engine/gpu/cars.ts `RallySpotLightNode`), by the builder's material: its source. */
export interface LampHooks {
  /** Where the surface really is (world), if not where its mesh is. */
  at?: V3;
  /** The light its normal gets (a cosine), from the direction to the lamp (view space) and the lamp (world). */
  light: (toLamp: V3, lamp: V3) => F;
}
export const lampHooks = new WeakMap<object, LampHooks>();

/** The share of a lamp's light a material's own colour sends back (a wet road mirrors most of it away from the driver). */
export const lampBack = new WeakMap<object, () => F>();

/** Upright plants at `at` in a lamp's light (`wsLampPlant`). */
export const plantLamp = (at: V3): LampHooks => ({
  at,
  light: (_toLamp, lamp) => {
    const a = normalize(lamp.xz.sub(at.xz));
    const eye = normalize(cameraPosition.xz.sub(at.xz));
    const same = dot(a, eye).mul(0.5).add(0.5).toVar();
    return mix(LAMP_THROUGH, 1, same.mul(same)).mul(LAMP_PLANT) as unknown as F;
  },
});

/** The sun: clouds, hills, roofs, the near and far shadow maps, the baked canopy past them. */
export class RallySunLightNode extends DirectionalLightNode {
  static get type() {
    return 'RallySunLightNode';
  }

  setup(builder: NodeBuilder): undefined {
    const b = builder as Building;
    const self = this as unknown as {
      light: DirectionalLight;
      colorNode: V3;
      shadowNode: LightingNode | null;
      setupDirect(b: NodeBuilder): { lightDirection: V3; lightColor: V3 };
    };
    const light = self.light;
    const casts =
      light.castShadow &&
      !!b.object.receiveShadow &&
      (b.renderer as unknown as { shadowMap: { enabled: boolean } }).shadowMap
        .enabled;
    if (casts) {
      self.shadowNode ??= shadow(light) as unknown as LightingNode;
    }
    const defs = definesOf(b.material);
    const hooks = sunHooks.get(b.material) ?? {};
    const probe = hasProbe(b);
    const { lightDirection, lightColor } = self.setupDirect(b);
    const wp = positionWorld as unknown as V3;
    const color = vec3(lightColor).toVar('wsSunLight') as unknown as V3 & {
      mulAssign(v: unknown): void;
    };
    const { world } = hooks;
    const stand = standLights.get(b.material);
    if (world || stand) color.mulAssign((world ?? stand)!.sun);
    else {
      color.mulAssign(cloudShadow(wp));
      If(ws.dryN.greaterThan(0), () => {
        color.mulAssign(float(1).sub(roofAt(wp, float(1))));
      });
      // (the hills' baked shadows go over the maps too: a ridge outside a map's box casts into neither)
      color.mulAssign(terrainLight(wp).x);
    }
    const sun = vec3(color).toVar('wsSunC') as unknown as V3;
    if (hooks.self) {
      const s = hooks.self();
      let t = s.t;
      if (probe) {
        t = t.mul(mix(ws.leafSun, 1, t)) as F;
        color.mulAssign(mix(float(1), ws.leafLit, s.leaf));
      }
      color.mulAssign(t);
    } else if ('RALLY_LEAVES' in defs && probe) color.mulAssign(ws.leafLit);
    const seen = float(1).toVar('wsSunVis') as unknown as F & {
      assign(v: unknown): void;
    };
    let covered: F = float(0) as unknown as F;
    if (casts) {
      const coord = (lightShadowMatrix(light) as unknown as Node4).mul(
        vec4(wp, 1),
      ) as unknown as V4;
      const c = coord.xyz as unknown as V3;
      const near = nearWeight(c, wp, float(0)).toVar('wsNearW');
      const far = vec2(1, 0).toVar('wsFarV');
      if (world || stand) far.x.assign((world ?? stand)!.far);
      else
        If(nearWeight(c, wp, float(1)).lessThan(1), () => {
          far.assign(
            farSun(hooks.shadowAt ?? wp, normalWorld as unknown as V3),
          );
        });
      seen.assign(mix(far.x, float(self.shadowNode as unknown as F), near));
      covered = max(near, far.y) as F;
    }
    color.mulAssign(seen);
    if ('RALLY_GROUND' in defs && !('RALLY_NO_CANOPY' in defs))
      color.mulAssign(
        float(1).sub(
          float(1)
            .sub(covered)
            .mul(
              stand?.dark ?? canopyDark(wp, pixelOf(wp.xz as unknown as V2)),
            ),
        ),
      );
    b.lightsNode.setupDirectLight(b, this as unknown as LightingNode, {
      lightDirection,
      lightColor: color,
    });
    const reflected = ctxOf(b).reflectedLight;
    if (hooks.after)
      hooks.after({
        color,
        sun,
        seen,
        direction: lightDirection,
        light: reflected,
        probe,
      });
    else if ('RALLY_FOLIAGE' in defs) {
      const back = saturate(
        dot(positionViewDirection.negate(), lightDirection),
      ).toVar();
      add(
        reflected.directDiffuse,
        color.mul(diffuseColor.rgb).mul(
          back
            .mul(back)
            .mul(back)
            .mul(Number(defs.RALLY_FOLIAGE) || 1),
        ),
      );
    }
    return undefined;
  }

  disposeShadow(): void {
    const self = this as unknown as {
      shadowNode: { dispose(): void } | null;
      needsUpdate: boolean;
    };
    if (!self.shadowNode) return;
    self.shadowNode.dispose();
    self.shadowNode = null;
    self.needsUpdate = true;
  }
}
type Node4 = { mul(v: unknown): unknown };
const add = (to: V3, v: unknown) =>
  (to as unknown as { addAssign(v: unknown): void }).addAssign(v);
const scale = (to: V3, v: unknown) =>
  (to as unknown as { mulAssign(v: unknown): void }).mulAssign(v);

/** The sky's probe (engine/sky-probe.ts) with the sky grid's changes to it. */
export class SkyProbeNode extends LightingNode {
  static get type() {
    return 'SkyProbeNode';
  }
  constructor(readonly light: Light) {
    super();
  }
  getHash(): string {
    return this.light.uuid;
  }
  setup(builder: NodeBuilder): undefined {
    const stand = standLights.get((builder as Building).material);
    add(
      ctxOf(builder).irradiance,
      stand
        ? stand.sky
        : skyGlow(
            normalWorld as unknown as V3,
            skyGridCompiled() ? skyGrid() : null,
          ),
    );
    return undefined;
  }
}

/** Fill lights: diffuse only (the env map has the sky's reflections, `getIndirectLightRadiance` in world-shading.ts). */
export class RallyHemisphereLightNode extends HemisphereLightNode {
  static get type() {
    return 'RallyHemisphereLightNode';
  }
  setup(builder: NodeBuilder): undefined {
    const self = this as unknown as {
      colorNode: V3;
      groundColorNode: V3;
      lightDirectionNode: V3;
    };
    add(
      ctxOf(builder).irradiance,
      mix(
        self.groundColorNode,
        self.colorNode,
        dot(normalWorld, self.lightDirectionNode).mul(0.5).add(0.5),
      ),
    );
    return undefined;
  }
}
export class RallyAmbientLightNode extends AmbientLightNode {
  static get type() {
    return 'RallyAmbientLightNode';
  }
  setup(builder: NodeBuilder): undefined {
    add(
      ctxOf(builder).irradiance,
      (this as unknown as { colorNode: V3 }).colorNode,
    );
    return undefined;
  }
}

/** The env map: its diffuse light at `setEnvDiffuse`'s share, reflections in full. */
export class RallyEnvironmentNode extends EnvironmentNode {
  static get type() {
    return 'RallyEnvironmentNode';
  }
  /** Changes the reflected sky (the car's surroundings, engine/gpu/cars.ts): what is reflected off `normal` at `rough`. */
  reflect?: (radiance: V3, normal: V3, rough: F) => V3;
  /** The share of the sky's diffuse light it gets (`envMapIntensity`, by vertex). */
  share?: F;
  setup(builder: NodeBuilder): undefined {
    const c = ctxOf(builder);
    const light = vec3(c.irradiance).toVar();
    const seen = this.reflect ? vec3(c.radiance).toVar() : null;
    super.setup(builder);
    const share = float(1).sub(ws.envCut);
    (c.irradiance as unknown as { assign(v: unknown): void }).assign(
      mix(light, c.irradiance, this.share ? share.mul(this.share) : share),
    );
    if (!seen || !this.reflect) return undefined;
    (c.radiance as unknown as { assign(v: unknown): void }).assign(
      seen.add(
        this.reflect(
          c.radiance.sub(seen) as unknown as V3,
          normalView as unknown as V3,
          roughness as unknown as F,
        ),
      ),
    );
    const coat = (
      builder.context as unknown as {
        lightingModel: { clearcoatRadiance?: V3 | null };
      }
    ).lightingModel.clearcoatRadiance;
    if (coat)
      (coat as unknown as { assign(v: unknown): void }).assign(
        this.reflect(
          coat,
          clearcoatNormalView as unknown as V3,
          clearcoatRoughness as unknown as F,
        ),
      );
    return undefined;
  }
}

/** What a material does with the sky it reflects, and its share of the sky's diffuse light. */
export const skyOf = new WeakMap<
  object,
  Pick<RallyEnvironmentNode, 'reflect' | 'share'>
>();

/** Share of the crowns' cut the sky grid's probes make themselves (`SKY_GRID_FLOOR`). */
const GRID_FLOOR = 0.85;

/** How much of a stand of trees is round a point (0..1). */
function standAt(wp: V3): F {
  const u = wp.xz.sub(ws.canopyMap.xy).mul(ws.canopyMap.zw).toVar();
  const inside = ws.canopyMap.z
    .greaterThan(0)
    .and(u.x.greaterThan(0))
    .and(u.y.greaterThan(0))
    .and(u.x.lessThan(1))
    .and(u.y.lessThan(1));
  const cover = worldMaps.canopy.sample(u).level(float(3)) as unknown as V4;
  return inside.select(smoothstep(0.15, 0.85, cover.g), 0) as unknown as F;
}

/** What the baked ground shade (engine/ground-ao.ts) leaves of the sky's light, looked up at `xz`. */
function groundShade(wp: V3, xz: V2, ground: boolean): F {
  const out = float(1).toVar();
  If(ws.groundAOMap.w.notEqual(0), () => {
    const u = xz.sub(ws.groundAOMap.xy).mul(ws.groundAOMap.z).toVar();
    const e = u.mul(2).sub(1).abs();
    const k = float(1)
      .sub(smoothstep(0.75, 0.95, max(e.x, e.y)))
      .toVar();
    If(k.greaterThan(0), () => {
      const t = worldMaps.groundAO.sample(u).level(float(0)) as unknown as V4;
      if (!ground)
        k.mulAssign(float(1).sub(smoothstep(0.05, 0.6, wp.y.sub(t.g))));
      out.assign(mix(1, t.r, ws.groundAOMap.w.abs().mul(k)));
    });
  });
  return out as unknown as F;
}

/** The sky light a place gets: hills, woods, the things round it, roofs (`lightsEnd`). */
function indirectTerms(b: NodeBuilder, node: NodeMaterial): void {
  const defs = definesOf(node);
  const light = ctxOf(b).reflectedLight;
  const stand = standLights.get(node);
  // (not where `?groundao=-1` shows the ground's shade alone)
  if (stand && GROUND_AO_STRENGTH >= 0) {
    scale(light.indirectDiffuse, stand.open);
    return;
  }
  const wp = positionWorld as unknown as V3;
  const share = gridShare(b);
  const ground = 'RALLY_GROUND' in defs;
  const world = sunHooks.get(node)?.world;
  if (world) {
    const open = float(1).sub(
      world.stand.mul(mix(ws.skyVis.y, ws.skyVis.z, saturate(normalWorld.y))),
    );
    const vis = hasProbe(b)
      ? ws.skyVis.x
          .greaterThan(0)
          .select(mix(world.hills.mul(open), 1, share).mul(ws.skyVis.w), 1)
      : float(1);
    scale(light.indirectDiffuse, vis.mul(world.low));
    return;
  }
  if (ground) {
    const px = pixelOf(wp.xz as unknown as V2);
    scale(light.indirectDiffuse, mix(terrainLight(wp).y, 1, share));
    if (!('RALLY_NO_FLOOR_SHADE' in defs)) {
      If(ws.canopyAO.greaterThan(0), () => {
        const under = ws.canopyAO
          .mul(smoothstep(0.05, 0.7, floorCover(wp.xz as unknown as V2, px)))
          .toVar();
        scale(
          light.indirectDiffuse,
          float(1).sub(under.mul(float(1).sub(share.mul(GRID_FLOOR)))),
        );
        scale(light.indirectSpecular, float(1).sub(under));
      });
      If(ws.trunkK.greaterThan(0), () => {
        const t = trunkAt(wp.xz as unknown as V2).toVar();
        scale(light.indirectDiffuse, float(1).sub(t));
        scale(light.indirectSpecular, float(1).sub(t));
        scale(light.directDiffuse, float(1).sub(t.mul(0.6)));
      });
    }
  } else if (hasProbe(b)) {
    const vis = float(1).toVar();
    If(ws.skyVis.x.greaterThan(0), () => {
      If(share.lessThan(0.999), () => {
        vis.assign(terrainLight(wp).y);
        vis.mulAssign(
          float(1).sub(
            standAt(wp).mul(
              mix(ws.skyVis.y, ws.skyVis.z, saturate(normalWorld.y)),
            ),
          ),
        );
        vis.assign(mix(vis, 1, share));
      });
      if (
        'TREE_SPRITE' in defs ||
        'TREE_IMPOSTOR' in defs ||
        'RALLY_LEAVES' in defs
      )
        vis.mulAssign(ws.skyVis.w);
    });
    scale(light.indirectDiffuse, vis);
  }
  If(ws.groundAOMap.w.notEqual(0), () => {
    const at = ground
      ? wp.xz
      : wp.xz.add((normalWorld as unknown as V3).xz.mul(0.25));
    const v = groundShade(wp, at as unknown as V2, ground).toVar();
    scale(light.indirectDiffuse, v);
    scale(light.indirectSpecular, mix(1, v, 0.5));
    // `?groundao=-1`: the occlusion alone, grey.
    if (GROUND_AO_STRENGTH < 0) {
      for (const part of [
        light.directDiffuse,
        light.directSpecular,
        light.indirectSpecular,
      ])
        scale(part, float(0));
      scale(light.indirectDiffuse, float(0));
      light.indirectDiffuse.addAssign(v.mul(0.25));
    }
  });
  If(ws.dryN.greaterThan(0), () => {
    const roof = roofAt(wp, float(0)).toVar();
    scale(light.indirectDiffuse, float(1).sub(roof));
    scale(light.indirectSpecular, float(1).sub(roof));
  });
}

/** How much the sky grid counts here, for a material's own `lightEnd` terms. */
export { gridShare };

/** What a material adds at the end of its lighting (`lights_fragment_end` of its own hook). */
export const lightEnd = new WeakMap<
  object,
  ((light: Ctx['reflectedLight'], b: NodeBuilder) => void)[]
>();

/** Wrap a lit material's lighting model with the world's sky terms. */
export function dressModel(model: LightingModel, node: NodeMaterial): void {
  const direct = model.direct.bind(model);
  model.direct = (light, b) => {
    const { lightNode, lightColor } = light as unknown as {
      lightNode: { light: Light };
      lightColor: V3;
    };
    if (!(lightNode.light as SpotLight).isSpotLight) return direct(light, b);
    // A lamp lights a small part of the picture: past it nothing is worked out. The sums start before the `If`: first used
    // inside, each lamp would start them again from 0.
    const { directDiffuse, directSpecular } = light.reflectedLight;
    const { clearcoatSpecularDirect: coat, sheenSpecularDirect: sheen } =
      model as unknown as Record<string, V3 | null>;
    for (const sum of [directDiffuse, directSpecular, coat, sheen])
      (sum as V3 | null)?.addAssign(0);
    const color = vec3(lightColor).toVar();
    const back = lampBack.get(node);
    If(max(color.r, max(color.g, color.b)).greaterThan(0), () => {
      const before = back && vec3(directDiffuse as unknown as V3).toVar();
      direct({ ...light, lightColor: color } as typeof light, b);
      if (back && before)
        (directDiffuse as unknown as { assign(v: unknown): void }).assign(
          mix(before, directDiffuse as unknown as V3, back()),
        );
    });
  };
  const own = model.indirect.bind(model);
  model.indirect = (b: NodeBuilder) => {
    own(b);
    indirectTerms(b, node);
    for (const f of lightEnd.get(node) ?? []) f(ctxOf(b).reflectedLight, b);
  };
}

/** The far forest painted on the ground: the colour under the canopy past the last trees (`wsForest`). */
export function forestShare(wp: V3): F {
  const xz = wp.xz as unknown as V2;
  const d = canopyAt(xz, pixelOf(xz));
  const on = step(1e-6, ws.forest.w).mul(step(1e-6, ws.shadowBox.w));
  return clamp(d.mul(1.5), 0, 1)
    .mul(
      smoothstep(
        ws.forest.w.mul(0.75),
        max(ws.forest.w, 1e-3),
        length(wp.xz.sub(cameraPosition.xz)),
      ),
    )
    .mul(on) as F;
}
