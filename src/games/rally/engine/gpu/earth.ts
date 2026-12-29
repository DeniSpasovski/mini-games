import {
  abs,
  Break,
  cameraPosition,
  clamp,
  dFdx,
  dFdy,
  dot,
  float,
  If,
  length,
  log2,
  Loop,
  max,
  min,
  mix,
  normalize,
  normalWorldGeometry,
  positionWorld,
  renderGroup,
  smoothstep,
  sqrt,
  uniform,
} from 'three/tsl';
import { GROUND_SCAN } from '../ground-textures';
import { EARTH_CONE, EARTH_LAYER } from '../earth';
import { sampleNormals, shared, type Footing } from './ground';
import { sunHooks } from './lights';
import { RUT } from '../../world/ruts';
import { ws, type F, type V2, type V3 } from './world';

/**
 * Ground with real depth near the camera (`?earth=march`, engine/earth.ts): a ray walks through a thin layer over the
 * drawn mesh until it meets the stones' heights, and everything the material does is then looked up where it met them.
 * So stones hide what is behind them, wheel tracks lie lower than the gravel beside them, and a second short walk
 * towards the sun gives the stones their shadows. Nothing here moves the mesh or its depth; the wheel tracks are the tyres'
 * ground too (world/ruts.ts).
 *
 * The mesh is the height the wheels stand on (packed tracks); loose stones stand above it, gaps go below.
 */

/** (in the group read once a render: a kept draw does not look at an object's own) */
const knob = (v: number, type?: 'int') =>
  uniform(v, type as never).setGroup(renderGroup) as unknown as F & {
    value: number;
  };

/** Values tried live from the console (`__earth.<name>.value = ...`). */
export const earthLook = {
  /** Steps of the walk, and of the one to the sun. */
  steps: knob(10, 'int'),
  sunSteps: knob(5, 'int'),
  /** Metres from the camera where the depth is gone. */
  range: knob(20),
  /** Height of the stones (m, lowest gap to highest top): loose, and pressed into a wheel track. */
  loose: knob(0.052),
  packed: knob(0.014),
  /** Clods of bare soil. */
  soil: knob(0.022),
  /** How far loose gravel stands over the wheel tracks (m), dry and soaked: the tyres' own (world/ruts.ts). */
  rut: knob(RUT.dry.value),
  rutWet: knob(RUT.wet.value),
  /** Water standing in them on soaked ground (of their depth). */
  pool: knob(0.35),
  /** How far a road's broken edge drops to the verge (m). */
  edge: knob(0.035),
  /** What is left of a ground's fine grain: not this ground's stones, so on their steep sides it smears into hair. */
  grain: knob(0.15),
  /** How dark a stone's shadow is. */
  shade: knob(0.85),
};
// (so a value tried from the console moves the tyres' ground too)
RUT.dry = earthLook.rut;
RUT.wet = earthLook.rutWet;
(globalThis as unknown as { __earth: unknown }).__earth = earthLook;

/** Height of the gravel scan's own stones (m, scripts/ground/bake-height.py): its normal map is right for this one. */
export const GRAVEL_HEIGHT = 0.034;
/** The share of the stones' height that lies on the mesh. */
const MIDDLE = 0.4;
/** Rays flatter than this (rise over run) are taken as this steep: at the horizon they would cross metres of stones. */
const FLATTEST = 0.09;
/** The cones are the longest step that is always safe; longer ones and a step back now and then get there in half as many. */
const STRIDE = 1.6;
const inv = (x: unknown): F => float(1).sub(x as F) as unknown as F;

/** Whose heights: the layer that holds them and the size of its scan (m). */
export interface Kind {
  layer: number | F;
  size: number | F;
  /** Of the size the heights were made for (a map's finer stone: 0.6): its stones are that much smaller all round. */
  scale?: number;
}
export const gravelKind = (size: number = GROUND_SCAN.gravel): Kind => ({
  layer: EARTH_LAYER.gravel,
  size,
  scale: size / GROUND_SCAN.gravel,
});

/** Height (0..1) and free cone (m per full height) of the stones at `p` metres. */
const stones = (of: Kind, p: V2, level: F): { high: F; cone: F } => {
  const t = sampleNormals(
    p.div(of.size as F) as unknown as V2,
    of.layer,
    level,
  ).toVar();
  return {
    high: t.x as unknown as F,
    cone: max(
      t.y.mul(t.y).mul(EARTH_CONE * (of.scale ?? 1)),
      0.012 * (of.scale ?? 1),
    ) as unknown as F,
  };
};

