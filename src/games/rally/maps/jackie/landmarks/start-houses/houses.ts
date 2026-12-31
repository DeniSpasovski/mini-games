import type { House } from './house';

/**
 * The houses on the east side of the service road at the start (East New York, the Brooklyn end), matched to their
 * footprints (data.json ids) and drawn after how they stand today. `s` = m north along the service road, `off` = m
 * east of its middle line, `floor` = ground floor over the sidewalk. In a house's own frame x runs left to right seen
 * from the street (north to south) and the front is at z = 0.
 */
export interface HouseSpec {
  /** City footprints it stands in for. */
  ids: number[];
  s: [number, number];
  off: number;
  floor: number;
  depth: number;
  build(h: House, w: number, d: number): void;
}

const WHITE = '#e7e5de';
const BRICK = '#a85b47';
const IRON = '#26282a';

/** The body's walls from under the sidewalk up to the eaves. */
function body(
  h: House,
  [x0, x1]: [number, number],
  [y0, y1]: [number, number],
  [z0, z1]: [number, number],
  color: string,
  key: 'render' | 'paleBrick' | 'rubble' = 'render',
): void {
  h.box(key, [x0, x1], [y0, y1], [z0, z1], color);
}

/** Windows down both side walls, per floor. */
function sides(
  h: House,
  w: number,
  d: number,
  floors: number[],
  frame?: string,
): void {
  for (const out of [-1, 1] as const)
    for (const y of floors)
      for (let z = -1.8; z > -d + 1; z -= 3)
        h.sideWindow((out * w) / 2, out, z, y, 0.9, 1.3, frame);
}

/** The pair of two-storey houses with brick ground floors, chimneys and stoops (#16 and its twin). */
function twin(siding: string, shutters: string) {
  return (h: House, w: number, d: number): void => {
    const x: [number, number] = [-w / 2, w / 2];
    body(h, x, [h.walk - 0.5, 2.55], [-d, 0], '#c07f6c', 'paleBrick');
    body(h, x, [2.55, 5.3], [-d, 0], siding);
    h.box(
      'paint',
      [x[0] - 0.05, x[1] + 0.05],
      [2.5, 2.66],
      [-d - 0.05, 0.08],
      WHITE,
    );
    h.siding(x, [2.66, 5.3], 0, siding);
    h.sideSiding(x[0], -1, [-d, 0], [2.6, 5.3], siding);
    h.sideSiding(x[1], 1, [-d, 0], [2.6, 5.3], siding);
    h.hip(x, [-d, 0], 5.35, 0.9, '#5b5c5d');
    h.chimney(x[0] - 0.2, -d * 0.35, h.walk, 6.9);
    // Upper floor: three windows; ground: two with shutters; the door over the stoop on the right.
    for (const u of [-0.29, -0.02, 0.27])
      h.window(u * w, 3.95, w * 0.19, 1.15, { frame: WHITE });
    for (const u of [-0.3, -0.04])
      h.window(u * w, 1.35, w * 0.16, 1.2, { frame: shutters });
    const door = w * 0.3;
    h.door(door, 0, 1, 2.1, '#d9d6cc');
    h.pent([door - 0.85, door + 0.85], 2.45, 0, 0.7, 0.2, '#6d6f70');
    h.box(
      'concrete',
      [door - 0.8, door + 0.8],
      [h.walk - 0.2, 0],
      [0, 1.1],
      '#b9b4a9',
    );
    h.stair(door, 1.5, [h.walk, 0], 1.1, 1.2, {
      color: '#a55a47',
      tread: '#c4bfb4',
      rail: IRON,
    });
    for (const k of [-0.8, 0.8]) h.sideRail(door + k, 0, [0.05, 1.1], IRON);
    h.ac(x[0] + 0.8, 0.3);
    for (const y of [1.6, 4.1]) {
      h.box(
        'paint',
        [x[0] - 0.34, x[0]],
        [y, y + 0.4],
        [-d * 0.55, -d * 0.55 + 0.62],
        '#c9c7bf',
      );
      h.sideWindow(x[0], -1, -d * 0.75, y + 0.1, 0.9, 1.2);
    }
  };
}

