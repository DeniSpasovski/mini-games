import { lookupSteps } from '../../../../shared/gpu/renderer';
import type { F, V2, V3, V4 } from '../../../../shared/gpu/types';
import {
  Color,
  Data3DTexture,
  DataTexture,
  DepthTexture,
  LinearFilter,
  NearestFilter,
  RenderTarget,
  type Texture,
  type Vector2,
  type Vector3,
  type Vector4,
} from 'three';
import type { Node } from 'three/webgpu';
import {
  abs,
  Break,
  cameraPosition,
  clamp,
  Continue,
  cos,
  dot,
  exp,
  float,
  int,
  ivec2,
  floor,
  Fn,
  fract,
  If,
  length,
  Loop,
  max,
  min,
  mix,
  mod,
  normalize,
  renderGroup,
  toneMappingExposure,
  sin,
  smoothstep,
  step,
  texture,
  texture3D,
  uniform,
  uniformArray,
  uniformTexture,
  vec2,
  vec3,
  vec4,
  log2,
} from 'three/tsl';
import { treeLook } from '../../trees/gpu/look';
import {
  GRID_TILES,
  PROBE_CELL,
  PROBE_HIGH,
  PROBE_LOW,
  TILE_PROBES,
} from '../../world/sky-bake';
import {
  DRY_ZONES,
  GAP_FADE,
  PORTAL_LIGHT,
  worldUniforms,
  PLANT_FROM,
  PLANT_LEAF_COLOUR,
  PLANT_STEP,
} from '../world-shading';

/**
 * The shared world shading (engine/world-shading.ts) for `WebGPURenderer`: the same terms as node functions, on the same
 * uniform objects, so everything that sets a `ws*` value drives both renderers. The GLSL there documents each term; the
 * comments here only say what differs.
 */

export type { F, V2, V3, V4 };

/** A `{ value }` the game sets (a hook's uniform), read again at every render. */
export function uniformOf(u: { value: unknown }, type: 'float'): F;
export function uniformOf(u: { value: unknown }, type: 'vec2'): V2;
export function uniformOf(u: { value: unknown }, type: 'vec3'): V3;
export function uniformOf(u: { value: unknown }, type: 'vec4'): V4;
export function uniformOf(u: { value: unknown }, type: 'mat4'): Node<'mat4'>;
export function uniformOf(u: { value: unknown }, type: string): Node {
  void type;
  // (in the group read once a render: three re-uploads an object's own uniforms only when the object itself changed)
  return uniform(u.value as Vector4)
    .setGroup(renderGroup)
    .onRenderUpdate(() => u.value as Vector4) as unknown as Node;
}

type Uniforms = typeof worldUniforms;
type Key = keyof Uniforms;
type KeyOf<T> = {
  [K in Key]: Uniforms[K]['value'] extends T ? K : never;
}[Key];

/** A shared value, read again at every render (in the uniform buffer all materials of a render share). */
const f = (k: KeyOf<number>): F =>
  uniform(0)
    .setGroup(renderGroup)
    .onRenderUpdate(() => worldUniforms[k].value) as unknown as F;
const obj = <T>(k: Key): T =>
  uniform(worldUniforms[k].value as Vector4)
    .setGroup(renderGroup)
    .onRenderUpdate(() => worldUniforms[k].value as Vector4) as unknown as T;
const v2 = (k: KeyOf<Vector2>): V2 => obj<V2>(k);
const v3 = (k: KeyOf<Vector3 | Color>): V3 => obj<V3>(k);
const v4 = (k: KeyOf<Vector4>): V4 => obj<V4>(k);
void v2;

export const ws = {
  time: f('wsTime'),
  sunDir: v3('wsSunDir'),
  cloud: v4('wsCloud'),
  sunGaps: v3('wsSunGaps'),
  wind: v4('wsWind'),
  /** The car the sitting crowd follows: x / z, on, how far it is seen from. */
  watch: v4('wsWatch'),
  fog: v4('wsFog'),
  fogBase: f('wsFogBase'),
  /** 0 = no puddles drawn. */
  puddles: f('wsPuddles'),
  fogLayer: v4('wsFogLayer'),
  fogLayerColor: v3('wsFogLayerColor'),
  haze: v4('wsHaze'),
  hazeSun: v4('wsHazeSun'),
  hazeLobe: v3('wsHazeLobe'),
  aerial: v4('wsAerial'),
  canopyMap: v4('wsCanopyMap'),
  canopyLocalMap: v4('wsCanopyLocalMap'),
  canopyAO: f('wsCanopyAO'),
  canopyGaps: f('wsCanopyGaps'),
  trunkMap: v4('wsTrunkMap'),
  trunkK: f('wsTrunkK'),
  groundAOMap: v4('wsGroundAOMap'),
  skyVis: v4('wsSkyVis'),
  leafSun: f('wsLeafSun'),
  leafThru: f('wsLeafThru'),
  leafLit: f('wsLeafLit'),
  plant: f('wsPlant'),
  plantKeep: v4('wsPlantKeep'),
  plantLight: f('wsPlantLight'),
  terrainMap: v4('wsTerrainMap'),
  terrainK: v3('wsTerrainK'),
  shadowBox: v4('wsShadowBox'),
  near: v3('wsNear'),
  far: v4('wsFar'),
  farDisc: v4('wsFarDisc'),
  farMatrix: obj<Node<'mat4'>>('wsFarMatrix'),
  forest: v4('wsForest'),
  envCut: f('wsEnvCut'),
  lamp: f('wsLamp'),
  head: v3('wsHead'),
  headPos: v3('wsHeadPos'),
  headDir: v3('wsHeadDir'),
  carUp: v3('wsCarUp'),
  wet: v4('wsWet'),
  drying: uniformOf(worldUniforms.wsDrying, 'float'),
  dryN: uniform(0, 'int')
    .setGroup(renderGroup)
    .onRenderUpdate(() => worldUniforms.wsDryN.value) as unknown as Node<'int'>,
  treeLine: uniformArray(worldUniforms.wsTreeLine.value, 'vec4').setGroup(
    renderGroup,
  ),
  treeTone: v4('wsTreeTone'),
  dryA: uniformArray(worldUniforms.wsDryA.value, 'vec4').setGroup(renderGroup),
  dryB: uniformArray(worldUniforms.wsDryB.value, 'vec4').setGroup(renderGroup),
  probeGain: f('wsProbeGain'),
  probe: uniformArray(worldUniforms.wsProbe.value, 'vec3').setGroup(
    renderGroup,
  ),
  skyGridAt: v4('wsSkyGridAt'),
};

