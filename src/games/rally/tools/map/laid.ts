import { type BufferGeometry, type Mesh, type Object3D, Vector3 } from 'three';
import type { World } from '../../world/world';

/**
 * Ground the landmarks draw over the terrain (a dug bed, a yard's slab): meshes only, so neither the terrain's mix nor the
 * physics surface knows of it. Built from the landmarks' own geometry the first time it is asked for (a second or two).
 */

const CELL = 4;
/** Further from the ground than this it is a table or a roof, not laid ground (m). */
const NEAR = 0.4;

type Laid = (x: number, z: number) => boolean;
const known = new WeakMap<World, Laid>();

export function laidGround(world: World): Laid {
  let laid = known.get(world);
  if (!laid) known.set(world, (laid = collect(world)));
  return laid;
}

function collect(world: World): Laid {
  const cells = new Map<string, number[][]>();
  const p = [new Vector3(), new Vector3(), new Vector3()];
  const addMesh = (m: Mesh) => {
    const g = m.geometry as BufferGeometry;
    const pos = g.getAttribute('position');
    if (!pos) return;
    const index = g.index;
    const n = index ? index.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      p.forEach((v, k) =>
        v
          .fromBufferAttribute(pos, index ? index.getX(i + k) : i + k)
          .applyMatrix4(m.matrixWorld),
      );
      const [a, b, c] = p;
      const area = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
      // (a wall, seen from above, is nothing)
      if (Math.abs(area) < 1e-3) continue;
      const t = [a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z];
      const [x0, x1] = [Math.min(a.x, b.x, c.x), Math.max(a.x, b.x, c.x)];
      const [z0, z1] = [Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z)];
      for (let u = Math.floor(x0 / CELL); u <= Math.floor(x1 / CELL); u++)
        for (let v = Math.floor(z0 / CELL); v <= Math.floor(z1 / CELL); v++) {
          const k = `${u},${v}`;
          let list = cells.get(k);
          if (!list) cells.set(k, (list = []));
          list.push(t);
        }
    }
  };
  for (const l of world.landmarks)
    try {
      const job = l.build(world);
      let step = job.next();
      while (!step.done) step = job.next();
      const group = step.value as Object3D | undefined;
      group?.updateMatrixWorld(true);
      group?.traverse((o) => {
        const m = o as Mesh & { isInstancedMesh?: boolean };
        if (m.isMesh && !m.isInstancedMesh) addMesh(m);
      });
    } catch {
      // (one that cannot be drawn here has nothing to say)
    }
  return (x, z) => {
    const ground = world.heightAt(x, z);
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of cells.get(
      `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`,
    ) ?? []) {
      const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      const u = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / area;
      const v = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / area;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const y = ay + u * (by - ay) + v * (cy - ay);
      if (Math.abs(y - ground) < NEAR) return true;
    }
    return false;
  };
}
