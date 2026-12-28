import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  SRGBColorSpace,
} from 'three';
import { dataView, read } from '../../../shared/data-bin';
import { SOLID_UV, darkenBase } from './kit';

/**
 * Modelled items: meshes made in Blender by our own scripts and baked into `models/<set>.bin`
 * (`scripts/hole/models/bake.py`, which documents the file format). A loaded model replaces the builder of the
 * same item (`items/builders.ts`), gives the same attributes as the Mesher and is scaled to the catalog size.
 * `loadModels()` must finish before the first item is built (the pages await it; tests too).
 */
export type ModelSet = 'shared' | 'city' | 'toy' | 'animal' | 'construction';

const FILES: Record<ModelSet, () => URL> = {
  shared: () => new URL('./models/shared.bin', import.meta.url),
  city: () => new URL('./models/city.bin', import.meta.url),
  toy: () => new URL('./models/toy.bin', import.meta.url),
  animal: () => new URL('./models/animal.bin', import.meta.url),
  construction: () => new URL('./models/construction.bin', import.meta.url),
};

interface Level {
  /** Vertices and triangles; the rest are byte offsets into the data. */
  n: number;
  tris: number;
  pos: number;
  nrm: number;
  col: number;
  part: number;
  idx: number;
}

interface Model {
  min: [number, number, number];
  max: [number, number, number];
  lods: Level[];
  data: Uint8Array;
}

/** By `<item id>#<variant>`. */
const models = new Map<string, Model>();
const loaded = new Map<string, Promise<void>>();

/** Add the models of one baked file. */
export function addModels(file: Uint8Array): void {
  if (file.length < 8) throw new Error('models: empty file');
  const view = dataView(file);
  if (view.getUint32(0, false) !== 0x484d4431)
    throw new Error('models: not a HMD1 file');
  const head = view.getUint32(4, true);
  const json = JSON.parse(
    new TextDecoder().decode(file.subarray(8, 8 + head)),
  ) as {
    models: Record<string, Omit<Model, 'data'>>;
  };
  const data = file.subarray(8 + head);
  for (const [key, m] of Object.entries(json.models))
    models.set(key, { ...m, data });
}

/** Fetch (or read, in node) and add the model files; each only once. */
export function loadModels(
  sets: ModelSet[] = Object.keys(FILES) as ModelSet[],
): Promise<void> {
  return Promise.all(
    sets.map((set) => {
      let p = loaded.get(set);
      if (!p) loaded.set(set, (p = read(FILES[set]()).then(addModels)));
      return p;
    }),
  ).then(() => {});
}

const color = new Color();

/**
 * The model of an item variant at a level of detail, footprint w x d centred, standing on y = 0 and h high;
 * null when the item has none. A variant without its own model takes variant 0.
 */
export function modelGeometry(
  id: string,
  variant: number,
  lod: number,
  w: number,
  d: number,
  h: number,
): BufferGeometry | null {
  const model = models.get(`${id}#${variant}`) ?? models.get(`${id}#0`);
  if (!model) return null;
  const level = model.lods[Math.min(lod, model.lods.length - 1)];
  const { data, min, max } = model;
  const view = dataView(data);
  const scale = [w, h, d].map(
    (size, k) => size / Math.max(1e-6, max[k] - min[k]),
  );
  const base = [-(w / 2), 0, -(d / 2)];
  const count = level.tris * 3;
  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const paint = new Float32Array(count);
  const look = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const v = view.getUint16(level.idx + i * 2, true);
    let length = 0;
    for (let k = 0; k < 3; k++) {
      const q = view.getUint16(level.pos + (v * 3 + k) * 2, true) / 65535;
      pos[i * 3 + k] = base[k] + q * (max[k] - min[k]) * scale[k];
      const n = view.getInt8(level.nrm + v * 3 + k) / 127 / scale[k];
      nrm[i * 3 + k] = n;
      length += n * n;
    }
    length = Math.sqrt(length) || 1;
    for (let k = 0; k < 3; k++) nrm[i * 3 + k] /= length;
    const c = level.col + v * 3;
    color.setRGB(
      data[c] / 255,
      data[c + 1] / 255,
      data[c + 2] / 255,
      SRGBColorSpace,
    );
    col.set([color.r, color.g, color.b], i * 3);
    uv.set(SOLID_UV, i * 2);
    const part = level.part + v * 3;
    paint[i] = data[part];
    look[i * 2] = data[part + 1];
    look[i * 2 + 1] = data[part + 2];
  }
  darkenBase(pos, col);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('paint', new Float32BufferAttribute(paint, 1));
  g.setAttribute('look', new Float32BufferAttribute(look, 2));
  g.computeBoundingBox();
  return g;
}
