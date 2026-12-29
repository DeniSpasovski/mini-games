/**
 * Printed shirts in the crowd: the people in a plain light top wear either the stage's rally event logo on the chest
 * (event-logos.ts) or a top after a car livery (livery-shirts.ts). Their own atlas is repainted on a canvas, on the
 * garment's triangles only, so no new geometry, variants or draw calls. `setShirtStage` picks the prints of a stage.
 */
import {
  CanvasTexture,
  SRGBColorSpace,
  type Material,
  type Texture,
} from 'three';
import { PEOPLE_CAST } from '../../engine/people-cast.data';
import { castMaterial } from '../../engine/people-skin-material';
import { inSlices } from '../../engine/slices';
import { pictureSize } from '../../engine/small-pictures';
import { BONE } from '../builders/people-body';
import { castIndex, castMesh } from '../builders/people-cast';
import { EVENT_LOGO_FONT, EVENT_LOGO_STAGES, eventLogo } from './event-logos';
import { LIVERY_SHIRT_IDS, LIVERY_SHIRTS } from './livery-shirts';

/** The cast who wear printed tops. */
export const SHIRT_PEOPLE: readonly number[] = [
  'whitetee',
  'sweater',
  'vesttop',
].map(castIndex);

export type ShirtKind = 'logo' | 'livery';

/** The look `paint` of a printed top ('' = this person wears their own): `turn` alternates logo and livery. */
export function shirtLook(who: number, turn: number): string {
  if (!SHIRT_PEOPLE.includes(who)) return '';
  return turn % 2 ? 'shirt:livery' : 'shirt:logo';
}

/** Stages in North Macedonia: its flag is one of their three tops, on the sweater (the one worn in any weather). */
const MACEDONIAN_STAGES = [
  'ajvatovci',
  'vodno',
  'petralica',
  'galichica_west',
  'galichica_east',
  'prespa_ohrid',
];
const FLAG = 'macedonia';

/** Three tops a stage: the flag at home, the other designs in turn over the rest. */
const STAGE_LIVERIES: Record<string, string[]> = {};
const rotation = LIVERY_SHIRT_IDS.filter((id) => id !== FLAG);
const sweater = castIndex('sweater');
let turns = 0;
for (const stage of EVENT_LOGO_STAGES)
  STAGE_LIVERIES[stage] = SHIRT_PEOPLE.map((who) =>
    who === sweater && MACEDONIAN_STAGES.includes(stage)
      ? FLAG
      : rotation[turns++ % rotation.length],
  );

/** The livery a person's top takes on a stage. */
export function stageLivery(stageId: string, who: number): string {
  const tops = STAGE_LIVERIES[stageId] ?? STAGE_LIVERIES[EVENT_LOGO_STAGES[0]];
  return tops[Math.max(0, SHIRT_PEOPLE.indexOf(who))];
}

interface Shirt {
  who: number;
  kind: ShirtKind;
  map: CanvasTexture;
  /** The last repaint asked for: a slower, older one is dropped. */
  asked: number;
}

const shirts = new Map<string, Shirt>();
let stage = EVENT_LOGO_STAGES[0];
let override = '';

function repaintAll(): void {
  for (const s of shirts.values()) void repaint(s);
}

/** The stage whose logo and liveries are worn. */
export function setShirtStage(stageId: string): void {
  if (stageId === stage) return;
  stage = stageId;
  repaintAll();
}

/** Asset viewer: every printed top shows `logo:<stage>` or `livery:<id>`; '' = the stage's own. */
export function setShirtOverride(print: string): void {
  if (print === override) return;
  override = print;
  repaintAll();
}

const ARM_BONES: number[] = [BONE.upL, BONE.upR, BONE.foreL, BONE.foreR];

const garments = new Map<number, number[]>();

/**
 * The triangles of a person's top: the connected piece of their mesh that covers the chest (garments are separate pieces,
 * and the skin under them is not there).
 */
function* garment(who: number): Generator<void, number[]> {
  const known = garments.get(who);
  if (known) return known;
  const m = castMesh(who, 0);
  yield;
  const weld = new Map<string, number>();
  const root: number[] = [];
  const find = (a: number): number => {
    while (root[a] !== a) a = root[a] = root[root[a]];
    return a;
  };
  const id: number[] = [];
  for (let k = 0; k < m.n; k++) {
    const key = [0, 1, 2]
      .map((c) => Math.round(m.pos[k * 3 + c] * 5000))
      .join();
    let v = weld.get(key);
    if (v === undefined) {
      v = root.length;
      root.push(v);
      weld.set(key, v);
    }
    id.push(v);
    if (k % 256 === 0) yield;
  }
  for (let f = 0; f < m.index.length; f += 3) {
    const a = find(id[m.index[f]]);
    root[find(id[m.index[f + 1]])] = a;
    root[find(id[m.index[f + 2]])] = a;
  }
  const chest = new Map<number, number>();
  const mid = (f: number, c: number) =>
    (m.pos[m.index[f] * 3 + c] +
      m.pos[m.index[f + 1] * 3 + c] +
      m.pos[m.index[f + 2] * 3 + c]) /
    3;
  for (let f = 0; f < m.index.length; f += 3) {
    const y = mid(f, 1);
    if (y < 0.22 || y > 0.42 || Math.abs(mid(f, 0)) > 0.1 || mid(f, 2) < 0.05)
      continue;
    const piece = find(id[m.index[f]]);
    chest.set(piece, (chest.get(piece) ?? 0) + 1);
  }
  const top = [...chest].sort((a, b) => b[1] - a[1])[0]?.[0];
  const faces: number[] = [];
  for (let f = 0; f < m.index.length; f += 3)
    if (find(id[m.index[f]]) === top) faces.push(f);
  garments.set(who, faces);
  return faces;
}

