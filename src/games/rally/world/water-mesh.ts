import { worldNow } from '../engine/world-clock';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  ShapeUtils,
  Vector2,
  Vector3,
  type Scene,
} from 'three';
import { gpuMaterial } from '../engine/gpu/switch';
import { getTexture } from '../engine/textures';
import { Noise2D } from '../../../shared/noise';
import { addWorldUniforms, worldUniforms } from '../engine/world-shading';
import { mapSeason } from '../maps/shared/climate';
import type { Season } from '../season';
import type { PathNetwork } from './real-data';
import { BROOK } from './terrain-gen';
import type { World } from './world';

/**
 * Water in the carved canals / drains / rivers (`paths` with surface `water`): one flat
 * ribbon per channel at its water level (`TerrainGenerator.channelWaterLevel`, level
 * across, falling downstream), a little wider than the water so its edges tuck under the
 * banks - the terrain draws the shoreline. Where a road crosses (bridge / culvert) the
 * road embankment is above the water and hides it. Lakes / ponds / reservoirs are their
 * OSM polygon at the lake's level (`Lakes.levels`). Merged per 256 m tile.
 */
const STEP = 4; // m between rows
const TILE = 256;
/** Ribbon half width relative to the water half width (edges hidden by the banks). */
const OVERLAP = 1.18;
/** Ripple texture size (m) and drift speed (m/s). */
const RIPPLE = 9;
const DRIFT = 0.12;
/** Current (m/s) of the flowing water: the big ripples and the finer ones run at 1 and 0.6 of it. */
const CURRENT = 0.9;
/** Vertices across a channel ribbon (depth samples: clear at the banks, deepest mid-stream). */
const ACROSS = 4;
/** Segments round a half disc at a channel's end. */
const ROUND = 10;
/** Depth given to lakes (m): their polygons have no inner vertices to sample the bed at. */
const LAKE_DEPTH = 3;

/** Water deeper than this (m) shows its full deep colour; shallower it clears to the bed. */
const CLEAR = 0.9;

/**
 * A brook's trickle: row spacing (m) by the stage road and further off, its drawn half width x the measured one from narrow
 * to wide, and the depth its colour is drawn for (more than it has: at 3 cm the water would not show); vertices across (a
 * sharp edge).
 */
const TRICKLE = { step: 0.2, far: 2, width: [0.65, 1.2], tint: 0.42 };
const TRICKLE_ACROSS = [-1, -0.88, -0.6, 0, 0.6, 0.88, 1];
const bends = new Noise2D(0x62);

const materials = new Map<string, MeshStandardMaterial>();
/**
 * Colour (linear) of murky channel water by season: brown silt in spring, algae- and duckweed-green in the warm
 * summer, grey-brown in autumn. Set per world (`waterMeshJob`).
 */
const MURK_TINT: Record<Season, [number, number, number]> = {
  spring: [0.11, 0.09, 0.05],
  summer: [0.065, 0.085, 0.03],
  autumn: [0.1, 0.09, 0.06],
};
const murkTint = { value: new Vector3(...MURK_TINT.summer) };
const time = { value: 0 };
/** How much the culverts run, 0..1 (world/culvert-water.ts sets it): their water sinks to nothing and is not drawn at 0. */
export const culvertFlow = { value: 0 };

/**
 * Shared water material; reflects the sky (scene environment). Per vertex `depth` (m, water level minus the bed) runs
 * it from clear over the shallows (a soft edge where it meets the bank) to a deep green-brown; `flow` = the ripples run
 * along the UV's v (channels, downstream) instead of drifting (lakes); `onRoad` = over the stage road's polygon offset.
 */
