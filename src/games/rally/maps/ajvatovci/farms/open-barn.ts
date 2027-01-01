import { BoxGeometry, Matrix4 } from 'three';
import type { Local, V3 } from '../hilltop/build/shapes';
import type { MatKey } from '../start-row/build/materials';
import type { BuildingDef } from '../../shared/types';
import { sheetPlane, windowOn, type Site } from './build';
import { roofOf, type FarmModel } from './models';

/**
 * The long stock barn beside the road after the first split: grey rendered walls with teal gables under a light sheet
 * roof. Its yard side (local +z) is open bays on steel posts; a solid bit at the west end and a closed block with its
 * own, slightly higher roof at the east end. Local x runs from the road end (west) to the east end.
 */

const PLINTH = '#a39e95';
const TEAL = '#7fc4bd';
const STEEL = '#41464b';
/** Inside the open shed: painted darker than the outside, so the bays read as open from the road. */
const INSIDE = '#4a4844';
const INSIDE_SIDE = '#5c5953';
const DIRT = '#524a3f';
const WALL = 0.22;

/** Along the south wall from the west end (m): where the solid bit ends, the posts, where the east block starts. */
export const BARN_BAYS = {
  solid: 3.6,
  posts: [8, 13.5, 19.5, 25.5],
  block: 31,
};

/** What a car hits (local x0, x1, z0, z1): the walls, the posts and the closed block; the bays are open. */
export function openBarnSolids(
  b: BuildingDef,
): [x0: number, x1: number, z0: number, z1: number][] {
  const W = b.w / 2;
  const D = b.d / 2;
  return [
    [-W, W, -D, -D + WALL],
    [-W, -W + WALL, -D, D],
    [-W, -W + BARN_BAYS.solid, D - WALL, D],
    [-W + BARN_BAYS.block, W, -D, D],
    ...BARN_BAYS.posts.map((s): [number, number, number, number] => [
      -W + s - 0.07,
      -W + s + 0.07,
      D - 0.15,
      D - 0.01,
    ]),
  ];
}

