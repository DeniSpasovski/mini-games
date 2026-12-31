import { CylinderGeometry, Vector2, type Color } from 'three';
import type { Local } from '../../ajvatovci/hilltop/build/shapes';
import type { Frame } from '../../ajvatovci/start-row/build/kit';
import {
  FOUNTAIN,
  GREEN,
  LOT_SIDE,
  parkLevel,
  RING,
  ROAD_SIDE,
} from './layout';
import { railing, run, softEdge, type Lift } from './runs';

/**
 * The little park at the junction: a stone fountain in a paved ring with four benches, a path along the main road's
 * railing, a low concrete wall down to the lot and the paved walk under it.
 */

type Put = (x: number, z: number, yaw: number, y: number) => Local;

const CONCRETE = '#b9b1a0';
const PAVERS = '#c9c4b8';
const WOOD = '#8f7f6c';
const IRON = '#24272a';

/** A pillar of dark split stone with its round basin before it (+z). */
function fountain(l: Local): void {
  const stone = '#7d8288';
  // (courses, each set a little off the one below)
  for (let i = 0; i < 11; i++) {
    const [y, o] = [i * 0.12, 0.008 * Math.sin(i * 4.7)];
    l.box(
      'limestone',
      [-0.19 + o, y, -0.19 - o],
      [0.19 + o, y + 0.112, 0.19 - o],
      stone,
    );
  }
  l.box('limestone', [-0.23, 1.32, -0.23], [0.23, 1.4, 0.23], '#6c7178');
  for (let i = 0; i < 4; i++)
    l.add(
      'limestone',
      new CylinderGeometry(0.42, 0.42, 0.108, 22, 1, true).translate(
        0,
        i * 0.115 + 0.054,
        0.5,
      ),
      stone,
    );
  const wide = new CylinderGeometry(0.46, 0.46, 0.05, 22).translate(
    0,
    0.47,
    0.5,
  );
  l.add('limestone', wide, '#6c7178');
  const hollow = new CylinderGeometry(0.33, 0.33, 0.012, 22);
  l.add('paint', hollow.translate(0, 0.5, 0.5), '#2b2e2c');
  l.add(
    'metal',
    new CylinderGeometry(0.014, 0.014, 0.2, 8)
      .rotateX(Math.PI / 2)
      .translate(0, 0.86, 0.28),
    '#8b8f92',
  );
}

/** A bench of bare boards on a dark iron frame, its seat to +z. */
function bench(l: Local, back: boolean): void {
  const [W, y] = [0.95, 0.44];
  for (const z of [-0.17, -0.03, 0.11])
    l.box('timber', [-W, y, z], [W, y + 0.04, z + 0.115], WOOD);
  for (const x of [-0.72, 0.72]) {
    const top = back ? 0.88 : 0.86;
    l.box('metal', [x - 0.025, -0.1, 0.16], [x + 0.025, y, 0.21], IRON);
    l.box('metal', [x - 0.025, -0.1, -0.26], [x + 0.025, top, -0.21], IRON);
    l.box('metal', [x - 0.02, y - 0.04, -0.24], [x + 0.02, y, 0.2], IRON);
  }
  if (back)
    for (const h of [0.62, 0.76])
      l.box('timber', [-W, h, -0.21], [W, h + 0.1, -0.175], WOOD);
}

/** Its benches round the ring: angle from the east (rad, towards the south), with a back? */
export const BENCHES = [
  [0.1, false],
  [Math.PI / 2 + 0.25, true],
  [Math.PI - 0.1, true],
  [-Math.PI / 2 - 0.2, true],
].map(([a, back]) => ({
  x: FOUNTAIN[0] + Math.cos(a as number) * (RING + 0.1),
  z: FOUNTAIN[1] + Math.sin(a as number) * (RING - 0.15),
  yaw: Math.atan2(-Math.cos(a as number), -Math.sin(a as number)),
  back: !!back,
}));

/** `lot` = the height of the lot beside it. */
export function park(f: Frame, put: Put, lot: Lift, grass: Color): void {
  const level: Lift = (x) => parkLevel(x);
  // The wall to the lot and the street with its coping, a kerb round the rest.
  run(f, 'wall', LOT_SIDE, {
    off: [-0.2, 0],
    y: [-0.8, 0.02],
    color: CONCRETE,
    lift: level,
  });
  run(f, 'wall', LOT_SIDE, {
    off: [-0.24, 0.04],
    y: [0.02, 0.1],
    color: '#c6bfae',
    lift: level,
  });
  for (const side of [ROAD_SIDE, [GREEN[7], GREEN[0]]])
    run(f, 'wall', side, {
      off: [-0.12, 0],
      y: [-0.45, 0.05],
      color: CONCRETE,
      lift: level,
    });
  softEdge(f, 'lawnSoft', LOT_SIDE, {
    from: -0.2,
    to: -2.4,
    fade: 0.7,
    color: grass,
    lift: level,
    y: 0.015,
  });
  for (const line of [ROAD_SIDE, [GREEN[7], GREEN[0]]])
    softEdge(f, 'lawnSoft', line, {
      from: -0.1,
      to: -1.5,
      fade: 0.5,
      color: grass,
      lift: level,
      y: 0.012,
    });

  // The path along the railing, the ring.
  const path = (from: number, to: number) =>
    f.sweep(
      'patchPavers',
      ROAD_SIDE.map(([x, z]) => new Vector2(x, z)).flatMap((p, i, a) =>
        i
          ? Array.from({ length: 12 }, (_, k) =>
              a[0].clone().lerp(p, (k + 1) / 12),
            )
          : [p],
      ),
      [
        [from, 0.03],
        [to, 0.03],
      ],
      PAVERS,
      { lift: level, drape: true },
    );
  path(-0.5, -1.65);
  f.polygon(
    'patchPavers',
    Array.from({ length: 28 }, (_, i) => {
      const a = (i / 28) * Math.PI * 2;
      return new Vector2(
        FOUNTAIN[0] + Math.cos(a) * RING,
        FOUNTAIN[1] + Math.sin(a) * (RING - 0.15),
      );
    }),
    0.036,
    PAVERS,
    { lift: level, step: 1 },
  );
  railing(f, ROAD_SIDE, { off: -0.28, lift: level });

  // The walk along the foot of the wall, on the lot.
  const walk = LOT_SIDE.slice(0, 4).map(([x, z]): [number, number] => [x, z]);
  walk[0] = [-1338.5, 3863.54];
  run(f, 'patchPavers', walk, {
    off: [0.25, 1.4],
    y: [-0.1, 0.09],
    color: PAVERS,
    lift: lot,
    at: 0.8,
  });
  run(f, 'wall', walk, {
    off: [1.4, 1.54],
    y: [-0.2, 0.12],
    color: '#cbc5b6',
    lift: lot,
    at: 0.8,
  });

  const [x, z] = FOUNTAIN;
  fountain(put(x, z, Math.PI / 2 + 0.5, parkLevel(x) + 0.03));
  for (const b of BENCHES)
    bench(put(b.x, b.z, b.yaw, parkLevel(b.x) + 0.03), b.back);
}