// --- textures -----------------------------------------------------------------------------

/**
 * The stand-ins until a stage's own textures arrive. Smooth, as those are: three compiles a lookup by the texture it
 * finds while a shader builds, and a texel fetch in a shared function reads the map's first texel for good.
 */
const smooth = <T extends Texture>(t: T): T => {
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
};
const blank = smooth(new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1));
/** The macro noise's mean while it loads. */
const grey = smooth(
  new DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1),
);
const blankDepth = new DepthTexture(1, 1);
blankDepth.minFilter = blankDepth.magFilter = NearestFilter;
// (a depth texture of no target counts as multisampled on a canvas with MSAA)
new RenderTarget(1, 1).depthTexture = blankDepth;
const blankGrid = smooth(new Data3DTexture(new Uint8Array(4), 1, 1, 1));

// (never merged: two of them may hold the same blank while a shader builds, and their own texture later)
const maps = {
  macro: uniformTexture(grey),
  canopy: uniformTexture(blank),
  canopyLocal: uniformTexture(blank),
  terrain: uniformTexture(blank),
  groundAO: uniformTexture(blank),
  farShadow: uniformTexture(blankDepth),
  skyGrid: texture3D(blankGrid),
};
const mapKeys: [keyof typeof maps, Key, Texture][] = [
  ['macro', 'wsMacro', grey],
  ['canopy', 'wsCanopy', blank],
  ['canopyLocal', 'wsCanopyLocal', blank],
  ['terrain', 'wsTerrain', blank],
  ['groundAO', 'wsGroundAO', blank],
  ['farShadow', 'wsFarShadow', blankDepth],
  ['skyGrid', 'wsSkyGrid', blankGrid],
];

type MapNode = ReturnType<typeof texture>;
const given = new Map<{ value: unknown }, { node: MapNode; none: Texture }>();

/** The texture of a `{ value }` the game sets, whichever it holds at the time (one node per `{ value }`). */
export function mapOf(u: { value: unknown }, none: Texture = blank): MapNode {
  let g = given.get(u);
  if (!g) {
    g = { node: uniformTexture((u.value as Texture | null) ?? none), none };
    given.set(u, g);
  }
  return g.node;
}

/**
 * Hand the shared textures to the node materials (before a render: they arrive and get replaced as a stage loads, the
 * baked terrain light while the car drives). True when one is another than before.
 */
export function syncWorldTextures(): boolean {
  let swapped = false;
  const put = (node: { value: unknown }, t: Texture) => {
    if (node.value === t) return;
    node.value = t;
    swapped = true;
  };
  for (const [name, key, none] of mapKeys) {
    const t = (worldUniforms[key].value as Texture | null) ?? none;
    put(maps[name] as unknown as { value: Texture }, t);
  }
  for (const [u, g] of given)
    put(g.node, (u.value as Texture | null) ?? g.none);
  return swapped;
}
export const worldMaps = maps;

const lod = (t: (typeof maps)['macro'], uv: V2, level: number | F): V4 =>
  t.sample(uv).level(float(level as number)) as unknown as V4;

/**
 * The ground one pixel covers (m, world xz: right, then down). The maps of crowns and noise are read as blurred as that
 * asks, or far hills shimmer; taken before any branch, the lookups may then sit anywhere.
 */
export const pixelOf = (xz: V2): V4 =>
  vec4(...lookupSteps(xz)).toVar() as unknown as V4;
/** (`px` null: a lookup by vertex, the map as it is) */
const blurred = (
  t: (typeof maps)['macro'],
  uv: V2,
  px: V4 | null,
  k: V2,
): V4 =>
  px
    ? (t.sample(uv).grad(px.xy.mul(k), px.zw.mul(k)) as unknown as V4)
    : lod(t, uv, 0);

// --- the light over the ground ------------------------------------------------------------

