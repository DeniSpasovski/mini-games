import { describe, expect, test } from '@rstest/core';
import { SPECTATOR_FLAG_FROM } from '../../src/games/rally/assets/catalog';
import { ALL_MAPS, ALL_STAGE_DEFS } from '../../src/games/rally/maps/all';
import { fanVariant } from '../../src/games/rally/world/fan-variants';
import { World } from '../../src/games/rally/world/world';

/** Index range of a country's hand-flag variants (6 outfits each: North Macedonia, the USA, then Germany). */
const flags = {
  mk: [SPECTATOR_FLAG_FROM, SPECTATOR_FLAG_FROM + 5],
  us: [SPECTATOR_FLAG_FROM + 6, SPECTATOR_FLAG_FROM + 11],
  de: [SPECTATOR_FLAG_FROM + 12, SPECTATOR_FLAG_FROM + 17],
} as const;
type Country = keyof typeof flags;
const COUNTRIES = Object.keys(flags) as Country[];
/** Whether variant v is another country's flag than c. */
const otherFlag = (v: number, c: Country) =>
  COUNTRIES.some((o) => o !== c && v >= flags[o][0] && v <= flags[o][1]);

describe('fan flags follow the map country', () => {
  test('every map has a country', () => {
    for (const m of ALL_MAPS) expect(COUNTRIES).toContain(m.country);
  });

  test('fanVariant only picks its own country flag', () => {
    for (const c of COUNTRIES) {
      let own = 0;
      for (let i = 0; i < 1000; i++) {
        const v = fanVariant(i / 1000, c);
        expect(otherFlag(v, c)).toBe(false);
        if (v >= flags[c][0] && v <= flags[c][1]) own++;
      }
      expect(own).toBeGreaterThan(200);
    }
    // No country, no flags at all.
    for (let i = 0; i < 1000; i++)
      expect(fanVariant(i / 1000, undefined)).toBeLessThan(SPECTATOR_FLAG_FROM);
  });

  describe.each(ALL_STAGE_DEFS.map((d) => [d.stage.id, d] as const))(
    '%s',
    (_id, { map, stage }) => {
      test("no other country's flag on this map", () => {
        const world = new World(map, stage);
        const wrong: string[] = [];
        for (const i of world.scatter.fixedInstances())
          if (
            i.asset === 'spectator' &&
            otherFlag(i.variant, map.country as Country)
          )
            wrong.push(`${i.x.toFixed(0)},${i.z.toFixed(0)}`);
        expect(wrong).toEqual([]);
      });
    },
  );
});
