import { DoubleSide, type Material, type Mesh, type Object3D } from 'three';
import type { World } from './world';
import { newRoadQuery, type Road } from './road';

/**
 * Road mesh inspector (the map viewer's "Road mesh" layer, rally DETAILS.md "Map viewer"): how the drawn road is put
 * together and where it is broken. `collectRoadPieces` reads the road group (before `batchRoad` merges it) into one
 * piece per mesh; `inspectRoad` lists the problems: cracks inside a piece, paving pieces that meet without joining,
 * steps and flicker between them, ground through the asphalt, holes, steep slivers and faces drawn upside down. It only
 * finds and shows: it changes nothing. DOM-free (tests run it in node).
 */

export type PieceKind =
  'stage' | 'network' | 'landmark' | 'paint' | 'island' | 'other';

export interface RoadPiece {
  /** Unique within the road: the mesh's name (a group's id for an unnamed one), `#n` for the second and later. */
  name: string;
  kind: PieceKind;
  /** The road group's names down to the mesh ("net > net:road:road"). */
  path: string;
  /** Drawn from both sides (a face drawn upside down still shows). */
  doubleSided: boolean;
  /** World x, y, z per vertex. */
  positions: Float32Array;
  /** Three vertices a triangle. */
  indices: Uint32Array;
}

export type IssueKind =
  | 'crack'
  | 'unjoined'
  | 'step'
  | 'overlap'
  | 'ground'
  | 'hole'
  | 'sliver'
  | 'flipped';

/** The kinds, in the order they are listed when two issues are equally bad. */
export const ISSUE_KINDS: IssueKind[] = [
  'crack',
  'unjoined',
  'step',
  'overlap',
  'ground',
  'hole',
  'sliver',
  'flipped',
];

export interface RoadIssue {
  kind: IssueKind;
  /** Where it is worst (world m). */
  x: number;
  y: number;
  z: number;
  /** Stage road metre and offset (+ = left of the stage's direction); NaN off the stage road. */
  along: number;
  lateral: number;
  /**
   * How big: crack, step, ground, sliver = the worst gap / height (m); unjoined = the length of the seam that does not
   * join (m); overlap, hole, flipped = the area (m²).
   */
  size: number;
  /** The pieces' names, sorted. */
  pieces: string[];
}

