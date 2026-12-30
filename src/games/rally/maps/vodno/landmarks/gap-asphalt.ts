import {
  BufferAttribute,
  type Mesh,
  type MeshStandardMaterial,
  ShapeUtils,
  Vector2,
  Vector3,
} from 'three';
import type { RoadSurfaceId } from '../../../engine/road-surface';
import { SKIN_STEP } from '../../../world/v2/gap-skin';
import type { World } from '../../../world/world';
import type { V3 } from './common';
import { toWorld, type Site } from './sites';
import { asphaltMesh, TILE } from './start-lot';

/** Under a lane where the rim reaches in under it (m): never through it, too little for a step at its edge. */
const UNDER = 0.012;

type P = [number, number];

/** Convex `poly` cut to the left of a -> b (z down: `sign` = the clip triangle's winding). */
function cut(poly: P[], a: P, b: P, sign: number): P[] {
  const side = (p: P) =>
    sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  const out: P[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const dp = side(p);
    const dq = side(q);
    if (dp >= 0) out.push(p);
    if (dp > 0 !== dq > 0 && dp !== dq && dp !== 0 && dq !== 0) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

const area = (p: P[]): number => {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    s += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return s / 2;
};

/** One paved outline: its height at each point of the grid. */
interface Shape {
  outline: P[];
  at: (i: number, k: number) => number;
}

/**
 * Asphalt laid on a grid of `G` m, each square split as the terrain's cells are: every point has one height, so no crack
 * opens between two triangles and no ground laid on the same grid comes through.
 */
function gridAsphalt(
  name: string,
  shapes: Shape[],
  G: number,
  texture: RoadSurfaceId,
  tone?: readonly [number, number, number],
): Mesh {
  const pieces: { p: P[]; tri: { i: number; k: number; y: number }[] }[] = [];
  for (const { outline, at: height } of shapes) {
    const at = (c: [number, number]) => ({
      i: c[0],
      k: c[1],
      y: height(c[0], c[1]),
    });
    const pts = outline.map(([x, z]) => new Vector2(x, z));
    for (const f of ShapeUtils.triangulateShape(pts, [])) {
      const t = f.map((q): P => [outline[q][0], outline[q][1]]);
      const w = Math.sign(area(t));
      if (!w) continue;
      const xs = t.map((q) => q[0] / G);
      const zs = t.map((q) => q[1] / G);
      // (a grid square wholly off one side of the triangle: a long thin one's box is nearly all of these)
      const off = (i: number, k: number) =>
        t.some(([ax, az], e) => {
          const [bx, bz] = t[(e + 1) % 3];
          const x = (i + 0.5) * G - ax;
          const z = (k + 0.5) * G - az;
          const l = Math.hypot(bx - ax, bz - az);
          return w * ((bx - ax) * z - (bz - az) * x) < -0.75 * G * l;
        });
      for (let i = Math.floor(Math.min(...xs)); i < Math.max(...xs); i++)
        for (let k = Math.floor(Math.min(...zs)); k < Math.max(...zs); k++)
          for (const tri of [
            [
              [i, k],
              [i, k + 1],
              [i + 1, k + 1],
            ],
            [
              [i, k],
              [i + 1, k + 1],
              [i + 1, k],
            ],
          ] as [number, number][][]) {
            if (off(i, k)) break;
            let p = tri.map((c): P => [c[0] * G, c[1] * G]);
            for (let e = 0; e < 3 && p.length > 2; e++)
              p = cut(p, t[e], t[(e + 1) % 3], w);
            if (p.length < 3 || Math.abs(area(p)) < 1e-7) continue;
            pieces.push({ p, tri: tri.map(at) });
          }
    }
  }
  const pos: number[] = [];
  const uv: number[] = [];
  for (const { p, tri } of pieces) {
    // (each piece lies in its grid triangle's plane: the height from its three nodes)
    const [a, b, c] = tri;
    const d = (b.k - c.k) * (a.i - c.i) + (c.i - b.i) * (a.k - c.k);
    const y = ([x, z]: P): number => {
      const u = ((b.k - c.k) * (x / G - c.i) + (c.i - b.i) * (z / G - c.k)) / d;
      const v = ((c.k - a.k) * (x / G - c.i) + (a.i - c.i) * (z / G - c.k)) / d;
      return u * a.y + v * b.y + (1 - u - v) * c.y;
    };
    const ring = area(p) < 0 ? p : [...p].reverse();
    for (let q = 1; q + 1 < ring.length; q++)
      for (const r of [ring[0], ring[q], ring[q + 1]]) {
        pos.push(r[0], y(r), r[1]);
        uv.push(r[0] / TILE, r[1] / TILE);
      }
  }
  return asphaltMesh(name, pos, uv, texture, tone);
}

/**
 * The asphalt of the gaps the map paves between lanes (`NetworkDef.levelGaps`), or of its car parks (`pavedLots`): on the
 * shared heights of each one's `GapSkin`, `UNDER` a lane's top where its rim reaches in under it.
 */
export function gapAsphalt(
  name: string,
  world: World,
  texture: RoadSurfaceId,
  lots = false,
  /** Only the gap or car park whose box holds this point (world x, z). */
  at?: P,
): Mesh {
  const skins = world.gen.netField?.gapSkins() ?? [];
  return gridAsphalt(
    name,
    skins
      .filter(
        (s) =>
          !!s.landAt === lots &&
          (!at ||
            (at[0] > s.box[0] &&
              at[0] < s.box[1] &&
              at[1] > s.box[2] &&
              at[1] < s.box[3])),
      )
      .map((s) => ({
        outline: Array.from({ length: s.poly.length / 2 }, (_, q): P => [
          s.poly[q * 2],
          s.poly[q * 2 + 1],
        ]),
        at: (i, k) => {
          const n = s.node(i, k)!;
          return n.h - (n.lane ? UNDER : 0);
        },
      })),
    SKIN_STEP,
    texture,
  );
}

/**
 * A paved lot draped on the land, `lift` m over it (world outlines, any shape). `land` = the height it lies on instead
 * of the land's own, where that is bumpy: it is shaded round too, without facets.
 */
export function lotAsphalt(
  name: string,
  outlines: [number, number][][],
  world: World,
  lift: number,
  texture: RoadSurfaceId = 'road_tarmac_plain_junction',
  land?: (x: number, z: number) => number,
  tone?: readonly [number, number, number],
): Mesh {
  const hf = world.heightfield;
  const seen = new Map<string, number>();
  const at = (i: number, k: number) => {
    const key = `${i},${k}`;
    let y = seen.get(key);
    if (y === undefined) {
      const h = land ? land(i * hf.cell, k * hf.cell) : hf.nodeHeight(i, k);
      seen.set(key, (y = h + lift));
    }
    return y;
  };
  const mesh = gridAsphalt(
    name,
    outlines.map((outline) => ({ outline, at })),
    hf.cell,
    texture,
    tone,
  );
  if (land) {
    const { position, normal } = mesh.geometry.attributes;
    const n = new Vector3();
    for (let q = 0; q < position.count; q++) {
      const [x, z] = [position.getX(q), position.getZ(q)];
      n.set(
        land(x - 1, z) - land(x + 1, z),
        2,
        land(x, z - 1) - land(x, z + 1),
      ).normalize();
      normal.setXYZ(q, n.x, n.y, n.z);
    }
  }
  return mesh;
}

/** Collects a car park's asphalt faces (`buildLot`, its site's frame, `baseY` = the frame's world height) for one mesh in a road's tarmac. */
export class LotTarmac {
  private pos: number[] = [];
  private uv: number[] = [];

  face(site: Site, baseY: number): (q: V3[]) => void {
    return (q) => {
      const w = q.map(([x, y, z]): V3 => {
        const [wx, wz] = toWorld(site, x, z);
        return [wx, y + baseY, wz];
      });
      for (let i = 1; i + 1 < w.length; i++) {
        const [a, b, c] = [w[0], w[i], w[i + 1]];
        const up =
          (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
        for (const p of up > 0 ? [a, b, c] : [a, c, b]) {
          this.pos.push(...p);
          this.uv.push(p[0] / TILE, p[2] / TILE);
        }
      }
    };
  }

  /** `tint` = its colour over the road's tile (linear). */
  mesh(
    name: string,
    texture: RoadSurfaceId,
    tint?: readonly [number, number, number],
  ): Mesh {
    const mesh = asphaltMesh(name, this.pos, this.uv, texture);
    if (tint) {
      const color = new Float32Array(this.pos.length);
      for (let i = 0; i < color.length; i++) color[i] = tint[i % 3];
      mesh.geometry.setAttribute('color', new BufferAttribute(color, 3));
      (mesh.material as MeshStandardMaterial).vertexColors = true;
    }
    return mesh;
  }
}
