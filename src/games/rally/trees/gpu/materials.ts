import {
  DoubleSide,
  LessEqualDepth,
  type DataArrayTexture,
  type Material,
  type Texture,
} from 'three';
import {
  MeshBasicNodeMaterial,
  MeshLambertNodeMaterial,
  MeshStandardNodeMaterial,
  type NodeMaterial,
} from 'three/webgpu';
import {
  attribute,
  dFdy,
  dFdx,
  BRDF_Lambert,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  context,
  cross,
  diffuseColor,
  dot,
  float,
  floor,
  Fn,
  fwidth,
  getShIrradianceAt,
  If,
  instanceIndex,
  max,
  mix,
  normalGeometry,
  normalize,
  normalLocal,
  normalMap,
  normalView,
  positionGeometry,
  positionView,
  positionViewDirection,
  reference,
  renderGroup,
  select,
  smoothstep,
  step,
  texture,
  uint,
  uniform,
  uniformArray,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { treeLook } from './look';
import { bayer8 } from '../../../../shared/gpu/hooks';
import { liveTexture } from '../../../../shared/gpu/shell';
import {
  lightEnd,
  sunHooks,
  type SunHooks,
  worldLight,
  type WorldLight,
} from '../../engine/gpu/lights';
import { dressNode } from '../../engine/gpu/materials';
import { uniformOf, ws } from '../../engine/gpu/world';
import { worldUniforms } from '../../engine/world-shading';
import { IMPOSTOR_FRAME_PX } from '../impostor';
import type { BarkScan, BarkTexture } from '../species';
import { ALPHA_TEST, CLUSTER_COLS, CLUSTER_ROWS, styleKind } from '../leaftex';
import type { LeafStyle } from '../leaftex';
import {
  barkGain,
  barkNormalTexture,
  barkTexture,
  CARD_HUE,
  CARD_VALUE,
  CLUMP_FADE,
  CROWN_EXIT,
  CROWN_EXTINCTION,
  CROWN_OPEN,
  DAPPLE_FADE,
  DAPPLE_MIX,
  DAPPLE_SHADE,
  FALLBACK_AMBIENT,
  IMPOSTOR_FRAMES,
  IMPOSTOR_LAYERS,
  LEAF_HUE,
  LEAF_SPREAD_IMAGE,
  LEAF_SPREAD_PX,
  LEAF_VALUE,
  PROXY_HOLE_CELLS,
  PROXY_HOLE_CUT,
  proxyHoleTexture,
  SPRITE_BEND,
  spriteTextures,
  treeUniforms,
  UNDER_MIN,
  farLeafCoverage,
} from '../materials';
import { CORNER_BITS, CORNER_MAX, SPRITE_LIFT } from '../sprite-attr';
import type { N } from './cull';
import type { ForestBuffers } from './forest';
import { INCOMING, OUTGOING, SHAPE_ROWS, SOLID, TREE_ROWS } from './layout';

/**
 * The tree shaders of trees/materials.ts as node materials: same maths, same numbers. What differs is where the data comes
 * from: the tree and its variant out of storage buffers by `instanceIndex`, the crown's ellipsoid from its variant, and
 * the keep share, the gust and the fade from the compute pass instead of worked out for every vertex. The world's light,
 * fog and wetness come from engine/gpu/ like every other material's (`dressNode`).
 */

/** In the group read once a render: a draw that is issued as it was (engine/gpu/unchanged.ts) has the values too. */
const shared = (u: N): N => u.setGroup(renderGroup);
const num = (u: { value: unknown }): N =>
  shared(reference('value', 'float', u));
/** The uniforms are the WebGL materials' own objects: one set of knobs drives both renderers. */
const U = {
  cam: shared(uniform(treeUniforms.tlCam.value)),
  forest: num(treeUniforms.tlForest),
  gaps: num(treeUniforms.tlGaps),
  skyOn: num(treeUniforms.tlSkyOn),
  fill: num(treeUniforms.tlFill),
  sky: shared(uniformArray(treeUniforms.tlSky.value)),
  time: num(worldUniforms.wsTime),
  sunDir: shared(uniform(worldUniforms.wsSunDir.value)),
  wind: shared(uniform(worldUniforms.wsWind.value)),
};
const LUMA = vec3(0.2126, 0.7152, 0.0722);

// Vertex -> fragment.
// Packed: WebGPU passes 16 values of up to four numbers from vertex to fragment, and the world's light needs its share.
/** [dither range lo, hi, level drawn, its fade]. */
const vRange: N = varyingProperty('vec4', 'vTreeRange');
/** [hue, value, AO, the sun its own crown lets through]. */
const vLook: N = varyingProperty('vec4', 'vTreeLook');
/** Sprite axes in view space; `w` of the first: how much of the underside shows. */
const vSprRight: N = varyingProperty('vec4', 'vSprRight');
const vSprUp: N = varyingProperty('vec3', 'vSprUp');
const vSprNormal: N = varyingProperty('vec3', 'vSprNormal');
/** The crown proxy's normal. */
const vProxy: N = varyingProperty('vec3', 'vTreeProxy');
const vShadowAt: N = varyingProperty('vec3', 'vTreeShadowAt');
/** The world's light by vertex (engine/gpu/lights.ts `worldLight`): [sun, far shadow map, sky past the hills, stand]. */
const vLight: N = varyingProperty('vec4', 'vTreeLight');
const vLow: N = varyingProperty('float', 'vTreeLow');
const lightVertex = (at: N, far: N): void => {
  const w = worldLight(at, far);
  vLight.assign(vec4(w.sun, w.far, w.hills, w.stand));
  vLow.assign(w.low);
};
const litByVertex = (): WorldLight => ({
  sun: vLight.x,
  far: vLight.y,
  hills: vLight.z,
  stand: vLight.w,
  low: vLow,
});
const vAO: N = vLook.z;
const vSelfT: N = vLook.w;
const vWorld: N = varyingProperty('vec3', 'vTreeWorld');

export const turn = (q: N, v: N): N =>
  v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2));
export const unturn = (q: N, v: N): N => turn(vec4(q.xyz.negate(), q.w), v);
const hash = (p: N, k: N): N => dot(p, k).sin().mul(43758.5453).fract();
const saturate = (x: N): N => x.clamp(0, 1);