export interface InspectBox {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface InspectOptions {
  /** The ground as drawn (`drawnGroundAt`): without it no `ground` check. */
  groundAt?: (x: number, z: number) => number;
  /** For `along` / `lateral`. */
  stageRoad?: Road;
  /** Only this part of the map (issues whose worst point lies in it); default every piece. */
  box?: InspectBox;
}

// --- thresholds ----------------------------------------------------------------------------------------------------
/** A crack: two open edges of one piece alongside each other (within this in plan, m) ... */
export const CRACK_REACH = 0.05;
/** ... further apart than this (gap or height, m). Vertices closer than this are one vertex. */
export const CRACK_GAP = 0.001;
/** Two pieces' edges this close (m, in 3D) are joined. */
export const JOIN_GAP = 0.001;
/** An open paving edge with another paving piece this close (m, in plan) or under / over it does not join it. */
export const UNJOINED_REACH = 0.3;
/** Two pieces' heights where they meet differ by more than this: a step (m). */
export const STEP_MIN = 0.01;
/** Two paving surfaces closer than this (m) ... */
export const OVERLAP_GAP = 0.02;
/** ... over more than this (m²) flicker (overlap). */
export const OVERLAP_AREA = 0.05;
/** Drawn ground more than this above the top paving (m) ... */
export const GROUND_MIN = 0.002;
/** ... at least this far in from the paving's edge (m). */
export const GROUND_INSET = 0.3;
/** The plan grid the surfaces are sampled on (m). */
export const SAMPLE_STEP = 0.1;
/** A spot with no paving and paving within this (m) on opposite sides: a hole. */
export const HOLE_REACH = 0.5;
/** A paving triangle steeper than this (normal y) ... */
export const SLIVER_NY = 0.5;
/** ... and taller than this (m), standing between two paving surfaces: a sliver. */
export const SLIVER_MIN = 0.01;
/** Open edges are sampled this far apart (m). */
export const EDGE_STEP = 0.1;
/** Problems of one kind between the same pieces closer than this (m) are one issue. */
export const CLUSTER_REACH = 1;
/** `clipPieces`: triangles this far round the box are kept (m); more than the reach of any check. */
export const CLIP_MARGIN = 4;
/** A triangle whose normal y is above this is a surface (its top), below minus this one facing down. */
const UP_NY = 0.5;
/** How far a flipped face looks for its own piece's top over it (a slab's underside is not flipped, m). */
const SLAB_DEPTH = 3;
/** How bad each kind is at this size (ranks the list: size / scale). */
const BAD_AT: Record<IssueKind, number> = {
  crack: 0.01,
  unjoined: 2,
  step: 0.05,
  overlap: 1,
  ground: 0.05,
  hole: 0.25,
  sliver: 0.1,
  flipped: 0.25,
};
/** The sample grid sits off round numbers, so a seam on a whole metre never runs through a row of samples. */
const GRID_SHIFT = 0.0013;

// --- pieces ----------------------------------------------------------------------------------------------------------
/** Road sub-groups that are not landmarks: their meshes are what the group names. */
const SYSTEM_GROUPS = new Set([
  'net',
  'paths',
  'plazas',
  'gore',
  'buildings',
  'kew-buildings',
  'barriers',
  'bridges',
  'cut-walls',
  'rock-cuts',
  'railways',
  'street-detail',
  'road-markings',
  'markings',
  'stage-signs',
  'culverts',
  'aerialways',
]);
/** The network's meshes that are not paving (`world/v2/mesh.ts` names): structures, kerbs, walks, dirt, grass. */
const NETWORK_OTHER =
  /^net:(part:|kerb|edgeKerb|sidewalk|underWalk|kerbDirt|vergeDirt|lawn|island|wear)/;

/** Paving: what a car drives on, and what must join. */
export const isPaving = (k: PieceKind): boolean =>
  k === 'stage' || k === 'network' || k === 'landmark';

/** A piece whose top counts as covered ground (not a hole): paving, islands, kerbs, sidewalks, gravel. */
const covers = (p: RoadPiece): boolean =>
  isPaving(p.kind) ||
  p.kind === 'island' ||
  (p.kind === 'other' && /kerb|sidewalk|walk|gravel|lawn/i.test(p.name));

function kindOf(m: Mesh, top: Object3D | null, road: Object3D): PieceKind {
  const n = m.name;
  const g = top?.name ?? '';
  if (/paint|marking/.test(n) || g === 'road-markings' || g === 'markings')
    return 'paint';
  // (a landmark's `solid`: its kerbs, walls and furniture, even round an island)
  if (/solid/.test(n)) return 'other';
  if (/island|lawn/.test(n)) return 'island';
  if (m.parent === road) return n ? 'other' : 'stage';
  if (g === 'net') {
    if (n === 'net:stage') return 'stage';
    return n.startsWith('net:') && !NETWORK_OTHER.test(n) ? 'network' : 'other';
  }
  if (g === 'paths' || g === 'plazas' || g === 'gore') return 'network';
  if (!SYSTEM_GROUPS.has(g) && /asphalt|ground|paving/.test(n))
    return 'landmark';
  return 'other';
}

/**
 * The road group's meshes as pieces, in world space: call it before `batchRoad` (world/static-batch.ts) merges them
 * and their names are lost. Instanced meshes (props) and the network's coarser far levels are left out.
 */
export function collectRoadPieces(
  road: Object3D,
  /** Filled with each piece's mesh, in the same order (the map viewer recolours them). */
  meshes?: Mesh[],
): RoadPiece[] {
  road.updateMatrixWorld(true);
  const out: RoadPiece[] = [];
  const seen = new Map<string, number>();
  road.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || 'isInstancedMesh' in m || 'isBatchedMesh' in m) return;
    if (/lod[1-9]/.test(m.name) || !m.visible) return;
    const g = m.geometry;
    const pos = g.attributes.position;
    if (!pos || pos.count < 3) return;
    const path: string[] = [];
    let top: Object3D | null = null;
    for (let q: Object3D | null = m; q && q !== road; q = q.parent) {
      path.unshift(q.name || q.type);
      top = q;
    }
    if (top === m) top = null;
    const kind = kindOf(m, top, road);
    const base =
      m.name ||
      (kind === 'stage' ? 'stage road' : (top?.name ?? 'mesh')) ||
      'mesh';
    const k = seen.get(base) ?? 0;
    seen.set(base, k + 1);
    const e = m.matrixWorld.elements;
    const positions = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      positions[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
      positions[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      positions[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    let indices: Uint32Array;
    if (g.index) indices = Uint32Array.from(g.index.array as ArrayLike<number>);
    else {
      indices = new Uint32Array(pos.count - (pos.count % 3));
      for (let i = 0; i < indices.length; i++) indices[i] = i;
    }
    // (a group draw range: only what is drawn)
    const start = Math.max(0, g.drawRange.start);
    const count = Math.min(indices.length - start, g.drawRange.count);
    if (start > 0 || count < indices.length)
      indices = indices.slice(start, start + count - (count % 3));
    // (the mirror of a negative scale flips every face)
    const det =
      e[0] * (e[5] * e[10] - e[6] * e[9]) -
      e[4] * (e[1] * e[10] - e[2] * e[9]) +
      e[8] * (e[1] * e[6] - e[2] * e[5]);
    if (det < 0)
      for (let i = 0; i < indices.length; i += 3) {
        const t = indices[i + 1];
        indices[i + 1] = indices[i + 2];
        indices[i + 2] = t;
      }
    meshes?.push(m);
    out.push({
      name: k ? `${base} #${k + 1}` : base,
      kind,
      path: path.join(' > '),
      doubleSided: [m.material]
        .flat()
        .some((mt) => (mt as Material).side === DoubleSide),
      positions,
      indices,
    });
  });
  return out;
}

/** The ground as the terrain renderer draws it near the road (LOD 0): the 1 m heightfield less the cut under road slabs, at
 * its vertices, split as `Heightfield.height` splits a cell. */
export function drawnGroundAt(world: World): (x: number, z: number) => number {
  const hf = world.heightfield;
  const cell = hf.cell;
  const sink = world.gen.sink;
  const at = new Map<number, number>();
  const v = (i: number, j: number): number => {
    const k = (i + 1048576) * 2097152 + (j + 1048576);
    let h = at.get(k);
    if (h === undefined) {
      const x = i * cell;
      const z = j * cell;
      h = hf.height(x, z) - (sink ? sink(x, z) : 0);
      at.set(k, h);
    }
    return h;
  };
  return (x, z) => {
    const lx = x / cell;
    const lz = z / cell;
    const i = Math.floor(lx);
    const j = Math.floor(lz);
    const fx = lx - i;
    const fz = lz - j;
    const h00 = v(i, j);
    const h11 = v(i + 1, j + 1);
    if (fx > fz) {
      const h10 = v(i + 1, j);
      return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
    }
    const h01 = v(i, j + 1);
    return h00 + (h11 - h01) * fx + (h01 - h00) * fz;
  };
}

// --- the index -------------------------------------------------------------------------------------------------------
const TRI = 4194304; // (2^22: piece * TRI + triangle)
const key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

/** A piece's triangles: normal y and plan bounds; its welded vertices and the open edges of its top. */
interface PieceData {
  ny: Float32Array;
  /** Per triangle: min x, min z, max x, max z, min y, max y. */
  box: Float32Array;
  /** Open edges of the up-facing surface: vertex a, vertex b (original indices). */
  open: Uint32Array;
  /** Per open edge: the plan direction into its surface (x, z). */
  inward: Float32Array;
}

interface Index {
  pieces: RoadPiece[];
  data: PieceData[];
  cover: boolean[];
  /** 1 m cells -> piece * TRI + triangle, for non-vertical triangles. */
  tris: Map<number, number[]>;
  /** ... and the vertical faces. */
  faces: Map<number, number[]>;
  /** 1 m cells -> piece * TRI + open edge, for open edges of cover pieces. */
  edges: Map<number, number[]>;
}

const cache = new WeakMap<RoadPiece[], Index>();

function indexOf(pieces: RoadPiece[]): Index {
  let ix = cache.get(pieces);
  if (ix) return ix;
  const tris = new Map<number, number[]>();
  const faces = new Map<number, number[]>();
  const edges = new Map<number, number[]>();
  const add = (m: Map<number, number[]>, k: number, v: number) => {
    const l = m.get(k);
    if (l) l.push(v);
    else m.set(k, [v]);
  };
  const data: PieceData[] = [];
  const cover = pieces.map(covers);
  pieces.forEach((p, pi) => {
    const P = p.positions;
    const I = p.indices;
    const T = I.length / 3;
    const ny = new Float32Array(T);
    const box = new Float32Array(T * 6);
    // welded vertices (CRACK_GAP): a vertex drawn twice at one place is one
    const weld = new Uint32Array(P.length / 3);
    const at = new Map<string, number>();
    for (let v = 0; v < weld.length; v++) {
      const k = `${Math.round(P[v * 3] / CRACK_GAP)},${Math.round(P[v * 3 + 1] / CRACK_GAP)},${Math.round(P[v * 3 + 2] / CRACK_GAP)}`;
      const w = at.get(k);
      weld[v] = w ?? v;
      if (w === undefined) at.set(k, v);
    }
    const edgeCount = new Map<number, number>();
    const edgeOf = new Map<number, [number, number, number]>();
    const n = weld.length;
    for (let t = 0; t < T; t++) {
      const a = I[t * 3] * 3;
      const b = I[t * 3 + 1] * 3;
      const c = I[t * 3 + 2] * 3;
      const ux = P[b] - P[a];
      const uy = P[b + 1] - P[a + 1];
      const uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a];
      const vy = P[c + 1] - P[a + 1];
      const vz = P[c + 2] - P[a + 2];
      const nx = uy * vz - uz * vy;
      const nyy = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, nyy, nz);
      ny[t] = len > 0 ? nyy / len : 0;
      const o = t * 6;
      box[o] = Math.min(P[a], P[b], P[c]);
      box[o + 1] = Math.min(P[a + 2], P[b + 2], P[c + 2]);
      box[o + 2] = Math.max(P[a], P[b], P[c]);
      box[o + 3] = Math.max(P[a + 2], P[b + 2], P[c + 2]);
      box[o + 4] = Math.min(P[a + 1], P[b + 1], P[c + 1]);
      box[o + 5] = Math.max(P[a + 1], P[b + 1], P[c + 1]);
      // (vertical faces cover no plan area)
      const to = Math.abs(ny[t]) > 1e-4 ? tris : faces;
      for (let j = Math.floor(box[o + 1]); j <= Math.floor(box[o + 3]); j++)
        for (let i = Math.floor(box[o]); i <= Math.floor(box[o + 2]); i++)
          add(to, key(i, j), pi * TRI + t);
      if (ny[t] > UP_NY)
        for (let e = 0; e < 3; e++) {
          const va = I[t * 3 + e];
          const vb = I[t * 3 + ((e + 1) % 3)];
          const vc = I[t * 3 + ((e + 2) % 3)];
          const wa = weld[va];
          const wb = weld[vb];
          if (wa === wb) continue;
          const k = wa < wb ? wa * n + wb : wb * n + wa;
          edgeCount.set(k, (edgeCount.get(k) ?? 0) + 1);
          edgeOf.set(k, [va, vb, vc]);
        }
    }
    const open: number[] = [];
    const inward: number[] = [];
    for (const [k, c] of edgeCount) {
      if (c !== 1) continue;
      const [va, vb, vc] = edgeOf.get(k)!;
      open.push(va, vb);
      // (the side of the edge its triangle lies on)
      const ex = P[vb * 3] - P[va * 3];
      const ez = P[vb * 3 + 2] - P[va * 3 + 2];
      const l = Math.hypot(ex, ez) || 1;
      let nx = -ez / l;
      let nz = ex / l;
      if (
        nx * (P[vc * 3] - P[va * 3]) + nz * (P[vc * 3 + 2] - P[va * 3 + 2]) <
        0
      ) {
        nx = -nx;
        nz = -nz;
      }
      inward.push(nx, nz);
    }
    const openArr = Uint32Array.from(open);
    data.push({ ny, box, open: openArr, inward: Float32Array.from(inward) });
    if (!cover[pi]) return;
    for (let e = 0; e < openArr.length / 2; e++) {
      const a = openArr[e * 2] * 3;
      const b = openArr[e * 2 + 1] * 3;
      for (
        let j = Math.floor(Math.min(P[a + 2], P[b + 2]) - UNJOINED_REACH);
        j <= Math.floor(Math.max(P[a + 2], P[b + 2]) + UNJOINED_REACH);
        j++
      )
        for (
          let i = Math.floor(Math.min(P[a], P[b]) - UNJOINED_REACH);
          i <= Math.floor(Math.max(P[a], P[b]) + UNJOINED_REACH);
          i++
        )
          add(edges, key(i, j), pi * TRI + e);
    }
  });
  ix = { pieces, data, cover, tris, faces, edges };
  cache.set(pieces, ix);
  return ix;
}

