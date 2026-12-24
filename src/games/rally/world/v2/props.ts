import type { RoadTexture } from '../../maps/shared/types';
import type { ElemMat } from './templates';

/**
 * Roads 2.5: what a road IS, carried by its curve. Every way of the network has a property track (`PropTrack`): its
 * role in the network, its lanes, what it is paved with and what state that paving is in, each a function of the
 * distance along the way - so a road can change along its length (a re-laid stretch, a lane more before a junction)
 * without being cut into two roads, and the rules that join roads (who runs through, which asphalt a junction gets)
 * read the same record everywhere. The track is filled, later sources winning:
 *
 * 1. the way's class and region (its template, `templates.ts`),
 * 2. its OSM tags, run by run along the edge,
 * 3. the map's own road tiles where the map draws its stage road itself (`NetworkDef.stageRibbon`),
 * 4. the map's hand spans (`setProps` patches).
 *
 * Pure data (node tests import it): the meshes pick their materials from it (`mesh.ts`).
 */

/** A road's part in the network: at a junction the higher role runs through, the lower joins its edge. */
export type RoadRole =
  'primary' | 'secondary' | 'street' | 'service' | 'ramp' | 'track' | 'trail';

/** Higher = runs through (`RoadRole`). A ramp is a branch of the road it leaves: it never runs through anything. */
export const ROLE_ORDER: Readonly<Record<RoadRole, number>> = {
  primary: 6,
  secondary: 5,
  street: 4,
  service: 3,
  ramp: 2,
  track: 1,
  trail: 0,
};

const ROLE_BY_KIND: Readonly<Record<string, RoadRole>> = {
  motorway: 'primary',
  trunk: 'primary',
  primary: 'primary',
  secondary: 'secondary',
  tertiary: 'secondary',
  unclassified: 'street',
  residential: 'street',
  living_street: 'street',
  pedestrian: 'service',
  service: 'service',
  track: 'track',
  path: 'trail',
  footway: 'trail',
  steps: 'trail',
  cycleway: 'trail',
  bridleway: 'trail',
};

/** The role of a way by its OSM class: the stage road is its map's primary road, a link a ramp, a footpath a trail. */
export function roleOf(
  kind: string,
  stage: boolean,
  footpath = false,
): RoadRole {
  if (stage) return 'primary';
  if (footpath) return 'trail';
  if (kind.endsWith('_link')) return 'ramp';
  return ROLE_BY_KIND[kind] ?? 'street';
}

/** The state of a pavement, each 0 (none) to 1 (as bad as a road in use gets). */
export interface Condition {
  /** 0 = laid this year (dark, crisp), 1 = decades old (bleached, polished stones). */
  age: number;
  /** Cracking. */
  cracks: number;
  /** Patch repairs. */
  patches: number;
  /** Edges breaking up into the verge (a kerbless road). */
  edges: number;
  /** Wheel track wear. */
  wear: number;
}

const cond = (
  age: number,
  cracks: number,
  patches: number,
  edges: number,
  wear: number,
): Condition => ({ age, cracks, patches, edges, wear });

/** What a pavement is made of: the physics, the sound and the wear rules go by it. */
export type PaveBase = 'asphalt' | 'concrete' | 'gravel' | 'earth';

/**
 * The network's own pavings (world-tiled, `templates.ts` `ElemMat`; `stage` = the stage road's own material) and the
 * maps' road tiles (laid across the pavement, edge to edge): one list for both engines' roads.
 */
export type SurfacingId =
  | 'asphalt'
  | 'asphalt_hw'
  | 'asphalt_mw'
  | 'stage'
  | 'concrete'
  | 'gravel'
  | 'earth'
  | RoadTile;

/** A map road tile: the stage road textures and the junction asphalts they blend into (`engine/road-surface.ts`). */
export type RoadTile = RoadTexture | 'road_tarmac_new_junction';

/** A painted line along a road: `'solid'`, or its paint as [from, to] m pieces within each `period` (dashes, wear). */
export type LinePaint = 'solid' | readonly (readonly [number, number])[];