/** The ground's own shape `s` metres along the ray: its height (m) and how high the stones on it are (m). */
export type Shape = (s: F) => { base: F; stones: F };

export interface Walk {
  /** How far along `dir` the ray met the ground (m, before the mesh: negative). */
  s: F;
  /** World xz a metre of the walk. */
  dir: V2;
  /** 0 (all as it was) .. 1. */
  near: F;
  /** Height of the stones where it met them, 0..1. */
  high: F;
  /** What is left of the sun there. */
  sun: F;
}

/** How a value given by vertex changes a metre along `dir` on the ground (call outside of branches). */
export function along<T extends V2 | V3>(value: T, g: Footing, dir: V2): T {
  const { dx, dy } = g;
  const det = dx.x.mul(dy.y).sub(dx.y.mul(dy.x)).toVar();
  const safe = abs(det).greaterThan(1e-9).select(det, 1e9);
  const a = dir.x.mul(dy.y).sub(dir.y.mul(dy.x)).div(safe);
  const b = dx.x.mul(dir.y).sub(dx.y.mul(dir.x)).div(safe);
  return dFdx(value as never)
    .mul(a)
    .add(dFdy(value as never).mul(b))
    .toVar() as unknown as T;
}

/** The ray's way over the ground at this pixel: direction (world xz a metre) and how it falls. */
export function ray(): { dir: V2; fall: F; up: V3; steep: F } {
  const up = normalize(normalWorldGeometry).toVar() as unknown as V3;
  const eye = normalize(cameraPosition.sub(positionWorld)).toVar();
  const cos = dot(eye, up).toVar();
  const flat = eye.sub(up.mul(cos)).toVar();
  const run = max(length(flat), 1e-3).toVar();
  const k = max(cos, 0).div(run);
  return {
    dir: flat.xz.div(run).negate().toVar() as unknown as V2,
    fall: sqrt(k.mul(k).add(FLATTEST * FLATTEST)).toVar() as unknown as F,
    up,
    steep: smoothstep(0.75, 0.92, up.y) as unknown as F,
  };
}

/** 1 close to the camera, 0 where the depth is gone. */
const nearness = (away: F): F =>
  inv(smoothstep(earthLook.range.mul(0.45), earthLook.range, away));

/** Walks the ray of this pixel through `shape`; `top` = the highest it gets (m over the mesh). */
export function walk(
  g: Footing,
  away: F,
  r: ReturnType<typeof ray>,
  top: F,
  shape: Shape,
  sunShape: (at: F) => Shape,
  of: Kind,
  /** Steepest slope of the ground's own shape under the stones, along the ray. */
  slope: F | number = 0,
): Walk {
  const { dir, fall, up, steep } = r;
  const near = inv(smoothstep(earthLook.range.mul(0.45), earthLook.range, away))
    .mul(steep)
    .toVar() as unknown as F;
  const s = float(0).toVar();
  const high = float(MIDDLE).toVar();
  const sun = float(1).toVar();
  // (the short side of the pixel: seen flat, its long one would blur the stones away)
  const level = clamp(
    log2(
      max(
        min(length(g.dx), length(g.dy)).mul(float(512).div(of.size as F)),
        1e-6,
      ),
    ),
    0,
    5,
  ).toVar() as unknown as F;
  If(near.greaterThan(0), () => {
    const at = (x: F) => {
      const shaped = shape(x);
      const tall = shaped.stones.mul(near).toVar();
      const t = stones(of, g.p.add(dir.mul(x)) as unknown as V2, level);
      high.assign(t.high);
      return {
        z: shaped.base.mul(near).add(tall.mul(t.high.sub(MIDDLE))),
        cone: t.cone,
        tall,
      };
    };
    s.assign(top.mul(near).div(fall).negate());
    Loop(earthLook.steps as never, () => {
      const h = at(s as unknown as F);
      const gap = s.mul(fall).negate().sub(h.z).toVar();
      If(abs(gap).lessThan(0.0004), () => {
        Break();
      });
      // (a step back where it went in: the same rule finds the surface from both sides)
      s.addAssign(
        gap.div(fall.add(h.tall.div(h.cone)).add(slope as F)).mul(STRIDE),
      );
    });

    // The sun: is anything between here and the top of the stones higher than its ray?
    const rise = dot(ws.sunDir, up).toVar();
    const lie = ws.sunDir.sub(up.mul(rise)).toVar();
    const run = max(length(lie), 1e-3).toVar();
    If(rise.greaterThan(0.02), () => {
      const climb = rise.div(run).toVar();
      const to = lie.xz.div(run).toVar();
      const here = shape(s as unknown as F);
      const z0 = here.base
        .mul(near)
        .add(here.stones.mul(near).mul(high.sub(MIDDLE)))
        .toVar();
      const start = g.p.add(dir.mul(s)).toVar();
      const other = sunShape(s as unknown as F);
      const reach = clamp(top.mul(near).sub(z0).div(climb), 0.004, 0.3).toVar();
      const n = float(earthLook.sunSteps as never).toVar();
      const dark = float(0).toVar();
      Loop(earthLook.sunSteps as never, ({ i }) => {
        // (closer together near the foot: short shadows matter most)
        const f = float(i).add(1).div(n).toVar();
        const x = reach.mul(f.mul(f)).toVar() as unknown as F;
        const shaped = other(x);
        const t = stones(of, start.add(to.mul(x)) as unknown as V2, level);
        const z = shaped.base
          .mul(near)
          .add(shaped.stones.mul(near).mul(t.high.sub(MIDDLE)));
        const over = z.sub(z0).sub(x.mul(climb));
        dark.assign(max(dark, smoothstep(0, x.mul(0.12).add(0.0015), over)));
      });
      sun.assign(inv(dark.mul(earthLook.shade).mul(near)));
    });
  });
  return {
    s: s as unknown as F,
    dir,
    near,
    high: high as unknown as F,
    sun: sun as unknown as F,
  };
}

