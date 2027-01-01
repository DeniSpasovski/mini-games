import {
  Box2,
  Color,
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  Vector2,
  Vector3,
  Vector4,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { Node } from 'three/webgpu';
import {
  abs,
  Break,
  clamp,
  dot,
  exp,
  float,
  floor,
  Fn,
  If,
  int,
  ivec2,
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
  cameraPosition,
  smoothstep,
  texture,
  uint,
  uniformArray,
  uvec2,
  uvec3,
  uvec4,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  SIZE_STEPS,
  TINT_STEPS,
  WIDE_TEXEL,
  WIDE_WINDOW,
} from '../../world/gpu-grass-field';
import { PATCH, VALUE } from '../../world/meadow-patches';
import {
  CELLS,
  GRASS_SHEET,
  PLANT_SHEETS,
  cardColor,
  cellRect,
  plantSheet,
  plantSheetsReady,
} from '../grass';
import type { Footing } from './ground';
import { mapOf, uniformOf, type F, type V2, type V3, type V4 } from './world';

/**
 * Grass past the blades (turf.ts, blades.ts), to a kilometre, without geometry: the ground's own shader follows the
 * view ray back from where it met the ground, through the layer the grass stands in, and draws the first plants it
 * passes: the same sheets, sizes, tints and cover as the cards. Where a plant is no taller than a pixel only their mean
 * is left: how much of the ground grass hides at that angle, and its colour.
 */

type U = Node<'uint'>;
type U2 = Node<'uvec2'>;

/** Added to a cell's number: hashes take whole numbers from 0. */
export const ORIGIN = 1048576;

/** A hash of a cell and a number, 0..1. */
export const rand = Fn(([p, s]: [U2, U]) => {
  const h = p.x
    .mul(uint(1597334677))
    .bitXor(p.y.mul(uint(3812015801)))
    .bitXor(s.mul(uint(2654435761)))
    .toVar();
  h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(2246822519)));
  h.assign(h.bitXor(h.shiftRight(uint(13))).mul(uint(3266489917)));
  h.assign(h.bitXor(h.shiftRight(uint(16))));
  return float(h.shiftRight(uint(8))).div(16777216);
}) as unknown as (p: U2, s: U) => F;

/** Value noise in -1..1, lattice 1. */
export const noise = Fn(([p]: [V2]) => {
  const i = floor(p).toVar();
  const f = p.sub(i).toVar();
  f.assign(f.mul(f).mul(f.mul(-2).add(3)));
  const c = uvec2(ivec2(i).add(int(ORIGIN))).toVar() as unknown as U2;
  const at = (x: number, y: number) =>
    rand(c.add(uvec2(x, y)) as unknown as U2, uint(31));
  return mix(mix(at(0, 0), at(1, 0), f.x), mix(at(0, 1), at(1, 1), f.x), f.y)
    .mul(2)
    .sub(1);
}) as unknown as (p: V2) => F;

/** Plants per sheet the ground's grass picks from. */
const TUFTS = 4;
/**
 * One buffer for the grass's tables (a shader stage reads 12 at most): the lattice orders of the meadow patches' two
 * noises (x of the drifts, y of the brightness), then the cells of the dry and the green plants (`sward`).
 */
const tableList = Array.from({ length: 256 + TUFTS * 2 }, (_, i) =>
  i < 256 ? new Vector4(PATCH.perm[i], VALUE.perm[i], 0, 0) : new Vector4(),
);
const tables = uniformArray(tableList, 'vec4').setGroup(renderGroup);
/** `Noise2D.noise2` (shared/noise.ts) of the meadow patches: the same field, so the same drifts as without a GPU. */
const fieldNoise = (which: 'x' | 'y') =>
  Fn(([p]: [V2]) => {
    const F2 = 0.5 * (Math.sqrt(3) - 1);
    const G2 = (3 - Math.sqrt(3)) / 6;
    const cell = floor(p.add(p.x.add(p.y).mul(F2))).toVar();
    const d0 = p.sub(cell.sub(cell.x.add(cell.y).mul(G2))).toVar();
    const step = d0.x.greaterThan(d0.y).select(vec2(1, 0), vec2(0, 1)).toVar();
    const order = (i: F) =>
      (tables.element(int(i).bitAnd(int(255))) as unknown as V4)[which];
    const corner = (c: V2, d: V2) => {
      const g = order(c.x.add(order(c.y as F)) as unknown as F)
        .mod(12)
        .toVar();
      // The twelve directions: (±1, ±1), (±1, 0) twice, (0, ±1) twice.
      const a = g.mod(2).mul(-2).add(1);
      const b = floor(g.div(2)).mod(2).mul(-2).add(1);
      const dir = g
        .lessThan(4)
        .select(vec2(a, b), g.lessThan(8).select(vec2(a, 0), vec2(0, a)));
      const t = max(float(0.5).sub(dot(d, d)), 0).toVar();
      return t.mul(t).mul(t).mul(t).mul(dot(dir, d));
    };
    const as2 = (n: unknown) => n as V2;
    return corner(as2(cell), as2(d0))
      .add(corner(as2(cell.add(step)), as2(d0.sub(step).add(G2))))
      .add(corner(as2(cell.add(1)), as2(d0.sub(1 - 2 * G2))))
      .mul(70);
  }) as unknown as (p: V2) => F;
