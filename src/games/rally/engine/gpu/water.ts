import type { Texture } from 'three';
import type { NodeMaterial } from 'three/webgpu';
import {
  attribute,
  cameraViewMatrix,
  clamp,
  diffuseColor,
  float,
  If,
  length,
  max,
  mix,
  normalize,
  normalViewGeometry,
  positionLocal,
  positionView,
  positionWorld,
  roughness,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { mapped, shared, type Assignable } from './ground';
import { after } from '../../../../shared/gpu/hooks';
import { before } from '../../../../shared/gpu/instancing';
import { ripples } from './wet';
import { floorNoise, uniformOf, ws, type F, type V2, type V3 } from './world';

/** Channels, lakes and culverts (world/water-mesh.ts: which is which, and the numbers). */
export interface WaterData {
  flow: boolean;
  culvert: boolean;
  murky: boolean;
  /** Depth (m) that hides the bed. */
  clear: number;
  /** Size of the ripple picture (m), and the current (m/s). */
  ripple: number;
  current: number;
  bump: number;
  time: { value: number };
  /** How much the culverts run, 0..1. */
  run: { value: number };
  tint: { value: unknown };
}

const inv = (x: unknown): F => float(1).sub(x as F) as unknown as F;
const colour = diffuseColor as unknown as { rgb: Assignable<V3>; a: F };

export function water(node: NodeMaterial, d: WaterData): void {
  const m = node as unknown as {
    normalMap: Texture | null;
    normalNode: unknown;
  };
  const picture = m.normalMap!;
  const waves = texture(picture);
  const drift = uniform(picture.offset).onRenderUpdate(() => picture.offset);
  m.normalMap = null;
  const time = uniformOf(d.time, 'float');
  const run = uniformOf(d.run, 'float');
  const normal = shared('vec3', 'waterNormal');
  m.normalNode = normal;
  const weed = shared('float', 'waterWeed') as unknown as Assignable<F>;

  // Built at full flow: a culvert's surface sinks with the flow (the shore stays), and folds away when it is dry.
  if (d.culvert)
    before(node, () => {
      positionLocal.y.subAssign(attribute('waterDepth', 'float').mul(inv(run)));
      If(run.lessThanEqual(0.001), () => {
        positionLocal.assign(vec3(0));
      });
    });

  after(node, 'setupDiffuseColor', () => {
    const built = attribute('waterDepth', 'float').toVarying('vWaterDepth');
    const depth = (d.culvert ? built.mul(run) : built).toVar();
    const deep = smoothstep(0, d.clear, depth).toVar();
    const t = uv().toVar() as unknown as V2;
    const c = vec3(0).toVar();
    const a = float(1).toVar();
    if (d.murky) {
      // Silt and algae hide the bed and the stems below the surface; a mat of weed along the ragged banks, and in rafts torn off it.
      const tint = uniformOf(d.tint, 'vec3');
      const p = positionWorld.xz;
      const n = (q: unknown, share: number) =>
        floorNoise(q as unknown as V2).mul(share) as unknown as F;
      const shore = n(p.mul(1.1), 0.6).add(n(p.mul(3.1).add(5.3), 0.4));
      const raft = n(p.mul(0.45).add(17), 0.55)
        .add(n(p.mul(1.7).add(3.7), 0.3))
        .add(n(p.mul(6), 0.15));
      weed.assign(smoothstep(0.63, 0.74, raft.add(inv(deep).mul(0.3))));
      const turned = vec2(
        p.x.mul(0.8).add(p.y.mul(0.6)),
        p.y.mul(0.8).sub(p.x.mul(0.6)),
      );
      const leaf = n(turned.mul(7), 0.4)
        .add(n(p.mul(19), 0.3))
        .add(n(turned.mul(47), 0.3));
      const open = tint.mul(vec3(0.95, 0.72, 0.85)).mul(mix(0.7, 0.3, deep));
      const over = mix(vec3(0.3, 0.29, 0.23), colour.rgb.mul(0.8), deep);
      c.assign(
        mix(over, mix(open, tint.mul(leaf.add(0.45)), weed.mul(0.9)), 0.92),
      );
      a.assign(
        smoothstep(0, 0.08, depth.sub(shore.mul(0.3))).mul(mix(0.9, 1, deep)),
      );
    } else {
      c.assign(mix(vec3(0.3, 0.29, 0.23), colour.rgb.mul(0.8), deep));
      a.assign(smoothstep(0, 0.12, depth).mul(mix(0.35, 1, deep)));
    }
    if (d.culvert) {
      c.assign(mix(vec3(0.26, 0.2, 0.13), c, smoothstep(0, 0.3, depth)));
      a.assign(smoothstep(0, 0.03, depth).mul(0.92));
    }
    if (d.flow) {
      // Foam at the banks and where the stream runs shallow, stretched with the current.
      const q = vec2(
        t.x.mul(d.ripple * 2.2),
        t.y.mul(d.ripple * 0.35).add(time.mul(d.current * 0.35)),
      ).toVar();
      const n = floorNoise(q as unknown as V2)
        .mul(0.6)
        .add(floorNoise(q.mul(2.3).add(9.1) as unknown as V2).mul(0.4))
        .toVar();
      const foam = (
        d.culvert
          ? attribute('waterTurb', 'float')
              .toVarying('vWaterTurb')
              .mul(0.7)
              .add(0.3)
              .mul(smoothstep(0.52, 0.78, n))
              .mul(smoothstep(0, 0.05, depth))
              .mul(0.8)
              .add(
                inv(smoothstep(0, 0.035, depth))
                  .mul(smoothstep(0, 0.01, depth))
                  .mul(smoothstep(0.3, 0.6, n))
                  .mul(0.5),
              )
          : inv(smoothstep(0.03, 0.3, depth))
              .mul(smoothstep(0.35, 0.7, n))
              .add(
                inv(smoothstep(0.2, 0.9, depth))
                  .mul(smoothstep(0.78, 0.9, n))
                  .mul(0.5),
              )
      )
        .mul(d.murky ? 0.1 : 1)
        .toVar();
      c.assign(mix(c, vec3(0.78, 0.8, 0.78), foam.mul(0.85)));
      a.assign(max(a, foam.mul(0.9)));
    }
    colour.rgb.assign(c);
    (colour.a as Assignable<F>).assign(a);

    const flat = normalize(normalViewGeometry).toVar() as unknown as V3;
    const wave = (at: unknown) =>
      waves
        .sample(at as V2)
        .xyz.mul(2)
        .sub(1) as unknown as V3;
    if (d.flow) {
      // Two layers running downstream at different speeds: neither a conveyor nor a stamped picture.
      const s = time.mul(d.current / d.ripple);
      const n1 = wave(t.mul(vec2(1.5, 0.55)).sub(vec2(0, s.mul(0.55))));
      const n2 = wave(t.mul(vec2(0.9, 0.35)).add(vec2(0.31, s.mul(-0.33))));
      normal.assign(
        mapped(
          flat,
          t,
          normalize(
            vec3(n1.xy.mul(0.8).add(n2.xy).mul(d.bump), 1),
          ) as unknown as V3,
        ),
      );
    } else {
      // A long, slow swell over a lake's small ripples.
      const small = wave(t.add(drift));
      const swell = wave(
        positionWorld.xz.div(53).add(vec2(time.mul(0.004), 0)),
      );
      normal.assign(
        mapped(
          flat,
          t,
          normalize(
            vec3(small.xy.mul(d.bump).add(swell.xy.mul(0.07)), small.z),
          ) as unknown as V3,
        ),
      );
    }
    const rain = clamp(ws.wet.y.div(8), 0, 1).toVar();
    If(rain.greaterThan(0), () => {
      const near = inv(smoothstep(10, 40, length(positionView)));
      const r = ripples(
        positionWorld.xz as unknown as V2,
        rain.mul(0.9) as unknown as F,
      ).mul(near.mul(0.2));
      normal.assign(
        normalize(normal.add(cameraViewMatrix.mul(vec4(r.x, 0, r.y, 0)).xyz)),
      );
    });
  });

  // Open water mirrors the sky, the weed on it is matt.
  if (d.murky)
    after(node, 'setupVariants', () => {
      roughness.assign(mix(roughness, 0.95, weed));
    });
}
