import type {
  MapDef,
  OverheadSignDef,
  PropPlacement,
  StageDef,
} from '../shared/types';
import type { NetworkData } from '../../world/v2/types';
import { Road } from '../../world/road';
import edits from './westbound.json';

/**
 * The Jackie driven the other way: the stage on the parkway's westbound carriageway, from Kew Gardens to East New York.
 * The same world; its network (network.json) with the stage moved onto the westbound edges and the eastbound line made
 * plain edges again (westbound.json: those edits, scripts/realmap/reverse_stage.py). The map's records per stretch of
 * its stage (m along, its carriageway or the other) move onto this stage's metres, found by projecting one line onto
 * the other, so every record serves both stages.
 */
export const WESTBOUND = 'jackie_westbound';

type Edits = {
  stage: NetworkData['stage'];
  dropEdges: string[];
  edges: NetworkData['edges'];
  dropNodes: number[];
  nodes: NetworkData['nodes'];
  tagSets: NetworkData['tagSets'];
  survey: Partial<NonNullable<NetworkData['survey']>>;
};
const E = edits as unknown as Edits;

/** The network with the stage on the westbound carriageway. */
function westNetwork(data: NetworkData): NetworkData {
  const dropE = new Set(E.dropEdges);
  const newE = new Map(E.edges.map((e) => [e.id, e]));
  const edges = data.edges
    .filter((e) => !dropE.has(e.id))
    .map((e) => {
      const n = newE.get(e.id);
      newE.delete(e.id);
      return n ?? e;
    });
  const dropN = new Set(E.dropNodes);
  const newN = new Map(E.nodes.map((n) => [n[0], n]));
  const nodes = data.nodes
    .filter((n) => !dropN.has(n[0]))
    .map((n) => {
      const m = newN.get(n[0]);
      newN.delete(n[0]);
      return m ?? n;
    });
  return {
    ...data,
    stage: E.stage,
    edges: [...edges, ...newE.values()],
    nodes: [...nodes, ...newN.values()],
    tagSets: [...data.tagSets, ...E.tagSets],
    survey: data.survey && { ...data.survey, ...E.survey },
  };
}

/** The westbound stage line (the map's road def with its points). */
export function westRoadDef(map: MapDef): MapDef['road'] {
  return {
    ...map.road,
    points: E.stage.cps.map(([x, z]) => [x, z] as [number, number]),
    runout: undefined,
  };
}

/**
 * The map's stage metres -> this stage's: each point of the map's stage line to the nearest point of this one (every
 * 10 m); past their ends on along the parkway, the other way.
 */
function metres(fwd: Road, west: Road): (m: number) => number {
  const table: [number, number][] = [];
  const ws = west.samples;
  for (let m = 0; m <= fwd.length; m += 10) {
    const p = fwd.at(m);
    let best = Infinity;
    let along = 0;
    for (const s of ws) {
      const d = (s.x - p.x) ** 2 + (s.z - p.z) ** 2;
      if (d < best) {
        best = d;
        along = s.dist;
      }
    }
    table.push([m, along]);
  }
  const end = table[table.length - 1][0];
  return (m) => {
    if (m <= 0) return table[0][1] - m;
    if (m >= end) return Math.max(0, table[table.length - 1][1] - (m - end));
    const i = Math.min(table.length - 2, Math.floor(m / 10));
    const [m0, r0] = table[i];
    const [m1, r1] = table[i + 1];
    return r0 + ((r1 - r0) * (m - m0)) / (m1 - m0 || 1);
  };
}

type Gantry = NonNullable<OverheadSignDef['signs']>[number];

/**
 * The map's gantries that are one truss over both carriageways in the westbound video: this carriageway's boards, by
 * the map's `along`.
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

/** Gantries over this carriageway the eastbound drive never passes under (westbound video), at this stage's metres. */
const WEST_ONLY: Gantry[] = [
  // video 6:45: exit 1 half a mile before its gore (~7 810 m), backs of the other carriageway's boards to the left
  {
    along: 6900,
    span: 'both',
    boards: [{ tab: 'EXIT 1', lines: ['Bushwick Ave'], small: '1/2 MILE' }],
  },
];

const made = new WeakMap<MapDef, MapDef>();

