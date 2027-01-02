/**
 * Road engine v2: the data a map hands in (`MapDef.network`). The graph comes from `scripts/realmap/network.py`
 * (OpenStreetMap ways chained into junction-to-junction edges, stable OSM ids); hand fixes are patch operations on it
 * (`patches.ts`), never code in the map file. Pure types (node tests import them).
 */

import type { RoadProfileId } from './profiles';
import type { PropSpan } from './props';
import type { RoadSurveyData } from './relief';

/** Per-segment OSM tags the engine reads (network.json `tagSets`). */
export interface TagSet {
  bridge?: boolean;
  tunnel?: boolean;
  layer?: number;
  lanes?: number;
  lanesFwd?: number;
  lanesBack?: number;
  /** Curb to curb (m). */
  width?: number;
  /** `width` is the city survey's measured roadbed (network_survey.py), not an OSM tag: trusted further. */
  widthSurveyed?: boolean;
  /** ... or a one-way street's on the map's v1 ground (`NetworkDef.stageKept`): however much wider than its one lane. */
  widthKept?: boolean;
  sidewalk?: string;
  /** Parking lane left / right of the way direction (1 = yes). */
  parking?: [number, number];
  surface?: string;
  maxspeed?: number;
  turnFwd?: string;
  turnBack?: string;
}

/** One edge of the graph: junction (or end) to junction, OSM way joints already chained away. */
export interface EdgeData {
  /** `<first OSM way id>.<piece>` (stable across re-imports). */
  id: string;
  /** OSM highway class. */
  kind: string;
  name?: string;
  ref?: string;
  oneway?: boolean;
  service?: string;
  /** Flat [x0, z0, x1, z1, ...] world m, through the OSM nodes. */
  pts: number[];
  /** OSM node ids of the two ends. */
  nodes: [number, number];
  /** Runs of tag sets: [first segment, tagSets index]. */
  tags: [number, number][];
  /** Template id (patch `setTemplate`; default: the region pack picks by kind). */
  template?: string;
  /** Surveyed curb-to-curb width (m, network_survey.py): scales the template's pavement (beats the OSM `width`). */
  surveyWidth?: number;
  /** Parkway mainline: surveyed width per station [m along, carriageway width m] (network_survey.py `centre`). */
  widths?: [number, number][];
  /**
   * The edge (id) whose roadway shares one bridge deck with this one (a ramp's lanes beside the street's on one
   * roadbed): the two run edge to edge and their decks are one structure (`Network.sharesDeck`).
   */
  deckWith?: string;
  /** Its gore wedge (`goreAt`) turns to island once wider than this (m), not `GORE_NOSE`: a narrow real island kept (`goreNose` patch). */
  goreNose?: number;
  /** The edge it merges into at their shared node (`mergeInto` patch). */
  mergeInto?: string;
}

export interface StageSpanData {
  kind: 'bridge' | 'under';
  from: number;
  to: number;
  layer?: number;
}

export interface NetworkData {
  meta: Record<string, unknown>;
  stage: {
    /** Catmull-Rom control points of the stage route (the baker's smoothing). */
    cps: [number, number][];
    /** OSM bridge / tunnel stretches of the route (m along). */
    spans: StageSpanData[];
    length: number;
    /** Surveyed carriageway width of the stage route (m, network_survey.py). */
    surveyWidth?: number;
    /** Surveyed width per station [m along, carriageway width m] (network_survey.py, smoothed over 200 m). */
    widths?: [number, number][];
    /** The widths apply in the stage's bores too (survey `centre.bores`: a hall laid out on the survey). */
    boreWidths?: boolean;
    /** The run-out past the route's end (network.py `extend_stage`): RoadDef.runout points + their length (m). */
    runout?: { pts: [number, number][]; length: number };
  };
  /** Marked crossings on the roads and bus stops beside them (x, z; network.py `streetNodes`). */
  crossings?: [number, number][];
  busStops?: [number, number][];
  /**
   * Survey data (network_survey.py): spot heights [x, z, y] in world heights the profiles follow (`decks`: the tops of
   * bridge decks and overpasses, for the ways on them only); retaining wall lines
   * [x0, z0, x1, z1, ...] and the stage metres the wall survey covers (the parkway's cut / fill walls stand only where it
   * has one, `Network.surveyedWall`).
   */
  survey?: {
    heights: [number, number, number][];
    decks?: [number, number, number][];
    source?: string;
    walls?: number[][];
    wallsUntil?: number;
  };
  /** [osm id, x, z, flags (1 signals, 2 stop), m along the stage route or -1]. */
  nodes: [number, number, number, number, number][];
  tagSets: TagSet[];
  edges: EdgeData[];
}

/** A small city park (`NetworkDef.parks`). */
export interface NetPark {
  paths: number[][];
  pathWidth: number;
  fountains: { x: number; z: number; r: number }[];
}