/** A tree as its vertices need it. */
export interface Tree {
  origin: N;
  scale: N;
  q: N;
  tint: N;
  phase: N;
  variant: N;
  /** `SHAPE_ROWS` of its variant (or of variant `of`). */
  shape(i: number, of?: N): N;
  /** What of the dither it keeps, lo <= mask < hi. */
  range: N;
  keep: N;
  gust: N;
  /** Level drawn and its fade (debug view). */
  debug: N;
}
/** Where a material's trees come from: the forest's lists, or the far trees' (far.ts). */
export type Source = () => Tree;

/** The rows of a tree (`trees`) and of its variant (`shapes`). */
export function treeRows(trees: N, shapes: N, id: N) {
  const at: N = id.mul(TREE_ROWS);
  const t0: N = trees.element(at).toVar();
  const q: N = trees.element(at.add(1)).toVar();
  const t2: N = trees.element(at.add(2)).toVar();
  const variant: N = uint(t2.w).shiftRight(uint(2)).toVar();
  return {
    origin: t0.xyz,
    scale: t0.w,
    q,
    tint: t2.xy,
    phase: t2.z,
    variant,
    shape: (i: number, of: N = variant): N =>
      shapes.element(uint(of).mul(SHAPE_ROWS).add(i)),
  };
}

/** A vertex of what is drawn, where it does not come from vertex buffers (pieces.ts). */
export interface Vertex {
  position: N;
  normal: N;
  uv: N;
  color: N;
  wind: N;
  sprite?: N;
  rank?: N;
  /** One of the listed pieces: the share of their cards the near crowns have room for (`pieceKeep`). */
  room?: N;
}
export type Shape = () => Vertex;
const buffers: Shape = () => ({
  position: positionGeometry,
  normal: normalLocal,
  uv: null,
  color: null,
  wind: attribute('treeWind', 'vec4'),
  sprite: attribute('treeSprite', 'vec4'),
  rank: attribute('treeRank', 'float'),
});
const vUv: N = varyingProperty('vec2', 'vPieceUv');
const vColor: N = varyingProperty('vec3', 'vPieceColor');
const uvIn = (shape: Shape): N =>
  shape === buffers ? attribute('uv', 'vec2') : vUv;
const colorIn = (shape: Shape): N =>
  shape === buffers ? attribute('color', 'vec3') : vColor;
const read = (shape: Shape): Vertex => {
  const v = shape();
  if (v.uv) vUv.assign(v.uv);
  if (v.color) vColor.assign(v.color);
  return v;
};
/** Share of a near crown's cards kept at one card's distance; `room` < 1: in a view with too many, the nearest thin last. */
export const pieceKeep = (tree: N, dist: N, room: N): N =>
  (room.mul(30).div(max(dist, 1)) as N).clamp(room.mul(0.6), 1).min(tree);

/** The tree this instance draws (`visible[instanceIndex]`; the indirect draw's firstInstance is the list's start). */
export const listed = (b: ForestBuffers): Source =>
  sourceOf(b, () => b.visibleIn.element(instanceIndex));
export const sourceOf =
  (b: ForestBuffers, from: () => N): Source =>
  () => {
    const entry: N = from().toVar();
    const id: N = entry.bitAnd(uint(0xffffff)).toVar();
    const st: N = b.stateIn.element(id).toVar();
    const role: N = entry.shiftRight(uint(24)).toVar();
    const t = treeRows(b.treesIn, b.shapes, id);
    const levels: N = uint(st.x);
    return {
      ...t,
      range: keepRange(role, st.y, t.origin),
      keep: st.z,
      gust: st.w,
      debug: vec2(
        select(
          role.equal(uint(SOLID)),
          float(levels.shiftRight(uint(2)).bitAnd(uint(3))),
          4,
        ),
        st.y,
      ),
    };
  };

/** First thing in every vertex function: the instance's tree. */
const start = (source: Source): Tree => {
  const t = source();
  vRange.assign(vec4(t.range, t.debug));
  return t;
};

/** 1 near .. 0 at the forest's edge, where the trees dissolve. */
export const forestEdge = (origin: N): N =>
  float(1).sub(
    smoothstep(U.forest.mul(0.85), U.forest, origin.xz.sub(U.cam.xz).length()),
  );

/** The dither range [lo, hi) a tree in this role keeps (VERTEX_MAIN `vTreeKeep`). */
function keepRange(role: N, fade: N, origin: N): N {
  const k: N = select(
    role.equal(uint(OUTGOING)),
    vec2(fade, 2),
    select(role.equal(uint(INCOMING)), vec2(0, fade), vec2(0, 2)),
  );
  return vec2(
    k.x,
    select(U.forest.greaterThan(0), k.y.min(forestEdge(origin)), k.y),
  );
}

const kept = (): N => {
  const d: N = (bayer8() as N).toVar();
  return d.greaterThanEqual(vRange.x).and(d.lessThan(vRange.y));
};

/** The wind's direction in the tree's own space. */
function windDir(t: Tree): N {
  const w: N = vec3(U.wind.x, 0, U.wind.y);
  const world: N = select(
    dot(w, w).greaterThan(1e-6),
    normalize(w.add(vec3(1e-9, 0, 0))),
    vec3(1, 0, 0),
  );
  return unturn(t.q, world);
}
/** How far the trunk bends `y` m up (object space). */
function trunkBend(t: Tree, y: N): N {
  const hy: N = max(y, 0);
  return hy
    .mul(hy)
    .mul(0.0003)
    .mul(t.gust)
    .mul(
      U.time
        .mul(1.6)
        .add(t.phase)
        .sin()
        .add(U.time.mul(3.5).add(t.phase.mul(1.7)).sin().mul(0.3)),
    );
}
/** Trunk bend + limb sway, object space, at `p` (VERTEX_MAIN). */
function sway(t: Tree, p: N, wind: N): N {
  const dir: N = windDir(t);
  const limb: N = t.gust
    .mul(0.006)
    .mul(wind.x.mul(0.35).add(1))
    .mul(wind.z)
    .mul(U.time.mul(3).add(wind.y).add(t.phase).sin());
  return dir.mul(trunkBend(t, p.y)).add(dir.add(vec3(0, 0.3, 0)).mul(limb));
}