/** Height of triangle t of piece p over (x, z), or NaN outside it (or edge-on). */
function heightOn(p: RoadPiece, t: number, x: number, z: number): number {
  const P = p.positions;
  const I = p.indices;
  const a = I[t * 3] * 3;
  const b = I[t * 3 + 1] * 3;
  const c = I[t * 3 + 2] * 3;
  const x0 = P[a];
  const z0 = P[a + 2];
  const d1x = P[b] - x0;
  const d1z = P[b + 2] - z0;
  const d2x = P[c] - x0;
  const d2z = P[c + 2] - z0;
  const det = d1x * d2z - d2x * d1z;
  if (Math.abs(det) < 1e-12) return NaN;
  const px = x - x0;
  const pz = z - z0;
  const u = (px * d2z - d2x * pz) / det;
  const v = (d1x * pz - px * d1z) / det;
  const eps = 1e-9;
  if (u < -eps || v < -eps || u + v > 1 + eps) return NaN;
  return P[a + 1] + u * (P[b + 1] - P[a + 1]) + v * (P[c + 1] - P[a + 1]);
}

interface Surface {
  piece: number;
  tri: number;
  y: number;
  ny: number;
}

function surfacesOver(ix: Index, x: number, z: number): Surface[] {
  const out: Surface[] = [];
  const l = ix.tris.get(key(Math.floor(x), Math.floor(z)));
  if (!l) return out;
  for (const v of l) {
    const pi = Math.floor(v / TRI);
    const t = v - pi * TRI;
    const b = ix.data[pi].box;
    if (
      x < b[t * 6] ||
      x > b[t * 6 + 2] ||
      z < b[t * 6 + 1] ||
      z > b[t * 6 + 3]
    )
      continue;
    const y = heightOn(ix.pieces[pi], t, x, z);
    if (!Number.isNaN(y))
      out.push({ piece: pi, tri: t, y, ny: ix.data[pi].ny[t] });
  }
  return out;
}