/** Hand edits of the imported graph, by stable id (network-patches.json). */
export type NetworkPatch =
  | {
      op: 'moveNode';
      node: number;
      to: [number, number];
      /** The node stays there: the right-of-way passes (`clearNodes`, a joint moving with its way) leave it (survey). */
      hold?: boolean;
      note?: string;
    }
  /** One vertex of an edge, at `at` (within 0.1 m), moved to `to` (the road's line traced on the aerial). */
  | {
      op: 'movePoint';
      edge: string;
      at: [number, number];
      to: [number, number];
      note?: string;
    }
  | { op: 'dropEdge'; edge: string; note?: string }
  | {
      op: 'addEdge';
      edge: EdgeData;
      /** Its tags as a new tag set (in place of `edge.tags`' indices into the imported ones). */
      tagSet?: TagSet;
      note?: string;
    }
  /** A node the import left out (a way beyond its corridor): [id, x, z, flags, stage m or -1]. */
  | {
      op: 'addNode';
      node: [number, number, number, number, number];
      note?: string;
    }
  | { op: 'setTemplate'; edge: string; template: string; note?: string }
  /**
   * What the edge (`stage` = the stage road) is over [from, to] (m along it; default its whole length): its role in
   * the network, its lanes, its paving and the state of it, its painted lines (`props.ts`; later patches win). The
   * paving stays in its family (asphalt and concrete tiles; a gravel road stays gravel).
   */
  | ({ op: 'setProps'; edge: string; note?: string } & Pick<
      PropSpan,
      | 'from'
      | 'to'
      | 'role'
      | 'material'
      | 'condition'
      | 'lanes'
      | 'laneW'
      | 'lines'
      | 'centre'
      | 'gap'
    >)
  | {
      op: 'setLanes';
      edge: string;
      fwd: number;
      back?: number;
      note?: string;
    }
  /** The sides of the edge with a sidewalk: a street along a bank, a wall or a fence has none there. */
  | {
      op: 'setSidewalk';
      edge: string;
      sides: 'left' | 'right' | 'no';
      note?: string;
    }
  | { op: 'pinHeight'; node: number; y: number; note?: string }
  /**
   * The street level (m, world height) over a tunnel edge's two openings, first node to last: its roof runs from the
   * one to the other instead of the land's level read beside them (a road on that roof stays where it is).
   */
  | { op: 'roofLevel'; edge: string; y: [number, number]; note?: string }
  /**
   * The edge's own height (m, world height) at these stations along it, [m, y] each: it runs from one to the next and
   * past them at its class's grade back to the land's profile (a lane that stays level with the street beside it until
   * its wall starts).
   */
  | {
      op: 'holdHeights';
      edge: string;
      at: [number, number][];
      note?: string;
    }
  /** The edge's line stays where the data (and its `movePoint`s) put it: the right-of-way pass never moves it. */
  | { op: 'holdLine'; edge: string; note?: string }
  /**
   * The edge's side (0 left, 1 right) facing the stage road has no kerb or planted strip: its paving runs on to what
   * stands beside it (the street space, a Jersey, a wall's ledge), as on the survey's roadbed.
   */
  /**
   * The edge's gore wedge (the strip between it and the road it merges into) is paved only where narrower than `nose` m
   * (default 3.5): a narrower value keeps a thin real island (NYC roadbed) instead of paving it over.
   */
  | { op: 'goreNose'; edge: string; nose: number; note?: string }
  /**
   * The edge ends on the pavement edge of `into`, a road running on through their shared node, as a ramp merges
   * (`mergeNodes`): a side road parting at an angle too flat for a mouth, where the two would lie over each other.
   */
  | { op: 'mergeInto'; edge: string; into: string; note?: string }
  | {
      op: 'plainSide';
      edge: string;
      side: 0 | 1;
      /** Its paving runs on this far past the pavement edge (m) at the street's level, up to what stands there. */
      apron?: number;
      /**
       * Its paving runs on to the stage road's barrier line where that is up to this far past its edge (m; default
       * 4.5), the two lines up to 45 degrees apart: a lane parting from the stage road round a painted island.
       */
      gore?: number;
      /** ... and up to this step from it to the stage road's edge, which the barrier hides (m; default 0.45). */
      step?: number;
      note?: string;
    }
  /**
   * The edge's side (0 left, 1 right) is an ordinary street side with its kerb and sidewalk, though the stage road runs
   * near it at a shallow angle (a street leaving the parkway's bridge at about 30 degrees is not running alongside it).
   */
  | { op: 'streetSide'; edge: string; side: 0 | 1; note?: string }
  /**
   * The street's own widths measured from its line, left and right (m): out to the kerbs, and the sidewalks past them -
   * a street whose line lies off its middle, or whose sidewalks are not its template's.
   */
  | {
      op: 'sideWidths';
      edge: string;
      pave: [number, number];
      /** (left out: what the street has beside its pavement stays) */
      walk?: [number, number];
      /** The junctions at its ends reach at least this far along it (m): a short bridge whose sidewalks end on it. */
      cut?: [number, number];
      note?: string;
    }
  /**
   * Sand barrels in front of a rigid nose facing traffic (`rigidNoses`: a Jersey / rail / wall / parapet run starting
   * in a gore) on the edge's side (0 left, 1 right): drums per row, front row first (drive videos; a nose with none
   * listed gets none). `nose` = which of that side's noses, in order along the edge (default the first).
   */
  | {
      op: 'cushion';
      edge: string;
      side: 0 | 1;
      rows: number[];
      nose?: number;
      note?: string;
    }
  /**
   * A Jersey on the edge's side (0 left, 1 right) over [from, to] (m along it) between it and the roadway beside it,
   * centred between the two lanes' edge lines: a split's divider the import has no line for (drive videos). Its start
   * is a rigid nose facing the traffic (`cushion` lists its barrels); it stops where the gap gets too narrow for it.
   */
  /**
   * A white chevron gore on the edge's side (0 left, 1 right) over [from, to] (m along it), between it and the roadway
   * beside it: an exit lane sharing that roadway's lane line up to the gore's tip (`from`). The outline runs along the
   * other roadway's edge line and from the tip out to this edge's line at the wide end (`to`), chevrons between; this
   * edge's own line on that side starts at `to`.
   */
  | {
      op: 'paintGore';
      edge: string;
      side: 0 | 1;
      from: number;
      to: number;
      note?: string;
    }
  | {
      op: 'divider';
      edge: string;
      side: 0 | 1;
      from: number;
      to: number;
      note?: string;
    }
  | {
      op: 'setStructure';
      /** The edge id, or 'stage' for the stage route's own spans (`from` / `to` in its data metres). */
      edge: string;
      /** m along the edge. */
      from: number;
      to: number;
      kind: 'bridge' | 'tunnel' | 'ground';
      note?: string;
    };

