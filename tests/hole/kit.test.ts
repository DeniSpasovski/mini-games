import { expect, test } from '@rstest/core';
import { MATERIALS, Mesher } from '../../src/games/hole/items/kit';
import { SURFACES } from '../../src/games/hole/items/surfaces';
import { addModels, modelGeometry } from '../../src/games/hole/items/models';

// The soft shapes of the kit: both detail levels, normals, materials, the new primitives and the model loader.

const build = (lod: 0 | 1, fn: (m: Mesher) => void) => {
  const m = new Mesher(lod);
  fn(m);
  return m.build();
};
type Geo = ReturnType<typeof build>;
const count = (g: Geo) => g.getAttribute('position').count / 3;
const size = (g: Geo) => {
  const b = g.boundingBox!;
  return [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z];
};

/** Every triangle turns outwards (by its winding) and no normal is missing. */
function expectClosedShading(g: Geo, outwards = true): void {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  let bad = 0;
  let flipped = 0;
  for (let t = 0; t < p.count; t += 3) {
    const at = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)];
    const [a, b, c] = [at(t), at(t + 1), at(t + 2)];
    const u = b.map((v, k) => v - a[k]);
    const w = c.map((v, k) => v - a[k]);
    const face = [
      u[1] * w[2] - u[2] * w[1],
      u[2] * w[0] - u[0] * w[2],
      u[0] * w[1] - u[1] * w[0],
    ];
    const area = Math.hypot(...face);
    for (let i = t; i < t + 3; i++) {
      const len = Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
      if (!(Math.abs(len - 1) < 1e-3)) bad++;
      else if (
        area > 1e-9 &&
        n.getX(i) * face[0] + n.getY(i) * face[1] + n.getZ(i) * face[2] < 0
      )
        flipped++;
    }
  }
  expect({ bad, flipped: outwards ? flipped : 0 }).toEqual({
    bad: 0,
    flipped: 0,
  });
}

const SHAPES: [string, (m: Mesher) => void][] = [
  ['box', (m) => m.box(0, 0, 0, 2, 1, 3, 0x808080)],
  ['tapered box', (m) => m.box(0, 0, 0, 2, 1, 2, 0x808080, { taper: 0.6 })],
  ['cylinder', (m) => m.cyl(0, 0, 0, 1, 0.8, 2, 8, 0x808080)],
  ['wheel', (m) => m.cyl(0, 1, 0, 1, 1, 0.5, 10, 0x808080, { axis: 'z' })],
  ['cone', (m) => m.cyl(0, 0, 0, 1, 0, 2, 8, 0x808080)],
  ['ball', (m) => m.ball(0, 1, 0, 1, 1, 1, 0x808080)],
  ['pillow', (m) => m.ball(0, 1, 0, 1, 1, 1, 0x808080, { square: 5 })],
  [
    'lathe',
    (m) =>
      m.lathe(
        0,
        0,
        0,
        [
          [0.6, 0],
          [1, 0.5],
          [0.4, 1.5],
          [0.4, 2],
        ],
        0x808080,
      ),
  ],
  ['capsule', (m) => m.capsule([0, 0, 0], [1, 1, 0.5], 0.3, 0x808080)],
  [
    'loft',
    (m) =>
      m.loft(
        [
          { at: -2, w: 1, h: 0.6 },
          { at: 0, w: 1.6, h: 1.2, round: 0.2 },
          { at: 2, w: 0, h: 0, y: 0.4 },
        ],
        0x808080,
      ),
  ],
  [
    'loft along z',
    (m) =>
      m.loft(
        [
          { at: -1, w: 1, h: 1 },
          { at: 1, w: 1, h: 1 },
        ],
        0x808080,
        { axis: 'z' },
      ),
  ],
  [
    'loft along y',
    (m) =>
      m.loft(
        [
          { at: 0, w: 1, h: 1 },
          { at: 2, w: 0.5, h: 0.5 },
        ],
        0x808080,
        { axis: 'y' },
      ),
  ],
  ['vault', (m) => m.vault(0, 0, 0, 4, 2, 0.8, 0x808080)],
];