/** `treeHue`: the colour turned `a` turns in YIQ, held inside the hues leaves have. */
const treeHue: N = Fn(([c, a]: [N, N]) => {
  const y: N = dot(c, vec3(0.299, 0.587, 0.114));
  const i: N = dot(c, vec3(0.596, -0.274, -0.322));
  const q: N = dot(c, vec3(0.211, -0.523, 0.312));
  const h0: N = q.atan(i).toVar();
  const r: N = vec2(i, q).length();
  const h: N = h0
    .add(a.mul(6.2831853))
    .clamp(h0.min(-2.2), h0.max(0.2))
    .toVar();
  const u: N = r.mul(h.cos()).toVar();
  const v: N = r.mul(h.sin()).toVar();
  return max(
    vec3(
      y.add(u.mul(0.956)).add(v.mul(0.621)),
      y.sub(u.mul(0.272)).sub(v.mul(0.647)),
      y.sub(u.mul(1.106)).add(v.mul(1.703)),
    ),
    0,
  );
});

/** Metres of crown the sun crosses to reach `p` (the crown's ellipsoid `c`, radii `r`). */
const crownPath: N = Fn(([p, c, r]: [N, N, N]) => {
  const q: N = p.sub(c).div(r).toVar();
  const d: N = U.sunDir.div(r).toVar();
  const a: N = dot(d, d).toVar();
  const h: N = dot(q, d).toVar();
  const disc: N = h
    .mul(h)
    .sub(a.mul(dot(q, q).sub(1)))
    .toVar();
  return select(
    disc.greaterThan(0),
    max(h.negate().add(max(disc, 0).sqrt()).div(a), 0),
    0,
  );
});

// --- light ------------------------------------------------------------------------------------------------------

const TREE_SKY_LEAN = 0.5;
const TREE_LEAF_FILL = 0.06;
const TREE_WOOD_FILL = 0.1;
const DAPPLE_SKY = 0.5;
const TREE_BARK_SHEEN = 0.35;
/** `defines.RALLY_FOLIAGE`: light through the leaves. */
const THROUGH = 0.45;
/** A leaf passes little blue. */
const YELLOW = vec3(1, 1, 0.3);

/** What a leaf surface hands its light. */
interface LeafSurface {
  ao: N;
  /** Its own crown's shade on the sun. */
  selfT: N;
  thickness: N;
  /** 1 leaf .. 0 bark (an impostor's texel; sprites are all leaf). */
  leaf: N;
  /** Where the far shadow map is read. */
  shadowAt?: N;
  /** The world's light, where the vertices worked it out. */
  world?: WorldLight;
}

/** The sun on leaves: its own crown's shade, and what a leaf does besides matte (world-shading.ts FOLIAGE_TERM). */
const leafSun = (s: LeafSurface): SunHooks => ({
  self: () => ({ t: s.selfT, leaf: s.leaf }),
  shadowAt: s.shadowAt,
  world: s.world,
  after: ({ color, sun, seen, direction, light, probe }) => {
    const albedo: N = (diffuseColor as N).rgb;
    const c = color as N;
    const nl: N = dot(normalView, direction).toVar();
    // A narrow wrap over three's own matte term; light through the leaves; the forward lobe against the sun.
    const wrapped: N = saturate(nl.add(0.25).div(1.25)).sub(saturate(nl));
    const wrap: N = saturate(nl.negate().add(0.5).div(1.5));
    const fwd: N = saturate(
      dot((positionViewDirection as N).negate(), direction),
    ).pow(4);
    const thru: N = uniformOf(treeLook.through, 'float');
    const through: N = probe ? ws.leafThru.mul(thru) : thru;
    const half: N = normalize((direction as N).add(positionViewDirection));
    const glint: N = saturate(dot(normalView, half)).pow(4);
    const out = light.directDiffuse as N;
    out.addAssign(
      c.mul((BRDF_Lambert as N)({ diffuseColor: albedo })).mul(wrapped),
    );
    out.addAssign(
      c
        .mul(albedo)
        .mul(YELLOW)
        .mul(
          wrap.add(fwd.mul(1.5)).mul(float(1).sub(s.thickness)).mul(through),
        ),
    );
    out.addAssign(
      c
        .mul(mix(vec3(1), albedo.div(max(albedo.g, 1e-3)), 0.7))
        .mul(glint.mul(saturate(nl)).mul(uniformOf(treeLook.shine, 'float'))),
    );
    // In the crown's shadow a leaf still gets sun through and off the leaves round it.
    const t: N = probe ? s.selfT.mul(mix(ws.leafSun, 1, s.selfT)) : s.selfT;
    const shade: N = float(1)
      .sub((seen as N).mul(t))
      .mul(0.08);
    out.addAssign(
      (sun as N)
        .mul(probe ? ws.leafSun : float(1))
        .mul(shade)
        .mul(albedo)
        .mul(YELLOW),
    );
  },
});

/** The sky on leaves (FRAGMENT_AMBIENT). */
const leafSky =
  (s: LeafSurface) =>
  (light: Record<string, N>): void => {
    const { ao, selfT, leaf } = s;
    const albedo: N = (diffuseColor as N).rgb;
    const out = light.indirectDiffuse;
    const skyK: N = mix(1, mix(DAPPLE_SKY, 1, selfT), leaf).toVar();
    const worldN: N = (normalView as N).transformDirection(
      (cameraViewMatrix as N).transpose(),
    );
    const n: N = normalize(worldN.add(vec3(0, leaf.mul(TREE_SKY_LEAN), 0)));
    const base: N = out.mul(ao).mul(skyK).toVar();
    const sky: N = (getShIrradianceAt as N)(n, U.sky)
      .mul((BRDF_Lambert as N)({ diffuseColor: albedo }))
      .mul(ao)
      .mul(skyK);
    const total: N = select(
      U.skyOn.greaterThan(0.5),
      base
        .add(albedo.mul(ao).mul(leaf).mul(U.fill.mul(TREE_LEAF_FILL)))
        .add(sky),
      base.mul(FALLBACK_AMBIENT),
    ).toVar();
    out.assign(mix(woodAmbient(total, albedo, ao), total, leaf));
  };