/** `MapDef.stageMap` of The Jackie: the map as the westbound stage sees it (other stages: the map itself). */
export function jackieStageMap(map: MapDef, stage: StageDef): MapDef {
  if (stage.id !== WESTBOUND) return map;
  let m = made.get(map);
  if (!m) made.set(map, (m = westbound(map)));
  return m;
}

function westbound(map: MapDef): MapDef {
  const fwd = map.network!;
  const fwdRoad = new Road(map.road, () => 0);
  const road = westRoadDef(map);
  const rev = metres(fwdRoad, new Road(road, () => 0));
  /** A stretch [from, to] of the map's stage on this one (the ends swap: it runs the other way). */
  const span = <T extends { from: number; to: number }>(r: T): T => ({
    ...r,
    from: rev(r.to),
    to: rev(r.from),
  });
  /** ... with its carriageway: the map's own is the other one here. */
  const sided = <
    T extends { from: number; to: number; carriageway?: 'stage' | 'opposite' },
  >(
    r: T,
  ): T => {
    const s = span(r);
    if (r.carriageway)
      s.carriageway = r.carriageway === 'stage' ? 'opposite' : 'stage';
    return s;
  };
  // the eastbound edges this stage is made of (gone from its network): the map's hand edits of them are in the edits
  const dropped = new Set(E.dropEdges);
  // ... and the edges the map's stage became here
  const oldStage = E.edges
    .map((e) => e.id)
    .filter((id) => id.startsWith('99000000'));
  // the map's props by its stage line keep their places in the world
  const worldProp = (p: PropPlacement): PropPlacement => {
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
  };
  const signs = (def: OverheadSignDef): OverheadSignDef => ({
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
  });
  return {
    ...map,
    stageMap: undefined,
    network: {
      ...fwd,
      data: westNetwork(fwd.data),
      // (the structure edits of the stage and of this stage's own edges are in the edits: reverse_stage.py)
      patches: fwd.patches?.filter(
        (p) =>
          !('edge' in p) ||
          typeof p.edge !== 'string' ||
          (p.edge !== 'stage' && !dropped.has(p.edge)),
      ),
      // (in the edits' widths: reverse_stage.py `surveyWidthsFrom`)
      surveyWidthsFrom: undefined,
      // (the eastbound carriageway past the eastbound stage's end keeps its own heights there too)
      corridorFrom: rev(fwdRoad.runoutFrom),
      // (the arches over the roads beneath: the map's stage is the edges that replaced it here, this stage's own edges
      // are `stage`)
      deckArches: fwd.deckArches?.map((a) => ({
        ...a,
        under: a.under.flatMap((id) =>
          id === 'stage' ? oldStage : dropped.has(id) ? ['stage'] : [id],
        ),
      })),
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
    road,
    // (the map's tree setbacks keep its own kerbs clear: measured from its stage road, not this one)
    treeSetback: undefined,
    realTrees: map.realTrees && {
      ...map.realTrees,
      crownClearHigh: map.realTrees.crownClearHigh?.map(span),
    },
    roadside: [
      // The tall twin-arm masts on the median barrier through Kew Gardens (the map's 7 340-7 800 m), from where the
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
      // Crowds at the start, the splits and the finish (behind the barriers; on the right at the finish lies the hatched
      // gore of The Jackie's entrance lane and that lane, open to traffic: the fans there stand on the grass past it)
      {
        asset: 'spectator',
        at: [490, 2000, 3500, 5000, 6500],
        side: 'both',
        offset: 3.6,
        count: 6,
        spread: 12,
        faceRoad: true,
      },
      {
        asset: 'spectator',
        at: [7880, 7900],
        side: 'left',
        offset: 3.6,
        count: 6,
        spread: 12,
        faceRoad: true,
      },
      {
        asset: 'spectator',
        at: [7875],
        side: 'right',
        offset: 12.5,
        count: 6,
        spread: 12,
        faceRoad: true,
      },
      {
        asset: 'spectator',
        at: [7895],
        side: 'right',
        offset: 15,
        count: 6,
        spread: 12,
        faceRoad: true,
      },
    ],
    props: map.props.map(worldProp),
    overheadSigns: map.overheadSigns && signs(map.overheadSigns),
  };
}
