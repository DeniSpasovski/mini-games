import type { StageDef } from '../shared/types';
import { jackieStages } from '../jackie/stages';

/**
 * The stage on the Jackie Westbound map (./map.ts): The Jackie's parkway driven the other way, on its westbound
 * carriageway, from Kew Gardens to East New York. Same climate as The Jackie.
 */
export const jackieWestboundStages: StageDef[] = [
  {
    id: 'jackie_westbound',
    name: 'The Jackie Westbound',
    year: 2026,
    temps: jackieStages[0].temps,
    tyre: 'tarmac',
    gearing: 'long',
    description:
      'The Jackie Robinson Parkway westbound: from the Kew Gardens interchange through the Queens Boulevard tunnel, past Forest Park and the cemeteries to East New York. 7.4 km of 1930s parkway on its other carriageway.',
    // start past the Grand Central ramp's merge (481 m), finish where The Jackie starts on the other side (its 175 m),
    // before the exit to Jamaica Ave
    timing: { start: 520, finishFromEnd: 273, splits: 4 },
  },
];
