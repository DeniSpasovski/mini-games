import { describe, expect, test } from '@rstest/core';
import { Vector3 } from 'three';
// @ts-expect-error three has no types for its own parts
import * as uniforms from 'three/src/renderers/common/Uniform.js';
// @ts-expect-error (as above)
import UniformsGroup from 'three/src/renderers/common/UniformsGroup.js';
import {
  oneStretch,
  type UniformsGroup as Group,
} from '../../src/shared/gpu/renderer';

const { NumberUniform, Vector3Uniform } = uniforms;

type Real = Group & {
  uniforms: { offset: number; itemSize: number }[];
  buffer: Float32Array;
  addUniform(u: unknown): Real;
  update(): boolean;
  clone(): Real;
};
const group = () => {
  const values = [
    new NumberUniform('a', 1),
    new Vector3Uniform('b', new Vector3(1, 2, 3)),
    new NumberUniform('c', 4),
    new Vector3Uniform('d', new Vector3(5, 6, 7)),
  ];
  const g = new UniformsGroup('test') as unknown as Real;
  // (three asks a node's uniform for its type)
  for (const v of values)
    g.addUniform(Object.assign(v, { getType: () => 'float' }));
  oneStretch(g);
  g.update();
  g.clearUpdateRanges();
  return { g, values: values as { value: unknown }[] };
};

/** What the graphics card holds after the changed stretch is written, as three's backends write it. */
const write = (g: Real, card: Float32Array) => {
  for (const { start, count } of g.updateRanges)
    card.set(g.buffer.subarray(start, start + count), start);
  g.clearUpdateRanges();
};

describe('uniform groups on WebGPU upload what changed as one stretch', () => {
  test('nothing changed: nothing to upload', () => {
    const { g } = group();
    expect(g.update()).toBe(false);
    expect(g.updateRanges.length).toBe(0);
  });

  test('the stretch covers every changed value, in any order', () => {
    const { g, values } = group();
    const card = g.buffer.slice();
    (values[3].value as Vector3).set(8, 9, 10);
    g.update();
    values[0].value = 11;
    g.update();
    expect(g.updateRanges.length).toBe(1);
    write(g, card);
    expect([...card]).toEqual([...g.buffer]);
    values[2].value = 12;
    g.update();
    const c = g.uniforms[2];
    expect(g.updateRanges).toEqual([{ start: c.offset, count: c.itemSize }]);
    write(g, card);
    expect([...card]).toEqual([...g.buffer]);
  });

  test('updates leave no garbage: the same list and stretch every time', () => {
    const { g, values } = group();
    values[0].value = 2;
    g.update();
    const list = g.updateRanges;
    const [stretch] = list;
    g.clearUpdateRanges();
    values[2].value = 3;
    g.update();
    expect(g.updateRanges).toBe(list);
    expect(g.updateRanges[0]).toBe(stretch);
  });

  test('a clone has a stretch of its own', () => {
    const { g, values } = group();
    values[0].value = 2;
    g.update();
    g.clearUpdateRanges();
    const copy = g.clone();
    copy.update();
    copy.clearUpdateRanges();
    values[2].value = 9;
    copy.update();
    const theirs = copy.updateRanges;
    values[0].value = 5;
    g.update();
    expect(g.updateRanges).not.toBe(theirs);
    expect(theirs).toEqual([
      { start: copy.uniforms[2].offset, count: copy.uniforms[2].itemSize },
    ]);
  });
});
