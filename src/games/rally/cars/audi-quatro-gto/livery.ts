import { atlasKit } from '../shared/atlas-painter';
import { plainCrew, type LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint for the Audi Quattro GTO BODY (our own model, atlas layout in model.source.json): white with red, grey
 * and charcoal bands (`own`), or the RS6's white and yellow with black, grey and red bars (`bars`). The borders of both are
 * cut in the mesh itself (scripts/car-model/audi-quatro-gto/body.py `paint_ops`, `bars_ops`): each part of the body is one
 * colour in either livery ('bodyred-yellow' = red in the first, yellow in the second) and reads one flat patch of the
 * atlas (`atlas.flatParts`), so only those patches are painted here. No sponsor lettering. Glass, lamps, wheels and
 * cockpit are separate parts.
 */
const A = source.atlas;
const { baseCoat, K, sidePx } = atlasKit(A);

export const GTO_WHITE = '#e8e6e1';
const RED = '#b8110a';
const CHARCOAL = '#25252a';
const YELLOW = '#f2bd0a';
/** Colours of the parts in each livery; not listed = the base colour. */
const OWN: Record<string, string> = {
  bodyred: RED,
  bodygrey: '#8d898b',
  bodychar: CHARCOAL,
};
const BARS: Record<string, string> = {
  yellow: YELLOW,
  black: '#26272a',
  grey: '#8a8178',
  red: RED,
};
/** Inside of the head-lamp boxes, behind the clear covers. */
const LAMP_BOX = '#b9b5ad';
/** Half size (m) of each colour's patch round its `flatParts` point on the side charts. */
const PATCH = 0.09;

const partColor = (part: string, info: LiveryInfo): string => {
  if (part === 'bodylamp') return LAMP_BOX;
  const [own, bar] = part.split('-');
  const color =
    info.design === 'own'
      ? OWN[own]
      : info.design === 'bars'
        ? BARS[bar]
        : undefined;
  return color ?? info.base;
};

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  if (info.design === 'plain') baseCoat(ctx, info.base);
  else {
    ctx.fillStyle = info.base;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  for (const [part, [, y, z]] of Object.entries(A.flatParts)) {
    ctx.fillStyle = partColor(part, info);
    for (const side of ['left', 'right'] as const) {
      const [x0, y0] = sidePx(side, z + PATCH, y + PATCH);
      const [x1, y1] = sidePx(side, z - PATCH, y - PATCH);
      ctx.fillRect(
        Math.min(x0, x1),
        Math.min(y0, y1),
        Math.abs(x1 - x0),
        Math.abs(y1 - y0),
      );
    }
  }
}

export const audiQuatroGtoLivery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew: (info) => {
    if (info.design === 'bars')
      return {
        main: info.base,
        second: YELLOW,
        third: BARS.black,
        motif: 'slant',
        suit: 'blocks-band',
      };
    return info.design === 'own'
      ? { main: info.base, second: RED, third: CHARCOAL, motif: 'stripes' }
      : plainCrew(info.base);
  },
};
