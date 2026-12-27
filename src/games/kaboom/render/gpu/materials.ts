import type { Material, Texture } from 'three';
import type { NodeBuilder, NodeMaterial } from 'three/webgpu';
import {
  abs,
  attribute,
  atan,
  clamp,
  cross,
  dFdx,
  dFdy,
  diffuseColor,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  materialRoughness,
  mix,
  normalize,
  normalView,
  normalWorldGeometry,
  positionGeometry,
  positionLocal,
  positionView,
  positionViewDirection,
  positionWorld,
  pow,
  saturate,
  select,
  sign,
  sin,
  step,
  texture,
  uv,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vertexColor,
} from 'three/tsl';
import { after, plainColour } from '../../../../shared/gpu/hooks';
import { before } from '../../../../shared/gpu/instancing';
import type { Recipes } from '../../../../shared/gpu/picture';
import { uniformsOf, type Uniforms } from '../../../../shared/gpu/shell';
import type { F, V2, V3 } from '../../../../shared/gpu/types';
import {
  cards,
  fans,
  flags,
  flames,
  fuseGlow,
  fuseSpark,
  particles,
  teamRing,
  warning,
  words,
} from './fx';
import { sea } from './sea';
import { toon } from './toon';

/**
 * Kabooom's patched materials for `WebGPURenderer`, by the kind their `gpuMaterial` names. The GLSL beside each source
 * has the why of its look.
 */

type Slots = {
  emissiveNode: unknown;
  roughnessNode: unknown;
  normalNode: unknown;
  vertexColors: boolean;
};
const slots = (node: NodeMaterial): Slots => node as unknown as Slots;

/** The roughness `part()` wrote per vertex; geometry without it is as rough as its material. */
function ownRoughness(node: NodeMaterial, times?: F): void {
  after(node, 'setupDiffuseColor', (b) => {
    const r = b.geometry!.hasAttribute('aGloss')
      ? materialRoughness.mul(
          float(1).sub(varying(attribute('aGloss', 'float'), 'aGlossV')),
        )
      : materialRoughness;
    slots(node).roughnessNode = times ? r.mul(times) : r;
  });
}

const instanceTint = varyingProperty('vec3', 'vInstanceColor');
const tints = (b: NodeBuilder): boolean =>
  !!(b.object as { instanceColor?: unknown }).instanceColor;
const facing = (): F => dot(normalView, positionViewDirection) as unknown as F;

/** Flames light the floor and the blocks near them through the heat texture (`addGlow`). */
function heat(uniforms: Uniforms): V3 {
  const u = uniformsOf({ uniforms });
  const grid = u.v2('uGlowGrid');
  const h = u
    .map('uGlow')
    .sample(positionWorld.xz.add(grid.mul(0.5)).div(grid))
    .r.toVar();
  return mix(vec3(1, 0.45, 0.12), vec3(1, 0.85, 0.45), h.mul(h))
    .mul(h)
    .mul(0.85) as unknown as V3;
}

/** The level's detail texture, projected from three sides (`addDetail`). */
function detail(node: NodeMaterial, uniforms: Uniforms, soil: boolean): void {
  const u = uniformsOf({ uniforms });
  after(node, 'setupDiffuseColor', (b) => {
    if (!b.geometry!.hasAttribute('aDetail')) return;
    const want = varying(attribute('aDetail', 'vec3'), 'aDetailV');
    If(want.x.add(want.y).add(want.z).greaterThan(0.003), () => {
      const tw = pow(abs(normalWorldGeometry), vec3(4)).toVar();
      tw.divAssign(tw.x.add(tw.y).add(tw.z));
      const tp = positionWorld.div(u.f('uDetailTile')).toVar();
      const map = u.map('uDetail');
      const tex = map
        .sample(tp.zy)
        .rgb.mul(tw.x)
        .add(map.sample(tp.xz).rgb.mul(tw.y))
        .add(map.sample(tp.xy).rgb.mul(tw.z));
      const dw = vec3(want).toVar();
      if (soil) {
        const painted = (
          slots(node).vertexColors && b.geometry!.hasAttribute('color')
            ? vertexColor().rgb
            : vec3(1)
        ) as V3;
        const c = tints(b) ? painted.mul(instanceTint) : painted;
        const bare = clamp(c.x.sub(c.y).mul(6).add(0.5), 0, 1).toVar();
        dw.assign(
          vec3(dw.x.mul(float(1).sub(bare)), dw.y.add(dw.x.mul(bare)), dw.z),
        );
      }
      diffuseColor.rgb.mulAssign(
        dot(tex.mul(2).sub(1), dw).mul(u.f('uDetailK')).add(1),
      );
    });
  });
}