test('every shape has unit normals that agree with its faces, at both details, also turned and scaled', () => {
  for (const [, shape] of SHAPES) {
    for (const lod of [0, 1] as const) {
      expectClosedShading(build(lod, shape));
      expectClosedShading(
        build(lod, (m) => m.xf(1, 0, 0, () => shape(m), 0.7, 0.4)),
      );
      // a strong squash can tip a coarse facet past its corner normals: those are still right, only check them
      expectClosedShading(
        build(lod, (m) => m.fitted(3, 1, 0.5, (f) => shape(f))),
        false,
      );
    }
  }
});

test('the full detail has the same size and more triangles than the simple one', () => {
  for (const [name, shape] of SHAPES) {
    const full = build(0, shape);
    const simple = build(1, shape);
    expect([name, count(full) > count(simple)]).toEqual([name, true]);
    size(full).forEach((s, k) =>
      expect(Math.abs(s - size(simple)[k])).toBeLessThan(0.3),
    );
    // fitted to a catalog size, both are exactly that
    for (const lod of [0, 1] as const)
      size(build(lod, (m) => m.fitted(2, 3, 4, shape))).forEach((s, k) =>
        expect(s).toBeCloseTo([2, 4, 3][k], 4),
      );
  }
});

test('a box is chamfered only at full detail, and not when hard, a window wall or too thin to see', () => {
  const tris = (lod: 0 | 1, o = {}, h = 1) =>
    count(build(lod, (m) => m.box(0, 0, 0, 2, h, 2, 0x808080, o)));
  expect(tris(0)).toBe(30);
  expect(tris(1)).toBe(10);
  expect(tris(0, { hard: true })).toBe(10);
  expect(tris(0, { wall: true })).toBe(10);
  expect(tris(0, {}, 0.01)).toBe(10);
});

test('materials and surfaces are stored per vertex', () => {
  const g = build(0, (m) => {
    m.defaultMat = 'plastic';
    m.box(0, 0, 0, 1, 1, 1, 0x808080);
    m.box(3, 0, 0, 1, 1, 1, 0x808080, { mat: 'plush', surf: 'fabric' });
  });
  const look = g.getAttribute('look');
  expect(look.getX(0)).toBe(MATERIALS.indexOf('plastic'));
  expect(look.getY(0)).toBe(0);
  expect(look.getX(look.count - 1)).toBe(MATERIALS.indexOf('plush'));
  expect(look.getY(look.count - 1)).toBe(SURFACES.indexOf('fabric'));
});

test('a modelled mesh replaces a builder: scaled to the catalog size, same attributes as the Mesher', () => {
  // one triangle, baked by hand in the format of scripts/hole/models/bake.py
  const data = new Uint8Array(64);
  const view = new DataView(data.buffer);
  [0, 0, 0, 65535, 0, 0, 0, 65535, 65535].forEach((v, i) =>
    view.setUint16(i * 2, v, true),
  );
  data.set([0, 0, 127, 0, 0, 127, 0, 0, 127], 18); // normals
  data.set([255, 0, 0, 255, 0, 0, 255, 0, 0], 28); // colours
  data.set([0, 1, 0, 0, 1, 0, 0, 1, 0], 40); // paint, material, surface
  [0, 1, 2].forEach((v, i) => view.setUint16(50 + i * 2, v, true));
  const level = { n: 3, tris: 1, pos: 0, nrm: 18, col: 28, part: 40, idx: 50 };
  const head = new TextEncoder().encode(
    JSON.stringify({
      models: {
        'test_item#0': { min: [0, 0, 0], max: [1, 1, 1], lods: [level] },
      },
    }),
  );
  const file = new Uint8Array(8 + head.length + data.length);
  file.set([0x48, 0x4d, 0x44, 0x31]);
  new DataView(file.buffer).setUint32(4, head.length, true);
  file.set(head, 8);
  file.set(data, 8 + head.length);
  addModels(file);

  expect(modelGeometry('other', 0, 0, 1, 1, 1)).toBeNull();
  const g = modelGeometry('test_item', 2, 1, 4, 6, 2)!; // (variant and detail fall back to what there is)
  expect(size(g)).toEqual([4, 2, 6]);
  expect(g.boundingBox!.min.y).toBe(0);
  const names = Object.keys(build(0, SHAPES[0][1]).attributes).sort();
  expect(Object.keys(g.attributes).sort()).toEqual(names);
  expect(g.getAttribute('look').getX(0)).toBe(1);
  expect(g.getAttribute('color').getX(2)).toBeCloseTo(1, 4);
});