/** Wood in a crown's shade: a floor, a little fill, and its ambient greyed (FRAGMENT_AMBIENT). */
function woodAmbient(ambient: N, albedo: N, ao: N): N {
  const a: N = ambient.add(albedo.mul(U.fill.mul(TREE_WOOD_FILL))).toVar();
  return mix(vec3(dot(a, LUMA)).mul(vec3(1, 0.94, 0.8)), a, ao.mul(0.3));
}

const debugOn = num(treeUniforms.tlDebug);
/** The debug views (F6): 1 the level drawn, 2 the light alone. */
const debugged = (c: N): N => {
  const level: N = vRange.z;
  const tint: N = select(
    level.greaterThan(3.5),
    mix(vec3(1, 0, 1), vec3(1), vRange.w),
    select(
      level.lessThan(0.5),
      vec3(0.1, 0.8, 0.1),
      select(
        level.lessThan(1.5),
        vec3(0.95, 0.55, 0.05),
        vec3(0.15, 0.35, 0.95),
      ),
    ),
  );
  return select(
    debugOn.equal(1),
    tint,
    select(debugOn.equal(2), vec3(0.75), c),
  );
};
/** 3: the normals alone. */
const normalsOnly = (light: object): void => {
  If(debugOn.equal(3), () => {
    const l = light as Record<string, N>;
    for (const k of ['directDiffuse', 'directSpecular', 'indirectSpecular'])
      l[k].assign(vec3(0));
    l.indirectDiffuse.assign((normalView as N).mul(0.5).add(0.5));
  });
};

/** Gives a tree material the world's light, fog and wetness, with its own terms among them. */
function dress(
  m: NodeMaterial,
  defines: Record<string, unknown>,
  end: (light: Record<string, N>) => void,
  sun?: SunHooks,
): void {
  (m as unknown as { defines: object }).defines = defines;
  if (sun) sunHooks.set(m, sun);
  lightEnd.set(m, [end as never, normalsOnly as never]);
  dressNode(m);
}
/** Leaves take the sky from `leafSky`: no reflections of it, no diffuse light from its map (NO_ENVMAP). */
function dressLeaves(m: NodeMaterial, s: LeafSurface, kind: string): void {
  dress(m, { [kind]: 1, RALLY_FOLIAGE: THROUGH }, leafSky(s), leafSun(s));
  (m as unknown as { setupEnvironment: () => null }).setupEnvironment = () =>
    null;
}

// --- one shader for many ----------------------------------------------------------------------------------------

/** What a leaf or bark material has of its own: its pictures, and a number (its style's place in pieces.ts, its bark's gain). */
interface Own {
  colour: Texture;
  normal: Texture;
  number: number;
}
const ownOf = (m: Material | null | undefined): Own | undefined =>
  m?.userData.tree as Own | undefined;
const ownNumber = (type: 'uint' | 'float'): N =>
  uniform(0, type as 'float').onObjectUpdate(
    ({ material }) => ownOf(material)?.number,
  );
/** Place of the leaf style being drawn in `TreeShapes.styles`. */
export const leafStyle: N = ownNumber('uint');
const woodGain: N = ownNumber('float');
/** A picture of the material being drawn. */
const picture = (own: Own, k: 'colour' | 'normal', uv: N): N =>
  (liveTexture(own[k], (f) => ownOf(f.material)?.[k]) as N).sample(uv);
const ids = new WeakMap<object, number>();
let made = 0;
const idOf = (o: object): number => {
  if (!ids.has(o)) ids.set(o, ++made);
  return ids.get(o)!;
};
/**
 * One shader for all materials of a `kind` that draw the same trees (`source`) with the same `shape`: the first builds
 * it, so whatever they do not share has to be read from the material being drawn (`Own`).
 */
function share(
  m: NodeMaterial,
  kind: string,
  source: Source,
  shape: Shape,
  own: Own,
): void {
  m.userData.tree = own;
  const key = `tree ${kind} ${idOf(source)} ${idOf(shape)}`;
  m.customProgramCacheKey = () => key;
}

// --- wood -------------------------------------------------------------------------------------------------------

/** `normalMap` over the pieces' own uv. */
const bent = (map: N): N =>
  Fn(() => {
    const p: N = positionView;
    const n: N = (normalize(normalView as N) as N).toVar();
    const [px, py, ux, uy] = [dFdx(p), dFdy(p), dFdx(vUv), dFdy(vUv)] as N[];
    const a: N = cross(py, n).toVar();
    const b: N = cross(n, px).toVar();
    const t: N = a.mul(ux.x).add(b.mul(uy.x)).toVar();
    const u: N = a.mul(ux.y).add(b.mul(uy.y)).toVar();
    const k: N = max(dot(t, t), dot(u, u)).max(1e-20).inverseSqrt();
    const m: N = map.xyz.mul(2).sub(1).toVar();
    return normalize(
      t
        .mul(m.x.mul(k))
        .add(u.mul(m.y.mul(k)))
        .add(n.mul(m.z)),
    );
  })();

export function woodNode(
  source: Source,
  kind: BarkTexture | BarkScan,
  shape: Shape = buffers,
): Material {
  const m = new MeshStandardNodeMaterial({ roughness: 0.95 });
  m.name = `gpu tree bark ${kind}`;
  const own: Own = {
    colour: barkTexture(kind),
    normal: barkNormalTexture(kind),
    number: barkGain(kind),
  };
  share(m, 'bark', source, shape, own);
  m.positionNode = Fn(() => {
    const t = start(source);
    const v = read(shape);
    const { wind } = v;
    vLook.assign(vec4(t.tint, wind.w, 1));
    (normalLocal as N).assign(turn(t.q, v.normal));
    const p: N = v.position.add(sway(t, v.position, wind));
    return t.origin.add(turn(t.q, p.mul(t.scale)));
  })() as N;
  m.maskNode = kept();
  // (a caster is always whole: LOD1 throws the shadow whatever level fades)
  m.maskShadowNode = float(1).greaterThan(0) as N;
  const colour: N = picture(own, 'colour', uvIn(shape)).rgb.mul(
    colorIn(shape).mul(woodGain),
  );
  m.colorNode = debugged(
    treeHue(colour, vLook.x)
      .mul(vLook.y)
      .mul(mix(0.85, 1, vAO)),
  );
  const relief: N = picture(own, 'normal', uvIn(shape));
  m.normalNode = shape === buffers ? (normalMap(relief) as N) : bent(relief);
  dress(m, {}, (light) => {
    light.indirectDiffuse.assign(
      woodAmbient(light.indirectDiffuse.mul(vAO), (diffuseColor as N).rgb, vAO),
    );
    light.indirectSpecular.mulAssign(vAO.mul(TREE_BARK_SHEEN));
  });
  return m;
}

