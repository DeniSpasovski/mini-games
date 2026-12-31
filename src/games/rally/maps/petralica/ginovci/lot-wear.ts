import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  ShapeUtils,
  Vector2,
} from 'three';
import { Rng } from '../../../../../shared/rng';
import {
  COUNTRY_WEAR,
  WEAR_CELL,
  type Wear,
  wearUv,
} from '../../../world/stage-wear';
import { named } from '../../../world/named-materials';
import { netMaterial } from '../../../world/v2/net-material';
import {
  LOT,
  nearPolygon,
  type P,
  SHOP_WALK,
  YARD,
  YARD_DRIVE,
} from './layout';

/** Square metres of lot for each metre between two of a kind on a road (`COUNTRY_WEAR` `every`), at the lot's own wear. */
const AREA = 9;
/** Kept inside the lot's edge (m), and laid over its asphalt (m). */
const EDGE = 0.4;
const LIFT = 0.012;
/** Steps of the check that a piece lies wholly on its lot (m). */
const STEP = 1;

/** The lot before the post office and the market's yard, never mended: fields of broken asphalt, crumbled spots and holes. */
const BROKEN: Partial<Record<Wear['kind'], number>> = {
  alligator: 1.2,
  spall: 9,
  pothole: 7,
  wander: 9,
  seal: 6,
  cross: 9,
};

/** Place along a piece (0..1) and across it, height, normal. */
type V = [number, number, number, number, number, number];

/** Convex `poly` cut to 0..1 along `axis`. */
function clip(poly: V[], axis: 0 | 1): V[] {
  for (const side of [0, 1]) {
    const inside = (v: V) => (side ? 1 - v[axis] : v[axis]);
    poly = poly.flatMap((p, i) => {
      const q = poly[(i + 1) % poly.length];
      const [dp, dq] = [inside(p), inside(q)];
      const out = dp >= 0 ? [p] : [];
      if (dp > 0 !== dq > 0 && dp !== 0 && dq !== 0) {
        const t = dp / (dp - dq);
        out.push(p.map((a, k) => a + (q[k] - a) * t) as V);
      }
      return out;
    });
  }
  return poly;
}

const wearMaterial = named('road wear', () => netMaterial('wear'));

/**
 * The roads' scanned patches and cracks (world/stage-wear.ts) on paved lots, turned any way. Cut out of the `asphalt`
 * mesh's own triangles, so it lies on them exactly.
 */
export function lotWear(
  name: string,
  lots: P[][],
  asphalt: Mesh,
): Mesh | undefined {
  const material = wearMaterial();
  if (!material) return undefined;
  const land = asphalt.geometry.attributes;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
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
      // (nobody mends a lot: no neat patches cut into it)
      if (wear.kind === 'patch') continue;
      // (concrete only cracks)
      if (
        (lot === YARD || lot === SHOP_WALK) &&
        wear.kind !== 'wander' &&
        wear.kind !== 'cross'
      )
        continue;
      // (the scan of crumbled asphalt is pale: a light blot on the dark yard)
      if (wear.kind === 'spall' && lot === YARD_DRIVE) continue;
      const every =
        ((lot === LOT || lot === YARD_DRIVE) && BROKEN[wear.kind]) ||
        wear.every;
      // (the yard's is the oldest here)
      const mean = (area / (every * AREA)) * (lot === YARD_DRIVE ? 2.5 : 1);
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
          const reach = Math.hypot(w, l) / 2;
          for (let t = 0; t < land.position.count; t += 3) {
            // (a lot's triangles are under 2 m: the far ones are none of this piece's)
            if (
              Math.hypot(land.position.getX(t) - x, land.position.getZ(t) - z) >
              reach + 2
            )
              continue;
            const tri = [t, t + 1, t + 2].map((q): V => {
              const dx = land.position.getX(q) - x;
              const dz = land.position.getZ(q) - z;
              return [
                (dx * c + dz * s) / w + 0.5,
                (dz * c - dx * s) / l + 0.5,
                land.position.getY(q),
                land.normal.getX(q),
                land.normal.getY(q),
                land.normal.getZ(q),
              ];
            });
            const p = clip(clip(tri, 0), 1);
            for (let q = 1; q + 1 < p.length; q++)
              for (const [i, k, y, ...n] of [p[0], p[q], p[q + 1]]) {
                const [px, pz] = at(i, k);
                pos.push(px, y + LIFT, pz);
                nor.push(...n);
                uv.push(u[0] + (u[1] - u[0]) * i, v[0] + (v[1] - v[0]) * k);
                col.push(tone, tone, tone);
              }
          }
          break;
        }
      }
    }
  }
  if (!pos.length) return undefined;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.computeBoundingSphere();
  const mesh = new Mesh(g, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = -0.2;
  return mesh;
}
