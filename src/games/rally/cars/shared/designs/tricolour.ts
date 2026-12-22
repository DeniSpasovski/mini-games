import { rect, type AtlasKit, type Pt } from '../atlas-painter';
import type { CrewLivery, LiveryInfo } from '../livery';

/** Light blue, dark blue, red: the maker's touring-car stripes of the 1970s. */
const STRIPES = ['#3f9be0', '#1f2c6c', '#d4232b'];

/** Where the stripes sit on a car (model space, metres). */
export interface TricolourFit {
  /** Lower edge of the flank band and the height of one stripe. */
  y: number;
  h: number;
  /** Rear and front end of the flank band (z), from the tail corner to inside the front wheel arch. */
  z: [number, number];
  /** Width of one stripe of the band over the bonnet, roof and boot, and |x| of its inner edge. */
  w: number;
  x: number;
}

/**
 * Three-colour stripes on white: a level band along both flanks, and the same three over the bonnet, roof and boot on the
 * car's left. Level in y and straight in x, so a car only gives their place.
 */
export function tricolour(
  ctx: CanvasRenderingContext2D,
  { Painter, B, baseCoat }: AtlasKit,
  info: LiveryInfo,
  { y, h, z, w, x }: TricolourFit,
): void {
  baseCoat(ctx, info.base);
  const P = new Painter(ctx);
  STRIPES.forEach((c, i) => {
    const y1 = y + h * (3 - i);
    const cut = (at: number) => (at - y) * 0.6; // both ends lean forward
    P.side(
      [
        [z[1] + cut(y1 - h), y1 - h],
        [z[0] + cut(y1 - h), y1 - h],
        [z[0] + cut(y1), y1],
        [z[1] + cut(y1), y1],
      ],
      c,
    );
    const band: Pt = [x + w * i, x + w * (i + 1)];
    P.top(rect(B.z[1], band[0], B.z[0], band[1]), c, false);
    for (const end of ['front', 'rear'] as const)
      P.end(end, rect(band[0], B.y[0], band[1], B.y[1]), c, false);
  });
}

export const tricolourCrew = (info: LiveryInfo): CrewLivery => ({
  main: info.base,
  second: STRIPES[1],
  third: STRIPES[2],
  motif: 'stripes',
});
