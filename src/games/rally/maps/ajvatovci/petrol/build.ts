import { ConeGeometry, CylinderGeometry, Group, Matrix4, Vector3 } from 'three';
import type { World } from '../../../world/world';
import { lotAsphalt } from '../../vodno/landmarks/gap-asphalt';
import { Local } from '../hilltop/build/shapes';
import { Bucket } from '../start-row/build/kit';
import {
  CANOPY,
  COLUMNS,
  FORECOURT,
  ISLANDS,
  KIOSK,
  PETROL,
  SHED,
} from './site';

/**
 * Geometry of the petrol station (see site.ts), in its local frame with y = 0 on the forecourt. The canopy is a
 * square of pyramid roof lights on a steel space frame, a rounded mustard fascia with blue joints round it; the
 * kiosk a white one with the same fascia. No brand on it.
 */

const YELLOW = '#d7ad2c';
const BLUE = '#2d5590';
const STEEL = '#8a7a45';
const ROOF = '#8f8c72';
const DECK = '#4a453a';
const WHITE = '#e6e4dd';
const JOINT = '#bdbab2';
const PLINTH = '#8b8d90';
const DARK = '#232a30';
const KERB = '#b9b5aa';
const KIOSK_ROOF = '#9c99a8';

/** The canopy's underside and the top of its deck (m). */
const UNDER = 4.6;
const DECK_TOP = 5.35;
/** The fascia band's depth, as a share of its height. */
const FASCIA_FLAT = 0.55;
/** Roof lights across the canopy, each way. */
const CELLS = 6;

/** A round bar from `a` to `b` (local). */
function bar(
  l: Local,
  a: [number, number, number],
  b: [number, number, number],
  r: number,
  color: string,
  sides = 4,
  /** Its width across, as a share of its height (a level bar). */
  flat = 1,
): void {
  const from = new Vector3(...a);
  const to = new Vector3(...b);
  const d = to.clone().sub(from);
  const g = new CylinderGeometry(r, r, d.length(), sides, 1, true);
  const m = new Matrix4().lookAt(
    new Vector3(),
    d.clone().normalize(),
    Math.abs(d.y) > 0.99 * d.length()
      ? new Vector3(1, 0, 0)
      : new Vector3(0, 1, 0),
  );
  // (a cylinder stands on y; lookAt turns z onto the line)
  m.multiply(new Matrix4().makeRotationX(Math.PI / 2));
  m.multiply(new Matrix4().makeScale(flat, 1, 1));
  m.setPosition(from.add(to).multiplyScalar(0.5));
  l.add('metal', g, color, m);
}

/** The rounded fascia round a flat roof, its joints every `step` m. */
function fascia(
  l: Local,
  [x0, x1, z0, z1]: readonly [number, number, number, number],
  y: number,
  r: number,
  step: number,
): void {
  const sides: [[number, number], [number, number]][] = [
    [
      [x0, z0],
      [x1, z0],
    ],
    [
      [x1, z0],
      [x1, z1],
    ],
    [
      [x1, z1],
      [x0, z1],
    ],
    [
      [x0, z1],
      [x0, z0],
    ],
  ];
  for (const [[ax, az], [bx, bz]] of sides) {
    bar(l, [ax, y, az], [bx, y, bz], r, YELLOW, 10, FASCIA_FLAT);
    const n = Math.round(Math.hypot(bx - ax, bz - az) / step);
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
      const [ux, uz] = [
        ((bx - ax) / Math.hypot(bx - ax, bz - az)) * 0.05,
        ((bz - az) / Math.hypot(bx - ax, bz - az)) * 0.05,
      ];
      bar(
        l,
        [x - ux, y, z - uz],
        [x + ux, y, z + uz],
        r + 0.02,
        BLUE,
        10,
        FASCIA_FLAT,
      );
    }
  }
}

