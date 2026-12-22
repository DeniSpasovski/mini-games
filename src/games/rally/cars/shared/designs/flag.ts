import { rect, type AtlasKit, type Pt } from '../atlas-painter';
import type { CrewLivery, LiveryInfo } from '../livery';

/** Where the flag livery's shapes sit on a car (model space, metres). Measured per car; the shapes are drawn once below. */
export interface FlagFit {
  /** z of the white / blue line at height y: the sill under the door's middle up to the door's rear top corner. */
  split: (y: number) => number;
  /**
   * One checker grid wraps the sides, the top and the rear. Side columns k = 0..`cols`-1 run rearward from `z` in cells of
   * `cell`; the last reaches the tail. Each chart seam runs INSIDE one cell that both charts paint the same colour: the
   * side's last column = the rear's outer column, the side's crest row = the top chart's outer cell, and the top chart's
   * last column = the rear's top row.
   */
  tail: { z: number; cell: number; cols: number };
  /** Side column whose front edge is moved off the grid (a lamp corner), and its z. */
  edge?: { col: number; z: number };
  /**
   * Lower edges (y) of rows 0..7 on the side / rear charts. Row 7 is the CREST: on the side chart everything above it, on
   * the top chart the outer cell |x| >= `colsX[0]` (the quarter panel's crest). Rows 5 + 6 = the tail lamps' height, so no
   * sliver of another row shows above or below a lamp.
   */
  rows: number[];
  /** First checker column per row: solid blue in front of it, ending in a stepped cut-out on a white cell. */
  firstCol: number[];
  /** Last side column of the upper lamp row (default: the tail). */
  lampLast?: number;
  /** |x| lower edges of columns 0..2 on the rear chart and the top chart's rows 7 + j (outermost first). */
  colsX: number[];
  /** Rear chart: the crest row's corner cell reaches down to here, over the lamp's top seal. */
  crestSeal: number;
  /** Top chart: the blue on the roof rails reaches inward to this |x|. */
  roofX: number;
  /** A patch of the side charts that stays in the base colour (small parts that share the flank's texels). */
  bare?: Pt[];
  /** Outline of the bonnet's blue shape (z, |x|), solid in front of `flagZ`, 10 cm checkers behind it. */
  hood: { shape: Pt[]; flagZ: number };
}

const LAMP_ROWS = [5, 6];

/** The three blues and reds (`team`: the colours given). */
const colours = (info: LiveryInfo) =>
  info.design === 'team'
    ? { blue: info.accent, light: info.accent2, red: info.accent2 }
    : { blue: '#1f2c8c', light: '#3f9be0', red: '#d4232b' };

/**
 * White front, blue rear that breaks into a chequered flag round the tail, in the three colours by height: red on the
 * bumper, light blue at lamp height, dark blue between and above; a blue shape on each side of the bonnet.
 */
