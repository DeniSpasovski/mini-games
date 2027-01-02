import {
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  RedFormat,
  RepeatWrapping,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from 'three';
import {
  Storage3DTexture,
  StorageTexture,
  type ComputeNode,
  type WebGPURenderer,
} from 'three/webgpu';
import {
  Break,
  cameraPosition,
  clamp,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  If,
  instanceIndex,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  pow,
  renderGroup,
  Return,
  smoothstep,
  sqrt,
  texture,
  texture3D,
  textureStore,
  uint,
  uniform,
  uvec2,
  uvec3,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { CLOUD_MAP as MAP, cloudRanks } from '../cloud-map';
import { worldUniforms } from '../world-shading';
import { ws, type F, type V2, type V3, type V4 } from './world';

/**
 * Cumulus clouds with a body (WebGPU, High; `?clouds=0` the flat ones): a layer of heaped clouds over the land, worked
 * out into a picture of the whole sky a strip a frame and faded in once it is whole. The sky dome looks the picture up
 * where each cloud stands by now: they drift with their shadows (`wsWind`), and the car drives along under them.
 *
 * The picture holds light, not colour (R the sun's share, G the sky's, B the height in the cloud, A how much it hides),
 * so the dome lights it with the hour's own sun and sky.
 */

/** Side of the picture of the sky (texels): a disc, the horizon its rim. */
const SIZE = 2048;
/** Frames a new picture is drawn over, and frames it then fades in over. */
const STRIPS = 8;
const FADE = 16;
/** How far under the clouds the car gets before the next picture (m): less shows no difference. */
const MOVED = 5;
/** Thickness of the layer (m); its base is as high over the camera as the clouds' shadows are cast from (`wsCloud.w`). */
const DEEP = 900;
/** The land the map of where the clouds stand (`cloudRanks`) covers before it repeats (m). */
const LAND = 15000;
/** Side of the billow noise (texels). */
const NOISE = 64;
/** Past this far the haze has the clouds (m). */
const FAR = 45000;
/** How the disc gives its room out: below 1 = more to the clouds low over the land, where a driver looks. */
const SPREAD = 0.7;

/** Where on the way to the sun the shade is looked up (m), and how much of the way each stands for. */
const SUN_STEPS = [
  [30, 30],
  [70, 40],
  [125, 55],
  [200, 75],
  [300, 100],
  [440, 140],
  [640, 200],
] as const;

/** What a page may turn by hand (`__clouds`, dev). */
export const cloudLook = {
  /** Size of a billow's tile (m), and of the small ones'. */
  billow: 1800,
  fine: 430,
  /** How far billows eat into a cloud, at its base and its top. */
  eatLow: 1.25,
  eatHigh: 1.2,
  /** How quickly a cloud's edge turns solid. */
  edge: 5,
  /** How much the base draws in at its rim, and up to where (share of the layer's height). */
  round: 0.18,
  base: 0.13,
  /** How much softer a cloud's edge is for shade, each 100 m on (hard: straight shadow edges). */
  soft: 1,
  /** Light lost a metre in a cloud's heart. */
  thick: 0.05,
  /** How much further in from its rim a cloud is as deep as the layer (share of the land; less when few clouds stand). */
  swell: 0.6,
  /** Strength of the sun's and the sky's light in a cloud. */
  sun: 0.18,
  sky: 0.95,
  /** The sky's share of the light under a cloud. */
  under: 0.5,
  /** Distance over which a cloud fades into the haze (m). */
  haze: 10000,
};

/** `cloudRanks` in half floats: they take ~0.1 s, so once a page. */
let ranks: Uint16Array<ArrayBuffer> | null = null;

/** `cloudRanks` as a picture. */
function cloudMap(): DataTexture {
  ranks ??= Uint16Array.from(cloudRanks(), (r) => DataUtils.toHalfFloat(r));
  const t = new DataTexture(ranks, MAP, MAP, RedFormat, HalfFloatType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

const hash3 = Fn(([c]: [V3]) => {
  const p = fract(c.mul(vec3(0.1031, 0.103, 0.0973))).toVar();
  p.addAssign(dot(p, p.yxz.add(33.33)));
  return fract(p.xxy.add(p.yxx).mul(p.zyx));
}).setLayout({
  name: 'cloudHash',
  type: 'vec3',
  inputs: [{ name: 'c', type: 'vec3' }],
});

/** 1 at a cell's middle, 0 between cells: round heaps in `n` cells a tile. */
const puffs = (p: V3, n: number): F => {
  const at = p.mul(n).toVar();
  const cell = floor(at).toVar();
  const best = float(9).toVar();
  Loop(27, ({ i }) => {
    const k = uint(i).toVar();
    const o = vec3(
      float(k.mod(uint(3))).sub(1),
      float(k.div(uint(3)).mod(uint(3))).sub(1),
      float(k.div(uint(9))).sub(1),
    );
    const c = cell.add(o).toVar();
    const wrapped = c.sub(floor(c.div(n)).mul(n)).add(n * 7.31);
    const d = c
      .add(hash3(wrapped as unknown as V3) as unknown as V3)
      .sub(at)
      .toVar();
    best.assign(min(best, dot(d, d)));
  });
  return clamp(float(1).sub(sqrt(best)), 0, 1) as unknown as F;
};

/** Direction on the sky to its place in the picture (-1..1 over the disc), and back. */
const discOf = (d: V3): V2 =>
  normalize(d.xz.add(1e-7)).mul(
    pow(clamp(float(1).sub(d.y), 0, 1), SPREAD),
  ) as unknown as V2;

export class SkyClouds {
  private readonly noise: Storage3DTexture;
  private readonly map = cloudMap();
  private readonly pictures: StorageTexture[];
  private readonly draws: ComputeNode[];
  private readonly noisePass: ComputeNode;
  private readonly u = {
    /** The strip being drawn (first row). */
    row: uniform(0, 'uint'),
    /** Where over the land, among the clouds, the picture now drawn is seen from. */
    from: uniform(new Vector2()),
    /** x, y: picture 0's place; z, w: picture 1's. */
    places: uniform(new Vector4()).setGroup(renderGroup),
    /** How much of picture 1 shows. */
    mix: uniform(0).setGroup(renderGroup),
    sun: uniform(new Vector3(0, 1, 0)),
    cover: uniform(0.4),
    look: Object.fromEntries(
      Object.entries(cloudLook).map(([k, v]) => [
        k,
        uniform(v).setGroup(renderGroup),
      ]),
    ) as unknown as Record<keyof typeof cloudLook, F & { value: number }>,
  };
  /** The picture being drawn, its next strip (`STRIPS` = whole), and how far it has faded in. */
  private back = 1;
  private strip = STRIPS;
  private shown = 1;
  private readonly origin = new Vector2(Infinity, 0);
  private readonly lastSun = new Vector3();
  private lastLook = '';
  private ready = false;
  cover = 0.4;

  constructor() {
    const noise = new Storage3DTexture(NOISE, NOISE, NOISE);
    noise.wrapS = noise.wrapT = noise.wrapR = RepeatWrapping;
    noise.generateMipmaps = false;
    this.noise = noise;
    this.noisePass = Fn(() => {
      const i = instanceIndex;
      const at = uvec3(
        i.mod(uint(NOISE)),
        i.div(uint(NOISE)).mod(uint(NOISE)),
        i.div(uint(NOISE * NOISE)),
      );
      const p = vec3(at).add(0.5).div(NOISE).toVar() as unknown as V3;
      const [a, b, c, d] = [3, 6, 12, 24].map((n) => puffs(p, n).toVar());
      textureStore(
        noise,
        at,
        vec4(
          a.mul(0.62).add(b.mul(0.26)).add(c.mul(0.12)),
          b.mul(0.62).add(c.mul(0.26)).add(d.mul(0.12)),
          c.mul(0.7).add(d.mul(0.3)),
          1,
        ),
      ).toWriteOnly();
    })().compute(NOISE ** 3) as unknown as ComputeNode;
    this.pictures = [0, 1].map(() => {
      const t = new StorageTexture(SIZE, SIZE);
      t.type = HalfFloatType;
      t.generateMipmaps = false;
      (t as unknown as { mipmapsAutoUpdate: boolean }).mipmapsAutoUpdate =
        false;
      return t;
    });
    this.draws = this.pictures.map((t) => this.picture(t));
    if (import.meta.env.DEV)
      (globalThis as { __clouds?: unknown }).__clouds = cloudLook;
  }

  /**
   * How solid the cloud is at `p` (x, z over the land among the clouds, y 0..1 up through the layer); `fine` = with its
   * small billows, `blur` 1 = its own edge, less = softer.
   */
  private solid(p: V3, heap: F, fine: F | null, blur?: F): F {
    const k = this.u.look;
    // A flat base, a domed top: what of the heap is left at this height.
    const up = p.y;
    const low = clamp(float(1).sub(up.div(k.base)), 0, 1).toVar();
    const body = heap
      .sub(up.mul(up).mul(0.75).add(up.mul(0.25)))
      .sub(low.mul(low).mul(k.round))
      .toVar();
    const m = vec3(p.x, up.mul(DEEP), p.z).toVar();
    const big = (
      texture3D(this.noise, m.div(k.billow) as never).level(
        0 as never,
      ) as unknown as V4
    ).r.toVar();
    const eat = mix(k.eatLow, k.eatHigh, smoothstep(0, 0.35, up)).toVar();
    const d = body.sub(float(0.62).sub(big).mul(eat)).toVar();
    if (fine)
      If(d.greaterThan(-0.15).and(d.lessThan(0.5)), () => {
        const small = (
          texture3D(
            this.noise,
            m.add(vec3(31, 17, 53)).div(k.fine) as never,
          ).level(0 as never) as unknown as V4
        ).g;
        d.subAssign(float(0.5).sub(small).mul(eat).mul(0.45).mul(fine));
      });
    const deep = blur
      ? d.mul(k.edge).mul(blur).add(float(1).sub(blur).mul(0.35))
      : d.mul(k.edge);
    return clamp(deep, 0, 1).mul(smoothstep(0, 0.05, up)) as unknown as F;
  }

  /** Draws one strip of the picture `t`. */
  private picture(t: StorageTexture): ComputeNode {
    const { u } = this;
    const k = u.look;
    const rows = SIZE / STRIPS;
    return Fn(() => {
      const at = uvec2(
        instanceIndex.mod(uint(SIZE)),
        instanceIndex.div(uint(SIZE)).add(u.row),
      ).toVar();
      const disc = vec2(at)
        .add(0.5)
        .mul(2 / SIZE)
        .sub(1)
        .toVar();
      const r = length(disc).toVar();
      If(r.greaterThan(1.003).or(u.cover.lessThan(0.005)), () => {
        textureStore(t, at, vec4(0)).toWriteOnly();
        Return();
      });
      const y = max(float(1).sub(pow(r, 1 / SPREAD)), 1e-3).toVar();
      const flat = disc
        .div(max(r, 1e-5))
        .mul(sqrt(max(float(1).sub(y.mul(y)), 0)))
        .toVar();
      const dir = vec3(flat.x, y, flat.y).toVar();
      const start = ws.cloud.w.div(y).toVar();
      const sunlit = float(0).toVar();
      const skylit = float(0).toVar();
      const height = float(0).toVar();
      const left = float(1).toVar();
      If(start.lessThan(FAR), () => {
        const deep = float(DEEP).div(y).toVar();
        // (a slant ray takes more steps; near a cloud they are short)
        const steps = mix(
          20,
          72,
          pow(float(1).sub(y), 3),
        ).toVar() as unknown as F;
        const dt = deep.div(steps).toVar();
        // Each texel starts at its own part of a step, or the steps show as bands.
        const spin = fract(
          fract(dot(vec2(at), vec2(0.06711056, 0.00583715))).mul(52.9829189),
        );
        const end = start.add(deep).toVar();
        const s = start.add(dt.mul(spin).mul(0.4)).toVar();
        /** The step just taken, and whether it ended in a cloud. */
        const last = float(0).toVar();
        const inside = float(0).toVar();
        const c = dot(dir, u.sun).toVar();
        const lobe = (g: number) =>
          float(1 - g * g).div(pow(c.mul(-2 * g).add(1 + g * g), 1.5));
        // (1 = as much as all round)
        const phase = (wide: number) =>
          mix(lobe(-0.25 * wide), min(lobe(0.72 * wide), 6), 0.45).toVar();
        const [p0, p1, p2] = [1, 0.5, 0.2].map(phase);
        // Small billows past a few km are finer than the picture.
        const fine = float(1)
          .sub(smoothstep(5000, 16000, start))
          .toVar();
        Loop(150, () => {
          If(s.greaterThan(end).or(left.lessThan(0.01)), () => {
            Break();
          });
          const up = dir.y
            .mul(s)
            .sub(ws.cloud.w)
            .div(DEEP)
            .toVar() as unknown as F;
          const xz = u.from.add(dir.xz.mul(s)).toVar() as unknown as V2;
          const heap = this.heap(xz).toVar() as unknown as F;
          const go = dt.toVar();
          If(heap.add(0.4).greaterThan(up.mul(up)), () => {
            go.mulAssign(0.4);
            const p = vec3(xz.x, up, xz.y) as unknown as V3;
            const d = this.solid(p, heap, fine as unknown as F).toVar();
            If(d.lessThanEqual(0.001), () => {
              inside.assign(0);
            })
              .ElseIf(inside.equal(0), () => {
                // Just in: back to where the cloud begins, or each texel's own start shows as stripes on its side.
                const out = s.sub(last).toVar();
                Loop(4, () => {
                  const mid = s.add(out).mul(0.5).toVar();
                  const h = dir.y.mul(mid).sub(ws.cloud.w).div(DEEP).toVar();
                  const o = u.from.add(dir.xz.mul(mid)).toVar();
                  const there = this.solid(
                    vec3(o.x, h, o.y) as unknown as V3,
                    this.heap(o as unknown as V2),
                    fine as unknown as F,
                  );
                  If(there.greaterThan(0.001), () => {
                    s.assign(mid);
                  }).Else(() => {
                    out.assign(mid);
                  });
                });
                inside.assign(1);
                go.assign(0);
              })
              .Else(() => {
                // What stands between here and the sun.
                const shade = float(0).toVar();
                for (const [far, long] of SUN_STEPS) {
                  const q = vec3(
                    xz.x.add(u.sun.x.mul(far)),
                    up.add(u.sun.y.mul(far / DEEP)),
                    xz.y.add(u.sun.z.mul(far)),
                  ).toVar() as unknown as V3;
                  const h = this.heap(vec2(q.x, q.z) as unknown as V2).toVar();
                  If(
                    h.add(0.4).greaterThan(q.y.mul(q.y)).and(q.y.lessThan(1)),
                    () => {
                      shade.addAssign(
                        this.solid(
                          q,
                          h as unknown as F,
                          null,
                          float(1).div(
                            k.soft.mul(far / 100).add(1),
                          ) as unknown as F,
                        ).mul(long),
                      );
                    },
                  );
                }
                const tau = shade.mul(k.thick).toVar();
                // Light bent once, a few times and many times over: each goes deeper and wider (Wrenninge's octaves).
                const sun = exp(tau.negate())
                  .mul(p0)
                  .mul(0.5)
                  .add(exp(tau.mul(-0.3)).mul(p1).mul(0.35))
                  .add(exp(tau.mul(-0.08)).mul(p2).mul(0.25));
                const over = clamp(heap.sub(up), 0, 1);
                const sky = mix(k.under, 1, smoothstep(0, 0.8, up)).mul(
                  float(1).sub(over.mul(0.35)),
                );
                const pass = exp(d.mul(k.thick).mul(go).negate()).toVar();
                const w = left.mul(float(1).sub(pass)).toVar();
                sunlit.addAssign(w.mul(sun));
                skylit.addAssign(w.mul(sky));
                height.addAssign(w.mul(up));
                left.mulAssign(pass);
              });
          });
          s.addAssign(go);
          last.assign(go);
        });
      });
      const solid = float(1).sub(left).toVar();
      const one = float(1).div(max(solid, 1e-4));
      textureStore(
        t,
        at,
        vec4(sunlit.mul(one), skylit.mul(one), height.mul(one), solid).mul(
          vec4(solid, solid, solid, 1),
        ),
      ).toWriteOnly();
    })().compute(SIZE * rows) as unknown as ComputeNode;
  }

  /** How much of a cloud stands at a place (0 = its rim, 1 = as deep as the layer). */
  private heap(xz: V2): F {
    const rank = (
      texture(this.map, xz.div(LAND) as never).level(
        0 as never,
      ) as unknown as V4
    ).r;
    return rank
      .sub(float(1).sub(this.u.cover))
      .div(min(this.u.look.swell, this.u.cover.mul(1.2)))
      .toVar() as unknown as F;
  }

  /** The clouds along a view ray from the camera, as the picture holds them: x the sun's light, y the sky's, z height, w how much they hide. */
  sample(dir: V3): V4 {
    const { u } = this;
    const reach = dir.xz.div(max(dir.y, 1e-3)).mul(ws.cloud.w.add(DEEP * 0.25));
    const here = cameraPosition.xz.sub(ws.wind.xy.mul(ws.time)).add(reach);
    const look = (i: number, place: V2): V4 => {
      const to = here.sub(place).toVar();
      const d = normalize(vec3(to.x, ws.cloud.w.add(DEEP * 0.25), to.y));
      const uv = discOf(d as unknown as V3)
        .mul(0.5)
        .add(0.5);
      return texture(this.pictures[i], uv as never).level(
        0 as never,
      ) as unknown as V4;
    };
    const out = vec4(0).toVar();
    If(u.mix.lessThan(1), () => {
      out.assign(look(0, u.places.xy as unknown as V2));
    });
    If(u.mix.greaterThan(0), () => {
      out.assign(mix(out, look(1, u.places.zw as unknown as V2), u.mix));
    });
    return out as unknown as V4;
  }

  /** The light of `sample`'s clouds before the sky behind them, `sun` and `sky` being the hour's. */
  over(behind: V3, air: V3, dir: V3, sun: V3, sky: V3): V3 {
    const k = this.u.look;
    const c = this.sample(dir).toVar();
    const one = float(1).div(max(c.w, 1e-3));
    const away = ws.cloud.w
      .add(c.z.mul(one).mul(DEEP))
      .div(max(dir.y, 1e-3))
      .toVar();
    const light = sun
      .mul(c.x.mul(k.sun))
      .add(sky.mul(c.y.mul(k.sky)))
      .mul(one);
    const seen = exp(away.div(k.haze).negate());
    return mix(behind, mix(air, light, seen), c.w) as unknown as V3;
  }

  /** Before each picture of the world: draws the next strip, or fades the finished picture in. */
  update(renderer: WebGLRenderer, camera: Vector3): void {
    const r = renderer as unknown as WebGPURenderer;
    const w = worldUniforms;
    const { u } = this;
    if (!this.ready) {
      void r.compute(this.noisePass);
      this.ready = true;
    }
    const t = w.wsTime.value;
    const x = camera.x - w.wsWind.value.x * t;
    const z = camera.z - w.wsWind.value.y * t;
    const sun = w.wsSunDir.value;
    const look = import.meta.env.DEV ? JSON.stringify(cloudLook) : '';
    const afresh =
      Math.hypot(x - this.origin.x, z - this.origin.y) > 250 ||
      this.lastSun.distanceTo(sun) > 1e-3 ||
      u.cover.value !== this.cover ||
      look !== this.lastLook;
    if (afresh) {
      // Another place, hour or weather: all of it at once.
      if (look !== this.lastLook)
        for (const [k, v] of Object.entries(cloudLook))
          u.look[k as keyof typeof cloudLook].value = v;
      this.lastLook = look;
      this.lastSun.copy(sun);
      u.sun.value.copy(sun);
      u.cover.value = this.cover;
      this.begin(x, z);
      while (this.strip < STRIPS) this.draw(r);
      this.shown = 1;
    } else if (this.strip < STRIPS) {
      this.draw(r);
      if (this.strip === STRIPS) this.shown = 0;
    } else if (this.shown < 1) this.shown = Math.min(1, this.shown + 1 / FADE);
    else if (Math.hypot(x - this.origin.x, z - this.origin.y) > MOVED) {
      this.begin(x, z);
      this.draw(r);
    }
    const part = this.strip < STRIPS ? 0 : this.shown;
    u.mix.value = this.back ? part : 1 - part;
  }

  private begin(x: number, z: number): void {
    this.back = 1 - this.back;
    this.strip = 0;
    this.origin.set(x, z);
    this.u.from.value.copy(this.origin);
    const p = this.u.places.value;
    if (this.back) {
      p.z = x;
      p.w = z;
    } else {
      p.x = x;
      p.y = z;
    }
  }

  private draw(r: WebGPURenderer): void {
    this.u.row.value = (this.strip * SIZE) / STRIPS;
    void r.compute(this.draws[this.back]);
    this.strip++;
  }

  dispose(): void {
    this.noise.dispose();
    this.map.dispose();
    for (const t of this.pictures) t.dispose();
    for (const d of [...this.draws, this.noisePass]) d.dispose();
  }
}
