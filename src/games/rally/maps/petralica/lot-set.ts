import type { MatKey } from '../ajvatovci/start-row/build/materials';

/**
 * How Petralica's hand-built places (ginovci/, valley/, hamlets/, the brook) are put together (`Bucket.build`): one texture
 * array for all of them, 1.3 MB a texture on the graphics card. A material used there has to be in the list.
 */
export const LOT_SET: { own: readonly MatKey[]; indexed: true } = {
  own: [
    'render',
    'wall',
    'brick',
    'paleBrick',
    'drystone',
    'rubble',
    'limestone',
    'tiles',
    'sheet',
    'roller',
    'timber',
    'timberPost',
    'castPole',
    'aggregate',
    'sand',
    'gravel',
    'patchPavers',
  ],
  indexed: true,
};