const drifts = fieldNoise('x');
const brightness = fieldNoise('y');

/** Meadow patches (world/meadow-patches.ts), -1..1: dry drifts above 0, lush ones below. */
export const patchAt = (p: V2): F =>
  drifts(p.div(26) as unknown as V2)
    .mul(0.65)
    .add(
      drifts(p.div(9).add(vec2(41.3, -17.9)) as unknown as V2).mul(0.35),
    ) as unknown as F;
/** How far straw and green grass follow the patches (`patches` of assets/catalog.ts). */
const FOLLOW = { dry: 0.8, green: 0.65 };
/** The colour of the grass in a patch: yellower drifts, deeper green lush spots, and a slow change of brightness. */
export const toneAt = (p: V2, patch: F, straw: F): V3 =>
  vec3(1)
    .add(
      vec3(0.32, 0.1, -0.32)
        .mul(smoothstep(0.08, 0.5, patch))
        .add(vec3(-0.24, -0.07, -0.3).mul(smoothstep(-0.08, -0.5, patch)))
        .mul(mix(float(FOLLOW.green), float(FOLLOW.dry), straw)),
    )
    .mul(
      brightness(p.div(14) as unknown as V2)
        .mul(0.1)
        .add(1),
    ) as unknown as V3;

/** Heights of straw, knee-high seeding straw and green grass (m), before their own size (assets/builders/vegetation.ts). */
export const TALL = { dry: 0.6, tall: 0.92, green: 0.48 };
type Sort = keyof typeof TALL;

/** The looks at `p` (`packLooks`: a window of texels round the camera): tint and size of each sort where it grows. */
export function looksAt(
  map: { load(at: unknown): V4 },
  p: V2,
  texel: number,
  window: number,
): Record<Sort, V4> {
  const g = p.div(texel).sub(0.5).toVar();
  const i = ivec2(floor(g)).toVar();
  const f = g.sub(floor(g)).toVar();
  const out = {
    green: vec4(0).toVar(),
    dry: vec4(0).toVar(),
    tall: vec4(0).toVar(),
  };
  const sizes = {
    green: float(0).toVar(),
    dry: float(0).toVar(),
    tall: float(0).toVar(),
  };
  const sorts = ['green', 'dry', 'tall'] as const;
  for (const [x, z] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ]) {
    const at = i
      .add(ivec2(x, z))
      .add(int(window * 4096))
      .mod(int(window));
    const c = uvec4(map.load(at)).toVar();
    const three = (v: unknown) =>
      vec3(
        uvec3(
          (v as U).bitAnd(uint(255)),
          (v as U).shiftRight(uint(8)).bitAnd(uint(255)),
          (v as U).shiftRight(uint(16)),
        ),
      );
    const size = three(c.w).div(SIZE_STEPS).toVar();
    const near = (x ? f.x : float(1).sub(f.x)).mul(z ? f.y : float(1).sub(f.y));
    sorts.forEach((k, n) => {
      const own = [size.x, size.y, size.z][n];
      // (what does not grow at a texel says nothing of how it looks: the others share its weight)
      const w = near.add(1e-3).mul(own.greaterThan(0).select(1, 0)).toVar();
      out[k].addAssign(
        vec4(three([c.x, c.y, c.z][n]).div(TINT_STEPS).mul(w), w),
      );
      sizes[k].addAssign(own.mul(w));
    });
  }
  return Object.fromEntries(
    sorts.map((k) => {
      const w = max(out[k].w, 1e-6);
      return [k, vec4(out[k].xyz.div(w), sizes[k].div(w)).toVar()];
    }),
  ) as unknown as Record<Sort, V4>;
}