/** x the sun past the hills, y the sky in view; 1 = clear (`wsTerrainLight`). */
export const terrainLight = Fn(([wp]: [V3]) => {
  const out = vec2(1).toVar();
  If(ws.terrainK.x.greaterThan(0), () => {
    const t = lod(
      maps.terrain,
      wp.xz.sub(ws.terrainMap.xy).mul(ws.terrainMap.zw),
      0,
    );
    const sun = clamp(
      wp.y.sub(ws.terrainK.z).sub(t.r).div(max(t.b, 1e-3)).add(0.5),
      0,
      1,
    );
    out.assign(mix(vec2(1), vec2(sun, t.g), ws.terrainK.xy));
  });
  return out;
}).setLayout({
  name: 'wsTerrainLight',
  type: 'vec2',
  inputs: [{ name: 'wp', type: 'vec3' }],
});

/** How open a cloud deck is where its noise is `n`, for ground `far` m from the camera (`GAP_GLSL`). */
const deckGap = (n: F, far: F) =>
  float(1)
    .sub(smoothstep(ws.sunGaps.y.sub(0.06), ws.sunGaps.y.add(0.04), n))
    .mul(smoothstep(ws.sunGaps.z, ws.sunGaps.z.add(GAP_FADE), far));

/** Sun visibility under the clouds, 1 = clear; over 1 where a gap in a deck lets the full sun through (`far`: `deckGap`). */
const clouds = (wp: V3, far: F) => {
  const p = wp.xz
    .add(ws.sunDir.xz.div(max(ws.sunDir.y, 0.2)).mul(ws.cloud.w))
    .sub(ws.wind.xy.mul(ws.time));
  // (noise of hundreds of metres: level 0 everywhere, so the lookup may sit anywhere)
  const n = lod(maps.macro, p.mul(ws.cloud.z), 0)
    .r.mul(0.7)
    .add(lod(maps.macro, p.mul(ws.cloud.z).mul(3.7).add(0.37), 0).r.mul(0.3));
  const t = float(0.72).sub(ws.cloud.y.mul(0.4));
  const sun = float(1).sub(
    ws.cloud.x.mul(smoothstep(t.sub(0.05), t.add(0.07), n)),
  );
  const gap = deckGap(n, far);
  return mix(sun, ws.sunGaps.x, gap.mul(step(1e-4, ws.sunGaps.x)));
};
export const cloudShadow = Fn(([wp]: [V3]) =>
  clouds(wp, length(wp.xz.sub(cameraPosition.xz)) as unknown as F),
);
/** The same near the camera, for a compute pass (it has no camera). */
export const cloudShadowNear = Fn(([wp]: [V3]) =>
  clouds(wp, float(0) as unknown as F),
);
/** The most `cloudShadow` can be. */
export const sunMost = (): F => max(ws.sunGaps.x, 1) as unknown as F;

/**
 * The cloud deck along a view ray (`SKY_GAP` in engine/world-shading.ts): x how open it is (the gaps stand above the
 * patches of sun they make on the land), y how thick. `pixel` = the angle of a pixel (the sky is far); `ragged` = the
 * billows that break the edges up, from metres on the deck and metres a pixel there.
 */
export const skyDeck = (dir: V3, pixel: F, ragged: (p: V2, px: F) => F): V2 => {
  const dy = max(dir.y, 0.02).toVar();
  const reach = dir.xz.div(dy).mul(ws.cloud.w).toVar();
  const at = cameraPosition.xz.add(reach).sub(ws.wind.xy.mul(ws.time)).toVar();
  const px = pixel.mul(ws.cloud.w).div(dy.mul(dy)).toVar();
  // (a deck without gaps: banks of its own size)
  const scale = mix(1 / 2200, ws.cloud.z, step(1e-4, ws.sunGaps.x)).toVar();
  const p = at.mul(scale).toVar();
  const level = log2(max(px.mul(scale).mul(256), 1)).toVar();
  const n = lod(maps.macro, p, level)
    .r.mul(0.7)
    .add(lod(maps.macro, p.mul(3.7).add(0.37), level.add(1.89)).r.mul(0.3))
    .add(ragged(at as unknown as V2, px as unknown as F))
    .toVar();
  const sun = ws.sunDir.xz.div(max(ws.sunDir.y, 0.2)).mul(ws.cloud.w);
  return vec2(
    deckGap(n as unknown as F, length(reach.sub(sun)) as unknown as F).mul(
      smoothstep(0.06, 0.42, dir.y),
    ),
    smoothstep(0.3, 0.72, n),
  ) as unknown as V2;
};

/** Where the finer canopy window counts: its uv and weight (0 = not here). */
const localWindow = (xz: V2) => {
  const lu = xz.sub(ws.canopyLocalMap.xy).mul(ws.canopyLocalMap.zw).toVar();
  const lw = float(1)
    .sub(smoothstep(0.38, 0.48, max(abs(lu.x.sub(0.5)), abs(lu.y.sub(0.5)))))
    .mul(step(1e-9, ws.canopyLocalMap.z))
    .toVar();
  return { uv: vec2(lu.x, lu.y.mul(0.5)), lw };
};