export interface SurfaceAt {
  piece: string;
  kind: PieceKind | 'ground';
  y: number;
  /** Which way the face points: up, down, or steep (a side face). */
  facing: 'up' | 'down' | 'steep';
  /** Down to the next surface in the list (m); NaN for the last. */
  gap: number;
}

/** Every surface over (x, z), top to bottom, with the drawn ground among them: the map viewer's click read-out. */
export function surfacesAt(
  pieces: RoadPiece[],
  x: number,
  z: number,
  groundAt?: (x: number, z: number) => number,
): SurfaceAt[] {
  const ix = indexOf(pieces);
  const list: SurfaceAt[] = surfacesOver(ix, x, z).map((s) => ({
    piece: pieces[s.piece].name,
    kind: pieces[s.piece].kind,
    y: s.y,
    facing: s.ny > SLIVER_NY ? 'up' : s.ny < -SLIVER_NY ? 'down' : 'steep',
    gap: NaN,
  }));
  if (groundAt)
    list.push({
      piece: 'ground',
      kind: 'ground',
      y: groundAt(x, z),
      facing: 'up',
      gap: NaN,
    });
  list.sort((a, b) => b.y - a.y || a.piece.localeCompare(b.piece));
  for (let i = 0; i + 1 < list.length; i++)
    list[i].gap = list[i].y - list[i + 1].y;
  return list;
}

// --- edges -----------------------------------------------------------------------------------------------------------
export interface PieceEdges {
  /** Segments (x, y, z, x, y, z) of the piece's triangle edges inside its top and of open edges that join a neighbour. */
  joined: Float32Array;
  /** Open edges that join nothing. */
  open: Float32Array;
}

/** Nearest point on segment a-b to p, in plan: [t, plan distance]; t outside 0..1 when p lies past an end. */
function nearestOnSeg(
  P: Float32Array,
  a: number,
  b: number,
  x: number,
  z: number,
): [number, number] {
  const ax = P[a];
  const az = P[a + 2];
  const dx = P[b] - ax;
  const dz = P[b + 2] - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
  const c = Math.max(0, Math.min(1, t));
  return [t, Math.hypot(ax + c * dx - x, az + c * dz - z)];
}

interface EdgeHit {
  piece: number;
  edge: number;
  /** Plan distance and the edge's height at its nearest point. */
  d: number;
  x: number;
  z: number;
  y: number;
  /** 3D distance. */
  d3: number;
  /** |cos| between the two edges' directions in plan. */
  cos: number;
  /** Its surface lies on the far side from this edge's, and it lies on or outside this edge's line. */
  facing: boolean;
}

/**
 * Open edges of cover pieces within `reach` (plan) of (x, y, z) on an edge going (dx, dz) whose surface lies towards
 * (nx, nz).
 */
function edgesNear(
  ix: Index,
  x: number,
  y: number,
  z: number,
  dx: number,
  dz: number,
  nx: number,
  nz: number,
  reach: number,
): EdgeHit[] {
  const out: EdgeHit[] = [];
  const l = ix.edges.get(key(Math.floor(x), Math.floor(z)));
  if (!l) return out;
  for (const v of l) {
    const pi = Math.floor(v / TRI);
    const e = v - pi * TRI;
    const p = ix.pieces[pi];
    const P = p.positions;
    const o = ix.data[pi].open;
    const a = o[e * 2] * 3;
    const b = o[e * 2 + 1] * 3;
    const [t, d] = nearestOnSeg(P, a, b, x, z);
    if (d > reach) continue;
    // (an edge that only ends near this point does not run alongside it: a corner of the next piece is no seam)
    const len = Math.hypot(P[b] - P[a], P[b + 2] - P[a + 2]);
    const slack = len > 0 ? CRACK_GAP / len : 1;
    const along = t >= -slack && t <= 1 + slack;
    const tc = Math.max(0, Math.min(1, t));
    const ey = P[a + 1] + tc * (P[b + 1] - P[a + 1]);
    const ex = P[b] - P[a];
    const ez = P[b + 2] - P[a + 2];
    const el = Math.hypot(ex, ez) || 1;
    const d3 = Math.hypot(d, ey - y);
    // (an end within JOIN_GAP still joins: two edges meeting end to end)
    if (!along && d3 > JOIN_GAP) continue;
    const inw = ix.data[pi].inward;
    const hx = P[a] + tc * (P[b] - P[a]);
    const hz = P[a + 2] + tc * (P[b + 2] - P[a + 2]);
    out.push({
      piece: pi,
      edge: e,
      d,
      x: hx,
      z: hz,
      y: ey,
      d3,
      cos: Math.abs((ex * dx + ez * dz) / el),
      facing:
        inw[e * 2] * nx + inw[e * 2 + 1] * nz < -0.5 &&
        (hx - x) * nx + (hz - z) * nz <= CRACK_GAP,
    });
  }
  return out;
}

/**
 * Nothing shows between a point on open edge `e` of piece `pi` and the one across from it: other paving lies there at
 * their level (a lap), or a face of the piece closes the height between them (a kerb).
 */
