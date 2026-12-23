import { describe, expect, test } from '@rstest/core';
import { PEOPLE_CAST } from '../../src/games/rally/engine/people-cast.data';
import { COLD_CAST } from '../../src/games/rally/assets/builders/people-cast';
import {
  SPECTATOR_BARE_ARMS,
  SPECTATOR_CAST,
  SPECTATOR_FLAG_FROM,
  SPECTATOR_WINTER,
} from '../../src/games/rally/assets/catalog';
import { ALL_MAPS, ALL_STAGE_DEFS } from '../../src/games/rally/maps/all';
import {
  dressForAir,
  fanVariant,
} from '../../src/games/rally/world/fan-variants';
import type { ScatterInstance } from '../../src/games/rally/world/scatter';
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
const otherFlag = (variant: number, c: Country) => {
  const v = variant % SPECTATOR_WINTER;
  return COUNTRIES.some((o) => o !== c && v >= flags[o][0] && v <= flags[o][1]);
};

const person = (asset: string, variant: number) =>
  ({ asset, variant }) as ScatterInstance;
const dressed = (asset: string, variant: number, air: number) => {
  const i = person(asset, variant);
  dressForAir(i, air);
  return i;
};

describe('the crowd dresses for the air', () => {
  test('the bare-armed and the winter people are the ones the cast says', () => {
    const bare = PEOPLE_CAST.slice(0, SPECTATOR_CAST).flatMap((p, i) =>
      p.colors.shortSleeves ? [i] : [],
    );
    expect(bare).toEqual([...SPECTATOR_BARE_ARMS]);
    // The winter people follow the everyday ones (staff and children come after).
    const winter = PEOPLE_CAST.slice(SPECTATOR_CAST, SPECTATOR_CAST + 6);
    expect(winter.map((p) => p.name)).toEqual(
      PEOPLE_CAST.map((p) => p.name).filter((n) => n.startsWith('winter_')),
    );
    expect(COLD_CAST.length).toBe(9);
  });

  test('18 deg and up: as placed', () => {
    for (let v = 0; v < SPECTATOR_WINTER; v++)
      expect(dressed('spectator', v, 18).variant).toBe(v);
    expect(dressed('visitor', 29, 25).asset).toBe('visitor');
  });

  test('under 18 deg: no bare arms, the pose kept', () => {
    for (let v = 0; v < SPECTATOR_WINTER; v++) {
      const out = dressed('spectator', v, 12).variant;
      expect(SPECTATOR_BARE_ARMS).not.toContain(out % SPECTATOR_CAST);
      if (v < 24) expect(out % 8).toBe(v % 8);
      else expect(Math.floor((out - 24) / 6)).toBe(Math.floor((v - 24) / 6));
    }
    // The tourist in shorts turns out as a fan, the team shirt gets long sleeves.
    expect(dressed('visitor', 7 * 4, 12).asset).toBe('spectator');
    expect(dressed('crew', 5, 12).variant).toBe(41);
    // Colder, the team jacket.
    expect(dressed('crew', 41, 4).variant).toBe(77);
  });

  test('under 8 deg: everyone in a jacket', () => {
    for (let v = 0; v < SPECTATOR_WINTER; v++)
      expect(dressed('spectator', v, 4).variant).toBe(v + SPECTATOR_WINTER);
    expect(dressed('visitor', 0, 4).asset).toBe('spectator');
    expect(dressed('visitor', 0, 4).variant).toBeGreaterThanOrEqual(
      SPECTATOR_WINTER,
    );
  });
});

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
