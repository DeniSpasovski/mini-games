import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix3,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  Vector3,
  type Material,
} from 'three';
import { gpuBackend, gpuMaterial, gpuRecipe } from '../../engine/gpu/switch';

/**
 * Fewer draws for a car's body. A model has a mesh per material (up to 20), and each costs the processor the same whatever
 * its size: the plain ones (one colour, no picture) are joined into a mesh per kind of shader, every corner with its part's
 * own colour and finish (`joinedParts`, engine/gpu/cars.ts), so the picture stays the same and all cars share the shader.
 */

/** Those that stand still on `root`: what turns on it (steering wheel, wipers) has `userData.moves`, never joined to it. */
export function fixedMeshes(root: Object3D): Mesh[] {
  const out: Mesh[] = [];
  const walk = (o: Object3D): void => {
    if ((o.userData.moves && o !== root) || !o.visible) return;
    if ((o as Mesh).isMesh) out.push(o as Mesh);
    for (const c of o.children) walk(c);
  };
  walk(root);
  return out;
}

/** A finish as `joinedParts` reads it, 16 bits a number: `look` (colour, reflection) and `finish`. */
const REFLECT = 4;
function finishOf(m: Lit): [number[], number[]] {
  const bits = (v: number[]) =>
    v.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 65535));
  return [
    bits([m.color.r, m.color.g, m.color.b, m.envMapIntensity / REFLECT]),
    bits([
      m.roughness,
      m.metalness,
      m.clearcoat ?? 0,
      m.clearcoatRoughness ?? 0,
    ]),
  ];
}

/**
 * One geometry in `root`'s space of what `meshes` draw: places, and with `finished` the normals and each mesh's own
 * finish as well. Freed with the car (`userData.split`, `CarModel.dispose`).
 */
export function joinGeometry(
  root: Object3D,
  meshes: Mesh[],
  finished = false,
): BufferGeometry {
  root.updateWorldMatrix(true, true);
  const toRoot = new Matrix4().copy(root.matrixWorld).invert();
  // (arrays of the full size at once: a body is 100,000 corners, and a car joins while the page waits)
  let corners = 0;
  let most = 0;
  for (const { geometry: g } of meshes) {
    const count = g.getAttribute('position').count;
    corners += g.index ? g.index.count : count;
    most += count;
  }
  const index =
    most > 65535 ? new Uint32Array(corners) : new Uint16Array(corners);
  const place = new Float32Array(most * 3);
  const normal = new Float32Array(finished ? most * 3 : 0);
  const look = new Uint16Array(finished ? most * 4 : 0);
  const finish = new Uint16Array(finished ? most * 4 : 0);
  let used = 0;
  let at = 0;
  const frame = new Matrix4();
  const turn = new Matrix3();
  const v = new Vector3();
  for (const m of meshes) {
    const g = m.geometry;
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    frame.multiplyMatrices(toRoot, m.matrixWorld);
    turn.getNormalMatrix(frame);
    const mirrored = frame.determinant() < 0;
    const n = g.index ? g.index.count : pos.count;
    const now = new Int32Array(pos.count).fill(-1);
    const own = finished ? finishOf(m.material as Lit) : null;
    for (let i = 0; i < n; i++) {
      // (a mirrored mesh's triangles run the other way round)
      const k = mirrored && i % 3 ? i - (i % 3) + (3 - (i % 3)) : i;
      const j = g.index ? g.index.getX(k) : k;
      if (now[j] < 0) {
        now[j] = used;
        v.fromBufferAttribute(pos, j).applyMatrix4(frame);
        v.toArray(place, used * 3);
        if (own) {
          v.fromBufferAttribute(nor, j).applyMatrix3(turn).normalize();
          v.toArray(normal, used * 3);
          look.set(own[0], used * 4);
          finish.set(own[1], used * 4);
        }
        used++;
      }
      index[at++] = now[j];
    }
  }
  const out = new BufferGeometry();
  const set = (name: string, a: Float32Array | Uint16Array, size: number) =>
    out.setAttribute(
      name,
      new BufferAttribute(a.slice(0, used * size), size, size === 4),
    );
  set('position', place, 3);
  if (finished) {
    set('normal', normal, 3);
    set('look', look, 4);
    set('finish', finish, 4);
  }
  out.setIndex(new BufferAttribute(index, 1));
  out.userData.split = true;
  return out;
}

type Lit = MeshStandardMaterial & Partial<MeshPhysicalMaterial>;

/** A part the table can stand in for: an opaque plain finish that nothing lights up, prints on or treats on its own. */
export function isPlain(material: Material): material is MeshStandardMaterial {
  const m = material as Lit;
  const u = m.userData;
  return (
    m.isMeshStandardMaterial &&
    !m.transparent &&
    m.depthWrite &&
    !m.polygonOffset &&
    !m.vertexColors &&
    !m.wireframe &&
    !m.flatShading &&
    m.alphaTest === 0 &&
    m.emissive.getHex() === 0 &&
    (m.specularIntensity ?? 1) === 1 &&
    (m.ior ?? 1.5) === 1.5 &&
    !(m.transmission || m.sheen || m.iridescence || m.anisotropy) &&
    !(u.carPaint || u.carGlass || u.brakeLamp || u.headLamp) &&
    !/glass/.test(m.name) &&
    !gpuRecipe(m) &&
    !Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile') &&
    !Object.values(m).some((x) => (x as { isTexture?: boolean })?.isTexture)
  );
}