function closed(
  ix: Index,
  pi: number,
  e: number,
  x: number,
  y: number,
  z: number,
  h: EdgeHit,
): boolean {
  const lo = Math.min(h.y, y);
  const hi = Math.max(h.y, y);
  const mx = (x + h.x) / 2;
  const mz = (z + h.z) / 2;
  const P = ix.pieces[pi].positions;
  const I = ix.pieces[pi].indices;
  // (not by the two edges' own triangles)
  const own = [e, h.edge].map((q) => [
    ix.data[pi].open[q * 2],
    ix.data[pi].open[q * 2 + 1],
  ]);
  const at = (a: number, b: number) =>
    [0, 1, 2].every((k) => Math.abs(P[a * 3 + k] - P[b * 3 + k]) < CRACK_GAP);
  const isOwn = (t: number) => {
    const v = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]];
    return own.some((q) => q.every((a) => v.some((b) => at(a, b))));
  };
  for (const s of surfacesOver(ix, mx, mz))
    if (
      s.ny > UP_NY &&
      isPaving(ix.pieces[s.piece].kind) &&
      s.y > lo - OVERLAP_GAP &&
      !(s.piece === pi && isOwn(s.tri))
    )
      return true;
  const cell = key(Math.floor(mx), Math.floor(mz));
  for (const v of [
    ...(ix.tris.get(cell) ?? []),
    ...(ix.faces.get(cell) ?? []),
  ]) {
    const q = Math.floor(v / TRI);
    const t = v - q * TRI;
    if (q !== pi || Math.abs(ix.data[pi].ny[t]) > UP_NY) continue;
    const b = ix.data[pi].box;
    if (
      mx < b[t * 6] - CRACK_REACH ||
      mx > b[t * 6 + 2] + CRACK_REACH ||
      mz < b[t * 6 + 1] - CRACK_REACH ||
      mz > b[t * 6 + 3] + CRACK_REACH
    )
      continue;
    if (b[t * 6 + 4] <= lo + CRACK_GAP && b[t * 6 + 5] >= hi - CRACK_GAP)
      return true;
  }
  return false;
}

type EdgeState = 'joined' | 'crack' | 'open';

/** One sample on an open edge of paving piece `pi`: does it join, crack, or meet another piece without joining? */
function edgeSample(
  ix: Index,
  pi: number,
  e: number,
  x: number,
  y: number,
  z: number,
  dx: number,
  dz: number,
  nx: number,
  nz: number,
): {
  state: EdgeState;
  crack: number;
  /** The nearest other paving piece it meets without joining, its plan gap and height there. */
  other?: { piece: number; gap: number; dh: number };
} {
  let state: EdgeState = 'open';
  let crack = 0;
  let near: { piece: number; gap: number; dh: number } | undefined;
  for (const h of edgesNear(ix, x, y, z, dx, dz, nx, nz, UNJOINED_REACH)) {
    // (only an edge across the gap from this one, its surface on the far side: the two sides of a narrow strip of one
    // piece are no crack)
    if (!h.facing) continue;
    if (h.piece === pi) {
      if (h.edge === e || h.d > CRACK_REACH || h.cos < 0.95) continue;
      if (h.d3 <= CRACK_GAP) {
        if (state === 'open') state = 'joined';
      } else if (h.d3 > crack && !closed(ix, pi, e, x, y, z, h)) {
        crack = h.d3;
        state = 'crack';
      }
      continue;
    }
    if (h.d3 <= JOIN_GAP) {
      if (state === 'open') state = 'joined';
      continue;
    }
    if (!isPaving(ix.pieces[h.piece].kind) || h.cos < 0.7) continue;
    if (!near || h.d < near.gap)
      near = { piece: h.piece, gap: h.d, dh: Math.abs(h.y - y) };
  }
  if (state === 'joined') return { state, crack };
  // another paving piece's top over or under this edge
  for (const s of surfacesOver(ix, x, z)) {
    if (s.piece === pi || s.ny <= UP_NY || !isPaving(ix.pieces[s.piece].kind))
      continue;
    const dh = Math.abs(s.y - y);
    if (dh <= JOIN_GAP) continue; // (an edge lying in the other's surface: joined in all but its vertices)
    if (!near || near.gap > 0 || dh < near.dh)
      near = { piece: s.piece, gap: 0, dh };
  }
  return { state, crack, other: near };
}

/** Each piece's edges for drawing: inner and joined edges, and open edges that join nothing (the "Pieces" view). */
export function pieceEdges(
  pieces: RoadPiece[],
  box?: InspectBox,
): PieceEdges[] {
  const ix = indexOf(pieces);
  return pieces.map((p, pi) => {
    const joined: number[] = [];
    const open: number[] = [];
    const P = p.positions;
    const I = p.indices;
    const d = ix.data[pi];
    if (p.kind === 'other' || p.kind === 'paint')
      return { joined: new Float32Array(), open: new Float32Array() };
    const inBox = (a: number) =>
      !box ||
      (P[a] >= box.minX &&
        P[a] <= box.maxX &&
        P[a + 2] >= box.minZ &&
        P[a + 2] <= box.maxZ);
    const seg = (to: number[], a: number, b: number) =>
      to.push(P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2]);
    // (every edge of the top once: the open ones are drawn below)
    const openSet = new Set<number>();
    const n = P.length / 3;
    for (let e = 0; e < d.open.length / 2; e++)
      openSet.add(
        Math.min(d.open[e * 2], d.open[e * 2 + 1]) * n +
          Math.max(d.open[e * 2], d.open[e * 2 + 1]),
      );
    const done = new Set<number>();
    for (let t = 0; t < I.length / 3; t++) {
      if (d.ny[t] <= UP_NY) continue;
      for (let k = 0; k < 3; k++) {
        const va = I[t * 3 + k];
        const vb = I[t * 3 + ((k + 1) % 3)];
        const ek = Math.min(va, vb) * n + Math.max(va, vb);
        if (openSet.has(ek) || done.has(ek)) continue;
        done.add(ek);
        if (inBox(va * 3)) seg(joined, va * 3, vb * 3);
      }
    }
    for (let e = 0; e < d.open.length / 2; e++) {
      const a = d.open[e * 2] * 3;
      const b = d.open[e * 2 + 1] * 3;
      if (!inBox(a) && !inBox(b)) continue;
      const len = Math.hypot(P[b] - P[a], P[b + 2] - P[a + 2]);
      const dx = (P[b] - P[a]) / (len || 1);
      const dz = (P[b + 2] - P[a + 2]) / (len || 1);
      const k = Math.max(1, Math.ceil(len / 0.5));
      let joinedN = 0;
      for (let s = 0; s <= k; s++) {
        const f = s / k;
        const st = edgeSample(
          ix,
          pi,
          e,
          P[a] + f * (P[b] - P[a]),
          P[a + 1] + f * (P[b + 1] - P[a + 1]),
          P[a + 2] + f * (P[b + 2] - P[a + 2]),
          dx,
          dz,
          d.inward[e * 2],
          d.inward[e * 2 + 1],
        );
        if (st.state === 'joined') joinedN++;
      }
      seg(joinedN * 2 > k + 1 ? joined : open, a, b);
    }
    return { joined: Float32Array.from(joined), open: Float32Array.from(open) };
  });
}

