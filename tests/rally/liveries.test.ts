import { describe, expect, test } from '@rstest/core';
import { ALL_CARS } from '../../src/games/rally/cars';
import {
  CUSTOM_LIVERY,
  customColor,
  customLivery,
  liveryInfo,
  liveryName,
  liveryOrder,
  MAX_LIVERY,
  validLivery,
} from '../../src/games/rally/cars/shared/livery';
import { bonnetNumberSize } from '../../src/games/rally/cars/shared/rally-badge';

const car = (id: string) => ALL_CARS.find((c) => c.id === id)!;
const designs = (id: string) =>
  car(id).model.paints.flatMap((p) => p.design ?? []);

describe('liveries', () => {
  test('every car offers named paints with a valid colour, liveries first in the menu', () => {
    for (const c of ALL_CARS) {
      const { paints } = c.model;
      expect(
        paints.some((p) => !p.design),
        c.id,
      ).toBe(true);
      expect(new Set(paints.map((p) => p.name)).size, c.id).toBe(paints.length);
      const plain = liveryOrder(c).map((i) => !paints[i].design);
      expect(plain, c.id).toEqual([...plain].sort());
      for (const p of paints)
        expect(p.base, `${c.id} ${p.name}`).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  test('sister cars share their liveries', () => {
    expect(designs('bimmer_m3').sort()).toEqual(designs('bimmer_gt2').sort());
    expect(designs('subie_22b')).toContain('swoosh');
    expect(designs('subie_wrx_sti')).toContain('swoosh');
    expect(designs('fiesta')).toContain('twin');
    expect(designs('ford_gt3')).toContain('twin');
  });

  test("the player's number goes on race liveries only", () => {
    for (const c of ALL_CARS)
      for (const p of c.model.paints) {
        const n = p.bonnetNumber;
        const name = `${c.id} ${p.name}`;
        if (!n) continue;
        expect(p.design, name).toBeTruthy();
        expect(n.color, name).not.toBe(n.disc ?? p.base);
        // All of it ahead of the middle of the car and inside its length.
        const half = bonnetNumberSize(n)[1] / 2;
        expect(n.z - half, name).toBeGreaterThan(0);
        expect(n.z + half, name).toBeLessThan(c.physics.length / 2);
      }
    const gto = car('audi_quatro_gto');
    expect(liveryInfo(gto, 0).bonnetNumber).toBeDefined();
    expect(
      liveryInfo(gto, customLivery('#123456')).bonnetNumber,
    ).toBeUndefined();
  });

  test("the player's own colour is one number, there and back", () => {
    for (const hex of ['#000000', '#0a0b0c', '#ffffff']) {
      const n = customLivery(hex);
      expect(customColor(n)).toBe(hex);
      expect(liveryInfo(car('fiesta'), n)).toMatchObject({
        base: hex,
        design: 'plain',
      });
    }
    expect(customColor(CUSTOM_LIVERY - 1)).toBeUndefined();
    expect(customColor(MAX_LIVERY + 1)).toBeUndefined();
  });

  test('a number the car does not have is its first livery', () => {
    const c = car('bimmer_m3');
    for (const n of [-1, 1.5, 9999, MAX_LIVERY + 1]) {
      expect(validLivery(c, n)).toBe(0);
      expect(liveryName(c, n)).toBe(c.model.paints[0].name);
    }
  });
});