export const HOUSES: HouseSpec[] = [
  // #16's twin, pink over brick.
  {
    ids: [101],
    s: [18.5, 28.6],
    off: 12,
    floor: 0.8,
    depth: 14,
    build: twin('#d6aca3', '#d8d4ca'),
  },
  // #16, pale green over brick.
  {
    ids: [102],
    s: [29.6, 41.6],
    off: 11.4,
    floor: 0.8,
    depth: 14,
    build: twin('#c3d8c0', '#4f8a62'),
  },
  // The brick garage with the white lattice deck on it.
  {
    ids: [111],
    s: [46.2, 54.6],
    off: 12,
    floor: 0.1,
    depth: 6,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      body(h, x, [h.walk - 0.4, 2.7], [-d, 0], '#b06452', 'paleBrick');
      h.box('roller', [-w / 2 + 0.9, w / 2 - 1.6], [0, 2.2], [0, 0.05], WHITE);
      h.box(
        'paint',
        [-w / 2 + 0.75, w / 2 - 1.45],
        [2.2, 2.36],
        [0, 0.09],
        '#cbc7bd',
      );
      h.flatRoof(x, [-d, 0], 2.72, '#b9b4a9', 0.08);
      h.rail(x, 2.8, -0.08, WHITE, { cross: true, h: 0.85 });
    },
  },
  // #20: a red brick ground floor with a white balustrade on its roof, white gabled floors behind.
  {
    ids: [117],
    s: [55.5, 74.5],
    off: 12.6,
    floor: 1.7,
    depth: 13,
    build: (h, w, d) => {
      const l = -w / 2 + 3.4;
      const r = w / 2 - 6.4;
      body(h, [l, r], [h.walk - 0.5, 2.9], [-d * 0.7, 0], BRICK, 'paleBrick');
      h.flatRoof([l, r], [-d * 0.7, 0], 2.92, '#d9d6cc', 0.12);
      h.rail([l + 0.05, r - 0.05], 3.04, -0.1, WHITE, { pitch: 0.16 });
      h.sideRail(l + 0.08, 3.04, [-d * 0.4, -0.1], WHITE);
      for (const u of [0.22, 0.68])
        h.window(l + (r - l) * u, 1.35, 1.9, 1.25, { bars: true });
      for (const u of [0.25, 0.7])
        h.box(
          'glass',
          [l + (r - l) * u - 0.45, l + (r - l) * u + 0.45],
          [-1.05, -0.55],
          [0, 0.04],
          '#ffffff',
        );
      // (the taller white house behind and to the right, gable to the street)
      const x: [number, number] = [r - 0.8, w / 2];
      body(h, x, [h.walk - 0.5, 5.2], [-d, -1.6], WHITE);
      h.siding(x, [0, 5.2], -1.6, WHITE);
      h.frontGable(x, [-d, -1.6], 5.25, 1.6, '#55565a', {
        key: 'render',
        color: WHITE,
      });
      for (const u of [0.3, 0.72])
        for (const y of [1.6, 4])
          h.window(x[0] + (x[1] - x[0]) * u, y, 0.85, 1.25, {
            z: -1.6,
            shutters: '#6b4a37',
          });
      h.window((x[0] + x[1]) / 2, 5.75, 0.7, 0.7, { z: -1.6 });
      // The white house further back on the left.
      body(h, [-w / 2, l], [h.walk - 0.5, 5], [-d, -4], '#e2e0d8');
      h.flatRoof([-w / 2, l], [-d, -4], 5, '#c8c5bc');
      h.window(-w / 2 + 1.7, 3.6, 0.9, 1.3, { z: -4 });
    },
  },
  // The white clapboard house by Crosby Avenue, set back, with its porch.
  {
    ids: [127],
    s: [72.5, 84],
    off: 19.4,
    floor: 1.3,
    depth: 10,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      body(h, x, [h.walk - 0.5, 5.4], [-d, 0], WHITE);
      h.siding(x, [0, 5.4], 0, WHITE);
      h.hip(x, [-d, 0], 5.45, 1.5, '#4e4f52');
      for (const u of [-0.3, 0, 0.3]) h.window(u * w, 3.9, 1, 1.4);
      for (const u of [-0.28, 0.02]) h.window(u * w, 1.4, 1.1, 1.4);
      h.door(w * 0.3, 0, 1, 2.2, '#6b4636');
      h.pent(x, 2.95, 0, 1.7, 0.35, '#57585b');
      for (const u of [-0.47, -0.16, 0.16, 0.47])
        h.box(
          'paint',
          [u * w - 0.08, u * w + 0.08],
          [0, 2.6],
          [1.42, 1.58],
          WHITE,
        );
      h.box('concrete', x, [h.walk - 0.3, 0], [0, 1.7], '#a9a59c');
      h.rail([x[0], w * 0.18], 0, 1.62, WHITE);
      h.stair(w * 0.3, 1.4, [h.walk, 0], 1.7, 1.6, {
        color: '#a9a59c',
        tread: '#c9c5bb',
        rail: WHITE,
      });
      sides(h, w, d, [1.5, 4]);
    },
  },
  // #54: white clapboard, gable to the street, striped awnings, barred windows.
  {
    ids: [157],
    s: [138.2, 145.4],
    off: 11,
    floor: 2.3,
    depth: 11,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      body(h, x, [h.walk - 0.5, 5.3], [-d, 0], WHITE);
      h.siding(x, [-0.6, 5.3], 0, WHITE);
      h.sideSiding(x[0], -1, [-d, 0], [-0.6, 5.3], WHITE);
      h.sideSiding(x[1], 1, [-d, 0], [-0.6, 5.3], WHITE);
      h.frontGable(x, [-d, 0], 5.35, 1.9, '#46474a', {
        key: 'render',
        color: WHITE,
      });
      for (const u of [-0.2, 0.22])
        h.window(u * w, 4, 1.05, 1.45, {
          bars: true,
          awning: ['#2b2c2e', WHITE],
        });
      for (const u of [-0.22, 0.14])
        h.window(u * w, 1.35, 1.1, 1.55, {
          bars: true,
          awning: ['#2b2c2e', WHITE],
        });
      h.door(w * 0.37, 0, 0.95, 2.1, '#c9c6bc');
      for (const u of [-0.22, 0.14])
        h.window(u * w, -0.95, 0.9, 0.6, { bars: true });
      h.box(
        'concrete',
        [w * 0.37 - 0.7, w * 0.37 + 0.7],
        [-0.14, 0],
        [0, 0.9],
        '#b9b4a9',
      );
      h.stair(w * 0.37, 1.2, [h.walk + 1.1, 0], 0.9, 1.3, {
        color: '#9b5a46',
        tread: '#c4bfb4',
        rail: '#d9d8d2',
      });
      sides(h, w, d, [1.4, 3.9]);
    },
  },
  // #58: cream, three storeys, balconies with striped awnings.
  {
    ids: [160],
    s: [154.2, 162.4],
    off: 12.4,
    floor: 1.7,
    depth: 13,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      const cream = '#e6dfcc';
      body(h, x, [h.walk - 0.5, 7.6], [-d, 0], cream);
      h.siding(x, [0, 7.6], 0, cream);
      h.flatRoof(x, [-d, 0], 7.6, WHITE, 0.45);
      for (const y of [2.8, 5.35]) {
        h.box(
          'concrete',
          [x[0] + 0.2, x[1] - 0.2],
          [y - 0.18, y],
          [0, 1.25],
          '#d8d4ca',
        );
        h.rail([x[0] + 0.22, x[1] - 0.22], y, 1.2, WHITE);
        h.sideRail(x[0] + 0.24, y, [0.05, 1.2], WHITE);
        h.sideRail(x[1] - 0.24, y, [0.05, 1.2], WHITE);
        for (const u of [-0.22, 0.2]) h.window(u * w, y + 1.15, 1.7, 1.5);
        h.awning(0.02 * w, y + 2.3, w - 0.6, '#8a6f58', WHITE, 0, 0.9, 0.35);
      }
      for (const u of [-0.24, 0.12])
        h.window(u * w, 1.3, 1.3, 1.3, { bars: true });
      h.door(w * 0.38, 0, 0.95, 2.15, '#8b3a30');
      h.stair(w * 0.38, 1.3, [h.walk + 1.2, 0], 0.1, 1.9, {
        color: '#d9d5c9',
        tread: WHITE,
        rail: WHITE,
      });
      sides(h, w, d, [1.4, 3.9, 6.4]);
    },
  },
  // Beige house with a balcony between #58 and the gabled one.
  {
    ids: [164],
    s: [163.2, 168],
    off: 12.2,
    floor: 2,
    depth: 16,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      const beige = '#d6c7a8';
      body(h, x, [h.walk - 0.5, 6.6], [-d, 0], beige);
      h.flatRoof(x, [-d, 0], 6.6, '#efe9da', 0.4);
      h.pent(x, 6.55, 0, 0.55, 0.35, '#8a6b4d', 'pantiles');
      h.box(
        'concrete',
        [x[0] + 0.1, x[1] - 0.1],
        [2.75, 2.92],
        [0, 1],
        '#d8d4ca',
      );
      h.rail([x[0] + 0.12, x[1] - 0.12], 2.92, 0.95, WHITE);
      for (const y of [1.35, 4.2])
        h.window(-0.05 * w, y, 2.2, 1.45, { bars: y < 2 });
      sides(h, w, d, [1.4, 4.2]);
    },
  },
  // #64: grey stucco over the garage, a bay window, brown shingle pent roofs, a gabled third floor.
  {
    ids: [165],
    s: [169, 179.8],
    off: 10.5,
    floor: 2.9,
    depth: 14,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      const grey = '#86837d';
      const shingle = '#70503c';
      body(h, x, [h.walk - 0.5, 2.75], [-d, 0], grey);
      // Orange door upstairs, windows beside it, the bay on the right.
      h.door(-w * 0.1, 0, 1, 2.15, '#c8823a');
      h.window(-w * 0.34, 1.45, 1.1, 1.3, { frame: '#2e2c2a' });
      h.ac(w * 0.04, 0.9);
      h.bay(w * 0.26, [0.35, 2.55], 3.1, 0.75, grey, [1.45], {
        frame: '#2e2c2a',
        h: 1.45,
      });
      h.pent([-w / 2 - 0.1, w / 2 + 0.1], 3.15, 0, 0.95, 0.45, shingle);
      // Third floor: set back to the right, the bay and its gable on the left.
      body(h, [-w * 0.32, x[1]], [2.75, 4.7], [-d, -0.9], grey);
      h.window(w * 0.14, 3.75, 1.8, 0.95, { z: -0.9, frame: '#2e2c2a' });
      h.window(w * 0.38, 3.75, 0.8, 0.95, { z: -0.9 });
      h.hip([-w * 0.05, x[1]], [-d, -0.9], 4.75, 1.1, shingle);
      h.bay(-w * 0.2, [2.75, 4.95], 2.9, 0.8, grey, [3.95], {
        z: -0.3,
        frame: '#e7e5de',
        h: 1.2,
      });
      h.frontGable(
        [-w * 0.2 - 1.55, -w * 0.2 + 1.55],
        [-4, 0.55],
        5,
        1.25,
        shingle,
        { key: 'render', color: grey },
        0.3,
      );
      // The side door under its own small red gable at the south end.
      h.door(w * 0.41, 0, 0.9, 2.15, '#a52f28');
      h.frontGable(
        [w * 0.41 - 0.8, w * 0.41 + 0.8],
        [-0.6, 0.7],
        2.45,
        0.75,
        '#8c3a30',
        { key: 'render', color: grey },
        0.15,
      );
      sides(h, w, d, [1.3]);
    },
  },
  // White siding with a bay window over a brick ground floor, gable to the street.
  {
    ids: [169],
    s: [181.2, 190.4],
    off: 10.9,
    floor: 2.3,
    depth: 13,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      body(h, x, [h.walk - 0.5, 2.6], [-d, 0], '#b26a55', 'paleBrick');
      body(h, x, [2.6, 5.6], [-d, 0], WHITE);
      h.siding(x, [2.6, 5.6], 0, WHITE);
      h.frontGable(x, [-d, 0], 5.65, 1.7, '#5a5b5e', {
        key: 'render',
        color: WHITE,
      });
      h.bay(-w * 0.08, [2.75, 5.1], 3.2, 0.75, WHITE, [4], { h: 1.4 });
      h.pent([-w * 0.08 - 1.8, -w * 0.08 + 1.8], 5.6, 0, 1, 0.45, '#8c3a30');
      h.window(0, 6.35, 0.7, 0.75);
      h.window(-w * 0.2, 1.35, 1.2, 1.3, { bars: true });
      h.door(w * 0.28, 0, 0.95, 2.1, '#7d2f28');
      h.box(
        'concrete',
        [w * 0.28 - 0.7, w * 0.28 + 0.7],
        [-0.16, 0],
        [0, 0.6],
        '#b9b4a9',
      );
      h.stair(w * 0.28, 1.2, [h.walk + 1, 0], 0.6, 1.2, {
        color: '#a9a59c',
        tread: '#c9c5bb',
        rail: '#d9d8d2',
      });
      sides(h, w, d, [1.3, 4]);
    },
  },
  // #72: two black glassed floors built out over the garage, the white house behind.
  {
    ids: [174],
    s: [192.3, 198.2],
    off: 9.2,
    floor: 2.75,
    depth: 16,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      const black = '#232427';
      body(h, x, [0, 5.1], [-3.2, 0], black);
      for (const [y, hh] of [
        [1.55, 1.75],
        [3.95, 1.35],
      ]) {
        const n = 5;
        for (let i = 0; i < n; i++)
          h.window(x[0] + (w * (i + 0.5)) / n, y, w / n - 0.14, hh, {
            frame: '#141517',
            sill: '#141517',
          });
      }
      h.flatRoof(x, [-3.2, 0], 5.1, black, 0.2);
      // The white siding house behind it.
      body(
        h,
        [x[0] - 0.2, x[1] + 0.2],
        [h.walk - 0.5, 6.2],
        [-d, -3.2],
        '#e2e1da',
      );
      h.siding([x[0] - 0.2, x[1] + 0.2], [0, 6.2], -3.2, '#e2e1da');
      h.flatRoof([x[0] - 0.2, x[1] + 0.2], [-d, -3.2], 6.2, '#cfccc3', 0.3);
      sides(h, w, d, [1.4, 4.4]);
    },
  },
  // The tall red brick house with a red awning over its gate.
  {
    ids: [179],
    s: [198.6, 204.4],
    off: 10.4,
    floor: 0,
    depth: 13,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      body(h, x, [-0.6, 9.6], [-d, 0], '#a35544', 'paleBrick');
      h.flatRoof(x, [-d, 0], 9.6, '#8d857a', 0.5);
      for (const y of [4.1, 6.3, 8.4])
        for (const u of [-0.28, 0.06, 0.34]) h.window(u * w, y, 1, 1.3);
      for (const u of [-0.02, 0.3])
        h.window(u * w, 1.5, 1.2, 1.2, { bars: true });
      h.door(-w * 0.32, 0, 1.3, 2.3, '#34302e');
      h.awning(-w * 0.3, 3.35, w * 0.36, '#b3302a', undefined, 0, 1.3, 0.75);
      for (const u of [-0.48, -0.12])
        h.box(
          'metal',
          [u * w - 0.04, u * w + 0.04],
          [0, 2.65],
          [1.24, 1.32],
          '#d6d4cc',
        );
      sides(h, w, d, [1.5, 4.1, 6.3, 8.4]);
    },
  },
  // The white gabled house far back behind the empty lot.
  {
    ids: [182],
    s: [216.3, 222.6],
    off: 22.6,
    floor: 3.3,
    depth: 15,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      body(h, x, [-2.5, 5.2], [-d, 0], WHITE);
      h.siding(x, [0, 5.2], 0, WHITE);
      h.frontGable(x, [-d, 0], 5.25, 1.5, '#66686b', {
        key: 'render',
        color: WHITE,
      });
      for (const u of [-0.22, 0.22]) h.window(u * w, 3.8, 0.85, 1.3);
      h.window(-0.2 * w, 1.35, 0.9, 1.3);
      h.door(0.22 * w, 0, 0.95, 2.1, '#8d8a83');
      h.pent(x, 2.85, 0, 1, 0.3, '#66686b');
      sides(h, w, d, [1.3, 3.8]);
    },
  },
  // #86: the red brick two-family house set back, garages under it, a long stair up each side.
  {
    ids: [187, 191],
    s: [225.4, 236],
    off: 19.6,
    floor: 0.05,
    depth: 18,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      body(h, x, [-0.6, 8.1], [-d, 0], '#a75441', 'paleBrick');
      h.flatRoof(x, [-d, 0], 8.1, '#d7d3c8', 0.45);
      for (const u of [-0.17, 0.17]) {
        h.box(
          'roller',
          [u * w - 1.35, u * w + 1.35],
          [0, 2.3],
          [0, 0.05],
          WHITE,
        );
        h.box(
          'paint',
          [u * w - 1.5, u * w + 1.5],
          [2.3, 2.46],
          [0, 0.09],
          '#d9d5ca',
        );
        for (const y of [4.2, 6.6]) h.window(u * w, y, 1.9, 1.15);
      }
      for (const k of [-1, 1]) {
        const u = k * (w / 2 - 0.85);
        h.door(u, 2.7, 0.95, 2.15, WHITE);
        h.window(u, 6.6, 0.8, 1.15);
        h.box(
          'concrete',
          [u - 0.75, u + 0.75],
          [2.52, 2.7],
          [0, 1.1],
          '#b9b4a9',
        );
        for (const s of [-0.72, 0.72])
          h.sideRail(u + s, 2.7, [0.05, 1.1], WHITE);
        h.box('paint', [u - 0.08, u + 0.08], [0, 2.52], [0.95, 1.1], WHITE);
        h.stair(u, 1.4, [h.walk, 2.7], 1.1, 8.4, {
          color: '#9d5543',
          tread: '#c6c1b6',
          rail: WHITE,
        });
      }
      sides(h, w, d, [4.2, 6.6]);
    },
  },
  // #96: brick two-family house with a grey porch roof over the ground floor.
  {
    ids: [207],
    s: [258.5, 270.5],
    off: 13.8,
    floor: 1,
    depth: 13,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      body(h, x, [h.walk - 0.5, 5.5], [-d, 0], '#96503e', 'paleBrick');
      h.hip(x, [-d, 0], 5.55, 0.7, '#3f4043', 0.45);
      h.window(-w * 0.14, 4.1, 2.6, 1.35);
      h.window(w * 0.3, 4.1, 1.4, 1.35);
      h.pent([x[0] - 0.2, x[1] + 0.2], 3.05, 0, 1.3, 0.6, '#77797c');
      h.window(w * 0.04, 1.35, 2.6, 1.3, { bars: true });
      h.window(w * 0.34, 1.35, 1.4, 1.3, { bars: true });
      for (const u of [-0.38, -0.24]) h.door(u * w, 0, 0.9, 2.1, '#cbc4ae');
      h.box(
        'concrete',
        [-w * 0.47, -w * 0.15],
        [-0.16, 0],
        [0, 0.8],
        '#b9b4a9',
      );
      h.stair(-w * 0.31, 1.6, [h.walk, 0], 0.8, 1.5, {
        color: '#96503e',
        tread: '#c4bfb4',
        rail: IRON,
      });
      sides(h, w, d, [1.3, 4]);
    },
  },
  // Brown brick, two storeys, flat roof.
  {
    ids: [219],
    s: [278.4, 285.4],
    off: 15.8,
    floor: 0.6,
    depth: 16,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      body(h, x, [h.walk - 0.5, 6.4], [-d, 0], '#8b604c', 'paleBrick');
      h.flatRoof(x, [-d, 0], 6.4, '#b9b0a0', 0.55);
      for (const u of [-0.2, 0.22]) {
        h.window(u * w, 4.3, 1.1, 1.3, { awning: ['#6d5a4a'] });
        h.window(u * w, 1.4, 1.1, 1.3, { bars: true });
      }
      sides(h, w, d, [1.4, 4.3]);
    },
  },
  // White siding with blue awnings.
  {
    ids: [224],
    s: [285.6, 292.2],
    off: 17,
    floor: 0.6,
    depth: 13,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      body(h, x, [h.walk - 0.5, 6.2], [-d, 0], WHITE);
      h.siding(x, [0, 6.2], 0, WHITE);
      h.flatRoof(x, [-d, 0], 6.2, '#d7d3c8', 0.4);
      for (const u of [-0.2, 0.22])
        h.window(u * w, 4.3, 1.1, 1.35, { awning: ['#3d5a8c'] });
      h.awning(0, 2.9, w - 0.3, '#3d5a8c', undefined, 0, 1.3, 0.45);
      h.window(-w * 0.2, 1.35, 1.3, 1.3);
      h.door(w * 0.22, 0, 0.95, 2.1, '#d9d6cc');
      h.stair(w * 0.22, 1.3, [h.walk, 0], 0.05, 1.2, {
        color: '#a9a59c',
        tread: '#c9c5bb',
        rail: IRON,
      });
      sides(h, w, d, [1.3, 4.2]);
    },
  },
  // Tan stucco: a one-storey front with a bay window, the upper floor behind it.
  {
    ids: [229],
    s: [292.6, 300.6],
    off: 15.6,
    floor: 0.6,
    depth: 17,
    build: (h, w, d) => {
      const x: [number, number] = [-w / 2, w / 2];
      const tanStucco = '#b7a07e';
      body(h, x, [h.walk - 0.5, 3.2], [-d, 0], tanStucco);
      h.flatRoof(x, [-d, 0], 3.2, '#8a7558', 0.25);
      body(h, x, [3.2, 6.6], [-d, -4.5], '#8b604c', 'paleBrick');
      h.flatRoof(x, [-d, -4.5], 6.6, '#8a7558', 0.4);
      for (const u of [-0.22, 0.2]) h.window(u * w, 4.9, 1.1, 1.3, { z: -4.5 });
      h.bay(-w * 0.18, [0.4, 2.7], 3, 0.65, tanStucco, [1.55], { h: 1.35 });
      h.door(w * 0.24, 0, 0.95, 2.1, '#5a3b2c');
      h.pent([w * 0.24 - 0.8, w * 0.24 + 0.8], 2.7, 0, 0.8, 0.25, '#6e4f3c');
      h.stair(w * 0.24, 1.3, [h.walk, 0], 0.05, 1.1, {
        color: '#a9a59c',
        tread: '#c9c5bb',
        rail: '#c9cbcc',
      });
      sides(h, w, d, [1.3]);
    },
  },
];
