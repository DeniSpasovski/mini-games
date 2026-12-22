import { atlasKit } from '../shared/atlas-painter';
import { plainCrew, type LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint for the Norma M20 FC BODY (our own model, atlas layout in model.source.json): red with yellow stripes
 * (`own`; any other paint is one flat colour). The stripes are cut in the mesh itself (scripts/car-model/norma-m20-fc/
 * body.py `accent`) and read one flat patch of the atlas (`atlas.flatParts`), so only that patch is painted here.
 * Floor, wing, cage and cockpit are separate parts.
 */
const A = source.atlas;
const { baseCoat, K, sidePx } = atlasKit(A);

export const NORMA_RED = '#a3080f';
const YELLOW = '#d98e00';
/** Half size (m) of the stripe colour's patch round `atlas.flatParts.bodyaccent` on each side chart. */
const PATCH = 0.1;

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  if (info.design === 'plain') return baseCoat(ctx, info.base);
  ctx.fillStyle = info.base;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (info.design !== 'own') return;
  const [, y, z] = A.flatParts.bodyaccent;
  ctx.fillStyle = YELLOW;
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

export const normaM20FcLivery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew: (info) =>
    info.design === 'own'
      ? { main: info.base, second: YELLOW, third: '#eeeeea', motif: 'stripes' }
      : plainCrew(info.base),
};
