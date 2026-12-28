import type { NodeMaterial } from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  cross,
  dFdx,
  dFdy,
  diffuseColor,
  Discard,
  dot,
  float,
  fwidth,
  If,
  length,
  log2,
  max,
  mix,
  normalize,
  positionGeometry,
  positionLocal,
  positionWorld,
  pow,
  smoothstep,
  varyingProperty,
  vec2,
  vec3,
  vec4,
  vertexIndex,
} from 'three/tsl';
import { NodeMaterial as Plain } from 'three/webgpu';
import type { ShaderMaterial } from 'three';
import { shared, type Assignable } from './ground';
import { after, bayer8 } from '../../../../shared/gpu/hooks';
import {
  floorNoise,
  mapOf,
  uniformOf,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

type Uniforms = Record<string, { value: unknown }>;
const v4 = (x: unknown) => x as V4;

/** The far forest's shell (world/far-forest.ts): the canopy as a surface past the last single trees. */
export interface ShellData {
  uniforms: Uniforms;
  lift: number;
  overhang: number;
  /** Metres of one crown tile. */
  tile: number;
  tintRange: number;
}

export function farForest(node: NodeMaterial, d: ShellData): void {
  const u = d.uniforms;
  const shape = mapOf(u.ffShape);
  const map = uniformOf(u.ffMap, 'vec4');
  const base = uniformOf(u.ffBase, 'float');
  const uvOf = (xz: V2) => xz.sub(map.xy).mul(map.zw) as unknown as V2;
  const normal = varyingProperty(
    'vec3',
    'vShellN',
  ) as unknown as Assignable<V3>;

  // The surface's height, averaged over a few of the ring's own spacings: a coarse vertex never lands on one crown.
  const heightAt = (xz: V2, s: F): F => {
    const cell = float(1).div(
      map.z.mul(float((shape as unknown as { size(l: number): V2 }).size(0).x)),
    );
    const t = v4(
      shape.sample(uvOf(xz)).level(max(0, log2(s.mul(4).div(cell))) as never),
    ).toVar();
    return base.add(mix(t.b, t.r, smoothstep(0, 0.35, t.g))) as unknown as F;
  };
  after(node, 'setupPosition', () => {
    const info = attribute('ffInfo', 'vec3');
    const xz = positionGeometry.xz
      .add(uniformOf(u.ffCentre, 'vec2'))
      .toVar() as unknown as V2;
    const s = info.z.toVar() as unknown as F;
    const h = float(0).toVar();
    // (an odd vertex on a ring's outer edge: between the two of the next ring)
    If(info.x.notEqual(0).or(info.y.notEqual(0)), () => {
      const wide = s.mul(2) as unknown as F;
      h.assign(
        heightAt(xz.sub(info.xy) as unknown as V2, wide)
          .add(heightAt(xz.add(info.xy) as unknown as V2, wide))
          .mul(0.5),
      );
    }).Else(() => {
      h.assign(heightAt(xz, s));
    });
    const side = (x: V2) => heightAt(xz.add(x) as unknown as V2, s);
    const ex = vec2(s, 0) as unknown as V2;
    const ez = vec2(0, s) as unknown as V2;
    normal.assign(
      normalize(
        vec3(
          side(ex.negate() as unknown as V2).sub(side(ex)),
          s.mul(2),
          side(ez.negate() as unknown as V2).sub(side(ez)),
        ),
      ),
    );
    positionLocal.assign(vec3(xz.x, h.add(s.mul(d.lift)), xz.y));
  });

  const bent = shared('vec3', 'shellNormal');
  after(node, 'setupDiffuseColor', () => {
    const p = positionWorld;
    const uv = uvOf(p.xz as unknown as V2).toVar() as unknown as V2;
    const t = v4(shape.sample(uv)).toVar();
    const away = length(p.xz.sub(cameraPosition.xz)).toVar();
    const from = uniformOf(u.ffFrom, 'float');
    const to = uniformOf(u.ffTo, 'float');
    const shown = smoothstep(from.mul(0.85), from, away)
      .mul(
        float(1).sub(
          smoothstep(to.add(d.overhang * 0.4), to.add(d.overhang), away),
        ),
      )
      .mul(smoothstep(0.12, 0.5, t.g));
    // The other side of the far trees' dither: they keep what this drops.
    Discard(bayer8().lessThan(float(1).sub(shown)));
    const tint = v4(mapOf(u.ffTint).sample(uv)).rgb.toVar();
    // Crowns from above, or along a steep face: three planes on world axes by the shell's smooth normal.
    const n = normalize(normal).toVar();
    const w = pow(n.abs(), vec3(4)).toVar();
    w.divAssign(w.x.add(w.y).add(w.z));
    const crown = mapOf(u.ffCrown);
    const shade = float(0).toVar();
    const bend = vec3(0).toVar();
    const plane = (at: unknown, k: F, to3: (o: V2) => unknown) => {
      const c = v4(crown.sample((at as V2).div(d.tile))).toVar();
      shade.addAssign(c.r.mul(k));
      bend.addAssign((to3(c.gb.mul(2).sub(1) as unknown as V2) as V3).mul(k));
    };
    plane(p.xz, w.y as unknown as F, (o) => vec3(o.x, 0, o.y));
    plane(p.zy, w.x as unknown as F, (o) => vec3(0, o.y, o.x));
    plane(p.xy, w.z as unknown as F, (o) => vec3(o.x, o.y, 0));
    diffuseColor.rgb.assign(
      tint
        .mul(tint)
        .mul(d.tintRange)
        .mul(shade)
        .mul(uniformOf(u.ffShade, 'float')),
    );
    bent.assign(
      normalize(cameraViewMatrix.mul(vec4(n.sub(bend.mul(0.45)), 0)).xyz),
    );
  });
  (node as NodeMaterial & { normalNode: unknown }).normalNode = bent;
}

/** The land beyond the streamed terrain (world/horizon.ts), with a projection of its own. */
export interface HorizonData {
  uniforms: Uniforms;
  land: boolean;
  sink: number;
  fade: number;
  tintRange: number;
}

const grey = (c: V3): F => dot(c, vec3(0.3, 0.59, 0.11)) as unknown as F;

export function horizon(node: NodeMaterial, d: HorizonData): void {
  const u = d.uniforms;
  const rect = uniformOf(u.uHorizonRect, 'vec4');
  const cut = uniformOf(u.uHorizonCut, 'float');
  const inside = (p: V3) =>
    p.x
      .greaterThan(rect.x)
      .and(p.z.greaterThan(rect.y))
      .and(p.x.lessThan(rect.z))
      .and(p.z.lessThan(rect.w));
  after(node, 'setupPosition', () => {
    const p = positionLocal as unknown as V3;
    const away = length(p.xz.sub(cameraPosition.xz));
    // Sunk where it meets the streamed terrain, so the coarse surface never pokes through its edge.
    positionLocal.y.subAssign(
      inside(p).select(
        float(1)
          .sub(smoothstep(cut, cut.add(d.fade), away))
          .mul(d.sink),
        0,
      ),
    );
  });
  const m = node as NodeMaterial & { vertexNode: unknown };
  m.vertexNode = uniformOf(u.uHorizonProj, 'mat4').mul(
    cameraViewMatrix.mul(vec4(positionLocal, 1)),
  );
  after(node, 'setupDiffuseColor', () => {
    const p = positionWorld as unknown as V3;
    // (first: most of the backdrop lies under the streamed terrain, on every map)
    Discard(inside(p).and(length(p.xz.sub(cameraPosition.xz)).lessThan(cut)));
    if (d.land) land(p, u, d.tintRange);
  });
}

/** 100 / 300 m cells as land: ragged woods in the stage's crown colour, mottled fields, rock on steep faces. */
function land(p: V3, u: Uniforms, tintRange: number): void {
  const at = p.xz.toVar() as unknown as V2;
  const step = length(fwidth(at)).toVar();
  /** Noise with cells of `s` metres, its mean once they are a pixel or two wide. */
  const grain = (s: number) =>
    mix(
      floorNoise(at.div(s) as unknown as V2),
      0.5,
      smoothstep(0.25, 0.6, step.div(s)),
    ).toVar();
  const color = uniformOf(u.uHzForest, 'vec3');
  const forest = mix(color, vec3(grey(color)), 0.25)
    .mul(0.68)
    .toVar();
  const cover = attribute('hzTree', 'float').toVarying('vHzTree').toVar();
  const map = uniformOf(u.ffMap, 'vec4');
  // (looked up some metres off at random: the estimate's blocks never show as squares)
  const j = vec2(
    floorNoise(at.div(37) as unknown as V2),
    floorNoise(at.div(37).add(17.3) as unknown as V2),
  );
  const uv = at.add(j.sub(0.5).mul(50)).sub(map.xy).mul(map.zw).toVar();
  // (taken before the branch: a pixel far away covers many of the map's texels)
  const dx = dFdx(uv).toVar();
  const dy = dFdy(uv).toVar();
  const read = (t: { value: unknown }) =>
    v4(mapOf(t).sample(uv).grad(dx, dy)).toVar();
  If(map.z.greaterThan(0), () => {
    If(
      uv.x
        .greaterThan(0)
        .and(uv.y.greaterThan(0))
        .and(uv.x.lessThan(1))
        .and(uv.y.lessThan(1)),
      () => {
        const g = read(u.ffShape).g;
        const t = read(u.ffTint).rgb;
        cover.assign(clamp(g.mul(1.4), 0, 1));
        forest.assign(
          g.greaterThan(0.05).select(t.mul(t).mul(tintRange * 0.86), forest),
        );
      },
    );
  });
  const [n1, n2, n3, n4] = [260, 70, 18, 6].map(grain);
  const wood = smoothstep(
    0.4,
    0.6,
    cover.add(n2.sub(0.5).mul(0.45)).add(n3.sub(0.5).mul(0.2)),
  );
  const trees = forest
    .mul(mix(0.55, 0.82, smoothstep(0.2, 0.8, n1)))
    .mul(mix(0.72, 1.12, n3))
    .mul(mix(0.8, 1.08, n4));
  const c = diffuseColor.rgb as unknown as V3;
  const open = mix(c, vec3(grey(c)), 0.3)
    .mul(0.82)
    .mul(mix(0.88, 1.08, n2))
    .mul(mix(0.94, 1.04, n4));
  const face = normalize(cross(dFdx(p), dFdy(p)));
  const rock = smoothstep(0.32, 0.5, float(1).sub(face.y.abs()))
    .mul(n3.mul(0.4).add(0.6))
    .toVar();
  diffuseColor.rgb.assign(
    mix(
      mix(open, vec3(0.42, 0.4, 0.37).mul(mix(0.85, 1.1, n2)), rock),
      trees,
      wood.mul(float(1).sub(rock.mul(0.7))),
    ),
  );
}

/** One triangle over the screen that moves the drawn backdrop's depth to just short of the far plane. */
export function depthPush(
  src: ShaderMaterial,
  d: { depth: { value: number } },
): NodeMaterial {
  const m = new Plain();
  const i = vertexIndex;
  m.vertexNode = vec4(
    float(i.bitAnd(1).shiftLeft(2)).sub(1),
    float(i.bitAnd(2).shiftLeft(1)).sub(1),
    uniformOf(d.depth, 'float'),
    1,
  );
  m.fragmentNode = vec4(0);
  m.depthFunc = src.depthFunc;
  m.colorWrite = false;
  m.fog = false;
  return m;
}
