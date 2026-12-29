import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Matrix3,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  Vector3,
  Vector4,
  type Material,
} from 'three';
import { gpuBackend, gpuMaterial, gpuRecipe } from '../../engine/gpu/switch';

/**
 * Fewer draws for a car's body. A model has a mesh per material (up to 20), and each costs the processor the same whatever
 * its size: the plain ones (one colour, no picture) are joined into a mesh per kind of shader, with every part's own
 * colour and finish in a table the shader reads (`joined`, engine/gpu/cars.ts), so the picture stays the same.
 */

/** Objects that turn on the body (steering wheel, wipers): `userData.moves`, never joined to what stands still. */
export function fixedMeshes(root: Object3D): Mesh[] {
  const out: Mesh[] = [];
  const walk = (o: Object3D): void => {
    if (o.userData.moves || !o.visible) return;
    if ((o as Mesh).isMesh) out.push(o as Mesh);
    for (const c of o.children) walk(c);
  };
  walk(root);
  return out;
}

/**
 * One geometry in `root`'s space of what `meshes` draw: places, and with `partOf` the normals and each mesh's number
 * (`part`) as well. Freed with the car (`userData.split`, `CarModel.dispose`).
 */
export function joinGeometry(
  root: Object3D,
  meshes: Mesh[],
  partOf?: (m: Mesh) => number,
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
  const normal = new Float32Array(partOf ? most * 3 : 0);
  const part = new Float32Array(partOf ? most : 0);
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
    const id = partOf?.(m) ?? 0;
    for (let i = 0; i < n; i++) {
      // (a mirrored mesh's triangles run the other way round)
      const k = mirrored && i % 3 ? i - (i % 3) + (3 - (i % 3)) : i;
      const j = g.index ? g.index.getX(k) : k;
      if (now[j] < 0) {
        now[j] = used;
        v.fromBufferAttribute(pos, j).applyMatrix4(frame);
        v.toArray(place, used * 3);
        if (partOf) {
          v.fromBufferAttribute(nor, j).applyMatrix3(turn).normalize();
          v.toArray(normal, used * 3);
          part[used] = id;
        }
        used++;
      }
      index[at++] = now[j];
    }
  }
  const out = new BufferGeometry();
  const set = (name: string, a: Float32Array, size: number) =>
    out.setAttribute(name, new BufferAttribute(a.slice(0, used * size), size));
  set('position', place, 3);
  if (partOf) {
    set('normal', normal, 3);
    set('part', part, 1);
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

/** One material that draws every part (`part` = its place in `finishes`) with its own finish. */
function joinedMaterial(finishes: Lit[]): MeshStandardMaterial {
  const first = finishes[0];
  const coated = (first.clearcoat ?? 0) > 0;
  const material = coated
    ? new MeshPhysicalMaterial({ clearcoat: 1 })
    : new MeshStandardMaterial();
  material.name = coated ? 'joined coated parts' : 'joined parts';
  material.side = first.side;
  material.shadowSide = first.shadowSide ?? DoubleSide;
  gpuMaterial(material, 'joined parts', {
    looks: finishes.flatMap((m) => [
      new Vector4(m.color.r, m.color.g, m.color.b, m.envMapIntensity),
      new Vector4(
        m.roughness,
        m.metalness,
        m.clearcoat ?? 0,
        m.clearcoatRoughness ?? 0,
      ),
    ]),
  });
  return material;
}

/** Pieces that move together (a brake, a coil-over) in one geometry, each with its own finish. WebGPU only (null). */
export function joinPieces(
  pieces: (readonly [BufferGeometry, MeshStandardMaterial])[],
): { geometry: BufferGeometry; material: MeshStandardMaterial } | null {
  if (!gpuBackend() || !pieces.every(([, m]) => isPlain(m))) return null;
  const finishes = pieces.map(([, m]) => m as Lit);
  const material = joinedMaterial(finishes);
  // (three's own choice for a single-sided material, as each piece had)
  material.shadowSide = finishes[0].shadowSide;
  return { geometry: joinPieceGeometry(pieces.map(([g]) => g)), material };
}

/** The geometry of `joinPieces` alone: pieces that changed, same finishes in the same order. */
export function joinPieceGeometry(pieces: BufferGeometry[]): BufferGeometry {
  const meshes = pieces.map((g) => new Mesh(g));
  return joinGeometry(new Object3D(), meshes, (m) => meshes.indexOf(m));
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
    const finishes = [...new Set(meshes.map((m) => m.material as Lit))];
    const material = joinedMaterial(finishes);
    const mesh = new Mesh(
      joinGeometry(root, meshes, (m) => finishes.indexOf(m.material as Lit)),
      material,
    );
    mesh.name = material.name;
    mesh.castShadow = meshes[0].castShadow;
    mesh.receiveShadow = true; // (the few parts that did not are hidden under others: not worth a draw)
    for (const m of meshes) m.removeFromParent();
    root.add(mesh);
    made.push(material);
  }
  return made;
}
