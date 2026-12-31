import { describe, expect, it, rs } from '@rstest/core';
import {
  BackSide,
  BoxGeometry,
  DoubleSide,
  FrontSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  RenderObjectRefreshType,
  Scene,
  Texture,
  type Material,
} from 'three';
import {
  Unchanged,
  type DrawArgs,
} from '../../src/games/rally/engine/gpu/unchanged';

// Scenery drawn again as it was (engine/gpu/unchanged.ts) on a stand-in for the renderer, which draws as three does:
// a see-through, two-sided material in two passes, any other in one.

function setup(material: Material) {
  const log: number[] = [];
  const objects = new Map<string, object>();
  const nodeFrame = { renderId: 1, frameId: 1 };
  const state = {};
  const nothing = () => {};
  const backend = {
    get: () => ({}),
    draw: (o: { side: number }) => log.push(o.side),
    destroyTexture: nothing,
    finishRender: nothing,
    copyFramebufferToTexture: nothing,
  };
  const r = {
    backend,
    info: { update: nothing },
    _callDepth: 0,
    _currentRenderBundle: null,
    _currentRenderContext: {},
    _currentSourceMaterial: null,
    _handleObjectFunction: null as unknown,
    _objects: {
      get: (...a: unknown[]) => {
        const pass = String(a[7]);
        if (!objects.has(pass))
          objects.set(pass, {
            object: a[0],
            material: a[1],
            side: (a[1] as Material).side,
            onDispose: nothing,
            getAttributes: () => [],
            getNodeBuilderState: () => state,
          });
        return objects.get(pass);
      },
    },
    _nodes: {
      nodeFrame,
      // (three's own answer for an object that did not change)
      needsRefresh: (_o: unknown): number => RenderObjectRefreshType.NONE,
      updateBefore: nothing,
      updateForRender: nothing,
      updateAfter: nothing,
    },
    _geometries: { updateForRender: nothing },
    _bindings: { updateSharedForRender: nothing },
    _pipelines: { isReady: () => true },
    _renderObjectDirect: (_o: unknown, m: Material) => log.push(m.side),
  };
  r._handleObjectFunction = r._renderObjectDirect;
  const unchanged = new Unchanged(r as never);
  unchanged.recorded.on = false;

  const scene = new Scene();
  const road = new Group();
  road.name = 'road';
  const mesh = new Mesh(new BoxGeometry(), material);
  scene.add(road.add(mesh));
  const camera = new PerspectiveCamera();
  const args = [mesh, scene, camera, mesh.geometry, material, null, null];

  const frame = (): number[] => {
    log.length = 0;
    nodeFrame.renderId++;
    nodeFrame.frameId++;
    if (!unchanged.draw(args as unknown as DrawArgs)) {
      const go = (pass?: string) =>
        r._renderObjectDirect(
          ...([
            mesh,
            material,
            scene,
            camera,
            null,
            null,
            null,
            pass,
          ] as unknown as [unknown, Material]),
        );
      if (material.transparent && material.side === DoubleSide) {
        material.side = BackSide;
        go('backSide');
        material.side = FrontSide;
        go();
        material.side = DoubleSide;
      } else go();
    }
    return [...log];
  };
  return { frame, unchanged, nodes: r._nodes };
}

describe('scenery drawn as it was', () => {
  it('keeps a plain draw', () => {
    const { frame, unchanged } = setup(new MeshStandardMaterial());
    expect(frame()).toEqual([FrontSide]);
    expect(frame()).toEqual([FrontSide]);
    expect(unchanged.stats.kept).toBe(1);
  });

  it('goes the full way once after a shared texture was replaced', () => {
    const { frame, unchanged } = setup(new MeshStandardMaterial());
    frame();
    frame();
    unchanged.forget();
    frame();
    expect(unchanged.stats.kept).toBe(1);
    frame();
    expect(unchanged.stats.kept).toBe(2);
  });

  it('binds every draw again after a shared texture was replaced, whenever it is next drawn', () => {
    // (three does not look at textures all shaders share: the ground kept reading the blank hill map, and went dark)
    const { unchanged, nodes } = setup(new MeshStandardMaterial());
    const { NONE, FULL } = RenderObjectRefreshType;
    const [seen, away] = [{}, {}];
    for (const o of [seen, away]) {
      nodes.needsRefresh(o);
      expect(nodes.needsRefresh(o)).toBe(NONE);
    }
    unchanged.forget();
    expect(nodes.needsRefresh(seen)).toBe(FULL);
    expect(nodes.needsRefresh(seen)).toBe(NONE);
    expect(nodes.needsRefresh(away)).toBe(FULL);
    expect(nodes.needsRefresh(away)).toBe(NONE);
  });

  it('goes the full way when its picture was drawn again', () => {
    // (the start and finish clocks: tenths of a second on a canvas)
    const map = new Texture();
    const { frame, unchanged } = setup(new MeshStandardMaterial({ map }));
    frame();
    frame();
    map.needsUpdate = true;
    frame();
    expect(unchanged.stats.kept).toBe(1);
    frame();
    expect(unchanged.stats.kept).toBe(2);
  });

  it('goes the full way again by the clock, however many pictures a frame draws', () => {
    const { frame, unchanged } = setup(new MeshStandardMaterial());
    const clock = rs.spyOn(performance, 'now').mockReturnValue(1000);
    for (let i = 0; i < 200; i++) frame();
    expect(unchanged.stats.kept).toBe(199);
    clock.mockReturnValue(1900);
    frame();
    expect(unchanged.stats.kept).toBe(199);
    clock.mockRestore();
  });

  it('draws both sides of a see-through, two-sided thing in every frame', () => {
    // (a mesh fence is a thin box: with one of its passes lost, half its wires are missing)
    const { frame } = setup(
      new MeshStandardMaterial({ transparent: true, side: DoubleSide }),
    );
    for (let i = 0; i < 4; i++) expect(frame()).toEqual([BackSide, FrontSide]);
  });
});
