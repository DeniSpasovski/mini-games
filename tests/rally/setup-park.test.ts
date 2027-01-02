import { expect, rs, test } from '@rstest/core';
import type { InstancedMesh } from 'three';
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
  // (after the canvas stand-in: the car's textures are drawn as its module loads)
  const { SpareWheels } =
    await import('../../src/games/rally/game/spare-wheels');
  const def = getCar('skoda_rally');
  const size = carSize(def.physics);
  const wheels = new SpareWheels(def, 0);
  const spares = { recommended: 'gravel', nearby: 'gravel_hard' } as const;
  const park = new SetupPark(size, 0, true, 1, wheels, spares);
  await park.ready;
  let placed = 0;
  park.group.traverse((o) => {
    const m = o as { isInstancedMesh?: boolean; count?: number };
    if (m.isInstancedMesh) placed += m.count!;
  });
  expect(placed).toBeGreaterThanOrEqual(parkLayout(size, 0).length);

  // The spares are the car's own wheels on the stage's tyres; another pick changes the carried one alone.
  const tyres = () => {
    const names: string[] = [];
    park.group.traverse((o) => {
      const { material, count } = o as InstancedMesh;
      if (Array.isArray(material)) names.push(`${count} ${material[0].name}`);
    });
    return names.sort();
  };
  const stacks = ['2 tyre-gravel_hard', '3 tyre-gravel_hard', '4 tyre-gravel'];
  expect(tyres()).toEqual(['1 tyre-gravel', ...stacks]);
  park.carry('tarmac');
  expect(tyres()).toEqual(['1 tyre-tarmac', ...stacks]);
});