/** How dark the baked tree shadows are (0 = none). */
const dark = (wp: V3, px: V4 | null): F => {
  const out = float(0).toVar();
  If(ws.shadowBox.w.greaterThan(0), () => {
    const d = blurred(
      maps.canopy,
      wp.xz.sub(ws.canopyMap.xy).mul(ws.canopyMap.zw),
      px,
      ws.canopyMap.zw as unknown as V2,
    ).r.toVar();
    const str = ws.shadowBox.w.toVar();
    const { uv, lw } = localWindow(wp.xz);
    If(lw.greaterThan(0), () => {
      d.assign(mix(d, lod(maps.canopyLocal, uv, 0).r, lw));
      str.assign(mix(str, min(str.mul(1.4), 0.9), lw));
    });
    If(ws.canopyGaps.greaterThan(0).and(d.greaterThan(0)), () => {
      const g = blurred(
        maps.macro,
        wp.xz.mul(0.5).add(0.29),
        px,
        vec2(0.5) as unknown as V2,
      ).r;
      d.mulAssign(
        float(1).sub(ws.canopyGaps.mul(0.8).mul(smoothstep(0.72, 0.8, g))),
      );
    });
    out.assign(str.mul(d));
  });
  return out;
};
export const canopyDark = Fn(([wp, px]: [V3, V4]) => dark(wp, px)).setLayout({
  name: 'wsCanopyDark',
  type: 'float',
  inputs: [
    { name: 'wp', type: 'vec3' },
    { name: 'px', type: 'vec4' },
  ],
});
export const canopyDarkByVertex = Fn(([wp]: [V3]) => dark(wp, null));

/** Trunk feet: the ring of shut-out sky round a tree's trunk. */
export const trunkAt = Fn(([xz]: [V2]) => {
  const out = float(0).toVar();
  If(ws.trunkK.greaterThan(0), () => {
    const tu = xz.sub(ws.trunkMap.xy).mul(ws.trunkMap.zw).toVar();
    const inside = tu.x
      .greaterThan(0)
      .and(tu.y.greaterThan(0))
      .and(tu.x.lessThan(1))
      .and(tu.y.lessThan(1));
    If(inside, () => {
      out.assign(
        ws.trunkK.mul(
          lod(
            maps.canopyLocal,
            vec2(tu.x, clamp(tu.y, 0.002, 0.998).mul(0.5).add(0.5)),
            0,
          ).r,
        ),
      );
    });
  });
  return out;
}).setLayout({
  name: 'wsTrunkAt',
  type: 'float',
  inputs: [{ name: 'xz', type: 'vec2' }],
});

/** How much canopy stands over a point (0..1), for the forest painted on far ground. */
export const canopyAt = (xz: V2, px: V4): F =>
  blurred(
    maps.canopy,
    xz.sub(ws.canopyMap.xy).mul(ws.canopyMap.zw) as unknown as V2,
    px,
    ws.canopyMap.zw as unknown as V2,
  ).r as F;

/** Where tree crowns stand over the ground (0..1). */
const crowns = (xz: V2, px: V4 | null): F => {
  const d = blurred(
    maps.canopy,
    xz.sub(ws.canopyMap.xy).mul(ws.canopyMap.zw),
    px,
    ws.canopyMap.zw as unknown as V2,
  ).g.toVar();
  const { uv, lw } = localWindow(xz);
  If(lw.greaterThan(0), () => {
    d.assign(mix(d, lod(maps.canopyLocal, uv, 0).g, lw));
  });
  return d;
};
export const canopyCover = Fn(([xz, px]: [V2, V4]) => crowns(xz, px)).setLayout(
  {
    name: 'wsCanopyCover',
    type: 'float',
    inputs: [
      { name: 'xz', type: 'vec2' },
      { name: 'px', type: 'vec4' },
    ],
  },
);
export const canopyCoverByVertex = Fn(([xz]: [V2]) => crowns(xz, null));

/** Hash 0..1 of a lattice point. */
export const floorHash = Fn(([p]: [V2]) => {
  const q = fract(p.xyx.mul(0.1031)).toVar();
  q.addAssign(dot(q, q.yzx.add(33.33)));
  return fract(q.x.add(q.y).mul(q.z));
}).setLayout({
  name: 'wsFloorHash',
  type: 'float',
  inputs: [{ name: 'p', type: 'vec2' }],
});

/** Value noise 0..1 on a 1 m lattice. */
export const floorNoise = Fn(([p]: [V2]) => {
  const i = floor(p).toVar();
  const r = fract(p).toVar();
  const s = r
    .mul(r)
    .mul(float(3).sub(r.mul(2)))
    .toVar();
  return mix(
    mix(floorHash(i), floorHash(i.add(vec2(1, 0))), s.x),
    mix(floorHash(i.add(vec2(0, 1))), floorHash(i.add(1)), s.x),
    s.y,
  );
}).setLayout({
  name: 'wsFloorNoise',
  type: 'float',
  inputs: [{ name: 'p', type: 'vec2' }],
});

/** The road shaders' own hash and value noise (`ROAD_NOISE`, world/road-wear.ts): their marks lie where they always did. */
export const roadHash = Fn(([p]: [V2]) => {
  const q = fract(p.mul(vec2(123.34, 456.21))).toVar();
  q.addAssign(dot(q, q.add(45.32)));
  return fract(q.x.mul(q.y));
}).setLayout({
  name: 'rsHash',
  type: 'float',
  inputs: [{ name: 'p', type: 'vec2' }],
});
export const roadNoise = Fn(([p]: [V2]) => {
  const i = floor(p).toVar();
  const r = fract(p).toVar();
  const s = r
    .mul(r)
    .mul(float(3).sub(r.mul(2)))
    .toVar();
  return mix(
    mix(roadHash(i), roadHash(i.add(vec2(1, 0))), s.x),
    mix(roadHash(i.add(vec2(0, 1))), roadHash(i.add(1)), s.x),
    s.y,
  );
}).setLayout({
  name: 'rsNoise',
  type: 'float',
  inputs: [{ name: 'p', type: 'vec2' }],
});