/** Uniforms as three hands them on: `uniforms` in the recipe's data holds every one of the material's. */
interface ArenaData {
  uniforms: Uniforms;
  high: boolean;
  glow: boolean;
  detail: boolean;
  soil: boolean;
}

function arena(node: NodeMaterial, _src: Material, data: unknown): void {
  const d = data as ArenaData;
  let light: unknown = d.glow ? heat(d.uniforms) : null;
  if (d.high) ownRoughness(node);
  else {
    const rim = vec3(0.75, 0.85, 1)
      .mul(0.1)
      .mul(pow(float(1).sub(saturate(facing())), 3));
    light = light ? rim.add(light as V3) : rim;
  }
  if (light) slots(node).emissiveNode = light;
  if (d.detail) detail(node, d.uniforms, d.soil);
}

const cloth = (() => {
  const hash = Fn(([p]: [V2]) =>
    fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)),
  ) as unknown as (p: unknown) => F;
  const noise = Fn(([p]: [V2]) => {
    const i = floor(p).toVar();
    const f0 = fract(p).toVar();
    const f = f0
      .mul(f0)
      .mul(float(3).sub(f0.mul(2)))
      .toVar();
    return mix(
      mix(hash(i), hash(i.add(vec2(1, 0))), f.x),
      mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), f.x),
      f.y,
    );
  }) as unknown as (p: unknown) => F;
  /** Wrinkles as height, the weave beside it. */
  return (p: V3): { height: F; weave: F } => {
    const q = vec2(atan(p.x.negate(), p.z.negate()).mul(0.35), p.y).toVar();
    const w = q.mul(1400).toVar();
    return {
      height: noise(q.mul(vec2(16, 4.5)))
        .mul(0.75)
        .add(noise(q.mul(vec2(40, 11))).mul(0.25))
        .mul(0.011)
        .toVar() as unknown as F,
      weave: sin(w.x)
        .mul(0.5)
        .add(0.5)
        .mul(sin(w.y).mul(0.5).add(0.5)) as unknown as F,
    };
  };
})();

/** Hats, vests, boots: the team colour everywhere but on the plain parts; `cloth` = cotton. */
function gear(node: NodeMaterial, _src: Material, data: unknown): void {
  const d = data as { glow: number; cloth: boolean };
  after(node, 'setupPosition', (b) => {
    if (tints(b))
      instanceTint.assign(
        mix(instanceTint, vec3(1), attribute('aPlain', 'float')),
      );
  });
  if (d.glow > 0) slots(node).emissiveNode = diffuseColor.rgb.mul(d.glow);
  if (!d.cloth) return;
  const at = varying(positionGeometry, 'gCloth') as unknown as V3;
  after(node, 'setupDiffuseColor', () => {
    const c = cloth(at);
    diffuseColor.rgb.mulAssign(
      c.weave.mul(0.06).add(0.96).mul(c.height.mul(9).add(0.9)),
    );
  });
  slots(node).normalNode = Fn(() => {
    const n = normalView.toVar();
    const h = cloth(at).height;
    const dpx = dFdx(positionView).toVar();
    const dpy = dFdy(positionView).toVar();
    const r1 = cross(dpy, n).toVar();
    const r2 = cross(n, dpx).toVar();
    const det = dot(dpx, r1).toVar();
    const grad = sign(det).mul(dFdx(h).mul(r1).add(dFdy(h).mul(r2)));
    return normalize(abs(det).mul(n).sub(grad));
  })();
}

