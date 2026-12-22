import {
  DataTexture,
  FloatType,
  type Material,
  NearestFilter,
  RGBAFormat,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three';
import { getTexture } from '../../engine/textures';
import { urlParam } from '../../engine/url-param';
import { newRoadQuery } from '../road';
import type { World } from '../world';

/**
 * Dev-only switch `?lines=shader` (game and map viewer): the stage road's network lines (`NetworkDef.stageOnNetwork`,
 * v2/mesh-paint.ts `stageLines`) are drawn by the stage ribbon's own shader from a line table, not as paint meshes. The
 * same
 * lines, dashes and gaps; for comparing looks and cost. Off (paint meshes) everywhere else.
 */
export const SHADER_LINES =
  import.meta.env.DEV && urlParam('lines') === 'shader';

/** Table rows along the stage road (m), line slots per row, texels per texture row, the paint tile's length (m). */
const ROW = 0.25;
const SLOTS = 6;
const TEX_W = 4096;
const PAINT_TILE = 4;

/**
 * The stage road's lines by road distance: per row (every ROW m) up to SLOTS lines, each its lateral (m, + left), half
 * width, the way's distance there (the paint tile's v) and its tone (< 0 = fresh paint, flat colour).
 */
export class StageLineTable {
  readonly rows: number;
  readonly data: Float32Array;
  private tex?: DataTexture;
  private readonly q = newRoadQuery();
  constructor(readonly world: World) {
    this.rows = Math.ceil(world.road.length / ROW) + 2;
    const n = this.rows * SLOTS;
    this.data = new Float32Array(Math.ceil(n / TEX_W) * TEX_W * 4);
  }

  /**
   * A paint piece from way distance s0 to s1 in `slot`: `frame(s)` = the way's point and direction there, `at` = the
   * line's lateral from the way's line (+ left).
   */
  piece(
    frame: (s: number) => { x: number; z: number; tx: number; tz: number },
    at: (fr: never) => number,
    slot: number,
    half: number,
    tone: number,
    s0: number,
    s1: number,
  ): void {
    if (slot >= SLOTS) return;
    const n = Math.max(1, Math.ceil((s1 - s0) / (ROW * 0.5)));
    const q = this.q;
    for (let k = 0; k <= n; k++) {
      const s = s0 + ((s1 - s0) * k) / n;
      const fr = frame(s);
      const t = at(fr as never);
      this.world.road.query(fr.x + fr.tz * t, fr.z - fr.tx * t, q);
      if (!q.found) continue;
      const r = Math.round(q.along / ROW);
      if (r < 0 || r >= this.rows) continue;
      const i = (r * SLOTS + slot) * 4;
      this.data[i] = q.lateral;
      this.data[i + 1] = half;
      this.data[i + 2] = s;
      this.data[i + 3] = tone;
    }
  }

  texture(): DataTexture {
    if (!this.tex) {
      this.tex = new DataTexture(
        this.data,
        TEX_W,
        this.data.length / 4 / TEX_W,
        RGBAFormat,
        FloatType,
      );
      this.tex.minFilter = this.tex.magFilter = NearestFilter;
      this.tex.needsUpdate = true;
    }
    return this.tex;
  }
}

const tables = new WeakMap<World, StageLineTable>();

/** The world's line table, made on first use (only with SHADER_LINES). */
export function stageLineTable(world: World): StageLineTable {
  let t = tables.get(world);
  if (!t) tables.set(world, (t = new StageLineTable(world)));
  return t;
}

/** The table a world's network filled, if any. */
export function filledStageLines(world: World): StageLineTable | undefined {
  return tables.get(world);
}

const variants = new WeakMap<Material, Map<StageLineTable, Material>>();

/**
 * The stage ribbon's material drawing the table's lines (a copy of `base` per table; the ribbon's `sl` attribute =
 * road distance + 1, lateral; 0 = no lines).
 */
export function linedMaterial(base: Material, table: StageLineTable): Material {
  let byTable = variants.get(base);
  if (!byTable) variants.set(base, (byTable = new Map()));
  let m = byTable.get(table);
  if (m) return m;
  const v = base.clone();
  const tTable = { value: table.texture() };
  const tPaint = { value: getTexture('road_paint') };
  v.onBeforeCompile = (
    shader: WebGLProgramParametersWithUniforms,
    r: WebGLRenderer,
  ) => {
    base.onBeforeCompile(shader, r);
    shader.uniforms.slTable = tTable;
    shader.uniforms.slPaint = tPaint;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 sl;\nvarying vec2 vSl;',
      )
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvSl = sl;',
      );
    // (before the normals: diffuse and roughness are set by then - the baked road replaces its roughness include)
    const hook = '#include <normal_fragment_begin>';
    if (!shader.fragmentShader.includes(hook))
      console.warn('stage lines: no normal_fragment_begin in the road shader');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LINES_PARS}`)
      .replace(
        hook,
        `${LINES_FRAGMENT}\nroughnessFactor = mix( roughnessFactor, 0.8, slA );\n${hook}`,
      );
  };
  v.customProgramCacheKey = () => `${base.customProgramCacheKey()}:sl`;
  // (the base is set up again when its baked tiles load, `applyRoadSurface`: the copy follows it, see `syncLined`)
  let synced = -1;
  const sync = () => {
    if (synced === base.version) return;
    synced = base.version;
    const { onBeforeCompile, customProgramCacheKey } = v;
    v.copy(base);
    // (a standard material's copy resets its defines: the road's own - ground shading, wetness - come along)
    (v as Material & { defines?: object }).defines = {
      ...(base as Material & { defines?: object }).defines,
    };
    v.onBeforeCompile = onBeforeCompile;
    v.customProgramCacheKey = customProgramCacheKey;
    v.userData.slSync = sync;
    v.needsUpdate = true;
  };
  v.userData.slSync = sync;
  byTable.set(table, (m = v));
  return m;
}

/** Before a lined ribbon draws (its `onBeforeRender`): its material takes the base's current set-up. */
export function syncLined(m: Material): void {
  (m.userData.slSync as (() => void) | undefined)?.();
}

const LINES_PARS = /* glsl */ `
uniform highp sampler2D slTable;
uniform sampler2D slPaint;
varying vec2 vSl;
#define SL_ROW ${ROW.toFixed(4)}
#define SL_SLOTS ${SLOTS}
#define SL_W ${TEX_W}
#define SL_PAINT_TILE ${PAINT_TILE.toFixed(1)}
`;

// (fresh paint: v2/mesh-base.ts FRESH_PAINT #d6d6ce, linear)
const LINES_FRAGMENT = /* glsl */ `
float slA = 0.0;
if ( vSl.x > 0.5 ) {
  float slD = vSl.x - 1.0;
  int slRow = int( floor( slD / SL_ROW + 0.5 ) );
  float slFw = fwidth( vSl.y );
  for ( int k = 0; k < SL_SLOTS; k ++ ) {
    int idx = slRow * SL_SLOTS + k;
    vec4 L = texelFetch( slTable, ivec2( idx % SL_W, idx / SL_W ), 0 );
    if ( L.y <= 0.0 ) continue;
    float off = abs( vSl.y - L.x );
    float inside = 1.0 - smoothstep( L.y - slFw, L.y + slFw, off );
    if ( inside <= 0.0 ) continue;
    float u = clamp( ( vSl.y - L.x ) / ( 2.0 * L.y ) + 0.5, 0.0, 1.0 );
    float sWay = L.z + ( slD - float( slRow ) * SL_ROW );
    vec3 c;
    float a;
    if ( L.w > 0.0 ) {
      vec4 p = texture2D( slPaint, vec2( u, sWay / SL_PAINT_TILE ) );
      c = p.rgb * L.w;
      a = p.a;
    } else {
      c = vec3( 0.672, 0.672, 0.617 ) * -L.w;
      a = 1.0;
    }
    a *= inside;
    diffuseColor.rgb = mix( diffuseColor.rgb, c, a );
    slA = max( slA, a );
  }
}
`;