/** The forest floor's crown cover, its edge ragged. */
const ragged = (xz: V2, px: V4 | null): F => {
  const warp = vec2(
    floorNoise(xz.mul(0.33)),
    floorNoise(xz.mul(0.33).add(19.1)),
  ).sub(0.5);
  const at = xz.add(warp.mul(3.4)) as unknown as V2;
  const c = (px ? canopyCover(at, px) : canopyCoverByVertex(at)).toVar();
  const n = floorNoise(xz.mul(1.1).add(7.3));
  return clamp(
    c.add(
      n
        .sub(0.5)
        .mul(1.2)
        .mul(float(1).sub(c))
        .mul(smoothstep(0, 0.25, c)),
    ),
    0,
    1,
  ) as unknown as F;
};
export const floorCover = Fn(([xz, px]: [V2, V4]) => ragged(xz, px)).setLayout({
  name: 'wsFloorCover',
  type: 'float',
  inputs: [
    { name: 'xz', type: 'vec2' },
    { name: 'px', type: 'vec4' },
  ],
});

export const floorCoverByVertex = Fn(([xz]: [V2]) => ragged(xz, null));

/** The sun a particle stands in. */
export const particleSun = (wp: V3): F =>
  cloudShadow(wp)
    .mul(terrainLight(wp).x)
    .mul(float(1).sub(canopyDarkByVertex(wp))) as F;

// --- roofs --------------------------------------------------------------------------------

/** 1 under a roof, 0 out in the rain. */
export const dryAt = Fn(([wp]: [V3]) => {
  const dry = float(0).toVar();
  Loop(DRY_ZONES, ({ i }) => {
    If(i.greaterThanEqual(ws.dryN), () => {
      Break();
    });
    const za = ws.dryA.element(i) as unknown as V4;
    const zb = ws.dryB.element(i) as unknown as V4;
    const ab = za.zw.sub(za.xy).toVar();
    const t = clamp(
      dot(wp.xz.sub(za.xy), ab).div(max(dot(ab, ab), 1e-4)),
      0,
      1,
    );
    const d = length(wp.xz.sub(za.xy).sub(ab.mul(t)));
    If(wp.y.lessThan(zb.y), () => {
      dry.assign(max(dry, float(1).sub(smoothstep(zb.x.sub(1), zb.x, d))));
    });
  });
  return dry;
}).setLayout({
  name: 'wsDryAt',
  type: 'float',
  inputs: [{ name: 'wp', type: 'vec3' }],
});

/** Share of the light a tunnel roof takes off (`sun` 0 the sky's, 1 the sun's). */
export const roofAt = Fn(([wp, sun]: [V3, F]) => {
  const roof = float(0).toVar();
  Loop(DRY_ZONES, ({ i }) => {
    If(i.greaterThanEqual(ws.dryN), () => {
      Break();
    });
    const za = ws.dryA.element(i) as unknown as V4;
    const zb = ws.dryB.element(i) as unknown as V4;
    If(zb.z.lessThanEqual(0).or(wp.y.greaterThanEqual(zb.y)), () => {
      Continue();
    });
    const ab = za.zw.sub(za.xy).toVar();
    const len = max(length(ab), 1e-3).toVar();
    const s = dot(wp.xz.sub(za.xy), ab).div(len).toVar();
    const d = length(wp.xz.sub(za.xy).sub(ab.mul(clamp(s.div(len), 0, 1))));
    const w = float(1)
      .sub(smoothstep(zb.x.sub(1), zb.x, d))
      .toVar();
    If(mod(zb.w, 2).greaterThan(0.5), () => {
      w.mulAssign(smoothstep(0, PORTAL_LIGHT, s));
    });
    If(zb.w.greaterThan(1.5), () => {
      w.mulAssign(smoothstep(0, PORTAL_LIGHT, len.sub(s)));
    });
    roof.assign(max(roof, w.mul(mix(zb.z, 1, sun))));
  });
  return roof;
}).setLayout({
  name: 'wsRoofAt',
  type: 'float',
  inputs: [
    { name: 'wp', type: 'vec3' },
    { name: 'sun', type: 'float' },
  ],
});

// --- the sun's shadow maps ----------------------------------------------------------------

/** Weight of the sun's shadow map: 1 inside its box, 0 at the edge and past `wsNear` (`inner` 1: moved in by the overlap). */
export const nearWeight = Fn(([coord, wp, inner]: [V3, V3, F]) => {
  const e = abs(coord.xy.sub(0.5)).mul(2);
  const w = float(1)
    .sub(
      smoothstep(
        float(0.82).sub(inner.mul(0.2)),
        float(0.96).sub(inner.mul(0.2)),
        max(e.x, e.y),
      ),
    )
    .toVar();
  const shift = ws.near.z.mul(inner);
  If(ws.near.y.greaterThan(0), () => {
    w.mulAssign(
      float(1).sub(
        smoothstep(
          ws.near.x.sub(shift),
          ws.near.y.sub(shift),
          length(wp.xz.sub(cameraPosition.xz)),
        ),
      ),
    );
  });
  return w;
});

