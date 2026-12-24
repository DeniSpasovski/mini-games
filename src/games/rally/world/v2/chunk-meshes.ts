/**
 * A chunk of the network's paving (net-chunks.ts) as plain arrays, and the meshes made of them: a worker builds the arrays
 * (world/terrain-worker.ts), the page only uploads them.
 */
import { BufferAttribute, BufferGeometry, Group, Mesh } from 'three';
import type { World } from '../world';
import { drawNetwork } from './mesh';
import { type MatId, Parts, tileMesh, Tiles } from './mesh-base';
import { earthMaterial, mudTracksMesh } from './mud-tracks';
import { netChunks } from './net-chunks';
import { filmMesh, turnMaterial, turnTracksMesh } from './turn-tracks';

/** One mesh: its name (`net:` + the tile's material, or a film's) and its geometry. */
export interface ChunkMesh {
  name: string;
  renderOrder: number;
  attributes: Record<string, { array: Float32Array; size: number }>;
  index: Uint32Array | Uint16Array;
}

const FILMS = new Map([
  ['turnTracks', turnMaterial],
  ['mudTracks', earthMaterial],
]);

const packed = (m: Mesh<BufferGeometry>): ChunkMesh => ({
  name: m.name,
  renderOrder: m.renderOrder,
  attributes: Object.fromEntries(
    Object.entries(m.geometry.attributes).map(([k, a]) => [
      k,
      { array: a.array as Float32Array, size: a.itemSize },
    ]),
  ),
  index: m.geometry.index!.array as Uint32Array,
});

/** Chunk `i`'s meshes as arrays. Each `yield` is a place to stop for a frame. */
export function* chunkArrays(
  world: World,
  i: number,
): Generator<void, ChunkMesh[]> {
  const { net, netField: field } = world.gen;
  const chunk = net && netChunks(net)?.far[i];
  if (!chunk || !field) return [];
  const tiles = new Tiles(Infinity);
  const parts = new Parts();
  yield* drawNetwork(world, net, field, tiles, parts, chunk.part);
  // (no materials here: a worker has no canvas to paint them on)
  const road = new Group();
  const paving = new Group();
  paving.name = 'net';
  road.add(paving);
  for (const [id, g] of tiles.geometries(net.drape)) {
    const m = new Mesh(g);
    m.name = `net:${id}`;
    paving.add(m);
  }
  yield;
  return [
    ...(paving.children as Mesh<BufferGeometry>[]),
    ...(turnTracksMesh(world, road) as Mesh<BufferGeometry>[]),
    ...(mudTracksMesh(world, road) as Mesh<BufferGeometry>[]),
  ].map(packed);
}

/** The arrays' buffers, to hand over without a copy. */
export const chunkBuffers = (list: ChunkMesh[]): ArrayBuffer[] =>
  list.flatMap((m) =>
    [m.index, ...Object.values(m.attributes).map((a) => a.array)].map(
      (a) => a.buffer as ArrayBuffer,
    ),
  );

/** The mesh of its arrays. */
export function chunkMesh(m: ChunkMesh): Mesh {
  const { name, renderOrder } = m;
  const g = new BufferGeometry();
  for (const [k, { array, size }] of Object.entries(m.attributes))
    g.setAttribute(k, new BufferAttribute(array, size));
  g.setIndex(new BufferAttribute(m.index, 1));
  g.computeBoundingSphere();
  const material = FILMS.get(name);
  return material
    ? filmMesh({ name, material, renderOrder }, g)
    : tileMesh(name.slice('net:'.length) as MatId, g);
}
