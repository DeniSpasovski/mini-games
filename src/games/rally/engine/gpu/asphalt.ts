import type { DataArrayTexture, Texture } from 'three';
import type { NodeMaterial } from 'three/webgpu';
import {
  abs,
  attribute,
  cameraViewMatrix,
  clamp,
  cross,
  dFdx,
  dFdy,
  diffuseColor,
  dot,
  float,
  floor,
  fwidth,
  If,
  length,
  max,
  min,
  mix,
  normalize,
  normalViewGeometry,
  positionView,
  positionWorld,
  pow,
  smoothstep,
  sqrt,
  step,
  sRGBTransferEOTF,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  footing,
  groundMaterial,
  luma,
  mapped,
  scanOf,
  tap,
  type Assignable,
  type Footing,
  type GroundLook,
} from './ground';
import { plainColour } from '../../../../shared/gpu/hooks';
import { lookupSteps } from '../../../../shared/gpu/renderer';
import { litterOn, type LitterData } from './litter';
import {
  roadHash,
  roadNoise,
  ws,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

/** Baked asphalt (engine/road-surface.ts: the tiles, and which road has what; world/road-wear.ts: where it wears). */
export interface AsphaltData {
  /** The tile: its colour, and its normal with the roughness in alpha. */
  map: Texture;
  normal: Texture;
  /** Metres of road per tile, along it and across. */
  length: number;
  width: number;
  /** The junction's asphalt, laid by world position and mixed in by the `jw` attribute (`junctionLayers`). */
  junction?: { set: DataArrayTexture; length: number };
  /** Repair patches: how many (0 = none), and dark square ones instead of pale rounded ones. */
  patches: number;
  dark: boolean;
  /** Strength of the blotches and streaks. */
  tone: number;
  /** The stage road's rally wear (its mesh has `rwA`, `rwB`, `rwC`). */
  wear?: LitterData;
}

type N = F | number;
const hash = (x: N, y: N): F => roadHash(vec2(x, y) as unknown as V2) as F;
const bump = (x: N, y: N): F => roadNoise(vec2(x, y) as unknown as V2) as F;
const spots = (p: V2, size: number, move: N = 0): F =>
  roadNoise(p.div(size).add(move) as unknown as V2) as F;
const inv = (x: unknown): F => float(1).sub(x as F) as unknown as F;

/** Linear brightness of the dust film and of mud (the soil scan taken as 1), and how far rubber darkens. */
const DUST = 0.21;
const MUD = 0.085;
const RUBBER = 0.6;

/** A line of half width `half` at distance `d`: thinner than a pixel it fades instead of crawling. */
const line = (d: F, half: N, pix: F): F => {
  const w = max(half, pix.mul(0.5)).toVar();
  return inv(smoothstep(w.sub(pix.mul(0.5)), w.add(pix.mul(0.5)), d))
    .mul(half)
    .div(w) as unknown as F;
};

/** The baked tile has 7 to 12 mm a pixel: from this many metres a pixel down to that, stones of the road's own grain take over. */
const GRAIN_FROM = 0.016;
const GRAIN_FULL = 0.005;

/** How far the scan's stones stand out in tone and how deep they are. */
const GRAIN_TONE = 1.5;
const GRAIN_RELIEF = 0.7;
/** How much of the tile's bright and dark spots goes: little of the dark, for a thin crack is as dark and narrow as a stone. */
const GRAIN_BRIGHT = 0.5;
const GRAIN_DARK = 0.25;

/** 1 where a road's tile is stretched so far that its stones are blurs, 0 past that; `at` = metres on the road. */
export const grainNear = (at: V2): F =>
  inv(
    smoothstep(GRAIN_FULL, GRAIN_FROM, max(length(dFdx(at)), length(dFdy(at)))),
  );

export const grainFooting = (at: V2): Footing => footing(at, null);

/**
 * Close up (`near`): the tile's stones, stretched into blurs there, flattened somewhat, and a scan's real ones laid
 * over them. What is dark in the tile stays (its cracks), and its paint. `raw` = the tile, `blurred` = it at a mip
 * level, `g` = the footing of `grainFooting` (made outside the branch this is in). Gives the factor on the colour and on
 * the roughness, and the lean of the stones' normal.
 */
export function grain(
  near: F,
  g: Footing,
  raw: V3,
  blurred: (level: F) => V3,
): { tone: F; rough: F; lean: V2 } {
  const s = scanOf('asphalt');
  const scan = tap(s, g);
  const here = max(luma(raw), 1e-3).toVar();
  const round = max(luma(blurred(float(3) as unknown as F)), 1e-3).toVar();
  const paint = smoothstep(0.3, 0.42, max(here, round)).toVar();
  const stones = near.mul(inv(paint)).toVar();
  const off = round.div(here).toVar();
  const even = pow(clamp(off, 0.4, 1), GRAIN_BRIGHT).mul(
    pow(clamp(off, 1, 2.5), GRAIN_DARK),
  );
  const stone = pow(luma(scan.rgb as unknown as V3).div(s.mean), GRAIN_TONE);
  return {
    tone: mix(1, even, stones).mul(
      mix(1, stone, stones.add(near.mul(paint).mul(0.3))),
    ) as unknown as F,
    rough: mix(1, scan.a.div(0.94), stones) as unknown as F,
    lean: tap(s, g, 1, 'normals')
      .xy.mul(2)
      .sub(1)
      .mul(stones)
      .mul(GRAIN_RELIEF) as unknown as V2,
  };
}

/** The verge's own earth, 1 on average. */
const earth = (g: Footing): V3 => {
  const s = scanOf('soil');
  return tap(s, g).rgb.div(s.mean) as unknown as V3;
};

/**
 * The broken edge where a loose verge (`loose` 0..1) meets a hard surface: a ragged band 3 - 27 cm wide with bites out
 * of it. `d` = metres in from the edge, `seed` = one per side.
 */
export function brokenEdge(
  d: F,
  loose: F,
  along: F,
  seed: number,
  pix: F,
  p: V2,
): { cover: F; band: F } {
  const bites = smoothstep(0.68, 0.9, bump(along.div(1.1) as F, seed * 3 + 7));
  const band = loose
    .mul(
      bump(along.div(2.3) as F, seed * 5 + 1)
        .mul(0.12)
        .add(0.03)
        .add(bites.mul(0.12)),
    )
    .toVar();
  const jag = bump(along.div(0.23) as F, seed * 7)
    .sub(0.5)
    .mul(0.07)
    .add(spots(p, 0.06, seed).sub(0.5).mul(0.03));
  return {
    cover: inv(smoothstep(pix.mul(-0.5), pix.mul(0.5), d.sub(band).add(jag))),
    band: band as unknown as F,
  };
}

/** What shows in that band: the verge's dry earth and its stones, with lumps of the hard surface left in it. */
export function brokenGround(g: Footing, base: V3): V3 {
  const s = scanOf('gravel');
  const gravel = tap(s, g).rgb as unknown as V3;
  const stone = smoothstep(0.95, 1.25, luma(gravel).div(s.mean));
  const lump = smoothstep(0.62, 0.68, spots(g.p, 0.11, 3));
  return mix(
    mix(
      earth(g).mul(DUST).mul(spots(g.p, 0.7).mul(0.3).add(0.85)),
      gravel,
      stone.mul(0.5).add(0.3),
    ),
    base.mul(0.85),
    lump.mul(0.6),
  ) as unknown as V3;
}

export function asphalt(node: NodeMaterial, d: AsphaltData): void {
  plainColour(node);
  const tile = texture(d.map);
  const relief = texture(d.normal);
  const set = d.junction && texture(d.junction.set as unknown as Texture);

  groundMaterial(node, (b): GroundLook => {
    // (a tile laid in metres has its own scale and start: `METRES`)
    const { repeat, offset } = d.map;
    const t = uv()
      .mul(vec2(repeat.x, repeat.y))
      .add(vec2(offset.x, offset.y))
      .toVar() as unknown as V2;
    const p = positionWorld.xz.toVar() as unknown as V2;
    /** Metres across and along the road. */
    const at = t.mul(vec2(d.width, d.length)).toVar() as unknown as V2;
    const raw = tile.sample(t).rgb.toVar() as unknown as V3;
    const c = diffuseColor.rgb.mul(raw).toVar();
    const fine = (relief.sample(t) as unknown as V4).toVar();
    const near = grainNear(at).toVar() as unknown as F;
    const grainAt = grainFooting(at);
    /** The grain laid on an asphalt's colour and relief: on each of the two by its own stones, before they are mixed. */
    const lay = (
      colour: Assignable<V3>,
      bumps: Assignable<V4>,
      own: V3,
      blurred: (level: F) => V3,
    ) =>
      If(near.greaterThan(0), () => {
        const close = grain(near, grainAt, own, blurred);
        colour.mulAssign(close.tone);
        bumps.assign(
          vec4(
            bumps.xy.add(close.lean.mul(0.5)),
            bumps.z,
            bumps.a.mul(close.rough),
          ),
        );
      });
    lay(
      c as never,
      fine as never,
      raw,
      (level) => tile.sample(t).level(level).rgb as unknown as V3,
    );

    // Blotches (9 m, 3 m) and streaks along the road that never repeat, so the tile does not show down a straight.
    const blotch = (q: V2) =>
      spots(q, 9)
        .mul(0.6)
        .add(spots(q, 2.7, 7.1).mul(0.4))
        .mul(0.5)
        .sub(0.25);
    const tone = blotch(at)
      .add(
        bump(at.x.mul(1.6).add(3.3) as F, at.y.div(22).add(3.3) as F)
          .sub(0.5)
          .mul(0.22),
      )
      .toVar();
    if (d.junction && set && b.geometry!.hasAttribute('jw')) {
      const share = attribute('jw', 'float').toVarying('vJw').toVar();
      const q = p.div(d.junction.length).toVar();
      const steps = lookupSteps(q);
      const layer = (i: number) =>
        set
          .sample(q)
          .depth(i as never)
          .grad(...(steps as [never, never])) as unknown as V4;
      If(share.greaterThan(0), () => {
        const linear = (v: V4) =>
          sRGBTransferEOTF(v.rgb as never) as unknown as V3;
        const own = linear(layer(0)).toVar() as unknown as V3;
        const other = vec3(own).toVar();
        const bumps = vec4(layer(1)).toVar();
        lay(other as never, bumps as never, own, (level) =>
          linear(
            set
              .sample(q)
              .depth(0 as never)
              .level(level as never) as unknown as V4,
          ),
        );
        c.assign(mix(c, other, share));
        fine.assign(mix(fine, bumps, share));
        tone.assign(mix(tone, blotch(p), share));
      });
    }
    c.mulAssign(tone.mul(d.tone).add(1.03));

    // The slab's side (world/road-slab.ts) is the cut face of the asphalt, not more road: by the drawn face's own slope.
    const face = normalize(cross(dFdx(positionView), dFdy(positionView)));
    const up = abs(
      dot(face, normalize(cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz)),
    );
    c.mulAssign(inv(inv(smoothstep(0.7, 0.85, up)).mul(0.4)));

    if (d.patches > 0) c.mulAssign(patches(at, d.patches, d.dark));

    const flat = normalize(normalViewGeometry).toVar() as unknown as V3;
    const rough = fine.a.toVar();
    const normal = mapped(flat, t, fine.xyz.mul(2).sub(1) as unknown as V3);
    if (!d.wear) {
      diffuseColor.rgb.assign(c);
      return { colour: vec3(1) as unknown as V3, rough: rough as F, normal };
    }
    const w = wear(d, d.wear, c as unknown as V3 & Settable, p, at.y as F);
    diffuseColor.rgb.assign(c);
    const wet = ws.wet.x;
    rough.assign(
      mix(
        rough,
        mix(inv(w.thick.mul(0.22)), 0.55, wet),
        max(w.cover, w.broken),
      ).mul(inv(w.seal.mul(0.3).add(w.rubber.mul(0.12)))),
    );
    rough.assign(mix(rough, mix(0.96, 0.6, wet), w.litter));
    return {
      colour: vec3(1) as unknown as V3,
      rough: rough as unknown as F,
      // (dust, sealant and leaves fill the grain)
      normal: normalize(
        mix(
          normal,
          flat,
          min(1, w.cover.mul(0.75).add(w.seal.mul(0.5)).add(w.litter.mul(0.8))),
        ),
      ) as unknown as V3,
    };
  });
}
interface Settable {
  assign(v: unknown): void;
  mulAssign(v: unknown): void;
}

/**
 * Repair patches, at most two in 10 m of road: pale rounded blocks (most on the lower road), or dark square-cut ones at
 * an even density. Returns the factor on the colour.
 */
function patches(at: V2, amount: number, dark: boolean): F {
  const cell = floor(at.y.div(10)).toVar();
  const y = at.y.sub(cell.mul(10)).toVar();
  const density = dark
    ? float(amount)
    : mix(0.8, 0.45, smoothstep(600, 2100, at.y))
        .mul(amount)
        .toVar();
  const cover = float(0).toVar();
  for (const [k, share] of [1, 0.35].entries()) {
    const roll = (s: number) => hash(cell.add(s) as F, k * 17 + 1 + s);
    If(roll(0).lessThan(density.mul(share)), () => {
      const a = roll(3.7);
      const long = (
        dark ? a.mul(2.4).add(0.6) : a.mul(a).mul(1.9).add(0.8)
      ).toVar();
      const wide = dark ? roll(7.3).add(0.4) : roll(7.3).mul(0.7).add(0.25);
      const cy = long.add(0.2).add(float(9.6).sub(long.mul(2)).mul(roll(11.9)));
      const pick = roll(19.1).toVar();
      const cx = pick
        .lessThan(0.5)
        .select(
          step(0.25, pick).mul(2.6).add(1.7).add(roll(23.3).sub(0.5).mul(0.5)),
          roll(29.9).mul(4.2).add(0.9),
        );
      const q = vec2(at.x.sub(cx).div(wide), y.sub(cy).div(long))
        .add(
          vec2(spots(at, 1 / 2.3), spots(at, 1 / 2.3, 9))
            .sub(0.5)
            .mul(dark ? 0.02 : 0.1),
        )
        .abs()
        .toVar();
      const reach = dark
        ? max(q.x, q.y)
        : pow(q.x.mul(q.x).mul(q.x).add(q.y.mul(q.y).mul(q.y)), 1 / 3);
      cover.assign(max(cover, inv(smoothstep(0.95, 1, reach))));
    });
  }
  return cover
    .mul(dark ? -0.35 : 0.6)
    .mul(
      spots(at, 1 / 9)
        .mul(0.25)
        .add(0.75),
    )
    .add(1) as unknown as F;
}

/** What a rally leaves on a road, laid over `c`: broken edges, sealed cracks, earth, mud, rubber and fallen leaves. */
function wear(
  d: AsphaltData,
  litter: LitterData,
  c: V3 & Settable,
  p: V2,
  along: F,
): Record<
  'cover' | 'thick' | 'rubber' | 'seal' | 'broken' | 'litter',
  F & Settable
> {
  /** Metres left of the centre, half width, driven line. */
  const a = attribute('rwA', 'vec3').toVarying('vRwA').toVar();
  /** Earth on the left, on the right, rubber, mud. */
  const b = attribute('rwB', 'vec4').toVarying('vRwB').toVar();
  /** Loose verge on the left, on the right. */
  const verge = attribute('rwC', 'vec2').toVarying('vRwC').toVar();
  const lat = a.x as unknown as F;
  const half = a.y as unknown as F;
  const g = footing(p, null);
  // Metres per pixel across and along the road.
  const pxL = fwidth(lat).toVar() as unknown as F;
  const pxA = fwidth(along).toVar() as unknown as F;
  const pix = max(pxL, pxA).toVar() as unknown as F;
  const zero = () => float(0).toVar() as unknown as F & Settable;
  const out = {
    cover: zero(),
    thick: zero(),
    rubber: zero(),
    seal: zero(),
    broken: zero(),
    litter: zero(),
  };
  const inFrom = (side: number) =>
    half.sub(side ? lat.negate() : lat) as unknown as F;

  // A country road's edge has crumbled into the shoulder, with a crack running along behind it.
  If(verge.x.add(verge.y).greaterThan(0.02), () => {
    const crack = float(0).toVar();
    for (const [side, v] of ([verge.x, verge.y] as unknown as F[]).entries()) {
      const from = inFrom(side).toVar() as unknown as F;
      If(v.greaterThanEqual(0.02).and(from.lessThanEqual(0.9)), () => {
        const e = brokenEdge(from, v, along, side, pix, p);
        out.broken.assign(max(out.broken, e.cover));
        const y = e.band
          .add(0.12)
          .add(bump(along.div(3.7) as F, side * 9 + 2).mul(0.12));
        const wander = bump(along.div(0.4) as F, side)
          .sub(0.5)
          .mul(0.03);
        const on = smoothstep(0.4, 0.55, bump(along.div(5) as F, side * 4 + 3));
        crack.assign(
          max(
            crack,
            v.mul(on).mul(line(abs(from.sub(y).add(wander)) as F, 0.01, pxL)),
          ),
        );
      });
    }
    If(out.broken.greaterThan(0), () => {
      c.assign(mix(c, brokenGround(g, c), out.broken));
    });
    c.mulAssign(inv(crack.mul(0.45).mul(inv(out.broken))));
  });

  if (d.patches > 0 && !d.dark) oldAsphalt(d.patches);
  function oldAsphalt(amount: number): void {
    // Potholes filled with darker asphalt, cut square, mostly in the wheel paths; close by, cracks sealed with bitumen.
    const near = inv(smoothstep(0.06, 0.15, pix)).toVar();
    const density = mix(0.45, 1, smoothstep(250, 3000, along))
      .mul(amount)
      .toVar();
    const seal = float(0).toVar();
    const hole = floor(along.div(6)).toVar() as unknown as F;
    If(hash(hole, 61.7).lessThan(density.mul(0.4)), () => {
      const y = hole.mul(6).add(1.2).add(hash(hole, 67.3).mul(3.6));
      const r = hash(hole, 71.9).toVar();
      const wheel = r
        .lessThan(0.4)
        .select(-1, 1)
        .mul(
          half.mul(0.5).add(hash(hole, 73.1).lessThan(0.5).select(-0.8, 0.8)),
        );
      const x = r
        .lessThan(0.8)
        .select(
          wheel,
          r.lessThan(0.9).select(half.sub(0.5), inv(half.add(0.5))),
        );
      const size = vec2(hash(hole, 79.3), hash(hole, 83.7)).mul(0.35).add(0.2);
      const q = abs(vec2(lat.sub(x), along.sub(y)))
        .sub(size)
        .toVar();
      const from = length(max(q, 0))
        .add(min(max(q.x, q.y), 0))
        .toVar() as unknown as F;
      const fill = inv(smoothstep(pix.mul(-0.5), pix.mul(0.5), from));
      c.mulAssign(
        inv(
          spots(p, 1 / 7)
            .mul(0.08)
            .add(0.28)
            .mul(fill),
        ),
      );
      seal.assign(line(abs(from) as F, 0.018, pix));
    });
    If(near.greaterThan(0), () => {
      const cell = floor(along.div(9)).toVar() as unknown as F;
      // Across the road: wavy, from one edge or the joint to part way over.
      If(hash(cell, 41.3).lessThan(density.mul(0.55)), () => {
        const from = step(0.5, hash(cell, 47.9))
          .sub(1)
          .mul(half)
          .sub(0.2)
          .toVar();
        const to = from.add(half.mul(hash(cell, 53.3).mul(0.6).add(0.7)));
        const y = hash(cell, 43.1)
          .mul(7)
          .add(1)
          .add(
            bump(lat.mul(1.1) as F, cell)
              .sub(0.5)
              .mul(0.25),
          )
          .add(
            bump(lat.mul(7) as F, cell.add(3) as F)
              .sub(0.5)
              .mul(0.06),
          )
          .add(lat.mul(0.12).mul(hash(cell, 59.1).sub(0.5)));
        const thick = bump(lat.mul(3) as F, cell)
          .mul(0.01)
          .add(0.014) as unknown as F;
        const off = abs(along.sub(cell.mul(9)).sub(y)).mul(0.9) as unknown as F;
        seal.assign(
          max(
            seal,
            step(from, lat)
              .mul(step(lat, to))
              .mul(line(off, thick, pxA)),
          ),
        );
      });
      // Along the centre joint and half a metre in from each edge: runs that come and go.
      const runs: F[] = [
        float(0.08) as unknown as F,
        half.sub(0.45) as unknown as F,
        float(0.55).sub(half) as unknown as F,
      ];
      runs.forEach((base, k) => {
        const x = base
          .add(
            bump(along.div(4.3) as F, k * 7.1)
              .sub(0.5)
              .mul(0.18),
          )
          .add(
            bump(along.div(0.7) as F, k * 3.3)
              .sub(0.5)
              .mul(0.05),
          );
        const on = smoothstep(
          0.62,
          0.68,
          bump(along.div(11) as F, k * 5.7 + 2)
            .add(density.sub(1).mul(0.25))
            .add(k ? 0 : 0.04),
        );
        const thick = bump(along.mul(2) as F, k)
          .mul(0.009)
          .add(0.013) as unknown as F;
        seal.assign(max(seal, on.mul(line(abs(lat.sub(x)) as F, thick, pxL))));
      });
    });
    out.seal.assign(seal.mul(near));
    c.mulAssign(inv(out.seal.mul(0.5)));
  }

  If(max(max(b.x, b.y), max(b.z, b.w)).greaterThan(0.004), () => {
    const soil = earth(g).toVar() as unknown as V3;
    const s = scanOf('gravel');
    const gravel = tap(s, g).rgb as unknown as V3;
    const high = luma(gravel).div(s.mean).toVar();
    // Earth at the edge, dragged by tyres: streaky along the road, its band wider where there is more of it.
    const dirt = float(0).toVar();
    for (const [side, v] of ([b.x, b.y] as unknown as F[]).entries())
      If(v.greaterThanEqual(0.004), () => {
        const w = v.mul(1.2).add(0.25).toVar();
        const ragged = bump(along.div(3.1) as F, side * 9)
          .sub(0.5)
          .mul(0.35)
          .mul(w);
        dirt.assign(
          max(dirt, v.mul(inv(smoothstep(-0.2, w, inFrom(side).add(ragged))))),
        );
      });
    const streak = bump(along.div(2.4) as F, lat.div(0.22) as F)
      .mul(0.55)
      .add(spots(p, 0.3, 4).mul(0.45))
      .toVar();
    const film = smoothstep(
      streak.sub(0.16),
      streak.add(0.16),
      dirt.mul(1.25),
    ).toVar();
    const haze = dirt.mul(0.35).toVar();
    // Mud out of a side track: a blanket at its mouth, then smears along the wheel paths that break into clods.
    const mud = float(0).toVar();
    const thick = float(0).toVar();
    const m = b.w as unknown as F;
    If(m.greaterThan(0.004), () => {
      const paths = float(0).toVar();
      for (let k = 0; k < 4; k++) {
        const x = half
          .mul(k < 2 ? 0.42 : -0.42)
          .add(k % 2 ? 0.8 : -0.8)
          .add(
            bump(along.div(9) as F, k * 4.3)
              .sub(0.5)
              .mul(0.25),
          )
          .add(
            bump(along.div(1.9) as F, k * 2.1)
              .sub(0.5)
              .mul(0.06),
          );
        const w = bump(along.div(2.7) as F, k * 5.9)
          .mul(0.08)
          .add(0.1)
          .toVar();
        paths.assign(
          max(
            paths,
            inv(smoothstep(w.mul(0.3), w.mul(1.6).add(0.1), abs(lat.sub(x)))),
          ),
        );
      }
      const amount = paths.mul(m).mul(
        bump(along.div(3.3) as F, lat.mul(1.3).add(3) as F)
          .mul(0.6)
          .add(0.6),
      );
      const gap = bump(along.div(1.3) as F, lat.mul(2.2).add(11) as F)
        .mul(0.55)
        .add(
          bump(
            along.div(3.1).add(lat.mul(0.7)) as F,
            lat.mul(1.9).add(5) as F,
          ).mul(0.45),
        )
        .toVar();
      const smear = clamp(
        amount.mul(1.3).sub(inv(m).mul(smoothstep(0.3, 0.75, gap))),
        0,
        1,
      ).toVar();
      smear.assign(
        max(smear, smoothstep(0.85, 1, m).mul(gap.mul(0.25).add(0.75))),
      );
      const fleck = spots(p, 0.09, 2)
        .mul(0.6)
        .add(spots(p, 0.035, 7).mul(0.4))
        .toVar();
      mud.assign(
        mix(
          smoothstep(0, 0.6, smear),
          smoothstep(fleck.sub(0.18), fleck.add(0.18), smear.mul(1.25)),
          inv(smoothstep(0.015, 0.05, pix)),
        ).mul(smoothstep(0.08, 0.3, smear)),
      );
      thick.assign(smoothstep(0.45, 0.95, smear));
      haze.assign(max(haze, m.mul(0.25).mul(paths.mul(0.7).add(0.3))));
    });
    out.cover.assign(max(film, mud));
    const dust = soil.mul(DUST).toVar();
    c.assign(mix(c, dust, min(1, haze).mul(0.6)));
    c.assign(
      mix(c, dust.mul(spots(p, 0.5).mul(0.3).add(0.85)), film.mul(0.85)),
    );
    // Stones over the film, a few out where it thins.
    c.assign(
      mix(
        c,
        gravel,
        smoothstep(1.05, 1.35, high)
          .mul(smoothstep(0.15, 0.6, dirt))
          .mul(0.9),
      ),
    );
    // Thin mud has dried to dust, thick mud is a darker brown.
    c.assign(
      mix(
        c,
        mix(dust.mul(0.8), soil.mul(MUD * 0.85), thick.mul(0.65).add(0.25)),
        mud,
      ),
    );
    out.thick.assign(thick.mul(mud));
    c.mulAssign(inv(ws.wet.x.mul(0.35).mul(out.cover)));
    // Rubber under each wheel of the driven line: a few cars' tyre lines side by side, each coming and going.
    const rubber = b.z as unknown as F;
    If(rubber.greaterThan(0.004), () => {
      const x = lat
        .sub(a.z)
        .add(
          bump(along.div(14) as F, 1.3)
            .sub(0.5)
            .mul(0.22),
        )
        .toVar();
      const bare = float(1).toVar();
      const grain = bump(along.div(0.35) as F, x.mul(30) as F)
        .mul(0.25)
        .add(0.75)
        .toVar();
      for (let k = 0; k < 4; k++) {
        const o = bump(along.div(6 + 3 * k) as F, k * 2.9)
          .sub(0.5)
          .mul(0.1)
          .add(0.19 * (k - 1.5));
        const w = 0.055 + 0.02 * ((k * 0.618) % 1);
        const on = smoothstep(
          0.35,
          0.6,
          bump(along.div(5 + 2 * k) as F, k * 6.1 + 1),
        );
        // (mirrored about the car's middle, so one distance serves both wheels)
        const y = min(
          abs(x.sub(0.78).sub(o)),
          abs(x.add(0.78).sub(o)),
        ).toVar() as unknown as F;
        const l = line(y, w, pxL).mul(
          line(y, w * 0.5, pxL)
            .mul(0.4)
            .add(0.6),
        );
        bare.mulAssign(inv(l.mul(on).mul(grain).mul(0.7)));
      }
      out.rubber.assign(inv(bare).mul(sqrt(rubber)).mul(inv(out.cover)));
      c.mulAssign(inv(out.rubber.mul(RUBBER)));
    });
  });

  // Leaves under the crowns: blown to the edges and a little along the centre, the wheel paths swept clear.
  const side = abs(lat).toVar();
  const lane = side.sub(half.mul(0.42)).toVar();
  const path = min(abs(lane.sub(0.8)), abs(lane.add(0.8)));
  // (none against an edge another paving carries on from: verge byte 1, thinning in again over the bytes after it,
  // LITTER_FADE in world/road-mesh.ts)
  const byte = lat.greaterThan(0).select(verge.x, verge.y).mul(255).toVar();
  const open = byte
    .greaterThan(0.5)
    .select(clamp(byte.sub(1).div(5), 0, 1), float(1))
    .toVar();
  const lies = max(
    max(
      smoothstep(0, 0.4, open).mul(
        inv(smoothstep(0.2, 1.3, half.sub(side).add(inv(open).mul(0.9)))),
      ),
      inv(smoothstep(0.1, 0.6, side)).mul(0.3),
    ),
    0.15,
  ).mul(smoothstep(0.15, 0.55, path));
  const leaves = litterOn(
    litter,
    g,
    positionWorld.y as unknown as F,
    lies.mul(inv(out.cover)).toVar() as unknown as F,
    float(1) as unknown as F,
  );
  out.litter.assign(leaves.cover.mul(inv(out.broken)));
  c.assign(mix(c, leaves.colour, out.litter));
  return out;
}

/** The broken edge on a kerb strip's colour `c`: `d` metres in from the crumbled part, `loose` how wide it gets. */
export function asphaltEdge(
  c: V3 & Settable,
  d: F,
  loose: number,
  along: F,
  pix: F,
): void {
  const g = footing(positionWorld.xz as unknown as V2, null);
  const e = brokenEdge(d, float(loose) as F, along, 2, pix, g.p);
  const cover = e.cover.toVar();
  If(cover.greaterThan(0), () => {
    c.assign(mix(c, brokenGround(g, c), cover));
  });
}
