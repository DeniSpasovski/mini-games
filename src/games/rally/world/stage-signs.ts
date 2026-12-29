import { type MapDef, roadSurfaceAt } from '../maps/shared/types';
import type { StaticCollider } from '../physics/types';
import type { TerrainSampler } from './heightfield';
import type { ScatterInstance } from './scatter';
import type { Road, RoadSample } from './road';
import { kerbedIslandLift } from './v2/kerbed-island';

/**
 * Stage furniture of every map, derived from `StageDef` (no per-map props needed): the start and
 * finish gantries and a pair of split boards beside the
 * road at every split (the sector markings of a real stage). Pure (no three.js scene) so the world
 * tests can run it; stage-sign-mesh.ts draws it.
 */

export interface StageLayoutLike {
  start: number;
  finish: number;
  splits: number[];
}

export interface GantryPlan {
  kind: 'start' | 'finish';
  along: number;
  /** Lateral distance of each pillar centre from the road centre line (m). */
  half: number;
  /** How far the ground at the left / right pillar is below the road centre (m, + = lower). */
  drop: [left: number, right: number];
  /** Guy-line anchors (sandbag stacks): two per pillar, outside it, ahead of and behind the arch. */
  guys: RoadPoint[];
  /** The blower's power cable on the ground, from the generator to the blower at the pillar on `powerSide`. */
  cable: RoadPoint[];
  /** +1 = the left pillar has the blower and the generator, -1 = the right. */
  powerSide: 1 | -1;
}

/** A point in the road-local frame of a gantry: `lat` m left of the centre line, `fwd` m ahead, `drop` = ground below the road centre. */
export interface RoadPoint {
  lat: number;
  fwd: number;
  drop: number;
}

/** A catalog asset the stage furniture places (the blower's generator). */
export interface SignProp {
  asset: string;
  x: number;
  z: number;
  rotY: number;
}

export interface BoardPlan {
  /** 1-based split number. */
  split: number;
  along: number;
  /** +1 = left of travel, -1 = right. */
  side: 1 | -1;
  /** Lateral distance of the board centre from the road centre line (m). */
  lateral: number;
  /** Ground below the road centre height at the board (m, + = lower). */
  drop: number;
  /** Distance from the start line (m). */
  distance: number;
  /**
   * Set where a barrier runs at the split (the A-frame would stand behind it): the small plate sits on the barrier
   * instead, `lateral` is the barrier's line and `base` its top above the ground there (m).
   */
  onBarrier?: { base: number };
  /** An A-frame: it stands here until a car knocks it over (world/breakables.ts); no solid collider. */
  stand?: ScatterInstance;
}

/** Height of a barrier's top above its foot (m): the v2 Jersey (`JERSEY_H`) and a W-beam rail's top edge. */
const BARRIER_TOP: Record<string, number> = { jersey: 1.07 };
const RAIL_TOP = 0.8;
/** A plate on a barrier: panel size (m), the 2 : 3 board texture at about half the A-frame's panel. */
export const PLATE_W = 0.5;
export const PLATE_H = 0.75;
/** Clear height under the plate, on its clamps (m). */
export const PLATE_LIFT = 0.12;

/** A flying finish board (`StageDef.finishSign: 'boards'`): finish_board at the verge. */
export interface FinishBoardPlan {
  x: number;
  z: number;
  /** Yaw (three.js, about +Y): the board faces the approaching driver. */
  rotY: number;
}

export interface StageSigns {
  gantries: GantryPlan[];
  finishBoards: FinishBoardPlan[];
  props: SignProp[];
  boards: BoardPlan[];
  colliders: StaticCollider[];
}

/** Gantry pillars stand at least this far outside the road edge. */
const PILLAR_CLEAR = 1.8;
/** Narrowest gantry (pillar centre to the road centre line, m). */
const MIN_HALF = 4.8;
export const PILLAR_RADIUS = 0.55;
/** Guy-line anchors: this far out from the pillar centre and this far ahead / behind it (m). */
export const GUY_OUT = 0.8;
export const GUY_FWD = 4.2;
/** The generator stands this far out from the pillar on the approach side (m), the blower against the pillar foot. */
const GEN_OUT = 2.4;
const GEN_FWD = -2.2;
export const BLOWER_OUT = 0.95;
export const BLOWER_FWD = -0.5;
/** Split board (temporary A-frame): its front panel turns this far from the road direction towards the road. */
export const BOARD_TURN = (35 * Math.PI) / 180;
/** Panel size (m): the board texture is 2 : 3. Panels lean by BOARD_LEAN from the ridge. */
export const BOARD_W = 1;
export const BOARD_H = 1.5;
export const BOARD_LEAN = (14 * Math.PI) / 180;

