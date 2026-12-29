import type { Texture } from 'three';
import type { NodeBuilder, NodeMaterial } from 'three/webgpu';
import {
  cameraPosition,
  cameraViewMatrix,
  clamp,
  cross,
  dFdx,
  dFdy,
  diffuseColor,
  dot,
  float,
  If,
  length,
  max,
  mix,
  normalize,
  normalViewGeometry,
  positionView,
  positionWorld,
  property,
  sign,
  smoothstep,
  sqrt,
  texture,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  GROUND_LAYER,
  GROUND_MEAN,
  GROUND_SCAN,
  groundArray,
  groundNormalArray,
} from '../ground-textures';
import { after } from '../../../../shared/gpu/hooks';
import { lookupSteps } from '../../../../shared/gpu/renderer';
import { LAMP_EDGE, LAMP_RELIEF } from '../world-shading';
import { lampHooks, lightEnd } from './lights';
import { worldMaps, type F, type V2, type V3, type V4 } from './world';

/**
 * Ground made of the tiling scans (engine/ground-textures.ts): every surface that lies on the land is a list of
 * layers (`ScanLayer`) laid over each other by height (`layGround`). Terrain, gravel roads and paths share it.
 */

export const LUMA = vec3(0.2126, 0.7152, 0.0722);
export const luma = (c: V3): F => dot(c, LUMA) as unknown as F;

/** The macro noise at `p` metres x `scale`, shifted by `at`. */
export const noise = (p: V2, scale: number, at = 0): F =>
  (worldMaps.macro.sample(p.mul(scale).add(at)) as unknown as V4).r as F;

export const camDistance = (): F =>
  length(positionWorld.sub(cameraPosition)) as unknown as F;

/** A variable the later steps of the same material read too (a named one: three builds the normal in a flow of its own). */
export const shared = <T extends 'float' | 'vec2' | 'vec3' | 'vec4'>(
  type: T,
  name: string,
) => property(type, name) as unknown as Assignable<Kind[T]>;
interface Kind {
  float: F;
  vec2: V2;
  vec3: V3;
  vec4: V4;
}
export type Assignable<T> = T & {
  assign(v: unknown): void;
  addAssign(v: unknown): void;
  mulAssign(v: unknown): void;
};

/** One scan of the arrays: which, how large a tile (m), its mean brightness. */
export interface Scan {
  layer: number | F;
  size: number | F;
  mean: number | F;
  /** Sampled this much sharper than the mip chain asks (1: as asked). */
  sharp?: number;
}
export const scanOf = (name: keyof typeof GROUND_LAYER, sharp = 1): Scan => ({
  layer: GROUND_LAYER[name],
  size: GROUND_SCAN[name as keyof typeof GROUND_SCAN],
  mean: GROUND_MEAN[name as keyof typeof GROUND_MEAN],
  sharp,
});

export interface ScanLayer {
  scan: Scan;
  /** Its share of the ground here, before the height blend. */
  weight: F;
  /** Stands this much proud of the others in the blend. */
  lift?: number;
  /** How deep its relief is. */
  relief?: number;
  colour?: (scan: V3) => V3;
}

let colours: ReturnType<typeof texture> | undefined;
let normals: ReturnType<typeof texture> | undefined;
const arrays = () => {
  colours ??= texture(groundArray() as unknown as Texture);
  normals ??= texture(groundNormalArray() as unknown as Texture);
  return { colours, normals };
};

/** Where on the ground a surface samples, with this pixel's steps (so a lookup may sit in a branch). */
export interface Footing {
  p: V2;
  dx: V2;
  dy: V2;
  /** The same for the lookups (`lookupSteps`). */
  lx: V2;
  ly: V2;
  /** 1 close to the camera, 0 past the detail distance; null: a far mesh, one lookup a layer. */
  near: F | null;
}
export function footing(p: V2, near: F | null): Footing {
  const at = p.toVar() as unknown as V2;
  const [lx, ly] = lookupSteps(at);
  return {
    p: at,
    lx: (lx as V2).toVar() as unknown as V2,
    ly: (ly as V2).toVar() as unknown as V2,
    dx: dFdx(at).toVar() as unknown as V2,
    dy: dFdy(at).toVar() as unknown as V2,
    near: near && (near.toVar() as unknown as F),
  };
}