/** Region packs: which templates a map's OSM classes get (`templates.ts`). */
export type PackId =
  'nyc' | 'mk-rural' | 'mk-vodno' | 'pa-forest' | 'de-forest';

/** A village wall's stone (`NetworkDef.masonry`): mortared rubble, large rough blocks, old weathered concrete. */
export type Masonry = 'rubble' | 'block' | 'aged';

/**
 * A junction's real lines over the template's: stretches of a way (`stage`, or its OSM way id; `from` / `to` m along
 * it) with a line left out or a dashed one added, and white lines ringing the islands of a channel.
 */
export interface PaintEdits {
  /** `left` / `right`: that edge's line; `centre`: the one between them. */
  bare?: {
    way: string;
    line: 'left' | 'right' | 'centre';
    from?: number;
    to?: number;
  }[];
  /** A dashed white line at lateral `t` (+ left): `dash` m painted every `every` m. */
  dashed?: {
    way: string;
    t: number;
    from: number;
    to: number;
    dash: number;
    every: number;
  }[];
  /** Channels (a point near each one's middle, x, z) whose islands have a white line round them. */
  ringed?: [number, number][];
  /** White lines traced on the aerial (x, z polylines), on whatever is paved under them: a mouth's curved edge. */
  traced?: number[][];
}

/** `NetworkDef.yards`. */
export interface YardsDef {
  /** The area (x0, z0, x1, z1). */
  box: [number, number, number, number];
  /** Kinds of street with shops on them: many plots there stand open to the sidewalk. */
  main: string[];
  /** Lanes the network does not draw (the map's `paths`) with plots along them too. */
  lanes?: { pts: number[]; width: number }[];
  /** No fence or car within this of the stage road's middle line (m): nothing new on a corner a driver cuts. */
  clear?: number;
}

