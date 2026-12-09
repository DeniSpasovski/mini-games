import type { MapDef, OverheadSignDef, PropPlacement } from '../shared/types';
import type { NetworkData } from '../../world/v2/types';
import { Road } from '../../world/road';
import { jackieMap } from '../jackie/map';
import network from './network.json';
import stations from './stations.json';
import { jackieWestboundInfo as info } from './info';

/**
 * "The Jackie Westbound" - The Jackie's world (../jackie/map.ts: terrain, trees, buildings, streets, every structure)
 * with the stage on the parkway's westbound carriageway, driven from Kew Gardens to East New York. `network.json` is
 * The Jackie's graph with the stage moved (scripts/realmap/reverse_stage.py): the westbound edges are the stage road,
 * the eastbound one is plain edges again. The Jackie's records per stretch of its stage (m along, its carriageway or
 * the other) are moved here onto this stage's metres (`stations.json`), so the world stays the same.
 */

const table = stations.table as [number, number, number][];
const FWD_END = table[table.length - 1][0];

/** The Jackie's stage metres -> this stage's (past its ends: on along the parkway, the other way). */
export function rev(m: number): number {
  if (m <= 0) return table[0][1] - m;
  if (m >= FWD_END)
    return Math.max(0, table[table.length - 1][1] - (m - FWD_END));
  let lo = 0;
  let hi = table.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (table[mid][0] <= m) lo = mid;
    else hi = mid;
  }
  const [m0, r0] = table[lo];
  const [m1, r1] = table[hi];
  return r0 + ((r1 - r0) * (m - m0)) / (m1 - m0 || 1);
}

/** A stretch [from, to] of The Jackie's stage on this one (the ends swap: it runs the other way). */
function span<T extends { from: number; to: number }>(r: T): T {
  return { ...r, from: rev(r.to), to: rev(r.from) };
}
/** ... with its carriageway: The Jackie's own is the other one here. */
function sided<
  T extends { from: number; to: number; carriageway?: 'stage' | 'opposite' },
>(r: T): T {
  const s = span(r);
  if (r.carriageway)
    s.carriageway = r.carriageway === 'stage' ? 'opposite' : 'stage';
  return s;
}

const fwd = jackieMap.network!;
// The forward graph's edges this stage is made of (reverse_stage.py's chain: gone from network.json, and not added by a
// patch either)
const fwdIds = new Set((fwd.data as NetworkData).edges.map((e) => e.id));
const edgeIds = new Set(
  (network as unknown as NetworkData).edges.map((e) => e.id),
);
const stageEdge = (id: string): boolean =>
  id === 'stage' || (fwdIds.has(id) && !edgeIds.has(id));
// The Jackie's stage line: its props (signs by the road) keep their places in the world
const fwdRoad = new Road(jackieMap.road, () => 0);

function worldProp(p: PropPlacement): PropPlacement {
  if (p.along === undefined) return p;
  const s = fwdRoad.at(p.along);
  const lat = p.lateral ?? 0;
  const { along: _a, lateral: _l, ...rest } = p;
  return {
    ...rest,
    x: s.x + s.tz * lat,
    z: s.z - s.tx * lat,
    rotY: (p.rotY ?? 0) + (Math.atan2(s.tx, s.tz) * 180) / Math.PI,
  };
}

/**
 * The Jackie's gantries: one over both carriageways turns round (its other boards face this stage); one over its
 * carriageway only stands over the other one here and is left out for now (no gantry over the other carriageway alone).
 */
type Gantry = NonNullable<OverheadSignDef['signs']>[number];

/**
 * The Jackie's gantries that are one truss over both carriageways in the opposite-lane video: this carriageway's
 * boards, by The Jackie's `along`.
 */
const WEST_BOARDS: Record<number, Gantry['boards']> = {
  // video 5:43: exit 2 half a mile on, exit 3 leaving ahead (the 30 mph exit plate on the right)
  2231: [
    { tab: 'EXIT 2', lines: ['Cypress Ave', 'Vermont Pl'], small: '1/2 MILE' },
    { tab: 'EXIT 3', lines: ['Cypress Hills St'], arrow: 'upRight' },
  ],
  // video 4:47: exit 3 half a mile on, over the lanes leaving the cemetery bends
  3015: [{ tab: 'EXIT 3', lines: ['Cypress Hills St'], small: '1/2 MILE' }],
};

