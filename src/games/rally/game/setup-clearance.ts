/**
 * Keeps the setup screen's kneeling mechanics out of the car: the car's side as seen from outside (the furthest |x| at
 * each height and place along it), and how far a figure has to stand back for none of it to be inside that. Cars differ
 * a lot (arches, mirrors, sills), so it is measured off the model itself.
 */
import { Vector3 } from 'three';

const CELL = 0.04;
/** The grid: heights 0..2 m, -3.5..3.5 m along the car, left and right. */
const ROWS = 50;
const COLS = 176;
const NOSE = 3.5;
const FURTHEST = 0.8;

export class SideProfile {
  private reach = new Float32Array(2 * ROWS * COLS);

  /** `lift`: also mark each point this much higher (the car up on its stands). */
  constructor(private lift = 0) {}

  /** A triangle of the car (world space, on its wheels). */
  add(a: Vector3, b: Vector3, c: Vector3): void {
    const edge = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
    const n = Math.max(1, Math.ceil(edge / CELL));
    for (let i = 0; i <= n; i++)
      for (let j = 0; i + j <= n; j++) {
        const u = i / n;
        const v = j / n;
        const w = 1 - u - v;
        this.mark(
          a.x * w + b.x * u + c.x * v,
          a.y * w + b.y * u + c.y * v,
          a.z * w + b.z * u + c.z * v,
        );
      }
  }

  private mark(x: number, y: number, z: number): void {
    const col = Math.floor((z + NOSE) / CELL);
    if (col < 0 || col >= COLS) return;
    const side = x < 0 ? 0 : 1;
    const top = Math.floor((y + this.lift) / CELL);
    for (let row = Math.floor(y / CELL); row <= top; row++) {
      if (row < 0 || row >= ROWS) continue;
      const k = (side * ROWS + row) * COLS + col;
      this.reach[k] = Math.max(this.reach[k], Math.abs(x));
    }
  }

  /**
   * How much further out (m, away from the car along x) a figure with these vertices has to stand so that none of them
   * is inside the car. `side`: +1 = on the car's +X side.
   */
  standOff(points: Iterable<Vector3>, side: number): number {
    let off = 0;
    for (const p of points) {
      const row = Math.floor(p.y / CELL);
      const col = Math.floor((p.z + NOSE) / CELL);
      if (row < 0 || row >= ROWS || col < 0 || col >= COLS) continue;
      const car = this.reach[((side < 0 ? 0 : 1) * ROWS + row) * COLS + col];
      if (car) off = Math.max(off, car - side * p.x);
    }
    return Math.min(off, FURTHEST);
  }
}