export interface NetworkDef {
  /** The road profile its build rules come from (`v2/profiles.ts` `withProfile`). */
  profile?: RoadProfileId;
  data: NetworkData;
  /**
   * The parkway's surveyed widths (the stage road's and the limited-access mainlines' `widths`) narrow its pavement
   * only from this stage station on (m); before it the template's lanes and shoulders stand (aerial photo: the city
   * map's roadbed outlines run inside the painted edge lines there).
   */
  surveyWidthsFrom?: number;
  /**
   * Where the survey's narrower pavement meets the template's (before `surveyWidthsFrom`, or a width of 99 = template),
   * the width eases from one to the other over this many m (none: a jog in the lines).
   */
  surveyWidthsTaper?: number;
  /**
   * Stage stations before this one (m) are no corridor: the other carriageway there keeps its own heights, as past the
   * run-out's start (a stage driven the other way: where the first stage ran out).
   */
  corridorFrom?: number;
  /**
   * The carriageways' surveyed cross slope (scripts/realmap/lidar_bank.py): x, z, dx, dz, fall per point - a point on a
   * carriageway's middle, its direction of travel and the slope across it (m per m, + = the left side higher). A one-way
   * way running beside a point takes that slope (`Network.crossSlopes`), the bank rule only where none lies.
   */
  falls?: number[];
  /**
   * Per `falls` point the lidar's height on that carriageway's middle (m, the survey's datum; null where none): the
   * other carriageway stands this much over / under the stage road's at the same station (`Network.coupleTo`, the
   * difference of two points - positions, not stations, so a map driving the other way round reads it as it is).
   */
  fallHeights?: (number | null)[];
  patches?: NetworkPatch[];
  /**
   * A surveyed spot counts for a profile within this of the land (m, default `SPOT_TRUST`): Vodno's spots are the
   * checked v1 road line, cut and filled up to ~8 m through the 30 m elevation data's smoothed spurs.
   */
  spotTrust?: number;
  /**
   * The stage road's pavement is the map's own stage ribbon (road-mesh.ts `stageRoadJob`: `RoadDef.texture`, `sections`,
   * `tone`, rally wear, `markings`) laid on the network's solved surface, not the template's tile: Vodno keeps its
   * checked old tarmac, lines and patches. The network still solves its heights, crown, banking and the ground; the
   * stage Road keeps the map's own widths (not narrowed by `stage.widths` again).
   */
  stageRibbon?: boolean;
  /**
   * Roads 2.5: under the map's own stage ribbon, the stage road is drawn from the network's stage way: the ribbon's
   * edges are the way's pavement edges, side by side (`Way.k` / `Way.kx`: a lane added along the road widens its side),
   * and its lines are paint on the curve (`v2/mesh-paint.ts` `stageLines`), not part of its tile: where the paving's
   * tile
   * carries lines (`Surfacing.plain`) the ribbon lays the plain twin and the network paints the edge lines a set
   * distance in from each edge and the centre line on the lane boundary - so a line keeps its place where the road
   * widens, narrows or gains a lane. They stop where a side road's mouth or another paving opens the edge.
   */
  stageOnNetwork?: boolean;
  /**
   * The ground stays as the map's v1 rules built it, everywhere: every height and surface the wheels drive
   * (`TerrainGenerator.keptLand`), and the stage's own ribbon. The network only draws the side roads and junctions on
   * it (`NetField.coverSink`). A released v1 map moved onto the network keeps its driving, so its times. Needs
   * `stageRibbon` and `carvedLand`.
   */
  stageKept?: boolean;
  /**
   * The map's `paths` stay: they shape the land (side roads, ditches, the railway) as before, and their ribbons are
   * drawn where no network way covers them (the far roads past the network's corridor). Junction dressing (closures,
   * crowds, rails) stays the paths'; `sideMouths` only shape the drawn mouths.
   */
  pathsKept?: boolean;
  /**
   * The map's `paths` are only its roads past the network's corridor (`farPaths`, `v2/far-paths.ts`: the town seen from
   * a hill): drawn as v1 ribbons, up to the network's paving. Nothing near the stage changes with them.
   */
  farPaths?: boolean;
  /**
   * The side roads' open edges are worn (`v2/worn-edges.ts`): earth blown onto the asphalt along them, and about this
   * share of their length (0..1) washed out, the asphalt's broken side showing. Drawn only.
   */
  wornEdges?: number;
  /**
   * The land the network is built on is the terrain carved for the map's stage road by its v1 rules (`RoadDef`
   * profile, `earthCuts`, `rockCuts`, `fills`, `trenchFills`, verges): the stage keeps its checked cuts, fills and
   * banks, the network's own daylight only meets them. Vodno: its stage line is the v1 road's (survey spots), so the
   * carve fits it.
   */
  carvedLand?: boolean;
  /**
   * Marked crossings (x, z on a road's line; OSM `highway=crossing`): white zebra bars across the road there. With it the
   * junctions' arms get none of their own (nor stop bars): a town that marks a few crossings, not every corner.
   */
  zebras?: [number, number][];
  /**
   * Where a lane the network does not draw (a dirt road of the map's `paths`) ends on a kerbed street: x, z, half its
   * width (m). The street's kerb and sidewalk open there.
   */
  laneMouths?: [number, number, number][];
  /** House plots along the streets of an area: fences, gates and a car in some drives (`v2/yards.ts`). */
  yards?: YardsDef;
  /**
   * Paved gaps between lanes that the ribbons leave bare (x, z outlines, their points under the ribbons round them): one
   * surface from lane to lane (`GapSkin`) that the land follows, for the asphalt a map lays on it.
   */
  levelGaps?: number[][];
  /**
   * Car parks beside the streets (x, z outlines, reaching in under the pavements they open onto): paved as `levelGaps`,
   * their rim on the land where no lane runs. A street's kerb and sidewalk stop where the lot reaches its carriageway.
   */
  pavedLots?: number[][];
  /**
   * Earth shoulders past a paved edge (flat x, z along the paving's outer edge; the shoulder lies on the line's left):
   * the land `width` m out held just under the paving's level, easing back to the land over SHOULDER_FADE m beyond, and
   * drawn as bare earth (the verge's dirt) - the footing of a guard rail where the land falls away (`NetField`
   * shoulderLevel).
   */
  shoulders?: { line: number[]; width: number }[];
  /**
   * The side ways meeting the stage road count as the map's v1 junctions (`World.sideMouths`): its own rails
   * (`skipJunctions`), closures, roadside rules and corner fans leave their mouths open, as on the v1 map.
   */
  sideMouths?: boolean;
  /**
   * Roads 2.5 through junctions: where one road runs through a T (two arms in line, `Network.throughPair`) it is not
   * cut back - its pavement, kerbs and sidewalks run on, and the road joining it ends on its edge in a paved mouth with
   * rounded corners (`Junction.mouth`), as the side ways on the stage road do (`sideMouths`). Without it every arm
   * of a junction is cut back and one pad paves the space between them.
   */
  throughJunctions?: boolean;
  /**
   * Paved junctions are worn by the cars going through them, however the land is built: one road's texture runs on
   * through them along its own line, the roads joining it fade into it (`v2/junction-tracks.ts`), and faint wheel
   * tracks turn from each of those onto it, both ways (`v2/turn-tracks.ts`), the stage road's side roads included.
   */
  wornJunctions?: boolean;
  /** Junctions with wide sweeping corners (aerial photos): a point at each one's node (x, z) and the radius (m). */
  sweepingCorners?: [number, number, number][];
  /**
   * Side ways that meet the stage road with hardly any curve in their corners (a wall or a ditch right there): a point at
   * each one's node (x, z) and the radius (m) instead of the 4-8 m of the others.
   */
  squareMouths?: [number, number, number][];
  /**
   * Older side roads the stage road was re-laid past (way ids): each keeps its own asphalt through its mouth right to
   * the stage road's edge, a straight seam there. Without it a side road fades into the stage road's asphalt in its
   * mouth.
   */
  seamMouths?: string[];
  /**
   * Old lines traced on the paving, in the worn paint (`lines`: each a width (m) then world x, z points), and the ways
   * whose template lines they stand in for (`bare`, way ids).
   */
  wornLines?: { bare: string[]; lines: number[][] };
  /**
   * A junction's sidewalk corners meet the sidewalks of the streets they join at their height (a sloping junction's own
   * paving is up to 0.2 m off them there: a step in the sidewalk).
   */
  levelCorners?: boolean;
  /**
   * A street with sidewalks running on past a junction is not another carriageway beside it: the short piece before the
   * junction keeps its sidewalk, parking lane and surveyed width on both sides (else its median side: a bare kerb).
   * Divided avenues stay as they are. `except`: way ids left out.
   */
  streetAhead?: boolean | { except: string[] };
  /**
   * Junction paving meets each arm exactly where the way ends, at its banked height there alone (`NetField.junctionHeight`),
   * in place of the arms' heights blended all over the pad. Left off on a map whose roads are released: it moves the
   * ground beside them.
   */
  exactJunctions?: boolean;
  /**
   * Two side ways leaving a junction at a sharp angle share one height line past its paving, then ease into their own
   * (`Network.levelForks`): one climbing beside one falling, their ends met the pad at two heights, a step across it.
   */
  levelForks?: boolean;
  /**
   * Roads 2.5 step 3 (`v2/islands.ts`): a space lanes enclose - between a slip lane and its junction, a lane that
   * leaves a bend and rejoins it - is never bare land. Where narrow it is paved, where wide enough a kerbed island
   * stands in it, set back from the lanes, its ends rounded (a road's own sidewalk facing it gives way). `except`: boxes
   * [minX, minZ, maxX, maxZ] the map draws itself (a surveyed or hand-drawn junction).
   */
  islands?: boolean | { except?: number[][] };
  pack: PackId;
  /**
   * The stage road measured per metre (a gravel stage's lidar road survey, maps/<id>/road-survey.json): its height line,
   * the fall of each half and its width replace the designed profile, the crossfall rule and the template's width, and
   * the relief the lidar cannot see is laid by rules (`world/v2/relief.ts`). `y0` = the world height of its datum.
   */
  surveyed?: {
    data: RoadSurveyData;
    y0: number;
    seed: number;
    /** The crushed stone's look (gravel-road.ts GR_GREY). */
    stone?: GravelStone;
    /** The grass verge's relief, 0..1 (relief.ts `vergeAt`; default 0 = flat): banks, hummocks, worn cut-ins. */
    verge?: number;
  };
  /**
   * Retaining wall look per stretch of the stage road (m along; the opposite carriageway by its stage station): the
   * wall material and what stands on top, over the template's `daylight` (drive videos: board-formed concrete in some
   * cuts, chain-link on top in the stone cuts).
   */
  wallStyles?: {
    from: number;
    to: number;
    wall?: 'stone' | 'concrete';
    /** A concrete cut wall's own colour there (linear; default the retaining walls' grey): old walls stained brown. */
    tint?: [number, number, number];
    fence?: 'railing' | 'chainlink' | 'none';
    /** A cut wall there stands at most this high over the road (m): the land above it is a bank. */
    maxHeight?: number;
    /**
     * A low wall at the foot of the bank on the outer side (m high, flat top): a cut wall wherever the land behind it
     * rises, even where the cut alone would be a grass bank; the bank starts at its top (drive video 1:39).
     */
    lowWall?: number;
    /** With `lowWall`: the wall's ends stand square at its full height (a block, an old abutment), no wing stepping down. */
    squareEnds?: boolean;
    /** The outer barrier of that stretch (both carriageways) in place of the template's ('none': an open verge). */
    barrier?: 'jersey' | 'guard_rail' | 'none';
    /** The barrier at the foot of a cut wall there in place of the template's `cutBarrier` ('none': the wall is the edge). */
    cutBarrier?: 'jersey' | 'guard_rail' | 'none';
    /** `barrier` / `cutBarrier` for one carriageway only: the stage road's own, or the opposite one (default both). */
    carriageway?: 'stage' | 'opposite';
    /** ... and only for these OSM edges (ids as in network.json, e.g. a lane beside the stage road). */
    edges?: string[];
    /** The face and parapets of the carriageways' own decks in that stretch, over the template's `deck`. */
    deck?: 'stone' | 'concrete';
    /**
     * What lies behind a cut wall's stone coping out to the land (the cap that covers the drawn terrain's dip behind
     * the face): 'lawn' = mown grass, so the wall reads as a thin wall, not a 3 m band of stone on top (aerial photos).
     * Streets crossing the stage road take it by the crossing's station.
     */
    cap?: 'lawn';
  }[];
  /**
   * Stretches of the stage road (m along) whose median is paved to its Jersey up to `width` m wide (the engine paves a
   * strip up to `MEDIAN_GORE_MAX` by itself), beside a ramp too: a wide concrete median (aerial photo, drive video).
   */
  pavedMedians?: { from: number; to: number; width: number }[];
  /**
   * Stretches of the stage road (m along) where a chain-link fence stands on the median barrier (drive videos: opposite
   * lane 1:05-1:20, west of the Queens Blvd tunnel).
   */
  medianFences?: { from: number; to: number }[];
  /**
   * 'mixed': the map's stone walls, bridge faces and tunnel fronts are long flat blocks, mostly yellow tan, sooty and
   * streaked; the walls stand on a course of big pale blocks, under a concrete coping.
   */
  stone?: 'mixed';
  /**
   * Village masonry in place of the bridges' ashlar: every cut / fill wall of the stone look takes one stone by its OSM
   * way, so a street's walls match and the next street's may differ. `mix` is drawn from by weight (repeat an entry);
   * `ways` pins an OSM way to one.
   */
  masonry?: { mix: Masonry[]; ways?: Record<string, Masonry> };
  /**
   * Raised round flower beds by the road (aerial photos): a lawn top `h` m over the land at its centre inside a stone
   * edging of radius `r` (m); `wall` = a higher, darker wall along part of its edge (degrees from +x towards +z, `from`
   * to `to`, `h` m over the land at the centre); `paving` = the paved yard round it (x, z outline), slabs on the land up
   * to the bed's edging.
   */
  beds?: {
    x: number;
    z: number;
    r: number;
    h: number;
    wall?: { from: number; to: number; h: number };
    paving?: number[];
    note?: string;
  }[];
  /**
   * Side-road mouths on the stage road, corner by corner (`mouths.ts`): the mouth whose node lies near `at` (m along the
   * stage road) on `side` (and on OSM edge `edge`, where given) rounds its corners off over `reach` (m back from the
   * corner along both edges: the corner before the side road along the stage road, the one after; 0 = square).
   * Measured one by one on aerial photos: some corners are square, some round off half a metre, some sweep wide.
   * Unlisted: a gravel mouth's own MOUTH_REACH, 1 m on an asphalt one. `bank`: an asphalt mouth stops at the foot of a
   * bank that stands in it (else its asphalt runs up over the land).
   */
  mouthCorners?: {
    at: number;
    side: 'L' | 'R';
    edge?: string;
    reach: [number, number];
    bank?: boolean;
    note?: string;
  }[];
  /**
   * Stretches (m along the stage road; the opposite carriageway by its stage station) where white delineator posts
   * stand on a carriageway's median Jersey: one slot every `every` m (default 60) and a share `missing` of them knocked
   * off (default 0, by position). None on a `medianFences` stretch. `carriageway` as in `wallStyles` (default both).
   */
  medianDelineators?: {
    from: number;
    to: number;
    carriageway?: 'stage' | 'opposite';
    every?: number;
    missing?: number;
  }[];
  /**
   * Stretches of the stage road (m along) where the median between the two carriageways is a raised planting bed: its
   * land stands `rise` m over their edges, about at the median barriers' tops (lidar; aerial photos: low plants).
   */
  medianBeds?: { from: number; to: number; rise: number }[];
  /**
   * Concrete pads in a median (x, z outlines, convex; aerial photos): a slab on a plane fitted to the land under it,
   * its sides down into the land (an old pier's base). `rise`: its top over that land (m, lidar; default a hand), in
   * weathered concrete when it stands proud of the land.
   */
  medianPads?: (number[] | { at: number[]; rise: number })[];
  /** Solid chain-link fences on the ground beside a street: `off` m out from its side (0 left), its first `to` m. */
  fenceBeside?: { edge: string; side: 0 | 1; off: number; to?: number }[];
  /**
   * Stone walls along the back of a raised sidewalk, in the map's `stone`, closing the drop behind it: `at` = the line of
   * their street face (x, z pairs, the land below on its left), `height` = over the pavement (m).
   */
  sidewalkWalls?: { at: number[]; height: number }[];
  /**
   * Fences on the ground beside the stage road's outer (right) side, by stage station (drive videos): `chainlink` =
   * galvanised mesh behind the rail, `green` = a tall dark green mesh, `slatted` = dark teal privacy slats in a mesh on a
   * low concrete wall (the cemeteries). `offset` = from the pavement edge (m, default 2.2); none where the ground there
   * stands more than 2 m off the road or another road's foot reaches it.
   */
  roadFences?: {
    from: number;
    to: number;
    look: 'chainlink' | 'green' | 'slatted';
    offset?: number;
    height?: number;
    /** Where an exit ramp leaves on that side, the fence runs on behind the ramp's foot (video: behind its rail). */
    ramps?: boolean;
  }[];
  /**
   * Stretches of the stage road (m along; the opposite carriageway by its stage station) where every precast Jersey is
   * one weathered grey-brown concrete, section to section a little lighter or darker: no new-white / aged-tan stretches.
   */
  weatheredBarriers?: { from: number; to: number }[];
  /** Stretches of the stage road (m along) whose lane line is double solid white whatever the curve (`solidLaneRadius`). */
  solidLanes?: { from: number; to: number }[];
  /**
   * The edge line beside a ramp's lane merging in / splitting off: a dot `dash` m long every `every` m (the US lane-drop
   * dotted line), in place of the engine's 3 m dash every 9 m.
   */
  rampLineDots?: { dash: number; every: number };
  /**
   * The outline (x, z pairs, m) of the land whose roads are drawn while the stage loads: a race sees no others. The rest of
   * the network's paving is built when the car comes near it (`v2/net-chunks.ts`, world/far-roads.ts). How it all drives
   * does not wait: the network itself is solved whole. Absent = everything at load.
   */
  loadFirst?: number[];
  /** How near the car (m) a road outside `loadFirst` is built in a race, where it shows (default: never; not on Low). */
  raceReach?: number;
  /** Of the plain roads in `loadFirst` only those this near the stage road (m): set by `roadsNear` (maps/shared/near-roads.ts). */
  within?: number;
  /** The gores of the ramps leaving / joining the stage road hatched in white (paint between their edge lines). */
  goreHatch?: boolean;
  /** Groups of white bars across the stage road's lanes (m along: the first bar of each group; 5 bars, 4 m apart). */
  laneBars?: number[];
  /**
   * Pavement per stretch of the stage road (m along; both carriageways and the highway ramps there by stage station):
   * 'concrete' = pale cement-concrete slabs with sealed joints (drive videos: from the Queens Blvd tunnel portal on).
   */
  pavement?: {
    from: number;
    to: number;
    surface: 'concrete';
  }[];
  /**
   * Stretches of the stage road (m along) where an unrelated road beside its carriageways at their level is open to
   * them - a barrier between, no dividing wall (`Network.dividingWalls`; the lidar sees none there).
   */
  openBeside?: { from: number; to: number }[];
  /**
   * One tunnel's soffit per stretch of the stage road (m along; every bore there by its nearest stage station): the depth
   * of its ceiling girders (m), so the clearance under them is the one on its plates, and its headwalls. Elsewhere the
   * template's (TUNNEL_GIRDER_DEFAULT).
   */
  tunnels?: {
    from: number;
    to: number;
    girder: number;
    /** One straight headwall across all its bores at each end, on the stage road's portal line, in this material. */
    headwall?: 'stone' | 'concrete';
    /** Share of the sky light its roof takes off (default TUNNEL_SHADE): less in a hall lit from its open sides. */
    shade?: number;
    /**
     * The plates over a carriageway's bore where it enters (drive videos), in place of the engine's (name plate on the
     * left, one clearance plate on the right): the street's name plate and the posted clearance over each lane (left,
     * right lane). 'opposite': the parkway's other carriageway (not the tunnel lanes beside it).
     */
    entryPlates?: {
      carriageway: 'stage' | 'opposite';
      clearances: [string, string];
    }[];
  }[];
  /**
   * Exit ramps (OSM way id) whose outer rail starts this far along them (m) in place of 80 m past where they leave the
   * road (drive videos: the rail runs off along the ramp from where its lane opens). `kind` 'jersey': a low concrete
   * barrier in place of the rail, on along the foot of the ramp's cut walls too. `to`: on-ramps, the outer rail runs on
   * to this far (m) short of where the ramp joins the road, in place of 80 m (on to the parapet the merge lane meets).
   * `deck` 'jersey': on the ramp's deck its outer edge is a Jersey, the road's own run on (no parapet of its own).
   */
  rampRails?: {
    way: string;
    from?: number;
    to?: number;
    kind?: 'jersey';
    deck?: 'jersey';
  }[];
  /**
   * Stretches of a way (its edge id as in `NetworkPatch`, m along it) where the land beside it is a graded grass bank,
   * never a retaining wall (drive videos: the rail along an exit ramp with grass behind it).
   */
  banks?: { edge: string; from: number; to: number }[];
  /**
   * Stretches of a way's cut wall (edge id, m along it; side 0 left, 1 right) that a landmark of the map draws itself (house
   * fronts, garages, stairs): no wall mesh or fence on them; the land and the wall's collision stay as they are.
   */
  ownWalls?: { edge: string; side: 0 | 1; from?: number; to?: number }[];
  /**
   * Stretches of the stage road (m along, its left / right side) on a retaining wall up to the asphalt's edge, no
   * parapet: its rail stays as it is. For a street cut in right below it, where the bank would stand as a cliff.
   */
  edgeWalls?: { from: number; to: number; side: 'left' | 'right' }[];
  /**
   * One street deck's look by its OSM way id, over the template's `deck` (drive videos): 'steel' = a painted plate-girder
   * bridge, steel girders under a slab, stone abutments ('concrete': `abutment`); 'concrete' = a plain concrete bridge
   * even over the stone-decked parkway (no stone face, the chain-link on its low parapets stays).
   */
  deckStyles?: {
    way: string;
    /** Only the decks of the way between these metres along it (a stage road made of several OSM ways). */
    from?: number;
    to?: number;
    facing?: 'steel' | 'concrete';
    abutment?: 'stone' | 'concrete';
    /**
     * The structure's edges, left / right of the way's line (m, USGS lidar): wider than the street there, a sidewalk on
     * the deck out to the parapet (a deck is never narrower than its street).
     */
    edges?: [number, number];
    /**
     * 'none': one clear span, no pier in the median beneath nor along it (drive video). 'bents' (steel): a viaduct's
     * round columns under cap beams in place of the pier walls, cross frames between its girders.
     */
    piers?: 'none' | 'bents';
    /** Steel: the girders' paint (r, g, b), the dull grey-green when not given. */
    paint?: [number, number, number];
    /** Steel: 'concrete' = concrete parapets and slab edge on the painted girders (a modern viaduct). */
    parapet?: 'concrete';
    /**
     * 'pipe': galvanised pipe rails on paired posts whose bare arms curve out over the road beneath, in place of the
     * chain-link (drive video).
     */
    railing?: 'pipe';
  }[];
  /**
   * Junction plazas from a survey (v1's `junction.json` / `junction-cores.json`, scripts/realmap/plaza_islands.py): one
   * paved surface over the area (NetField `plazaHeight`), its islands raised; the streets end on its rim, the ones inside
   * and their junctions are left out; the roads in the trench below (and their open cut) stay.
   */
  plazas?: {
    area: number[];
    islands?: { kind: string; pts: number[] }[];
    /** OSM zebra crossings over it (x, z polylines): NYC ladder bars painted across each, inside the area. */
    crosswalks?: number[][];
    /**
     * Its painted lines traced on the aerial (x, z polylines): white, or `yellow`, `width` m (0.15). The ramps ending on
     * it (no sidewalk) keep theirs up to its rim then, in place of running on over its paving.
     */
    lines?: { pts: number[]; yellow?: boolean; width?: number }[];
  }[];
  /**
   * Boxes [x0, x1, z0, z1] where the survey's spot heights (`survey.heights`, the city's aerial spot elevations) lie on
   * the top surface seen from the air: there a spot counts for the topmost road at that point at any height over the
   * land - its deck's top or its fill - and for no road under it. For an interchange the lidar spots do not cover.
   */
  spotTops?: [number, number, number, number][];
  /**
   * Boxes [x0, x1, z0, z1] where a one-way road parting into two (or two joining into one) is one deck: the branches lie
   * side by side from the node (`Network.splitDecks`), not overlapping along OSM's lines drawn from the one point.
   */
  splitDecks?: [number, number, number, number][];
  /**
   * City street space beside the stage road (scripts/realmap/street_space.py, NYC planimetric roadbed / sidewalk /
   * median): paved under every road, sidewalk and junction (NetField `underDrawn`), so no land shows between the street
   * ribbons where the survey has street; the raised medians stand a kerb high on it. Pieces: an outline and its holes.
   */
  streetSpace?: {
    road?: { area: number[]; holes?: number[][] }[];
    walk?: { area: number[]; holes?: number[][] }[];
    medians?: number[][];
  };
  /**
   * The street space's heights baked (v2/street-space-bake.ts, made by the map's bake test): loaded with the world and
   * read by the road network's build instead of asking the field at every point.
   */
  streetSpaceBake?: () => Promise<Uint8Array>;
  /**
   * Small city parks (scripts/realmap/park_block.py): footpaths (x, z polylines, `pathWidth` m wide) paved on the
   * drawn land and fountains (a stone basin of radius `r`, a tiered centrepiece). The lawn is the map's landcover paint.
   */
  parks?: NetPark[];
  /**
   * Protected bike lanes (scripts/realmap/nyc_lanes.py, NYC DOT): [side, x0, z0, x1, z1, ...] on a street's centreline,
   * side 1 = the lane on the line's right, -1 = its left. Painted green on the roadway beside the line
   * (v2/mesh-street-space.ts).
   */
  bikeLanes?: number[][];
  /** Painted medians (NYC planimetric 360010 outlines, x, z): a yellow outline + hatch on the paving under each. */
  paintedMedians?: number[][];
  /** Where the lines a road's template paints differ from the real ones (traced on the aerial), `PaintEdits`. */
  paintEdits?: PaintEdits;
  /**
   * Channel islands built to a smaller budget: paving split only where its level bends, a planted island's rim drawn
   * with its kerb stones (no concrete mesh of its own).
   */
  leanIslands?: boolean;
  /**
   * A road's retaining walls run on unbroken past a side road on the far side (rural walls); without it that land is
   * graded, no wall along the mouth (city streets). A list: only across from the T's at these nodes,
   * its top level there.
   */
  wallsPastMouths?: boolean | readonly number[];
  /**
   * Painted gores outside the survey plazas (x, z outlines traced on the aerial): a white outline and chevrons on the
   * paving under each, the chevrons' points toward the outline's first vertex (the gore's tip, where traffic meets it).
   */
  paintedGores?: number[][];
  /**
   * Junctions painted as traced on the aerial: inside `area` (x, z outline) the streets' own crosswalks, stop bars and
   * lines are left out; `crosswalks` (x, z polylines) are NYC ladders, `lines` white (or `yellow`), `width` m (0.15).
   * For a junction off the survey plazas whose real crossings lie elsewhere than the rule puts them.
   */
  tracedMarks?: {
    area: number[];
    crosswalks?: number[][];
    lines?: { pts: number[]; yellow?: boolean; width?: number }[];
  }[];
  /**
   * Kerbed islands in a gore (traced on the city's roadbed outline): stations [along, lateral, lateral] in the stage
   * road's terms (m, lateral + right), the last one the nose. A kerb high on the paving under it: mown grass, its last
   * `nose` m concrete (the paving under it comes from the way's `goreNose`).
   */
  kerbedIslands?: { stations: [number, number, number][]; nose: number }[];
  /** Red bus lanes: [x0, z0, x1, z1, width] lane centrelines (m), painted on the paving under them. */
  busLanes?: number[][];
  /**
   * Stone arches under street decks (the 1930s parkway's own bridges, drive video 0:18-0:26): one opening per record,
   * `NetArch`. The decks' tops stay as they are; under them the face is masonry down to the ground with an arched
   * opening over the roads `under`.
   */
  deckArches?: NetArch[];
  /**
   * Bridges as one-off structures (NYC: every crossing is its own), by the OSM ids of the ways passing beneath: each
   * road crossing over one of them gets a deck `length` m long (along itself, centred on the crossing) in place of the
   * fitted one - room for the cut walls of the road below to end at the abutments (v1 `lengthenBridges`); one span
   * from abutment to abutment (no piers).
   */
  bridges?: NetBridge[];
  decks?: {
    under: string[];
    length: number;
    /** One structure under both carriageways: the median between the stage road's deck and the other one's is decked. */
    median?: boolean;
    /** Parapet type (default: the template's deck stone / concrete): 'jersey' = a concrete Jersey-shape parapet, the
     * roadside barrier carried over the deck. */
    parapet?: 'jersey';
    note?: string;
  }[];
}