/** The far shadow map: x sun visibility (1 = clear), y how much of the point it covers. */
export const farSun = Fn(([wp, wn]: [V3, V3]) => {
  const out = vec2(1, 0).toVar();
  If(ws.far.x.greaterThan(0), () => {
    const c = ws.farMatrix.mul(vec4(wp.add(wn.mul(ws.far.z)), 1)).toVar();
    const e = abs(c.xy.sub(0.5)).mul(2);
    const cover = float(1)
      .sub(smoothstep(0.86, 0.97, max(e.x, e.y)))
      .mul(
        float(1).sub(
          smoothstep(
            ws.farDisc.z,
            ws.farDisc.w,
            length(wp.xz.sub(ws.farDisc.xy)),
          ),
        ),
      )
      .toVar();
    If(c.z.lessThan(1).and(cover.greaterThan(0)), () => {
      const z = c.z.sub(ws.far.w).toVar();
      const t = ws.far.y;
      // (a texture's first row is its top one here)
      const uv = vec2(c.x, float(1).sub(c.y));
      const p = uv.div(t).sub(0.5).toVar();
      const r = fract(p).toVar();
      // (by texel: three's own lookup of a depth map needs the map's size, which it only knows outside a function)
      const b = ivec2(floor(p)).toVar();
      const last = int(float(1).div(t)).sub(1).toVar();
      const lit = (x: number, y: number): F =>
        step(
          z,
          (
            maps.farShadow.load(
              clamp(
                b.add(ivec2(x, y)) as never,
                ivec2(0) as never,
                ivec2(last) as never,
              ) as never,
            ) as unknown as V4
          ).r,
        ) as F;
      const s = mix(
        mix(lit(0, 0), lit(1, 0), r.x),
        mix(lit(0, 1), lit(1, 1), r.x),
        r.y,
      );
      out.assign(vec2(mix(1, s, cover.mul(ws.far.x)), cover));
    });
  });
  return out;
}).setLayout({
  name: 'wsFarSun',
  type: 'vec2',
  inputs: [
    { name: 'wp', type: 'vec3' },
    { name: 'wn', type: 'vec3' },
  ],
});

// --- the sky's light ----------------------------------------------------------------------

type Coefficients = { element(i: number): Node };

/** Irradiance of a spherical harmonics sky from a world direction. */
export const shIrradiance = (n: V3, sh: Coefficients): V3 => {
  const c = (i: number) => sh.element(i) as unknown as V3;
  const { x, y, z } = n;
  return c(0)
    .mul(0.886227)
    .add(c(1).mul(y.mul(1.023328)))
    .add(c(2).mul(z.mul(1.023328)))
    .add(c(3).mul(x.mul(1.023328)))
    .add(c(4).mul(x.mul(y).mul(0.858086)))
    .add(c(5).mul(y.mul(z).mul(0.858086)))
    .add(c(6).mul(z.mul(z).mul(0.743125).sub(0.247708)))
    .add(c(7).mul(x.mul(z).mul(0.858086)))
    .add(c(8).mul(x.mul(x).sub(y.mul(y)).mul(0.429043))) as V3;
};

/**
 * The sky grid at a point (world/sky-grid.ts): a the change of the constant term and how much it counts, b the change of
 * the direction (y, z, x).
 */
export const skyGridHere = (wp: V3): { a: V4; b: V3 } => {
  const at = Fn(([part]: [F]) => {
    const out = vec4(0).toVar();
    If(ws.skyGridAt.w.greaterThan(0), () => {
      const k = float(1)
        .sub(
          smoothstep(
            0.75,
            1,
            length(wp.xz.sub(ws.skyGridAt.xy)).div(ws.skyGridAt.w),
          ),
        )
        .toVar();
      If(k.greaterThan(0), () => {
        const uv = wp.xz
          .div(PROBE_CELL)
          .add(0.5)
          .div(GRID_TILES * TILE_PROBES)
          .toVar();
        const s = (z: F): V4 =>
          maps.skyGrid.sample(vec3(uv, z)).level(float(0)) as unknown as V4;
        const ground = ws.skyGridAt.z.add(s(float(0.125)).a);
        const l = clamp(
          wp.y
            .sub(ground)
            .sub(PROBE_LOW)
            .div(PROBE_HIGH - PROBE_LOW),
          0,
          1,
        ).toVar();
        const sb = s(l.mul(0.25).add(0.625)).toVar();
        out.assign(
          mix(
            vec4(s(l.mul(0.25).add(0.125)).rgb, sb.a),
            vec4(sb.xyz, 0),
            part,
          ).mul(k),
        );
      });
    });
    return out;
  });
  return {
    a: at(float(0)) as unknown as V4,
    b: (at(float(1)) as unknown as V4).xyz as unknown as V3,
  };
};
/** The same, per vertex. */
export const skyGridAt = (wp: V3): { a: V4; b: V3 } => {
  const { a, b } = skyGridHere(wp);
  return {
    a: (a as Varied).toVarying('vWsSkyA') as V4,
    b: (b as Varied).toVarying('vWsSkyB') as V3,
  };
};
type Varied = { toVarying(name: string): unknown };