export function buildOpenBarn(
  l: Local,
  b: BuildingDef,
  m: FarmModel,
  { foot, free }: Site,
): void {
  const h = b.h;
  const { pitch, over } = roofOf(m);
  const t = Math.tan(pitch);
  const W = b.w / 2;
  const D = b.d / 2;
  const at = (s: number) => -W + s;
  const xBlock = at(BARN_BAYS.block);
  const walls = (a: V3, c: V3, color = m.walls, key: MatKey = 'render') =>
    l.box(key, a, c, color);

  // Floor on its plinth.
  l.box(
    'wall',
    [-W - 0.04, foot, -D - 0.04],
    [W + 0.04, 0.03, D + 0.04],
    PLINTH,
  );
  // Back wall, both ends, the solid bit of the yard side; the east block's own walls.
  walls([-W, 0.03, -D], [W, h, -D + WALL]);
  walls([-W, 0.03, -D], [-W + WALL, h, D]);
  walls([W - WALL, 0.03, -D], [W, h + 0.3, D]);
  walls([-W, 0.03, D - WALL], [at(BARN_BAYS.solid), h, D]);
  walls([xBlock, 0.03, D - WALL], [W, h + 0.3, D]);
  walls([xBlock, 0.03, -D], [xBlock + WALL, h + 0.3, D]);
  // The shed's inside: the back wall, the two ends, the back of the solid bit and the earth floor, all dim.
  const liner = (a: V3, c: V3, color: string) => l.box('paint', a, c, color);
  liner(
    [-W + WALL, 0.03, -D + WALL],
    [xBlock, h - 0.05, -D + WALL + 0.02],
    INSIDE,
  );
  liner(
    [-W + WALL, 0.03, -D + WALL],
    [-W + WALL + 0.02, h - 0.05, D - WALL],
    INSIDE_SIDE,
  );
  liner(
    [xBlock - 0.02, 0.03, -D + WALL],
    [xBlock, h - 0.05, D - 0.01],
    INSIDE_SIDE,
  );
  liner(
    [-W + WALL, 0.03, D - WALL - 0.02],
    [at(BARN_BAYS.solid), h - 0.2, D - WALL],
    INSIDE_SIDE,
  );
  liner([-W + WALL, 0.03, -D + WALL], [xBlock, 0.05, D - 0.02], DIRT);

  // The block's door and window on the yard side, a small window at the back.
  const front = { axis: 'z' as const, sign: 1 };
  const mid = (xBlock + W) / 2;
  l.box('paint', [mid - 2.1, 0.03, D], [mid - 1.0, 2.25, D + 0.05], '#d9d7d1');
  l.box(
    'paint',
    [mid - 2.0, 0.05, D + 0.05],
    [mid - 1.1, 2.15, D + 0.07],
    '#6d716f',
  );
  const frame = { frame: '#e8e6e0', free };
  windowOn(l, b, front, mid + 1.4, 1.85, 1.2, 1.2, frame);
  windowOn(l, b, { axis: 'z', sign: -1 }, mid + 0.6, 2.1, 0.8, 0.6, frame);
  // The road gable's window, on its north half.
  windowOn(l, b, { axis: 'x', sign: -1 }, -D + 1.8, 1.87, 1.45, 1.25, frame);

  // Roofs: the barn's, then the block's a step higher.
  const roof = (x0: number, x1: number, eave: number) => {
    const yE = eave - over * t;
    const yR = eave + D * t;
    for (const s of [1, -1])
      sheetPlane(
        l,
        [
          [s > 0 ? x0 : x1, yE, s * (D + over)],
          [s > 0 ? x1 : x0, yE, s * (D + over)],
          [s > 0 ? x1 : x0, yR, 0],
          [s > 0 ? x0 : x1, yR, 0],
        ],
        m.roof,
      );
    l.box('sheet', [x0, yR - 0.04, -0.2], [x1, yR + 0.09, 0.2], m.roof);
    // Purlin ends under the sheets at both gables.
    for (const x of [x0 + 0.12, x1 - 0.12])
      for (let z = -D - over + 0.15; z <= D + over - 0.1; z += 1.25) {
        const y = eave + (D - Math.abs(z)) * t - 0.17;
        l.box(
          'paint',
          [x - 0.1, y, z - 0.05],
          [x + 0.1, y + 0.09, z + 0.05],
          STEEL,
        );
      }
  };
  roof(-W - 0.2, xBlock - 0.05, h);
  roof(xBlock - 0.05, W + 0.2, h + 0.3);

  // Gables: teal over the walls at both ends (and where the block meets the barn).
  const gable = (x: number, eave: number, sign: number, color: string) => {
    for (const k of [1, -1])
      l.fan(
        'paint',
        [
          [x, eave, -D],
          [x, eave, D],
          [x, eave + D * t - 0.06, 0],
        ],
        color,
        [k * sign, 0, 0],
        (p) => [p[2], p[1]],
      );
  };
  gable(-W, h, -1, TEAL);
  gable(W, h + 0.3, 1, TEAL);
  gable(xBlock, h + 0.3, -1, m.walls);
  for (const [x, eave, s] of [
    [-W, h, -1],
    [W, h + 0.3, 1],
  ])
    l.box(
      'paint',
      [Math.min(x, x + s * 0.04), eave - 0.08, -D],
      [Math.max(x, x + s * 0.04), eave, D],
      '#e4e2dc',
    );

  // Steel: posts on the yard side, the eave beam, a truss at each post line.
  l.box(
    'paint',
    [at(BARN_BAYS.solid), h - 0.2, D - 0.16],
    [xBlock, h, D],
    STEEL,
  );
  const rise = D * t;
  const slant = Math.atan(rise / D);
  for (const s of BARN_BAYS.posts) {
    const x = at(s);
    l.box('paint', [x - 0.07, 0.03, D - 0.15], [x + 0.07, h, D - 0.01], STEEL);
    l.box(
      'paint',
      [x - 0.05, h - 0.34, -D + WALL],
      [x + 0.05, h - 0.24, D - 0.1],
      STEEL,
    );
    l.box(
      'paint',
      [x - 0.04, h - 0.3, -0.04],
      [x + 0.04, h + rise - 0.2, 0.04],
      STEEL,
    );
    for (const k of [-1, 1]) {
      const len = Math.hypot(D, rise);
      l.add(
        'paint',
        new BoxGeometry(0.08, 0.08, len),
        STEEL,
        new Matrix4()
          .makeTranslation(x, h + rise / 2 - 0.2, (k * D) / 2)
          .multiply(new Matrix4().makeRotationX(k * slant)),
      );
    }
  }
}