/**
 * A surveyed gravel stage's crushed stone (gravel-road.ts GR_GREY): `grey` 0..1 toward its own grey, x `bright`, x
 * `tint` (linear rgb); `fine` = stones this many times smaller than the scan, `relief` = x the stones' relief,
 * `tracks` = the packed wheel tracks' tone (below 1 darker, above paler: fines and dust); `stretches` = [from, to,
 * bright, warm] by survey station: x (1 + bright) and toward red-brown (warm > 0) or cool grey (< 0), eased over 30 m.
 */
export interface GravelStone {
  grey: number;
  bright: number;
  tint?: [number, number, number];
  fine?: number;
  relief?: number;
  tracks?: number;
  /** Contrast of the loose stones on the ridge and along the edges (default 0.35): coarser, stonier than the tracks. */
  loose?: number;
  stretches?: [number, number, number, number][];
}

/**
 * One arched opening of a stone bridge (NetworkDef `deckArches`). Its two fascias are deck sides of ways (edge id as in
 * `NetworkPatch`, side 0 left / 1 right of the way's direction; both on one way, or the outer sides of two ways on one
 * structure). The opening spans the roads `under` (edge ids, 'stage' = the stage road) from wall line to wall line,
 * each abutment a straight wall between the fascias; along the rest of those deck sides the masonry stands down to the
 * ground. `depth`: the structure under the deck top at the crown and at the springing (m). `plates`: the white
 * clearance plates on each fascia over the lanes running in under it (crown, side) and the street's green name plate.
 */