/** Repaints the top's cloth with a livery, keeping the folds and the weave of the atlas as shading. */
function* paintLivery(
  g: CanvasRenderingContext2D,
  who: number,
  id: string,
): Generator<void, void> {
  const { width: W, height: H } = g.canvas;
  const m = castMesh(who, 0);
  const paint = LIVERY_SHIRTS[id];
  const faces = yield* garment(who);
  const before = g.getImageData(0, 0, W, H).data;
  yield;
  const out = g.getImageData(0, 0, W, H);
  yield;
  // How much each vertex goes with an arm, and the sleeve's seam: a straight line from the shoulder to the armpit.
  const armOf = (k: number) => {
    let sum = 0;
    for (let c = 0; c < 4; c++)
      if (ARM_BONES.includes(m.bone[k * 4 + c])) sum += m.weight[k * 4 + c];
    return sum / 255;
  };
  const [sx, sy] = PEOPLE_CAST[who].joints.shoulder;
  const seam = (y: number) => sx - 0.03 + Math.max(0, sy - y) * 0.1;
  const uv = (k: number) => [
    (m.uv[k * 2] / 65535) * W,
    (m.uv[k * 2 + 1] / 65535) * H,
  ];
  const luma = (o: number) => (before[o] + before[o + 1] + before[o + 2]) / 3;
  // The cloth's own middle grey: shading is measured against it.
  const grey = faces
    .map((f) => {
      const [a, b, c] = [0, 1, 2].map((n) => uv(m.index[f + n]));
      const px = Math.min(W - 1, Math.round((a[0] + b[0] + c[0]) / 3));
      const py = Math.min(H - 1, Math.round((a[1] + b[1] + c[1]) / 3));
      return luma((py * W + px) * 4);
    })
    .sort((a, b) => a - b);
  const ref = grey[grey.length >> 1] || 200;
  for (const f of faces) {
    yield;
    const v = [m.index[f], m.index[f + 1], m.index[f + 2]];
    const [a, b, c] = v.map(uv);
    const arm = v.map(armOf);
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(det) < 1e-9) continue;
    const x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])) + 1);
    const y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])) + 1);
    for (
      let py = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])) - 1);
      py <= y1;
      py++
    )
      for (
        let px = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])) - 1);
        px <= x1;
        px++
      ) {
        const u =
          ((px + 0.5 - a[0]) * (c[1] - a[1]) -
            (c[0] - a[0]) * (py + 0.5 - a[1])) /
          det;
        const w =
          ((b[0] - a[0]) * (py + 0.5 - a[1]) -
            (px + 0.5 - a[0]) * (b[1] - a[1])) /
          det;
        if (u < -0.05 || w < -0.05 || u + w > 1.05) continue;
        const at = (axis: number) =>
          m.pos[v[0] * 3 + axis] * (1 - u - w) +
          m.pos[v[1] * 3 + axis] * u +
          m.pos[v[2] * 3 + axis] * w;
        const o = (py * W + px) * 4;
        const x = at(0);
        const y = at(1);
        const sleeve =
          arm[0] * (1 - u - w) + arm[1] * u + arm[2] * w > 0.1 &&
          Math.abs(x) > seam(y);
        const colour = paint(x, y, at(2), sleeve);
        const rgb = parseInt(colour.slice(1), 16);
        const shade = Math.min(1.1, Math.max(0.6, luma(o) / ref));
        out.data[o] = ((rgb >> 16) & 255) * shade;
        out.data[o + 1] = ((rgb >> 8) & 255) * shade;
        out.data[o + 2] = (rgb & 255) * shade;
      }
  }
  g.putImageData(out, 0, 0);
}