/** A road's painted lines (a lined tile's, `Surfacing.plain`, or a set of its own, `LINE_SETS`). */
export interface LineSet {
  /** Edge lines' centres in from the pavement edges, and every line's width (m). */
  inset: number;
  width: number;
  /** The paint's brightness (vertex colour) and the metres its pieces repeat over (a tile's length, a dash cycle). */
  tone: number;
  period: number;
  /** Crisp new paint (a new road's lines), not the worn paint tile. */
  fresh?: boolean;
  /** The left edge, centre (two-way roads) and right edge lines, and the lines between lanes of one direction. */
  left: LinePaint;
  centre: LinePaint;
  right: LinePaint;
  lane: LinePaint;
}

/** A lined tile's twin without lines, and its lines as paint (`Surfacing.plain`). */
export interface PlainTile extends LineSet {
  tile: RoadTile;
}

/** A re-laid road's lines. */
const FRESH_LINES = {
  inset: 0.18,
  width: 0.14,
  tone: 0.92,
  period: 7,
  fresh: true,
  left: 'solid',
  centre: 'solid',
  right: 'solid',
  lane: [[0, 3]],
} as const satisfies LineSet;

/**
 * Line sets a property span can give a stretch of road (`RoadProps.lines`) whatever it is paved with: `white` = plain
 * worn white paint (v1 road markings' look), solid edges and centre, 2 m dashes 3 m apart between lanes; `fresh` = a re-laid road's crisp lines
 * (`road_tarmac_new`'s own).
 */
export const LINE_SETS = {
  white: {
    inset: 0.205,
    width: 0.15,
    tone: 1,
    period: 5,
    left: 'solid',
    centre: 'solid',
    right: 'solid',
    lane: [[0, 2]],
  },
  fresh: FRESH_LINES,
} as const satisfies Record<string, LineSet>;
export type LineSetId = keyof typeof LINE_SETS;

/** The line between the directions: one line, a double line (`DOUBLE_LINE`), or none (a junction's mouth). */
export type CentreLine = 'single' | 'double' | 'none';

export interface Surfacing {
  id: SurfacingId;
  base: PaveBase;
  /** A map road tile laid across the pavement (u = edge to edge, v along); none = the network's world-tiled paving. */
  tile?: RoadTile;
  /** The lineless asphalt it becomes where roads meet (a tile: laid flat in world space, the same asphalt). */
  junction?: RoadTile;
  /** Lane / edge lines are part of the tile (no painted lines on top). */
  lines: boolean;
  /**
   * The same tile without its lines, and those lines as they are on the road (m): edge lines `inset` in from each
   * pavement edge, a centre line between the directions, `width` wide. Where the network paints a road's lines on its
   * curve (`NetworkDef.stageOnNetwork`) it lays this tile and paints these: the lines keep their place when the road widens
   * or gains a lane, instead of stretching with the tile.
   */
  plain?: PlainTile;
  /** The state its artwork shows (by eye), until the shader draws the track's own. */
  condition: Condition;
}

const tile = (
  id: RoadTile,
  base: PaveBase,
  lines: boolean,
  condition: Condition,
  junction?: RoadTile,
): Surfacing => ({ id, base, tile: id, junction, lines, condition });

const WORN = cond(0.7, 0.5, 0.35, 0.6, 0.4);
const USED = cond(0.5, 0.3, 0.2, 0.2, 0.3);
const FRESH = cond(0.1, 0.05, 0, 0.1, 0.05);
const CITY = cond(0.5, 0.35, 0.3, 0, 0.3);

