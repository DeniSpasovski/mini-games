import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, rs, test } from '@rstest/core';
import type {
  BufferAttribute,
  InstancedMesh,
  Material,
  Mesh,
  Object3D,
} from 'three';
import {
  loadVehicles,
  VEHICLE_GROUPS,
} from '../../src/games/rally/assets/builders/vehicle-data';
import type { MapDef } from '../../src/games/rally/maps/shared/types';
import { buildRoadMesh } from '../../src/games/rally/world/road-mesh';
import { TerrainGrid } from '../../src/games/rally/world/terrain-renderer';
import { World } from '../../src/games/rally/world/world';

/**
 * A released map's drawn pieces, as stored fingerprints (`look/<map id>.json`): the road group (every mesh's geometry,
 * transform, flags and material settings, one hash per top-level group), ground chunks with their splat, coarse terrain
 * tiles and a scatter sample. A change to shared world code that changes how a released map looks fails here; when the
 * change is wanted, `LOOK_UPDATE=1 npm run test:integration:rally -- look-<map>` rewrites the file (say so in the PR). Run
 * it on the Node major the CI uses (the file records it): float hashes can differ in the last bits between majors.
 */

// (the sign and plate textures draw on a canvas: none here, a context that draws nothing)
const noCtx: unknown = new Proxy(
  {},
  {
    get: (_, p) =>
      p === 'measureText'
        ? (t: string) => ({ width: t.length * 10 })
        : p === 'createImageData'
          ? (w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4),
            })
          : p === 'getImageData'
            ? (_x: number, _y: number, w: number, h: number) => ({
                data: new Uint8ClampedArray(w * h * 4),
              })
            : () => noCtx,
    set: () => true,
  },
);

type Hash = ReturnType<typeof createHash>;
const feed = (h: Hash, p: string | ArrayBufferView) =>
  typeof p === 'string'
    ? h.update(p)
    : h.update(Buffer.from(p.buffer, p.byteOffset, p.byteLength));
const sha = (...parts: (string | ArrayBufferView)[]) => {
  const h = createHash('sha1');
  for (const p of parts) feed(h, p);
  return h.digest('hex').slice(0, 16);
};

/**
 * A shader patch's source as written: the bundler names an imported binding after its module (`(0, _mod.f)`,
 * `_mod__IMPORTED_MODULE_3__.X`), so moving code between files would change the hash with nothing drawn differently.
 */
const srcOf = (t: string) =>
  t
    .replace(/\(0,\s*[\w$]+\.([\w$]+)\)/g, '$1')
    .replace(
      /\b[\w$]*(?:IMPORTED_MODULE|_import_|__rspack)[\w$]*\.([\w$]+)/g,
      '$1',
    );

/** A material's look: type, colours, the numbers and flags that change shading, its maps and shader patches. */
const matSig = (m: Material): string => {
  const r = m as unknown as Record<string, unknown>;
  const parts: string[] = [m.type, m.name];
  for (const k of ['color', 'emissive', 'specularColor', 'sheenColor'])
    parts.push(
      `${k}=${(r[k] as { getHexString?: () => string } | undefined)?.getHexString?.() ?? '-'}`,
    );
  for (const k of [
    'roughness',
    'metalness',
    'opacity',
    'alphaTest',
    'emissiveIntensity',
    'envMapIntensity',
    'aoMapIntensity',
    'normalScale',
    'polygonOffsetFactor',
    'polygonOffsetUnits',
    'side',
    'blending',
  ]) {
    const v = r[k];
    parts.push(
      `${k}=${typeof v === 'number' ? v.toFixed(4) : v && typeof v === 'object' && 'x' in v && 'y' in v ? `${Number(v.x).toFixed(4)},${Number(v.y).toFixed(4)}` : '-'}`,
    );
  }
  for (const k of [
    'transparent',
    'vertexColors',
    'depthWrite',
    'depthTest',
    'polygonOffset',
    'flatShading',
    'fog',
    'toneMapped',
    'alphaToCoverage',
  ])
    parts.push(`${k}=${r[k]}`);
  for (const k of [
    'map',
    'normalMap',
    'roughnessMap',
    'alphaMap',
    'emissiveMap',
    'aoMap',
    'metalnessMap',
  ]) {
    const t = r[k] as
      | {
          name?: string;
          repeat?: { x: number; y: number };
          offset?: { x: number; y: number };
        }
      | null
      | undefined;
    parts.push(
      `${k}=${t ? `${t.name ?? ''}:${t.repeat?.x.toFixed(4)},${t.repeat?.y.toFixed(4)}:${t.offset?.x.toFixed(4)},${t.offset?.y.toFixed(4)}` : '-'}`,
    );
  }
  parts.push(
    `obc=${sha(srcOf((r.onBeforeCompile as (() => void) | undefined)?.toString() ?? ''))}`,
  );
  let key: string;
  try {
    key = String(
      (r.customProgramCacheKey as (() => string) | undefined)?.call(m) ?? '',
    );
  } catch {
    key = 'throws';
  }
  parts.push(`key=${sha(srcOf(key))}`);
  return parts.join(' ');
};

