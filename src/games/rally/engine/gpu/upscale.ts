import type { Texture } from 'three';
import {
  clamp,
  float,
  floor,
  ivec2,
  max,
  min,
  sqrt,
  vec2,
  vec3,
} from 'three/tsl';
import { luma } from './ground';
import { mapFor } from './post-motion';
import type { F, V2, V3 } from './world';

/** How far the filter stretches along an edge, and how much narrower it is across it (0..1). */
const ALONG = 0.55;
const ACROSS = 0.25;

/** The 4 x 4 pixels round a place without their corners. */
const TAPS = [-1, 0, 1, 2].flatMap((y) =>
  [-1, 0, 1, 2]
    .filter((x) => !((x === -1 || x === 2) && (y === -1 || y === 2)))
    .map((x) => [x, y] as const),
);
const tapAt = (x: number, y: number) =>
  TAPS.findIndex(([a, b]) => a === x && b === y);

/**
 * A smaller picture (the first `drawn` pixels of `map`, encoded for the screen) at `uv` of the whole one. Its pixels are
 * weighted by a sinc-like curve that is long along the edge found there and short across it: plain stretching blurs
 * edges and shows their stairs. The result stays within the four nearest pixels, so nothing rings.
 */
export function upscaled(map: Texture, uv: V2, drawn: V2): V3 {
  const src = mapFor(map);
  const p = uv.mul(drawn).sub(0.5).toVar();
  const at = floor(p).toVar();
  const f = p.sub(at).toVar();
  const last = drawn.sub(1);
  const c = TAPS.map(
    ([x, y]) =>
      src
        .load(ivec2(clamp(at.add(vec2(x, y)), vec2(0), last)))
        .rgb.toVar() as unknown as V3,
  );
  const l = c.map((v) => luma(v).toVar() as unknown as F);

  // Which way the brightness changes: the four nearest pixels' slopes squared, so both sides of a thin line agree.
  const cos = float(0).toVar();
  const sin = float(0).toVar();
  const sum = float(1e-5).toVar();
  for (const [x, y] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ]) {
    const w = (x ? f.x : f.x.oneMinus()).mul(y ? f.y : f.y.oneMinus());
    const gx = l[tapAt(x + 1, y)].sub(l[tapAt(x - 1, y)]).toVar();
    const gy = l[tapAt(x, y + 1)].sub(l[tapAt(x, y - 1)]).toVar();
    cos.addAssign(gx.mul(gx).sub(gy.mul(gy)).mul(w));
    sin.addAssign(gx.mul(gy).mul(2).mul(w));
    sum.addAssign(gx.mul(gx).add(gy.mul(gy)).mul(w));
  }
  const long = sqrt(cos.mul(cos).add(sin.mul(sin))).toVar();
  // (1 on a clean edge, 0 where it changes every way alike)
  const edge = long.div(sum).toVar();
  cos.divAssign(max(long, 1e-6));
  sin.divAssign(max(long, 1e-6));
  const along = edge.mul(-ALONG).add(1).toVar();
  const across = edge.mul(ACROSS).add(1).toVar();

  const out = vec3(0).toVar();
  const total = float(0).toVar();
  TAPS.forEach(([x, y], i) => {
    const o = vec2(x, y).sub(f).toVar();
    const xx = o.x.mul(o.x);
    const yy = o.y.mul(o.y);
    const all = xx.add(yy).toVar();
    const over = all
      .add(xx.sub(yy).mul(cos))
      .add(o.x.mul(o.y).mul(2).mul(sin))
      .mul(0.5)
      .toVar();
    const d = min(over.mul(across).add(all.sub(over).mul(along)), 4).toVar();
    // (1 - d²)(1 - d²/4)⁴ is a two-lobed Lanczos to within a percent or two)
    const k = d.mul(-0.25).add(1).toVar();
    k.mulAssign(k);
    const w = d.oneMinus().mul(k).mul(k).toVar();
    out.addAssign(c[i].mul(w));
    total.addAssign(w);
  });
  const near = [tapAt(0, 0), tapAt(1, 0), tapAt(0, 1), tapAt(1, 1)].map(
    (i) => c[i],
  );
  const low = near.reduce((a, b) => min(a, b) as unknown as V3);
  const high = near.reduce((a, b) => max(a, b) as unknown as V3);
  return clamp(out.div(total), low, high) as unknown as V3;
}
