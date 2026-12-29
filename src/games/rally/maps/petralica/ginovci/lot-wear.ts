import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  ShapeUtils,
  Vector2,
} from 'three';
import { Rng } from '../../../../../shared/rng';
import { COUNTRY_WEAR, WEAR_CELL, wearUv } from '../../../world/stage-wear';
import { netMaterial } from '../../../world/v2/net-material';
import { nearPolygon, type P } from './layout';

/** Square metres of lot for each metre between two of a kind on a road (`COUNTRY_WEAR` `every`), at the lot's own wear. */
const AREA = 9;
/** Kept inside the lot's edge (m), and laid over its asphalt (m). */
const EDGE = 0.4;
const LIFT = 0.012;
/** Longest side of a piece (m): it follows the ground under it. */
const STEP = 1;

/** The roads' scanned patches and cracks (world/stage-wear.ts) on paved lots, turned any way. `top` = the asphalt's height. */
export function lotWear(
  lots: P[][],
  top: (x: number, z: number) => number,
): Mesh | undefined {
  const material = netMaterial('wear');
  if (!material) return undefined;
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rng = new Rng(0x107);
  for (const lot of lots) {
    const xs = lot.map((p) => p[0]);
    const zs = lot.map((p) => p[1]);
    const area = Math.abs(
      ShapeUtils.area(lot.map(([x, z]) => new Vector2(x, z))),
    );
    const on = (x: number, z: number) => {
      if (!nearPolygon(lot, x, z, 0)) return false;
      return lot.every(([bx, bz], i) => {
        const [ax, az] = lot[(i || lot.length) - 1];
        const [ex, ez] = [bx - ax, bz - az];
        const k = ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1);
        const u = Math.max(0, Math.min(1, k));
        return Math.hypot(ax + ex * u - x, az + ez * u - z) > EDGE;
      });
    };
    for (const wear of COUNTRY_WEAR) {
      const mean = area / (wear.every * AREA);
      const count = Math.floor(mean) + (rng.chance(mean % 1) ? 1 : 0);
      for (let n = 0; n < count; n++) {
        const [w, l] = wear.size(rng);
        const { u, v } = wearUv({
          cell: rng.pick(WEAR_CELL[wear.kind]),
          flip: [rng.chance(0.5), rng.chance(0.5)],
        });
        const tone = rng.range(0.9, 1.1);
        for (let tries = 0; tries < 12; tries++) {
          const x = rng.range(Math.min(...xs), Math.max(...xs));
          const z = rng.range(Math.min(...zs), Math.max(...zs));
          const a = rng.range(0, Math.PI * 2);
          const [c, s] = [Math.cos(a), Math.sin(a)];
          const at = (i: number, k: number): P => [
            x + (i - 0.5) * w * c - (k - 0.5) * l * s,
            z + (i - 0.5) * w * s + (k - 0.5) * l * c,
          ];
          const nx = Math.ceil(w / STEP);
          const nz = Math.ceil(l / STEP);
          const grid = Array.from({ length: (nx + 1) * (nz + 1) }, (_, q) => [
            (q % (nx + 1)) / nx,
            Math.floor(q / (nx + 1)) / nz,
          ]);
          if (!grid.every(([i, k]) => on(...at(i, k)))) continue;
          const base = pos.length / 3;
          for (const [i, k] of grid) {
            const [px, pz] = at(i, k);
            pos.push(px, top(px, pz) + LIFT, pz);
            uv.push(u[0] + (u[1] - u[0]) * i, v[0] + (v[1] - v[0]) * k);
            col.push(tone, tone, tone);
          }
          for (let k = 0; k < nz; k++)
            for (let i = 0; i < nx; i++) {
              const p = base + k * (nx + 1) + i;
              const q = p + nx + 1;
              idx.push(p, q, q + 1, p, q + 1, p + 1);
            }
          break;
        }
      }
    }
  }
  if (!idx.length) return undefined;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh = new Mesh(g, material);
  mesh.name = 'ginovci wear';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = -0.2;
  return mesh;
}