const lookup = (
  of: 'colours' | 'normals',
  s: Scan,
  g: Footing,
  k: F,
  sharp: number,
): V4 => {
  const map = arrays()[of];
  return (
    map
      .sample(g.p.mul(k))
      .depth(s.layer as never)
      .grad(
        g.lx.mul(k).mul(sharp) as never,
        g.ly.mul(k).mul(sharp) as never,
      ) as unknown as V4
  ).toVar() as unknown as V4;
};

/** A layer of the normals' array at one mip level (engine/gpu/earth.ts keeps heights in it). */
export const sampleNormals = (uv: V2, layer: number | F, level: F): V4 =>
  arrays()
    .normals.sample(uv)
    .depth(layer as never)
    .level(level as never) as unknown as V4;

/** One lookup: rgb colour, a roughness. `scale` times finer than the scan's own size. */
export const tap = (
  s: Scan,
  g: Footing,
  scale = 1,
  of: 'colours' | 'normals' = 'colours',
): V4 =>
  lookup(
    of,
    s,
    g,
    float(scale)
      .div(s.size as F)
      .toVar() as unknown as F,
    s.sharp ?? 1,
  );
const turned = (v: V2, c: number, s: number): V2 =>
  vec2(v.x.mul(c).add(v.y.mul(s)), v.y.mul(c).sub(v.x.mul(s))) as unknown as V2;

/** Another view of the same ground: turned (so the second lookup never lines up with the first) and moved. */
export const turnedFooting = (
  g: Footing,
  c: number,
  s: number,
  move: number,
  blur = 1,
): Footing => ({
  p: turned(g.p, c, s).add(move) as unknown as V2,
  dx: turned(g.dx, c, s) as unknown as V2,
  dy: turned(g.dy, c, s) as unknown as V2,
  lx: turned(g.lx, c, s).mul(blur) as unknown as V2,
  ly: turned(g.ly, c, s).mul(blur) as unknown as V2,
  near: g.near,
});

export interface Ground {
  colour: V3;
  rough: F;
  /** Slope of the scans' own surface (dH/dx, dH/dz). */
  slope: V2;
  /** Height for the relief (m-ish). */
  height: F;
  /** Each layer's share after the height blend. */
  shares: F[];
}

/** Heights count this much against the weights, and how wide the seam between two layers is. */
const HEIGHT = 0.15;
const SEAM = 0.25;

/**
 * The layers over each other: a scan's brightness is its height, so stones stand out of soil and leaves out of grass.
 * Close up a second, larger, turned lookup breaks up each scan's tiling. Layers that cannot show are not sampled.
 */
