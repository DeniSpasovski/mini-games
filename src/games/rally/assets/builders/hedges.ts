import {
  BufferAttribute,
  BufferGeometry,
  Color,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
  Vector3,
} from 'three';
import { Rng } from '../../../../shared/rng';
import type { AssetBuilder } from '../types';
import face from './hedge/face.webp';
import faceN from './hedge/face-n.webp';
import { PACK_TEXTURES } from './tree-packs.data';
import { untinted } from './tree-packs';

/**
 * A hedge clipped square (box, privet): a 2.1 m stretch, laid end to end. The clipped face is a tile of the bush pack's
 * own leaves (`scripts/plants/bake-hedge.py`), and sprigs of the same leaves stand out of it, so that its edges are leaves
 * and not a line. Evergreen: the same all year.
 */

/** Length of a stretch along x (m): whole tiles, so the next one goes on with the picture. */
export const HEDGE_LENGTH = 2.1;
const TILE = 0.7;
const HEIGHT = 1.5;
/** Half its depth at the foot and at the top. */
const FOOT = 0.42;
const TOP = 0.37;
/** Rounding of the clipped edges. */
const ROUND = 0.07;
/** Side of a sprig (m). */
const SPRIG = 0.21;
/** Sprigs on a stretch per level: all over it; the edges only; none. */
const SPRIGS = [210, 70, 0];

/** The clipped outline from the foot of one side over the top to the other: z, y. */
const OUTLINE: [number, number][] = [
  [-FOOT, -0.15],
  [-FOOT, 0.3],
  [-(FOOT + TOP) / 2, 0.75],
  [-TOP - 0.01, HEIGHT - ROUND * 2],
  [-TOP + 0.01, HEIGHT - ROUND * 0.7],
  [-TOP + ROUND, HEIGHT],
  [0, HEIGHT + 0.01],
  [TOP - ROUND, HEIGHT],
  [TOP - 0.01, HEIGHT - ROUND * 0.7],
  [TOP + 0.01, HEIGHT - ROUND * 2],
  [(FOOT + TOP) / 2, 0.75],
  [FOOT, 0.3],
  [FOOT, -0.15],
];

/** Darker towards the ground, which keeps the sky off it. */
const shade = (y: number) => 0.5 + 0.5 * Math.min(1, Math.max(0, y / 0.7));

class Faces {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];

  tri(...v: { p: Vector3; n: Vector3; uv: [number, number]; k: number }[]) {
    for (const { p, n, uv, k } of v) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(...uv);
      this.col.push(k, k, k);
    }
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    for (const [name, data, size] of [
      ['position', this.pos, 3],
      ['normal', this.nor, 3],
      ['uv', this.uv, 2],
      ['color', this.col, 3],
    ] as const)
      g.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
    g.computeBoundingSphere();
    return g;
  }
}

/** The clipped body, its faces a little uneven where the shears went (even at its ends, where the next one meets it). */
function body(seed: number, lod: number): BufferGeometry {
  const rng = new Rng(seed * 31 + 7);
  const waves = Array.from({ length: 4 }, () => [
    rng.range(2, 6),
    rng.range(1.5, 5),
    rng.range(0, 7),
  ]);
  const steps = [10, 4, 1][lod];
  const line =
    lod === 2 ? [0, 3, 5, 6, 7, 9, 12].map((i) => OUTLINE[i]) : OUTLINE;
  const along = [0];
  for (let i = 1; i < line.length; i++)
    along.push(
      along[i - 1] +
        Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]),
    );
  // (the picture stands upright on both sides: mirrored along the middle of the top)
  const total = along[along.length - 1];
  const out = line.map((_, i) => {
    const [a, b] = [
      line[Math.max(0, i - 1)],
      line[Math.min(line.length - 1, i + 1)],
    ];
    return new Vector3(0, b[0] - a[0], a[1] - b[1]).normalize();
  });
  const at = (i: number, q: number) => {
    const x = (i / steps - 0.5) * HEDGE_LENGTH;
    const even = Math.sin((Math.PI * i) / steps);
    let bump = 0;
    for (const [fx, fy, phase] of waves)
      bump += 0.009 * Math.sin(x * fx + along[q] * fy + phase);
    const [z, y] = line[q];
    return {
      p: new Vector3(x, y, z).addScaledVector(out[q], lod ? 0 : bump * even),
      n: out[q],
      uv: [x / TILE, -Math.min(along[q], total - along[q]) / TILE] as [
        number,
        number,
      ],
      k: shade(y),
    };
  };
  const f = new Faces();
  for (let i = 0; i < steps; i++)
    for (let q = 0; q + 1 < line.length; q++) {
      const [a, b, c, d] = [
        at(i, q),
        at(i + 1, q),
        at(i + 1, q + 1),
        at(i, q + 1),
      ];
      f.tri(a, d, c);
      f.tri(a, c, b);
    }
  // Its ends: seen where a hedge stops, and in the bends of a street.
  for (const side of [-1, 1]) {
    const n = new Vector3(side, 0, 0);
    const end = (q: number) => ({
      p: new Vector3((side * HEDGE_LENGTH) / 2, line[q][1], line[q][0]),
      n,
      uv: [line[q][0] / TILE, -line[q][1] / TILE] as [number, number],
      k: shade(line[q][1]),
    });
    for (let q = 1; q + 1 < line.length; q++)
      if (side < 0) f.tri(end(0), end(q + 1), end(q));
      else f.tri(end(0), end(q), end(q + 1));
  }
  return f.build();
}

