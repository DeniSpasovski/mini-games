import { expect, test } from '@rstest/core';
import { CAR_SILHOUETTES } from '../../src/games/rally/game/car-silhouettes';
import { CARS_LIST } from '../../src/games/rally/release';

/** The tiles of Select car draw it; a new car gets one from `node scripts/rally/car-silhouettes.mjs <car id>`. */
test('every car has a side silhouette', () => {
  const missing = CARS_LIST.filter(
    (c) => !CAR_SILHOUETTES[c.id]?.endsWith('Z'),
  );
  expect(missing.map((c) => c.id)).toEqual([]);
});