/** One material that draws every part of a joined geometry with its own finish; `like` = one of them. */
function joinedMaterial(like: Lit): MeshStandardMaterial {
  const coated = (like.clearcoat ?? 0) > 0;
  const material = coated
    ? new MeshPhysicalMaterial({ clearcoat: 1 })
    : new MeshStandardMaterial();
  material.name = coated ? 'joined coated parts' : 'joined parts';
  material.side = like.side;
  material.shadowSide = like.shadowSide ?? DoubleSide;
  gpuMaterial(material, 'joined parts', { reflect: REFLECT, sameShader: '' });
  return material;
}

/** A geometry and its finish. */
export type Piece = readonly [BufferGeometry, MeshStandardMaterial];

/** Pieces that move together (a brake, a coil-over) in one geometry, each with its own finish. WebGPU only (null). */
export function joinPieces(
  pieces: Piece[],
): { geometry: BufferGeometry; material: MeshStandardMaterial } | null {
  if (!gpuBackend() || !pieces.every(([, m]) => isPlain(m))) return null;
  const material = joinedMaterial(pieces[0][1] as Lit);
  // (three's own choice for a single-sided material, as each piece had)
  material.shadowSide = pieces[0][1].shadowSide;
  return { geometry: joinPieceGeometry(pieces), material };
}

/** The geometry of `joinPieces` alone: pieces that changed, same finishes. */
export function joinPieceGeometry(pieces: Piece[]): BufferGeometry {
  return joinGeometry(
    new Object3D(),
    pieces.map(([g, m]) => new Mesh(g, m)),
    true,
  );
}

/**
 * Up to `count` copies of several things in one draw: every copy holds them all and shows the one `instVariant` names (as
 * the scenery's variant sets do), so for small things only. WebGPU only (null).
 */
export function joinKinds(
  kinds: Piece[][],
  count: number,
): InstancedMesh | null {
  const joined = joinPieces(kinds.flat());
  if (!joined) return null;
  const { geometry, material } = joined;
  gpuRecipe(material)!.variants = true;
  geometry.setAttribute('variantId', kindOfCorners(kinds));
  geometry.setAttribute(
    'instVariant',
    new InstancedBufferAttribute(new Float32Array(count), 1),
  );
  return new KindsMesh(geometry, material, count, kinds);
}

/** The copies of `joinKinds`: only the kind a copy shows counts for its size (photo mode measures the car). */
export class KindsMesh extends InstancedMesh {
  private readonly sizes: Box3[];

  constructor(
    geometry: BufferGeometry,
    material: Material,
    count: number,
    kinds: Piece[][],
  ) {
    super(geometry, material, count);
    this.sizes = kinds.map((pieces) => {
      const size = new Box3();
      for (const [g] of pieces) {
        g.computeBoundingBox();
        size.union(g.boundingBox!);
      }
      return size;
    });
  }

  override computeBoundingBox(): void {
    const all = (this.boundingBox ??= new Box3()).makeEmpty();
    const kind = this.geometry.getAttribute('instVariant');
    const one = new Box3();
    const at = new Matrix4();
    for (let i = 0; i < this.count; i++) {
      this.getMatrixAt(i, at);
      all.union(one.copy(this.sizes[kind.getX(i)]).applyMatrix4(at));
    }
  }
}

/** Which of `kinds` each corner of their joined geometry belongs to. */
export function kindOfCorners(kinds: Piece[][]): BufferAttribute {
  const ids = kinds.flatMap((pieces, k) =>
    pieces.flatMap(([g]) => {
      // (`joinGeometry` drops the corners no triangle uses)
      const n = g.index
        ? new Set(g.index.array).size
        : g.getAttribute('position').count;
      return new Array<number>(n).fill(k);
    }),
  );
  return new BufferAttribute(new Float32Array(ids), 1);
}

/** Joins the plain parts that stand still on `root`; returns the new materials (the car's own). WebGPU only. */
export function joinPlainParts(root: Object3D): Material[] {
  if (!gpuBackend()) return [];
  const groups = new Map<string, Mesh[]>();
  for (const mesh of fixedMeshes(root)) {
    const m = mesh.material as Lit;
    if (Array.isArray(m) || !isPlain(m) || mesh.children.length) continue;
    if (mesh.layers.mask !== 1 || mesh.renderOrder !== 0) continue;
    if ((mesh as { isInstancedMesh?: boolean }).isInstancedMesh) continue;
    const key = `${m.side}|${(m.clearcoat ?? 0) > 0}|${mesh.castShadow}`;
    const list = groups.get(key);
    if (list) list.push(mesh);
    else groups.set(key, [mesh]);
  }
  const made: Material[] = [];
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const material = joinedMaterial(meshes[0].material as Lit);
    const mesh = new Mesh(joinGeometry(root, meshes, true), material);
    mesh.name = material.name;
    mesh.castShadow = meshes[0].castShadow;
    mesh.receiveShadow = true; // (the few parts that did not are hidden under others: not worth a draw)
    for (const m of meshes) m.removeFromParent();
    root.add(mesh);
    made.push(material);
  }
  return made;
}