/** Prints a logo flat on the front of the chest, over the folds. */
function* printLogo(
  g: CanvasRenderingContext2D,
  who: number,
  logo: HTMLCanvasElement,
): Generator<void, void> {
  const m = castMesh(who, 0);
  const top = PEOPLE_CAST[who].joints.clav[1] - 0.015;
  const size = 0.25;
  const src = (k: number) => [
    ((m.pos[k * 3] + size / 2) / size) * logo.width,
    ((top - m.pos[k * 3 + 1]) / size) * logo.height,
  ];
  const dst = (k: number) => [
    (m.uv[k * 2] / 65535) * g.canvas.width,
    (m.uv[k * 2 + 1] / 65535) * g.canvas.height,
  ];
  for (const f of yield* garment(who)) {
    yield;
    const v = [m.index[f], m.index[f + 1], m.index[f + 2]];
    if (
      v.some((k) => m.nor[k * 3 + 2] < 0.1 || m.pos[k * 3 + 2] < 0) ||
      v.every((k) => Math.abs(m.pos[k * 3]) > size / 2) ||
      v.every((k) => m.pos[k * 3 + 1] > top) ||
      v.every((k) => m.pos[k * 3 + 1] < top - size)
    )
      continue;
    const [a, b, c] = v.map(src);
    const [d, e, h] = v.map(dst);
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(det) < 1e-6) continue;
    // The affine map that takes the triangle on the logo onto the triangle on the atlas.
    const col = (j: number) => [
      ((e[j] - d[j]) * (c[1] - a[1]) - (h[j] - d[j]) * (b[1] - a[1])) / det,
      ((h[j] - d[j]) * (b[0] - a[0]) - (e[j] - d[j]) * (c[0] - a[0])) / det,
    ];
    const x = col(0);
    const y = col(1);
    const mid = [(d[0] + e[0] + h[0]) / 3, (d[1] + e[1] + h[1]) / 3];
    g.save();
    g.beginPath();
    for (const p of [d, e, h]) {
      // A pixel over the edge: no seam between neighbours.
      const l = Math.hypot(p[0] - mid[0], p[1] - mid[1]) || 1;
      g.lineTo(p[0] + (p[0] - mid[0]) / l, p[1] + (p[1] - mid[1]) / l);
    }
    g.clip();
    g.setTransform(
      x[0],
      y[0],
      x[1],
      y[1],
      d[0] - x[0] * a[0] - x[1] * a[1],
      d[1] - y[0] * a[0] - y[1] * a[1],
    );
    g.globalAlpha = 0.93;
    g.drawImage(logo, 0, 0);
    g.restore();
  }
}

async function repaint(s: Shirt): Promise<void> {
  const asked = ++s.asked;
  const bytes = PEOPLE_CAST[s.who].atlas as Uint8Array<ArrayBuffer>;
  const [atlas] = await Promise.all([
    createImageBitmap(new Blob([bytes], { type: 'image/webp' }), {
      premultiplyAlpha: 'none',
    }),
    document.fonts.load(EVENT_LOGO_FONT).catch(() => undefined),
  ]);
  if (asked !== s.asked) return;
  await inSlices(printed(s, atlas, asked));
}

/** `repaint`'s work, on a canvas of its own until the print is whole (some 50 ms for a livery). */
function* printed(
  s: Shirt,
  atlas: ImageBitmap,
  asked: number,
): Generator<void, void> {
  const work = document.createElement('canvas');
  work.width = atlas.width;
  work.height = atlas.height;
  const g = work.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(atlas, 0, 0);
  atlas.close();
  yield;
  const [kind, id] = override
    ? override.split(':')
    : [s.kind, s.kind === 'logo' ? stage : stageLivery(stage, s.who)];
  const logo = kind === 'logo' ? eventLogo(id) : undefined;
  yield* logo
    ? printLogo(g, s.who, logo)
    : paintLivery(g, s.who, LIVERY_SHIRTS[id] ? id : stageLivery(id, s.who));
  yield;
  if (asked !== s.asked) return;
  const canvas = s.map.image as HTMLCanvasElement;
  const [w, h] = pictureSize(work.width, work.height);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    s.map.dispose();
  }
  const to = canvas.getContext('2d', { willReadFrequently: true })!;
  to.clearRect(0, 0, canvas.width, canvas.height);
  to.drawImage(work, 0, 0, w, h);
  s.map.needsUpdate = true;
}

/** The repainted atlas of a printed top; undefined without a DOM (tests). */
function shirtMap(who: number, kind: ShirtKind): Texture | undefined {
  // No DOM or no image decoder in tests.
  if (
    typeof document === 'undefined' ||
    typeof createImageBitmap !== 'function'
  )
    return undefined;
  const key = `${who}|${kind}`;
  let s = shirts.get(key);
  if (!s) {
    // Plain cloth until the atlas is decoded: an empty canvas would be cut out whole.
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = pictureSize(1024, 1024);
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return undefined;
    g.fillStyle = PEOPLE_CAST[who].colors.torso;
    g.fillRect(0, 0, 1024, 1024);
    const map = new CanvasTexture(canvas);
    map.flipY = false;
    map.anisotropy = 4;
    map.colorSpace = SRGBColorSpace;
    s = { who, kind, map, asked: 0 };
    shirts.set(key, s);
    void repaint(s);
  }
  return s.map;
}

/** The material of a cast look: a printed top (`shirtLook`), else their own clothes or the staff's colours. */
export function castLookMaterial(
  who: number,
  low: boolean,
  paint = '',
): Material {
  if (!paint.startsWith('shirt:')) return castMaterial(who, low, paint);
  return castMaterial(
    who,
    low,
    paint,
    shirtMap(who, paint.slice(6) as ShirtKind),
  );
}