// --- leaves -----------------------------------------------------------------------------------------------------

/**
 * `treeSpriteCorner` + `treeSpriteAxes` + SPRITE_PROJECT: this vertex of a sprite in the world.
 */
function leafPosition(source: Source, lit: boolean, shape: Shape = buffers): N {
  return Fn(() => {
    const t = start(source);
    const v = read(shape);
    const { wind, position: at } = v;
    const s: N = v.sprite;
    if (v.room)
      t.keep = pieceKeep(
        t.keep,
        t.origin
          .add(turn(t.q, at.mul(t.scale)))
          .sub(U.cam)
          .length(),
        v.room,
      ).toVar();

    // Unpack (a float holding an integer: trees/sprite-attr.ts packSprite).
    const code: N = uint(s.x).toVar();
    const down: N = code.bitAnd(uint(1));
    const aligned: N = float(code.shiftRight(uint(1)).bitAnd(uint(1))).toVar();
    const card: N = code.shiftRight(uint(2)).bitAnd(uint(3)).toVar();
    const uv: N = code.shiftRight(uint(4));
    const corner: N = vec2(
      float(uv.div(uint(CORNER_BITS))),
      float(uv.mod(uint(CORNER_BITS))),
    )
      .div(CORNER_MAX)
      .sub(0.5)
      .toVar();
    const heading: N = turn(
      t.q,
      vec3(
        s.y,
        max(float(1).sub(s.y.mul(s.y)).sub(s.w.mul(s.w)), 0)
          .sqrt()
          .mul(select(down.equal(uint(1)), -1, 1)),
        s.w,
      ),
    ).toVar();

    const p: N = at.add(sway(t, at, wind));
    const centre: N = t.origin.add(turn(t.q, p.mul(t.scale))).toVar();
    const toCam: N = normalize(U.cam.sub(centre)).toVar();
    const right: N = normalize(
      cross(vec3(0, 1, 0), toCam).add(vec3(1e-6, 0, 0)),
    ).toVar();
    const up: N = cross(toCam, right).toVar();
    const flutter: N = select(
      t.gust.greaterThan(0),
      U.wind.z.mul(0.04).mul(U.time.mul(12).add(wind.y.mul(2.7)).sin()),
      0,
    ).toVar();

    const axisR: N = vec3(0).toVar();
    const axisU: N = vec3(0).toVar();
    const stretch: N = float(1).toVar();
    If(card.greaterThan(uint(0)), () => {
      const h: N = normalize(heading).toVar();
      const side: N = normalize(
        cross(h, vec3(0, 1, 0)).add(vec3(1e-6, 0, 0)),
      ).toVar();
      const roll: N = hash(at, vec3(12.9898, 78.233, 37.719))
        .sub(0.5)
        .mul(1.2)
        .add(flutter)
        .add(select(card.greaterThan(uint(1)), 1.5708, 0))
        .toVar();
      axisR.assign(h);
      axisU.assign(side.mul(roll.cos()).add(cross(side, h).mul(roll.sin())));
    }).Else(() => {
      const a: N = vec2(dot(heading, right), dot(heading, up)).toVar();
      const len: N = a.length().toVar();
      const f: N = vec2(wind.y.cos(), wind.y.sin());
      const d: N = normalize(
        mix(
          f,
          a.div(max(len, 1e-4)),
          aligned.mul(smoothstep(0.05, 0.35, len)),
        ).add(vec2(1e-4, 0)),
      ).toVar();
      const c: N = d.x.mul(flutter.cos()).sub(d.y.mul(flutter.sin())).toVar();
      const q: N = d.y.mul(flutter.cos()).add(d.x.mul(flutter.sin())).toVar();
      axisR.assign(right.mul(c).add(up.mul(q)));
      axisU.assign(up.mul(c).sub(right.mul(q)));
      stretch.assign(mix(1, mix(0.6, 1, smoothstep(0.1, 0.7, len)), aligned));
    });

    // Thinning: rank past the keep share shrinks to nothing, the rest grow to keep the crown's cover.
    const rank: N = v.rank;
    // (the step in between by the share itself where that is small: a fixed one left a far pine 2% of its crown, a bare trunk)
    const soft: N = t.keep.mul(0.4).min(0.08);
    const size: N = s.z
      .mul(t.scale)
      .mul(smoothstep(rank, rank.add(soft), t.keep.mul(1.08)))
      .mul(max(t.keep, 1e-3).inverseSqrt())
      .toVar();
    If(card.equal(uint(0)), () => {
      centre.addAssign(toCam.mul(size.mul(SPRITE_LIFT)));
    });
    const world: N = centre
      .add(axisR.mul(corner.x.mul(stretch)).add(axisU.mul(corner.y)).mul(size))
      .toVar();

    if (lit) {
      vSprUp.assign((cameraViewMatrix as N).mul(vec4(axisU, 0)).xyz);
      const jit: N = hash(at, vec3(39.346, 11.135, 83.155)).toVar();
      const tint: N = t.tint.add(
        vec2(
          jit.mul(7.31).fract().sub(0.5).mul(CARD_HUE),
          t.tint.y.mul(jit.sub(0.5)).mul(CARD_VALUE),
        ),
      );
      const under: N = saturate(normalize(centre.sub(U.cam)).y.mul(2)).mul(
        mix(UNDER_MIN, 1, jit.mul(13.17).fract()),
      );
      vSprRight.assign(
        vec4((cameraViewMatrix as N).mul(vec4(axisR, 0)).xyz, under),
      );
      // The clump's normal near, the crown's ellipsoid far (SPRITE_CLUMP_FADE).
      const crown: N = t.shape(1).toVar();
      const ry: N = t.shape(0).z;
      const r: N = vec3(crown.w, ry, crown.w).toVar();
      const far: N = normalize(at.sub(crown.xyz).div(r.mul(r)));
      const n: N = normalize(
        (mix as N)(
          v.normal,
          far,
          smoothstep(
            CLUMP_FADE[0],
            CLUMP_FADE[1],
            t.origin
              .add(turn(t.q, at.mul(t.scale)))
              .sub(U.cam)
              .length(),
          ),
        ),
      );
      vSprNormal.assign((cameraViewMatrix as N).mul(vec4(turn(t.q, n), 0)).xyz);
      // Its own crown's shade, and the shadow map read just outside it (SPRITE_SHADOW_LOOKUP).
      const c: N = t.origin.add(turn(t.q, crown.xyz.mul(t.scale)));
      const out: N = crownPath(centre, c, r.mul(t.scale)).toVar();
      const through: N = out.mul(-CROWN_EXTINCTION).exp().toVar();
      const dice: N = hash(at, vec3(12.9898, 78.233, 37.719)).toVar();
      const flecked: N = mix(
        through,
        mix(
          DAPPLE_SHADE,
          1,
          smoothstep(dice.sub(0.08), dice.add(0.08), through),
        ),
        DAPPLE_MIX,
      );
      const selfT: N = mix(
        flecked,
        through,
        smoothstep(DAPPLE_FADE[0], DAPPLE_FADE[1], world.sub(U.cam).length()),
      );
      vLook.assign(vec4(tint, wind.w, selfT));
      const shadowAt: N = world.add(U.sunDir.mul(out.add(CROWN_EXIT))).toVar();
      vShadowAt.assign(shadowAt);
      lightVertex(world, shadowAt);
    }
    return world;
  })();
}

