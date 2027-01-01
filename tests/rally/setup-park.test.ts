import { expect, rs, test } from '@rstest/core';
import { SetupPark } from '../../src/games/rally/game/setup-park';
import {
  carSize,
  parkLayout,
} from '../../src/games/rally/game/setup-park-layout';
import { getCar } from '../../src/games/rally/cars';

// (the menu opens it before any stage is loaded: what a stage brings along, its lorries, it must fetch itself)
test('the setup screen builds its whole park with no stage loaded', async () => {
  const ctx: unknown = new Proxy(
    {},
    {
      get: (_, p) =>
        p === 'createImageData' || p === 'getImageData'
          ? (...a: number[]) => ({
              data: new Uint8ClampedArray(
                a[a.length - 2] * a[a.length - 1] * 4,
              ),
            })
          : p === 'measureText'
            ? (t: string) => ({ width: t.length * 10 })
            : () => ctx,
      set: () => true,
    },
  );
  rs.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as never,
  );
  const size = carSize(getCar('skoda_rally').physics);
  const park = new SetupPark(size, 0, true, 1);
  await park.ready;
  let placed = 0;
  park.group.traverse((o) => {
    const m = o as { isInstancedMesh?: boolean; count?: number };
    if (m.isInstancedMesh) placed += m.count!;
  });
  expect(placed).toBeGreaterThanOrEqual(parkLayout(size, 0).length);
});
