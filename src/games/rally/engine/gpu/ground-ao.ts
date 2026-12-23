import type { WebGLRenderTarget } from 'three';
import {
  cos,
  float,
  Fn,
  If,
  int,
  ivec2,
  Loop,
  max,
  screenCoordinate,
  sin,
  texture,
  uniform,
  vec2,
  vec4,
} from 'three/tsl';
import { gradientNoise } from '../../../../shared/gpu/hooks';
import { ScreenPass } from './pass';
import type { F, V2, V4 } from './world';

/**
 * The two passes of the ground occlusion (engine/ground-ao.ts) for `WebGPURenderer`. A render target's first row is its
 * top here: the maps seen from above lie as the result does (row 0 = the box's smallest z), the one from below upside
 * down.
 */
export class GroundOcclusion {
  private readonly topY = uniform(0);
  private readonly bottomY = uniform(0);
  private readonly occlusion: ScreenPass;
  private readonly blur: ScreenPass;

  constructor(
    maps: {
      base: WebGLRenderTarget;
      top: WebGLRenderTarget;
      bottom: WebGLRenderTarget;
      raw: WebGLRenderTarget;
    },
    o: {
      res: number;
      size: number;
      range: number;
      radius: number;
      dirs: number;
      steps: number;
    },
  ) {
    const last = o.res - 1;
    const read = (t: WebGLRenderTarget) => {
      const map = texture(t.depthTexture!);
      return (at: V2, up = false): F => {
        const p = ivec2(at.clamp(0, last));
        const q = up ? ivec2(p.x, int(last).sub(p.y)) : p;
        return (map as unknown as { load(p: unknown): V4 }).load(q).r as F;
      };
    };
    const base = read(maps.base);
    const top = read(maps.top);
    const bottom = read(maps.bottom);
    const baseAt = (p: V2) => this.topY.sub(base(p).mul(o.range));
    const topAt = (p: V2) => this.topY.sub(top(p).mul(o.range));
    const bottomAt = (p: V2) => this.bottomY.add(bottom(p, true).mul(o.range));
    const turn = (2 * Math.PI) / o.dirs;
    const texel = o.size / o.res;
    this.occlusion = new ScreenPass(
      'ground occlusion',
      Fn(() => {
        const at = screenCoordinate.xy as unknown as V2;
        const hg = baseAt(at).toVar();
        const occ = float(0).toVar();
        If(base(at).lessThan(1), () => {
          const first = gradientNoise().mul(turn).toVar();
          Loop(o.dirs, ({ i: d }) => {
            const a = first.add(float(d).mul(turn)).toVar();
            const dir = vec2(cos(a), sin(a)).toVar();
            const m = float(0).toVar();
            Loop(
              { start: int(1), end: int(o.steps), condition: '<=' },
              ({ i: s }) => {
                const f = float(s).div(o.steps).toVar();
                const dist = f.mul(f).mul(o.radius).add(0.06).toVar();
                const p = at.add(dir.mul(dist.div(texel))).toVar() as V2;
                const t = topAt(p).toVar();
                // Only something standing on its own ground counts (not the next bank of the terrain or road).
                If(
                  t.greaterThan(baseAt(p).add(0.05)).and(t.greaterThan(hg)),
                  () => {
                    const h2 = t.sub(hg).toVar();
                    const h1 = max(bottomAt(p), hg).sub(hg).toVar();
                    // sin^2 of the elevation: the share of a level face's sky light below that height, in this direction.
                    const share = (h: F) =>
                      h.mul(h).div(h.mul(h).add(dist.mul(dist)));
                    m.assign(max(m, share(h2 as F).sub(share(h1 as F))));
                  },
                );
              },
            );
            occ.addAssign(m);
          });
        });
        return vec4(float(1).sub(occ.div(o.dirs)), hg, 0, 1);
      })(),
    );
    const raw = texture(maps.raw.texture) as unknown as {
      load(p: unknown): V4;
    };
    // 3 x 3 tent blur of the sky share (the rotated directions' grain); the height is kept.
    this.blur = new ScreenPass(
      'ground occlusion blur',
      Fn(() => {
        const at = ivec2(screenCoordinate.xy);
        const c = raw.load(at).toVar();
        const sum = c.r.mul(4).toVar();
        for (let y = -1; y <= 1; y++)
          for (let x = -1; x <= 1; x++)
            if (x || y)
              sum.addAssign(
                raw
                  .load(
                    ivec2(screenCoordinate.xy.add(vec2(x, y)).clamp(0, last)),
                  )
                  .r.mul(x && y ? 1 : 2),
              );
        return vec4(sum.div(16), c.g, 0, 1);
      })(),
    );
  }

  render(
    renderer: unknown,
    topY: number,
    bottomY: number,
    raw: WebGLRenderTarget,
    out: WebGLRenderTarget,
  ): void {
    this.topY.value = topY;
    this.bottomY.value = bottomY;
    this.occlusion.render(renderer, raw);
    this.blur.render(renderer, out);
  }

  dispose(): void {
    this.occlusion.dispose();
    this.blur.dispose();
  }
}