/** The top-level group a mesh belongs to (its first named ancestor below the road group). */
const groupOf = (o: Object3D, root: Object3D): string => {
  let q: Object3D = o;
  while (q.parent && q.parent !== root) q = q.parent;
  return q.name || q.type;
};

export type LookPrint = {
  length: number;
  /** Per top-level road group: meshes, triangles, hash. */
  road: Record<string, string>;
  ground: string;
  tiles: string;
  scatter: string;
};

/** The fingerprint of one map (its first stage). `detail` collects one line per road mesh (part hashes), by group. */
export function lookPrint(
  map: MapDef,
  detail?: Map<string, string[]>,
): LookPrint {
  const world = new World(map);
  const L = world.road.length;
  // ground: 1 m heightfield chunks every 400 m (heights, normals, the ground look)
  const hf = world.heightfield;
  const cs = hf.chunkSize;
  const ground = createHash('sha1');
  const seen = new Set<string>();
  for (let d = 0; d <= L; d += 400) {
    const a = world.road.at(d);
    const k = `${Math.floor(a.x / cs)},${Math.floor(a.z / cs)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const c = hf.chunk(
      Math.floor(a.x / cs),
      Math.floor(a.z / cs),
    ) as unknown as Record<string, unknown>;
    feed(ground, k);
    for (const key of Object.keys(c).sort()) {
      const v = c[key];
      if (ArrayBuffer.isView(v)) {
        feed(ground, key);
        feed(ground, v);
      }
    }
  }
  // coarse terrain tiles as drawn (4 m step, 256 m) every 1 500 m
  const tiles = createHash('sha1');
  for (let d = 0; d <= L; d += 1500) {
    const a = world.road.at(d);
    const x0 = Math.floor(a.x / 256) * 256;
    const z0 = Math.floor(a.z / 256) * 256;
    const nx = 65;
    const pos = new Float32Array(nx * nx * 3);
    const nor = new Float32Array(nx * nx * 3);
    const spl = new Uint8Array(nx * nx * 4);
    const g = new TerrainGrid(world.gen, x0, z0, 4, nx, nx);
    g.heights(0, nx + 2);
    g.vertices(0, nx, pos, nor, spl);
    feed(tiles, `${x0},${z0}`);
    for (const v of [pos, nor, spl]) feed(tiles, v);
  }
  // scatter: the chunks under the road every 600 m (trees, plants, rocks: every instance's numbers)
  const scatter = world.scatter;
  const sc = scatter.chunkSize;
  const keys = new Set<string>();
  for (let d = 0; d <= L; d += 600) {
    const m = world.road.at(d);
    keys.add(`${Math.floor(m.x / sc)},${Math.floor(m.z / sc)}`);
  }
  const scat = createHash('sha1');
  for (const k of [...keys].sort()) {
    const [cx, cz] = k.split(',').map(Number);
    feed(scat, k);
    for (const i of [
      ...scatter.chunk(cx, cz).instances,
      ...scatter.detail(cx, cz),
    ]) {
      const r = i as unknown as Record<string, unknown>;
      const parts: string[] = [];
      for (const key of Object.keys(r).sort()) {
        const v = r[key];
        if (typeof v === 'number') parts.push(`${key}=${v.toFixed(4)}`);
        else if (typeof v === 'string' || typeof v === 'boolean')
          parts.push(`${key}=${v}`);
      }
      feed(scat, parts.join('|') + ';');
    }
  }
  // the road group: every mesh's geometry, transform, flags and materials, grouped by its top-level group
  const road = buildRoadMesh(world);
  road.updateMatrixWorld(true);
  const groups = new Map<string, { h: Hash; n: number; tris: number }>();
  road.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const name = groupOf(m, road);
    let gr = groups.get(name);
    if (!gr) groups.set(name, (gr = { h: createHash('sha1'), n: 0, tris: 0 }));
    const g = m.geometry;
    feed(gr.h, m.name);
    for (const a of Object.keys(g.attributes).sort()) {
      feed(gr.h, a);
      feed(gr.h, (g.attributes[a] as BufferAttribute).array as Float32Array);
    }
    if (g.index) feed(gr.h, g.index.array as Uint32Array);
    const im = m as unknown as InstancedMesh;
    if (im.isInstancedMesh) {
      feed(gr.h, `count=${im.count}`);
      feed(
        gr.h,
        (im.instanceMatrix.array as Float32Array).subarray(0, im.count * 16),
      );
      if (im.instanceColor)
        feed(
          gr.h,
          (im.instanceColor.array as Float32Array).subarray(0, im.count * 3),
        );
    }
    feed(gr.h, new Float32Array(m.matrixWorld.elements));
    feed(
      gr.h,
      `${m.castShadow}|${m.receiveShadow}|${m.renderOrder}|${m.visible}|${m.frustumCulled}`,
    );
    for (const mat of Array.isArray(m.material) ? m.material : [m.material])
      feed(gr.h, matSig(mat));
    if (detail) {
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const at = Object.keys(g.attributes)
        .sort()
        .map(
          (a) =>
            `${a}:${sha((g.attributes[a] as BufferAttribute).array as Float32Array)}`,
        );
      const lines = detail.get(name) ?? [];
      lines.push(
        `${m.name || '-'} ${at.join(' ')} index:${g.index ? sha(g.index.array as Uint32Array) : '-'} world:${sha(new Float32Array(m.matrixWorld.elements))} mat:${sha(mats.map(matSig).join('/'))}`,
      );
      detail.set(name, lines);
    }
    gr.n++;
    gr.tris +=
      (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3;
  });
  const roadOut: Record<string, string> = {};
  for (const name of [...groups.keys()].sort()) {
    const gr = groups.get(name)!;
    roadOut[name] =
      `${gr.n} meshes ${gr.tris} tris ${gr.h.digest('hex').slice(0, 16)}`;
  }
  return {
    length: +L.toFixed(2),
    road: roadOut,
    ground: ground.digest('hex').slice(0, 16),
    tiles: tiles.digest('hex').slice(0, 16),
    scatter: scat.digest('hex').slice(0, 16),
  };
}

/** One map's look test: its pieces equal the stored fingerprint (`LOOK_UPDATE=1` rewrites it). */
export function describeLook(map: MapDef): void {
  test(`${map.id}: drawn pieces equal the stored fingerprint`, async () => {
    await loadVehicles(...VEHICLE_GROUPS);
    rs.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      noCtx as never,
    );
    // (from the repo root: the test runner bundles the test files)
    const file = join(
      process.cwd(),
      'integration-tests/rally/look',
      `${map.id}.json`,
    );
    const detail = new Map<string, string[]>();
    const got = lookPrint(map, detail);
    // (the hashes take floats bit for bit, and another Node major can round a few last bits differently: the files are
    // made on the Node the CI runs)
    const node = Number(process.versions.node.split('.')[0]);
    if (process.env.LOOK_UPDATE || !existsSync(file)) {
      writeFileSync(file, `${JSON.stringify({ node, ...got }, null, 2)}\n`);
      if (!process.env.LOOK_UPDATE)
        throw new Error(`no fingerprint for ${map.id}: wrote ${file}`);
      return;
    }
    const { node: madeOn, ...want } = JSON.parse(
      readFileSync(file, 'utf8'),
    ) as LookPrint & { node: number };
    if (madeOn !== node && JSON.stringify(got) !== JSON.stringify(want))
      throw new Error(
        `${map.id}: the fingerprint was made on Node ${madeOn} and this is Node ${node}; run it on Node ${madeOn}`,
      );
    // (on a mismatch, each changed road group's meshes part by part, to compare with a run elsewhere)
    for (const [name, v] of Object.entries(got.road))
      if (want.road[name] !== v)
        console.log(
          `${map.id} ${name}:\n${(detail.get(name) ?? []).slice(0, 120).join('\n')}`,
        );
    expect(got).toEqual(want);
  }, 600_000);
}
