import { describe, expect, it } from '@rstest/core';
import {
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  InterleavedBufferAttribute,
  Mesh,
} from 'three';
import { shrinkVertices } from '../../src/games/rally/engine/small-vertices';

/** A box with one vertex colour. */
function painted(...rgb: number[]): Mesh {
  const g = new BoxGeometry();
  const n = g.attributes.position.count;
  g.setAttribute(
    'color',
    new Float32BufferAttribute(Array.from({ length: n }, () => rgb).flat(), 3),
  );
  return new Mesh(g);
}

describe('small vertices', () => {
  it('keeps normals and colours, in 8 bytes a corner each', () => {
    const box = painted(0.2, 0.5, 1);
    const was = box.geometry.clone();
    shrinkVertices(new Group().add(box));
    for (const name of ['normal', 'color']) {
      const a = box.geometry.attributes[name] as InterleavedBufferAttribute;
      const b = was.attributes[name];
      expect(a.data.array.byteLength).toBe(b.count * 8);
      expect(a.itemSize).toBe(3);
      for (let i = 0; i < b.count; i++)
        for (let c = 0; c < 3; c++)
          expect(
            Math.abs(a.getComponent(i, c) - b.getComponent(i, c)),
          ).toBeLessThan(1 / 30000);
    }
    expect(box.geometry.attributes.position).toBeDefined();
  });

  it('leaves a colour brighter than 1', () => {
    const box = painted(1.4, 1, 1);
    shrinkVertices(box);
    expect(box.geometry.attributes.color.array).toBeInstanceOf(Float32Array);
  });
});
