import { expect, test } from '@rstest/core';
import { zastavaRally } from '../../src/games/rally/cars/zastava-rally/zastava-rally';
import {
  applySetup,
  cornerMass,
  SETUP_IDS,
} from '../../src/games/rally/physics/car-setup';

test('Zastava Rally Edition body: wide arches, clear of the ground, within its triangle budget', () => {
  const { paint, parts } = zastavaRally.model.custom!.build(zastavaRally);
  let maxX = 0;
  let minY = Infinity;
  let tris = 0;
  for (const [name, g] of Object.entries({ paint, ...parts })) {
    const pos = g.getAttribute('position');
    tris += pos.count / 3;
    for (let i = 0; i < pos.count; i++) {
      if (name === 'paint') maxX = Math.max(maxX, Math.abs(pos.getX(i)));
      // The splitter and the dam: well off the ground, ahead of the front wheels.
      if (pos.getZ(i) > 1.35) minY = Math.min(minY, pos.getY(i));
      expect(Number.isFinite(pos.getY(i))).toBe(true);
    }
  }
  expect(maxX * 2).toBeGreaterThan(1.68);
  expect(maxX * 2).toBeLessThan(1.71);
  expect(minY).toBeGreaterThan(0.2);
  console.info(`[zastava_rally] body ${Math.round(tris)} triangles`);
  expect(tris).toBeLessThan(75000);
});

test('Zastava Rally Edition: the tyres stay under the arches with the suspension fully compressed', () => {
  const pos = zastavaRally.model
    .custom!.build(zastavaRally)
    .paint.getAttribute('position');
  /** Height of the arch over a point (m): the highest paint above (x, z), within a few mm. */
  const arch = (x: number, z: number): number => {
    let top = -Infinity;
    for (let i = 0; i < pos.count; i += 3) {
      const [a, b, c] = [i, i + 1, i + 2].map((k) => ({
        x: pos.getX(k) - x,
        y: pos.getY(k),
        z: pos.getZ(k) - z,
      }));
      const u = b.x * c.z - b.z * c.x;
      const v = c.x * a.z - c.z * a.x;
      const w = a.x * b.z - a.z * b.x;
      const sum = u + v + w;
      if (Math.abs(sum) < 1e-12 || u * sum < 0 || v * sum < 0 || w * sum < 0)
        continue;
      top = Math.max(top, (u * a.y + v * b.y + w * c.y) / sum);
    }
    return top;
  };
  const base = zastavaRally.physics;
  for (const front of [true, false]) {
    const axle = front ? base.front : base.rear;
    // The tyre's crown, up to where its shoulder rounds off (the tarmac tyre is the widest, the gravel tyre the tallest).
    const room = [
      { r: 0.291, half: 0.09 },
      { r: 0.298, half: 0.073 },
    ].map(
      (t) =>
        arch(axle.track / 2 + t.half, axle.z + 0.003) - base.wheelRadius - t.r,
    );
    for (const id of SETUP_IDS) {
      const p = applySetup(base, id);
      const a = front ? p.front : p.rear;
      const rise =
        a.travel -
        (cornerMass(p, front) * 9.81) / a.spring -
        (p.rideHeight ?? 0);
      expect(rise, `${id} ${front ? 'front' : 'rear'}`).toBeLessThan(
        Math.min(...room),
      );
      // Still enough of it to drive on.
      expect(rise).toBeGreaterThan(0.08);
    }
  }
});
