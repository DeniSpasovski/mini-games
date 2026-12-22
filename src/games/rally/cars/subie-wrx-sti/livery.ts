import { atlasKit } from '../shared/atlas-painter';
import { swoosh, swooshCrew, type SwooshFit } from '../shared/designs/swoosh';
import type { CarAtlas } from '../shared/types';
import { fade, fadeCrew } from './fade';
import source from './model.source.json';

/**
 * Runtime paint for the Subaru WRX STI BODY (imported GLB, atlas layout in model.source.json): one flat colour, with the
 * yellow swoosh it shares with the 22B or its own fade (fade.ts) when picked. Glass, lamps, trim and the cockpit are separate parts (`gltf.parts` in
 * model.source.json), so nothing painted here can reach them.
 */
const A = source.atlas;
const kit = atlasKit(A);
const { K, baseCoat } = kit;

const SWOOSH: SwooshFit = { front: -0.52, top: 0.93, sx: 0.00142, sy: 0.0019 };

export const subieWrxStiLivery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint(ctx, info) {
    if (info.design === 'fade') return fade(ctx, kit);
    baseCoat(ctx, info.base);
    if (info.design === 'swoosh') swoosh(ctx, kit, SWOOSH);
  },
  crew: (info) => (info.design === 'fade' ? fadeCrew : swooshCrew(info)),
};