export function getWaterMaterial(
  flow = false,
  culvert = false,
  murky = false,
  onRoad = false,
): MeshStandardMaterial {
  const key = culvert
    ? 'culvert'
    : flow
      ? murky
        ? 'flow-murky'
        : onRoad
          ? 'flow-road'
          : 'flow'
      : 'still';
  let material = materials.get(key);
  if (!material) {
    const normalMap = getTexture('water_normal').clone();
    normalMap.needsUpdate = true;
    material = new MeshStandardMaterial({
      color: new Color(culvert ? 0x5a4630 : 0x26382c),
      // (murky: a film of silt and scum, less of the sky in it)
      roughness: culvert ? 0.25 : murky ? 0.3 : 0.14,
      metalness: 0,
      normalMap,
      envMapIntensity: culvert ? 0.12 : murky ? 0.12 : flow ? 0.2 : 0.4,
      transparent: true,
      polygonOffset: onRoad,
      polygonOffsetFactor: onRoad ? -4 : 0,
      polygonOffsetUnits: onRoad ? -8 : 0,
    });
    const ns = culvert ? 0.45 : murky ? 0.1 : 0.18;
    material.normalScale.set(ns, ns);
    material.name = culvert
      ? 'water_culvert'
      : flow
        ? murky
          ? 'water_flow_murky'
          : 'water_flow'
        : 'water';
    if (flow) material.defines = { WATER_FLOW: 1 };
    if (murky) Object.assign((material.defines ??= {}), { WATER_MURKY: 1 });
    if (culvert) Object.assign((material.defines ??= {}), { CULVERT: 1 });
    gpuMaterial(material, 'water', {
      flow: flow,
      culvert,
      murky,
      clear: CLEAR,
      ripple: RIPPLE,
      current: CURRENT,
      bump: ns,
      time,
      run: culvertFlow,
      tint: murkTint,
    });
    material.onBeforeCompile = (sh) => {
      addWorldUniforms(sh);
      sh.uniforms.uWaterTime = time;
      sh.uniforms.uCulvertFlow = culvertFlow;
      sh.uniforms.uMurkTint = murkTint;
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float waterDepth;
          varying float vDepth;
          varying vec3 vWp;
          #ifdef CULVERT
          attribute float waterTurb;
          varying float vTurb;
          uniform float uCulvertFlow;
          #endif`,
        )
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          vDepth = waterDepth;
          vWp = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
          #ifdef CULVERT
          vTurb = waterTurb;
          #endif`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef CULVERT
          // Built at full flow: the surface sinks with the flow (the shore stays) and the water thins with it.
          transformed.y -= waterDepth * ( 1.0 - uCulvertFlow );
          vDepth = waterDepth * uCulvertFlow;
          vWp.y -= waterDepth * ( 1.0 - uCulvertFlow );
          #endif`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          #ifdef CULVERT
          if ( uCulvertFlow <= 0.001 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
          #endif`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying float vDepth;
          varying vec3 vWp;
          uniform float uWaterTime;
          uniform vec3 uMurkTint;
          #ifdef WATER_MURKY
          float wsWeed = 0.0;
          #endif
          #ifdef CULVERT
          varying float vTurb;
          uniform float uCulvertFlow;
          #endif`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          #ifdef WATER_MURKY
          // Open water mirrors the sky, the weed on it is matt.
          roughnessFactor = mix( roughnessFactor, 0.95, wsWeed );
          #endif`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          // Shallow: the wet gravel bed shows through, a bright line of foam at the bank; deep: dark green, opaque.
          float dk = smoothstep( 0.0, ${CLEAR.toFixed(2)}, vDepth );
          vec3 wsBed = vec3( 0.30, 0.29, 0.23 );
          diffuseColor.rgb = mix( wsBed, diffuseColor.rgb * 0.8, dk );
          diffuseColor.a = smoothstep( 0.0, 0.12, vDepth ) * mix( 0.35, 1.0, dk );
          #ifdef WATER_MURKY
          // Silt and algae: an opaque olive-brown that hides the bed and the stems below the surface, darker in the open
          // water; along the banks and in rafts torn off them a mat of weed. The bank's edge is ragged.
          float wsShore = wsVNoise( vWp.xz * 1.1 ) * 0.6 + wsVNoise( vWp.xz * 3.1 + 5.3 ) * 0.4;
          float wsRaft = wsVNoise( vWp.xz * 0.45 + 17.0 ) * 0.55 + wsVNoise( vWp.xz * 1.7 + 3.7 ) * 0.3 + wsVNoise( vWp.xz * 6.0 ) * 0.15;
          wsWeed = smoothstep( 0.63, 0.74, wsRaft + 0.3 * ( 1.0 - dk ) );
          vec2 wsLp = vec2( vWp.x * 0.8 + vWp.z * 0.6, vWp.z * 0.8 - vWp.x * 0.6 );
          float wsLeaf = wsVNoise( wsLp * 7.0 ) * 0.4 + wsVNoise( vWp.xz * 19.0 ) * 0.3 + wsVNoise( wsLp * 47.0 ) * 0.3;
          vec3 wsMurk = uMurkTint * vec3( 0.95, 0.72, 0.85 ) * mix( 0.7, 0.3, dk );
          wsMurk = mix( wsMurk, uMurkTint * ( 0.45 + 1.0 * wsLeaf ), wsWeed * 0.9 );
          diffuseColor.rgb = mix( diffuseColor.rgb, wsMurk, 0.92 );
          diffuseColor.a = smoothstep( 0.0, 0.08, vDepth - 0.3 * wsShore ) * mix( 0.9, 1.0, dk );
          #endif
          #ifdef CULVERT
          // Storm run-off: opaque brown-grey silt water, lighter where it is thin and where it churns.
          diffuseColor.rgb = mix( vec3( 0.26, 0.2, 0.13 ), diffuseColor.rgb, smoothstep( 0.0, 0.3, vDepth ) );
          diffuseColor.a = smoothstep( 0.0, 0.03, vDepth ) * 0.92;
          #endif
          #ifdef WATER_FLOW
            // Foam: along the banks and in streaks where the stream runs shallow, stretched with the current.
            vec2 wsFq = vec2( vNormalMapUv.x * ${RIPPLE.toFixed(1)} * 2.2, vNormalMapUv.y * ${RIPPLE.toFixed(1)} * 0.35 + uWaterTime * ${(CURRENT * 0.35).toFixed(3)} );
            float wsFn = wsVNoise( wsFq ) * 0.6 + wsVNoise( wsFq * 2.3 + 9.1 ) * 0.4;
            #ifdef CULVERT
            // Run-off is muddy, not clear: foam only in the jet out of the pipe, the piling at the inlet and a thin line at the edges.
            float wsFoam = ( 0.3 + 0.7 * vTurb ) * smoothstep( 0.52, 0.78, wsFn ) * smoothstep( 0.0, 0.05, vDepth ) * 0.8 + ( 1.0 - smoothstep( 0.0, 0.035, vDepth ) ) * smoothstep( 0.0, 0.01, vDepth ) * smoothstep( 0.3, 0.6, wsFn ) * 0.5;
            #else
            float wsFoam = ( 1.0 - smoothstep( 0.03, 0.3, vDepth ) ) * smoothstep( 0.35, 0.7, wsFn ) + ( 1.0 - smoothstep( 0.2, 0.9, vDepth ) ) * smoothstep( 0.78, 0.9, wsFn ) * 0.5;
            #endif
            #ifdef WATER_MURKY
            wsFoam *= 0.1;
            #endif
            diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.78, 0.8, 0.78 ), wsFoam * 0.85 );
            diffuseColor.a = max( diffuseColor.a, wsFoam * 0.9 );
          #endif`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#ifdef WATER_FLOW
            // Two layers of ripples running downstream, stretched along the current, at different speeds, so the
            // surface neither looks like a conveyor nor like a stamped texture.
            vec3 n1 = texture2D( normalMap, vNormalMapUv * vec2( 1.5, 0.55 ) + vec2( 0.0, -uWaterTime * ${(CURRENT / RIPPLE).toFixed(4)} * 0.55 ) ).xyz * 2.0 - 1.0;
            vec3 n2 = texture2D( normalMap, vNormalMapUv * vec2( 0.9, 0.35 ) + vec2( 0.31, -uWaterTime * ${(CURRENT / RIPPLE).toFixed(4)} * 0.33 ) ).xyz * 2.0 - 1.0;
            vec3 mapN = normalize( vec3( ( n1.xy * 0.8 + n2.xy ) * normalScale, 1.0 ) );
            normal = normalize( tbn * mapN );
          #else
            #include <normal_fragment_maps>
            // Wind on a lake: a long, slow swell over the small ripples (a big pattern the texture's 9 m never repeats).
            vec3 wsSw = texture2D( normalMap, vWp.xz / 53.0 + vec2( uWaterTime * 0.004, 0.0 ) ).xyz * 2.0 - 1.0;
            normal = normalize( normal + tbn * vec3( wsSw.xy * 0.07, 0.0 ) );
          #endif
          // Rain on the water: rings from random points that grow and fade (the puddles' ones).
          float wsRate = clamp( wsWet.y / 8.0, 0.0, 1.0 );
          if ( wsRate > 0.0 ) {
            float wsNear = 1.0 - smoothstep( 10.0, 40.0, length( vViewPosition ) );
            vec2 wsRip = wsRipples( vWp.xz, wsTime, wsRate * 0.9 ) * ( 0.2 * wsNear );
            normal = normalize( normal + ( viewMatrix * vec4( wsRip.x, 0.0, wsRip.y, 0.0 ) ).xyz );
          }`,
        );
    };
    material.customProgramCacheKey = () =>
      culvert
        ? 'water-culvert-1'
        : flow
          ? murky
            ? 'water-flow-murky-3'
            : 'water-flow-2'
          : 'water-2';
    materials.set(key, material);
  }
  return material;
}

/** Ripples drift (lakes) or run (channels) and the sky is reflected: run before each water mesh draw. */
export function animateWater(scene: Scene, mat: MeshStandardMaterial): void {
  if (scene.environment && mat.envMap !== scene.environment) {
    // Own env map so envMapIntensity is not the (low) scene environment intensity.
    mat.envMap = scene.environment;
    mat.needsUpdate = true;
  }
  const t = worldNow() / 1000;
  time.value = t;
  if (mat.name === 'water')
    mat.normalMap!.offset.set((t * DRIFT) / RIPPLE, (t * DRIFT * 0.6) / RIPPLE);
}

/** Another channel starts or ends where channel `ci` does at `a`. */
function meetsEnd(net: PathNetwork, ci: number, a: number): boolean {
  const p = { x: 0, z: 0 };
  const q = { x: 0, z: 0 };
  net.pointAt(ci, a, p);
  return net.paths.some(
    (_, i) =>
      i !== ci &&
      [0, net.lengths[i]].some((b) => {
        net.pointAt(i, b, q);
        return Math.hypot(p.x - q.x, p.z - q.z) < 1;
      }),
  );
}

export function* waterMeshJob(
  world: World,
): Generator<void, Group | undefined> {
  const gen = world.gen;
  const net = gen.channels;
  const lakes = gen.lakes;
  const murky = (world.map.environment.waterMurk ?? 0) > 0;
  murkTint.value.set(...MURK_TINT[mapSeason(world.map.environment)]);
  if (!net && !lakes) return undefined;
  type Tile = { pos: number[]; uv: number[]; depth: number[]; idx: number[] };
  // Channels (flowing) and lakes (still) per tile.
  const tiles = new Map<string, Tile>();
  const tileAt = (x: number, z: number, flow: boolean): Tile => {
    const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)},${flow ? 1 : 0}`;
    let tile = tiles.get(key);
    if (!tile) tiles.set(key, (tile = { pos: [], uv: [], depth: [], idx: [] }));
    return tile;
  };
  const pt = { x: 0, z: 0 };
  const pt2 = { x: 0, z: 0 };
  /** A half disc of water past the end of channel `ci` at `a`, deep in the middle as the ribbon. */
  const roundEnd = (tile: Tile, ci: number, a: number) => {
    const hw = gen.channelWaterHalfWidth(ci) * OVERLAP;
    net!.pointAt(ci, a ? a - 2 : 2, pt2);
    net!.pointAt(ci, a, pt);
    const l = Math.hypot(pt.x - pt2.x, pt.z - pt2.z) || 1;
    const [dx, dz] = [(pt.x - pt2.x) / l, (pt.z - pt2.z) / l];
    const y = gen.channelWaterLevel(ci, a);
    const v0 = tile.pos.length / 3;
    const rings = ACROSS / 2;
    for (let k = 0; k <= rings; k++)
      for (let i = 0; i <= ROUND; i++) {
        const t = (i / ROUND - 0.5) * Math.PI;
        const out = (k / rings) * hw * Math.cos(t);
        const side = (k / rings) * hw * Math.sin(t);
        const e = (k / rings) * OVERLAP;
        tile.pos.push(
          pt.x + dx * out + dz * side,
          y,
          pt.z + dz * out - dx * side,
        );
        tile.uv.push(side / RIPPLE, (a + (a ? out : -out)) / RIPPLE);
        tile.depth.push(Math.min(2, hw * 0.4) * (1 - e * e));
      }
    const R = ROUND + 1;
    for (let k = 0; k < rings; k++)
      for (let i = 0; i < ROUND; i++) {
        const q = v0 + k * R + i;
        tile.idx.push(q, q + R, q + 1, q + 1, q + R, q + R + 1);
      }
  };
  const brooks: Tile = { pos: [], uv: [], depth: [], idx: [] };
  /** A brook: narrow, winding a little in its bed, lying on the ground it runs over (the stage road too). */
  const trickle = (ci: number) => {
    const L = net!.lengths[ci];
    const by = gen.channelCrossings(ci);
    const rows: number[] = [];
    for (let a = 0; a < L;) {
      rows.push(a);
      a += by.some((c) => a > c.from - 25 && a < c.to + 25)
        ? TRICKLE.step
        : TRICKLE.far;
    }
    rows.push(L);
    const down =
      gen.channelWaterLevel(ci, L) <= gen.channelWaterLevel(ci, 0) ? 1 : -1;
    const v0 = brooks.pos.length / 3;
    const R = TRICKLE_ACROSS.length;
    rows.forEach((a, i) => {
      net!.pointAt(ci, Math.max(0, a - 1), pt);
      net!.pointAt(ci, Math.min(L, a + 1), pt2);
      const l = Math.hypot(pt2.x - pt.x, pt2.z - pt.z) || 1;
      const [tx, tz] = [(pt2.x - pt.x) / l, (pt2.z - pt.z) / l];
      net!.pointAt(ci, a, pt);
      const y = gen.channelWaterLevel(ci, a);
      const wide = 0.5 + 0.7 * bends.noise2(a * 0.45, ci);
      const half =
        BROOK.half *
        (TRICKLE.width[0] +
          (TRICKLE.width[1] - TRICKLE.width[0]) *
            Math.min(1, Math.max(0, wide)));
      const mid = 0.12 * bends.noise2(a * 0.35, ci + 40);
      TRICKLE_ACROSS.forEach((e, j) => {
        const o = mid + e * half;
        const [x, z] = [pt.x + tz * o, pt.z - tx * o];
        // (over the road, which slopes along the water's edge: never under it)
        const lie = Math.max(y, world.analytic.height(x, z) + BROOK.depth);
        brooks.pos.push(x, y + Math.min(0.06, lie - y), z);
        brooks.uv.push(o / RIPPLE, (a * down) / RIPPLE);
        brooks.depth.push(TRICKLE.tint * Math.max(0, 1 - e ** 8));
        if (i && j) {
          const k = v0 + i * R + j;
          brooks.idx.push(k - R - 1, k - 1, k - R, k - R, k - 1, k);
        }
      });
    });
  };
  net?.paths.forEach((_, ci) => {
    const L = net.lengths[ci];
    const n = Math.max(2, Math.ceil(L / STEP) + 1);
    const step = L / (n - 1);
    const hw = gen.channelWaterHalfWidth(ci) * OVERLAP;
    // (a dry ditch: no water)
    if (hw <= 0) return;
    if (net.paths[ci].kind === 'brook') return trickle(ci);
    // Ripples run downstream: v grows the way the water level falls.
    const down =
      gen.channelWaterLevel(ci, L) <= gen.channelWaterLevel(ci, 0) ? 1 : -1;
    net.pointAt(ci, L / 2, pt);
    const tile = tileAt(pt.x, pt.z, true);
    const v0 = tile.pos.length / 3;
    for (let i = 0; i < n; i++) {
      const a = i * step;
      net.pointAt(ci, Math.max(0, a - 2), pt);
      net.pointAt(ci, Math.min(L, a + 2), pt2);
      const tl = Math.hypot(pt2.x - pt.x, pt2.z - pt.z) || 1;
      const tx = (pt2.x - pt.x) / tl;
      const tz = (pt2.z - pt.z) / tl;
      net.pointAt(ci, a, pt);
      const y = gen.channelWaterLevel(ci, a);
      for (let j = 0; j <= ACROSS; j++) {
        const side = (j / ACROSS) * 2 - 1;
        const x = pt.x + tz * hw * side;
        const z = pt.z - tx * hw * side;
        tile.pos.push(x, y, z);
        tile.uv.push((side * hw) / RIPPLE, (a * down) / RIPPLE);
        // The carved bed sits just under the ribbon, so the depth is a cross profile: 0 where the water meets the bank
        // (1 / OVERLAP of the ribbon), deepest mid-stream (wider channels deeper).
        const e = Math.abs(side) * OVERLAP;
        tile.depth.push(Math.min(2, hw * 0.4) * (1 - e * e));
      }
    }
    const R = ACROSS + 1;
    for (let i = 0; i < n - 1; i++)
      for (let j = 0; j < ACROSS; j++) {
        const a = v0 + i * R + j;
        tile.idx.push(a, a + R, a + 1, a + 1, a + R, a + R + 1);
      }
    // Where it meets another channel end to end: a round end, so the water fills the outside of the turn.
    for (const a of [0, L]) if (meetsEnd(net, ci, a)) roundEnd(tile, ci, a);
  });
  // Lakes: the polygon, flat at the water level (its rim strip lies under the shore); deep all over (no bed samples).
  lakes?.polys.forEach((p, li) => {
    const contour: Vector2[] = [];
    let cx = 0;
    let cz = 0;
    for (let k = 0; k < p.length; k += 2) {
      contour.push(new Vector2(p[k], p[k + 1]));
      cx += p[k];
      cz += p[k + 1];
    }
    const n = contour.length;
    const tile = tileAt(cx / n, cz / n, false);
    const v0 = tile.pos.length / 3;
    const y = lakes.levels[li];
    for (const c of contour) {
      tile.pos.push(c.x, y, c.y);
      tile.uv.push(c.x / RIPPLE, c.y / RIPPLE);
      tile.depth.push(LAKE_DEPTH);
    }
    for (const [a, b, c] of ShapeUtils.triangulateShape(contour, [])) {
      // Face up (+Y): (b - a) x (c - a) must have a positive y.
      const A = contour[a];
      const B = contour[b];
      const C = contour[c];
      const up = (C.x - A.x) * (B.y - A.y) - (B.x - A.x) * (C.y - A.y);
      if (up >= 0) tile.idx.push(v0 + a, v0 + b, v0 + c);
      else tile.idx.push(v0 + a, v0 + c, v0 + b);
    }
  });
  yield;
  const group = new Group();
  group.name = 'water';
  if (brooks.idx.length) tiles.set('brook,1', brooks);
  for (const [key, t] of tiles) {
    const brook = t === brooks;
    const mat = getWaterMaterial(
      key.endsWith(',1'),
      false,
      key.endsWith(',1') && murky && !brook,
      brook,
    );
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(t.pos), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(t.uv), 2));
    g.setAttribute(
      'waterDepth',
      new BufferAttribute(new Float32Array(t.depth), 1),
    );
    const nor = new Float32Array(t.pos.length);
    for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setIndex(t.idx);
    g.computeBoundingSphere();
    const mesh = new Mesh(g, mat);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.onBeforeRender = (_r, scene) => {
      // (a brook runs a little deeper in the rain: `BROOK.rain`, as the car feels it)
      if (brook)
        mesh.matrixWorld.elements[13] =
          BROOK.rain * worldUniforms.wsWet.value.x;
      animateWater(scene, mat);
    };
    group.add(mesh);
    yield;
  }
  return group;
}
