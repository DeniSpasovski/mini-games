import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  type Material,
} from 'three';
import type { CrewLivery } from '../../cars/shared/livery';
import { crewSuitMaterial } from '../../engine/crew-suit-material';
import { suitSurf } from './crew-suit';
import { suitLayers, type Layer } from './crew-suit-designs';
import type { Surf } from './people-surf';
import { tailor } from './people-tailor';

/**
 * Paints a livery's suit (crew-suit-designs.ts) into a texture in the suit's own uv map: the colour of every texel from
 * the point of the garment (rest frame) it covers. Sharp edges at any mesh density, on every level of detail alike.
 */

/** Texture size: about 3 mm of cloth a texel. */
export const PAINT_SIZE = 1024;
/** Texels the islands of the uv map are grown by, so mip levels don't pick up the background. */
const PAD = 4;

interface Texels {
  /** The covered texels as points of a surface, for the design's fields. */
  s: Surf;
  /** Texel index of each point. */
  at: Int32Array;
  /** For each texel around the islands: it and the texel it copies, in filling order. */
  pad: Int32Array;
}

let cached: Texels | undefined;

/** The suit's close-up mesh rasterised into its uv map. */
function texels(): Texels {
  if (cached) return cached;
  const mesh = suitSurf(0);
  const { pos, nor, uv, arm, leg } = mesh.a;
  const N = PAINT_SIZE;
  const owner = new Int32Array(N * N).fill(-1);
  const at = new Int32Array(N * N);
  const P = new Float32Array(N * N * 3);
  const Nn = new Float32Array(N * N * 3);
  const U = new Float32Array(N * N * 2);
  const A = new Float32Array(N * N);
  const L = new Float32Array(N * N);
  let n = 0;
  for (let k = 0; k < mesh.idx.length; k += 3) {
    const [a, b, c] = [mesh.idx[k], mesh.idx[k + 1], mesh.idx[k + 2]];
    const x = [uv![a * 2] * N, uv![b * 2] * N, uv![c * 2] * N];
    const y = [uv![a * 2 + 1] * N, uv![b * 2 + 1] * N, uv![c * 2 + 1] * N];
    const det = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2]);
    if (Math.abs(det) < 1e-9) continue;
    for (
      let row = Math.max(0, Math.floor(Math.min(...y)));
      row <= Math.min(N - 1, Math.ceil(Math.max(...y)));
      row++
    )
      for (
        let col = Math.max(0, Math.floor(Math.min(...x)));
        col <= Math.min(N - 1, Math.ceil(Math.max(...x)));
        col++
      ) {
        const t = row * N + col;
        if (owner[t] >= 0) continue;
        const px = col + 0.5;
        const py = row + 0.5;
        const l0 =
          ((y[1] - y[2]) * (px - x[2]) + (x[2] - x[1]) * (py - y[2])) / det;
        const l1 =
          ((y[2] - y[0]) * (px - x[2]) + (x[0] - x[2]) * (py - y[2])) / det;
        const l2 = 1 - l0 - l1;
        if (l0 < -1e-4 || l1 < -1e-4 || l2 < -1e-4) continue;
        owner[t] = n;
        at[n] = t;
        for (let j = 0; j < 3; j++) {
          P[n * 3 + j] =
            l0 * pos[a * 3 + j] + l1 * pos[b * 3 + j] + l2 * pos[c * 3 + j];
          Nn[n * 3 + j] =
            l0 * nor[a * 3 + j] + l1 * nor[b * 3 + j] + l2 * nor[c * 3 + j];
        }
        U[n * 2] = px / N;
        U[n * 2 + 1] = py / N;
        A[n] = l0 * arm[a] + l1 * arm[b] + l2 * arm[c];
        L[n++] = l0 * leg[a] + l1 * leg[b] + l2 * leg[c];
      }
  }
  // Grow the islands: each pass copies the covered neighbours into the empty texels next to them.
  const pad: number[] = [];
  const filled = Uint8Array.from(owner, (o) => (o >= 0 ? 1 : 0));
  let edge = Array.from(at.subarray(0, n));
  for (let pass = 0; pass < PAD; pass++) {
    const next: number[] = [];
    for (const t of edge) {
      const col = t % N;
      for (const m of [
        col > 0 ? t - 1 : -1,
        col < N - 1 ? t + 1 : -1,
        t - N,
        t + N,
      ]) {
        if (m < 0 || m >= N * N || filled[m]) continue;
        filled[m] = 1;
        pad.push(m, t);
        next.push(m);
      }
    }
    edge = next;
  }
  cached = {
    s: {
      n,
      idx: [],
      a: {
        pos: P.slice(0, n * 3),
        nor: Nn.slice(0, n * 3),
        uv: U.slice(0, n * 2),
        arm: A.slice(0, n),
        leg: L.slice(0, n),
        w: new Float32Array(0),
      },
    },
    at: at.slice(0, n),
    pad: Int32Array.from(pad),
  };
  return cached;
}

