import { BufferAttribute, BufferGeometry, Color, Vector3 } from 'three';
import { Rng } from '../../../../../shared/rng';
import type { Local, V3 } from '../../ajvatovci/hilltop/build/shapes';

/**
 * Old dry-stacked walls of big flat stones, each one modelled: courses of uneven height, the long stones of two walls
 * taking turns at their corner, dark gaps between. The walls stand a little proud of a dark core the caller draws
 * (`CORE` behind the plane).
 */
export const CORE = 0.05;

export interface StackedWall {
  /** The axis the wall faces, and which way. */
  axis: 'x' | 'z';
  sign: number;
  /** Its plane on that axis, and where it runs on the other. */
  at: number;
  from: number;
  to: number;
  /** Its corner stones at `from` / `to`: on the even courses, the odd ones, all (a free end), or none (it runs on). */
  corners: [Corner, Corner];
  /** Stones right through a wall this thick, seen from both sides. */
  through?: number;
  /** Left open: along the wall, and up it. */
  hole?: [u: [number, number], y: [number, number]];
}
type Corner = 'even' | 'odd' | 'all' | 'none';

/** How far a corner stone reaches along the other wall. */
const DEEP = 0.4;
const GAP = 0.012;
const TINTS = ['#aaa9a7', '#94948f', '#bcb8b2', '#82817f', '#a89e92'].map(
  (c) => new Color(c),
);
const PALE = new Color('#fffdf6');

/** Course heights from the foot to the top, the same for every wall of a house. */
export function courses(seed: number, foot: number, top: number): number[] {
  const rng = new Rng(seed);
  const out = [foot];
  while (top - out[out.length - 1] > 0.42)
    out.push(out[out.length - 1] + rng.range(0.15, 0.34));
  const last = out[out.length - 1];
  if (top - last > 0.3) out.push(last + (top - last) / 2);
  return [...out, top];
}

