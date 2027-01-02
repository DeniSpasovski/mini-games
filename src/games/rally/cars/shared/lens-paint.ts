/**
 * Painted lamp lenses: what one section of a tail lamp looks like through its plastic. A deep colour, richest round the
 * bulb's bowl and dark towards the walls, and for the lights a hot spot that fades out, so no section reads as a flat tile.
 */
export interface LensTint {
  mid: string;
  edge: string;
}

export const RED_LENS: LensTint = { mid: '#a80a0c', edge: '#4a0303' };
export const AMBER_LENS: LensTint = { mid: '#f28e0c', edge: '#a54c04' };
export const CLEAR_LENS: LensTint = { mid: '#c9ced3', edge: '#6d737a' };

/** A soft oval filling the rectangle (canvas pixels): `stops` = [radius share, colour]. */
function oval(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  stops: [number, string][],
): void {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.translate(x + w / 2, y + h / 2);
  g.scale(w / 2, h / 2);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, Math.SQRT2);
  for (const [at, colour] of stops) grad.addColorStop(at, colour);
  g.fillStyle = grad;
  g.fillRect(-1, -1, 2, 2);
  g.restore();
}

/** Horizontal flutes every `pitch` px: a light ridge and a dark groove. */
function flutes(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  pitch: number,
  strength: number,
): void {
  for (let at = y; at < y + h; at += pitch) {
    g.fillStyle = `rgba(255, 255, 255, ${0.35 * strength})`;
    g.fillRect(x, at, w, pitch * 0.25);
    g.fillStyle = `rgba(0, 0, 0, ${strength})`;
    g.fillRect(x, at + pitch * 0.6, w, pitch * 0.3);
  }
}

/** One lens section as it looks unlit. `rim` px = its dark moulded edge (0: the edge is modelled). */
export function paintLens(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tint: LensTint,
  pitch: number,
  rim = 0,
): void {
  oval(g, x, y, w, h, [
    [0, tint.mid],
    [0.35, tint.mid],
    [1, tint.edge],
  ]);
  flutes(g, x, y, w, h, pitch, 0.17);
  if (!rim) return;
  g.lineWidth = rim;
  g.strokeStyle = 'rgba(0, 0, 0, 0.6)';
  g.strokeRect(x + rim / 2, y + rim / 2, w - rim, h - rim);
  g.lineWidth = rim / 3;
  g.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  g.strokeRect(x + rim * 1.15, y + rim * 1.15, w - rim * 2.3, h - rim * 2.3);
}

/** Its glow map with the bulb on (grey, times the emissive colour): a hot spot round the bulb, dim towards the walls. */
export function paintLensGlow(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  pitch: number,
): void {
  oval(g, x, y, w, h, [
    [0, '#ffffff'],
    [0.2, '#e4e4e4'],
    [0.6, '#8c8c8c'],
    [1, '#505050'],
  ]);
  flutes(g, x, y, w, h, pitch, 0.3);
}
