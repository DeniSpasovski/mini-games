import type { MapInfo } from '../shared/types';
import { jackieInfo } from '../jackie/info';
import data from './route.json';
import { jackieWestboundStages } from './stages';

/**
 * Light part of the map (menus, stage select, URL defaults). The Jackie's world with the stage on the westbound
 * carriageway (./map.ts); `route` = that stage's control points (scripts/realmap/reverse_stage.py).
 */
export const jackieWestboundInfo: MapInfo = {
  ...jackieInfo,
  id: 'jackie_westbound',
  name: 'The Jackie Westbound',
  stages: jackieWestboundStages,
  route: data.route,
};
