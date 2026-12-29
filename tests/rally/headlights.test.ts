import { describe, expect, test } from '@rstest/core';
import { Group, ShaderChunk, SpotLight } from 'three';
import { worldUniforms } from '../../src/games/rally/engine/world-shading';
import { Headlights, TailLight } from '../../src/games/rally/game/headlights';
import type { StaticCollider } from '../../src/games/rally/physics/types';
import { RAIL } from '../../src/games/rally/world/barrier-mesh';
import { railBand } from '../../src/games/rally/world/barriers';

const LAMP = { x: 0.6, y: 0.7, z: 2 };
const spots = (h: Headlights) =>
  h.group.children.filter((c): c is SpotLight => c instanceof SpotLight);

describe('tail light spill', () => {
  test('stays behind the bumper when the lamps sit further forward', () => {
    const car = new Group();
    const light = new TailLight(car, { x: 0, y: 0.1, z: -2.5 }, 1, 0.6);
    const at = () =>
      car.children
        .filter((c) => c instanceof SpotLight)
        .map((l) => l.position.toArray());
    light.moveTo({ x: 0.55, y: 0.3, z: -2.2 });
    expect(at()).toEqual([
      [-0.55, 0.3, -2.5],
      [0.55, 0.3, -2.5],
    ]);
    light.moveTo({ x: 0.55, y: 0.3, z: -2.7 });
    expect(at()[0][2]).toBe(-2.7);
  });
});

describe('headlights', () => {
  test('dry night: one centred, shadowed low beam + the spill (two spot lights in every lit shader)', () => {
    const s = spots(new Headlights(new Group(), LAMP, 'high'));
    expect(s.length).toBe(2);
    expect(s.map((l) => l.position.x)).toEqual([0, 0]);
    expect(s.filter((l) => l.castShadow).length).toBe(1);
  });

  test('rain / fog night: a low beam per lamp, one shadowed, + the spill', () => {
    const s = spots(
      new Headlights(new Group(), LAMP, 'high', undefined, 1, {
        perLamp: true,
      }),
    );
    expect(s.map((l) => l.position.x)).toEqual([-0.6, 0.6, 0]);
    expect(s.filter((l) => l.castShadow).length).toBe(1);
  });

  test('rain / fog day: the two low beams only, no shadow', () => {
    const s = spots(
      new Headlights(new Group(), LAMP, 'high', undefined, 0.2, { day: true }),
    );
    expect(s.map((l) => l.position.x)).toEqual([-0.6, 0.6]);
    expect(s.some((l) => l.castShadow)).toBe(false);
  });

  test('relief and plants: the lamp direction is turned after the beam, before the light is added (WebGL)', () => {
    const c = ShaderChunk.lights_fragment_begin;
    const order = [
      'wsLowBeam( spotLight',
      'wsLampPlant( directLight',
      'wsLampRelief( directLight',
      'RE_Direct( directLight',
    ].map((s) => c.indexOf(s, c.indexOf('getSpotLightInfo(')));
    expect(order.every((i) => i > 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  test('a guard rail blocks the light with its steel only, a wall from the ground up', () => {
    const car = new Group();
    const h = new Headlights(car, LAMP, 'high');
    // Across the road 10 m ahead, climbing 0.1 per metre along +x, its foot at y 0 in the middle.
    const box: StaticCollider = {
      kind: 'box',
      x: 0,
      y: -0.5,
      z: 12,
      h: 1.5,
      hx: 10,
      hz: 0.12,
      r: 10,
    };
    const mid = 10;
    const seen = (c: StaticCollider) => {
      h.clip((_x, _z, _r, out) => {
        out[0] = c;
        return 1;
      });
      return worldUniforms.wsHeadTop.value.map((v) => v.clone());
    };
    const lamp = worldUniforms.wsHeadO.value;
    const wall = seen(box);
    expect(wall[mid].x).toBeCloseTo(1 - lamp.y);
    expect(wall[mid].y).toBeLessThan(-100);

    const rail = seen({ ...box, band: railBand(-1, 1, 20, false) });
    expect(rail[mid].x).toBeCloseTo(0.78 - lamp.y);
    expect(rail[mid].y).toBeCloseTo(0.47 - lamp.y);
    const x =
      Math.tan(0.1) *
      (box.z - box.hz! - lamp.z) *
      worldUniforms.wsHeadR.value.x;
    expect(rail[mid + 1].y - rail[mid].y).toBeCloseTo(0.1 * x);
    // (the same rail run the other way: it falls along +x)
    const back = seen({
      ...box,
      rot: Math.PI,
      band: railBand(-1, 1, 20, false),
    });
    expect(back[mid + 1].y - back[mid].y).toBeCloseTo(-0.1 * x);
  });

  test("a rail's band is the drawn W-beam", () => {
    const [lo, hi] = railBand(5, 5, 4, false);
    expect(lo - 5).toBeCloseTo(Math.min(...RAIL.map((p) => p[1])));
    expect(hi - 5).toBeCloseTo(Math.max(...RAIL.map((p) => p[1])));
  });
});