/** The human's arrow: white outline, team fill, lit from within. */
function marker(node: NodeMaterial, _src: Material, data: unknown): void {
  const u = uniformsOf(data as { uniforms: Uniforms });
  const fill = varying(attribute('aFill', 'float'), 'mFill');
  after(node, 'setupDiffuseColor', () => {
    diffuseColor.rgb.mulAssign(mix(vec3(1), u.v3('uFill'), fill));
  });
  slots(node).emissiveNode = diffuseColor.rgb.mul(0.5);
}

/** A plinth: the instance colour on its inlay only. */
function plinth(node: NodeMaterial): void {
  after(node, 'setupPosition', (b) => {
    if (tints(b))
      instanceTint.assign(
        mix(vec3(1), instanceTint, attribute('aTint', 'float')),
      );
  });
}

/** The stick layout of this TNT's level; the others collapse. */
const pickLevel = (): void => {
  const layout = attribute('aLayout', 'float');
  positionLocal.assign(
    select(
      layout
        .greaterThan(0.5)
        .and(abs(layout.sub(attribute('aLevel', 'float'))).greaterThan(0.5)),
      vec3(0),
      positionLocal,
    ),
  );
};

/** The sticks, their caps and the fuse burning down (../tnt.ts `patchBody`). */
function sticks(node: NodeMaterial, src: Material, data: unknown): void {
  const { high } = data as { high: boolean };
  const along = attribute('aFuseT', 'float');
  const burnt = step(0, along).mul(step(attribute('aBurn', 'float'), along));
  before(node, () => {
    pickLevel();
    positionLocal.assign(
      mix(positionLocal, attribute('aFuseC', 'vec3'), burnt.mul(0.55)),
    );
  });
  // (ash is a colour of its own: the paint goes with the instance's, before it is mixed in)
  slots(node).vertexColors = false;
  after(node, 'setupPosition', () => {
    instanceTint.assign(
      mix(
        attribute('color', 'vec3').mul(instanceTint),
        vec3(0.3, 0.29, 0.27),
        burnt,
      ),
    );
  });
  slots(node).emissiveNode = vec3(1, 0.9, 0.75)
    .mul(0.3)
    .mul(pow(float(1).sub(abs(facing())), 3));
  if (high)
    ownRoughness(
      node,
      texture((src as unknown as { normalMap: Texture }).normalMap).a.mul(
        1.5,
      ) as unknown as F,
    );
}

/** The paper band: the cell round its front shows the count. */
function band(node: NodeMaterial, src: Material): void {
  before(node, pickLevel);
  const digit = varying(attribute('aDigit', 'float'), 'bDigit');
  const atlas = texture((src as unknown as { map: Texture }).map);
  plainColour(node);
  after(node, 'setupDiffuseColor', () => {
    const at = uv().toVar();
    const cell = select(
      abs(at.x.sub(0.5)).lessThan(0.5),
      floor(digit.add(0.5)),
      3,
    );
    const st = vec2(fract(at.x).add(cell).div(4), at.y);
    const un = vec2(at.x.div(4), at.y).toVar();
    diffuseColor.mulAssign(
      (
        atlas.sample(st) as unknown as {
          grad(x: unknown, y: unknown): never;
        }
      ).grad(dFdx(un), dFdy(un)),
    );
  });
}

export const RECIPES: Recipes = {
  arena: { apply: arena },
  gear: { apply: gear },
  marker: { apply: marker },
  plinth: { apply: plinth },
  sticks: { apply: sticks },
  band: { apply: band },
  toon: { apply: (node, _src, data) => toon(node, data) },
  glow: {
    apply: (node, _src, data) => {
      slots(node).emissiveNode = heat((data as ArenaData).uniforms);
    },
  },
  sea: { make: sea },
  flames: { make: flames },
  particles: { make: particles },
  words: { make: words },
  fuseGlow: { make: fuseGlow },
  fuseSpark: { make: fuseSpark },
  ring: { make: teamRing },
  warning: { make: warning },
  fans: { make: fans },
  flags: { make: flags },
  cards: { make: cards },
};
