import type { Color, DataArrayTexture, Material, Texture } from 'three';
import type { Node, NodeBuilder, NodeMaterial } from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  positionGeometry,
  positionView,
  cameraPosition,
  clamp,
  cos,
  diffuseColor,
  Discard,
  distance,
  dot,
  float,
  floor,
  fract,
  fwidth,
  If,
  length,
  materialEmissive,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalize,
  normalLocal,
  normalViewGeometry,
  normalWorld,
  normalWorldGeometry,
  positionLocal,
  positionWorld,
  sign,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  varyingProperty,
  vec2,
  vec3,
  vertexColor,
} from 'three/tsl';
import {
  asphaltEdge,
  grain,
  grainFooting,
  grainNear,
  lowSunGloss,
  SHEEN,
} from './asphalt';
import {
  camDistance,
  footing,
  groundMaterial,
  layGround,
  luma,
  scanOf,
  shared,
  type Assignable,
} from './ground';
import {
  after,
  gradientNoise,
  plainColour,
} from '../../../../shared/gpu/hooks';
import { liveTexture } from '../../../../shared/gpu/shell';
import { before, instanceOf, placed } from '../../../../shared/gpu/instancing';
import { lightEnd, skyOf } from './lights';
import { litterOn, type LitterData } from './litter';
import { gpuRecipe } from './switch';
import { TURF, turf } from './turf';
import {
  floorNoise,
  uniformOf,
  ws,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

/** Buildings, structures, cards, people and other props: what each material's own GLSL hook did, made for WebGPU. */

type Value<T = unknown> = { value: T };
const colour = diffuseColor as unknown as { rgb: Assignable<V3>; a: F };
const inv = (x: unknown): F => float(1).sub(x as F) as unknown as F;
const spots = (p: unknown): F => floorNoise(p as V2) as unknown as F;
/** Three octaves of it. */
const clouds = (p: V2): F =>
  spots(p)
    .mul(0.55)
    .add(spots(p.mul(2.3).add(7.1)).mul(0.3))
    .add(spots(p.mul(5.1).add(3.7)).mul(0.15)) as unknown as F;

const dull = (node: NodeMaterial): void => {
  const list = lightEnd.get(node) ?? [];
  list.push((l) => {
    (l.directSpecular as Assignable<V3>).assign(vec3(0));
    (l.indirectSpecular as Assignable<V3>).assign(vec3(0));
  });
  lightEnd.set(node, list);
};
/** The colour of this vertex and of this instance (three leaves it out: the recipe says where it goes). */
function paintOf(node: NodeMaterial, b: NodeBuilder): V3 | null {
  const own =
    node.vertexColors && b.geometry!.hasAttribute('color')
      ? (vertexColor().rgb as unknown as V3)
      : null;
  const o = b.object as { instanceColor?: unknown; _colorsTexture?: unknown };
  const inst = o.instanceColor
    ? (varyingProperty('vec3', 'vInstanceColor') as unknown as V3)
    : o._colorsTexture
      ? (varyingProperty('vec4', 'vBatchColor').rgb as unknown as V3)
      : null;
  return own && inst ? (own.mul(inst) as unknown as V3) : (own ?? inst);
}

/** Cards of grass, crops and reeds are lit like the ground under them: normals up on both sides, no sheen. */
export function card(
  node: NodeMaterial,
  d?: { fade?: { from: number; to: number; out?: [number, number] } },
): void {
  (node as unknown as { normalNode: unknown }).normalNode =
    normalize(normalViewGeometry);
  dull(node);
  const fade = d?.fade;
  if (!fade) return;
  // A far copy takes over from the near one (the same dither the other way round), and thins out itself in the end.
  const own = node as unknown as { alphaTest: number };
  if (fade.out) own.alphaTest /= 2;
  const plain = (
    node as unknown as { setupDiffuseColor(b: NodeBuilder): void }
  ).setupDiffuseColor.bind(node);
  (
    node as unknown as { setupDiffuseColor(b: NodeBuilder): void }
  ).setupDiffuseColor = (b) => {
    const away = distance(positionWorld.xz, cameraPosition.xz).toVar();
    const far = smoothstep(fade.from, fade.to, away).toVar();
    const dither = gradientNoise();
    if (fade.out) {
      far.mulAssign(inv(smoothstep(fade.out[0], fade.out[1], away)));
      Discard(dither.greaterThanEqual(far));
    } else Discard(dither.lessThan(far));
    plain(b);
  };
}

/** A map that is one layer of an array, by the `layer` attribute (below 0: none). */
export function layered(node: NodeMaterial, d: { maps: Value }): void {
  plainColour(node);
  const maps = texture(d.maps.value as Texture);
  after(node, 'setupDiffuseColor', () => {
    const l = attribute('layer', 'float').toVarying('vLayer');
    const t = maps.sample(uv()).depth(max(floor(l.add(0.5)), 0).toInt());
    colour.rgb.mulAssign(l.lessThan(-0.5).select(vec3(1), t.rgb));
  });
}

/** The parking lot at the start of Ajvatovci: map layer, roughness, metalness and share of the sky from `lotMat`. */
export function lot(node: NodeMaterial, d: { maps?: Value }): void {
  plainColour(node);
  const m = attribute('lotMat', 'vec4').toVarying('vLotMat');
  const maps = d.maps && texture(d.maps.value as Texture);
  if (maps)
    after(node, 'setupDiffuseColor', () => {
      const t = maps.sample(uv()).depth(max(floor(m.x.add(0.5)), 0).toInt());
      colour.rgb.mulAssign(m.x.lessThan(-0.5).select(vec3(1), t.rgb));
    });
  const n = node as unknown as Record<string, unknown>;
  n.roughnessNode = m.y;
  n.metalnessNode = m.z;
  skyOf.set(node, {
    share: m.w as unknown as F,
    reflect: (sky) => sky.mul(m.w) as unknown as V3,
  });
}

/** Numbers of the metric houses (engine/house-walls.ts, where each is explained). */
export interface HouseData {
  maps: Value<DataArrayTexture>;
  bay: number;
  roof: number;
  eave: number;
  drop: number;
  pitch: number;
  columns: { long: number; short: number };
}

/** The unit box's vertex with its details at their real size (`fixGlsl`), for an instance scaled by `scale`. */
function houseFix(p: V3, scale: V3, d: HouseData): V3 {
  const fix = attribute('fix', 'vec4');
  const code = floor(fix.w.add(0.5)).toVar();
  const out = vec3(p.add(fix.xyz.div(scale))).toVar();
  If(code.greaterThan(99.5), () => {
    // A roof's edge: the overhang shrinks on a steep roof, a hip's ridge ends move along the ridge.
    const x = code
      .mod(2)
      .greaterThan(0.5)
      .select(
        sign(p.x).mul(max(float(0.5).sub(scale.z.div(scale.x).mul(0.5)), 0)),
        p.x,
      );
    const k = min(
      1,
      scale.z.mul(d.drop).div(scale.y.mul(d.eave * 2 * d.roof)),
    ).toVar();
    out.assign(
      vec3(
        x.add(k.mul(fix.x).div(scale.x)),
        p.y.add(fix.y.div(scale.y)).sub(
          k
            .mul(abs(fix.z))
            .mul(2 * d.roof)
            .div(scale.z),
        ),
        p.z.add(k.mul(fix.z).div(scale.z)),
      ),
    );
  }).ElseIf(code.greaterThan(1.5), () => {
    // A window: spread along its wall, the ones that do not fit (or stand where the door is) fold away.
    const c = code.sub(2).toVar();
    const col = c.mod(16).toVar();
    const kind = floor(c.div(16)).toVar();
    const side = kind.greaterThan(0.5).and(kind.lessThan(1.5)).toVar();
    const len = side.select(scale.z, scale.x).toVar();
    const cap = side
      .select(float(d.columns.short), float(d.columns.long))
      .toVar();
    const fit = floor(len.div(d.pitch).add(0.35)).toVar();
    const n = min(fit, cap).toVar();
    const door = floor(max(n, 1).mul(0.5));
    const u = col
      .add(0.5)
      .sub(n.mul(0.5))
      .mul(
        fit
          .greaterThan(cap.add(0.5))
          .select(float(d.pitch).div(len), float(1).div(max(n, 1))),
      );
    const gone = col
      .greaterThan(n.sub(0.5))
      .or(kind.greaterThan(1.5).and(abs(col.sub(door)).lessThan(0.5)));
    out.assign(
      gone.select(
        vec3(0),
        side
          .select(vec3(p.x, p.y, u), vec3(u, p.y, p.z))
          .add(fix.xyz.div(scale)),
      ),
    );
  });
  return out as unknown as V3;
}

export function houseShape(node: NodeMaterial, d: HouseData, lit = true): void {
  before(node, (b) => {
    const { scale } = instanceOf(b);
    // (bridge parts wear the walls too, and have nothing to move)
    const fixed = !!b.geometry?.hasAttribute('fix');
    if (lit && fixed)
      // A hip's end plane slopes with the instance's proportions, so does its normal.
      If(attribute('fix', 'vec4').w.greaterThan(101.5), () => {
        normalLocal.assign(
          normalize(
            vec3(
              sign(normalLocal.x).mul(d.roof).mul(scale.x),
              sign(normalLocal.y).mul(0.5).mul(scale.z),
              0,
            ),
          ),
        );
      });
    if (fixed)
      positionLocal.assign(
        houseFix(positionLocal.toVar() as unknown as V3, scale, d),
      );
    if (!lit) return;
    const m = positionLocal.mul(scale).toVar();
    const n = abs(normalLocal).toVar();
    const level = n.y.greaterThan(0.5);
    const flat = fixed
      ? level.or(attribute('fix', 'vec4').w.greaterThan(99.5))
      : level;
    varyingProperty('vec2', 'vHouseUv').assign(
      flat
        .select(
          vec2(m.x, m.z.mul(1.2)),
          n.x.greaterThan(n.z).select(vec2(m.z, m.y), vec2(m.x, m.y)),
        )
        .div(d.bay),
    );
  });
}

export function house(node: NodeMaterial, d: HouseData): void {
  const detail = texture((node as unknown as { map: Texture }).map);
  plainColour(node);
  const walls = texture(d.maps.value as unknown as Texture);
  houseShape(node, d);
  after(node, 'setupDiffuseColor', () => {
    const l = attribute('layer', 'float').toVarying('vLayer');
    const t = walls
      .sample(varyingProperty('vec2', 'vHouseUv'))
      .depth(max(floor(l.add(0.5)), 0).toInt());
    colour.rgb.mulAssign(
      l.lessThan(-0.5).select(detail.sample(uv()).rgb, t.rgb),
    );
  });
}

/** The material's colour before the rain darkens it: what glows glows as when dry. */
function dryColour(node: NodeMaterial): V3 {
  const dry = shared('vec3', 'dryColour');
  after(node, 'setupDiffuseColor', () => dry.assign(colour.rgb));
  return dry;
}

/** Reflectors, sign sheeting and lamp lenses at night (engine/night-glow.ts). */
export function nightGlow(node: NodeMaterial, d: { kind: string }): void {
  let glow: V3;
  if (d.kind === 'lamp' || d.kind === 'sign')
    glow = vec3(ws.lamp.mul(d.kind === 'lamp' ? 80 : 2.2)) as unknown as V3;
  else {
    const to = ws.headPos.sub(positionWorld);
    const far = max(length(to), 0.5);
    const dir = to.div(far);
    const beam = smoothstep(0.8, 0.95, dot(dir.negate(), ws.headDir))
      .mul(max(dot(normalWorld, dir), 0))
      .mul(inv(smoothstep(110, 190, far)));
    glow = ws.head.mul(
      beam.mul(
        d.kind === 'retro'
          ? float(100).div(far.mul(0.02).add(1))
          : float(2000).div(far.mul(far).add(225)),
      ),
    ) as unknown as V3;
  }
  (node as unknown as { emissiveNode: unknown }).emissiveNode =
    materialEmissive.add(dryColour(node).mul(glow));
}

/** Along a wall and up it: the world axis closest to the wall. */
const onFace = (n: V3, p: V3): V2 =>
  vec2(abs(n.x).greaterThan(abs(n.z)).select(p.z, p.x), p.y) as unknown as V2;

/** Old concrete by a ditch (world/weathered-concrete.ts): blotches, a soil stain up to the water line, streaks, moss. */
export function weatheredConcrete(node: NodeMaterial): void {
  after(node, 'setupDiffuseColor', () => {
    const p = positionWorld;
    const n = normalWorldGeometry;
    const q = p.xz.add(vec2(p.y.mul(0.7), p.y.mul(-0.4))).toVar() as V2;
    const wear = clouds(q.mul(2.1) as V2).toVar();
    const patchy = clouds(q.mul(3.6).add(11) as V2).toVar();
    const up = smoothstep(0.55, 0.9, n.y).toVar();
    const foot = attribute('cwH', 'float').toVarying('vCwH');
    const low = inv(
      smoothstep(0.15, 0.7, foot.add(spots(q.mul(1.7)).sub(0.5).mul(0.25))),
    ).toVar();
    colour.rgb.mulAssign(wear.mul(0.5).add(0.7));
    const streak = spots(vec2(p.x.add(p.z).mul(3.1), p.y.mul(0.35)));
    const dirt = clamp(
      low
        .mul(0.75)
        .add(up.mul(patchy).mul(0.25))
        .add(
          smoothstep(0.45, 0.8, streak)
            .mul(inv(up))
            .mul(wear.mul(0.4).add(0.6))
            .mul(0.55),
        ),
      0,
      1,
    );
    colour.rgb.mulAssign(mix(vec3(1), vec3(0.62, 0.5, 0.36), dirt.mul(0.8)));
    const moss = smoothstep(
      0.6,
      0.78,
      patchy.add(low.mul(0.18)).add(up.mul(0.06)),
    ).mul(clamp(up.mul(0.7).add(low.mul(0.6)), 0, 1));
    colour.rgb.assign(
      mix(
        colour.rgb,
        vec3(0.075, 0.07, 0.03).mul(spots(q.mul(11)).mul(0.7).add(0.65)),
        moss.mul(0.7),
      ),
    );
  });
}

/** Cast concrete with its formwork's joints and tie holes, and the rain's streaks (`castFormwork`, world/v2/mesh-base.ts). */
export function formwork(
  node: NodeMaterial,
  d: { wide: number; high: number; tie: number },
): void {
  after(node, 'setupDiffuseColor', () => {
    const n = normalWorldGeometry;
    const q = onFace(
      n as unknown as V3,
      positionWorld as unknown as V3,
    ).toVar() as V2;
    const px = max(fwidth(q.x), fwidth(q.y)).toVar();
    const wall = inv(smoothstep(0.35, 0.6, abs(n.y))).toVar();
    If(wall.greaterThan(0), () => {
      const near = inv(smoothstep(0.012, 0.035, px));
      const size = vec2(d.wide, d.high);
      const f = fract(q.div(size)).toVar();
      const e = min(f, float(1).sub(f)).mul(size).toVar();
      const w = max(0.008, px).toVar();
      const joint = inv(smoothstep(w.mul(0.5), w.mul(1.5), min(e.x, e.y)));
      const t = fract(q.div(d.tie).add(0.5)).sub(0.5).mul(d.tie);
      const hole = inv(smoothstep(0.012, px.add(0.02), length(t)));
      const run = smoothstep(0.55, 0.85, spots(q.mul(vec2(3.1, 0.35)))).mul(
        clouds(q.mul(vec2(0.7, 0.2)) as V2)
          .mul(0.45)
          .add(0.55),
      );
      const blot = clouds(q.mul(0.8).add(5) as V2);
      colour.rgb.mulAssign(mix(1, blot.mul(0.24).add(0.86), wall));
      colour.rgb.mulAssign(
        mix(vec3(1), vec3(0.68, 0.65, 0.6), wall.mul(run).mul(0.55)),
      );
      colour.rgb.mulAssign(
        inv(wall.mul(near).mul(joint.mul(0.32).add(hole.mul(0.5)))),
      );
    });
  });
}

/** A stone wall by a busy road: soot and rain streaks, lime blooms, dark expansion joints (`mixedStone`, world/v2/mesh-base.ts). */
export function stainedStone(node: NodeMaterial, d: { joint: number }): void {
  after(node, 'setupDiffuseColor', () => {
    // (the walls' uvs: 2 m units, along and up)
    const q = uv().mul(2).toVar() as unknown as V2;
    const run = smoothstep(0.42, 0.8, spots(q.mul(vec2(1.9, 0.16)))).mul(
      clouds(q.mul(vec2(0.5, 0.25)) as V2)
        .mul(0.6)
        .add(0.4),
    );
    const soot = smoothstep(
      0.35,
      0.7,
      clouds(q.mul(vec2(0.22, 0.3)).add(3) as V2),
    );
    const lime = smoothstep(
      0.58,
      0.8,
      clouds(q.mul(vec2(0.55, 0.4)).add(20) as V2),
    ).mul(smoothstep(0.35, 0.7, spots(q.mul(vec2(5, 1.3)))));
    const px = fwidth(q.x).toVar();
    const off = abs(fract(q.x.div(d.joint)).sub(0.5))
      .mul(d.joint)
      .toVar();
    const joint = inv(smoothstep(0.012, px.add(0.03), off)).mul(
      inv(smoothstep(0.05, 0.15, px)),
    );
    const seep = inv(smoothstep(0, 0.45, off)).mul(
      spots(q.mul(vec2(3, 0.5)).add(9)),
    );
    const dirt = clamp(
      run.mul(0.7).add(soot.mul(0.4)).add(seep.mul(0.6)),
      0,
      1,
    );
    colour.rgb.mulAssign(mix(vec3(1), vec3(0.44, 0.435, 0.43), dirt));
    colour.rgb.assign(mix(colour.rgb, vec3(0.5, 0.47, 0.43), lime.mul(0.4)));
    colour.rgb.mulAssign(inv(joint.mul(0.75)));
  });
}

/** Old painted steel in the weather, or the sooty rusty steel of a tunnel (`weatheredSteel`, world/v2/mesh-base.ts). */
export function steel(node: NodeMaterial, d: { rusty: boolean }): void {
  after(node, 'setupDiffuseColor', () => {
    const n = normalize(normalWorldGeometry).toVar();
    const p = positionWorld;
    const wall = inv(smoothstep(0.35, 0.6, abs(n.y))).toVar();
    const q = wall
      .greaterThan(0.5)
      .select(onFace(n as unknown as V3, p as unknown as V3), p.xz)
      .toVar() as unknown as V2;
    const c = vec3(colour.rgb).toVar();
    const cloud = (sx: number, sy: number, move: number) =>
      clouds(q.mul(vec2(sx, sy)).add(move) as V2);
    if (d.rusty) {
      const paint = smoothstep(0.3, 0.56, cloud(0.9, 1.8, 5));
      const scale = vec3(0.2, 0.12, 0.07).mul(
        cloud(5.3, 5.3, 7).mul(0.7).add(0.6),
      );
      c.assign(mix(scale, c, paint));
      const bloom = smoothstep(0.74, 0.88, cloud(3.1, 3.1, 31));
      c.assign(mix(c, vec3(0.3, 0.15, 0.07), bloom.mul(0.45)));
      c.mulAssign(
        inv(
          smoothstep(0.6, 0.9, n.y.negate())
            .mul(0.35)
            .mul(cloud(1.3, 1.3, 2)),
        ),
      );
    } else {
      const fade = smoothstep(0.3, 0.72, cloud(0.45, 0.9, 3));
      const grey = vec3(dot(c, vec3(0.3, 0.5, 0.2)));
      c.assign(mix(c, mix(grey, c, 0.45).mul(1.3).add(0.02), fade.mul(0.85)));
    }
    c.mulAssign(cloud(3.7, 3.7, 11).mul(0.34).add(0.8));
    const run = smoothstep(0.4, 0.8, spots(q.mul(vec2(2.3, 0.3)))).mul(
      cloud(0.6, 0.15, 0).mul(0.6).add(0.4),
    );
    c.mulAssign(mix(vec3(1), vec3(0.5, 0.48, 0.44), wall.mul(run).mul(0.8)));
    const spot = smoothstep(0.76, 0.9, cloud(2.6, 2.6, 21));
    const bleed = smoothstep(0.7, 0.88, cloud(2.6, 0.55, 21)).mul(wall);
    const rust = vec3(0.17, 0.1, 0.06).mul(spots(q.mul(9)).mul(0.5).add(0.75));
    c.assign(mix(c, rust, clamp(spot.mul(0.7).add(bleed.mul(0.22)), 0, 0.7)));
    const top = smoothstep(0.6, 0.9, n.y);
    c.assign(
      mix(
        c,
        vec3(0.2, 0.18, 0.15),
        top.mul(cloud(1.7, 1.7, 0).mul(0.35).add(0.35)),
      ),
    );
    colour.rgb.assign(c);
  });
}

/** The terrain's uniforms the verge reads, and where its relief starts to fade (share of the detail distance). */
export interface VergeData {
  uniforms: Record<string, Value>;
  reliefFade: number;
}
/**
 * Bare earth and old litter behind a parkway's kerb, ragged into the grass (`vergeDirtMaterial`): the terrain's scans where
 * the terrain has them. Vertex red = the way across, green = the way in from the strip's end.
 */
export function verge(node: NodeMaterial, d: VergeData): void {
  node.vertexColors = false;
  const num = (k: string): F => uniformOf(d.uniforms[k], 'float');
  groundMaterial(node, () => {
    const at = vertexColor().toVar();
    const across = at.r;
    const q = positionWorld.xz.toVar() as unknown as V2;
    const edge = clouds(q.mul(0.6).add(3) as V2)
      .mul(0.45)
      .add(0.55)
      .add(spots(q.mul(2.5)).sub(0.5).mul(0.22))
      .toVar();
    const alpha = inv(smoothstep(edge.sub(0.22), edge, across))
      .mul(smoothstep(0.22, 0.4, clouds(q.mul(0.12).add(9) as V2)))
      .mul(
        inv(
          smoothstep(0.7, 0.85, spots(q.mul(2.2).add(4)))
            .mul(smoothstep(0.2, 0.7, across))
            .mul(0.6),
        ),
      )
      // (its ends break up into patches)
      .mul(
        smoothstep(
          0,
          0.25,
          at.g.mul(1.3).sub(clouds(q.mul(1.4).add(17) as V2)),
        ),
      );
    const away = camDistance().toVar();
    const detail = num('uDetail');
    const within = (from: number) =>
      detail
        .greaterThan(0)
        .select(inv(smoothstep(detail.mul(from), detail, away)), 0)
        .toVar() as unknown as F;
    const g = footing(q, within(0.8));
    // Old leaves and stalks in drifts on the earth.
    const lie = smoothstep(0.35, 0.65, clouds(q.mul(0.8).add(23) as V2))
      .mul(0.6)
      .add(0.1)
      .toVar() as unknown as F;
    const laid = layGround(
      [
        { scan: scanOf('soil'), weight: inv(lie), relief: 0.35 },
        { scan: scanOf('litter'), weight: lie, relief: 0.4 },
      ],
      g,
    );
    const shown = within(d.reliefFade);
    return {
      colour: laid.colour,
      rough: mix(0.96, laid.rough, shown) as unknown as F,
      relief: {
        slope: laid.slope.mul(num('uScanRelief')) as unknown as V2,
        height: laid.height,
        amount: shown.mul(num('uRelief')) as unknown as F,
        g,
      },
      alpha: alpha as unknown as F,
    };
  });
}

/** Paving of the road network with the leaves that lie on it (`pavingLitter`, world/v2/mesh-base.ts). */
export function paving(
  node: NodeMaterial,
  d: LitterData & { amount: number; asphalt?: number },
): void {
  const { map } = node as unknown as { map: Texture | null };
  groundMaterial(node, () => {
    const ground = float(
      (node as unknown as { roughness: number }).roughness,
    ).toVar();
    if (map && d.asphalt) {
      const at = uv().mul(d.asphalt).toVar() as unknown as V2;
      const near = grainNear(at).toVar() as unknown as F;
      const grainAt = grainFooting(at);
      If(near.greaterThan(0), () => {
        const tile = texture(map);
        const t = uv().mul(vec2(map.repeat.x, map.repeat.y));
        const close = grain(
          near,
          grainAt,
          tile.sample(t).level(float(0)).rgb.toVar() as unknown as V3,
          (level) => tile.sample(t).level(level).rgb as unknown as V3,
        );
        colour.rgb.mulAssign(close.tone);
        ground.mulAssign(close.rough);
      });
    }
    const g = footing(positionWorld.xz as unknown as V2, null);
    const l = litterOn(
      d,
      g,
      positionWorld.y as unknown as F,
      float(d.amount) as unknown as F,
      float(1) as unknown as F,
    );
    colour.rgb.assign(mix(colour.rgb, l.colour, l.cover));
    const gloss =
      d.asphalt && lowSunGloss(normalize(normalViewGeometry) as unknown as V3);
    return {
      colour: vec3(1) as unknown as V3,
      rough: mix(ground, 0.96, l.cover) as unknown as F,
      shine: gloss
        ? (gloss.mul(SHEEN).mul(float(1).sub(l.cover)).add(1) as unknown as F)
        : undefined,
    };
  });
}

/**
 * A country road's patches, potholes and cracks (`mats.wear`, world/v2/mesh-base.ts): close up, the same scanned stones
 * as the asphalt under them (`grain`, ./asphalt.ts), or they lie smooth over it.
 */
export function wear(node: NodeMaterial): void {
  groundMaterial(node, () => {
    const rough = float(
      (node as unknown as { roughness: number }).roughness,
    ).toVar();
    const at = positionWorld.xz as unknown as V2;
    const near = grainNear(at).toVar() as unknown as F;
    const grainAt = grainFooting(at);
    If(near.greaterThan(0), () => {
      // (a level grey in: only the scan's stones, none of the flattening - the atlas's clear texels would darken a blur)
      const flat = vec3(0.1) as unknown as V3;
      const close = grain(near, grainAt, flat, () => flat);
      colour.rgb.mulAssign(close.tone);
      rough.mulAssign(close.rough);
    });
    return { colour: vec3(1) as unknown as V3, rough };
  });
}

/**
 * A mown lawn on a mesh of its own (`lawn`, world/v2/mesh-base.ts): blades `height` m high and `apart` m from each other near
 * the camera, as the ground has. The tile's own printed blades blur away under them.
 */
export function lawn(
  node: NodeMaterial,
  d: { height: number; apart: number },
): void {
  const { map } = node as unknown as { map: Texture | null };
  after(node, 'setupDiffuseColor', () => {
    const away = camDistance().toVar() as unknown as F;
    if (map) {
      const tile = texture(map);
      const at = uv().mul(vec2(map.repeat.x, map.repeat.y));
      const print = tile.sample(at).rgb;
      const plain = tile.sample(at).bias(float(4)).rgb;
      colour.rgb.mulAssign(
        mix(
          plain.div(max(print, 0.01)),
          vec3(1),
          smoothstep(TURF.from, TURF.to, away),
        ),
      );
    }
    const p = positionWorld.xz.toVar() as unknown as V2;
    colour.rgb.assign(
      turf(
        colour.rgb.mul(1.12).toVar() as unknown as V3,
        float(1) as unknown as F,
        float(1) as unknown as F,
        p,
        footing(p, null),
        away,
        vec3(d.height, 1, 0) as unknown as V3,
        d.apart,
      ),
    );
  });
}

/** A flush kerb strip with the verge crumbled onto its outer edge (`edgeKerbMaterial`, world/barrier-mesh.ts). */
export function edgeKerb(
  node: NodeMaterial,
  d: { core: number; loose: number; tile: number },
): void {
  after(node, 'setupDiffuseColor', () => {
    const t = uv().mul(d.tile).toVar();
    const pix = max(fwidth(t.y), 1e-4) as unknown as F;
    asphaltEdge(
      colour.rgb,
      t.y.sub(0.03 + d.core) as unknown as F,
      d.loose,
      t.x as unknown as F,
      pix,
    );
  });
}

/** A railway's bed: its sleepers from the canvas, real stones between them (`ballastMaterial`, world/rail-mesh.ts). */
export function ballast(
  node: NodeMaterial,
  d: { scan: Texture; wide: number; long: number; size: number; mean: number },
): void {
  after(node, 'setupDiffuseColor', () => {
    const t = uv().mul(vec2(d.wide, d.long)).toVar();
    const sleeper = step(abs(t.x.sub(d.wide / 2)), 1.3).mul(
      step(abs(t.y.mod(d.long / 2).sub(d.long / 4)), 0.12),
    );
    const stone = texture(d.scan).sample(t.div(d.size)).rgb;
    colour.rgb.mulAssign(
      mix(luma(stone as unknown as V3).div(d.mean), 1, sleeper),
    );
  });
}

/** Overhead cables (world/cable-material.ts): thinner than their one-pixel line from `full` m on. */
export function cable(node: NodeMaterial, d: { full: number }): void {
  after(node, 'setupDiffuseColor', () => {
    (colour.a as Assignable<F>).mulAssign(
      min(float(d.full).div(camDistance()), 1),
    );
  });
}

/** Hand flags (engine/materials.ts): pole and cloth lean about the hand, the cloth swings about the pole. */
export function handFlag(node: NodeMaterial, d: { time: Value<number> }): void {
  before(node, (b) => {
    const { at } = instanceOf(b);
    const time = uniformOf(d.time, 'float');
    const phase = at.x.mul(0.7).add(at.z.mul(0.9)).toVar();
    const rel = attribute('flagRel', 'vec3');
    const wave = (k: number, p: F) => sin(time.mul(k).add(p));
    const lean = wave(6, phase as unknown as F)
      .mul(0.42)
      .add(wave(10, phase.mul(2) as unknown as F).mul(0.12))
      .toVar();
    const x = cos(lean).mul(rel.x).sub(sin(lean).mul(rel.y)).toVar();
    const y = sin(lean).mul(rel.x).add(cos(lean).mul(rel.y));
    const turn = attribute('flutter', 'float')
      .mul(0.5)
      .mul(wave(11, phase.mul(1.3).add(1) as unknown as F))
      .toVar();
    positionLocal.addAssign(
      vec3(
        cos(turn).mul(x).add(sin(turn).mul(rel.z)),
        y,
        cos(turn).mul(rel.z).sub(sin(turn).mul(x)),
      ).sub(rel),
    );
  });
  (node as unknown as { emissiveNode: unknown }).emissiveNode =
    materialEmissive.add(dryColour(node).mul(0.45));
}

interface SkinData {
  uMask: Value<Texture | null>;
  uSkinMul: Value<Color>;
}

/** Skin tone over a painted body, the eyes and teeth left white by the mask (engine/people-skin-material.ts). */
export function skin(node: NodeMaterial, d: SkinData): void {
  if (!d.uMask.value) return;
  // One shader for every tone (`sameShader`): tone and mask are those of the material being drawn.
  const own = (f: { material: Material }) =>
    (gpuRecipe(f.material)?.data as SkinData | undefined) ?? d;
  const mask = liveTexture(d.uMask.value, (f) => own(f).uMask.value);
  const tone = uniform(d.uSkinMul.value.clone()).onObjectUpdate(
    ((f: { material: Material }) => own(f).uSkinMul.value) as never,
  );
  after(node, 'setupDiffuseColor', () => {
    colour.rgb.mulAssign(
      mix(tone, vec3(0.7), (mask.sample(uv()) as unknown as { r: F }).r),
    );
  });
}

/**
 * Paint over a car's own picture where a mask is white. `ref`: the picture's brightness counts as shading of the paint
 * (parked trucks), else it is multiplied as it is (background traffic).
 */
export function masked(
  node: NodeMaterial,
  d: { mask: Texture | null; ref?: number },
): void {
  const map = (node as unknown as { map: Texture | null }).map;
  plainColour(node);
  const picture = map && texture(map);
  const mask = d.mask && texture(d.mask);
  after(node, 'setupDiffuseColor', (b) => {
    const paint = paintOf(node, b);
    const c = (picture ? picture.sample(uv()).rgb : vec3(1)) as unknown as V3;
    if (!paint) return void colour.rgb.assign(c);
    const k = mask ? mask.sample(uv()).r : float(1);
    const seen = c.toVar() as unknown as V3;
    colour.rgb.assign(
      d.ref
        ? mix(seen, paint.mul(min(luma(seen).div(d.ref), 1.35)), k)
        : seen.mul(mix(vec3(1), paint, k)),
    );
  });
}

/** Leaves and boards of the pack trees: a season's tint, no sheen (assets/builders/tree-packs.ts). */
export function packTint(node: NodeMaterial, d: { tint: Value }): void {
  after(node, 'setupDiffuseColor', () => {
    colour.rgb.mulAssign(uniformOf(d.tint, 'vec3'));
  });
  dull(node);
}

/** The mean brightness a staff atlas's neutral cloth stands for, and what a painted one keeps of the colour. */
interface CastData {
  /** Staff: the mask of the cloth, and the colours of top, legs, trim and accent. */
  paint?: { mask: Texture | null; colours: Color[]; neutral: number };
  /** Sitting or squatting: the head follows the car (`wsWatch`). */
  low: boolean;
}

/** A person of the cast: staff cloth in the team's colours or a visitor's `wear`, a head that turns (`castMaterial`). */
export function cast(node: NodeMaterial, d: CastData): void {
  const p = d.paint;
  // One shader for every team (`sameShader`): mask and colours are those of the material being drawn.
  const own = (f: { material: Material }) =>
    (gpuRecipe(f.material)?.data as CastData | undefined)?.paint ?? p!;
  const mask = p?.mask && liveTexture(p.mask, (f) => own(f).mask);
  const colours = (p?.colours ?? []).map((c, i) =>
    uniform(c.clone()).onObjectUpdate(
      ((f: { material: Material }) => own(f).colours[i]) as never,
    ),
  );
  after(node, 'setupDiffuseColor', (b) => {
    if (!(node as unknown as { map: Texture | null }).map) return;
    if (!p) {
      if (!b.geometry!.hasAttribute('wear')) return;
      const wear = attribute('wear', 'vec4').toVarying('vWear');
      colour.rgb.assign(
        mix(colour.rgb, wear.rgb.mul(32).mul(luma(colour.rgb)), wear.a),
      );
      return;
    }
    if (!mask) return;
    const z = (mask.sample(uv()) as unknown as V4).rgb.toVar();
    const acc = min(z.r, z.b).toVar();
    const top = z.r.sub(acc).toVar();
    const trim = z.b.sub(acc).toVar();
    const [c0, c1, c2, c3] = colours;
    const col = c0.mul(top).add(c1.mul(z.g)).add(c2.mul(trim)).add(c3.mul(acc));
    const painted = min(top.add(z.g).add(trim).add(acc), 1);
    colour.rgb.assign(
      colour.rgb
        .mul(float(1).sub(painted))
        .add(
          col.mul((colour.rgb as unknown as { r: F }).r.mul(0.85 / p.neutral)),
        ),
    );
  });
  if (d.low) before(node, headTurn);
}

/** `HEAD_TURN_PARS`: a head turns about its neck towards the car, up to 75 degrees; a car behind is let go. */
function headTurn(b: NodeBuilder): void {
  if (!b.geometry!.hasAttribute('headTurn')) return;
  const turn = attribute('headTurn', 'vec3');
  const whole = modelWorldMatrix as unknown as {
    element(i: number): Node<'vec4'>;
    mul(v: unknown): Node<'vec4'>;
  };
  const instanced = (b.object as { isInstancedMesh?: boolean }).isInstancedMesh;
  const axis = (i: number) =>
    (instanced ? whole.mul(placed.element(i)) : whole.element(i)).xyz;
  const at = axis(3).toVar();
  const d = vec3(ws.watch.x.sub(at.x), 0, ws.watch.y.sub(at.z)).toVar();
  const a = atan(
    dot(d, normalize(axis(0))),
    dot(d, normalize(axis(2))).add(1e-5),
  ).toVar();
  const near = inv(smoothstep(ws.watch.w, ws.watch.w.add(6), length(d)));
  const yaw = clamp(a, -1.3, 1.3)
    .mul(inv(smoothstep(1.9, 2.7, abs(a))))
    .mul(near)
    .mul(ws.watch.z)
    .mul(max(turn.z, 0))
    .toVar();
  const c = cos(yaw).toVar();
  const s = sin(yaw).toVar();
  // (GLSL's mat2( c, -s, s, c ) * v)
  const turned = (v: { x: F; z: F }, from: V2): V2 => {
    const p = vec2(v.x, v.z).sub(from).toVar();
    return vec2(c.mul(p.x).add(s.mul(p.y)), c.mul(p.y).sub(s.mul(p.x))).add(
      from,
    ) as unknown as V2;
  };
  const n = turned(normalLocal, vec2(0) as unknown as V2);
  normalLocal.assign(vec3(n.x, normalLocal.y, n.y));
  const p = turned(positionLocal, turn.xy.mul(2) as unknown as V2);
  positionLocal.assign(vec3(p.x, positionLocal.y, p.y));
}

/** The livery painted on a race suit, under its folds (engine/crew-suit-material.ts). */
export function suit(node: NodeMaterial, d: { paint: Texture }): void {
  after(node, 'setupDiffuseColor', () => {
    if ((node as unknown as { map: Texture | null }).map)
      colour.rgb.mulAssign(texture(d.paint).sample(uv()).rgb);
  });
}

interface ScapeData {
  uniforms: {
    uTile: Value;
    uSun?: Value;
    uSky?: Value;
    uSunMap: Value<Texture>;
    uGrain?: Value<Texture>;
  };
  range: number;
  /** From how far into the view on what stands near shows (x the camera's distance to the car), null = at any. */
  behind: number[] | null;
  ring?: number[];
  half?: number;
  detail?: number;
}
/** The sun's share of a point of a stage scape at the hour shown (game/stage-scape.ts). */
const scapeSun = (d: ScapeData): F => {
  const tile = uniformOf(d.uniforms.uTile, 'vec4');
  const t = texture(d.uniforms.uSunMap.value).sample(uv().mul(0.5).add(tile.xy))
    .r as unknown as F;
  return t.mul(t).mul(d.range) as unknown as F;
};
/** 1 = behind the car, 0 = between it and the camera. */
const scapeBehind = (d: ScapeData): F =>
  smoothstep(
    d.behind![0],
    d.behind![1],
    positionView.z.negate().div(uniformOf(d.uniforms.uTile, 'vec4').w),
  ) as unknown as F;
/** The land round the car select: the sky's and the sun's light on its picture. */
export function scapeStrip(node: NodeMaterial, d: ScapeData): void {
  after(node, 'setupDiffuseColor', () => {
    colour.rgb.mulAssign(
      uniformOf(d.uniforms.uSky!, 'vec3').add(
        uniformOf(d.uniforms.uSun!, 'vec3').mul(scapeSun(d)),
      ) as unknown as V3,
    );
    if (!d.behind) return;
    diffuseColor.a.mulAssign(scapeBehind(d));
    Discard(diffuseColor.a.lessThan(0.02));
  });
}
/** The ground under the car there: the stage's own shadows on it, the road's grain. */
export function scapeGround(node: NodeMaterial, d: ScapeData): void {
  after(node, 'setupDiffuseColor', () => {
    const at = positionGeometry.xz;
    const r = at.length().toVar();
    colour.rgb.mulAssign(
      texture(d.uniforms.uGrain!.value).sample(at.div(d.detail!)).r.mul(2),
    );
    diffuseColor.a.assign(
      smoothstep(d.ring![0], d.ring![1], r)
        .mul(scapeBehind(d))
        .oneMinus()
        .mul(smoothstep(d.half! * 0.9, d.half!, r).oneMinus()),
    );
    Discard(diffuseColor.a.lessThan(0.02));
  });
  const end = lightEnd.get(node) ?? [];
  end.push((light) => {
    const s = scapeSun(d).mul(uniformOf(d.uniforms.uTile, 'vec4').z).toVar();
    for (const l of [light.directDiffuse, light.directSpecular])
      (l as unknown as Assignable<V3>).mulAssign(s);
  });
  lightEnd.set(node, end);
}
