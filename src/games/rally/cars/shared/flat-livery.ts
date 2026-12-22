import { atlasKit, type AtlasLayout } from './atlas-painter';
import type { CarAtlas } from './types';

/** Runtime paint of a car that has no graphics: one flat body colour over a dark underside. */
export function flatLivery(A: AtlasLayout): CarAtlas {
  const { K, baseCoat } = atlasKit(A);
  return {
    width: Math.ceil(A.width * K),
    height: Math.ceil(A.height * K),
    layout: A,
    paint: (ctx, info) => baseCoat(ctx, info.base),
  };
}
