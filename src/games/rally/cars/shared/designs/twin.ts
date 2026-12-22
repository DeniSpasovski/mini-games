import type { AtlasKit } from '../atlas-painter';
import type { CrewLivery, LiveryInfo } from '../livery';

/** Blue of the stripes (the maker's American racing colours: white with blue stripes). */
const BLUE = '#16357f';

export interface TwinStripes {
  /** Inner and outer edge of a stripe, |x| (m). */
  x: [number, number];
  /** Colour of the stripes. */
  color?: string;
}

/**
 * Two broad stripes from the nose over the bonnet, roof and boot to the tail. Straight in x, so the front, top and rear
 * charts meet without any fitting: a car only gives the stripes' width.
 */
export function twinStripes(
  ctx: CanvasRenderingContext2D,
  { Painter, B }: AtlasKit,
  { x: [x0, x1], color = BLUE }: TwinStripes,
): void {
  const P = new Painter(ctx);
  P.top(
    [
      [B.z[0], x0],
      [B.z[1], x0],
      [B.z[1], x1],
      [B.z[0], x1],
    ],
    color,
  );
  for (const end of ['front', 'rear'] as const)
    P.end(
      end,
      [
        [x0, B.y[0]],
        [x1, B.y[0]],
        [x1, B.y[1]],
        [x0, B.y[1]],
      ],
      color,
    );
}

export const twinCrew = (info: LiveryInfo): CrewLivery => ({
  main: info.base,
  second: BLUE,
  third: '#23252b',
  motif: 'stripes',
});
