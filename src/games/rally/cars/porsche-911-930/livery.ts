import { flatLivery } from '../shared/flat-livery';
import source from './model.source.json';

/**
 * Runtime paint for the Porsche 911 (930) BODY (imported GLB, atlas layout in model.source.json): one flat colour, no graphics. Glass,
 * lamps, trim and the cockpit are separate parts (`gltf.parts` in model.source.json), so nothing painted here can reach them.
 */
export const porscheLivery = flatLivery(source.atlas);
