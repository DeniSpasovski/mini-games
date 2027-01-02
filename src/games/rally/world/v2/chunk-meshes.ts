/**
 * A chunk of the network's paving (net-chunks.ts) as plain arrays, and the meshes made of them: a worker builds the arrays
 * (world/terrain-worker.ts), the page only uploads them.
 */
import { type BufferGeometry, Group, Mesh } from 'three';
import type { World } from '../world';
import { drawNetwork } from './mesh';
import { type MatId, Parts, tileMesh, Tiles } from './mesh-base';
import { earthMaterial, mudTracksMesh } from './mud-tracks';
import { netChunks } from './net-chunks';
import {
  geometryBuffers,
  type PackedGeometry,
  packGeometry,
  unpackGeometry,
} from './net-geometry';
import { filmMesh, turnMaterial, turnTracksMesh } from './turn-tracks';

/** One mesh: its name (`net:` + the tile's material, or a film's) and its geometry. */
export interface ChunkMesh extends PackedGeometry {
  name: string;
  renderOrder: number;
}

const FILMS = new Map([
  ['turnTracks', turnMaterial],
  ['mudTracks', earthMaterial],
]);

const packed = (m: Mesh<BufferGeometry>): ChunkMesh => ({
  name: m.name,
  renderOrder: m.renderOrder,
  ...packGeometry(m.geometry),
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
  const parts = new Parts(net.stained);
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

export const chunkBuffers: (list: ChunkMesh[]) => ArrayBuffer[] =
  geometryBuffers;

/** The mesh of its arrays. */
export function chunkMesh(m: ChunkMesh): Mesh {
  const { name, renderOrder } = m;
  const g = unpackGeometry(m);
  const material = FILMS.get(name);
  return material
    ? filmMesh({ name, material, renderOrder }, g)
    : tileMesh(name.slice('net:'.length) as MatId, g);
}