/** Where a sprig of the leaf texture starts and which way it grows, in its quarter: uv of the stem, out, across. */
const SPRIG_UV: [number, number, number, number, number, number][] = [
  [0.25, 0, 0, 0.5, 0.5, 0],
  [0.75, 0, 0, 0.5, 0.5, 0],
  [0, 0.75, 0.5, 0, 0, 0.5],
  [1, 0.75, -0.5, 0, 0, 0.5],
];

function sprigs(seed: number, lod: number): BufferGeometry {
  const rng = new Rng(seed * 17 + lod);
  const f = new Faces();
  const up = new Vector3(0, 1, 0);
  for (let i = 0; i < SPRIGS[lod]; i++) {
    const n = new Vector3();
    const p = new Vector3(rng.range(-0.5, 0.5) * HEDGE_LENGTH, 0, 0);
    const side = rng.chance(0.5) ? 1 : -1;
    // Close up a third stands along the clipped edges, whose line would show first; further off all of it.
    if (lod || rng.chance(0.34)) {
      n.set(0, 1, side).normalize();
      p.set(p.x, HEIGHT - 0.03, side * (TOP - 0.03));
    } else if (rng.chance(0.22)) {
      n.set(0, 1, 0);
      p.set(p.x, HEIGHT, rng.range(-TOP, TOP));
    } else {
      const y = rng.range(0.02, HEIGHT - 0.05);
      n.set(0, 0.04, side).normalize();
      p.set(p.x, y, side * (FOOT + (TOP - FOOT) * (y / HEIGHT)));
    }
    // Leaning any way over the face, more up than down, its stem inside.
    const lean = rng.range(0.3, 0.7);
    const turn = rng.range(0, Math.PI * 2);
    const flat = new Vector3(1, 0, 0);
    const other = new Vector3().crossVectors(n, flat);
    const grow = flat
      .multiplyScalar(Math.cos(turn))
      .addScaledVector(other, Math.sin(turn))
      .addScaledVector(up, 0.35)
      .addScaledVector(n, -up.dot(n) * 0.35)
      .normalize()
      .multiplyScalar(Math.sqrt(1 - lean * lean))
      .addScaledVector(n, lean);
    const across = new Vector3().crossVectors(grow, n).normalize();
    const size = SPRIG * rng.range(0.8, 1.1);
    p.addScaledVector(grow, -size * 0.55 * lean - 0.03);
    const lit = n.clone().addScaledVector(up, 0.35).normalize();
    const [u, v, du, dv, su, sv] = rng.pick(SPRIG_UV);
    const tone = rng.range(0.7, 0.95);
    const at = (a: number, b: number) => {
      const q = p
        .clone()
        .addScaledVector(grow, a * size)
        .addScaledVector(across, b * size);
      return {
        p: q,
        n: lit,
        uv: [u + du * a + su * b, v + dv * a + sv * b] as [number, number],
        k: shade(q.y) * tone,
      };
    };
    const [a, b, c, d] = [at(0, -0.5), at(1, -0.5), at(1, 0.5), at(0, 0.5)];
    // Its front to the outside; both sides where the sky is behind it. Each is lit like the face it stands on.
    const front = new Vector3().crossVectors(grow, across).dot(n) > 0;
    const both = p.y > HEIGHT - SPRIG;
    if (front || both) {
      f.tri(a, b, c);
      f.tri(a, c, d);
    }
    if (!front || both) {
      f.tri(a, c, b);
      f.tri(a, d, c);
    }
  }
  return f.build();
}

const loader = typeof document === 'undefined' ? null : new TextureLoader();
const load = (url: string, colour: boolean, repeat: boolean) => {
  if (!loader) return null;
  const t = loader.load(url);
  // (glTF uv: origin top left)
  t.flipY = false;
  t.anisotropy = 8;
  t.minFilter = LinearMipmapLinearFilter;
  if (colour) t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
};

/** The normal maps' green points up the picture, whose v runs down. */
const GREEN_UP = new Vector2(1, -1);

let shared: { body: MeshStandardMaterial; sprig: MeshStandardMaterial } | null =
  null;

function materials() {
  if (shared) return shared;
  const { leaf, leafN } = PACK_TEXTURES.bush;
  shared = {
    body: new MeshStandardMaterial({
      map: load(face, true, true),
      normalMap: load(faceN, false, true),
      normalScale: GREEN_UP,
      vertexColors: true,
      roughness: 0.85,
    }),
    sprig: new MeshStandardMaterial({
      map: load(leaf, true, false),
      normalMap: load(leafN, false, false),
      normalScale: GREEN_UP,
      vertexColors: true,
      // (the pack's green down to the face's)
      color: new Color(0.95, 0.88, 1.5),
      roughness: 0.85,
      alphaTest: 0.5,
    }),
  };
  shared.body.name = 'hedge face';
  shared.sprig.name = 'hedge sprigs';
  shared.sprig.defines = { RALLY_FOLIAGE: 0.3 };
  untinted(shared.body);
  untinted(shared.sprig);
  return shared;
}

export const clippedHedge: AssetBuilder = ({ seed, lod }) => {
  const m = materials();
  return {
    parts: [
      { geometry: body(seed, lod), material: m.body },
      ...(SPRIGS[lod]
        ? [{ geometry: sprigs(seed, lod), material: m.sprig }]
        : []),
    ],
  };
};
