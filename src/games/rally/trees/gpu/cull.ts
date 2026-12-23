import { Vector4, type Camera, Frustum, Matrix4 } from 'three';
import type { ComputeNode } from 'three/webgpu';
import {
  atomicAdd,
  atomicStore,
  float,
  Fn,
  If,
  instanceIndex,
  mix,
  reference,
  Return,
  smoothstep,
  uint,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import { worldUniforms } from '../../engine/world-shading';
import { treeUniforms } from '../materials';
import {
  FOREST_REACH,
  IMPOSTOR_FROM,
  ROAD_REACH,
  type Reach,
} from '../species';
import type { ForestBuffers } from './forest';
import {
  LEAF_SHADOW_FADE,
  FAR,
  HIDDEN,
  IMPOSTOR_FAR,
  IMPOSTOR_NEAR,
  INCOMING,
  LOD0,
  LOD1,
  MAIN_PARTS,
  MID,
  NEAR,
  OUTGOING,
  ROADSIDE,
  RULE_ROWS,
  SHADOW_CROWN,
  SHADOW_LEAF,
  SHADOW_PARTS,
  SHADOW_WOOD,
  SHAPE_ROWS,
  SOLID,
  TREE_ROWS,
} from './layout';

// TSL's node types do not follow chained maths over storage elements.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;

/** Static impostors farther than this write no baked depth (trees/draw.ts). */
const IMPOSTOR_FLAT_FROM = 120;
/** Wind stops here (trees/materials.ts TREE_WIND_FAR). */
const WIND_FAR = 110;

/** Trees swing past their spheres, and the picture's camera may stand a little off the one culled for (m). */
const PAD = 1;
/** Trees nobody sees but through others: impostors past this (m), and back past the second. */
const HIDDEN_FROM = [IMPOSTOR_FROM * 1.15, IMPOSTOR_FROM * 1.25] as const;

/** A view the pass culls for: 6 planes (a shadow view leaves out the near one: casters stand between it and the light). */
export class CullView {
  readonly planes = Array.from({ length: 6 }, () => uniform(new Vector4()));
  private frustum = new Frustum();
  private vp = new Matrix4();

  set(camera: Camera, near = true): void {
    this.vp.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    this.frustum.setFromProjectionMatrix(
      this.vp,
      camera.coordinateSystem,
      camera.reversedDepth,
    );
    this.frustum.planes.forEach((p, i) => {
      // (three's order: right, left, bottom, top, far, near)
      if (i === 5 && !near) this.planes[i].value.set(0, 0, 0, 1e9);
      else
        this.planes[i].value.set(
          p.normal.x,
          p.normal.y,
          p.normal.z,
          p.constant,
        );
    });
  }

  /** Sees nothing (a light that casts no shadow now). */
  none(): void {
    for (const p of this.planes) p.value.set(0, 0, 0, -1e9);
  }

  /** The least signed distance of a sphere's centre to the planes, plus its radius: >= 0 = in view. */
  inside(c: N, r: N): N {
    let m: N = this.planes[0].xyz.dot(c).add(this.planes[0].w);
    for (let i = 1; i < 6; i++)
      m = m.min(this.planes[i].xyz.dot(c).add(this.planes[i].w));
    return m.add(r).greaterThanEqual(0);
  }
}

/** Crowns nearer than this (m) draw as near sprites; drawn a piece at a time (pieces.ts), out to where thinning ends. */
export const nearOf = (road: N, pieces: boolean): N => {
  const of = (r: Reach) => float(pieces ? r.full + r.ramp : r.near);
  return road.select(of(ROAD_REACH), of(FOREST_REACH));
};

const num = (u: { value: unknown }): N => reference('value', 'float', u);

/**
 * What trees/draw.ts does on the CPU (jobs, active set, static batches, packing, `TreePool`): every tree streamed in, every
 * frame, picks its level by the same rules (`selectLevel`), steps its own fade (`stepFade`) and appends itself to the
 * draws it belongs to. Nothing is uploaded but the camera, and nothing is read back.
 */
export function cullPasses(
  b: ForestBuffers,
  dt: N,
  main: CullView,
  shadows: CullView[],
  opts: { cut: N; pieces: boolean },
): { reset: ComputeNode; step: ComputeNode } {
  const reset = Fn(() => {
    const at: N = instanceIndex.mul(5).toVar();
    const d: N = b.draws.element(instanceIndex).toVar();
    atomicStore(b.args.element(at), d.x);
    atomicStore(b.args.element(at.add(1)), uint(0));
    atomicStore(b.args.element(at.add(2)), d.y);
    atomicStore(b.args.element(at.add(3)), uint(0));
    atomicStore(b.args.element(at.add(4)), d.z);
  })().compute(b.slots);

  const cam: N = uniform(treeUniforms.tlCam.value);
  const px = num(treeUniforms.tlPx);
  const shadowD = num(treeUniforms.tlShadowD);
  const leafD = num(treeUniforms.tlLeafShadowD);
  const forest = num(treeUniforms.tlForest);
  const farShare: N = uniform(treeUniforms.tlFar.value);
  const wind: N = uniform(worldUniforms.wsWind.value);
  const time = num(worldUniforms.wsTime);

  const step = Fn(() => {
    const id: N = instanceIndex;
    const t0: N = b.trees.element(id.mul(TREE_ROWS)).toVar();
    // An empty place: whatever tree comes next starts afresh.
    If(t0.w.lessThanEqual(0), () => {
      b.state.element(id).assign(vec4(0, 1, 0, 0));
      Return();
    });
    const t2: N = b.trees.element(id.mul(TREE_ROWS).add(2)).toVar();
    const code2: N = uint(t2.w).toVar();
    const variant: N = code2.shiftRight(uint(2)).toVar();
    const road: N = code2.bitAnd(uint(ROADSIDE)).notEqual(uint(0)).toVar();
    const hidden: N = code2.bitAnd(uint(HIDDEN)).notEqual(uint(0)).toVar();
    const v0: N = b.shapes.element(variant.mul(SHAPE_ROWS)).toVar();
    /** x to LOD1, y to the impostor, z thinning, w hysteresis. */
    const rule: N = b.rules.element(variant.mul(RULE_ROWS)).toVar();
    const lists: N = b.rules.element(variant.mul(RULE_ROWS).add(1)).toVar();

    const scale: N = t0.w;
    const centre: N = t0.xyz.add(vec3(0, v0.x.mul(scale), 0)).toVar();
    const radius: N = v0.y.mul(scale).toVar();
    const reach: N = radius.add(PAD).toVar();
    const dist: N = centre.sub(cam).length().max(0.5).toVar();
    const ground: N = t0.xz.sub(cam.xz).length().toVar();
    const h: N = radius.mul(2).mul(px).div(dist).toVar();
    const full: N = road
      .select(float(ROAD_REACH.full), float(FOREST_REACH.full))
      .toVar();

    /** Append this tree to draw slot `slot`, whose list starts at `base`. */
    const emit = (slot: N, base: N, role: number): void => {
      const n = atomicAdd(b.args.element(slot.mul(5).add(1)), uint(1));
      b.visible.element(base.add(n)).assign(id.bitOr(uint(role << 24)));
    };
    const first: N = uint(lists.y).toVar();
    const count: N = uint(lists.z).toVar();
    const emitPart = (part: number, role: number): void =>
      emit(variant.mul(MAIN_PARTS).add(part), first.add(count.mul(part)), role);

    // --- shadow casters: LOD1 wood + the crown, whatever level is drawn: near the camera its leaves,
    // further out the proxy, both where one gives way to the other (trees/Lod.md#shadows)
    const lit: N = shadows
      .map((v) => v.inside(centre, reach))
      .reduce((p: N, q: N) => p.or(q));
    If(ground.lessThan(shadowD).and(lit), () => {
      const cast = (part: number): void =>
        emit(
          variant.mul(SHADOW_PARTS).add(b.shadowSlot + part),
          uint(lists.w).add(count.mul(part)),
          SOLID,
        );
      cast(SHADOW_WOOD);
      If(ground.lessThan(leafD), () => cast(SHADOW_LEAF));
      If(ground.greaterThanEqual(leafD.mul(1 - LEAF_SHADOW_FADE)), () =>
        cast(SHADOW_CROWN),
      );
    });

    // --- level and fade
    const st: N = b.state.element(id).toVar();
    const code: N = uint(st.x).toVar();
    const from: N = code.bitAnd(uint(3)).toVar();
    const to: N = code.shiftRight(uint(2)).bitAnd(uint(3)).toVar();
    const back: N = code.shiftRight(uint(4)).bitAnd(uint(1)).toVar();
    const seen: N = code.shiftRight(uint(5)).bitAnd(uint(1)).toVar();
    const fade: N = st.y.toVar();
    const inView: N = main
      .inside(centre, reach)
      .and(dist.lessThan(b.maxDistance))
      .and(forest.lessThanEqual(0).or(ground.lessThan(forest)))
      .toVar();

    // The gust once a tree; trees out of view need it too, for their shadows.
    const windK: N = wind.z.mul(
      float(1).sub(
        smoothstep(WIND_FAR * 0.7, WIND_FAR, t0.xyz.sub(cam).length()),
      ),
    );
    const gust: N = windK.mul(
      time
        .mul(0.31)
        .add(t2.z.mul(0.5))
        .add(t0.x.mul(0.011))
        .add(t0.z.mul(0.007))
        .sin()
        .mul(0.35)
        .add(0.65),
    );

    If(inView.not(), () => {
      // Out of view: it takes its level at once when it comes back.
      b.state.element(id).assign(vec4(0, 1, 0, gust));
    }).Else(() => {
      const settled: N = from.equal(to);
      // The level it is heading for; a tree new in view chooses from the impostor, without hysteresis.
      const isNew: N = seen.equal(uint(0)).or(opts.cut.greaterThan(0)).toVar();
      const cur: N = isNew
        .select(uint(2), settled.or(back.equal(uint(0))).select(to, from))
        .toVar();
      const k: N = isNew.select(float(1), rule.w.add(1)).toVar();
      const l: N = cur.toVar();
      If(l.equal(uint(0)).and(h.lessThan(rule.x)), () => {
        l.assign(uint(1));
      });
      If(l.equal(uint(1)).and(h.lessThan(rule.y)), () => {
        l.assign(uint(2));
      });
      If(l.equal(uint(2)).and(h.greaterThan(rule.y.mul(k))), () => {
        l.assign(uint(1));
      });
      If(l.equal(uint(1)).and(h.greaterThan(rule.x.mul(k))), () => {
        l.assign(uint(0));
      });
      If(
        l
          .equal(uint(2))
          .and(
            dist.lessThan(
              cur.equal(uint(2)).select(float(1), k).mul(IMPOSTOR_FROM),
            ),
          ),
        () => {
          l.assign(uint(1));
        },
      );
      If(
        l.equal(uint(0)).and(
          cur
            .equal(uint(0))
            .and(dist.lessThan(full.mul(k)))
            .not(),
        ),
        () => {
          l.assign(uint(1));
        },
      );
      If(dist.lessThan(full), () => {
        l.assign(uint(0));
      });
      If(
        hidden.and(
          dist.greaterThan(
            cur
              .equal(uint(2))
              .select(float(HIDDEN_FROM[0]), float(HIDDEN_FROM[1])),
          ),
        ),
        () => {
          l.assign(uint(2));
        },
      );

      If(isNew, () => {
        from.assign(l);
        to.assign(l);
        fade.assign(1);
        back.assign(uint(0));
      })
        .ElseIf(from.equal(to), () => {
          If(l.notEqual(to), () => {
            to.assign(l);
            fade.assign(0);
            back.assign(uint(0));
          });
        })
        .ElseIf(l.notEqual(cur).and(l.equal(from).or(l.equal(to))), () => {
          back.assign(uint(1).sub(back));
        });
      If(from.notEqual(to), () => {
        const d: N = dt.div(lists.x);
        fade.addAssign(back.equal(uint(1)).select(d.negate(), d));
        If(fade.greaterThanEqual(1), () => {
          from.assign(to);
          fade.assign(1);
          back.assign(uint(0));
        }).ElseIf(fade.lessThanEqual(0), () => {
          to.assign(from);
          fade.assign(1);
          back.assign(uint(0));
        });
      });

      // --- per tree, once: the sprites' keep share (`treeSpriteScale`), in WebGL redone for every vertex
      const ramp: N = road.select(
        float(ROAD_REACH.ramp),
        float(FOREST_REACH.ramp),
      );
      const f: N = h
        .lessThan(rule.z)
        .select(
          rule.z.div(h).log().div(rule.z.div(rule.y).log()).clamp(0, 1),
          0,
        );
      const own: N = b.shapes.element(variant.mul(SHAPE_ROWS).add(3)).toVar();
      const keep: N = mix(
        own.z,
        mix(farShare.x, farShare.y, f).mul(own.y),
        smoothstep(full, full.add(ramp), dist),
      );
      b.state.element(id).assign(
        vec4(
          float(
            from
              .bitOr(to.shiftLeft(uint(2)))
              .bitOr(back.shiftLeft(uint(4)))
              .bitOr(uint(32)),
          ),
          fade,
          keep,
          gust,
        ),
      );

      // --- the draws it is in
      const shared = (part: number): [N, N] => [
        uint(b.sharedSlot + part),
        b.draws.element(b.sharedSlot + part).z,
      ];
      const level = (lv: N, role: number, allowFlat: boolean): void => {
        If(lv.equal(uint(0)), () => emitPart(LOD0, role))
          .ElseIf(lv.equal(uint(1)), () => emitPart(LOD1, role))
          .Else(() => {
            if (!allowFlat) emit(...shared(IMPOSTOR_NEAR), role);
            else
              If(dist.greaterThan(IMPOSTOR_FLAT_FROM), () =>
                emit(...shared(IMPOSTOR_FAR), role),
              ).Else(() => emit(...shared(IMPOSTOR_NEAR), role));
          });
      };
      const near = nearOf(road, opts.pieces);
      const sprites = (role: number): void => {
        If(dist.lessThan(near), () => emitPart(NEAR, role))
          .ElseIf(dist.lessThan(full.add(ramp)), () => emitPart(MID, role))
          .Else(() => emitPart(FAR, role));
      };
      If(from.equal(to), () => {
        level(to, SOLID, true);
        If(to.lessThan(uint(2)), () => sprites(SOLID));
      }).Else(() => {
        level(from, OUTGOING, false);
        level(to, INCOMING, false);
        // Sprites stay solid while only the branches fade (`spriteRole`).
        If(from.lessThan(uint(2)).and(to.lessThan(uint(2))), () =>
          sprites(SOLID),
        )
          .ElseIf(from.lessThan(uint(2)), () => sprites(OUTGOING))
          .Else(() => sprites(INCOMING));
      });
    });
  })().compute(b.room);

  return { reset, step } as unknown as {
    reset: ComputeNode;
    step: ComputeNode;
  };
}