/** A split board's nearest foot from the road edge (m): road (asphalt) and gravel stages. */
export const BOARD_GAP = 0.25;
export const BOARD_GAP_GRAVEL = 0.5;
/** Half the turned A-frame's footprint across the road (m). */
export const BOARD_REACH =
  (BOARD_W / 2) * Math.cos(BOARD_TURN) +
  BOARD_H * Math.sin(BOARD_LEAN) * Math.sin(BOARD_TURN);
/** A barrier's line this close past the A-frame leaves no room for it (half a barrier's thickness, m). */
const BARRIER_HALF = 0.3;

/** A light A-frame: the car drives through it and tips it over about its foot, with no loss of speed. */
const BOARD_HIT = {
  r: BOARD_W / 2,
  h: BOARD_H,
  pivot: BOARD_H * Math.sin(BOARD_LEAN),
};

/** Yaw (about Y, road-local frame) of the front panel of the A-frame on `side`: faces the oncoming driver and the road. */
export const boardYaw = (side: 1 | -1): number =>
  Math.atan2(-side * Math.sin(BOARD_TURN), -Math.cos(BOARD_TURN));

/** World position of a road-local point: `lat` metres left of the centre line, `fwd` metres ahead. */
export function roadLocal(
  s: RoadSample,
  lat: number,
  fwd = 0,
): { x: number; z: number } {
  // left = (tz, -tx), forward = (tx, tz)
  return { x: s.x + s.tx * fwd + s.tz * lat, z: s.z + s.tz * fwd - s.tx * lat };
}

/** Lateral distance (from the centre line) beyond the barriers that run on `side` at `along`. */
function clearance(
  map: MapDef,
  s: RoadSample,
  side: 1 | -1,
  edgeGap: number,
  roadLength: number,
  reverse: boolean,
): number {
  let lat = s.halfWidth + edgeGap;
  // Barriers are placed along the map's road: on a reverse stage its distances and sides are mirrored.
  const dist = reverse ? roadLength - s.dist : s.dist;
  const mapSide = reverse ? -side : side;
  for (const b of map.barriers ?? []) {
    if (b.side !== 'both' && b.side !== (mapSide === 1 ? 'left' : 'right'))
      continue;
    if (dist < (b.from ?? 0) || dist > (b.to ?? Infinity)) continue;
    lat = Math.max(lat, s.halfWidth + b.offset + 0.9);
  }
  return lat;
}

/** The solid barrier the map's rules put on `side` of the stage road at `along` (maps without a road network). */
function ruleBarrier(
  map: MapDef,
  road: Road,
  along: number,
  side: 1 | -1,
  reverse: boolean,
): { t: number; kind: string } | undefined {
  const s = road.at(along);
  // Rules are along the map's road: on a reverse stage its distances and sides are mirrored.
  const dist = reverse ? road.length - along : along;
  const mapSide = (reverse ? -side : side) === 1 ? 'left' : 'right';
  let best: { t: number; kind: string } | undefined;
  for (const b of map.barriers ?? []) {
    if (b.kind === 'edge' || b.kind === 'gutter') continue;
    if (b.side !== 'both' && b.side !== mapSide) continue;
    if (dist < (b.from ?? 0) || dist > (b.to ?? Infinity)) continue;
    if (b.onBridge !== undefined && !!road.bridgeAt(along) !== b.onBridge)
      continue;
    const lat = s.halfWidth + b.offset;
    if (!best || lat < Math.abs(best.t)) best = { t: side * lat, kind: b.kind };
  }
  return best;
}