/** The stones' shadows on a ground's sunlight. */
export function castStones(m: object, sun: F): void {
  const left = shared('float', 'earthSun');
  left.assign(sun);
  sunHooks.set(m, {
    self: () => ({ t: left as F, leaf: float(0) as unknown as F }),
  });
}

/** Share of a ground's fine grain (the scan once more, small) that shows. */
export const grainLeft = (w: Walk | null | undefined): F =>
  (w ? mix(1, earthLook.grain, w.near) : float(1)) as unknown as F;

/** The scans were taken in soft light: their gaps are too bright for the depth they have now. `most` = how much of it. */
export const gapShade = (w: Walk, most: F = w.near): F =>
  mix(1, smoothstep(0, 0.5, w.high).mul(0.55).add(0.5), most) as unknown as F;

/** What a ray meets that goes in at a broken edge. */
export interface Drop {
  /** Metres along the ray's `dir` to where it meets the ground below, or the face. */
  s: F;
  /** 1 on the slab's broken face. */
  face: F;
  /** What is left of the sun, and of the sky in the corner under the face. */
  sun: F;
  sky: F;
}

/**
 * A slab's broken edge `gap` metres ahead (across the road, in the plane of the slab's top; under 0: on the slab), with
 * the ground lying `earthLook.edge` lower in front of it. One straight step, so where the ray and the sun's ray meet it
 * is a formula, not a walk. `into` / `sunInto`: how much nearer the edge a metre of the ray's way and of the sun's gets.
 */
export function drop(
  r: ReturnType<typeof ray>,
  away: F,
  gap: F,
  into: F,
  sunInto: F,
  share: F,
): Drop {
  const deep = max(
    earthLook.edge.mul(share).mul(nearness(away)).mul(r.steep),
    1e-5,
  ).toVar();
  const down = deep.div(r.fall).toVar();
  const reach = into
    .greaterThan(1e-3)
    .select(max(gap, 0).div(max(into, 1e-3)), 1e3)
    .toVar();
  const s = min(down, reach).toVar();
  const left = max(gap.sub(into.mul(s)), 0).toVar();
  const low = s.mul(r.fall).toVar();
  const climb = max(ws.sunDir.y, 0.02).div(max(length(ws.sunDir.xz), 1e-3));
  // How far over the slab's top the sun's ray is where it passes the edge.
  const over = left.div(max(sunInto, 1e-3)).mul(climb).sub(low);
  const dark = sunInto
    .greaterThan(1e-3)
    .select(inv(smoothstep(-0.004, 0.004, over)), 0);
  return {
    s: s as unknown as F,
    face: reach.lessThan(down).select(1, 0) as unknown as F,
    sun: inv(dark.mul(earthLook.shade).mul(smoothstep(0, 0.004, low))),
    sky: inv(
      inv(smoothstep(0, 0.07, left))
        .mul(0.5)
        .mul(smoothstep(0, 0.02, low)),
    ),
  };
}
