import { atlasKit } from '../shared/atlas-painter';
import { plainCrew, type LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint for the Norma M20 FC BODY (our own model, atlas layout in model.source.json): red with yellow stripes
 * edged in black, and a black ridge behind the air scoop (`own`; any other paint is one flat colour). Stripes, edging
 * and ridge are cut in the mesh itself (scripts/car-model/norma-m20-fc/body.py) and read one flat patch of the atlas
 * each (`atlas.flatParts`), so only those patches are painted here.
 * Floor, wing, cage and cockpit are separate parts.
 */
const A = source.atlas;
const { baseCoat, K, sidePx } = atlasKit(A);

export const NORMA_RED = '#9c070b';
const YELLOW = '#d98e00';
const EDGING = '#0d0d0f';
/** Half size (m) of a patch round its `atlas.flatParts` point on each side chart. */
const PATCH = 0.1;

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  if (info.design === 'plain') return baseCoat(ctx, info.base);
  ctx.fillStyle = info.base;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (info.design !== 'own') return;
  const patches = [
    [A.flatParts.bodyaccent, YELLOW],
    [A.flatParts.bodyline, EDGING],
  ] as const;
  for (const [[, y, z], colour] of patches) {
    ctx.fillStyle = colour;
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