export function flag(
  ctx: CanvasRenderingContext2D,
  kit: AtlasKit,
  info: LiveryInfo,
  fit: FlagFit,
): void {
  const { Painter, B, topPx, baseCoat } = kit;
  const P = new Painter(ctx);
  const { blue, light, red } = colours(info);
  const { split, tail, rows, firstCol, colsX, roofX, hood } = fit;
  const crest = rows.length - 1;
  const last = tail.cols - 1;
  /** Checkerboard over (column, row): coloured, else the base. */
  const coloured = (m: number, n: number) => (m + n) % 2 === 0;
  const colEdge = (k: number) =>
    fit.edge?.col === k ? fit.edge.z : tail.z - k * tail.cell;
  /** z range of side column k (the last runs off the tail). */
  const colZ = (k: number): Pt => [
    colEdge(k),
    k === last ? B.z[0] : colEdge(k + 1),
  ];
  /** |x| range of rear / top column j (the outermost runs off the side). */
  const colX = (j: number): Pt => [j === 0 ? B.x[1] : colsX[j - 1], colsX[j]];
  /** y range of row r (the first from the chart bottom, the last to the top). */
  const rowY = (r: number): Pt => [
    r === 0 ? B.y[0] : rows[r],
    r === crest ? B.y[1] : rows[r + 1],
  ];
  const rowColour = (r: number) => (r <= 2 ? red : r === 5 ? light : blue);
  /** Side cell (k, r): solid blue in front of the row's first column, else the checkerboard. */
  const cellColour = (k: number, r: number) =>
    k < firstCol[r] ? blue : coloured(k, r) ? rowColour(r) : info.base;

  baseCoat(ctx, info.base);

  // --- sides: solid blue behind the split line, then the flag ---
  P.side(
    [
      [split(-0.1), -0.1],
      [split(1.5), 1.5],
      [B.z[0], 1.5],
      [B.z[0], -0.1],
    ],
    blue,
  );
  firstCol.forEach((k0, r) => {
    const end = r === LAMP_ROWS[1] ? (fit.lampLast ?? last) : last;
    for (let k = k0; k <= end; k++) {
      const [y0, y1] = rowY(r);
      const z1 = k === end ? B.z[0] : colZ(k)[1];
      P.side(rect(colZ(k)[0], y0, z1, y1), cellColour(k, r));
    }
  });

  if (fit.bare) P.side(fit.bare, info.base);

  // --- rear: the flag carries on round the corners (column j continues the sides' k), the base in the middle. At lamp
  // height only the corner column: further in, the lamps leave just slivers. The top row is the boot lid's rear face: the
  // same cells as the lid's last column on the top chart, so the squares fold over the lid's edge.
  for (let r = 0; r < rows.length; r++)
    for (let j = 0; j < (LAMP_ROWS.includes(r) ? 1 : colsX.length); j++) {
      if (!coloured(last + j, r)) continue;
      const [y0, y1] = rowY(r);
      const [x0, x1] = colX(j);
      const lo = r === crest && j === 0 ? fit.crestSeal : y0;
      P.end('rear', rect(x0, lo, x1, y1), rowColour(r));
    }

  // --- top: blue shoulders, roof rails and C pillars behind the split, then the flag's top rows ---
  const crestZ = colZ(firstCol[crest])[0];
  P.top(
    [
      [split(0.95), B.x[1]],
      [split(0.95), 0.76],
      [split(1.35), 0.6],
      [split(1.4), roofX],
      [crestZ, roofX],
      [crestZ, B.x[1]],
    ],
    blue,
  );
  for (let j = 0; j < colsX.length; j++) {
    const [x0, x1] = colX(j);
    for (let k = firstCol[crest]; k < tail.cols; k++) {
      const [z0, z1] = colZ(k);
      P.top(
        rect(z0, x0, z1, x1),
        j === 0
          ? cellColour(k, crest)
          : coloured(k, crest + j)
            ? blue
            : info.base,
      );
    }
  }

  // --- bonnet: solid in front of `flagZ`, checkers behind it, clipped to the outline ---
  for (const s of [1, -1]) {
    ctx.save();
    ctx.beginPath();
    hood.shape.forEach(([z, x], i) => {
      const [u, v] = topPx(z, s * x);
      if (i) ctx.lineTo(u, v);
      else ctx.moveTo(u, v);
    });
    ctx.closePath();
    ctx.clip();
    P.top(rect(B.z[1], s * 0.3, hood.flagZ, s * 0.95), blue, false);
    for (let k = 0; hood.flagZ - k * 0.1 > 0.7; k++)
      for (let j = 0; j < 7; j++) {
        if ((k + j) % 2) continue;
        const z0 = hood.flagZ - k * 0.1;
        const x0 = 0.9 - j * 0.1;
        P.top(rect(z0, s * x0, z0 - 0.1, s * (x0 - 0.1)), blue, false);
      }
    ctx.restore();
  }
}

export const flagCrew = (info: LiveryInfo): CrewLivery => {
  const { blue, light } = colours(info);
  return { main: info.base, second: blue, third: light, motif: 'checker' };
};