function canopy(l: Local): void {
  const [x0, x1, z0, z1] = CANOPY;
  l.box('paint', [x0, DECK_TOP - 0.12, z0], [x1, DECK_TOP, z1], DECK);
  fascia(l, CANOPY, DECK_TOP - 0.3, 0.52, 2.8);
  // the pyramid lights
  const [wx, wz] = [(x1 - x0) / CELLS, (z1 - z0) / CELLS];
  for (let i = 0; i < CELLS; i++)
    for (let k = 0; k < CELLS; k++) {
      const g = new ConeGeometry(Math.SQRT1_2, 0.6, 4, 1, true, Math.PI / 4);
      const m = new Matrix4().makeScale(wx * 0.92, 1, wz * 0.92);
      m.setPosition(x0 + wx * (i + 0.5), DECK_TOP + 0.3, z0 + wz * (k + 0.5));
      l.add('paint', g, ROOF, m);
    }
  // the space frame under the deck: bottom chords both ways, diagonals up to it
  for (let i = 0; i <= CELLS; i++) {
    const [x, z] = [x0 + wx * i, z0 + wz * i];
    bar(l, [x, UNDER, z0], [x, UNDER, z1], 0.045, STEEL);
    bar(l, [x0, UNDER, z], [x1, UNDER, z], 0.045, STEEL);
  }
  for (let i = 0; i <= CELLS; i++)
    for (let k = 0; k < CELLS; k++) {
      const [a, z] = [x0 + wx * k, z0 + wz * i];
      bar(l, [a, UNDER, z], [a + wx / 2, DECK_TOP - 0.1, z], 0.03, STEEL, 3);
      bar(
        l,
        [a + wx / 2, DECK_TOP - 0.1, z],
        [a + wx, UNDER, z],
        0.03,
        STEEL,
        3,
      );
    }
  for (const z of ISLANDS) {
    l.box('concrete', [-5.6, -0.1, z - 0.65], [5.6, 0.18, z + 0.65], KERB);
    for (const x of COLUMNS) {
      bar(l, [x, 0.1, z], [x, DECK_TOP - 0.2, z], 0.17, BLUE, 8);
      bar(l, [x, 0.1, z], [x, 1.2, z], 0.19, YELLOW, 8);
    }
    for (const x of [-1.4, 1.4]) {
      l.box(
        'paint',
        [x - 0.45, 0.18, z - 0.25],
        [x + 0.45, 1.75, z + 0.25],
        WHITE,
      );
      l.box(
        'paint',
        [x - 0.47, 1.75, z - 0.27],
        [x + 0.47, 2.05, z + 0.27],
        BLUE,
      );
      l.box(
        'glass',
        [x - 0.3, 1.15, z - 0.27],
        [x + 0.3, 1.55, z + 0.27],
        DARK,
      );
    }
  }
}

function kiosk(l: Local): void {
  const [x0, x1, z0, z1] = KIOSK;
  const top = 3.35;
  l.box('render', [x0, 0.35, z0], [x1, top, z1], WHITE);
  l.box(
    'concrete',
    [x0 - 0.04, -0.2, z0 - 0.04],
    [x1 + 0.04, 0.35, z1 + 0.04],
    PLINTH,
  );
  // the glazed brick's courses
  for (let y = 0.65; y < top; y += 0.3)
    l.box(
      'paint',
      [x0 - 0.006, y, z0 - 0.006],
      [x1 + 0.006, y + 0.015, z1 + 0.006],
      JOINT,
    );
  // small high windows at the back, a glazed front to the pumps with its door
  for (let k = 0; k < 5; k++) {
    const x = x0 + 1.2 + k * 1.7;
    l.box('glass', [x, 2.1, z0 - 0.05], [x + 0.55, 2.95, z0 + 0.05], DARK);
  }
  l.box('glass', [x0 + 0.8, 0.95, z1 - 0.05], [x1 - 2.6, 2.6, z1 + 0.05], DARK);
  for (let x = x0 + 0.8; x <= x1 - 2.6; x += 1.55)
    l.box(
      'paint',
      [x - 0.04, 0.95, z1 - 0.02],
      [x + 0.04, 2.6, z1 + 0.08],
      WHITE,
    );
  l.box('glass', [x1 - 2, 0.35, z1 - 0.05], [x1 - 0.9, 2.5, z1 + 0.06], DARK);
  // its roof: a flat one in the same fascia, over the walls
  const roof = [x0 - 0.7, x1 + 0.7, z0 - 0.7, z1 + 0.7] as const;
  l.box(
    'paint',
    [roof[0], 3.75, roof[2]],
    [roof[1], 3.95, roof[3]],
    KIOSK_ROOF,
  );
  l.box('paint', [x0, top, z0], [x1, 3.75, z1], DECK);
  fascia(l, roof, 3.72, 0.4, 2.5);
  bar(l, [x0 + 6.1, 0, z0 - 0.1], [x0 + 6.1, 3.6, z0 - 0.1], 0.07, BLUE, 6);
}

export function* buildPetrol(world: World): Generator<void, Group> {
  const started = performance.now();
  const bucket = new Bucket();
  const l = new Local(
    bucket,
    'petrol',
    PETROL,
    world.analytic.height(PETROL.x, PETROL.z),
  );
  canopy(l);
  yield;
  kiosk(l);
  const [x0, x1, z0, z1] = SHED;
  l.box('render', [x0, -0.2, z0], [x1, 2.7, z1], WHITE);
  l.box('paint', [x0 - 0.3, 2.7, z0 - 0.3], [x1 + 0.3, 2.95, z1 + 0.3], DARK);
  yield;
  const group = bucket.build('petrol', { own: true });
  // the forecourt's asphalt, on the land (level there: `NetworkDef.pavedLots`)
  group.add(lotAsphalt('petrol forecourt', [FORECOURT], world, 0.07));
  console.info(
    `petrol station: ${bucket.triangles} triangles, ${Math.round(performance.now() - started)} ms`,
  );
  return group;
}
