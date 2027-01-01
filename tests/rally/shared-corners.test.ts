import { expect, test } from '@rstest/core';
import {
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  type Mesh,
  PlaneGeometry,
} from 'three';
import { shareCorners } from '../../src/games/rally/engine/geo';
import {
  Bucket,
  Frame,
} from '../../src/games/rally/maps/ajvatovci/start-row/build/kit';

/** Every value of every corner, triangle by triangle. */
const corners = (g: BufferGeometry, name: string): number[] => {
  const a = g.getAttribute(name);
  const out: number[] = [];
  for (let i = 0; i < (g.index?.count ?? a.count); i++) {
    const v = g.index ? g.index.getX(i) : i;
    for (let k = 0; k < a.itemSize; k++) out.push(a.getComponent(v, k));
  }
  return out;
};

test('shared corners draw the same triangles', () => {
  const soup = new BoxGeometry(1, 2, 3, 2, 2, 2).toNonIndexed();
  const tint = new Uint8Array(soup.getAttribute('position').count * 3).fill(9);
  // a corner two triangles had in common stays apart with a colour of its own
  tint[3] = 200;
  soup.setAttribute('color', new BufferAttribute(tint, 3, true));
  const shared = shareCorners(soup);
  for (const name of ['position', 'normal', 'uv', 'color'])
    expect(corners(shared, name)).toEqual(corners(soup, name));
  // 6 faces of 3 x 3 corners, and the odd one
  expect(shared.getAttribute('position').count).toBe(6 * 9 + 1);
  expect(shared.getAttribute('color').normalized).toBe(true);
  // (the one it was made from is left alone: a truck model is kept for the next stage)
  expect(soup.index).toBeNull();
});

test('a big mesh gets an index that reaches all its corners', () => {
  const soup = new PlaneGeometry(1, 1, 300, 300).toNonIndexed();
  const shared = shareCorners(soup);
  expect(shared.getAttribute('position').count).toBe(301 * 301);
  expect(shared.index!.array).toBeInstanceOf(Uint32Array);
  expect(corners(shared, 'position')).toEqual(corners(soup, 'position'));
});

test('what the building kit makes shares its corners', () => {
  const bucket = new Bucket();
  new Frame(bucket, 'a').box('render', [0, 0, 0], [1, 1, 1], '#fff');
  const [mesh] = bucket.build('box', { plain: true }).children as Mesh[];
  expect(mesh.geometry.index!.count).toBe(36);
  expect(mesh.geometry.getAttribute('position').count).toBe(24);
});