export const SURFACINGS: Readonly<Record<SurfacingId, Surfacing>> = {
  asphalt: { id: 'asphalt', base: 'asphalt', lines: false, condition: CITY },
  asphalt_hw: {
    id: 'asphalt_hw',
    base: 'asphalt',
    lines: false,
    condition: USED,
  },
  asphalt_mw: {
    id: 'asphalt_mw',
    base: 'asphalt',
    lines: false,
    condition: USED,
  },
  stage: { id: 'stage', base: 'asphalt', lines: false, condition: USED },
  concrete: { id: 'concrete', base: 'concrete', lines: false, condition: USED },
  gravel: { id: 'gravel', base: 'gravel', lines: false, condition: USED },
  earth: { id: 'earth', base: 'earth', lines: false, condition: USED },
  road: tile('road', 'gravel', false, USED),
  road_tarmac: tile(
    'road_tarmac',
    'asphalt',
    false,
    WORN,
    'road_tarmac_junction',
  ),
  road_tarmac_kerbed: tile(
    'road_tarmac_kerbed',
    'asphalt',
    false,
    { ...WORN, edges: 0 },
    'road_tarmac_junction',
  ),
  road_tarmac_junction: tile('road_tarmac_junction', 'asphalt', false, WORN),
  road_tarmac_plain_junction: tile(
    'road_tarmac_plain_junction',
    'asphalt',
    false,
    USED,
  ),
  // (their baked lines: 13 px of 512 at u 0.05 / 0.5 / 0.95 over 2.08 half widths - about 0.15 m wide, 0.18 m in on
  // a 5.8 m road)
  road_tarmac_lines: {
    ...tile(
      'road_tarmac_lines',
      'asphalt',
      true,
      USED,
      'road_tarmac_plain_junction',
    ),
    // (the old road's worn lines, measured off the tile: broken left edge, gaps in the centre line)
    plain: {
      tile: 'road_tarmac_plain',
      inset: 0.18,
      width: 0.14,
      tone: 0.68,
      period: 7,
      left: [
        [0, 1.03],
        [1.09, 1.41],
        [1.81, 3.47],
        [3.83, 5.36],
        [5.77, 6.73],
      ],
      centre: [
        [0, 4.57],
        [4.95, 6.32],
        [6.54, 7],
      ],
      right: [
        [0.08, 3.16],
        [3.23, 3.61],
        [3.69, 7],
      ],
      lane: [[0, 3]],
    },
  },
  road_tarmac_new: {
    ...tile(
      'road_tarmac_new',
      'asphalt',
      true,
      FRESH,
      'road_tarmac_new_junction',
    ),
    plain: {
      tile: 'road_tarmac_new_plain',
      ...FRESH_LINES,
    },
  },
  road_tarmac_new_plain: tile(
    'road_tarmac_new_plain',
    'asphalt',
    false,
    FRESH,
    'road_tarmac_new_junction',
  ),
  road_tarmac_new_junction: tile(
    'road_tarmac_new_junction',
    'asphalt',
    false,
    FRESH,
  ),
  road_tarmac_plain: tile(
    'road_tarmac_plain',
    'asphalt',
    false,
    USED,
    'road_tarmac_plain_junction',
  ),
  road_tarmac_plain_kerbed: tile(
    'road_tarmac_plain_kerbed',
    'asphalt',
    false,
    { ...USED, edges: 0 },
    'road_tarmac_plain_junction',
  ),
  road_parkway: tile('road_parkway', 'asphalt', true, USED),
  road_street: tile('road_street', 'asphalt', true, CITY),
  road_street4: tile('road_street4', 'asphalt', true, CITY),
  road_city: tile('road_city', 'asphalt', false, CITY),
  asphalt_street: tile('asphalt_street', 'asphalt', false, CITY),
  asphalt_highway: tile('asphalt_highway', 'asphalt', false, USED),
};

/** A template's paving (`Template.pave`) in the list. */
export const PAVE_ID: Readonly<Record<ElemMat, SurfacingId>> = {
  asphalt: 'asphalt',
  asphalt_hw: 'asphalt_hw',
  asphalt_mw: 'asphalt_mw',
  concrete: 'concrete',
  gravel: 'gravel',
  terrain: 'earth',
};

/** A road tile's junction asphalt (`Surfacing.junction`), by tile. */
export const junctionOf = (id: SurfacingId): RoadTile | undefined =>
  SURFACINGS[id]?.junction;

/** Asphalt and concrete are one family (a span may swap them); gravel and earth roads drive differently. */
export const paved = (id: SurfacingId): boolean => {
  const b = SURFACINGS[id]?.base;
  return b === 'asphalt' || b === 'concrete';
};

