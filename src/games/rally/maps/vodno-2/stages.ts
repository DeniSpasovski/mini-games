import type { StageDef } from '../shared/types';
import { vodnoStages } from '../vodno/stages';

/**
 * The stage on the Vodno 2 map (./map.ts): the same hillclimb as Vodno on the v2 road engine (test map). Same route
 * (4 474 m, the network's stage length), start, finish, closures, service park and climate as Vodno.
 */
export const vodno2Stages: StageDef[] = [
  {
    ...vodnoStages[0],
    id: 'vodno_2',
    name: 'Vodno Hillclimb 2',
  },
];
