import type { ScatterRule } from './types';

/**
 * The woodland floor within sight of the road: windfall limbs, root flares, old stumps and a few logs, so the floor under
 * the crowns has small things at several sizes instead of one flat sheet (the Rattler floor, `rattler/map.ts`). Scatter
 * rules for `MapDef.scatter`: append them at the END of the list (a rule's index seeds its placement, so a rule put in
 * the middle re-rolls every rule after it). Needs the map's `forest` model group (maps/index.ts).
 */
export function forestFloor(o: {
  /** Land cover classes of the woods. */
  woods: string[];
  /** Woods with big old trees: logs and root flares (coppice and plantations shed limbs and leave stumps only). */
  old?: string[];
  /** Nearest a stump stands to the road (m): as far off as the map's trunks. */
  trunkGap: number;
  /** Limbs per 100 m2 (default 6). */
  limbs?: number;
  /** Logs per 100 m2 (default 0.8; 0 = none). */
  logs?: number;
  /** Stumps per 100 m2 (default 0.5). */
  stumps?: number;
  /** Maps with a real canopy (`landcover.canopy`): only under the crowns (full from 50 %, none under 15 %). */
  underCrowns?: boolean;
}): ScatterRule[] {
  const old = o.old ?? [];
  const canopy = o.underCrowns ? { full: 0.5, min: 0.15 } : undefined;
  const rules: ScatterRule[] = [
    {
      asset: 'forest_branches',
      cover: o.woods,
      canopy,
      density: o.limbs ?? 6,
      detail: true,
      minRoadDist: 0.8,
      maxRoadDist: 22,
      scale: [0.7, 1.3],
      alignToGround: true,
      sink: 0.02,
    },
    {
      asset: 'forest_stump',
      cover: o.woods,
      canopy,
      density: o.stumps ?? 0.5,
      minRoadDist: o.trunkGap,
      maxRoadDist: 30,
      scale: [0.8, 1.3],
      sink: 0.05,
    },
  ];
  if (old.length)
    rules.push({
      asset: 'forest_roots',
      cover: old,
      canopy,
      density: 2.5,
      detail: true,
      minRoadDist: 1.2,
      maxRoadDist: 22,
      maxSlope: 0.5,
      scale: [0.8, 1.4],
      alignToGround: true,
      sink: 0.03,
    });
  if (old.length && (o.logs ?? 0.8) > 0)
    rules.push({
      asset: 'forest_log',
      cover: old,
      canopy,
      density: o.logs ?? 0.8,
      // (a solid log 3 m long: its ends stay as far off the road as the trunks)
      minRoadDist: 5,
      maxRoadDist: 30,
      maxSlope: 0.25,
      scale: [0.6, 1.1],
      span: 1.45,
      sink: 0.08,
    });
  return rules;
}