// --- fog ----------------------------------------------------------------------------------

/** Mean density factor of the height falloff along the ray. */
const heightDensity = Fn(([ray]: [V3]) => {
  const kdh = ws.fog.w.mul(ray.y).toVar();
  const small = abs(kdh).lessThan(1e-3);
  const safe = small.select(float(1), kdh);
  const mean = exp(ws.fog.w.negate().mul(cameraPosition.y.sub(ws.fogBase))).mul(
    small.select(float(1), float(1).sub(exp(kdh.negate())).div(safe)),
  );
  return ws.fog.w.greaterThan(0).select(min(mean, 2.5), float(1));
});

const layerF = (h: F): F =>
  h
    .lessThanEqual(ws.fogLayer.x)
    .select(
      ws.fogLayer.y.mul(h),
      ws.fogLayer.y
        .mul(ws.fogLayer.x)
        .add(
          ws.fogLayer.y
            .div(ws.fogLayer.z)
            .mul(
              float(1).sub(
                exp(ws.fogLayer.z.negate().mul(h.sub(ws.fogLayer.x))),
              ),
            ),
        ),
    ) as F;
/** Optical depth through the fog layer along a ray. */
const layerDepth = (h0: F, h1: F, len: F): F => {
  const flat = abs(h1.sub(h0)).lessThan(0.01);
  const d = flat.select(float(1), h1.sub(h0));
  const level = h0
    .lessThanEqual(ws.fogLayer.x)
    .select(
      ws.fogLayer.y,
      ws.fogLayer.y.mul(exp(ws.fogLayer.z.negate().mul(h0.sub(ws.fogLayer.x)))),
    );
  return len.mul(flat.select(level, layerF(h1).sub(layerF(h0)).div(d))) as F;
};

const pow12 = (x: F): F => {
  const a = x.mul(x).toVar();
  const b = a.mul(a).toVar();
  return b.mul(b).mul(b) as F;
};

/** What the display-space fog of the per-map look and the night becomes in scene light (engine/gpu/backend.ts). */
export const fogScene = {
  density: uniform(0).setGroup(renderGroup),
  /** The scene's fog colour, laid over the finished picture as it is, and the fog layer's, in scene light. */
  color: uniform(new Color()).setGroup(renderGroup) as unknown as V3 & {
    value: Color;
  },
  layer: uniform(new Color()).setGroup(renderGroup) as unknown as V3 & {
    value: Color;
  },
};

const look = <T extends 'float' | 'vec3'>(u: { value: unknown }, type: T) =>
  uniformOf(u, type as 'float');
/**
 * The trees' leaf colour (trees/gpu/look.ts), on the leaf's own light before the haze. What is green changes, and a red or
 * brown leaf loses what blue it has too much (`dryBlue`). `dayOnly`: not at night.
 */
export const applyTreeLook = (color: V3, dayOnly: boolean, leaf?: F): V3 =>
  Fn(() => {
    const c = vec3(color).toVar();
    const l = dot(c, vec3(0.2126, 0.7152, 0.0722)).toVar();
    const sun = smoothstep(
      look(treeLook.sunFrom, 'float'),
      look(treeLook.sunTo, 'float'),
      l.mul(toneMappingExposure as unknown as F),
    ).toVar();
    const red = c.r.div(max(c.g, 1e-5));
    // (tighter than the plants': autumn's yellow is left alone)
    const green = float(1)
      .sub(smoothstep(0.9, 1.25, red))
      .toVar();
    const tint = vec3(
      mix(
        look(treeLook.redShade, 'float'),
        look(treeLook.redSun, 'float'),
        sun,
      ),
      1,
      mix(
        look(treeLook.blueShade, 'float'),
        look(treeLook.blueSun, 'float'),
        sun,
      ),
    ).toVar();
    const sat = mix(
      look(treeLook.satShade, 'float'),
      look(treeLook.satSun, 'float'),
      sun,
    );
    const light = mix(look(treeLook.shade, 'float'), float(1), sun);
    // (a far tree's picture holds its bark too: `leaf` is 0 there)
    const dry = green
      .oneMinus()
      .mul(leaf ?? 1)
      .toVar();
    // (the haze's weight is 0 at night)
    if (dayOnly) {
      green.mulAssign(step(0.5, ws.haze.w));
      dry.mulAssign(step(0.5, ws.haze.w));
    }
    c.assign(mix(c, mix(vec3(l), c.mul(tint), sat).mul(light), green));
    c.b.assign(
      mix(c.b, min(c.b, c.g.mul(look(treeLook.dryBlue, 'float'))), dry),
    );
    return c;
  })() as unknown as V3;

/**
 * Plant colour (`setPlants`), on the plant's own light, before the haze (`HAZE_FRAGMENT`, `WS_PLANT`). `land`: the ground
 * and the far land, where only what is green changes.
 */
