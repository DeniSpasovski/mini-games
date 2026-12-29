import { describe, expect, it } from '@rstest/core';
import type { Material, Texture } from 'three';
import type { Node, NodeMaterial } from 'three/webgpu';
import { vec4 } from 'three/tsl';
import {
  leafDepthNode,
  leafNode,
  woodNode,
  type Shape,
  type Source,
} from '../../src/games/rally/trees/gpu/materials';
import { spriteTextures } from '../../src/games/rally/trees/materials';

// The leaf styles share their shaders, as the barks do (trees/gpu/materials.ts `share`): the first to draw builds one, the others
// draw with it, so whatever one has of its own must come from the material being drawn.

const source = (() => ({})) as unknown as Source;
const shape = (() => ({})) as unknown as Shape;
const key = (m: Material): string => m.customProgramCacheKey();

/** The pictures a node reads when `drawn` is the material on its way to the screen. */
function pictures(node: Node, drawn: Material): string[] {
  const out = new Set<string>();
  node.traverse((n) => {
    const t = n as Node & { isTextureNode?: boolean; value: Texture };
    if (!t.isTextureNode) return;
    (t as unknown as { update(f: object): void }).update({ material: drawn });
    out.add(t.value.uuid);
  });
  return [...out];
}

describe('tree shaders', () => {
  it('are one for all broadleaf styles and one for all needles', () => {
    const lit = (style: Parameters<typeof leafNode>[1]) =>
      key(leafNode(source, style, true, shape));
    expect(lit('round')).toBe(lit('narrow'));
    expect(lit('round')).not.toBe(lit('juniper'));
    const depth = (style: Parameters<typeof leafDepthNode>[1]) =>
      key(leafDepthNode(source, style, shape));
    expect(depth('round')).toBe(depth('juniper'));
    expect(depth('round')).not.toBe(lit('round'));
  });

  it('are one for all barks', () => {
    const bark = (kind: Parameters<typeof woodNode>[1]) =>
      key(woodNode(source, kind, shape));
    expect(bark('birch')).toBe(bark('smooth'));
  });

  it('are another for other trees or another shape', () => {
    const a = key(leafDepthNode(source, 'round', shape));
    const trees = (() => ({})) as unknown as Source;
    const cards = (() => ({})) as unknown as Shape;
    expect(key(leafDepthNode(trees, 'round', shape))).not.toBe(a);
    expect(key(leafDepthNode(source, 'round', cards))).not.toBe(a);
  });

  it('read the pictures of the material being drawn', () => {
    const first = leafDepthNode(source, 'round', shape) as NodeMaterial;
    const second = leafDepthNode(source, 'narrow', shape);
    const node = vec4(first.colorNode as never) as unknown as Node;
    expect(pictures(node, second)).toEqual([
      spriteTextures('narrow').albedo.uuid,
    ]);
    expect(pictures(node, first)).toEqual([
      spriteTextures('round').albedo.uuid,
    ]);
  });
});