/** What a road is at one point along it. */
export interface RoadProps {
  role: RoadRole;
  /** Travel lanes [with, against] the way's direction. */
  lanes: [number, number];
  laneW: number;
  material: SurfacingId;
  condition: Condition;
  /** Its own painted lines (else its tile's, `Surfacing.plain`) and the kind of its centre line (default single). */
  lines?: LineSetId;
  centre?: CentreLine;
  /**
   * Edge lines left out over the stretch (a side road's mouth). A stretch with its own `lines` opens its edges only
   * here; tile lines (`Surfacing.plain`) also stop by themselves where an edge opens (v2/mesh-paint.ts `stageLines`).
   */
  gap?: 'left' | 'right' | 'both';
}

/**
 * Properties over a stretch of a way (m along it; default its whole length); what a span leaves out stays as it is. A
 * new `material` brings its own condition unless the span gives one.
 */
export interface PropSpan {
  from?: number;
  to?: number;
  role?: RoadRole;
  lanes?: [number, number];
  laneW?: number;
  material?: SurfacingId;
  condition?: Partial<Condition>;
  lines?: LineSetId;
  centre?: CentreLine;
  gap?: 'left' | 'right' | 'both';
}

const same = (a: RoadProps, b: RoadProps): boolean =>
  a.role === b.role &&
  a.lanes[0] === b.lanes[0] &&
  a.lanes[1] === b.lanes[1] &&
  a.laneW === b.laneW &&
  a.material === b.material &&
  a.lines === b.lines &&
  a.centre === b.centre &&
  a.gap === b.gap &&
  a.condition.age === b.condition.age &&
  a.condition.cracks === b.condition.cracks &&
  a.condition.patches === b.condition.patches &&
  a.condition.edges === b.condition.edges &&
  a.condition.wear === b.condition.wear;

/** A way's properties as a function of the distance along it: pieces end to end over [0, length]. */
export class PropTrack {
  /** Piece k runs from `cuts[k]` to `cuts[k + 1]` (the last to `length`). */
  private cuts: number[] = [0];
  private vals: RoadProps[];

  constructor(
    readonly length: number,
    base: RoadProps,
  ) {
    this.vals = [base];
  }

  /** Lays a span over the track (later spans win). Spans shorter than 1 cm, or outside the way, do nothing. */
  set(span: PropSpan): void {
    const from = Math.max(0, span.from ?? 0);
    const to = Math.min(this.length, span.to ?? this.length);
    if (to - from < 0.01) return;
    const a = this.cutAt(from);
    const b = to >= this.length ? this.cuts.length : this.cutAt(to);
    for (let k = a; k < b; k++) {
      const v = this.vals[k];
      const material = span.material ?? v.material;
      const condition = {
        ...(span.material && span.material !== v.material
          ? (SURFACINGS[span.material]?.condition ?? v.condition)
          : v.condition),
        ...span.condition,
      };
      this.vals[k] = {
        role: span.role ?? v.role,
        lanes: span.lanes ? [span.lanes[0], span.lanes[1]] : v.lanes,
        laneW: span.laneW ?? v.laneW,
        material,
        condition,
        lines: span.lines ?? v.lines,
        centre: span.centre ?? v.centre,
        gap: span.gap ?? v.gap,
      };
    }
    // (neighbours alike are one piece again)
    for (let k = this.vals.length - 1; k > 0; k--)
      if (same(this.vals[k], this.vals[k - 1])) {
        this.vals.splice(k, 1);
        this.cuts.splice(k, 1);
      }
  }

  /** The piece starting at s (the piece over s is split there); its index. */
  private cutAt(s: number): number {
    let k = this.index(s);
    if (Math.abs(this.cuts[k] - s) < 1e-6) return k;
    k++;
    this.cuts.splice(k, 0, s);
    this.vals.splice(k, 0, this.vals[k - 1]);
    return k;
  }

  private index(s: number): number {
    let k = this.cuts.length - 1;
    while (k > 0 && this.cuts[k] > s + 1e-6) k--;
    return k;
  }

  at(s: number): RoadProps {
    return this.vals[this.index(s)];
  }

  /** The same everywhere along the way. */
  get uniform(): boolean {
    return this.vals.length === 1;
  }

  /** Its pieces, start to end. */
  get spans(): { from: number; to: number; props: RoadProps }[] {
    return this.vals.map((props, k) => ({
      from: this.cuts[k],
      to: this.cuts[k + 1] ?? this.length,
      props,
    }));
  }
}