// --- the inspection --------------------------------------------------------------------------------------------------
interface Sample {
  x: number;
  y: number;
  z: number;
  /** The measure at this sample (m), or its share of an area / a length. */
  v: number;
}

class Clusters {
  private sets = new Map<string, Sample[]>();
  add(kind: IssueKind, pieces: string[], s: Sample): void {
    const k = `${kind}|${[...new Set(pieces)].sort().join('|')}`;
    const l = this.sets.get(k);
    if (l) l.push(s);
    else this.sets.set(k, [s]);
  }
  /** Each set split into groups of samples within CLUSTER_REACH of each other. */
  *groups(): Generator<[IssueKind, string[], Sample[]]> {
    for (const [k, samples] of this.sets) {
      const [kind, ...pieces] = k.split('|') as [IssueKind, ...string[]];
      const parent = samples.map((_, i) => i);
      const find = (i: number): number => {
        while (parent[i] !== i) i = parent[i] = parent[parent[i]];
        return i;
      };
      const grid = new Map<number, number[]>();
      samples.forEach((s, i) => {
        const gi = Math.floor(s.x / CLUSTER_REACH);
        const gj = Math.floor(s.z / CLUSTER_REACH);
        for (let b = gj - 1; b <= gj + 1; b++)
          for (let a = gi - 1; a <= gi + 1; a++)
            for (const o of grid.get(key(a, b)) ?? [])
              if (
                Math.hypot(samples[o].x - s.x, samples[o].z - s.z) <=
                CLUSTER_REACH
              )
                parent[find(o)] = find(i);
        const gk = key(gi, gj);
        const l = grid.get(gk);
        if (l) l.push(i);
        else grid.set(gk, [i]);
      });
      const out = new Map<number, Sample[]>();
      samples.forEach((s, i) => {
        const r = find(i);
        const l = out.get(r);
        if (l) l.push(s);
        else out.set(r, [s]);
      });
      for (const g of out.values()) yield [kind, pieces, g];
    }
  }
}

/**
 * The road's problems, worst first (size against how bad each kind gets, `BAD_AT`), then by kind, x and z: the same
 * pieces always give the same list. Thresholds: the constants above.
 */