/** The colour of the design at point `i`, into `out` (sRGB 0..255). */
function colorAt(
  layers: (Layer & { rgb?: number[] })[],
  s: Surf,
  i: number,
  out: Uint8Array,
  o: number,
): void {
  let dim = 1;
  next: for (let k = 0; k < layers.length; k++) {
    const l = layers[k];
    const f = l.fields;
    for (let j = 0; j < f.length; j++) if (f[j](s, i) < 0) continue next;
    if (l.dim !== undefined) {
      dim *= l.dim;
      continue;
    }
    const c = l.rgb ?? (l.color as (s: Surf, i: number) => number[])(s, i);
    out[o] = c[0] * dim;
    out[o + 1] = c[1] * dim;
    out[o + 2] = c[2] * dim;
    return;
  }
}

/** Points painted in one go: about 10 ms. */
const SLICE = 20000;

/** Paints `lv`'s suit a slice at a time: each call does the next one and returns the pixels once all are done. */
function painter(lv: CrewLivery): () => Uint8Array<ArrayBuffer> | undefined {
  const { s, at, pad } = texels();
  const layers = suitLayers(tailor('male', 0), lv).map((l) => ({
    ...l,
    rgb: typeof l.color === 'string' ? rgbOf(l.color) : undefined,
  }));
  const data = new Uint8Array(PAINT_SIZE * PAINT_SIZE * 4).fill(255);
  let i = 0;
  return () => {
    for (const end = Math.min(s.n, i + SLICE); i < end; i++)
      colorAt(layers, s, i, data, at[i] * 4);
    if (i < s.n) return;
    for (let k = 0; k < pad.length; k += 2)
      data.copyWithin(pad[k] * 4, pad[k + 1] * 4, pad[k + 1] * 4 + 3);
    return data;
  };
}

const rgbOf = (css: string): number[] =>
  [1, 3, 5].map((o) => parseInt(css.slice(o, o + 2), 16));

/** The texture of a livery's suit: RGBA bytes, `PAINT_SIZE` square, row 0 at v = 0; white where no cloth is. */
export function paintSuit(lv: CrewLivery): Uint8Array<ArrayBuffer> {
  const step = painter(lv);
  let data: Uint8Array<ArrayBuffer> | undefined;
  while (!(data = step()));
  return data;
}

/** Liveries painted and kept: a car and a ghost or two. */
const KEEP = 4;
const materials = new Map<string, Material>();

/**
 * The texture of `lv`'s suit, in its main colour at once and painted over the next frames, so no frame waits for it.
 */
function suitTexture(lv: CrewLivery): DataTexture {
  const plain = new Uint8Array(PAINT_SIZE * PAINT_SIZE * 4).fill(255);
  new Uint32Array(plain.buffer).fill(
    new Uint32Array(new Uint8Array([...rgbOf(lv.main), 255]).buffer)[0],
  );
  const map = new DataTexture(plain, PAINT_SIZE, PAINT_SIZE);
  map.colorSpace = SRGBColorSpace;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  let step: ReturnType<typeof painter> | undefined;
  const work = (): void => {
    const data = (step ??= painter(lv))();
    if (!data) {
      setTimeout(work);
      return;
    }
    plain.set(data);
    map.needsUpdate = true;
  };
  setTimeout(work);
  return map;
}

/** The material of the suit of `lv` (made once, then kept). */
export function suitMaterial(lv: CrewLivery): Material {
  const key = JSON.stringify(lv);
  let m = materials.get(key);
  if (m) return m;
  m = crewSuitMaterial(suitTexture(lv));
  materials.set(key, m);
  if (materials.size > KEEP) {
    const [old, dropped] = materials.entries().next().value!;
    materials.delete(old);
    // (three uploads it again if something still draws with it.)
    (dropped.userData.paint as DataTexture).dispose();
    dropped.dispose();
  }
  return m;
}
