import { shiftedRoute } from '../shared/real-map';
import type { MapInfo } from '../shared/types';
import { laneShift } from '../vodno/crossroad';
import { vodnoInfo } from '../vodno/info';
import data from './route.json';
import { vodno2Stages } from './stages';

/**
 * Light part of the Vodno 2 map (menus, stage select, URL defaults). ./map.ts spreads it into the full `MapDef`.
 * `route` = the stage route's control points (`python scripts/realmap/network.py scripts/realmap/vodno-2.json`).
 */
export const vodno2Info: MapInfo = {
  ...vodnoInfo,
  id: 'vodno_2',
  name: 'Vodno Hillclimb 2',
  stages: vodno2Stages,
  route: shiftedRoute(data.route, laneShift),
};
