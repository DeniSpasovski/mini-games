import { afterEach, describe, expect, it } from '@rstest/core';
import type { Texture } from 'three';
import {
  sunGapAt,
  worldUniforms,
} from '../../src/games/rally/engine/world-shading';

/** A cloud noise whose left half is thin (a gap) and right half thick. */
function halves(): Texture {
  const size = 8;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++)
      data[(j * size + i) * 4] = i < size / 2 ? 0 : 255;
  const canvas = {
    width: size,
    height: size,
    getContext: () => ({ getImageData: () => ({ data }) }),
  };
  return { image: canvas } as unknown as Texture;
}

const u = worldUniforms;

describe('the sun through the clouds, for the camera', () => {
  const was = {
    macro: u.wsMacro.value,
    sun: u.wsSunDir.value.clone(),
    cloud: u.wsCloud.value.clone(),
    gaps: u.wsSunGaps.value.clone(),
    wind: u.wsWind.value.clone(),
    time: u.wsTime.value,
  };
  afterEach(() => {
    u.wsMacro.value = was.macro;
    u.wsSunDir.value.copy(was.sun);
    u.wsCloud.value.copy(was.cloud);
    u.wsSunGaps.value.copy(was.gaps);
    u.wsWind.value.copy(was.wind);
    u.wsTime.value = was.time;
  });
  const sky = (z = -450) => {
    u.wsMacro.value = halves();
    u.wsSunDir.value.set(0, 1, 0);
    u.wsCloud.value.set(0.5, 0.9, 1 / 1000, 1200);
    u.wsSunGaps.value.set(2.67, 0.42, z);
    u.wsWind.value.set(10, 0, 1, 1);
    u.wsTime.value = 0;
  };

  it('is open under thin cloud and shut under thick', () => {
    sky();
    expect(sunGapAt(250, 100)).toBe(1);
    expect(sunGapAt(750, 100)).toBe(0);
  });

  it('drifts with the clouds', () => {
    sky();
    u.wsTime.value = 50; // 500 m
    expect(sunGapAt(750, 100)).toBe(1);
    expect(sunGapAt(1250, 100)).toBe(0);
  });

  it('looks up along the sun, not straight up', () => {
    sky();
    u.wsSunDir.value.set(0.3846, 0.9231, 0); // (its ray reaches the clouds 500 m on)
    expect(sunGapAt(250, 100)).toBe(0);
    expect(sunGapAt(750, 100)).toBe(1);
  });

  it('is nothing in gaps that only open far away, or without any', () => {
    sky(350);
    expect(sunGapAt(250, 100)).toBe(0);
    sky();
    u.wsSunGaps.value.x = 0;
    expect(sunGapAt(250, 100)).toBe(0);
  });
});