export function inspectRoad(
  pieces: RoadPiece[],
  { groundAt, stageRoad, box }: InspectOptions = {},
): RoadIssue[] {
  const ix = indexOf(pieces);
  const found = new Clusters();
  const name = (pi: number) => pieces[pi].name;
  const inBox = (x: number, z: number) =>
    !box || (x >= box.minX && x < box.maxX && z >= box.minZ && z < box.maxZ);
  // (pieces round the box's edge count: issues are kept where their worst point lies in it)
  const near = (x: number, z: number) =>
    !box ||
    (x >= box.minX - 2 &&
      x <= box.maxX + 2 &&
      z >= box.minZ - 2 &&
      z <= box.maxZ + 2);

  // 1. open edges of paving: cracks, seams that do not join, steps
  pieces.forEach((p, pi) => {
    if (!isPaving(p.kind)) return;
    const P = p.positions;
    const o = ix.data[pi].open;
    const inw = ix.data[pi].inward;
    for (let e = 0; e < o.length / 2; e++) {
      const a = o[e * 2] * 3;
      const b = o[e * 2 + 1] * 3;
      if (!near(P[a], P[a + 2]) && !near(P[b], P[b + 2])) continue;
      const len = Math.hypot(P[b] - P[a], P[b + 2] - P[a + 2]);
      if (len < 1e-6) continue;
      const dx = (P[b] - P[a]) / len;
      const dz = (P[b + 2] - P[a + 2]) / len;
      const k = Math.max(1, Math.round(len / EDGE_STEP));
      for (let s = 0; s < k; s++) {
        const f = (s + 0.5) / k;
        const x = P[a] + f * (P[b] - P[a]);
        const y = P[a + 1] + f * (P[b + 1] - P[a + 1]);
        const z = P[a + 2] + f * (P[b + 2] - P[a + 2]);
        if (!inBox(x, z)) continue;
        const r = edgeSample(
          ix,
          pi,
          e,
          x,
          y,
          z,
          dx,
          dz,
          inw[e * 2],
          inw[e * 2 + 1],
        );
        if (r.state === 'crack')
          found.add('crack', [name(pi)], { x, y, z, v: r.crack });
        if (r.state === 'joined' || !r.other) continue;
        const pair = [name(pi), name(r.other.piece)];
        found.add('unjoined', pair, { x, y, z, v: len / k });
        if (r.other.dh > STEP_MIN)
          found.add('step', pair, { x, y, z, v: r.other.dh });
      }
    }
  });

  // 2. the plan grid: flicker, ground through the paving, holes
  const step = SAMPLE_STEP;
  const per = Math.round(1 / step);
  const cells = new Set<number>();
  for (const [k, l] of ix.tris) {
    const i = Math.floor(k / 65536) - 32768;
    const j = (k % 65536) - 32768;
    if (!near(i + 0.5, j + 0.5)) continue;
    if (l.some((v) => ix.cover[Math.floor(v / TRI)])) cells.add(k);
  }
  /** Per cell: the top of the cover there (NaN = none) per sample. */
  const tops = new Map<number, Float32Array>();
  const topOf = (k: number): Float32Array | undefined => {
    if (!cells.has(k)) return undefined;
    let a = tops.get(k);
    if (a) return a;
    a = new Float32Array(per * per).fill(NaN);
    const i0 = Math.floor(k / 65536) - 32768;
    const j0 = (k % 65536) - 32768;
    for (let b = 0; b < per; b++)
      for (let c = 0; c < per; c++) {
        const x = i0 + (c + 0.5) * step + GRID_SHIFT;
        const z = j0 + (b + 0.5) * step + GRID_SHIFT;
        let top = NaN;
        for (const s of surfacesOver(ix, x, z))
          if (s.ny > UP_NY && ix.cover[s.piece] && !(s.y <= top)) top = s.y;
        a[b * per + c] = top;
      }
    tops.set(k, a);
    return a;
  };
  /** Top of the cover at sample (gx, gz) of the whole grid (NaN = none). */
  const topAt = (gx: number, gz: number): number => {
    const i = Math.floor(gx / per);
    const j = Math.floor(gz / per);
    const a = topOf(key(i, j));
    return a ? a[(gz - j * per) * per + (gx - i * per)] : NaN;
  };
  const inset = Math.round(GROUND_INSET / step);
  const reach = Math.round(HOLE_REACH / step);
  const area = step * step;
  const DIRS: [number, number][] = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];
  const holeSeen = new Set<number>();
  for (const k of [...cells].sort((p, q) => p - q)) {
    const i0 = Math.floor(k / 65536) - 32768;
    const j0 = (k % 65536) - 32768;
    for (let b = 0; b < per; b++)
      for (let c = 0; c < per; c++) {
        const gx = i0 * per + c;
        const gz = j0 * per + b;
        const x = i0 + (c + 0.5) * step + GRID_SHIFT;
        const z = j0 + (b + 0.5) * step + GRID_SHIFT;
        if (!inBox(x, z)) continue;
        const surf = surfacesOver(ix, x, z).filter(
          (s) => s.ny > UP_NY && ix.cover[s.piece],
        );
        // flicker: two paving tops of different pieces nearly level
        const pave = surf.filter((s) => isPaving(pieces[s.piece].kind));
        for (let u = 0; u < pave.length; u++)
          for (let w = u + 1; w < pave.length; w++)
            if (
              pave[u].piece !== pave[w].piece &&
              Math.abs(pave[u].y - pave[w].y) < OVERLAP_GAP
            )
              found.add('overlap', [name(pave[u].piece), name(pave[w].piece)], {
                x,
                y: Math.max(pave[u].y, pave[w].y),
                z,
                v: area,
              });
        // ground through the paving, well inside it
        if (pave.length && groundAt) {
          let top = -Infinity;
          let tp = -1;
          for (const s of surf)
            if (s.y > top) {
              top = s.y;
              tp = s.piece;
            }
          const g = groundAt(x, z);
          if (g - top > GROUND_MIN) {
            let inside = true;
            for (let dz = -inset; dz <= inset && inside; dz++)
              for (let dx = -inset; dx <= inset && inside; dx++)
                if (
                  dx * dx + dz * dz <= inset * inset &&
                  Number.isNaN(topAt(gx + dx, gz + dz))
                )
                  inside = false;
            if (inside)
              found.add('ground', [name(tp)], { x, y: g, z, v: g - top });
          }
        }
      }
    // holes: bare samples in and round this cell with cover on opposite sides within HOLE_REACH
    for (let b = -reach; b < per + reach; b++)
      for (let c = -reach; c < per + reach; c++) {
        const gx = i0 * per + c;
        const gz = j0 * per + b;
        const hk = key(gx, gz);
        if (holeSeen.has(hk)) continue;
        holeSeen.add(hk);
        if (!Number.isNaN(topAt(gx, gz))) continue;
        const x = (gx + 0.5) * step + GRID_SHIFT;
        const z = (gz + 0.5) * step + GRID_SHIFT;
        if (!inBox(x, z)) continue;
        let hole = false;
        let y = NaN;
        for (const [ux, uz] of DIRS) {
          let fwd = NaN;
          let back = NaN;
          for (let r = 1; r <= reach && Number.isNaN(fwd); r++)
            fwd = topAt(gx + ux * r, gz + uz * r);
          if (Number.isNaN(fwd)) continue;
          for (let r = 1; r <= reach && Number.isNaN(back); r++)
            back = topAt(gx - ux * r, gz - uz * r);
          if (Number.isNaN(back)) continue;
          hole = true;
          y = (fwd + back) / 2;
          break;
        }
        if (!hole) continue;
        // (named by the cover round it)
        const names = new Set<string>();
        for (const [ux, uz] of DIRS)
          for (const sg of [1, -1])
            for (let r = 1; r <= reach; r++) {
              const sx = (gx + sg * ux * r + 0.5) * step + GRID_SHIFT;
              const sz = (gz + sg * uz * r + 0.5) * step + GRID_SHIFT;
              const s = surfacesOver(ix, sx, sz).find(
                (q) => q.ny > UP_NY && ix.cover[q.piece],
              );
              if (s) {
                names.add(name(s.piece));
                break;
              }
            }
        found.add('hole', [...names], { x, y, z, v: area });
      }
  }

  // 3. triangles: steep slivers between paving tops, faces drawn upside down
  pieces.forEach((p, pi) => {
    if (!isPaving(p.kind)) return;
    const d = ix.data[pi];
    const P = p.positions;
    const I = p.indices;
    for (let t = 0; t < I.length / 3; t++) {
      const o = t * 6;
      const cx = (d.box[o] + d.box[o + 2]) / 2;
      const cz = (d.box[o + 1] + d.box[o + 3]) / 2;
      if (!near(cx, cz)) continue;
      const a = I[t * 3] * 3;
      const b = I[t * 3 + 1] * 3;
      const c = I[t * 3 + 2] * 3;
      const mx = (P[a] + P[b] + P[c]) / 3;
      const my = (P[a + 1] + P[b + 1] + P[c + 1]) / 3;
      const mz = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
      if (!inBox(mx, mz)) continue;
      const ny = d.ny[t];
      const tall = d.box[o + 5] - d.box[o + 4];
      if (Math.abs(ny) < SLIVER_NY && tall > SLIVER_MIN) {
        // which way it faces in plan: look a little to either side for paving tops
        const ux = P[b] - P[a];
        const uy = P[b + 1] - P[a + 1];
        const uz = P[b + 2] - P[a + 2];
        const vx = P[c] - P[a];
        const vy = P[c + 1] - P[a + 1];
        const vz = P[c + 2] - P[a + 2];
        let hx = uy * vz - uz * vy;
        let hz = ux * vy - uy * vx;
        const hl = Math.hypot(hx, hz);
        if (hl < 1e-9) continue;
        hx /= hl;
        hz /= hl;
        const side = (sg: number) => {
          let top = NaN;
          for (const s of surfacesOver(
            ix,
            mx + sg * hx * 0.15,
            mz + sg * hz * 0.15,
          ))
            if (s.ny > UP_NY && isPaving(pieces[s.piece].kind) && !(s.y <= top))
              top = s.y;
          return top;
        };
        const s1 = side(1);
        const s2 = side(-1);
        if (Number.isNaN(s1) || Number.isNaN(s2)) continue;
        const shows = d.box[o + 5] - Math.min(s1, s2);
        if (shows > SLIVER_MIN)
          found.add('sliver', [p.name], {
            x: mx,
            y: d.box[o + 5],
            z: mz,
            v: Math.min(tall, shows),
          });
      } else if (ny < -SLIVER_NY && !p.doubleSided) {
        // a slab's underside has its own top over it
        const over = surfacesOver(ix, mx, mz).some(
          (s) =>
            s.piece === pi && s.ny > UP_NY && s.y > my && s.y - my < SLAB_DEPTH,
        );
        if (over) continue;
        const ar =
          Math.abs(
            (P[b] - P[a]) * (P[c + 2] - P[a + 2]) -
              (P[c] - P[a]) * (P[b + 2] - P[a + 2]),
          ) / 2;
        found.add('flipped', [p.name], { x: mx, y: my, z: mz, v: ar });
      }
    }
  });

  // one issue per group, worst first
  const rq = newRoadQuery();
  const issues: RoadIssue[] = [];
  for (const [kind, names, g] of found.groups()) {
    let worst = g[0];
    let total = 0;
    for (const s of g) {
      total += s.v;
      if (s.v > worst.v) worst = s;
    }
    const sum =
      kind === 'unjoined' ||
      kind === 'overlap' ||
      kind === 'hole' ||
      kind === 'flipped';
    const size = sum ? total : worst.v;
    if (kind === 'overlap' && size <= OVERLAP_AREA) continue;
    // (an area or a seam: its middle sample, not its first)
    if (sum) {
      const mx = g.reduce((s, q) => s + q.x, 0) / g.length;
      const mz = g.reduce((s, q) => s + q.z, 0) / g.length;
      worst = g.reduce((p, q) =>
        Math.hypot(q.x - mx, q.z - mz) < Math.hypot(p.x - mx, p.z - mz) ? q : p,
      );
    }
    let along = NaN;
    let lateral = NaN;
    if (stageRoad) {
      stageRoad.query(worst.x, worst.z, rq);
      if (rq.found) {
        along = rq.along;
        lateral = rq.lateral;
      }
    }
    issues.push({
      kind,
      x: round(worst.x, 2),
      y: round(worst.y, 3),
      z: round(worst.z, 2),
      along: round(along, 1),
      lateral: round(lateral, 2),
      size: round(size, 4),
      pieces: names,
    });
  }
  return sortIssues(issues);
}

