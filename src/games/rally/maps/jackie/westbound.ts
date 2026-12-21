import type { MapDef, PropPlacement, StageDef } from '../shared/types';
import type { NetworkData } from '../../world/v2/types';
import { newRoadQuery, Road } from '../../world/road';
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
  const westRoad = new Road(road, () => 0);
  const rev = metres(fwdRoad, westRoad);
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
      // (a deck look of an eastbound edge this stage is made of: on that stretch of this stage - the Kew flyover of the
      // Grand Central ramp it starts on)
      deckStyles: fwd.deckStyles?.flatMap((d) => {
        const e = fwd.data.edges.find(
          (x) => x.id.split('.')[0] === d.way && dropped.has(x.id),
        );
        if (!e) return [d];
        const at = (k: number) =>
          westRoad.query(e.pts[k], e.pts[k + 1], newRoadQuery()).along;
        const [a, b] = [at(0), at(e.pts.length - 2)].sort((p, q) => p - q);
        return [d, { ...d, way: 'stage', from: a, to: b }];
      }),
      wallStyles: fwd.wallStyles?.map(sided),
      medianFences: fwd.medianFences?.map(span),
      roadFences: fwd.roadFences?.map(span),
      solidLanes: fwd.solidLanes?.map(span),
      weatheredBarriers: fwd.weatheredBarriers?.map(span),
      laneBars: fwd.laneBars?.map(rev),
      pavement: fwd.pavement?.map(span),
      tunnels: fwd.tunnels?.map((r) => ({
        ...span(r),
        entryPlates: r.entryPlates?.map((e) => ({
          ...e,
          carriageway:
            e.carriageway === 'stage'
              ? ('opposite' as const)
              : ('stage' as const),
        })),
      })),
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
    // (and the map's masts on the median barrier, where the map's stage puts them: one row on the barrier both ways)
    props: [...map.props.map(worldProp), ...medianMasts(map, fwdRoad)],
  };
}

/**
 * The map's roadside rows on the median barrier (`twin_lamp` on the left), placed as the map's stage road places them
 * (scatter.ts: half width + offset out from its centre line, facing the road) as world props: the same masts on both
 * stages.
 */
function medianMasts(map: MapDef, fwdRoad: Road): PropPlacement[] {
  const out: PropPlacement[] = [];
  for (const r of map.roadside ?? []) {
    if (r.asset !== 'twin_lamp' || r.side !== 'left' || !r.every) continue;
    for (
      let a = r.from ?? r.every / 2;
      a <= (r.to ?? fwdRoad.length);
      a += r.every
    ) {
      const s = fwdRoad.at(a);
      const lat = s.halfWidth + r.offset;
      out.push({
        asset: r.asset,
        x: s.x + s.tz * lat,
        z: s.z - s.tx * lat,
        rotY: ((Math.atan2(s.tx, s.tz) - Math.PI / 2) * 180) / Math.PI,
      });
    }
  }
  return out;
}