const leafOwn = (style: LeafStyle, number: number): Own => {
  const { albedo, normal } = spriteTextures(style);
  return { colour: albedo, normal, number };
};

/** The sprites that have an underside (materials.ts TREE_UNDERSIDE). */
const broad = (style: LeafStyle): boolean => styleKind(style) === 'broadleaf';

/** `prepass`: near sprites, after `leafDepthNode` has laid their depth down. */
export function leafNode(
  source: Source,
  style: LeafStyle,
  prepass: boolean,
  shape: Shape = buffers,
  at = 0,
): Material {
  const own = leafOwn(style, at);
  const m = new MeshLambertNodeMaterial({
    side: DoubleSide,
    alphaTest: ALPHA_TEST,
  });
  m.name = `gpu tree leaves ${style}`;
  share(m, broad(style) ? 'broad leaves' : 'needles', source, shape, own);
  m.positionNode = leafPosition(source, true, shape);
  m.contextNode = context({ invariant: true }) as never;
  const map: N = picture(own, 'colour', uvIn(shape)).toVar();
  const nt: N = picture(own, 'normal', uvIn(shape)).toVar();
  m.maskNode = kept();
  m.colorNode = Fn(() => {
    // Leaf to leaf inside a card (FRAGMENT_COLOR).
    const lp: N = uvIn(shape)
      .mul(
        vec2(
          CLUSTER_COLS * LEAF_SPREAD_IMAGE,
          CLUSTER_ROWS * LEAF_SPREAD_IMAGE,
        ),
      )
      .div(LEAF_SPREAD_PX)
      .toVar() as N;
    const ln: N = lp.x
      .mul(1.7)
      .add(lp.y.mul(1.3).sin().mul(2))
      .sin()
      .mul(lp.y.mul(1.9).add(lp.x.mul(1.1).sin().mul(1.5)).sin())
      .toVar();
    const lv: N = lp.x.mul(1.23).sub(lp.y.mul(0.71)).add(ln.mul(3)).sin();
    const lk: N = saturate(
      float(1.5).sub((fwidth(lp as never) as N).length()),
    ).toVar();
    const c: N = treeHue(
      map.rgb.mul(colorIn(shape)),
      vLook.x.add(lk.mul(ln).mul(LEAF_HUE)),
    )
      .mul(vLook.y.mul(lk.mul(lv).mul(LEAF_VALUE).add(1)))
      .toVar();
    if (broad(style))
      c.assign(mix(c, mix(c, vec3(dot(c, LUMA)), 0.1).mul(1.2), vSprRight.w));
    else c.mulAssign(uniformOf(treeLook.needle, 'vec3'));
    return vec4(debugged(c), map.a);
  })() as N;
  m.normalNode = Fn(() => {
    const tn: N = nt.xyz.mul(2).sub(1);
    const bend: N = float(1)
      .sub(smoothstep(20, 80, (positionView as N).length()).mul(0.6))
      .mul(SPRITE_BEND);
    return normalize(
      normalize(vSprNormal).add(
        normalize(vSprRight.xyz)
          .mul(tn.x)
          .add(normalize(vSprUp).mul(tn.y))
          .mul(bend),
      ),
    );
  })() as N;
  m.receivedShadowPositionNode = vShadowAt;
  dressLeaves(
    m,
    {
      ao: vAO,
      selfT: vSelfT,
      thickness: nt.w,
      leaf: float(1),
      shadowAt: vShadowAt,
      world: litByVertex(),
    },
    'TREE_SPRITE',
  );
  if (!prepass) m.alphaToCoverage = farLeafCoverage();
  else overDepth(m);
  return m;
}

/** Lit only where its own depth pass has drawn the surface in front; `units`: how far a last bit may be off. */
function overDepth(m: Material, units = 2): void {
  m.depthFunc = LessEqualDepth;
  m.depthWrite = false;
  m.polygonOffset = true;
  m.polygonOffsetFactor = -1;
  m.polygonOffsetUnits = -units;
}

