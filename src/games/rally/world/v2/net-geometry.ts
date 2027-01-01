/**
 * What the network draws, before it has materials: `drawNetwork`'s geometries and barrier pieces (mesh.ts `netGeometry`).
 * No canvas is needed for it, so a worker can make it (world/terrain-worker.ts) while the page loads other things; the
 * page then only gives it its materials (`netMeshes`).
 */
import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three';
import type { Plate } from '../../engine/structure-textures';
import type { MatId, PartId, PieceSet } from './mesh-base';
import type { PackedEdges } from './worn-edges';

/** A gravel piece's look: the way whose relief it has (its index), the map's side stone, or v1's gravel. */
export type GravelOf = number | 'side' | 'plain';

/** `G`: BufferGeometry, or its arrays on their way out of a worker. */
export interface NetGeometry<G = BufferGeometry> {
  gravel: [GravelOf, G][];
  paving: [MatId, G][];
  parts: [PartId, G][];
  plates: [Plate, G][];
  /** The barrier pieces' models, and their batches. */
  models: [string, G][];
  pieces: PieceSet[];
  /** Out of a worker: the worn edges it laid (`WornEdges.take`). */
  edges?: PackedEdges[];
}

export interface PackedGeometry {
  attributes: Record<string, { array: Float32Array; size: number }>;
  index?: Uint32Array | Uint16Array;
  sphere?: [number, number, number, number];
}

export function packGeometry(g: BufferGeometry): PackedGeometry {
  const s = g.boundingSphere;
  return {
    attributes: Object.fromEntries(
      Object.entries(g.attributes).map(([k, a]) => [
        k,
        { array: a.array as Float32Array, size: a.itemSize },
      ]),
    ),
    index: g.index?.array as Uint32Array | undefined,
    sphere: s ? [s.center.x, s.center.y, s.center.z, s.radius] : undefined,
  };
}

export function unpackGeometry(p: PackedGeometry): BufferGeometry {
  const g = new BufferGeometry();
  for (const [k, { array, size }] of Object.entries(p.attributes))
    g.setAttribute(k, new BufferAttribute(array, size));
  if (p.index) g.setIndex(new BufferAttribute(p.index, 1));
  if (p.sphere) {
    const [x, y, z, r] = p.sphere;
    g.boundingSphere = new Sphere(new Vector3(x, y, z), r);
  } else g.computeBoundingSphere();
  return g;
}

/** The arrays' buffers, to hand over without a copy. */
export const geometryBuffers = (list: PackedGeometry[]): ArrayBuffer[] =>
  list.flatMap((m) =>
    [m.index, ...Object.values(m.attributes).map((a) => a.array)].flatMap(
      (a) => (a ? [a.buffer as ArrayBuffer] : []),
    ),
  );

function mapped<A, B>(n: NetGeometry<A>, f: (g: A) => B): NetGeometry<B> {
  const each = <K>(list: [K, A][]) => list.map(([k, g]): [K, B] => [k, f(g)]);
  return {
    gravel: each(n.gravel),
    paving: each(n.paving),
    parts: each(n.parts),
    plates: each(n.plates),
    models: each(n.models),
    pieces: n.pieces,
    edges: n.edges,
  };
}

/** The network's geometry as plain arrays, and their buffers. */
export function packNetwork(n: NetGeometry): {
  network: NetGeometry<PackedGeometry>;
  buffers: ArrayBuffer[];
} {
  const all: PackedGeometry[] = [];
  const network = mapped(n, (g) => {
    const p = packGeometry(g);
    all.push(p);
    return p;
  });
  const edges = (n.edges ?? []).flatMap((e) =>
    e.runs.map((r) => r.buffer as ArrayBuffer),
  );
  return { network, buffers: [...geometryBuffers(all), ...edges] };
}

export const unpackNetwork = (n: NetGeometry<PackedGeometry>): NetGeometry =>
  mapped(n, unpackGeometry);
