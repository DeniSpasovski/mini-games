/**
 * A small picture drawn in node, for counting: every pixel keeps what is nearest there (a number given with each
 * triangle) and how far off it is. No shading, no textures.
 */
export class Screen {
  readonly depth: Float32Array;
  readonly id: Int32Array;
  private eye = [0, 0, 0];
  private right = [1, 0, 0];
  private up = [0, 1, 0];
  private ahead = [0, 0, 1];
  /** Pixels a metre wide at 1 m off. */
  focal = 1;
  private readonly clip = new Float64Array(12);

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.depth = new Float32Array(w * h);
    this.id = new Int32Array(w * h);
  }

  /** Empties it and looks from `eye` at `at`; `fov` = vertical, degrees. */
  look(eye: number[], at: number[], fov: number): void {
    this.depth.fill(Infinity);
    this.id.fill(-1);
    this.eye = eye;
    const d = at.map((v, i) => v - eye[i]);
    const l = Math.hypot(...d);
    const a = d.map((v) => v / l);
    const flat = Math.hypot(a[0], a[2]) || 1;
    this.ahead = a;
    this.right = [-a[2] / flat, 0, a[0] / flat];
    const r = this.right;
    this.up = [
      r[1] * a[2] - r[2] * a[1],
      r[2] * a[0] - r[0] * a[2],
      r[0] * a[1] - r[1] * a[0],
    ];
    this.focal = this.h / 2 / Math.tan((fov * Math.PI) / 360);
  }

  /** A point as [right, up, ahead] of the camera (m). */
  seen(x: number, y: number, z: number): [number, number, number] {
    const p = [x - this.eye[0], y - this.eye[1], z - this.eye[2]];
    const dot = (v: number[]) => p[0] * v[0] + p[1] * v[1] + p[2] * v[2];
    return [dot(this.right), dot(this.up), dot(this.ahead)];
  }

  /** The triangle at `i` of `t` (nine numbers, world metres). */
  triangle(t: ArrayLike<number>, i: number, id: number): void {
    const c = this.clip;
    const near = 0.3;
    let n = 0;
    const p: number[][] = [];
    for (let k = 0; k < 9; k += 3)
      p.push(this.seen(t[i + k], t[i + k + 1], t[i + k + 2]));
    // (cut at the near plane: up to four corners)
    for (let k = 0; k < 3; k++) {
      const a = p[k];
      const b = p[(k + 1) % 3];
      if (a[2] >= near) {
        c[n++] = a[0];
        c[n++] = a[1];
        c[n++] = a[2];
      }
      if (a[2] >= near !== b[2] >= near) {
        const f = (near - a[2]) / (b[2] - a[2]);
        c[n++] = a[0] + (b[0] - a[0]) * f;
        c[n++] = a[1] + (b[1] - a[1]) * f;
        c[n++] = near;
      }
    }
    for (let k = 0; k < n; k += 3) {
      const d = c[k + 2];
      c[k] = this.w / 2 + (c[k] * this.focal) / d;
      c[k + 1] = this.h / 2 - (c[k + 1] * this.focal) / d;
      c[k + 2] = 1 / d;
    }
    for (let k = 3; k + 5 < n; k += 3) this.fill(0, k, k + 3, id);
  }

  private fill(a: number, b: number, e: number, id: number): void {
    const c = this.clip;
    const [x0, y0, w0] = [c[a], c[a + 1], c[a + 2]];
    const [x1, y1, w1] = [c[b], c[b + 1], c[b + 2]];
    const [x2, y2, w2] = [c[e], c[e + 1], c[e + 2]];
    const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    if (Math.abs(area) < 1e-9) return;
    const left = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5));
    const right = Math.min(this.w - 1, Math.floor(Math.max(x0, x1, x2) - 0.5));
    const top = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5));
    const low = Math.min(this.h - 1, Math.floor(Math.max(y0, y1, y2) - 0.5));
    for (let y = top; y <= low; y++)
      for (let x = left; x <= right; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const u = ((px - x0) * (y2 - y0) - (py - y0) * (x2 - x0)) / area;
        const v = ((x1 - x0) * (py - y0) - (y1 - y0) * (px - x0)) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        this.put(x, y, 1 / (w0 + u * (w1 - w0) + v * (w2 - w0)), id);
      }
  }

  private put(x: number, y: number, d: number, id: number): void {
    const at = y * this.w + x;
    if (d >= this.depth[at]) return;
    this.depth[at] = d;
    this.id[at] = id;
  }

  /** A loose round thing (a tree's crown): an ellipse with one pixel in four left open. */
  crown(
    x: number,
    y: number,
    z: number,
    r: number,
    ry: number,
    id: number,
  ): void {
    const [u, v, d] = this.seen(x, y, z);
    if (d < r) return;
    const k = this.focal / d;
    const [cx, cy] = [this.w / 2 + u * k, this.h / 2 - v * k];
    const [rx, rv] = [r * k, ry * k];
    for (
      let j = Math.max(0, Math.floor(cy - rv));
      j <= Math.min(this.h - 1, cy + rv);
      j++
    )
      for (
        let i = Math.max(0, Math.floor(cx - rx));
        i <= Math.min(this.w - 1, cx + rx);
        i++
      )
        if (
          ((i + 0.5 - cx) / rx) ** 2 + ((j + 0.5 - cy) / rv) ** 2 <= 1 &&
          (i * 7 + j * 3) % 4
        )
          this.put(i, j, d, id);
  }
}