export interface NetArch {
  name: string;
  fascias: [{ edge: string; side: 0 | 1 }, { edge: string; side: 0 | 1 }];
  under: string[];
  depth: [number, number];
  /** The masonry's tint over the stone texture (r, g, b; the engine's pale limestone when not given). */
  stone?: [number, number, number];
  plates?: { crown: string; side: string; name?: string };
  note?: string;
}

/**
 * One street bridge over the parkway built from its own survey (NetworkDef `bridges`), not fitted from the crossing:
 * the deck's outline from the lidar and the NYC retaining walls, the streets on it by OSM way id. The ways' decks run
 * over the outline only; the structure (slab, arched fascias, parapets, fence, abutments) follows the outline.
 */
export interface NetBridge {
  name: string;
  /** OSM way ids of the streets on the deck. */
  ways: string[];
  /**
   * The deck's corners (x, z) in order around it: two fascia edges, each followed by an abutment edge (outline[0..1]
   * and outline[2..3] are the fascias, the parapets stand on them).
   */
  outline: number[];
  /** Slab depth under the top at the span's middle and at the abutments (m): the fascia's arched lower edge. */
  depth: [number, number];
  /** Parapet height over the deck top (m) and the chain-link fence on it (m, 0 = none). */
  parapet: number;
  /** Sidewalk width along each fascia (m from the fascia, the parapet on it; NYC planimetric sidewalks): the first
   * fascia's, then the second's. The roadbed between them is paved under the streets. */
  walks: [number, number];
  fence: number;
  note?: string;
}
