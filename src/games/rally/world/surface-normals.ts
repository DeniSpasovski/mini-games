/**
 * Normals of paving and paint laid on the ground: each vertex faces as its triangles lie, always up (whichever way they
 * are wound). Facing straight up instead, a sidewalk or a line on a climb stayed black in the headlights: seen from
 * the lamps, low over the road, it was turned away from them.
 */
export function upNormals(
  pos: readonly number[],
  idx: readonly number[],
): Float32Array {
  const nor = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    const ux = pos[b] - pos[a];
    const uy = pos[b + 1] - pos[a + 1];
    const uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a];
    const vy = pos[c + 1] - pos[a + 1];
    const vz = pos[c + 2] - pos[a + 2];
    const ny = uz * vx - ux * vz;
    const up = ny < 0 ? -1 : 1;
    for (const k of [a, b, c]) {
      nor[k] += (uy * vz - uz * vy) * up;
      nor[k + 1] += ny * up;
      nor[k + 2] += (ux * vy - uy * vx) * up;
    }
  }
  for (let k = 0; k < nor.length; k += 3) {
    const l = Math.hypot(nor[k], nor[k + 1], nor[k + 2]);
    if (l < 1e-9) nor[k + 1] = 1;
    else for (let i = 0; i < 3; i++) nor[k + i] /= l;
  }
  return nor;
}

/** The normal of the land `height` at a point (its slope over `e` m either way): for a layer laid on it, lit as it is. */
export function landNormal(
  height: (x: number, z: number) => number,
  x: number,
  z: number,
  e = 0.6,
): [number, number, number] {
  const dx = (height(x - e, z) - height(x + e, z)) / (2 * e);
  const dz = (height(x, z - e) - height(x, z + e)) / (2 * e);
  const l = Math.hypot(dx, 1, dz);
  return [dx / l, 1 / l, dz / l];
}