export function stageSigns(
  map: MapDef,
  road: Road,
  ground: TerrainSampler,
  stage: StageLayoutLike,
  reverse = false,
  finishSign: 'arch' | 'boards' = 'arch',
  /** The signed lateral (+ = left) and kind of the barrier on `side` of the stage road at `along`, if one stands. */
  barrierAt?: (
    along: number,
    side: 1 | -1,
  ) => { t: number; kind: string } | undefined,
  /** The stage's own split board gap (`StageDef.boardGap`). */
  boardGap?: number,
): StageSigns {
  const out: StageSigns = {
    gantries: [],
    finishBoards: [],
    props: [],
    boards: [],
    colliders: [],
  };
  // The ground under a piece `lat` m left of the stage road at `s`, `fwd` m ahead, below the road centre (+ = lower):
  // the land, or the grass of a kerbed island over the paving (in the map road's terms, mirrored on a reverse stage).
  const dropAt = (s: RoadSample, lat: number, fwd = 0): number => {
    const p = roadLocal(s, lat, fwd);
    const along = s.dist + fwd;
    const lift = kerbedIslandLift(
      map.network,
      reverse ? road.length - along : along,
      reverse ? lat : -lat,
    );
    return s.y - ground.height(p.x, p.z) - lift;
  };
  const cyl = (x: number, z: number, r: number, h: number): StaticCollider => ({
    kind: 'cylinder',
    x,
    y: ground.height(x, z) - 0.2,
    z,
    r,
    h,
  });

  for (const [kind, along] of [
    ['start', stage.start],
    ['finish', stage.finish],
  ] as const) {
    const s = road.at(along);
    if (kind === 'finish' && finishSign === 'boards') {
      // At the gravel edge, turned a little towards the road (the onboards: knee high, just off the verge).
      for (const side of [1, -1] as const) {
        const p = roadLocal(s, side * (s.halfWidth + 0.8));
        out.finishBoards.push({
          ...p,
          rotY: Math.atan2(s.tx, s.tz) + Math.PI - side * 0.3,
        });
      }
      continue;
    }
    const half = Math.max(
      MIN_HALF,
      clearance(map, s, 1, PILLAR_CLEAR, road.length, reverse),
      clearance(map, s, -1, PILLAR_CLEAR, road.length, reverse),
    );
    const at = (lat: number, fwd: number): RoadPoint => ({
      lat,
      fwd,
      drop: dropAt(s, lat, fwd),
    });
    const guys: RoadPoint[] = [];
    for (const side of [1, -1])
      for (const f of [-1, 1])
        guys.push(at(side * (half + GUY_OUT), f * GUY_FWD));
    // The blower and its generator on the start's right (the timekeepers' side), the finish's left.
    const powerSide: 1 | -1 = kind === 'start' ? -1 : 1;
    const gen = { lat: powerSide * (half + GEN_OUT), fwd: GEN_FWD };
    const blower = {
      lat: powerSide * (half + BLOWER_OUT),
      fwd: BLOWER_FWD,
    };
    // The cable leaves the generator's side towards the arch and lies in a loose curve to the blower's back.
    const c0 = { lat: gen.lat - powerSide * 0.5, fwd: gen.fwd + 0.15 };
    const c1 = { lat: blower.lat + powerSide * 0.35, fwd: blower.fwd };
    const cable: RoadPoint[] = [];
    const n = 8;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const bend = Math.sin(Math.PI * t) * 0.45;
      cable.push(
        at(
          c0.lat + (c1.lat - c0.lat) * t,
          c0.fwd + (c1.fwd - c0.fwd) * t - bend,
        ),
      );
    }
    out.gantries.push({
      kind,
      along,
      half,
      drop: [dropAt(s, half), dropAt(s, -half)],
      guys,
      cable,
      powerSide,
    });
    const gp = roadLocal(s, gen.lat, gen.fwd);
    // Control panel (+Z) towards the arch.
    out.props.push({
      asset: 'generator',
      ...gp,
      rotY:
        Math.atan2(s.tx, s.tz) +
        Math.atan2(-powerSide * (GEN_OUT - BLOWER_OUT), BLOWER_FWD - GEN_FWD),
    });
    for (const lat of [half, -half]) {
      const p = roadLocal(s, lat);
      out.colliders.push(cyl(p.x, p.z, PILLAR_RADIUS, 6.2));
    }
  }

  stage.splits.forEach((along, i) => {
    const s = road.at(along);
    const { surface } = roadSurfaceAt(
      map.road,
      reverse ? road.length - along : along,
    );
    const gap =
      boardGap ??
      (surface === 'gravel' || surface === 'dirt'
        ? BOARD_GAP_GRAVEL
        : BOARD_GAP);
    const lateral = s.halfWidth + gap + BOARD_REACH;
    for (const side of [1, -1] as const) {
      // A barrier where the A-frame would stand: a small plate sits on top of it instead.
      const bar = barrierAt
        ? barrierAt(along, side)
        : ruleBarrier(map, road, along, side, reverse);
      if (bar && Math.abs(bar.t) <= lateral + BOARD_REACH + BARRIER_HALF) {
        const bp = roadLocal(s, bar.t);
        out.boards.push({
          split: i + 1,
          along,
          side,
          lateral: Math.abs(bar.t),
          drop: s.y - ground.height(bp.x, bp.z),
          distance: along - stage.start,
          onBarrier: { base: BARRIER_TOP[bar.kind] ?? RAIL_TOP },
        });
        continue;
      }
      const p = roadLocal(s, side * lateral);
      const y = ground.height(p.x, p.z);
      out.boards.push({
        split: i + 1,
        along,
        side,
        lateral,
        drop: s.y - y,
        distance: along - stage.start,
        stand: {
          asset: 'split_board',
          variant: 0,
          ...p,
          y,
          // road-local yaw + the road heading (three.js: rotation about +Y)
          rotY: boardYaw(side) + Math.atan2(s.tx, s.tz),
          scale: 1,
          tiltX: 0,
          tiltZ: 0,
          hit: BOARD_HIT,
        },
      });
    }
  });
  return out;
}
