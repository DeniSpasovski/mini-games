import {
  CylinderGeometry,
  Euler,
  Matrix4,
  Quaternion,
  Vector3,
  type Color,
} from 'three';
import { Rng } from '../../../../../shared/rng';
import type { Site } from '../../ajvatovci/farms/build';
import type { Local } from '../../ajvatovci/hilltop/build/shapes';
import type { Frame } from '../../ajvatovci/start-row/build/kit';
import { VERGE_WALL, vergeLevel, type House } from './layout';
import { run, softEdge, type Lift } from './runs';

/**
 * The market's yard, 75 cm under the main road: the stone wall that holds the road's verge, the kiosk, the
 * heap of firewood.
 */

/** The kiosk: its front (window, door, awning) to the yard at -x, orange sheet to the road at +z. */
export function kiosk(l: Local, { b }: House, site: Site): void {
  const [W, D] = [b.w / 2, b.d / 2];
  const [h, y0] = [b.h, 0.1];
  const white = '#dcdbd5';
  l.box(
    'wall',
    [-W - 0.05, site.foot, -D - 0.05],
    [W + 0.05, y0, D + 0.05],
    '#b5afa3',
  );
  l.box('sheet', [-W, y0, -D], [W, h, D], white);
  l.box('sheet', [-W + 1.5, y0, D - 0.02], [W, h, D + 0.05], '#c9672f');
  for (let x = -W + 1.6; x < W; x += 0.16)
    l.box('paint', [x, y0, D + 0.05], [x + 0.05, h, D + 0.075], '#d47336');
  // The dark open corner by the wall.
  l.box('sheet', [-W - 0.02, y0, D - 1.1], [-W + 1.5, h, D + 0.04], '#26292b');
  for (let x = -W + 0.05; x < -W + 1.5; x += 0.15)
    l.box('paint', [x, y0, D + 0.04], [x + 0.06, h, D + 0.06], '#33373a');
  // The flat roof with its green board all round.
  l.box(
    'metal',
    [-W - 0.35, h, -D - 0.2],
    [W + 0.2, h + 0.42, D + 0.2],
    '#23493a',
  );
  l.box(
    'metal',
    [-W - 0.4, h + 0.42, -D - 0.25],
    [W + 0.25, h + 0.47, D + 0.25],
    '#8d9391',
  );
  // Window with its bars, door, awning, pallets leant on the wall.
  const x = -W - 0.02;
  const front = (
    z0: number,
    z1: number,
    lo: number,
    hi: number,
    out: number,
    key: 'paint' | 'metal',
    color: string,
  ) => l.box(key, [x - out, lo, z0], [x, hi, z1], color);
  for (let z = -D + 0.06; z < D - 1.1; z += 0.12)
    front(z, z + 0.03, y0, h, 0.012, 'paint', '#cfcec8');
  const [w0, w1] = [-D + 0.35, 0.05];
  front(w0 - 0.05, w1 + 0.05, 1, 2.05, 0.03, 'paint', '#3a3d3f');
  l.fan(
    'glass',
    [
      [x - 0.034, 1.05, w0],
      [x - 0.034, 1.05, w1],
      [x - 0.034, 2, w1],
      [x - 0.034, 2, w0],
    ],
    '#ffffff',
    [-1, 0, 0],
    (p) => [(p[2] - w0) / (w1 - w0), p[1] - 1],
  );
  for (let z = w0; z <= w1 + 0.01; z += 0.16)
    front(z, z + 0.014, 1, 2.05, 0.07, 'metal', '#2a2c2e');
  for (const y of [1.02, 1.5, 2])
    front(w0, w1, y, y + 0.02, 0.075, 'metal', '#2a2c2e');
  front(0.16, 0.96, y0, 2.1, 0.05, 'paint', '#1f2224');
  l.fan(
    'glass',
    [
      [x - 0.054, 1.05, 0.28],
      [x - 0.054, 1.05, 0.84],
      [x - 0.054, 1.98, 0.84],
      [x - 0.054, 1.98, 0.28],
    ],
    '#ffffff',
    [-1, 0, 0],
    (p) => [p[2] - 0.28, p[1] - 1.05],
  );
  const slope = new Matrix4().makeRotationZ(0.35).setPosition(x, 2.42, 0);
  l.box('sheet', [-0.95, -0.02, -D + 0.05], [0, 0.02, 1.05], '#6d7376', slope);
  const lean = new Matrix4()
    .makeRotationZ(-0.22)
    .setPosition(x - 0.34, y0 - 0.08, 1.35);
  for (let i = 0; i < 7; i++)
    l.box(
      'timber',
      [0, 0.06 + i * 0.17, -0.4],
      [0.025, 0.16 + i * 0.17, 0.4],
      '#b79a72',
      lean,
    );
  for (const z of [-0.38, -0.05, 0.28])
    l.box('timber', [0.025, 0.05, z], [0.11, 1.2, z + 0.1], '#a88b64', lean);
}

