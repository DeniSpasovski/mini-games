import { expect, test } from '@rstest/core';
import { BoxGeometry, type BufferGeometry } from 'three';
import {
  Bucket,
  Frame,
  indexed,
} from '../../src/games/rally/maps/ajvatovci/start-row/build/kit';
import {
  layersOf,
  lotMatOf,
} from '../../src/games/rally/maps/ajvatovci/start-row/build/materials';

/** Every corner of every triangle, all its attributes, in the order drawn. */
const corners = (g: BufferGeometry): number[] => {
  const out: number[] = [];
  const n = g.index?.count ?? g.attributes.position.count;
  for (let i = 0; i < n; i++) {
    const v = g.index?.getX(i) ?? i;
    for (const a of Object.values(g.attributes))
      for (let c = 0; c < a.itemSize; c++) out.push(a.getComponent(v, c));
  }
  return out;
};

test('the kit’s indexed meshes draw the same triangles from fewer corners', () => {
  const bucket = new Bucket();
  const f = new Frame(bucket, '0,0', undefined, { x: 5, z: -7 });
  for (let i = 0; i < 4; i++) {
    f.add('glass', new BoxGeometry(1, 2, 3, 2, 2, 2), '#cc8844');
    f.box('glass', [i, 0, 0], [i + 0.5, 1, 1], '#88aacc');
  }
  const soup = bucket.soup('0,0', 'glass').geometry();
  const packed = indexed(soup);
  expect(corners(packed)).toEqual(corners(soup));
  expect(packed.attributes.position.count).toBeLessThan(
    soup.attributes.position.count / 2,
  );
});

test('a texture missing from a map’s own list is an error, from the shared set it is not', () => {
  // (Vodno's roofs use `pantiles`, a texture the shared set leaves out)
  expect(() => lotMatOf('pantiles')).not.toThrow();
  expect(() => lotMatOf('pantiles', layersOf(['tiles']))).toThrow('pantiles');
});