/** Set by the grass (engine/gpu/grass.ts) for the stage; read by the terrain. */
export const swardUniforms = {
  /** Tall straw, plants and straw per m², metres inside a crop, `WIDE_TEXEL` apart, round the camera. */
  cover: { value: null as Texture | null },
  /** Takes over from the blades between x and y (m from the camera), ends between z and w. */
  range: { value: new Vector4(1e9, 1e9, 1e9, 1e9) },
  /** Tint and size of each sort (`looksAt`), as far apart. */
  looks: { value: null as Texture | null },
  /** x: how many plants stand in a cell for one per m². */
  density: { value: new Vector4(1, 0, 0, 0) },
};
/** What a shader is made for: plants followed through a cell grid, 0 = their mean only (weak devices). */
export const swardLook = { steps: 0, on: false, spring: false, crop: false };

/** Side of a cell (m): one plant each, on two grids turned against each other. */
const CELL = 2.1;
const WIDE = 1.75;
/** Share of a card its blades cover. */
const FILL = 0.5;

type Kind = 'dry' | 'green' | 'spring';
const sheetOf = (kind: Kind) => {
  const id = GRASS_SHEET[kind];
  const c = new Color(...cardColor(id));
  return {
    tint: vec3(c.r, c.g, c.b),
    rects: (kind === 'dry' ? CELLS.dryTufts : CELLS.tufts).map(
      (i) => new Vector4(...cellRect(id, i)),
    ),
  };
};

/** The layers of `sheetPair`. */
const DRY = 0;
const GREEN = 1;
const { w: SHEET_W, h: SHEET_H, cols: SHEET_COLS } = PLANT_SHEETS['grass-dry'];
/** Texels across a cell of a grass sheet (all three are the same size). */
const TEXELS = SHEET_W / SHEET_COLS;
const pairs = new Map<Kind, DataArrayTexture>();
/**
 * The sheets of the dry and the green plants as one texture: the ground's shader reads 16 at night, and some graphics
 * cards offer no more. Empty until `laySheets`.
 */
export function sheetPair(green: Kind): DataArrayTexture {
  let t = pairs.get(green);
  if (!t) {
    const data = new Uint8Array(SHEET_W * SHEET_H * 4 * 2);
    t = new DataArrayTexture(data, SHEET_W, SHEET_H, 2);
    t.colorSpace = SRGBColorSpace;
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    // (room for the levels, never made: a copy into level 0 would make them anew, over the sheets' own)
    t.mipmapsAutoUpdate = false;
    t.name = `plants:dry+${green}`;
    t.needsUpdate = true;
    pairs.set(green, t);
  }
  return t;
}

/** Copies both sheets into their pair, every level as it is, once they have decoded (before `plantSheetsReady` ends). */
export async function laySheets(
  renderer: WebGLRenderer,
  spring: boolean,
): Promise<void> {
  const green = spring ? 'spring' : 'green';
  if (pairs.has(green)) return;
  const pair = sheetPair(green);
  const sheets = [plantSheet(GRASS_SHEET.dry), plantSheet(GRASS_SHEET[green])];
  await plantSheetsReady([]);
  sheets.forEach((sheet, layer) =>
    sheet.mipmaps!.forEach((m, level) => {
      const { width, height } = m as { width: number; height: number };
      renderer.copyTextureToTexture(
        sheet,
        pair,
        new Box2(new Vector2(), new Vector2(width, height)),
        new Vector3(0, 0, layer),
        level,
        level,
      );
    }),
  );
  // (only the size of it was needed)
  (pair.image as { data: Uint8Array | null }).data = null;
}