export const applyPlants = (color: V3, land: boolean): V3 =>
  Fn(() => {
    const c = vec3(color).toVar();
    If(ws.plant.greaterThan(0), () => {
      const l = dot(c, vec3(0.2126, 0.7152, 0.0722)).toVar();
      if (!land) {
        const g = mix(
          ws.plantLight,
          float(1),
          smoothstep(0.08, 0.5, l.mul(ws.plant)),
        ).toVar();
        c.mulAssign(g);
        l.mulAssign(g);
      }
      const x = clamp(
        log2(max(l.mul(ws.plant), 1e-5))
          .sub(PLANT_FROM)
          .div(PLANT_STEP),
        0,
        3,
      ).toVar();
      const k = ws.plantKeep;
      const share = x
        .lessThan(1)
        .select(
          mix(k.x, k.y, x),
          x
            .lessThan(2)
            .select(mix(k.y, k.z, x.sub(1)), mix(k.z, k.w, x.sub(2))),
        );
      const own = float(1).sub(min(c.r, min(c.g, c.b)).div(max(l, 1e-5)));
      const keep = min(
        share.mul(max(float(PLANT_LEAF_COLOUR).div(max(own, 1e-3)), 1)),
        1,
      );
      const red = c.r.div(max(c.g, 1e-5));
      const green = float(1).sub(
        land ? smoothstep(0.9, 1.1, red) : smoothstep(1.15, 1.7, red),
      );
      c.assign(mix(vec3(l), c, mix(float(1), keep, green)));
    });
    return c;
  })() as unknown as V3;

/** Aerial perspective, in the scene's light (`HAZE_FRAGMENT`). */
export const applyHaze = (color: V3, wp: V3, depth: F, additive: boolean): V3 =>
  Fn(() => {
    const c = vec3(color).toVar();
    If(
      ws.haze.w
        .greaterThan(0.5)
        .and(fogScene.density.mul(depth).greaterThan(0.012)),
      () => {
        const ray = wp.sub(cameraPosition).toVar();
        const x = fogScene.density.mul(heightDensity(ray)).mul(depth).toVar();
        const tau = x.mul(x).div(float(1).add(x.div(ws.aerial.w)));
        const t = exp(tau.negate().mul(ws.aerial.xyz)).toVar();
        if (additive) c.mulAssign(t);
        else {
          const hz = ws.haze.rgb.toVar();
          If(ws.hazeSun.w.greaterThan(0.5), () => {
            const k = dot(
              normalize(ray.xz.add(1e-4)),
              normalize(ws.sunDir.xz.add(1e-4)),
            ).toVar();
            hz.assign(
              max(
                hz
                  .add(ws.hazeSun.rgb.mul(k))
                  .add(ws.hazeLobe.mul(pow12(max(k, 0) as F))),
                vec3(0),
              ),
            );
          }).Else(() => {
            const k = max(dot(normalize(ray), ws.sunDir), 0) as F;
            hz.addAssign(
              ws.fog.xyz
                .mul(pow12(k))
                .mul(dot(ws.haze.rgb, vec3(0.2126, 0.7152, 0.0722)))
                .mul(1.6),
            );
          });
          c.assign(c.mul(t).add(hz.mul(vec3(1).sub(t))));
        }
      },
    );
    return c;
  })() as unknown as V3;

/** The fog, where the haze has not done it (`FOG_FRAGMENT`). */
export const applyFog = (color: V3, wp: V3, depth: F, additive: boolean): V3 =>
  Fn(() => {
    const c = vec3(color).toVar();
    If(ws.haze.w.lessThan(0.5), () => {
      const ray = wp.sub(cameraPosition).toVar();
      const x = fogScene.density.mul(heightDensity(ray)).mul(depth).toVar();
      const k = float(1)
        .sub(exp(x.mul(x).negate()))
        .toVar();
      if (additive) c.mulAssign(float(1).sub(k));
      else {
        const glow = pow12(max(dot(normalize(ray), ws.sunDir), 0) as F);
        c.assign(mix(c, fogScene.color.add(ws.fog.xyz.mul(glow)), k));
      }
    });
    return c;
  })() as unknown as V3;

/** The fog layer, in the scene's light like the sky's own (`FOG_LAYER_FRAGMENT`). */
export const applyFogLayer = (color: V3, wp: V3, additive: boolean): V3 =>
  Fn(() => {
    const c = vec3(color).toVar();
    If(ws.fogLayer.w.greaterThan(0), () => {
      const t = exp(
        layerDepth(
          cameraPosition.y as unknown as F,
          wp.y as unknown as F,
          length(wp.sub(cameraPosition)) as F,
        ).negate(),
      );
      c.assign(additive ? c.mul(t) : mix(fogScene.layer, c, t));
    });
    return c;
  })() as unknown as V3;

// --- wind ---------------------------------------------------------------------------------

/** The sway of a wind material at height `h` over its foot `base` (world): added in x / z. */
export const windSway = (
  base: V3,
  h: F,
  strength: number,
  reach?: number,
): V2 => {
  const still = reach
    ? smoothstep(0.6 * reach, reach, length(base.sub(cameraPosition)))
    : float(0);
  const y = max(h, 0);
  const ph = ws.time.mul(ws.wind.w).add(dot(base.xz, vec2(0.071, 0.093)));
  const gust = sin(ws.time.mul(0.31).add(dot(base.xz, vec2(0.011, 0.007))))
    .mul(0.35)
    .add(0.65);
  const sway = vec2(
    sin(ph).add(sin(ph.mul(2.7).add(1.3)).mul(0.35)),
    cos(ph.mul(0.83).add(0.4)).mul(0.6),
  );
  return sway.mul(
    ws.wind.z.mul(strength).mul(gust).mul(y).mul(y).mul(float(1).sub(still)),
  ) as V2;
};
