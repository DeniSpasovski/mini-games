import { routePoints, shiftedRoute } from '../shared/real-map';
import type { MapDef } from '../shared/types';
import type { NetworkData, NetworkPatch } from '../../world/v2/types';
import { laneShift } from '../vodno/crossroad';
import { vodnoMap } from '../vodno/map';
import { vodno2Info as info } from './info';
import network from './network.json';
import patches from './network-patches.json';
import survey from './spot-heights.json';

/**
 * "Vodno Hillclimb 2" - Vodno (../vodno/map.ts) on the v2 road engine (`src/games/rally/world/v2/`, test map): the
 * stage road and every street round it come from `network.json` (the OpenStreetMap graph, `python
 * scripts/realmap/network.py scripts/realmap/vodno-2.json`) + the `mk-vodno` template pack: the town's kerbed streets
 * with sidewalks and lamps at the start, lanes and forest tracks higher up, junctions, crown and banked bends. The
 * stage road keeps Vodno's checked line: `spot-heights.json` holds Vodno's own stage heights and widths (every 10 m),
 * the survey the network's profile follows. Terrain, land cover, woods, buildings, landmarks, rails, rock cuts and the
 * stage road's own tarmac, lines and patches (`stageRibbon`) are Vodno's.
 */
const {
  paths: _paths,
  cityStreets: _city,
  trackRibbons: _ribbons,
  ...vodno
} = vodnoMap;

/** The stage width per station (m along, m): Vodno's own. */
const widths = survey.widths as [number, number][];
const widthAt = (along: number) => {
  const i = Math.max(0, Math.min(widths.length - 1, Math.round(along / 10)));
  return widths[i][1];
};
const net = network as unknown as NetworkData;
/** The stage line: at the first crossroad it moves right with its widened side, as Vodno's (crossroad.ts `laneShift`). */
const cps = shiftedRoute(net.stage.cps, laneShift);

export const vodno2Map: MapDef = {
  ...vodno,
  ...info,
  network: {
    data: { ...net, stage: { ...net.stage, cps, widths } },
    // (hand edits by OSM id: the hairpin's one-way branches the references do not show)
    patches: patches as NetworkPatch[],
    pack: 'mk-vodno',
    // (the spots are Vodno's own checked road line: its cuts through the spurs run up to ~8 m under the 30 m
    // elevation data's smoothed land)
    spotTrust: 9,
    stageRibbon: true,
    // (the land carved for Vodno's stage road: its dug banks, rock cuts and tipped fills as they are)
    carvedLand: true,
    // (Vodno's rails, barrier rows and roadside rules open at the side roads' mouths)
    sideMouths: true,
    // the big hairpin's cut through the spur is Vodno's shale face (`road.rockCuts`, `trenchFills`), not a wall; the
    // closed side road's mouth and its road on past the sand piles are earth banks as there, as the lane beside the
    // finish
    banks: [
      { edge: 'stage', from: 1940, to: 2180 },
      ...['302741361.9', '302741361.0', '715926827.0', '362584627.3'].map(
        (edge) => ({
          edge,
          from: 0,
          to: 400,
        }),
      ),
    ],
  },
  // The stage road: the route's control points; its height line (Vodno's own, the climb rule as there: the carve's
  // line), crown and banking come from the network.
  road: {
    ...vodnoMap.road,
    points: routePoints(cps, widthAt),
  },
};