/** The sprites' depth, before their lit pass: each covered pixel is lit once. */
export function leafDepthNode(
  source: Source,
  style: LeafStyle,
  shape: Shape = buffers,
  at = 0,
): Material {
  const own = leafOwn(style, at);
  const m = new MeshBasicNodeMaterial({
    side: DoubleSide,
    alphaTest: ALPHA_TEST,
    colorWrite: false,
  });
  m.name = `gpu tree leaves ${style} depth`;
  share(m, 'leaf depth', source, shape, own);
  m.positionNode = leafPosition(source, false, shape);
  m.contextNode = context({ invariant: true }) as never;
  m.maskNode = kept();
  m.colorNode = vec4(0, 0, 0, picture(own, 'colour', uvIn(shape)).a) as N;
  m.fog = false;
  return m;
}

/**
 * Leaves in a crown proxy's shadow: how far its surface turns from the sun where it is whole (cosine), the noise cut there
 * and at the rim, cells a metre of the sprays and of the leaves in them, and the leaves' part of the noise.
 */
const SPRAY = {
  whole: 0.7,
  dense: 0.74,
  rim: 0.2,
  cells: 3,
  leaves: 9,
  leafy: 0.45,
};

/** The crown proxies in the shadow map, with leafy holes (PROXY_HOLES). */
export function crownShadowNode(source: Source): Material {
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  m.name = 'gpu tree crown shadow';
  m.positionNode = Fn(() => {
    const t = start(source);
    const wind: N = attribute('treeWind', 'vec4');
    const p: N = (positionGeometry as N).add(sway(t, positionGeometry, wind));
    const world: N = t.origin.add(turn(t.q, p.mul(t.scale))).toVar();
    vWorld.assign(world);
    vProxy.assign(turn(t.q, normalGeometry));
    return world;
  })() as N;
  const holes = proxyHoleTexture();
  const flecks: N = vWorld.xz.sub(
    U.sunDir.xz.div(max(U.sunDir.y, 0.15)).mul(vWorld.y),
  );
  const leafy: N = vWorld.xz.add(vec2(0.37, 0.61).mul(vWorld.y));
  const gap: N = (
    texture(holes, flecks.mul((CROWN_OPEN ? 3.4 : 2.5) / PROXY_HOLE_CELLS)) as N
  ).r;
  const hole: N = (texture(holes, leafy.mul(1.7 / PROXY_HOLE_CELLS)) as N).r;
  // Towards its outline, seen from the sun, a crown is single sprays of leaves. Cut on the ground the shadow falls on, so front and
  // back share the holes and they stay where they are, however near the camera is.
  const facing: N = dot(normalize(vProxy), U.sunDir).abs();
  const at = (cells: number): N =>
    (texture(holes, flecks.mul(cells / PROXY_HOLE_CELLS)) as N).r;
  const leaves: N = mix(at(SPRAY.cells), at(SPRAY.leaves), SPRAY.leafy);
  const cut: N = mix(
    SPRAY.rim,
    SPRAY.dense,
    smoothstep(0, SPRAY.whole, facing),
  );
  const solid: N = select(
    U.gaps.greaterThan(0),
    gap.lessThanEqual(float(CROWN_OPEN ? 0.79 : 0.86).sub(U.gaps.mul(0.06))),
    hole.lessThanEqual(PROXY_HOLE_CUT),
  );
  m.maskShadowNode = solid.and(leaves.lessThanEqual(cut)) as N;
  return m;
}

// --- impostors --------------------------------------------------------------------------------------------------

/** [view cell's corner, place in the cell]. */
const vCell: N = varyingProperty('vec4', 'vTiCell');
/** [place on the quad, atlas layer, sphere radius]. */
const vQuad: N = varyingProperty('vec4', 'vTiQuad');
const vQ: N = varyingProperty('vec4', 'vTiTurn');
/** The crown's ellipsoid: [centre, radius across], and `w` of the way to the camera its half height. */
const vCrown: N = varyingProperty('vec4', 'vTiCrown');
const vToCam: N = varyingProperty('vec4', 'vTiToCam');
const vAt: N = varyingProperty('vec3', 'vTiWorld');

/** Leaf sprays a metre on a far tree seen close (`large`). */
const FAR_SPRAY = 3;

