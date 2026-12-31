import { LAWN, type Street } from './street';

/**
 * What stands along the sidewalk, south to north (`s` = m along the service road): each lot's own wall, fence, gate,
 * stair or garage, in place of one long parkway wall.
 */
export function buildFronts(t: Street): void {
  const IRON = '#232527';

  // The ground under it all, from the sidewalk back past the cut in the drawn land.
  t.strip('lawn', 18, 309, [-0.2, -0.06], [4.8, null], LAWN, 'up');

  // #16 and its twin: lawns at the sidewalk with a low concrete edge, the driveway beside them.
  t.block('concrete', [18.5, 43], [0, 0.18], [-0.3, 0.2], '#b8b4aa');
  t.strip('lawn', 18.5, 43, [0.18, 0.12], [1.9, null], LAWN, 'up');
  t.drive(43, 46.4, { run: 7, toY: null, color: '#77777a' });
  const lamp = t.at(30, t.at(30).face + 0.7);
  t.w.box(
    'metal',
    [lamp.x - 0.04, lamp.e, lamp.z - 0.04],
    [lamp.x + 0.04, lamp.e + 2.3, lamp.z + 0.04],
    IRON,
  );
  t.w.box(
    'paint',
    [lamp.x - 0.14, lamp.e + 2.3, lamp.z - 0.14],
    [lamp.x + 0.14, lamp.e + 2.65, lamp.z + 0.14],
    '#e9e4cf',
  );
  t.w.box(
    'metal',
    [lamp.x - 0.18, lamp.e + 2.65, lamp.z - 0.18],
    [lamp.x + 0.18, lamp.e + 2.72, lamp.z + 0.18],
    IRON,
  );

  // The brick garage's apron and its pier.
  t.drive(46.4, 54, { run: 2.2, toY: null, color: '#77777a' });
  t.pier(54.3, { h: 1.9, color: '#a85b47', cap: '#c9c5bb' });

  // #20: the white wall with its brick cap, ivy over it, lawn and pines above.
  t.wall(54.6, 80, {
    h: 1.25,
    color: '#e4e2db',
    cap: '#a85b47',
    capKey: 'paleBrick',
  });
  t.hedge(59, 68.5, [-0.16, 0.3], [0.4, 1.42], '#4a6a34');
  t.hedge(68.5, 71.5, [-0.12, 0.2], [0.95, 1.42], '#4f6e36');
  t.fence(80, 84, { base: 0, h: 1.2, color: IRON });

  // North of Crosby Avenue: a brown board fence on a block base.
  t.boards(89, 137, { base: 0.55, h: 1.5, color: '#7a5238' });

  // #54: grey wall with an iron fence on it, a brick stair up at its south end.
  t.stairs(137.2, 138.8, {
    rise: 2.3,
    run: 3,
    color: '#9b5a46',
    rail: '#d9d8d2',
  });
  t.wall(138.8, 146, { h: 1.05, color: '#b7b4ac', cap: '#c9c5bb' });
  t.fence(138.8, 146, { base: 1.15, h: 1, color: '#c4c6c6', off: 0.15 });
  // The driveway between #54 and #58, with its iron gate.
  t.drive(146, 153.6, { run: 6.5, toY: 2.4, color: '#8a8a8c' });
  t.fence(146.2, 153.4, { base: 0.02, h: 1.75, color: IRON, off: 0.5 });

  // #58: cream wall, brown cap, grey iron fence; the white stair.
  t.wall(153.6, 160.4, { h: 1.15, color: '#d8cdb4', cap: '#6f523c' });
  t.stairs(160.4, 162, {
    rise: 1.7,
    run: 3,
    color: '#dcd8cc',
    tread: '#f0ede4',
    rail: '#e9e7e0',
  });
  t.wall(162, 163.4, { h: 1.15, color: '#d8cdb4', cap: '#6f523c' });
  t.fence(153.6, 160.4, { base: 1.25, h: 0.95, color: '#8d9092', off: 0.15 });

  // The balconied house: its brown garage door at the sidewalk, white steps beside it.
  t.pier(163.4, { h: 2.3, key: 'render', color: '#d8cdb4', cap: '#c9c5bb' });
  t.garage(163.6, 166.5, { h: 2.2, color: '#6e4a36', frame: '#d8cdb4' });
  t.block('render', [163.6, 166.5], [-0.02, 0.35], [2.33, 2.5], '#d8cdb4');
  t.block('concrete', [163.4, 166.7], [-0.08, 2.4], [2.45, 2.56], '#b9b5ab');
  t.fence(163.5, 166.6, { base: 2.56, h: 0.9, color: '#e9e7e0', off: 0.05 });
  t.stairs(166.7, 168, {
    rise: 2.1,
    run: 3,
    color: '#dcd8cc',
    tread: '#f0ede4',
    rail: '#e9e7e0',
  });

  // #64: the stair climbing from the south to the terrace over the garage with orange barn doors, the iron door and
  // the grey stucco round them.
  const stucco = '#8b8882';
  const steps = 16;
  const run = 4.4 / steps;
  for (let i = 0; i < steps; i++) {
    const a = 168 + run * i;
    const y = (2.9 * (i + 1)) / steps;
    t.block(
      'render',
      [a, a + run + 0.02],
      [-1.05, 0],
      [-0.3, y - 0.05],
      stucco,
    );
    t.block(
      'paint',
      [a, a + run + 0.02],
      [-1.08, 0.02],
      [y - 0.05, y],
      '#bdb9b0',
    );
    t.block('metal', [a + 0.1, a + 0.13], [-1.02, -0.99], [y, y + 0.95], IRON);
    t.block(
      'metal',
      [a, a + run + 0.02],
      [-1.03, -0.98],
      [y + 0.92, y + 0.98],
      IRON,
    );
  }
  t.pier(167.8, { h: 1.1, key: 'render', color: stucco, cap: '#c4c0b6' });
  t.wall(168, 172.5, { h: 2.9, color: stucco, yard: 'none' });
  t.garage(172.5, 176.1, {
    h: 2.45,
    color: '#d0903f',
    frame: '#6c6964',
    cross: '#2a2725',
  });
  t.block('render', [172.5, 176.1], [-0.02, 0.35], [2.55, 2.9], stucco);
  t.wall(176.1, 179, { h: 2.9, color: stucco, yard: 'none' });
  t.block('paint', [177, 178.6], [-0.05, 0], [0, 2.15], '#5d5a55');
  t.block('metal', [177.15, 178.45], [-0.08, -0.05], [0.05, 2], '#1c1d1f');
  t.block('concrete', [172.2, 179.2], [-0.1, 2.6], [2.78, 2.92], '#a5a199');
  t.block('shingles', [172.2, 176.4], [-0.65, -0.1], [2.62, 2.74], '#8a6148');
  t.fence(172.4, 179, { base: 2.92, h: 0.95, color: IRON, off: 0.05 });

  // North of it: a rubble stone wall with a tall fence, steps, then a concrete wall with a grass terrace.
  t.wall(179, 183.2, {
    h: 1.45,
    key: 'rubble',
    color: '#b9bec4',
    cap: '#aca89f',
  });
  t.fence(179, 183.2, { base: 1.55, h: 1.2, color: IRON, off: 0.15 });
  t.stairs(183.2, 184.6, { rise: 1.8, run: 2.6, color: '#a9a69e', rail: IRON });
  t.wall(184.6, 193.8, { h: 1.25, color: '#b1aea6', cap: '#c3c0b8' });

  // #72: the black roll-up garage under the glassed floors.
  t.garage(193.8, 198.3, { h: 2.55, color: '#1f2022', frame: '#2b2c2e' });
  t.block('render', [193.6, 198.5], [-0.05, 0.35], [2.69, 2.85], '#b9b5ab');
  t.block('paint', [194.5, 197.6], [-0.35, 0], [2.35, 2.75], '#c4c2ba');

  // The brick house: a low wall and a tall iron gate fence in front.
  t.block('concrete', [198.5, 204.4], [0, 0.3], [-0.3, 0.45], '#b9b5ab');
  t.fence(198.6, 204.3, { base: 0.45, h: 1.65, color: IRON, off: 0.15 });

  // #74, the empty lot: a grey-blue wall with the grass rising behind it.
  t.wall(204.4, 224.6, { h: 1.55, color: '#8e959c', cap: '#b5b8b9' });

  // #86: the driveway at street level behind white sunburst gates, walls at both sides.
  t.pier(224.9, { h: 1.6, key: 'render', color: '#9b9da0', cap: '#c9c5bb' });
  t.pier(237.6, { h: 1.6, key: 'render', color: '#9b9da0', cap: '#c9c5bb' });
  t.drive(225.2, 237.3, { run: 11, toY: null, color: '#98968f' });
  for (const [a, b] of [
    [226.8, 229.2],
    [229.4, 233],
    [233.2, 235.6],
  ] as [number, number][]) {
    t.fence(a, b, {
      base: 0.05,
      h: 1.35,
      color: '#e8e8e4',
      off: 0.1,
      pitch: 0.17,
    });
    for (let i = 0; i <= 8; i++) {
      const s = a + ((b - a) * i) / 8;
      t.block(
        'paint',
        [s - 0.02, s + 0.02],
        [0.08, 0.12],
        [1.35, 1.45 + 0.3 * Math.sin((Math.PI * i) / 8)],
        '#e8e8e4',
      );
    }
  }

  // Past it: a white fence with evergreens, then the tagged brick garage.
  t.wall(237.8, 244.4, { h: 0.85, color: '#b3aa98', cap: '#c9c5bb' });
  t.fence(237.8, 244.4, { base: 0.95, h: 0.8, color: '#e2e2de', off: 0.15 });
  t.wall(244.4, 251.6, {
    h: 2.85,
    key: 'paleBrick',
    color: '#9c5543',
    cap: '#8a8780',
    yard: 'none',
  });
  t.block('roller', [245.6, 250.4], [-0.05, 0], [0.02, 2.25], '#c9c6bd');
  // (spray paint on the door: round bubble letters, pale with a dark outline, and a tag under them)
  for (let k = 0; k < 4; k++) {
    const u = 246.5 + k * 1;
    const y = 1.15 + (k % 2) * 0.12;
    const ring = Array.from({ length: 15 }, (_, i): [number, number] => {
      const a = (i / 14) * Math.PI * 2;
      const lump = 1 + 0.16 * Math.sin(a * 3 + k * 2);
      return [u + Math.cos(a) * 0.42 * lump, y + Math.sin(a) * 0.55 * lump];
    });
    t.stroke(ring, 0.36, 0.062 + k * 0.001, '#26252c');
    t.stroke(ring, 0.17, 0.068 + k * 0.001, '#a9a7ad');
    t.stroke(
      [
        [u - 0.2, y - 0.1],
        [u + 0.05, y + 0.18],
        [u + 0.2, y - 0.2],
      ],
      0.09,
      0.075,
      '#26252c',
    );
  }
  t.stroke(
    [
      [246, 0.35],
      [247.1, 0.5],
      [247.9, 0.28],
      [249, 0.46],
      [250.2, 0.3],
    ],
    0.07,
    0.07,
    '#3b3842',
  );

  // North of the garage: a wall with a dark iron fence, the evergreens behind it.
  t.wall(251.6, 256.4, { h: 0.95, color: '#aba28f', cap: '#c9c5bb' });
  t.fence(251.6, 256.4, { base: 1.05, h: 0.9, color: IRON, off: 0.15 });

  // #96: brick boundary wall with white pyramid caps, iron fence and clipped hedge; the red gate fence north of it.
  for (const [a, b] of [
    [256.4, 264.6],
    [266.4, 270.6],
  ] as [number, number][]) {
    t.block('paleBrick', [a, b], [0, 0.3], [-0.3, 0.9], '#a4624e');
    t.fence(a, b, { base: 0.9, h: 0.6, color: IRON, off: 0.15 });
    for (const s of [a, (a + b) / 2, b - 0.01])
      t.pier(s, { h: 1.25, color: '#a4624e', cap: '#e6e4dd' });
  }
  t.hedge(257.5, 264.4, [0.5, 1.15], [0, 1.75], '#577a36');
  t.block('paleBrick', [270.8, 276.4], [0, 0.3], [-0.3, 0.55], '#8d4a3a');
  t.fence(270.8, 276.4, { base: 0.55, h: 1.35, color: '#7c2a22', off: 0.15 });
  for (const s of [270.8, 273.6, 276.4])
    t.pier(s, { h: 1.95, color: '#8d4a3a', cap: '#b9b5ab' });

  // #110 and its neighbours: a low buff brick wall with a silver railing between pillars.
  t.block('paleBrick', [278.4, 300.6], [0, 0.3], [-0.3, 0.6], '#c0a184');
  for (let s = 278.4; s <= 300.7; s += 3.7)
    t.pier(s, { h: 1.45, color: '#c0a184', cap: '#d9d5c9' });
  t.fence(278.4, 300.6, {
    base: 0.6,
    h: 0.75,
    color: '#c9ccce',
    off: 0.15,
    pitch: 0.2,
  });
  // The open driveway at the end; the green screen and the white fence run back along its north side.
  t.drive(300.6, 303, { run: 10, toY: null, color: '#b9b5ad' });
  t.hedge(303, 303.3, [0.15, 4.5], [0, 1.9], '#587a2c', true);
  t.block('paint', [303.1, 303.18], [4.5, 10], [0, 1.65], '#ecebe6');
}