/** Gantries over this carriageway the forward drive never passes under (opposite-lane video). */
const WEST_ONLY: Gantry[] = [
  // video 6:45: exit 1 half a mile before its gore (~7 810 m), backs of the other carriageway's boards to the left
  {
    along: 6900,
    span: 'both',
    boards: [{ tab: 'EXIT 1', lines: ['Bushwick Ave'], small: '1/2 MILE' }],
  },
];

function signs(def: OverheadSignDef): OverheadSignDef {
  return {
    ...def,
    signs: [
      ...(def.signs ?? [])
        .filter((s) => s.span === 'both' || WEST_BOARDS[s.along])
        .map((s) =>
          s.span === 'both'
            ? {
                ...s,
                along: rev(s.along),
                boards: s.other ?? [],
                other: s.boards,
              }
            : {
                along: rev(s.along),
                span: 'both' as const,
                boards: WEST_BOARDS[s.along],
                other: s.boards,
              },
        ),
      ...WEST_ONLY,
    ],
  };
}

export const jackieWestboundMap: MapDef = {
  ...jackieMap,
  ...info,
  network: {
    ...fwd,
    data: network as unknown as NetworkData,
    // (the structure edits of the stage and of this stage's own edges are baked into network.json: reverse_stage.py)
    patches: fwd.patches?.filter(
      (p) => !('edge' in p) || typeof p.edge !== 'string' || !stageEdge(p.edge),
    ),
    // (baked into network.json's widths: reverse_stage.py `surveyWidthsFrom`)
    surveyWidthsFrom: undefined,
    wallStyles: fwd.wallStyles?.map(sided),
    medianFences: fwd.medianFences?.map(span),
    roadFences: fwd.roadFences?.map(span),
    solidLanes: fwd.solidLanes?.map(span),
    weatheredBarriers: fwd.weatheredBarriers?.map(span),
    laneBars: fwd.laneBars?.map(rev),
    pavement: fwd.pavement?.map(span),
    tunnels: fwd.tunnels?.map(span),
    openBeside: fwd.openBeside?.map(span),
  },
  road: {
    ...jackieMap.road,
    points: network.stage.cps.map(([x, z]) => [x, z] as [number, number]),
    runout: undefined,
  },
  // (The Jackie's tree setbacks keep its own kerbs clear: measured from its stage road, not this one)
  treeSetback: undefined,
  realTrees: jackieMap.realTrees && {
    ...jackieMap.realTrees,
    crownClearHigh: jackieMap.realTrees.crownClearHigh?.map(span),
  },
  roadside: [
    // Curve warning boards on the outside of the bends, start to finish
    ...[
      [400, 4550],
      [5800, network.stage.length - 250],
    ].map(([from, to]) => ({
      asset: 'chevron_sign_w18',
      from,
      to,
      every: 16,
      maxRadius: 130,
      side: 'outside' as const,
      offset: 1.5,
      offsetLeft: 0.45,
      faceRoad: true,
      towardDriver: 55,
    })),
    // The cemetery bends (opposite-lane video 4:38-5:36): a row of boards on every bend, the wide ones too
    {
      asset: 'chevron_sign_w18',
      from: 4550,
      to: 5800,
      every: 12,
      maxRadius: 330,
      side: 'outside',
      offset: 1.5,
      offsetLeft: 0.45,
      faceRoad: true,
      // (turned to the driver coming round the bend, as the video's boards are: face-on they show edge-on down the row)
      towardDriver: 55,
    },
    // The tall twin-arm masts on the median barrier through Kew Gardens (The Jackie's 7 340-7 800 m), from where the
    // Grand Central ramp has merged (its wide pavement before: a mast would stand in the lane)
    {
      asset: 'twin_lamp',
      every: 46,
      side: 'left',
      offset: 0.45,
      from: 620,
      to: rev(7340),
      faceRoad: true,
    },
    // Crowds at the start, the splits and the finish
    {
      asset: 'spectator',
      at: [490, 2000, 3500, 5000, 6500, 7880, 7900],
      side: 'both',
      offset: 3.6,
      count: 6,
      spread: 12,
      faceRoad: true,
    },
  ],
  props: jackieMap.props.map(worldProp),
  overheadSigns: jackieMap.overheadSigns && signs(jackieMap.overheadSigns),
};