/** `pass`: the depth alone, or lit where that depth has been drawn (a far forest stands many layers deep). */
export function impostorNode(
  source: Source,
  atlas: DataArrayTexture,
  flat: boolean,
  pass?: 'depth' | 'lit',
): Material {
  const m =
    pass === 'depth'
      ? new MeshBasicNodeMaterial({ colorWrite: false })
      : new MeshLambertNodeMaterial();
  if (pass) m.contextNode = context({ invariant: true }) as never;
  const noise = proxyHoleTexture();
  m.name = flat ? 'gpu tree impostors far' : 'gpu tree impostors';
  m.positionNode = Fn(() => {
    const t = start(source);
    const pic: N = t.shape(3).x.toVar();
    const v0: N = t.shape(0, pic).toVar();
    const crown: N = t.shape(1, pic).toVar();
    vLook.assign(vec4(t.tint, 1, 1));
    const centre: N = t.origin.add(vec3(0, v0.x.mul(t.scale), 0)).toVar();
    const toCam: N = normalize((cameraPosition as N).sub(centre)).toVar();
    const right: N = normalize(
      cross(vec3(0, 1, 0), toCam).add(vec3(1e-6, 0, 0)),
    ).toVar();
    const up: N = cross(toCam, right).toVar();
    const r: N = v0.y.mul(t.scale).toVar();
    const box: N = t.shape(2, pic).toVar();
    const q: N = mix(
      box.xy,
      box.zw,
      (positionGeometry as N).xy.mul(0.5).add(0.5),
    ).toVar();
    const corner: N = q.mul(2).sub(1).toVar();
    const world: N = centre
      .add(
        right
          .mul(corner.x)
          .add(up.mul(corner.y))
          .add(flat ? vec3(0) : toCam)
          .mul(r),
      )
      .toVar();
    // The trunk's sway at this corner's height, as the branches'.
    If(t.gust.greaterThan(0), () => {
      world.addAssign(
        turn(
          t.q,
          windDir(t).mul(trunkBend(t, world.y.sub(t.origin.y).div(t.scale))),
        ).mul(t.scale),
      );
    });
    // The view cell: hemi-octahedral, the fragment blends three of its corners.
    const d: N = unturn(t.q, toCam).toVar();
    const dir: N = vec3(d.x, max(d.y, 0), d.z).toVar();
    const o: N = dir.xz.div(dir.x.abs().add(dir.z.abs()).add(dir.y)).toVar();
    const grid: N = vec2(o.x.add(o.y), o.x.sub(o.y))
      .mul(0.5)
      .add(0.5)
      .mul(IMPOSTOR_FRAMES - 1)
      .toVar();
    const f0: N = floor(grid)
      .min(IMPOSTOR_FRAMES - 2)
      .toVar();
    vCell.assign(vec4(f0, grid.sub(f0)));
    vQuad.assign(vec4(q, pic.mul(IMPOSTOR_LAYERS), r));
    vQ.assign(t.q);
    vCrown.assign(
      vec4(
        t.origin.add(turn(t.q, crown.xyz.mul(t.scale))),
        crown.w.mul(t.scale),
      ),
    );
    vToCam.assign(vec4(toCam, v0.z.mul(t.scale)));
    vAt.assign(world);
    return world;
  })() as N;

  // The three views and their weights.
  const w: N = vCell.zw;
  const flip: N = w.x.add(w.y).greaterThan(1).toVar();
  const c0: N = select(flip, vec2(1), vec2(0));
  const w3: N = select(
    flip,
    vec3(w.x.add(w.y).sub(1), float(1).sub(w.y), float(1).sub(w.x)),
    vec3(float(1).sub(w.x).sub(w.y), w.x, w.y),
  ).toVar();
  const uv: N = vQuad.xy.clamp(0.002, 0.998);
  const u0: N = vCell.xy.add(c0).add(uv).div(IMPOSTOR_FRAMES).toVar();
  const u1: N = vCell.xy.add(vec2(1, 0)).add(uv).div(IMPOSTOR_FRAMES).toVar();
  const u2: N = vCell.xy.add(vec2(0, 1)).add(uv).div(IMPOSTOR_FRAMES).toVar();
  const layer: N = floor(vQuad.z.add(0.5));
  const read = (at: N, k: number): N =>
    (texture(atlas, at) as N).depth(layer.add(k).toInt());
  const a0: N = read(u0, 0).toVar();
  const a1: N = read(u1, 0).toVar();
  const a2: N = read(u2, 0).toVar();
  const albedo: N = a0.mul(w3.x).add(a1.mul(w3.y)).add(a2.mul(w3.z)).toVar();
  const first: N = w3.x.greaterThanEqual(w3.y).and(w3.x.greaterThanEqual(w3.z));
  const second: N = w3.y.greaterThanEqual(w3.z);
  const un: N = select(first, u0, select(second, u1, u2)).toVar();
  const cover: N = select(first, a0.a, select(second, a1.a, a2.a));
  const inv: N = float(1).div(max(cover, 1e-3)).toVar();
  const nd: N = read(un, 1).mul(inv).toVar();
  const ta: N = read(un, 2).mul(inv).toVar();

  // Close by, a texel of the picture is several pixels: its soft edge is cut into sprays of leaves, its flat tone broken up
  // (metres across the quad, so they stay put on the crown).
  const large: N = flat
    ? float(0)
    : saturate(
        float(1.6).sub(
          fwidth(vQuad.xy)
            .length()
            .mul(IMPOSTOR_FRAME_PX * 1.6),
        ),
      ).toVar();
  const spray: N = texture(
    noise,
    vQuad.xy
      .mul(vQuad.w)
      .mul(2 * FAR_SPRAY)
      .div(PROXY_HOLE_CELLS),
  ).r;
  const leaflet: N = texture(
    noise,
    vQuad.xy
      .mul(vQuad.w)
      .mul(2 * FAR_SPRAY * 2.3)
      .div(PROXY_HOLE_CELLS)
      .add(0.37),
  ).r;
  // (far ones are never `large`: the noise and `ta` are not read before the cut)
  const rough: N = flat
    ? float(0)
    : spray
        .mul(0.55)
        .add(leaflet.mul(0.45))
        .sub(0.5)
        .mul(large)
        .mul(saturate(ta.z))
        .toVar();

  m.maskNode = kept().and(
    albedo.a.add(rough.mul(1.5)).greaterThanEqual(ALPHA_TEST),
  );
  if (pass === 'depth') {
    m.fog = false;
    return m;
  }
  // (kilometres off, a step in depth is metres: the least there is, or the tree behind is lit too)
  if (pass === 'lit') overDepth(m, 1);
  m.colorNode = Fn(() => {
    const s: N = albedo.rgb.div(max(albedo.a, 1e-3)).toVar();
    const linear: N = mix(
      s.add(0.055).div(1.055).pow(vec3(2.4)),
      s.div(12.92),
      step(s, vec3(0.04045)),
    );
    return vec4(
      debugged(
        treeHue(linear, vLook.x).mul(vLook.y).mul(rough.mul(1.1).add(1)),
      ),
      1,
    );
  })() as N;
  m.normalNode = normalize(
    (cameraViewMatrix as N).mul(vec4(turn(vQ, nd.xyz.mul(2).sub(1)), 0)).xyz,
  ) as N;
  // The baked surface behind the quad.
  const surface: N = vAt
    .add(
      vToCam.xyz.mul(
        nd.w
          .mul(2)
          .sub(flat ? 1 : 2)
          .mul(vQuad.w),
      ),
    )
    .toVar();
  if (!flat) {
    const clip: N = (cameraProjectionMatrix as N)
      .mul(cameraViewMatrix)
      .mul(vec4(surface, 1))
      .toVar();
    // (WebGPU's clip z is already 0..1)
    m.depthNode = clip.z.div(clip.w).clamp(0, 1);
  }
  const surfaceOf: LeafSurface = {
    ao: ta.y,
    selfT: crownPath(surface, vCrown.xyz, vec3(vCrown.w, vToCam.w, vCrown.w))
      .mul(-CROWN_EXTINCTION)
      .exp()
      .toVar(),
    thickness: ta.x,
    leaf: saturate(ta.z).toVar(),
  };
  // (read as the material is finished: before the next line)
  m.userData.leafShare = surfaceOf.leaf;
  dressLeaves(m, surfaceOf, 'TREE_IMPOSTOR');
  return m;
}