/** Worst first (size against `BAD_AT`), then by kind, x and z: the order `inspectRoad` gives (for lists put together). */
export function sortIssues(issues: RoadIssue[]): RoadIssue[] {
  const order = (k: IssueKind) => ISSUE_KINDS.indexOf(k);
  return issues.sort(
    (a, b) =>
      b.size / BAD_AT[b.kind] - a.size / BAD_AT[a.kind] ||
      order(a.kind) - order(b.kind) ||
      a.x - b.x ||
      a.z - b.z,
  );
}

const bounds = new WeakMap<RoadPiece, Float32Array>();
/** A piece's plan bounds: min x, min z, max x, max z. */
function boundsOf(p: RoadPiece): Float32Array {
  let b = bounds.get(p);
  if (b) return b;
  b = Float32Array.of(Infinity, Infinity, -Infinity, -Infinity);
  const P = p.positions;
  for (let i = 0; i < P.length; i += 3) {
    b[0] = Math.min(b[0], P[i]);
    b[1] = Math.min(b[1], P[i + 2]);
    b[2] = Math.max(b[2], P[i]);
    b[3] = Math.max(b[3], P[i + 2]);
  }
  bounds.set(p, b);
  return b;
}

/**
 * The pieces' triangles that reach into `box` widened by `margin` m, as smaller pieces: one view's worth to index (the
 * map viewer inspects a box at a time, not the 800 k triangles of a whole map). The edges cut open lie outside the
 * widened box, so the issues in `box` are the ones the whole pieces give.
 */
export function clipPieces(
  pieces: RoadPiece[],
  box: InspectBox,
  margin = CLIP_MARGIN,
): RoadPiece[] {
  const x0 = box.minX - margin;
  const x1 = box.maxX + margin;
  const z0 = box.minZ - margin;
  const z1 = box.maxZ + margin;
  const out: RoadPiece[] = [];
  for (const p of pieces) {
    const bb = boundsOf(p);
    if (bb[0] > x1 || bb[2] < x0 || bb[1] > z1 || bb[3] < z0) continue;
    const P = p.positions;
    const I = p.indices;
    const remap = new Map<number, number>();
    const pos: number[] = [];
    const idx: number[] = [];
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3;
      const b = I[t + 1] * 3;
      const c = I[t + 2] * 3;
      if (
        Math.max(P[a], P[b], P[c]) < x0 ||
        Math.min(P[a], P[b], P[c]) > x1 ||
        Math.max(P[a + 2], P[b + 2], P[c + 2]) < z0 ||
        Math.min(P[a + 2], P[b + 2], P[c + 2]) > z1
      )
        continue;
      for (let k = 0; k < 3; k++) {
        const v = I[t + k];
        let w = remap.get(v);
        if (w === undefined) {
          w = pos.length / 3;
          remap.set(v, w);
          pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
        }
        idx.push(w);
      }
    }
    if (idx.length)
      out.push({
        ...p,
        positions: Float32Array.from(pos),
        indices: Uint32Array.from(idx),
      });
  }
  return out;
}

const round = (v: number, d: number) =>
  Number.isNaN(v) ? NaN : Math.round(v * 10 ** d) / 10 ** d;
