import {
  BoxGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Matrix4,
  type BufferGeometry,
} from 'three';
import type { Frame } from '../../ajvatovci/start-row/build/kit';

/**
 * The village's spun-concrete power poles (the arm, the lamp and the wires on them: start-row's `powerPole`), and what
 * is tied to the one on the corner by the start: an old concrete stub, steel straps, torn notices.
 */

/** Height (m), radius at the foot and at the top. */
const HEIGHT = 9;
const TOP = 0.12;
/** Once round the pole in its texture (m). */
const ROUND = 1.2;
const CONCRETE = '#bab3a3';

export const poleFoot = (corner: boolean): number => (corner ? 0.22 : 0.18);
/** The old stub tied to the corner's pole: its width and height, its middle this far from the pole's (m). */
export const STUB = { side: 0.3, tall: 1.85, off: 0.38 };
const radiusAt = (foot: number, y: number) =>
  foot + (TOP - foot) * (y / HEIGHT);

/** Vertex shade up a piece `h` high from the ground: splashed with soil at its foot, sooty towards `top`. */
function weather(g: BufferGeometry, top: number): BufferGeometry {
  const pos = g.getAttribute('position');
  const shade: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const soil = Math.max(0, 1 - Math.max(0, y) / 0.7);
    const soot = 0.14 * Math.min(1, Math.max(0, y) / top);
    shade.push(
      1 - 0.34 * soil - soot,
      1 - 0.4 * soil - soot,
      1 - 0.5 * soil - soot,
    );
  }
  return g.setAttribute('color', new Float32BufferAttribute(shade, 3));
}

/** The shaft at x, z on ground `y`; `turn` (rad) shows each pole from another side. */
export function concreteShaft(
  f: Frame,
  x: number,
  y: number,
  z: number,
  foot: number,
  turn: number,
): void {
  const g = new CylinderGeometry(TOP, foot, HEIGHT, 14, 10).translate(
    0,
    HEIGHT / 2,
    0,
  );
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i) * ROUND, uv.getY(i) * HEIGHT + turn);
  f.add('castPole', weather(g, HEIGHT), CONCRETE, {
    matrix: new Matrix4().makeRotationY(turn).setPosition(x, y, z),
  });
}

/** What stands and hangs on the corner's pole; `yaw` turns its +X, where the stub stands, to the street. */
export function cornerPole(
  f: Frame,
  x: number,
  y: number,
  z: number,
  yaw: number,
): void {
  const matrix = new Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  const foot = poleFoot(true);
  // The stub of an older pole, square, a little out of plumb.
  const { side, tall, off } = STUB;
  const stub = new BoxGeometry(side, tall + 0.3, side, 1, 6, 1).translate(
    0,
    tall / 2 - 0.15,
    0,
  );
  const uv = stub.getAttribute('uv');
  const up = stub.getAttribute('normal');
  for (let i = 0; i < uv.count; i++)
    uv.setXY(
      i,
      uv.getX(i) * side + 0.4,
      uv.getY(i) * (Math.abs(up.getY(i)) > 0.5 ? side : tall),
    );
  f.add('castPole', weather(stub, tall * 3), '#cbc6b8', {
    matrix: matrix
      .clone()
      .multiply(new Matrix4().makeRotationZ(0.02).setPosition(off, 0, 0)),
  });
  // Straps: two round both, one more up the pole.
  for (const h of [0.42, 1.6]) {
    const r = radiusAt(foot, h) + 0.006;
    const half = side / 2 + 0.004;
    // (the stub leans to the pole by 2 cm a metre)
    const end = off - 0.02 * h + half;
    // From the pole's flanks in to the stub's, and across its far face.
    for (const s of [1, -1])
      f.box(
        'metal',
        [0, h, -0.004],
        [Math.hypot(end, r - half), h + 0.045, 0.004],
        '#6d747a',
        {
          matrix: matrix
            .clone()
            .multiply(
              new Matrix4()
                .makeRotationY(s * Math.atan2(r - half, end))
                .setPosition(0, 0, s * r),
            ),
        },
      );
    f.box(
      'metal',
      [end - 0.004, h, -half],
      [end + 0.004, h + 0.045, half],
      '#6d747a',
      { matrix },
    );
  }
  const band = (h: number, tallness: number, from: number, arc: number) => {
    const at = (v: number) => radiusAt(foot, v) + 0.008;
    return new CylinderGeometry(
      at(h + tallness),
      at(h),
      tallness,
      Math.max(4, Math.round(arc * 3)),
      1,
      true,
      from,
      arc,
    ).translate(0, h + tallness / 2, 0);
  };
  for (const h of [0.42, 1.6, 2.75])
    f.add('metal', band(h, 0.045, 0, Math.PI * 2), '#6d747a', { matrix });
  // Notices pasted one over another, bleached and torn.
  for (const [h, tall, from, arc, color] of [
    [1.02, 0.29, Math.PI - 0.8, 1.25, '#f2efe4'],
    [1.33, 0.2, Math.PI - 0.7, 1.05, '#e2dfd4'],
    [1.15, 0.29, -0.5, 1.2, '#e9e6da'],
  ] as const)
    f.add('castPole', band(h, tall, from, arc), color, { matrix });
}
