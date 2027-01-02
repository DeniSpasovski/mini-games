import { describe, expect, it } from '@rstest/core';
import { Color, Vector3 } from 'three';
import {
  carSurroundUniforms,
  SURROUND_BANDS,
  SURROUND_BINS,
  surroundData,
} from '../../src/games/rally/engine/car-reflections';
import {
  TREE_LINE,
  worldUniforms,
} from '../../src/games/rally/engine/world-shading';
import { CarSurround } from '../../src/games/rally/world/car-surround';
import { FarForest } from '../../src/games/rally/world/far-forest';
import type { World } from '../../src/games/rally/world/world';

/** A bare map with this ground; counts what asks the terrain itself. */
function land(height: (x: number, z: number) => number) {
  const asked = { n: 0, near: 0, streamed: true };
  const world = {
    analytic: {
      height: (x: number, z: number) => {
        asked.n++;
        return height(x, z);
      },
    },
    heightAt: (x: number, z: number) => {
      asked.near++;
      return height(x, z);
    },
    heightfield: { has: () => asked.streamed },
    scatter: { chunkSize: 32, cachedChunk: () => undefined },
  } as unknown as World;
  const forest = {
    sampleGround: height,
    sampleCanopy: () => 0,
  } as unknown as FarForest;
  return { asked, surround: new CarSurround(world, forest) };
}

const light = {
  sunDir: new Vector3(0.5, 0.7, 0.3).normalize(),
  groundRadiance: new Color(0.1, 0.1, 0.1),
  sunElevation: 0.8,
  night: false,
};

/** How much of band `k` is covered round the car (0..1 per azimuth), as the car materials read it. */
const band = (k: number): number[] =>
  Array.from(
    { length: SURROUND_BINS },
    (_, i) =>
      surroundData[
        ((k >> 2) *
          (surroundData.length / SURROUND_BINS / 4 / 3) *
          SURROUND_BINS +
          i) *
          4 +
          (k & 3)
      ] / 255,
  );

describe('the surroundings the car reflects', () => {
  it('asks the terrain only for ground new to the car', () => {
    const { asked, surround } = land((x, z) => 0.1 * x + 0.05 * z);
    const p = new Vector3();
    const step = () => surround.update(1 / 60, p, light);
    step();
    // (one sweep all round, then nothing while it stands)
    for (let i = 0; i < 60; i++) step();
    asked.n = asked.near = 0;
    for (let i = 0; i < 120; i++) step();
    expect(asked.n + asked.near).toBe(0);
    // 30 m/s for 10 s: 3 of 128 azimuths a step x 8 distances would be 14,400.
    for (let i = 0; i < 600; i++) {
      p.x += 0.5;
      p.y = 0.1 * p.x;
      step();
    }
    expect(asked.n).toBeGreaterThan(0);
    expect(asked.n).toBeLessThan(2000);
    // (the near ground: 32 azimuths x 5 distances a step would be 96,000)
    expect(asked.near).toBeLessThan(30000);
  });

  it('never builds near ground that has not streamed in', () => {
    const { asked, surround } = land((x) => (x > 40 ? 20 : 0));
    const p = new Vector3();
    surround.update(1 / 60, p, light);
    asked.near = 0;
    asked.streamed = false;
    for (let i = 0; i < 40; i++) {
      p.x += 0.5;
      surround.update(1 / 60, p, light);
    }
    expect(asked.near).toBe(0);
    // Once it is there it is asked for, and the step ahead shows.
    asked.streamed = true;
    for (let i = 0; i < 60; i++) surround.update(1 / 60, p, light);
    expect(asked.near).toBeGreaterThan(0);
    expect(band(2)[0]).toBeGreaterThan(0.95);
  });

  it('tells the puddles how high the land stands in each direction', () => {
    const rise = Math.tan(Math.PI / 6);
    const { surround } = land((_, z) => Math.max(0, Math.abs(z) - 60) * rise);
    surround.update(1 / 60, new Vector3(), light);
    const { wsTreeLine, wsTreeTone } = worldUniforms;
    const top = (deg: number) => {
      const i = Math.round((deg / 360) * TREE_LINE);
      return wsTreeLine.value[i >> 2].getComponent(i & 3);
    };
    expect(top(90)).toBeGreaterThan(0.25);
    expect(top(270)).toBeGreaterThan(0.25);
    expect(top(180)).toBeLessThan(0.1);
    expect(wsTreeTone.value.w).toBe(1);
    surround.mirror = 0;
    surround.update(1 / 60, new Vector3(), light);
    expect(wsTreeTone.value.w).toBe(0);
  });

  it('on low a wet road mirrors the land, the car does not', () => {
    const rise = Math.tan(Math.PI / 6);
    const { surround } = land((_, z) => Math.max(0, Math.abs(z) - 60) * rise);
    surround.strength = 0;
    surround.update(1 / 60, new Vector3(), light);
    const { wsTreeLine, wsTreeTone } = worldUniforms;
    const east = Math.round(TREE_LINE / 4);
    expect(wsTreeTone.value.w).toBe(1);
    expect(wsTreeLine.value[east >> 2].getComponent(east & 3)).toBeGreaterThan(
      0.25,
    );
    expect(carSurroundUniforms.wsSurroundOn.value.x).toBe(0);
    expect(carSurroundUniforms.wsSurroundOn.value.y).toBe(1);
    expect(surround.blocked).toBe(0);
  });

  it('sees a slope where it is, near and far', () => {
    // A valley: 30 degrees up from 60 m on either side (z), open along it (x).
    const rise = Math.tan(Math.PI / 6);
    const { surround } = land((_, z) => Math.max(0, Math.abs(z) - 60) * rise);
    surround.update(1 / 60, new Vector3(), light);
    const low = band(0);
    const at = (deg: number) =>
      low[Math.round((deg / 360) * SURROUND_BINS) % SURROUND_BINS];
    expect(at(90)).toBeGreaterThan(0.95);
    expect(at(270)).toBeGreaterThan(0.95);
    expect(at(1)).toBeLessThan(0.05);
    expect(at(180)).toBeLessThan(0.05);
    // (the hillside ends under 30 degrees: 2.7 bands of 11.25)
    expect(Math.max(...band(3))).toBe(0);
    expect(SURROUND_BANDS).toBe(8);
  });

  it('reads the ground between the far forest map cells, none outside it', () => {
    const map = {
      x0: -100,
      z0: 40,
      res: 8,
      nx: 20,
      nz: 10,
      ground: new Float32Array(200),
    };
    const h = (x: number, z: number) => 3 + 0.2 * x - 0.1 * z;
    for (let j = 0; j < 10; j++)
      for (let i = 0; i < 20; i++)
        map.ground[j * 20 + i] = h(-100 + (i + 0.5) * 8, 40 + (j + 0.5) * 8);
    const at = (x: number, z: number) =>
      FarForest.prototype.sampleGround.call(map as never, x, z);
    for (const [x, z] of [
      [-90, 50],
      [3.7, 77.1],
      [50, 110],
    ])
      expect(at(x, z)).toBeCloseTo(h(x, z), 4);
    expect(at(-101, 60)).toBeNaN();
    expect(at(0, 130)).toBeNaN();
  });
});
