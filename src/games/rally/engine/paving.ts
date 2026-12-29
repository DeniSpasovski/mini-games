/**
 * A map's own paving scans (`RoadDef.paving`), baked from ambientCG scans by scripts/asphalt/bake-ambientcg.py and
 * scripts/asphalt/bake.mjs: image tiles that stand for the drawn `asphalt_street`, `asphalt_parkway`, `sidewalk`,
 * `road_paint` and `crosswalk` textures (textures.ts `getTexture`), road surface tiles of its own (road-surface.ts) and
 * the atlas of road wear (world/v2/mesh-wear.ts, world/stage-wear.ts). Other maps keep the shared tiles.
 */
import deParkwayUrl from './paving/glasbach/parkway.webp';
import deStreetUrl from './paving/glasbach/street.webp';
import mkWearUrl from './paving/mk/wear.webp';
import crosswalkUrl from './paving/nyc/crosswalk.webp';
import paintUrl from './paving/nyc/paint.webp';
import parkwayUrl from './paving/nyc/parkway.webp';
import sidewalkUrl from './paving/nyc/sidewalk.webp';
import streetUrl from './paving/nyc/street.webp';
import wearUrl from './paving/nyc/wear.webp';

/** A city's streets (`nyc`), one of the Macedonian country roads, or a clean German state road (`glasbach`). */
export type PavingId = 'nyc' | 'vodno' | 'ajvatovci' | 'galichica' | 'glasbach';

/** File and its size in px (`imageTexture` needs it up front). */
export interface PavingImage {
  url: string;
  w: number;
  h: number;
}

const img = (url: string, w: number, h: number): PavingImage => ({ url, w, h });

const mkWear = { street_wear: img(mkWearUrl, 2048, 1536) };

const SETS: Record<PavingId, Partial<Record<string, PavingImage>>> = {
  nyc: {
    asphalt_street: img(streetUrl, 1024, 1024),
    asphalt_parkway: img(parkwayUrl, 1024, 1024),
    sidewalk: img(sidewalkUrl, 512, 512),
    road_paint: img(paintUrl, 64, 1024),
    crosswalk: img(crosswalkUrl, 512, 256),
    street_wear: img(wearUrl, 2048, 1536),
  },
  vodno: mkWear,
  ajvatovci: mkWear,
  galichica: mkWear,
  // (a race course kept in good repair: clean asphalt, only tar-sealed cracks and a few fills, `keptRoad`; the city
  // atlas's wide sealant beads read at speed, the country one's hairline cracks do not)
  glasbach: {
    street_wear: img(wearUrl, 2048, 1536),
    asphalt_street: img(deStreetUrl, 1024, 1024),
    asphalt_parkway: img(deParkwayUrl, 1024, 1024),
  },
};

/** Road surface tiles a set has of its own, in `asphalt/<set>/` (Vodno's are Vodno's alone already). */
const TILES: Partial<Record<PavingId, readonly string[]>> = {
  ajvatovci: ['road_tarmac', 'road_tarmac_kerbed', 'road_tarmac_junction'],
  galichica: ['road_tarmac', 'road_tarmac_junction'],
};

/** How worn each country set's roads are (1 = Vodno's, cracked all over). */
const COUNTRY_WEAR: Partial<Record<PavingId, number>> = {
  vodno: 1,
  ajvatovci: 0.45,
  galichica: 0.6,
  glasbach: 1,
};

/**
 * The road tiles whose side streets wear as the stage road does: a map's old asphalt, not a re-laid road's fresh one,
 * a motorway's or Vodno's smooth summit road.
 */
const WORN_TILES: Partial<Record<PavingId, readonly string[]>> = {
  vodno: ['road_tarmac_plain_kerbed'],
  ajvatovci: ['road_tarmac', 'road_tarmac_kerbed'],
  galichica: ['road_tarmac'],
};

/** A climb whose road cracks more the higher it goes: the cracks' multiple at `from` m along and from `to` m on. */
const CRACK_CLIMB: Partial<
  Record<PavingId, { from: number; to: number; cracks: [number, number] }>
> = { vodno: { from: 250, to: 1800, cracks: [0.8, 4.5] } };

let paving: PavingId | undefined;

/** `RoadDef.paving` of the map being built (set before its materials are made). */
export function setMapPaving(id: PavingId | undefined): void {
  paving = id;
}
/** The set chosen by `setMapPaving` (part of the network materials' cache key). */
export function mapPaving(): PavingId | undefined {
  return paving;
}
/** The file of road surface tile `id` in set `set`: its own (`<set>/<id>`) where it has one, else the shared one. */
export function pavingTile(id: string, set = paving): string {
  return set && TILES[set]?.includes(id) ? `${set}/${id}` : id;
}
/** How much country road wear the map has (0 = none: no set, or a city's). */
export function countryWear(): number {
  return (paving && COUNTRY_WEAR[paving]) || 0;
}
/** A road kept in good repair: sealed cracks and a few fills, nothing broken (world/stage-wear.ts `wearMix`). */
export function keptRoad(): boolean {
  return paving === 'glasbach';
}
/** Whether a side street laid in road tile `id` takes the map's country wear. */
export function wornTile(id: string): boolean {
  return !!paving && !!WORN_TILES[paving]?.includes(id);
}
/** How many times its usual cracks the stage road has `s` m along. */
export function crackClimb(s: number): number {
  const c = paving && CRACK_CLIMB[paving];
  if (!c) return 1;
  const f = Math.min(1, Math.max(0, (s - c.from) / (c.to - c.from)));
  return c.cracks[0] + (c.cracks[1] - c.cracks[0]) * f;
}
/** The map's own image for a texture id (or `street_wear`), if its set has one. */
export function pavingImage(id: string): PavingImage | undefined {
  return paving ? SETS[paving][id] : undefined;
}