/** Split logs tipped in a heap, bark on the outside. */
export function woodHeap(l: Local): void {
  const rng = new Rng(0x10f5);
  const N = 170;
  for (let i = 0; i < N; i++) {
    const y = Math.pow(i / N, 1.4) * 0.72;
    const reach = 1.25 * (1 - y / 0.86);
    const a = rng.range(0, Math.PI * 2);
    const d = reach * Math.sqrt(rng.next());
    const r = rng.range(0.055, 0.09);
    const long = rng.range(0.28, 0.4);
    const m = new Matrix4().compose(
      new Vector3(Math.cos(a) * d * 1.15, y + 0.05, Math.sin(a) * d * 0.9),
      new Quaternion().setFromEuler(
        new Euler(
          rng.range(0, 6),
          rng.range(0, Math.PI * 2),
          Math.PI / 2 + rng.gauss() * 0.28,
        ),
      ),
      new Vector3(1, 1, 1),
    );
    // (a wedge of a trunk: two split faces, the round of the bark)
    l.add(
      'timber',
      new CylinderGeometry(r, r, long, 4, 1, false, 0, Math.PI / 2.2),
      rng.pick(['#9a8a76', '#8a7a68']),
      m,
    );
    const w = r * 0.72;
    l.box(
      'timber',
      [0, -long / 2, 0],
      [w, long / 2, w],
      rng.pick(['#e0c493', '#d3b27e', '#e6cfa3', '#c9a874']),
      m,
    );
  }
}

/** Bean poles leant together for the winter: a cone of bare sticks, some sliding off it. */
export function beanPoles(l: Local): void {
  const rng = new Rng(0x2b91);
  const up = new Vector3(0, 1, 0);
  for (let i = 0; i < 46; i++) {
    const a = rng.range(0, Math.PI * 2);
    const foot = rng.range(0.55, 0.95) * (i % 9 ? 1 : 1.3);
    const long = rng.range(1.9, 2.5);
    const from = new Vector3(Math.cos(a) * foot * 1.3, 0, Math.sin(a) * foot);
    const to = new Vector3(
      rng.range(-0.18, 0.18),
      Math.sqrt(long ** 2 - foot ** 2),
      rng.range(-0.12, 0.12),
    );
    const dir = to.sub(from).normalize();
    const r = rng.range(0.014, 0.026);
    l.add(
      'timber',
      new CylinderGeometry(r * 0.7, r, long, 5, 1, true),
      rng.pick(['#8d7c67', '#7a6b5a', '#a08e76', '#6d5f50']),
      new Matrix4().compose(
        from.addScaledVector(dir, long / 2 - 0.08),
        new Quaternion().setFromUnitVectors(up, dir),
        new Vector3(1, 1, 1),
      ),
    );
  }
}

/** The verge's wall and its grass. */
export function yardGround(f: Frame, grass: Color): void {
  const verge: Lift = (x) => vergeLevel(x);
  run(f, 'drystone', VERGE_WALL, {
    off: [-0.38, 0],
    y: [-1.2, 0.06],
    color: '#a89c8c',
    lift: verge,
  });
  run(f, 'wall', VERGE_WALL.slice(1), {
    off: [-0.42, 0.04],
    y: [0.06, 0.13],
    color: '#aba290',
    lift: verge,
  });
  softEdge(f, 'lawnSoft', VERGE_WALL.slice(2), {
    from: -0.36,
    to: -2,
    fade: 0.5,
    color: grass,
    lift: verge,
    y: 0.02,
  });
}
