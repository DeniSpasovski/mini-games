import { BoxGeometry, type BufferGeometry, PlaneGeometry } from 'three';
import { merge, paint, planarUV } from '../../engine/geo';
import { getMaterial } from '../../engine/materials';
import type { AssetBuilder } from '../types';

/** Cells of the `mk_motorway_signs` texture: columns, rows. */
const CELLS = [2, 3];
/** A board, its lower edge over the ground (m); the speed limit disc's size and middle. */
const BOARD = [3.6, 2.4];
const BOARD_FOOT = 1.5;
const DISC = 0.9;
const DISC_Y = 2.3;

const box = (
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: string,
): BufferGeometry =>
  planarUV(paint(new BoxGeometry(w, h, d).translate(x, y, z), color), 1);

/**
 * Roadside signs of a North Macedonian motorway (`motorway_sign_mk`), the face toward +Z: variants 0-2 the exit board
 * (1000 m, 500 m, the arrow at its gore), 3-4 the board of a slip road onto the motorway, 5 the speed limit disc. An
 * aluminium board on two galvanised posts, the disc on one.
 */
export const motorwaySignMk: AssetBuilder = ({ variant, lod }) => {
  const v = variant % 6;
  const disc = v === 5;
  const [w, h] = disc ? [(DISC * 512) / 341 / 0.94, DISC / 0.94] : BOARD;
  const y = disc ? DISC_Y : BOARD_FOOT + h / 2;
  const face = new PlaneGeometry(w, h).translate(0, y, 0.03);
  const uv = face.getAttribute('uv');
  const [col, row] = [v % CELLS[0], Math.floor(v / CELLS[0])];
  for (let i = 0; i < uv.count; i++)
    uv.setXY(
      i,
      (col + uv.getX(i)) / CELLS[0],
      1 - (row + 1 - uv.getY(i)) / CELLS[1],
    );
  const metal: BufferGeometry[] = [];
  const top = y + h / 2 - 0.05;
  for (const x of disc ? [0] : [-w * 0.3, w * 0.3])
    metal.push(box(0.1, top + 0.5, 0.1, x, (top - 0.5) / 2, -0.08, '#9ea2a5'));
  if (!disc) {
    metal.push(box(w, h, 0.02, 0, y, 0.01, '#b9bcbe'));
    if (lod === 0)
      for (const f of [-0.3, 0.3])
        metal.push(box(w * 0.96, 0.08, 0.04, 0, y + f * h, -0.02, '#a9adb0'));
  } else metal.push(box(DISC * 0.68, DISC * 0.68, 0.02, 0, y, 0.01, '#b9bcbe'));
  return {
    parts: [
      { geometry: merge(metal), material: getMaterial('props') },
      {
        geometry: face.toNonIndexed(),
        material: getMaterial('mk_motorway_signs'),
      },
    ],
  };
};
