/**
 * A map's own paving scans (`RoadDef.paving`): image tiles that stand for the drawn `asphalt_street`,
 * `asphalt_parkway`, `sidewalk`, `road_paint` and `crosswalk` textures (textures.ts `getTexture`), and the atlas of
 * street wear with its roughness (world/v2/mesh-wear.ts). Baked from ambientCG scans by scripts/asphalt/bake-ambientcg.py. Other maps
 * keep the drawn tiles.
 */
import crosswalkUrl from './paving/nyc/crosswalk.webp';
import paintUrl from './paving/nyc/paint.webp';
import parkwayUrl from './paving/nyc/parkway.webp';
import sidewalkUrl from './paving/nyc/sidewalk.webp';
import streetUrl from './paving/nyc/street.webp';
import wearUrl from './paving/nyc/wear.webp';
import wearRoughUrl from './paving/nyc/wear-rough.webp';

export type PavingId = 'nyc';

/** File and its size in px (`imageTexture` needs it up front). */
export interface PavingImage {
  url: string;
  w: number;
  h: number;
}

const img = (url: string, w: number, h: number): PavingImage => ({ url, w, h });

const SETS: Record<PavingId, Partial<Record<string, PavingImage>>> = {
  nyc: {
    asphalt_street: img(streetUrl, 1024, 1024),
    asphalt_parkway: img(parkwayUrl, 1024, 1024),
    sidewalk: img(sidewalkUrl, 512, 512),
    road_paint: img(paintUrl, 64, 1024),
    crosswalk: img(crosswalkUrl, 512, 256),
    street_wear: img(wearUrl, 2048, 1536),
    street_wear_rough: img(wearRoughUrl, 1024, 768),
  },
};

let paving: PavingId | undefined;

/** `RoadDef.paving` of the map being built (set before its materials are made). */
export function setMapPaving(id: PavingId | undefined): void {
  paving = id;
}
/** The set chosen by `setMapPaving` (part of the network materials' cache key). */
export function mapPaving(): PavingId | undefined {
  return paving;
}
/** The map's own image for a texture id (or `street_wear`), if its set has one. */
export function pavingImage(id: string): PavingImage | undefined {
  return paving ? SETS[paving][id] : undefined;
}
