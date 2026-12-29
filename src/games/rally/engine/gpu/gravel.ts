import type { Texture } from 'three';
import type { NodeMaterial } from 'three/webgpu';
import {
  abs,
  attribute,
  Break,
  clamp,
  Continue,
  cos,
  dFdx,
  dFdy,
  Discard,
  dot,
  float,
  floor,
  fract,
  If,
  int,
  ivec2,
  Loop,
  max,
  min,
  mix,
  normalize,
  positionWorld,
  pow,
  sign,
  sin,
  smoothstep,
  sqrt,
  step,
  textureLoad,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import {
  camDistance,
  footing,
  groundMaterial,
  luma,
  noise,
  scanOf,
  tap,
  turnedFooting,
  type Footing,
  type GroundLook,
} from './ground';
import { earthMarch } from '../earth';
import {
  along,
  castStones,
  earthLook,
  gapShade,
  grainLeft,
  gravelKind,
  GRAVEL_HEIGHT,
  ray,
  walk,
} from './earth';
import { gradientNoise, plainColour } from '../../../../shared/gpu/hooks';
import { litterOn, type LitterData } from './litter';
import {
  floorHash,
  floorNoise,
  uniformOf,
  ws,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';
import { RUT } from '../../world/ruts';
import { puddle, waterOf } from './wet';
import { WET_GRAVEL_SPEC } from '../world-shading';

/** A gravel road (world/gravel-road.ts: what it is made of and where its numbers come from). */
export interface GravelData extends LitterData {
  /** The ribbon's edges thin out into the verge. */
  fade: boolean;
  /** Dust dragged onto the asphalt at a change of surface: see-through, by the `dw` attribute. */
  dust?: boolean;
  litter: boolean;
  /** Metres of road per texture v. */
  length: number;
  tread: number;
  sharp: number;
  spec: number;
  reliefFade: number;
  trackTone: number;
  loose: number;
  /** A map's own crushed stone. */
  stone?: {
    grey: number;
    bright: number;
    tint?: [number, number, number];
    fine?: number;
    relief?: number;
  };
  holes?: {
    table: { value: Texture };
    /** Survey stations per metre of the ribbon. */
    k: { value: number };
    count: number;
    row: number;
    most: number;
  };
}

/** Smooth noise 0..1 along a line, one row per `seed`. */
const along1 = (x: F, seed: F | number): F => {
  const i = floor(x).toVar();
  const r = fract(x).toVar();
  return mix(
    floorHash(vec2(i, seed) as unknown as V2),
    floorHash(vec2(i.add(1), seed) as unknown as V2),
    r.mul(r).mul(float(3).sub(r.mul(2))),
  ) as unknown as F;
};
/** The same with the deep tracks (`?earth=march`): where the tyres have them (world/ruts.ts `rutAcross`). */
const deepLine = (lane: V3, v: F) => {
  const bend = clamp(abs(lane.z).div(1.2), 0, 1).toVar();
  const x = float(lane.x).toVar();
  for (const [wave, across, row] of RUT.wander)
    x.addAssign(
      along1(v.div(wave) as F, row)
        .sub(0.5)
        .mul(across),
    );
  const spread = ([mid, by, wave, row]: readonly [
    number,
    number,
    number,
    number,
  ]) =>
    along1(v.div(wave) as F, row)
      .sub(0.5)
      .mul(by)
      .add(mid)
      .toVar();
  return { bend, x, half: spread(RUT.half), w: spread(RUT.width) };
};
/** The driven line at a point of the road: how much of a bend it is, metres off the line, half the track, a rut's width. */
const line = (lane: V3, v: F) => {
  const bend = clamp(abs(lane.z).div(1.2), 0, 1).toVar();
  const x = lane.x
    .add(
      along1(v.div(27) as F, 3.1)
        .sub(0.5)
        .mul(bend.mul(0.3).add(0.36)),
    )
    .add(
      along1(v.div(5.3) as F, 8.3)
        .sub(0.5)
        .mul(0.12),
    )
    .toVar();
  const half = along1(v.div(37) as F, 1.7)
    .sub(0.5)
    .mul(0.08)
    .add(0.775)
    .toVar();
  const w = along1(v.div(11) as F, 5.5)
    .mul(0.08)
    .add(0.24)
    .toVar();
  return { bend, x, half, w };
};
const n2 = (x: unknown, y: unknown): F =>
  floorNoise(vec2(x as F, y as F) as unknown as V2) as unknown as F;
const nAt = (p: V2, size: number, move: number): F =>
  floorNoise(p.div(size).add(move) as unknown as V2) as unknown as F;
const inv = (x: unknown): F => float(1).sub(x as F) as unknown as F;

export function gravelRoad(node: NodeMaterial, d: GravelData): void {
  // (a white map gave the WebGL material its texture coordinates)
  plainColour(node);
  const terrain = (k: string): F => uniformOf(d.uniforms[k], 'float');
  const holeDepth = { at: null as F | null };
  if (d.holes)
    waterOf.set(node, {
      level: true,
      at: (_p, wet) => standing(holeDepth.at!, wet),
    });
  const wetness = ws.wet.x as unknown as F;
  const march = d.fade && earthMarch();
  // (with deep tracks water stands in them too, in stretches: a clear film like the puddles, the holes' brown water does
  // not suit a long track)
  const pool = { at: null as F | null };
  if (march)
    waterOf.set(node, {
      at: (p, wet) =>
        max(
          d.holes
            ? standing(holeDepth.at!, wet)
            : (puddle(p.xz as unknown as V2, wet) as unknown as V3),
          standing(pool.at!, wet),
        ) as unknown as V3,
    });
  const scan = {
    ...scanOf('gravel', d.sharp),
    size: scanOf('gravel').size as number,
  };
  if (d.stone?.fine) scan.size /= d.stone.fine;

  groundMaterial(node, (builder): GroundLook => {
    const p = positionWorld.xz.toVar() as unknown as V2;
    const t = uv();
    const foot = step(1.5, t.x).toVar();
    const u = t.x.sub(foot.mul(2)).toVar();
    const v = t.y.mul(d.length).toVar() as unknown as F;
    // (a plain gravel surface has no lanes)
    let lane = (
      builder.geometry?.hasAttribute('grX') ? attribute('grX', 'vec3') : vec3(0)
    ).toVarying('vGrX');
    // (everything below is looked up where the ray meets the stones, with the steps the pixel has on the mesh)
    const flat = march ? footing(p, null) : null;
    const deep =
      flat && walkGravel(flat, vec2(u, v), lane as V3, foot, scan.size);
    if (deep) {
      p.assign(p.add(deep.dir.mul(deep.s)));
      u.assign(deep.uv.x);
      v.assign(deep.uv.y);
      lane = deep.lane as never;
      castStones(builder.material!, deep.sun);
      // (long uneven stretches, their edge broken by the stones that stand out of them)
      pool.at = smoothstep(
        0.36,
        0.62,
        noise(p, 0.043, 0.37)
          .mul(0.7)
          .add(noise(p, 0.17, 0.71).mul(0.3)),
      )
        .mul(earthLook.pool)
        .mul(deep.depth)
        .sub(deep.rise)
        .toVar() as unknown as F;
    }
    let alpha: F | undefined;
    if (d.fade) {
      // The edge: stones thin out into the verge, ragged at 1.5 m and 0.3 m. Dithered, so the ribbon stays opaque.
      const q = vec2(u.mul(6), v).toVar() as unknown as V2;
      const rag = nAt(q, 1.5, 11)
        .mul(0.6)
        .add(nAt(q, 0.3, 3).mul(0.4));
      const keep = smoothstep(
        0,
        1,
        min(u, inv(u))
          .sub(0.012)
          .div(foot.mul(0.25).add(0.075))
          .add(foot.mul(0.4).add(0.55).mul(rag.sub(0.5))),
      );
      Discard(keep.lessThan(gradientNoise()));
    }
    if (d.dust) {
      const w = attribute('dw', 'float').toVarying('vDw');
      const n = nAt(p, 2, 0)
        .mul(0.65)
        .add(nAt(p, 0.3, 5).mul(0.35))
        .toVar();
      alpha = max(
        smoothstep(n.sub(0.12), n.add(0.12), w.mul(1.15)),
        w.mul(0.5),
      ) as unknown as F;
    }

    const away = camDistance().toVar() as unknown as F;
    const detail = terrain('uDetail');
    const close = detail.greaterThan(away).select(1, 0) as F;
    const g = flat
      ? { ...flat, p, near: close.toVar() as unknown as F }
      : footing(p, close);
    const fine = tap(scan, g);
    const fineHigh = luma(fine.rgb as unknown as V3)
      .div(scan.mean)
      .toVar();
    const a = vec3(fine.rgb).toVar();
    const rough = float(fine.a).toVar();
    const slope = scanSlope(scan, g).mul(terrain('uScanRelief')).toVar();
    // (stones with a real height are lit by the slopes they have)
    const real = deep && slope.mul(deep.tilt).toVar();
    const b = tap(scan, turnedFooting(g, 0.8, 0.6, 31.7, 6), 0.31);
    const wide = clamp(
      luma(b.rgb as unknown as V3).div(scan.mean),
      0,
      3,
    ).toVar();
    a.mulAssign(mix(1, clamp(wide, 0.45, 2), 0.55));
    const near = inv(smoothstep(6, 20, away)).toVar();
    If(near.greaterThan(0), () => {
      const c = tap(scan, turnedFooting(g, 0.6, -0.8, 7.3), 3.1);
      a.mulAssign(
        mix(
          1,
          clamp(luma(c.rgb as unknown as V3).div(scan.mean), 0.4, 2.2),
          deep ? near.mul(0.6).mul(grainLeft(deep)) : near.mul(0.6),
        ),
      );
    });

    const rut = float(0).toVar();
    const packedRut = float(0).toVar();
    const loose = float(0).toVar();
    const root = float(0).toVar();
    const lies = float(1).toVar();

    If(foot.greaterThan(0.5), () => {
      // A foot way: worn earth, a tread down the middle, stones off it, now and then a root across.
      const tread = inv(
        abs(
          u.sub(0.5).add(
            along1(t.y.mul(9) as F, 3)
              .sub(0.5)
              .mul(0.12),
          ),
        ).mul(d.tread),
      );
      rut.assign(pow(max(tread, 0), 0.7));
      lies.assign(inv(smoothstep(0.1, 0.6, rut).mul(0.9)));
      const s = scanOf('soil');
      const soil = tap(s, g).rgb;
      const flat = tap(s, {
        ...g,
        lx: g.lx.mul(6) as unknown as V2,
        ly: g.ly.mul(6) as unknown as V2,
      }).rgb;
      const k = smoothstep(0, 0.8, rut).toVar();
      const earth = mix(
        soil,
        mix(soil, flat, 0.6).mul(vec3(0.86, 0.8, 0.74)),
        k,
      )
        .mul(vec3(1, 0.92, 0.8))
        .mul((scan.mean as number) / (s.mean as number))
        .mul(mix(0.68, 0.52, k));
      const stones = smoothstep(
        0.66,
        0.84,
        nAt(p, 0.4, 9)
          .mul(0.7)
          .add(nAt(p, 0.12, 2).mul(0.3)),
      )
        .mul(inv(k.mul(0.8)))
        .toVar();
      a.assign(mix(earth, a, stones));
      rough.assign(mix(0.93, rough, stones));
      slope.mulAssign(stones);
      const cell = floor(v.div(1.7)).toVar();
      const h = (seed: number) => floorHash(vec2(cell, seed) as unknown as V2);
      const h3 = h(2.7).toVar();
      const h2 = h(8.3).toVar();
      const line = cell
        .add(0.25)
        .add(h2.mul(0.5))
        .mul(1.7)
        .add(u.sub(0.5).mul(h3.sub(0.5)).mul(1.4))
        .add(n2(u.mul(9), cell).sub(0.5).mul(0.05));
      const reach = h3.mul(0.15).toVar();
      root.assign(
        inv(smoothstep(0.02, h3.mul(0.02).add(0.05), abs(v.sub(line))))
          .mul(step(0.55, h(5.1)))
          .mul(
            inv(
              smoothstep(
                reach.add(0.3),
                reach.add(0.42),
                abs(u.sub(0.5).sub(h2.sub(0.5).mul(0.2))),
              ),
            ),
          ),
      );
      a.assign(
        mix(
          a,
          vec3(0.045, 0.034, 0.025).mul(
            n2(u.mul(30), v.mul(3)).mul(0.4).add(0.8),
          ),
          root,
        ),
      );
    }).Else(() => {
      const { bend, x, half, w } = deep?.at ?? line(lane as V3, v);
      const pair = (at: unknown, gap: unknown) =>
        min(abs((at as F).sub(gap as F)), abs((at as F).add(gap as F)));
      // The line most cars hold, and a fainter one of wider cars.
      const worn = inv(
        smoothstep(w.mul(0.25), w.mul(1.6), pair(x, half)),
      ).toVar();
      worn.assign(
        max(
          worn,
          inv(
            smoothstep(w.mul(0.3), w.mul(1.8), abs(abs(x.add(0.1)).sub(0.95))),
          ).mul(0.4),
        ),
      );
      worn.mulAssign(inv(bend.mul(deep ? RUT.bend : 0.8)));
      const outside = float(0).toVar();
      If(bend.greaterThan(0), () => {
        // In a bend: three broad arcs from tighter than the average line to out wide.
        for (let i = 0; i < 3; i++) {
          const k = along1(v.div(19 + 7 * i) as F, 4.1 + i * 3.3)
            .sub(0.5)
            .mul(0.3)
            .add(-0.35 + 0.6 * i);
          const xi = x
            .add(lane.z.mul(k))
            .add(
              along1(v.div(8 + 3 * i) as F, 7.7 + i)
                .sub(0.5)
                .mul(0.25),
            )
            .toVar();
          const wi = w.mul(0.8 + 0.2 * i).toVar();
          worn.assign(
            max(
              worn,
              bend
                .mul(0.32 - 0.05 * i)
                .mul(
                  smoothstep(
                    0.3,
                    0.65,
                    along1(v.div(23 + 5 * i) as F, 9.1 + i * 2),
                  ),
                )
                .mul(inv(smoothstep(wi.mul(0.2), wi.mul(1.6), pair(xi, half)))),
            ),
          );
        }
        outside.assign(
          lane.x.add(lane.z).mul(lane.z).lessThan(0).select(bend, 0),
        );
      });
      worn.mulAssign(n2(v.div(2.3), x.mul(1.3).add(2)).mul(0.25).add(0.75));
      worn.mulAssign(n2(v.div(17), x.mul(0.4).add(6)).mul(0.2).add(0.8));

      // Every car's own tracks: tyre-width pairs, each on its own line, coming and going.
      const print = float(0).toVar();
      const seen = inv(smoothstep(25, 55, away)).toVar();
      If(seen.greaterThan(0), () => {
        const out = lane.z.equal(0).select(1, sign(lane.z).negate()).toVar();
        const spread = bend.mul(2).add(0.25);
        Loop(10, ({ i }) => {
          const fi = float(i);
          const h1 = floorHash(vec2(fi, 12.9) as unknown as V2).toVar();
          const h2 = floorHash(vec2(fi, 78.2) as unknown as V2).toVar();
          const h3 = floorHash(vec2(fi, 39.4) as unknown as V2).toVar();
          const xi = x
            .sub(
              out.mul(spread).mul(
                mix(-0.45, 1, h1).add(
                  along1(
                    v.div(h2.mul(9).add(7)) as F,
                    fi.mul(3.7).add(0.5) as F,
                  )
                    .sub(0.5)
                    .mul(0.5),
                ),
              ),
            )
            .toVar();
          const gap = h3.mul(0.08).add(0.72).toVar();
          const tyre = h2.mul(0.04).add(0.07).toVar();
          const mark = inv(
            smoothstep(tyre.mul(0.7), tyre.mul(1.15), pair(xi, gap)),
          ).toVar();
          // (a sliding car's rear tyres run outside its fronts)
          const slide = bend.mul(step(0.55, h3)).mul(h1.mul(0.45).add(0.25));
          mark.assign(
            max(
              mark,
              step(0.001, slide)
                .mul(0.85)
                .mul(
                  inv(
                    smoothstep(
                      tyre.mul(0.7),
                      tyre.mul(1.3),
                      pair(xi.sub(out.mul(slide)), gap),
                    ),
                  ),
                ),
            ),
          );
          const on = smoothstep(
            0.5,
            0.62,
            along1(v.div(h3.mul(10).add(5)) as F, fi.mul(5.1).add(1.3) as F),
          );
          print.assign(
            inv(inv(print).mul(inv(mark.mul(on).mul(h2.mul(0.3).add(0.5))))),
          );
        });
        print.mulAssign(seen.mul(bend.mul(0.5).add(0.5)));
      });

      // Stone by stone: the loose ones (bright in the scan) stay on a track's edge, the biggest lie in it too.
      const high = luma(a as unknown as V3)
        .div(scan.mean)
        .toVar();
      rut.assign(
        clamp(worn.sub(0.2).mul(2.2).sub(high.sub(1).mul(0.9)), 0, 1).mul(
          smoothstep(0.2, 0.35, worn),
        ),
      );
      rut.assign(
        max(
          rut,
          clamp(print.sub(high.sub(1).mul(0.35)), 0, 1).mul(
            smoothstep(0.05, 0.2, print),
          ),
        ),
      );
      rut.mulAssign(inv(smoothstep(1.25, 1.7, high).mul(0.7)));
      const pressed = b.rgb
        .mul(d.trackTone)
        .mul(
          mix(
            1,
            clamp(
              high.mul(scan.mean).div(max(luma(b.rgb as unknown as V3), 1e-4)),
              0.5,
              1.6,
            ),
            0.35,
          ),
        );
      a.assign(
        mix(a, pressed, rut).mul(
          n2(x.mul(28), v.div(9)).sub(0.5).mul(0.1).mul(rut).add(1),
        ),
      );
      slope.mulAssign(inv(rut.mul(0.7)));
      // The gravel the tyres push aside: a ridge between the tracks, a berm along the edge, wide outside a bend.
      loose.assign(
        max(
          inv(smoothstep(0.18, 0.5, abs(x))).mul(
            along1(v.div(6) as F, 4.4)
              .mul(0.45)
              .add(0.55),
          ),
          inv(smoothstep(0.1, outside.mul(1.4).add(0.55), lane.y)),
        ).mul(inv(rut)),
      );
      a.mulAssign(
        mix(1, clamp(high, 0.5, 1.9), loose.mul(d.loose)).mul(
          loose.mul(0.06).add(1),
        ),
      );
      lies.assign(
        max(
          max(
            inv(smoothstep(0.25, 1.6, lane.y)),
            inv(smoothstep(0.05, 0.7, abs(x)))
              .mul(0.3)
              .mul(smoothstep(0.3, 0.75, along1(v.div(3.5) as F, 7))),
          ),
          0.25,
        ).mul(inv(smoothstep(0.05, 0.45, rut))),
      );
      a.mulAssign(
        inv(wetness.mul(rut).mul(0.45))
          .add(wetness.mul(loose).mul(0.05))
          // (soaked fines are brown)
          .mul(mix(vec3(1), vec3(0.86, 0.79, 0.7), wetness)),
      );
      packedRut.assign(rut);
    });

    // A surveyed stage's holes: silt in the floor, thrown-out stones round the rim.
    const hole = d.holes ? holesAt(d.holes, v, lane.x.add(lane.z) as F) : null;
    let inHole = float(0) as unknown as F;
    let silt = float(0) as unknown as F;
    let holed: V3 | null = null;
    if (hole) {
      holeDepth.at = hole.shape.x as unknown as F;
      inHole = smoothstep(0, 0.02, hole.shape.x).toVar() as unknown as F;
      silt = inHole
        .mul(smoothstep(0.64, 0.74, floorNoise(p.mul(9).add(3))))
        .mul(
          floorNoise(p.mul(2.3) as unknown as V2)
            .mul(0.4)
            .add(0.6),
        )
        .toVar() as unknown as F;
      holed = vec3(
        mix(vec3(1), vec3(0.7, 0.66, 0.6), inHole)
          .mul(silt.mul(0.5).add(1))
          .mul(hole.rim.mul(inv(inHole)).mul(0.14).add(1))
          .mul(inv(hole.near.mul(inv(inHole)).mul(0.1))),
      ).toVar() as unknown as V3;
      slope.mulAssign(inv(inHole.mul(inv(silt)).mul(0.6)));
    }
    if (d.stone) {
      a.assign(
        mix(a, vec3(luma(a as unknown as V3)), d.stone.grey)
          .mul(d.stone.bright)
          .mul(vec3(...(d.stone.tint ?? [1, 1, 1]))),
      );
      if (hole)
        a.mulAssign(
          hole.stretch.x
            .add(1)
            .mul(vec3(1).add(vec3(0.16, -0.02, -0.2).mul(hole.stretch.y))),
        );
    }
    // (after the stage's own stone colour: silt stays brown in it)
    if (holed) a.mulAssign(holed);
    if (deep) a.mulAssign(gapShade(deep, deep.gaps).mul(deep.open));
    let leaves = float(0) as unknown as F;
    if (d.litter) {
      const l = litterOn(
        d,
        g,
        positionWorld.y as unknown as F,
        lies.mul(inv(inHole)) as F,
        fineHigh as unknown as F,
      );
      leaves = l.cover;
      a.assign(mix(a, l.colour, leaves));
      rough.assign(mix(rough, l.rough, leaves));
      slope.mulAssign(inv(leaves.mul(0.7)));
    }
    a.mulAssign(mix(0.78, 1.16, noise(p, 0.0031)));
    const lump = nAt(p, 1.3, 17)
      .sub(0.5)
      .mul(1.6)
      .add(nAt(p, 0.45, 5).sub(0.5))
      .toVar();
    a.mulAssign(lump.mul(0.07).add(1));
    const height = wide
      .sub(1)
      .mul(2)
      .mul(inv(rut.mul(0.2)))
      .mul(loose.mul(0.8).add(1))
      .sub(rut.mul(0.2))
      .add(lump.mul(inv(rut.mul(0.5))))
      .add(root.mul(2.5))
      .mul(inv(leaves.mul(0.6)))
      .toVar();
    if (hole)
      height.assign(
        height
          .mul(inv(inHole.mul(0.6)))
          .add(hole.rim.mul(inv(inHole)).mul(1.2))
          .add(silt.mul(1.6)),
      );

    if (deep) slope.assign(mix(slope, real!, deep.near.mul(inv(silt))));
    const shown = detail
      .greaterThan(0)
      .select(inv(smoothstep(detail.mul(d.reliefFade), detail, away)), 0)
      .toVar();
    const holeWall =
      hole &&
      wall(hole.shape as unknown as V3, v, lane as unknown as V3, g, d, away);
    return {
      colour: a as unknown as V3,
      alpha,
      rough: mix(mix(0.96, rough, shown), 1, packedRut).sub(
        wetness.mul(packedRut).mul(0.6),
      ) as unknown as F,
      relief: {
        slope: slope as unknown as V2,
        height: height as unknown as F,
        amount: shown
          .mul(terrain('uRelief'))
          .mul(
            deep
              ? mix(d.stone?.relief ?? 1, 1, deep.near)
              : (d.stone?.relief ?? 1),
          ) as unknown as F,
        deep: deep?.near,
        g,
        lean: (holeWall && deep
          ? holeWall.add(deep.lean)
          : (holeWall ?? deep?.lean)) as V3 | undefined,
      },
      sheen: mix(d.spec, WET_GRAVEL_SPEC, clamp(wetness, 0, 1)) as unknown as F,
    };
  });
}

/** The ray's walk through this road (engine/gpu/earth.ts): packed wheel tracks at the mesh, loose stones over it. */
function walkGravel(g: Footing, uv: V2, lane: V3, foot: F, size: number) {
  const r = ray();
  const lanes = along(lane, g, r.dir);
  const uvs = along(uv, g, r.dir);
  const away = camDistance() as unknown as F;
  const at = deepLine(lane, uv.y as F);
  const { bend, x, half, w } = at;
  const kind = gravelKind(size);
  const loose = earthLook.loose.mul(kind.scale!);
  const packed = earthLook.packed.mul(kind.scale!);
  const own = inv(bend.mul(RUT.bend)).toVar();
  const high = mix(earthLook.rut, earthLook.rutWet, clamp(ws.wet.x, 0, 1))
    .mul(own)
    .mul(smoothstep(0, RUT.edge, lane.y))
    .toVar() as unknown as F;
  const from = w.mul(RUT.floor).toVar();
  const wide = w.mul(RUT.wall).toVar();
  /** 0 in a wheel track, 1 on the loose gravel, `m` metres across the road from here. */
  const off = (m: F) =>
    clamp(
      abs(abs(x.add(m)).sub(half))
        .sub(from)
        .div(wide),
      0,
      1,
    );
  const shape = (start: F, slope: F) => (s: F) => {
    const q = off(start.add(s.mul(slope)) as unknown as F).toVar();
    const k = q
      .mul(q)
      .mul(float(3).sub(q.mul(2)))
      .toVar();
    return {
      base: high.mul(k) as unknown as F,
      stones: mix(packed, loose, k) as unknown as F,
    };
  };
  const zero = float(0) as unknown as F;
  const across = along(
    vec2(lane.x, 0) as unknown as V2,
    g,
    vec2(1, 0) as unknown as V2,
  ).x;
  const down = along(
    vec2(lane.x, 0) as unknown as V2,
    g,
    vec2(0, 1) as unknown as V2,
  ).x;
  const slope = vec2(across, down).toVar() as unknown as V2;
  const out = walk(
    g,
    away,
    { ...r, steep: r.steep.mul(inv(foot)) as unknown as F },
    high.add(loose.mul(0.6)).toVar() as unknown as F,
    shape(zero, lanes.x as F),
    (s) =>
      shape(
        s.mul(lanes.x) as unknown as F,
        dot(slope, normalize(ws.sunDir.xz)) as unknown as F,
      ),
    kind,
    high.mul(1.5).div(wide).mul(abs(lanes.x)).add(0.02) as unknown as F,
  );
  const s = out.s;
  x.addAssign(s.mul(lanes.x));
  const q = off(zero).toVar();
  const side = sign(abs(x).sub(half)).mul(sign(x));
  // (the walls' light reaches further than the ray's walk: from behind the car they are all there is of the tracks)
  const fall = high
    .mul(6)
    .mul(q)
    .mul(inv(q))
    .div(wide)
    .mul(side)
    .mul(inv(smoothstep(30, 60, away)))
    .mul(r.steep);
  return {
    ...out,
    at,
    uv: uv.add(uvs.mul(s)).toVar() as unknown as V2,
    lane: lane.add(lanes.mul(s)).toVar() as unknown as V3,
    /** How deep the tracks are here (m): nothing at the road's edge. */
    depth: high,
    /** Height over the track's floor (m): the stones' where the ray walks, the bare ground's far off. */
    rise: high
      .mul(q.mul(q).mul(float(3).sub(q.mul(2))))
      .mul(inv(out.near))
      .sub(s.mul(r.fall)) as unknown as F,
    /** What is left of the sky down in a track. */
    open: inv(
      inv(q)
        .mul(high)
        .mul(2.5)
        .mul(inv(smoothstep(30, 60, away))),
    ),
    gaps: out.near.mul(mix(0.35, 1, q)) as unknown as F,
    tilt: mix(packed, loose, q).div(
      GRAVEL_HEIGHT * kind.scale!,
    ) as unknown as F,
    lean: vec3(slope.x, 0, slope.y).mul(fall).negate().toVar() as unknown as V3,
  };
}

/** The scan's own slope from its normal map, close by only. */
function scanSlope(s: Parameters<typeof tap>[0], g: Footing): V2 {
  const out = vec2(0).toVar();
  If(g.near!.greaterThan(0), () => {
    const n = tap({ ...s, sharp: 1 }, g, 1, 'normals')
      .xy.mul(2)
      .sub(1)
      .toVar();
    out.assign(
      n.negate().div(max(sqrt(max(float(1).sub(dot(n, n)), 0)), 0.35)),
    );
  });
  return out as unknown as V2;
}

/** The holes and hollows of a surveyed stage at a point of its ribbon (world/v2/relief.ts `dips`). */
function holesAt(h: NonNullable<GravelData['holes']>, v: F, side: F) {
  const shape = vec3(0).toVar();
  const rim = float(0).toVar();
  const near = float(0).toVar();
  const stretch = vec2(0).toVar();
  const cell = (i: unknown): V4 => {
    const n = int(i as F);
    return textureLoad(
      h.table.value,
      ivec2(n.mod(h.row), n.div(h.row)),
    ) as unknown as V4;
  };
  const first = Math.ceil(h.count / h.row) * h.row;
  const st = v.mul(uniformOf(h.k, 'float')).toVar();
  const m = int(floor(st)).toVar();
  If(m.greaterThanEqual(0).and(m.lessThan(h.count)), () => {
    const bin = cell(m).toVar();
    stretch.assign(bin.zw);
    const from = int(bin.x).toVar();
    const n = int(bin.y).toVar();
    Loop(h.most, ({ i }) => {
      If(i.greaterThanEqual(n), () => {
        Break();
      });
      const at = from.add(i).mul(2).add(first).toVar();
      const p = cell(at).toVar();
      const q = cell(at.add(1)).toVar();
      const e = vec2(st.sub(p.x), side.sub(p.y)).toVar();
      const a = e.x.mul(q.x).add(e.y.mul(q.y)).div(p.z).toVar();
      const c = e.y.mul(q.x).sub(e.x.mul(q.y)).div(p.w).toVar();
      const r = sqrt(a.mul(a).add(c.mul(c))).toVar();
      const pot = q.w.lessThan(0.5).toVar();
      If(pot, () => {
        // (looks only: a ragged outline, stones heavy on one side of the rim)
        const o = vec2(a, c).toVar();
        r.mulAssign(
          floorNoise(o.mul(1.4).add(p.xy.mul(3.7)))
            .sub(0.5)
            .mul(0.42)
            .add(floorNoise(e.mul(7).add(p.yx)).sub(0.5).mul(0.14))
            .add(floorNoise(e.mul(22).add(p.xy)).sub(0.5).mul(0.05))
            .add(1),
        );
        near.assign(max(near, inv(smoothstep(1, 1.9, r))));
        If(r.lessThan(1.4), () => {
          rim.assign(
            max(
              rim,
              smoothstep(
                0.3,
                0.7,
                floorNoise(o.mul(2.1).add(p.yx.mul(5.3)).add(4)),
              )
                .mul(inv(smoothstep(1.05, 1.4, r)))
                .mul(smoothstep(0.9, 1.02, r)),
            ),
          );
        });
      });
      If(r.greaterThanEqual(1), () => {
        Continue();
      });
      const deep = float(0).toVar();
      const fall = float(0).toVar();
      If(pot, () => {
        const x = clamp(inv(r).div(0.45), 0, 1).toVar();
        const top = q.z
          .mul(
            floorNoise(e.mul(3.3).add(p.yx.mul(1.9)).add(8))
              .mul(0.6)
              .add(0.7),
          )
          .toVar();
        deep.assign(
          top
            .mul(x)
            .mul(x)
            .mul(float(3).sub(x.mul(2))),
        );
        fall.assign(
          top
            .mul(-6 / 0.45)
            .mul(x)
            .mul(inv(x)),
        );
      }).Else(() => {
        deep.assign(q.z.mul(0.5).mul(cos(r.mul(Math.PI)).add(1)));
        fall.assign(q.z.mul(-0.5 * Math.PI).mul(sin(r.mul(Math.PI))));
      });
      If(deep.greaterThan(shape.x), () => {
        const by = q.xy
          .mul(a.div(p.z))
          .add(vec2(q.y.negate(), q.x).mul(c.div(p.w)))
          .div(max(r, 1e-4));
        shape.assign(vec3(deep, by.mul(fall)));
      });
    });
  });
  return { shape, rim, near, stretch };
}

/** A hole's wall as a lean of the world normal: its slope along / across the road turned to x / z. */
function wall(
  shape: V3,
  v: F,
  lane: V3,
  g: Footing,
  d: GravelData,
  away: F,
): V3 {
  const at = vec2(
    v.mul(uniformOf(d.holes!.k, 'float')),
    lane.x.add(lane.z),
  ).toVar();
  const sx = dFdx(at).toVar();
  const sy = dFdy(at).toVar();
  const det = g.dx.x.mul(g.dy.y).sub(g.dx.y.mul(g.dy.x)).toVar();
  const out = vec3(0).toVar();
  If(shape.x.greaterThan(0).and(abs(det).greaterThan(1e-8)), () => {
    // Slope over the picture (x right, y down) first, then over the ground.
    const ex = dot(shape.yz, sx).toVar();
    const ey = dot(shape.yz, sy).toVar();
    const gx = ex.mul(g.dy.y).sub(ey.mul(g.dx.y)).div(det);
    const gz = ey.mul(g.dx.x).sub(ex.mul(g.dy.x)).div(det);
    out.assign(vec3(gx, 0, gz).mul(inv(smoothstep(40, 80, away))));
  });
  return out as unknown as V3;
}

/** Water in a hole `depth` deep: it fills from the bottom as the road gets wetter. */
export const standing = (depth: F, wet: F): V3 => {
  const w = depth
    .sub(
      sqrt(inv(clamp(wet.sub(0.3).div(0.6), 0, 1)))
        .mul(0.08)
        .add(0.005),
    )
    .toVar();
  return wet
    .greaterThan(0.3)
    .select(
      vec3(
        smoothstep(-0.002, 0.003, w),
        smoothstep(0.008, 0.04, w),
        smoothstep(-0.03, 0, w).mul(step(0.002, depth)),
      ),
      vec3(0),
    ) as unknown as V3;
};