/** The grass on the ground at `p`, `away` m from the camera: its colour, and in a how much of the ground it hides. */
export function sward(p: V2, g: Footing, away: F): V4 {
  const u = swardUniforms;
  const range = uniformOf(u.range, 'vec4');
  const kinds = {
    dry: sheetOf('dry'),
    green: sheetOf(swardLook.spring ? 'spring' : 'green'),
  };
  [kinds.dry, kinds.green].forEach(({ rects }, k) => {
    for (let i = 0; i < TUFTS; i++)
      tableList[256 + k * TUFTS + i].copy(rects[i % rects.length]);
  });
  const sheets = texture(
    sheetPair(swardLook.spring ? 'spring' : 'green') as unknown as Texture,
  );
  const sheetAt = (at: V2, layer: unknown, level: unknown) =>
    sheets
      .sample(at)
      .depth(layer as never)
      .level(level as never) as unknown as V4;
  const density = uniformOf(u.density, 'vec4').x;
  const cover = mapOf(u.cover) as unknown as {
    sample(p: unknown): { level(n: unknown): V4 };
  };

  return Fn(() => {
    const out = vec4(0).toVar();
    const shown = smoothstep(range.x, range.y, away)
      .mul(float(1).sub(smoothstep(range.z, range.w, away)))
      .toVar();
    If(shown.greaterThan(0), () => {
      const c = cover
        .sample(p.div(WIDE_TEXEL * WIDE_WINDOW))
        .level(float(0))
        .toVar();
      const share = min(1, c.y.mul(density)).toVar();
      If(share.greaterThan(0.01), () => {
        const patch = patchAt(p).toVar() as unknown as F;
        const looks = looksAt(
          mapOf(u.looks) as never,
          p,
          WIDE_TEXEL,
          WIDE_WINDOW,
        );
        /** Share of the tall seeding kind in the straw. */
        const tallest = clamp(c.x.div(max(c.z, 1e-5)), 0, 1).toVar();
        // (in a lush spot the tall kind has green leaves under it)
        const straw = clamp(c.z.div(max(c.y, 1e-5)), 0, 1)
          .mul(
            float(1).sub(tallest.mul(smoothstep(0.3, -0.45, patch)).mul(0.3)),
          )
          .toVar();
        const tone = toneAt(p, patch, straw as unknown as F).toVar();
        const average = <T>(of: (k: Sort) => T) =>
          mix(
            of('green') as F,
            mix(of('dry') as F, of('tall') as F, tallest),
            straw,
          ) as unknown as T;
        const mean = average((k) => looks[k].w.mul(TALL[k] * 1.1) as F).toVar();

        // The ray over the slope it meets: how far it falls towards the ground for a level metre.
        const v = normalize(positionWorld.sub(cameraPosition)).toVar();
        const n = normalize(normalWorldGeometry).toVar();
        const up = max(n.y, 0.2).toVar();
        const steep = max(dot(v, n).negate(), 1e-3)
          .div(max(length(v.xz), 1e-2).mul(up))
          .toVar();
        const dir = normalize(v.xz.add(vec2(1e-6, 0))).toVar();
        // How the ground rises across the view: a plant to the side has its foot that much higher or lower.
        const tilt = n.x
          .mul(dir.y)
          .sub(n.z.mul(dir.x))
          .div(up)
          .negate()
          .toVar();
        // A pixel's width on a card (m).
        const pixel = max(
          min(length(g.dx), length(g.dy)),
          away.mul(2e-4),
        ).toVar();

        // --- the mean ---------------------------------------------------------------------
        const wide = average((k) => looks[k].w as F).mul(WIDE * FILL * 2);
        const hidden = float(1)
          .sub(
            exp(
              share
                .mul(wide)
                .mul(mean)
                .div(steep.mul(CELL * CELL))
                .negate(),
            ),
          )
          .toVar();
        const whole = (k: 'dry' | 'green') =>
          sheetAt(
            vec2(0.5) as unknown as V2,
            int(k === 'dry' ? DRY : GREEN),
            float(20),
          ).xyz.mul(kinds[k].tint) as unknown as V3;
        const flat = mix(whole('green'), whole('dry'), straw)
          .mul(average((k) => looks[k].xyz as unknown as V3))
          .mul(tone)
          .mul(0.92)
          .toVar();
        const seen = vec4(flat, hidden).toVar();

        // --- the plants -------------------------------------------------------------------
        const { steps } = swardLook;
        const fine = float(1)
          .sub(smoothstep(0.16, 0.34, pixel))
          .toVar();
        if (steps)
          If(fine.greaterThan(0), () => {
            const got = vec4(0).toVar();
            // Tallest plant; the ray is followed this far back at most (a flatter one is taken for that steep).
            const top = mean.mul(1.45).toVar();
            const reach = CELL * (steps - 1) * 0.8;
            const slope = max(steep, top.div(reach)).toVar();
            const back = min(
              top.add(abs(tilt).mul(WIDE * 0.67)).div(slope),
              reach,
            ).toVar();
            for (const [cs, sn, move, seed] of [
              [0.94, 0.342, 0, 40],
              [0.5, -0.866, 713.3, 60],
            ]) {
              const turn = (q: V2) =>
                vec2(
                  q.x.mul(cs).add(q.y.mul(sn)),
                  q.y.mul(cs).sub(q.x.mul(sn)),
                );
              const o = turn(p).add(move).toVar();
              const d = turn(dir as unknown as V2).toVar();
              const from = o.sub(d.mul(back)).div(CELL).toVar();
              const cell = floor(from).toVar();
              const ahead = vec2(
                d.x.greaterThan(0).select(float(1), float(-1)),
                d.y.greaterThan(0).select(float(1), float(-1)),
              ).toVar();
              const each = vec2(1)
                .div(max(abs(d), vec2(1e-4)))
                .toVar();
              const next = cell
                .add(max(ahead, vec2(0)))
                .sub(from)
                .mul(ahead)
                .mul(each)
                .toVar();
              Loop(steps, () => {
                const id = uvec2(
                  ivec2(cell).add(int(ORIGIN)),
                ).toVar() as unknown as U2;
                const r = (s: number) => rand(id, uint(seed + s));
                If(r(1).lessThan(share), () => {
                  const dry = r(2).lessThan(straw).toVar();
                  const tuft = r(3).mul(0.66).add(0.67).toVar();
                  const own = dry
                    .select(
                      r(8)
                        .lessThan(tallest)
                        .select(
                          vec4(looks.tall.xyz, looks.tall.w.mul(TALL.tall)),
                          vec4(looks.dry.xyz, looks.dry.w.mul(TALL.dry)),
                        ),
                      vec4(looks.green.xyz, looks.green.w.mul(TALL.green)),
                    )
                    .toVar();
                  const high = own.w.mul(tuft).mul(1.1);
                  const rel = cell
                    .add(0.5)
                    .add(vec2(r(4), r(5)).sub(0.5).mul(0.6))
                    .mul(CELL)
                    .sub(o)
                    .toVar();
                  const side = rel.x.mul(d.y).sub(rel.y.mul(d.x)).toVar();
                  const y = dot(rel, d)
                    .negate()
                    .mul(slope)
                    .sub(side.mul(tilt))
                    .div(high)
                    .toVar();
                  const x = side.div(tuft.mul(WIDE)).add(0.5).toVar();
                  If(
                    y
                      .greaterThan(0)
                      .and(y.lessThan(1))
                      .and(x.greaterThan(0))
                      .and(x.lessThan(1)),
                    () => {
                      const rect = tables.element(
                        int(floor(r(6).mul(3.999))).add(
                          dry.select(int(256), int(256 + TUFTS)),
                        ),
                      ) as unknown as V4;
                      const at = mix(rect.xy, rect.zw, vec2(x, y)).toVar();
                      const level = max(
                        0,
                        log2(pixel.mul(TEXELS / WIDE)).sub(0.4),
                      );
                      const t = sheetAt(
                        at as unknown as V2,
                        dry.select(int(DRY), int(GREEN)),
                        level,
                      ).toVar();
                      const tint = dry.select(kinds.dry.tint, kinds.green.tint);
                      const s = vec4(t.xyz.mul(tint).mul(own.xyz), t.w).toVar();
                      const a = smoothstep(0.15, 0.5, s.w).mul(
                        float(1).sub(got.w),
                      );
                      got.addAssign(
                        vec4(
                          s.xyz
                            .mul(tone)
                            .mul(r(7).mul(0.32).add(0.84))
                            .mul(min(1, y.div(0.6)).mul(0.3).add(0.7)),
                          1,
                        ).mul(a),
                      );
                    },
                  );
                });
                If(got.w.greaterThan(0.95), () => {
                  Break();
                });
                If(next.x.lessThan(next.y), () => {
                  cell.x.addAssign(ahead.x);
                  next.x.addAssign(each.x);
                }).Else(() => {
                  cell.y.addAssign(ahead.y);
                  next.y.addAssign(each.y);
                });
              });
            }
            seen.assign(
              mix(seen, vec4(got.xyz.div(max(got.w, 1e-4)), got.w), fine),
            );
          });
        out.assign(vec4(seen.xyz, seen.w.mul(shown)));
      });
    });
    return out;
  })() as unknown as V4;
}