export function layGround(layers: ScanLayer[], g: Footing): Ground {
  const top = max(
    layers.map((l) => l.weight).reduce((a, b) => max(a, b) as unknown as F),
    0.52,
  )
    .sub(0.5)
    .toVar();
  const laid = layers.map((l) => {
    const colour = vec3(0).toVar();
    const rough = float(0.96).toVar();
    const slope = vec2(0).toVar();
    const height = float(0).toVar();
    const over = float(-1).toVar();
    If(l.weight.greaterThan(top), () => {
      const t = tap(l.scan, g);
      const h = clamp(luma(t.rgb as V3).div(l.scan.mean), 0.5, 1.5).toVar();
      let c = t.rgb as unknown as V3;
      if (g.near) {
        const near = g.near;
        const wide = float(1).toVar();
        If(near.greaterThan(0), () => {
          const b = tap(l.scan, turnedFooting(g, 0.8, 0.6, 31.7, 6), 0.31);
          wide.assign(
            mix(1, clamp(luma(b.rgb as V3).div(l.scan.mean), 0, 3), near),
          );
          const s = lookup(
            'normals',
            l.scan,
            g,
            float(1)
              .div(l.scan.size as F)
              .toVar() as unknown as F,
            1,
          )
            .xy.mul(2)
            .sub(1)
            .toVar();
          slope.assign(
            s
              .negate()
              .div(max(sqrt(max(float(1).sub(dot(s, s)), 0)), 0.35))
              .mul(near),
          );
        });
        c = c.mul(mix(1, clamp(wide, 0.45, 2), 0.55)) as unknown as V3;
        height.assign(
          wide
            .sub(1)
            .mul(l.relief ?? 0.5)
            .mul(smoothstep(top, top.add(0.15), l.weight))
            .mul(l.weight)
            .mul(4),
        );
      }
      colour.assign(l.colour ? l.colour(c.toVar() as unknown as V3) : c);
      rough.assign(t.a);
      over.assign(l.weight.add(l.lift ?? 0).add(h.sub(1).mul(HEIGHT)));
    });
    return { colour, rough, slope, height, over };
  });
  const high = laid
    .map((l) => l.over as unknown as F)
    .reduce((a, b) => max(a, b) as unknown as F)
    .sub(SEAM)
    .toVar();
  const shares = laid.map((l) =>
    l.over
      .greaterThan(-0.5)
      .select(max(l.over.sub(high), 0), 0)
      .toVar(),
  );
  const sum = max(
    shares.reduce((a, b) => a.add(b) as never),
    1e-4,
  ).toVar();
  for (const s of shares) s.divAssign(sum);
  const total = <T>(pick: (l: (typeof laid)[0]) => unknown): T =>
    laid
      .map((l, i) => (pick(l) as F).mul(shares[i]) as unknown as F)
      .reduce((a, b) => a.add(b) as unknown as F)
      .toVar() as unknown as T;
  return {
    colour: total<V3>((l) => l.colour),
    rough: total<F>((l) => l.rough),
    slope: total<V2>((l) => l.slope),
    height: laid
      .map((l) => l.height as unknown as F)
      .reduce((a, b) => a.add(b) as unknown as F)
      .toVar() as unknown as F,
    shares: shares as unknown as F[],
  };
}

/** A normal (view space) tilted by a height field given as its change over one pixel right and down the picture. */
export function tilt(normal: V3, dH: V2): V3 {
  const sx = normalize(dFdx(positionView).add(1e-9)).toVar();
  const sy = normalize(dFdy(positionView).add(1e-9)).toVar();
  const r1 = cross(sy, normal).toVar();
  const r2 = cross(normal, sx).toVar();
  const det = dot(sx, r1).toVar();
  return normalize(
    normal
      .mul(det.abs())
      .sub(sign(det).mul(r1.mul(dH.x).add(r2.mul(dH.y))))
      .add(normal.mul(1e-6)),
  ) as unknown as V3;
}

/** A tangent space normal map's value laid on a surface by its texture coordinates (view space). */
export function mapped(normal: V3, uv: V2, n: V3): V3 {
  const px = dFdx(positionView).toVar();
  const py = dFdy(positionView).toVar();
  const ux = dFdx(uv).toVar();
  const uy = dFdy(uv).toVar();
  const a = cross(py, normal).toVar();
  const b = cross(normal, px).toVar();
  const t = a.mul(ux.x).add(b.mul(uy.x)).toVar();
  const s = a.mul(ux.y).add(b.mul(uy.y)).toVar();
  const k = max(dot(t, t), dot(s, s)).toVar();
  const by = k
    .greaterThan(0)
    .select(float(1).div(sqrt(max(k, 1e-30))), 0)
    .toVar();
  return normalize(
    t
      .mul(by.mul(n.x))
      .add(s.mul(by.mul(n.y)))
      .add(normal.mul(n.z)),
  ) as unknown as V3;
}