export function stackedWalls(
  l: Local,
  seed: number,
  ys: number[],
  walls: StackedWall[],
): void {
  const rng = new Rng(seed);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const [ab, ac, n] = [new Vector3(), new Vector3(), new Vector3()];

  for (const w of walls) {
    const at = (u: number, y: number, out: number): Vector3 =>
      w.axis === 'z'
        ? new Vector3(u, y, w.at + w.sign * out)
        : new Vector3(w.at + w.sign * out, y, u);
    const dir = (u: number, y: number, out: number): Vector3 =>
      at(u, y, out)
        .sub(at(0, 0, 0))
        .normalize();

    /** One stone: an uneven face, its edge rounded back into the gap. */
    const stone = (
      u0: number,
      u1: number,
      y0: number,
      y1: number,
      ends: [boolean, boolean],
    ): void => {
      const tint = (rng.next() < 0.05 ? PALE : TINTS[rng.int(0, 4)])
        .clone()
        .multiplyScalar(rng.range(1.35, 1.95));
      const dark = tint.clone().multiplyScalar(0.55);
      const shift = [rng.next() * 4, rng.next() * 4];
      const out = rng.range(0.008, 0.04);
      const cut = Math.min(0.07, (y1 - y0) * 0.35, (u1 - u0) * 0.25);
      const j = (r: number) => rng.range(-r, r);
      // (outline from the lower left, its corners worn off; at the house's corner it runs out square)
      const [a, b] = ends.map((e) => (e ? 0.012 : cut));
      const ring: [number, number][] = [
        [u0 + a + j(0.01), y0],
        [(u0 + u1) / 2 + j(0.1 * (u1 - u0)), y0 + j(0.008)],
        [u1 - b + j(0.01), y0],
        [u1, y0 + cut * rng.range(0.4, 1)],
        [u1, y1 - cut * rng.range(0.4, 1)],
        [u1 - b + j(0.01), y1],
        [(u0 + u1) / 2 + j(0.1 * (u1 - u0)), y1 + j(0.008)],
        [u0 + a + j(0.01), y1],
        [u0, y1 - cut * rng.range(0.4, 1)],
        [u0, y0 + cut * rng.range(0.4, 1)],
      ];
      const [cu, cy] = [(u0 + u1) / 2, (y0 + y1) / 2];
      const inset = 0.02;
      const inner = ring.map(([u, y]): [number, number] => [
        u - Math.sign(u - cu) * Math.min(inset, Math.abs(u - cu)),
        y - Math.sign(y - cy) * Math.min(inset, Math.abs(y - cy)),
      ]);
      const tri = (
        p: [Vector3, Vector3, Vector3],
        ns: [Vector3, Vector3, Vector3],
        cs: [Color, Color, Color],
        st: [number, number][],
      ): void => {
        ab.subVectors(p[1], p[0]);
        ac.subVectors(p[2], p[0]);
        const order =
          n.crossVectors(ab, ac).dot(ns[0]) < 0 ? [0, 2, 1] : [0, 1, 2];
        for (const i of order) {
          pos.push(p[i].x, p[i].y, p[i].z);
          nor.push(ns[i].x, ns[i].y, ns[i].z);
          uv.push(st[i][0] + shift[0], st[i][1] + shift[1]);
          col.push(cs[i].r, cs[i].g, cs[i].b);
        }
      };
      for (const back of w.through ? [false, true] : [false]) {
        const o = (d: number) => (back ? -w.through! - d : d);
        const s = back ? -1 : 1;
        const tilt: [number, number] = [j(0.12), j(0.1)];
        const face = dir(tilt[0], tilt[1], s);
        const front = inner.map(([u, y]) =>
          at(u, y, o(out - tilt[0] * (u - cu) * 0.25 - tilt[1] * (y - cy))),
        );
        // (broken faces: no two corners at one depth, each facet flat)
        const deepest = Math.min(0.016, (y1 - y0) * 0.09);
        front.forEach((p) => p.add(at(0, 0, j(deepest)).sub(at(0, 0, 0))));
        const [mu, my] = [cu + j(0.2) * (u1 - u0), cy + j(0.15) * (y1 - y0)];
        const middle = at(mu, my, o(out + rng.range(0, deepest * 1.4)));
        for (let i = 0; i < front.length; i++) {
          const k = (i + 1) % front.length;
          const flat = new Vector3()
            .subVectors(front[i], middle)
            .cross(new Vector3().subVectors(front[k], middle))
            .normalize();
          if (flat.dot(face) < 0) flat.negate();
          tri(
            [middle, front[i], front[k]],
            [flat, flat, flat],
            [tint, tint, tint],
            [[mu, my], inner[i], inner[k]],
          );
        }
        const edge = ring.map(([u, y]) => at(u, y, o(-CORE - 0.01)));
        const round = ring.map(([u, y]) =>
          dir(
            ((u - cu) / (u1 - u0)) * 1.6,
            ((y - cy) / (y1 - y0)) * 1.6,
            s * 0.7,
          ),
        );
        for (let i = 0; i < ring.length; i++) {
          const k = (i + 1) % ring.length;
          // (a corner stone's end is drawn whole below)
          if ((i === 3 && ends[1]) || (i === 8 && ends[0])) continue;
          tri(
            [front[i], front[k], edge[k]],
            [face, face, round[k]],
            [tint, tint, dark],
            [inner[i], inner[k], ring[k]],
          );
          tri(
            [front[i], edge[k], edge[i]],
            [face, round[k], round[i]],
            [tint, dark, dark],
            [inner[i], ring[k], ring[i]],
          );
        }
      }
      for (const [k, sign] of [
        [0, -1],
        [1, 1],
      ]) {
        if (!ends[k]) continue;
        // Its end on the other wall: out past the plane there as its face is here.
        const deep = w.through ? w.through + out : DEEP - GAP + j(0.05);
        const u = k ? u1 : u0;
        const [lo, hi] = [y0 + 0.012, y1 - 0.012];
        const side = dir(sign, 0, 0);
        const inU = inner[k ? 3 : 8][0];
        const p = [
          at(inU, lo, out),
          at(u, lo + 0.01, out - 0.03),
          at(u, lo, -deep),
          at(u, hi, -deep),
          at(u, hi - 0.01, out - 0.03),
          at(inU, hi, out),
        ];
        const st = [0, 0.03, deep, deep, 0.03, 0].map(
          (d, i): [number, number] => [d, i < 3 ? lo : hi],
        );
        for (let i = 1; i + 1 < p.length; i++)
          tri(
            [p[0], p[i], p[i + 1]],
            [side, side, side],
            [tint, tint, tint],
            [st[0], st[i], st[i + 1]],
          );
      }
    };

    for (let c = 0; c + 1 < ys.length; c++) {
      const mine = w.corners.map(
        (k) => k === 'all' || k === (c % 2 ? 'odd' : 'even'),
      ) as [boolean, boolean];
      const proud = () => rng.range(0.01, 0.035);
      const u0 = mine[0]
        ? w.from - proud()
        : w.from + (w.corners[0] === 'none' ? 0 : DEEP);
      const u1 = mine[1]
        ? w.to + proud()
        : w.to - (w.corners[1] === 'none' ? 0 : DEEP);
      const cuts = [u0];
      while (u1 - cuts[cuts.length - 1] > 0.95)
        cuts.push(
          cuts[cuts.length - 1] +
            Math.min(rng.range(0.32, 1), (u1 - cuts[cuts.length - 1]) * 0.7),
        );
      cuts.push(u1);
      for (let i = 0; i + 1 < cuts.length; i++) {
        const ends: [boolean, boolean] = [
          i === 0 && mine[0],
          i + 2 === cuts.length && mine[1],
        ];
        const [a, b] = [
          cuts[i] + (ends[0] ? 0 : GAP),
          cuts[i + 1] - (ends[1] ? 0 : GAP),
        ];
        const [lo, hi] = [ys[c] + GAP / 2, ys[c + 1] - GAP / 2];
        const lay = (p: number, q: number, y0: number, y1: number) => {
          if (q - p < 0.06 || y1 - y0 < 0.05) return;
          const e: [boolean, boolean] = [
            ends[0] && p === a,
            ends[1] && q === b,
          ];
          // Now and then two thin ones in a thick one's place.
          if (y1 - y0 > 0.2 && !e[0] && !e[1] && rng.next() < 0.3) {
            const m = y0 + (y1 - y0) * rng.range(0.38, 0.62);
            stone(p, q, y0, m - GAP / 2, e);
            stone(p, q, m + GAP / 2, y1, e);
          } else stone(p, q, y0, y1, e);
        };
        const h = w.hole;
        if (
          !h ||
          b <= h[0][0] ||
          a >= h[0][1] ||
          hi <= h[1][0] ||
          lo >= h[1][1]
        )
          lay(a, b, lo, hi);
        else {
          lay(a, h[0][0], lo, hi);
          lay(h[0][1], b, lo, hi);
          const [p, q] = [Math.max(a, h[0][0]), Math.min(b, h[0][1])];
          lay(p, q, lo, h[1][0]);
          lay(p, q, h[1][1], hi);
        }
      }
    }
  }
  const g = new BufferGeometry();
  const set = (name: string, list: number[], size: number) =>
    g.setAttribute(name, new BufferAttribute(new Float32Array(list), size));
  set('position', pos, 3);
  set('normal', nor, 3);
  set('uv', uv, 2);
  set('color', col, 3);
  l.add('limestone', g, '#ffffff');
}

/** A core of a stacked wall, drawn `CORE` inside its planes. */
export const core = (l: Local, a: V3, b: V3): void =>
  l.box(
    'drystone',
    [a[0] + CORE, a[1], a[2] + CORE],
    [b[0] - CORE, b[1], b[2] - CORE],
    '#3b332b',
  );