/** What a ground material's builder gives back. */
export interface GroundLook {
  colour: V3;
  rough?: F;
  /** The relief: slope of the surface, height, and how much of it shows. */
  relief?: {
    slope: V2;
    height: F;
    amount: F;
    g: Footing;
    /** How much of the ground has real depth here (engine/gpu/earth.ts). */
    deep?: F;
    /** Leans the normal on top (world space: a hole's wall). */
    lean?: V3;
  };
  /** A finished normal (view space) instead of a relief. */
  normal?: V3;
  /** Share of the light that is lost to see-through (a layer laid over another surface). */
  alpha?: F;
  /** Share of the sky's and the sun's sheen kept. */
  sheen?: F;
  /** Share of the sky's soft light kept. */
  sky?: F;
}

/** Makes a standard material show a ground: `build` runs once, before the light. */
export function groundMaterial(
  node: NodeMaterial,
  build: (b: NodeBuilder) => GroundLook,
): void {
  const m = node as NodeMaterial & {
    roughnessNode: unknown;
    normalNode: unknown;
  };
  const normal = shared('vec3', 'groundNormal');
  const rough = shared('float', 'groundRough');
  const sheen = shared('float', 'groundSheen');
  const sky = shared('float', 'groundSky');
  let look: GroundLook;
  after(node, 'setupDiffuseColor', (b) => {
    look = build(b);
    const colour = look.colour.toVar();
    const { relief } = look;
    if (relief) {
      const flat = normalize(normalViewGeometry).toVar() as unknown as V3;
      const { dx, dy } = relief.g;
      const h = relief.height.toVar();
      const steps = vec2(dFdx(h), dFdy(h)).add(
        vec2(dot(relief.slope, dx), dot(relief.slope, dy)),
      );
      // (none on a face so edge-on that a pixel spans its triangles: slopes a pixel are noise there, rows of stitches)
      const seen = float(1).sub(
        smoothstep(0.05, 0.16, max(length(dx), length(dy))),
      );
      normal.assign(
        tilt(flat, steps.mul(relief.amount).mul(seen) as unknown as V2),
      );
      if (relief.lean)
        normal.assign(
          normalize(normal.add(cameraViewMatrix.mul(vec4(relief.lean, 0)).xyz)),
        );
      // (a tilted facet gets less of the light from above: the colour makes it up, or relief reads as a dark band)
      colour.divAssign(
        max(dot(normal, flat), relief.deep ? mix(0.6, 0.9, relief.deep) : 0.6),
      );
      m.normalNode = normal;
      // (`wsLampRelief`)
      lampHooks.set(b.material!, {
        light: (toLamp) => {
          const f = dot(flat, toLamp).toVar();
          const by = dot(normal, toLamp).sub(f).toVar();
          const lit = f
            .add(sqrt(f.mul(f).add(LAMP_EDGE * LAMP_EDGE)))
            .mul(0.5)
            .toVar();
          const off = by.div(lit.mul(LAMP_RELIEF)).toVar();
          return lit.add(by.div(sqrt(off.mul(off).add(1)))) as unknown as F;
        },
      });
    }
    if (look.normal) {
      normal.assign(look.normal);
      m.normalNode = normal;
    }
    if (look.alpha) diffuseColor.a.mulAssign(look.alpha);
    if (look.rough) {
      rough.assign(look.rough);
      m.roughnessNode = rough;
    }
    if (look.sheen) sheen.assign(look.sheen);
    if (look.sky) sky.assign(look.sky);
    diffuseColor.rgb.mulAssign(colour);
  });
  const end = lightEnd.get(node) ?? [];
  end.push((light) => {
    const scale = (to: V3, by: F) => (to as Assignable<V3>).mulAssign(by);
    if (look.sheen) {
      scale(light.directSpecular, sheen);
      scale(light.indirectSpecular, sheen);
    }
    if (look.sky) scale(light.indirectDiffuse, sky);
  });
  lightEnd.set(node, end);
}
