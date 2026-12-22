import {
  BatchedMesh,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  Group,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  ShapeUtils,
  Vector2,
} from 'three';
import castConcreteUrl from '../../engine/facades/cast-concrete.webp';
import castConcreteNormalUrl from '../../engine/facades/cast-concrete_n.webp';
import castConcreteRoughUrl from '../../engine/facades/cast-concrete_r.webp';
import jerseyUrl from '../../engine/facades/jersey.webp';
import jerseyNormalUrl from '../../engine/facades/jersey_n.webp';
import jerseyRoughUrl from '../../engine/facades/jersey_r.webp';
import type { SurfaceId } from '../../physics/surfaces';
import { KERBED_FADE, KERBED_H, KERBED_IN, KERBED_STEP } from './kerbed-island';
import rubbleUrl from '../../engine/facades/rubble.webp';
import roughStoneUrl from '../../engine/facades/rough_stone.webp';
import { imageTexture } from '../../engine/image-texture';
import { Noise2D } from '../../../../shared/noise';
import { plainDepthMaterial } from '../../engine/materials';
import { addWorldUniforms, type DryZone } from '../../engine/world-shading';
import { getTexture, type TextureId } from '../../engine/textures';
import { mapRoadCanopy, type RoadSurfaceId } from '../../engine/road-surface';
import { getRoadMaterial, mouthBlendAt, texLength } from '../road-mesh';
import { newRoadQuery } from '../road';
import { MOUTH_TEX } from '../junctions';
import {
  junctionOf,
  type LinePaint,
  type LineSet,
  LINE_SETS,
  type RoadProps,
  SURFACINGS,
  type SurfacingId,
} from './props';
import type { RoadTexture } from '../../maps/shared/types';
import { hash3, hashString } from '../../../../shared/rng';
import {
  bridgeMaterials,
  Builder,
  Plates,
  railing,
  type RGB,
  type Row,
  type SP,
} from '../bridge-mesh';
import {
  guardRailMaterial,
  RAIL,
  RAIL_POST,
  RAIL_STEEL,
} from '../barrier-mesh';
import { chainLinkMaterial, weatheredFace } from '../cut-wall-mesh';
import { CW_NOISE_GLSL } from '../weathered-concrete';
import {
  clearancePlateTexture,
  feetInches,
  namePlateTexture,
  slatFenceTexture,
} from '../../engine/structure-textures';
import { farShadowCaster } from '../far-shadow';
import { SKIRT_DEPTH, SKIRT_W } from '../road-slab';
import { gravelBase, setupGravelRibbon } from '../gravel-road';
import {
  ROAD_LITTER_DEFINES,
  ROAD_LITTER_GLSL,
  addRoadLitterUniforms,
} from '../road-litter';
import type { World } from '../world';
import {
  inPolygon,
  pointAt,
  cutAt,
  polygonDistance,
  type Projection,
  sampleAt,
  smoothstep,
} from './alignment';
import {
  isLimited,
  type NetField,
  PLAZA_UNDER,
  ROAD_UNDER,
  SLAB_REACH,
} from './field';
import {
  DECK_DEPTH,
  goreAt,
  BARRIER_OFF,
  barrierOff,
  jerseyFoot,
  hostEdgeAcross,
  type Junction,
  type NetChannel,
  type Network,
  type Plaza,
  type Under,
  runsOf,
  sharesDeck,
  scaleAt,
  scaled,
  sectionT,
  ST_DECK,
  ST_GROUND,
  ST_TUNNEL,
  WALL_CUT,
  WALL_FILL,
  wallOff,
  type Way,
  worldT,
  unpaved,
} from './network';
import type {
  GravelStone,
  NetArch,
  NetBridge,
  NetPark,
  NetworkDef,
  Masonry,
} from './types';
import {
  MOUTH_UNDER,
  mouthOnStage,
  mouthOnWay,
  mouthPaved,
  mouthStageOffset,
  type StageMouth,
} from './mouths';
import { mm, type StreetSpacePoints, underKey } from './street-space-bake';

/**
 * Meshes of the v2 road network: every way's section swept along its reference line (pavement, kerbs, sidewalks - with
 * a body: the edges drop as faces, so no terrain shows between road and ground), junction paving and sidewalk corners,
 * paint (lines, dashes, crosswalks, stop bars), retaining walls, decks (slab, fascia, parapets, abutments, piers), the
 * tunnel (roof, headwalls, lamps) and the barriers. Merged per 256 m tile and material.
 */

const TILE = 256;
const TEX = 8;
const SIDEWALK_TEX = 3;
const PAINT_LIFT = 0.012;
/** A merging way is stitched to its host's pavement edge over this length before its merge node (m). */
const MERGE_STITCH = 160;
/** A merging way's pavement reaches this far under its host's edge (m), so the join shows no seam. */
const MERGE_UNDERLAP = 0.3;
/** A merging way's lines stop this close to its host's pavement (m): the host's broken edge line is the lane line. */
const MERGE_LINE_GAP = 1;
/**
 * A cut wall's coping reaches this far back over the land it holds: past the drawn terrain's low band behind the face
 * (field.ts WALL_CELL) by more than a 1 m cell's diagonal, so no mesh triangle dips into that band beyond it (stairs).
 */
const WALL_BACK = 3.1;
/** The stone coping on top of a cut wall (m back from its face). */
const WALL_COPING = 0.6;
/** A wing's body top lies this far under its coping: below the retained earth behind it (field.ts, 0.15 under). */
const WING_SINK = 0.35;
/**
 * Rain streaks down a concrete cut wall from its coping, in metres (cut-wall-mesh.ts weatheredFace): soft and as long
 * on a low wall beside an abutment as on the tall cut beside it, not dark stripes over a low wall's whole height.
 */
const WALL_RAIN = { reach: [0.8, 3.2], dark: [0.1, 0.28], share: 0.7 } as const;
/** A carried wall's cap reaches on over the land behind it to the street it holds, this far at most (m). */
const CAP_REACH = 6;
/** A street's paving right behind a cut wall (`walls`): the wall's cap is that pavement where it lies within
 * WALL_STREET_LEVEL of the cap's top, or (a wall carrying it) at most WALL_STREET_KERB under it (m). */
const WALL_STREET_KERB = 0.12;
const WALL_STREET_LEVEL = 0.35;
/** A bore wall past its headwall takes the top of the cut wall within this many samples (else the land's). */
const PAST_REACH = 6;
/** A tunnel lane wall's thickness (m). */
const LANE_WALL_W = 0.25;
/** A tunnel's slab top is drawn this far under the street surfaces on it. */
/** A barrier run beside a deck reaches this far into its parapet (m): the parapet ends 1 m past the deck's last sample. */
const DECK_BARRIER_LAP = 1.5;
const SLAB_UNDER = 0.06;
/**
 * ... and this far under a street drawn over it (a street level with the slab, or dipping below it): the slab grid's
 * columns are coarser than the street's crossfall and gutter, a few cm would show through its edge lanes (2 860 m).
 */
const SLAB_UNDER_STREET = 0.15;
/** ... and this far under a plaza's paving (a few cm would fight it in depth from afar: white flecks in the asphalt). */
const SLAB_UNDER_PLAZA = 0.3;

/**
 * A level `y` of bore `w`'s slab (its top, a tunnel wall's top) at (x, z), brought down under a street or plaza drawn
 * over it lower than that: never a slab or a wall top standing in the lanes on top.
 */
function underStreets(
  field: NetField,
  w: Way,
  x: number,
  z: number,
  y: number,
): number {
  const h = field.streetBelow(x, z, w, y + SLAB_UNDER_STREET);
  const pl = field.plazaDrawn(x, z, PLAZA_UNDER);
  return Math.min(
    y,
    h === undefined ? y : h - SLAB_UNDER_STREET,
    pl === undefined ? y : pl - SLAB_UNDER_PLAZA,
  );
}
/** Concrete barrier profile: the drive videos' tall (42 in) safety-shape barrier, ~1.07 m. */
export const JERSEY_H = 1.07;
const JERSEY: [number, number][] = [
  [-0.3, 0],
  [-0.2, 0.08],
  [-0.1, 0.33],
  [-0.075, JERSEY_H],
  [0.075, JERSEY_H],
  [0.1, 0.33],
  [0.2, 0.08],
  [0.3, 0],
];
/**
 * Precast barrier sections (m, the videos' joints every 3-4 m) and the tone spread between sections. Sections butt end to
 * end (JERSEY_LAP m into the next, closed ends: nothing shows through a joint on a curve); the joint is a dark line
 * JERSEY_JOINT m wide on each end, JERSEY_JOINT_SHADE of the section's colour.
 */
const JERSEY_SEG = 3.66;
const JERSEY_LAP = 0.01;
const JERSEY_JOINT = 0.03;
const JERSEY_JOINT_SHADE = 0.35;
const JERSEY_TONE = 0.07;
/**
 * Precast barrier colours (drive videos, owner): most runs new, clean white-grey; some older, weathered tan / yellowish
 * with grime at the foot. Old and new are replaced in stretches: JERSEY_RUN sections share one age, JERSEY_OLD of the
 * stretches are old (seeded, `hash3` + JERSEY_SEED); the grime darkens the profile below JERSEY_GRIME_Y m.
 */
// (the barrier scan is a tan concrete, r/b 1.27: the tints lean cool so the barriers read the videos' pale neutral grey,
// colour check after the 2026-12 daylight: video r/b 1.0-1.15, game 1.3-1.45 before)
const JERSEY_NEW: RGB = [0.9, 0.93, 0.97];
const JERSEY_AGED: RGB = [0.82, 0.74, 0.62];
/** One weathered look (`weatheredBarriers`): grey-brown concrete, its sections a little apart in tone (drive video). */
const JERSEY_WEATHERED: RGB = [0.57, 0.6, 0.64];
const JERSEY_WEATHERED_TONE = 0.1;
const JERSEY_RUN = 5;
const JERSEY_OLD = 0.4;
const JERSEY_SEED = 7121;
const JERSEY_GRIME_Y = 0.34;
const JERSEY_GRIME: [aged: number, fresh: number] = [0.86, 0.94];
/** The barriers' bounce light in shade (emissive share of their texture, `jerseyMaterial`). */
const JERSEY_BOUNCE = 0.2;
/**
 * A tunnel ceiling's light from below (emissive share of its colour, as the barriers' bounce): the sunlit road at the
 * portals and open sides and the lamp rows hung from the girders light the soffit and girders a mid grey (drive video
 * s05), not the sky's black.
 */
const CEILING_BOUNCE = 0.16;
/** ... the girders a shade darker than the soffit, so each beam reads against it. */
const GIRDER_BOUNCE = 0.1;

/** The colour of a precast barrier section (`JERSEY_NEW` / `JERSEY_AGED`) by its way, side and section index. */
function jerseyColor(
  w: Way,
  side: number,
  seg: number,
  y: number,
  weathered = false,
): RGB {
  const { base, grime } = jerseyLook(w, side, seg, weathered);
  const f = y < JERSEY_GRIME_Y ? grime : 1;
  return [base[0] * f, base[1] * f, base[2] * f];
}
/** A precast section's colour over its grime band, and that band's shade (`jerseyColor`). */
function jerseyLook(
  w: Way,
  side: number,
  seg: number,
  weathered: boolean,
): { base: RGB; grime: number } {
  const key = hashString(w.id) ^ (side * 0x9e37);
  if (weathered) {
    const tone =
      1 +
      JERSEY_WEATHERED_TONE *
        (hash3(seg, side, key, JERSEY_SEED + 1) / 0xffffffff - 0.5);
    return {
      base: [
        JERSEY_WEATHERED[0] * tone,
        JERSEY_WEATHERED[1] * tone,
        JERSEY_WEATHERED[2] * tone,
      ],
      grime: JERSEY_GRIME[0],
    };
  }
  const run = Math.floor(seg / JERSEY_RUN);
  const aged = hash3(run, side, key, JERSEY_SEED) / 0xffffffff < JERSEY_OLD;
  const b = aged ? JERSEY_AGED : JERSEY_NEW;
  const tone =
    1 +
    JERSEY_TONE * (hash3(seg, side, key, JERSEY_SEED + 1) / 0xffffffff - 0.5);
  return {
    base: [b[0] * tone, b[1] * tone, b[2] * tone],
    grime: JERSEY_GRIME[aged ? 0 : 1],
  };
}
/** Length of the turned-down end of a free Jersey run (m). */
export const JERSEY_END = 4;
export { BARRIER_OFF };
/**
 * `sharedMedian`: the road beside this close (m, from the barrier line to its pavement) shares its barrier - the usual
 * 1.5-3 m median of the stage road with one Jersey; a wider one (a grass median, a median slab) has one on each side.
 * The barrier of its own is never shorter than SHARED_MEDIAN_MIN m (no stubs where the median's width wavers or the
 * carriageways part over open paving, past the finish).
 */
const SHARED_MEDIAN_REACH = 3.8;
const SHARED_MEDIAN_MIN = 50;
/** Barrier pieces a sample apart (m) are one run; a run shorter than BARRIER_MIN m is dropped. */
const BARRIER_JOIN = 2.6;
/** A run of one kind ending this short (m) of the next kind's start runs on to it. */
const BARRIER_KIND_JOIN = 4;
const BARRIER_MIN = 6;
export const PARAPET_H = 1.0;
/** A deck's slab edge: a band this tall standing this far out of the fascia below it (m). */
const SLAB_BAND = 0.45;
const SLAB_BAND_OUT = 0.05;
/** A parapet's coping: standing out over its outer face, lip height (m). */
const COPING_OUT = 0.06;
const COPING_H = 0.12;
/** A concrete deck's fascia below the slab band: weathered, darker than the band (drive videos). */
const DECK_FACE: RGB = [0.64, 0.62, 0.59];
/** Deck parapet: inner face / outer face (= fascia) beyond the section's outer edge (m). */
export const PARAPET_IN = 0.12;
export const PARAPET_OUT = 0.52;
/** A deck edge under a Jersey barrier (`wallStyles` barrier 'jersey'): the edge beam's height over the deck (m). */
const DECK_EDGE_H = 0.2;
/** A wall up to the stage road's edge (`NetworkDef.edgeWalls`): its coping this far over the asphalt (m). */
const EDGE_WALL_H = 0.05;
/** A fill wall's thickness: the deck parapet's (a parapet on the ground). */
const FILL_W = PARAPET_OUT - PARAPET_IN;
const SOFFIT: RGB = [0.45, 0.44, 0.42];
/** Dark painted steel (a steel deck's girders). */
const GIRDER: RGB = [0.3, 0.28, 0.26];
/**
 * A tunnel's ceiling (drive video, westbound under Queens Blvd 0:48-0:54): a dark soffit between dense rusty-black
 * stringers about every STRINGER_EVERY m, deep riveted side girders in dark rusty brown along the hall's column lines,
 * built-up steel columns in off-white paint peeling to rust at the foot, boxy lamps in a row along each side.
 */
const TUNNEL_SOFFIT: RGB = [0.24, 0.23, 0.22];
const STRINGER: RGB = [0.15, 0.12, 0.1];
const STRINGER_EVERY = 1.1;
/** Stringer half flange (m along). */
const STRINGER_HALF = 0.1;
const SIDE_GIRDER: RGB = [0.27, 0.19, 0.14];
/** The side girder's half thickness (m across) and its depth below the stringers' underside (m). */
const SIDE_GIRDER_HALF = 0.2;
const SIDE_GIRDER_DROP = 0.45;
/** A hall column: half sizes along / across (m), its paint, and the rusty foot (m tall). */
const COLUMN_HALF: [number, number] = [0.24, 0.2];
const COLUMN: RGB = [0.66, 0.65, 0.61];
const COLUMN_RUST: RGB = [0.4, 0.3, 0.23];
const COLUMN_RUST_H = 0.7;
/** Tunnel lamps: a boxy fitting (half sizes along / across, m) every LAMP_EVERY stringers, this far in from the bore's edge. */
const TLAMP_HALF: [number, number] = [0.32, 0.16];
const TLAMP_EVERY = 4;
const TLAMP_IN = 0.7;
const TLAMP_HOUSING: RGB = [0.36, 0.36, 0.35];
/** The hall's outer barrier (`hallColumns`): low wall height (m) and the column spacing along it (m). */
const HALL_WALL_H = 1.1;
/** How far from a lane wall the carriageway alongside is looked for (m), and the columns' centre behind its barrier. */
const HALL_REACH = 15;
const HALL_COLUMN_BACK = 0.55;
const HALL_COLUMN_EVERY = 7.8;
/** A bore's end this far along from the stage road's portal shares its headwall line (`portalLine`, m). */
const PORTAL_LINE_REACH = 8;
/** A plaza's clip to the open cut (`cutMargin`): margin far from any cut, and the band outside its edge (m) where a
 * vertex without a paving height of its own takes the nearest. */
const CUT_FAR = 100;
const CUT_EDGE_FILL = 2;
/** Behind a portal line this far (m) a point the field still finds over the bore takes its distance to the line. */
const PORTAL_BAND = 1.5;
/**
 * A steel deck (`deckStyles` 'steel'): the fascia girders' dull grey-green paint (drive video 3:34-3:36, Myrtle Ave),
 * the slab's underside above its girders (m under the deck top) and the girder spacing across the deck (m).
 */
const STEEL_PAINT: RGB = [0.07, 0.16, 0.1];
const STEEL_SLAB = 0.45;
/** A plate girder fascia's bottom flange: out from the web, thick (m); its web stiffeners every so many m. */
const GIRDER_FLANGE = 0.16;
const GIRDER_FLANGE_T = 0.04;
const GIRDER_STIFFENER = 1.8;
const STEEL_GIRDER_GAP = 2.2;
/** A painted viaduct (`deckStyles` paint): its inner girders in the deck's shade, this share of the fascia's paint. */
const GIRDER_SHADE = 0.55;
/** ... its cross frames (weathered brown bracing, drive video westbound 0:09): every so many m, a bar this deep (m). */
const FRAME_EVERY = 6;
const FRAME_BAR = 0.12;
const FRAME_STEEL: RGB = [0.3, 0.2, 0.15];
/** A deck's top past its street's cut reaches out (step, m) only while the ground under it lies this far down (m). */
const DECK_TOP_STEP = 0.5;
const DECK_TOP_DROP = 0.6;
/** Top of a tunnel slab (weathered concrete paving). */
const SLAB_TOP: RGB = [0.62, 0.61, 0.59];
const CONC: RGB = [0.8, 0.78, 0.75];
/** A retaining wall's poured concrete: weathered mid grey, darker than a deck's fresh concrete (drive video 1:39 -
 * at CONC with the structures' extra sky light a cut wall in the sun read as a blank near-white face; the video's walls
 * are about as bright as the asphalt beside them, 0.85-1.05 of it). */
const RETAIN: RGB = [0.4, 0.39, 0.37];
/** A wall's concrete apron at road level (dirty, darker than the wall above it: drive video 1:42). */
const APRON: RGB = [0.52, 0.51, 0.48];
/** A `wallStyles` low wall's top (its face colour in the sun read as a white line: drive video 1:39). */
const LOW_CAP: RGB = [0.26, 0.25, 0.24];
/** The sidewalk behind a cut wall's coping where it carries a street's edge. */
const WALK: RGB = [0.74, 0.73, 0.7];
/** A street's roadway (lanes, their paint): the pavement behind a carrying wall's coping stops at it. */
const ROADWAY = new Set<SurfaceId>(['asphalt_city', 'tarmac', 'paint']);
/** ... and the wall's body beyond it lies this far under its cap (m), under that street. */
const LEDGE_SINK = 0.3;
/** ... and its street edge a kerb: a stone top this wide (m) and its face, in the survey kerbs' pale tone. */
const LEDGE_KERB_W = 0.15;
/** ... where the street's roadway lies this far or more under the ledge (m). */
const LEDGE_KERB_STEP = 0.04;
const LEDGE_KERB: RGB = [0.86, 0.85, 0.82];
/** ... found by a road surface this far behind the cap's back edge (m). */
const WALK_PROBE = 1.5;
const STONE: RGB = [0.95, 0.92, 0.86];

class Acc {
  pos: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  /** Vertices lit as facing straight up (a plaza's paving: its centimetre steps under the streets stay unlit). */
  up: number[] = [];
  /** The junction asphalt's weight per vertex (a `roadj:` mesh: a side way fading into its stage mouth), by index. */
  jw: number[] = [];
  v(x: number, y: number, z: number, u: number, w: number, c = 1): number {
    this.pos.push(x, y, z);
    this.uv.push(u, w);
    this.col.push(c, c, c);
    return this.pos.length / 3 - 1;
  }
  /** Quad from two consecutive rows: a, b on row 0, c, d on row 1 (a-c and b-d along). */
  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, c, d, a, d, b);
  }
  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }
  build(mat: Material, blend = false): Mesh | undefined {
    if (!this.idx.length) return undefined;
    const g = new BufferGeometry();
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(this.pos), 3),
    );
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    if (blend) {
      const jw = new Float32Array(this.pos.length / 3);
      this.jw.forEach((v, i) => (jw[i] = v));
      g.setAttribute('jw', new BufferAttribute(jw, 1));
    }
    g.setIndex(this.idx);
    g.computeVertexNormals();
    const nor = g.getAttribute('normal');
    for (const i of this.up) nor.setXYZ(i, 0, 1, 0);
    g.computeBoundingSphere();
    const m = new Mesh(g, mat);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    return m;
  }
}

/** The network's own materials (`materials`). */
type NetMatId = Exclude<MatId, `road:${string}` | `roadj:${string}`>;

type MatId =
  | 'asphalt'
  | 'highway'
  | 'stage'
  | 'concrete_pave'
  | 'junction'
  | 'junctionHw'
  // a map's own v1 road tile (`stageRibbon`: its side ways and mouths), road-mesh.ts getRoadMaterial
  | `road:${RoadTexture}`
  // ... fading into its stage mouth's junction asphalt (the second tile) by the vertices' `jw`, as v1's side roads do
  | `roadj:${RoadTexture}>${RoadTexture}`
  | 'sidewalk'
  | 'island'
  | 'lawn'
  | 'kerb'
  | 'edgeKerb'
  | 'kerbDirt'
  | 'vergeDirt'
  | 'paint'
  | 'paintFresh'
  | 'underWalk'
  | 'underRoad'
  | 'underConcrete';

/**
 * The worn verge behind the parkway's edge kerb (drive videos 1:21-1:23, 2:58-2:59; review kerb-dist): bare earth and
 * fine gravel from the kerb's back VERGE_W m out, its far edge ragged into the grass, here and there the grass reaching
 * the kerb. The terrain's own `dirt` tile in world space (uv = x, z over VERGE_TILE m), blended over the grass; the vertex
 * colour's red carries the share of the way across (0 at the kerb, 1 at the strip's outer edge), not a tint.
 */
const VERGE_W = 1.5;
const VERGE_TILE = 2.5;
const VERGE_TINT: RGB = [1.85, 1.68, 1.42];
function vergeDirtMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    map: getTexture('dirt'),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    roughness: 0.95,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  m.onBeforeCompile = (sh) => {
    addWorldUniforms(sh);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vVdP;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vVdP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vVdP;
${CW_NOISE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `{
    float across = vColor.r;
    vec2 q = vVdP.xz;
    // the far edge: 1.0 - 1.5 m out, ragged; patches where the grass comes up to the kerb
    float edge = 0.55 + 0.45 * cwFbm( q * 0.6 + 3.0 ) + 0.22 * ( cwNoise( q * 2.5 ) - 0.5 );
    float a = 1.0 - smoothstep( edge - 0.22, edge, across );
    a *= smoothstep( 0.22, 0.4, cwFbm( q * 0.12 + 9.0 ) );
    // tufts of grass in the dirt
    a *= 1.0 - 0.6 * smoothstep( 0.7, 0.85, cwNoise( q * 2.2 + 4.0 ) ) * smoothstep( 0.2, 0.7, across );
    // (pale grey-brown packed earth and fine gravel, not the field's red-brown soil)
    vec3 c = diffuseColor.rgb;
    c = mix( c, vec3( dot( c, vec3( 0.3, 0.55, 0.15 ) ) ), 0.6 );
    diffuseColor.rgb = c * vec3( ${VERGE_TINT.map((c) => c.toFixed(2)).join(', ')} ) * ( 0.85 + 0.3 * cwFbm( q * 1.3 ) );
    diffuseColor.a *= a;
  }`,
      );
  };
  m.customProgramCacheKey = () => 'v2-verge-dirt';
  return m;
}

/**
 * Fallen litter on the paving under the crowns (world/road-litter.ts), by how much traffic and sweeping leave: a
 * highway's lanes are blown nearly clean, a street keeps some, a sidewalk most. No lanes here, so a scatter all across.
 */
const HIGHWAY_LITTER = 0.12;
const STREET_LITTER = 0.3;
const WALK_LITTER = 0.6;
function pavingLitter(m: MeshStandardMaterial, amount: number): void {
  Object.assign(m.defines ?? {}, ROAD_LITTER_DEFINES, {
    RL_AMOUNT: amount.toFixed(2),
  });
  m.onBeforeCompile = (sh, renderer) => {
    // (world shading hooks the default `onBeforeCompile`: keep it)
    Material.prototype.onBeforeCompile.call(m, sh, renderer);
    addRoadLitterUniforms(sh);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vRlP;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vRlP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vRlP;
uniform mediump sampler2DArray tGround;
float rlCov = 0.0;`,
      )
      .replace(
        '#include <lights_pars_begin>',
        // (after the world shading's own functions: \`wsCanopyCover\`)
        `#include <lights_pars_begin>
${ROAD_LITTER_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 dpx = dFdx( vRlP.xz );
  vec2 dpy = dFdy( vRlP.xz );
  vec3 cl;
  float lr;
  rlCov = rlLitter( vRlP.xz, vRlP.y, RL_AMOUNT, 1.0, dpx, dpy, cl, lr );
  diffuseColor.rgb = mix( diffuseColor.rgb, cl, rlCov );
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix( roughnessFactor, 0.96, rlCov );`,
      );
  };
  m.customProgramCacheKey = () => `v2-paving-litter-${amount}`;
}

let mats: Record<NetMatId, MeshStandardMaterial> | undefined;
/** The `mapRoadCanopy` the cached materials were made for. */
let matsCanopy: boolean | undefined;
function materials(): Record<NetMatId, MeshStandardMaterial> {
  if (mats && matsCanopy === mapRoadCanopy()) return mats;
  matsCanopy = mapRoadCanopy();
  const road = (tex: TextureId, layer: number, bumpScale = 1.1, litter = 0) => {
    const m = new MeshStandardMaterial({
      map: getTexture(tex),
      bumpMap: getTexture(tex),
      bumpScale,
      roughness: 0.86,
      metalness: 0,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -layer,
      polygonOffsetUnits: -layer * 2,
    });
    // (no baked tree shadows on the paving where the map says so: `RoadDef.noCanopyShade`; grass keeps them)
    // (nor the forest floor's darkening under the crowns, world-shading.ts CANOPY_FLOOR: ragged dark pools on the
    // lanes under the trees by the road, "oil spills", 3 200 m; the sun's tree shadows stay)
    m.defines =
      tex === 'grass' || mapRoadCanopy()
        ? { RALLY_GROUND: 1 }
        : { RALLY_GROUND: 1, RALLY_NO_CANOPY: 1, RALLY_NO_FLOOR_SHADE: 1 };
    if (litter > 0) pavingLitter(m, litter);
    return m;
  };
  mats = {
    asphalt: road('asphalt_street', 2, 1.1, STREET_LITTER),
    // the v2 parkway's own calm tile (v1 keeps asphalt_highway); cement concrete where the map says (`pavement`)
    highway: road('asphalt_parkway', 2, 1.1, HIGHWAY_LITTER),
    stage: road('asphalt_parkway', 3, 1.1, HIGHWAY_LITTER),
    concrete_pave: road('concrete_highway', 3, 0.6, HIGHWAY_LITTER),
    junction: road('asphalt_street', 1, 1.1, STREET_LITTER),
    // a junction whose highest-class road is a parkway / ramp: its asphalt, no street-tone patch where they meet (R2-1)
    junctionHw: road('asphalt_parkway', 1, 1.1, HIGHWAY_LITTER),
    sidewalk: road('sidewalk', 1, 1.1, WALK_LITTER),
    // a plaza island's top: over the paving and the roads running under it, so its depth bias beats theirs (from afar
    // the asphalt's own bias would pull it through the island's top)
    island: road('sidewalk', 4, 1.1, WALK_LITTER),
    // a planted island's top (`kind: 'planted'`): mown grass inside the kerb
    lawn: road('grass', 4, 0.4),
    // the city street space under the roads (`underSurface`): no depth bias, so from far up the street over it never
    // loses to it (the paving's own bias would pull it through a ribbon ROAD_UNDER above)
    underWalk: road('sidewalk', 0, 1.1, WALK_LITTER),
    underRoad: road('asphalt_street', 0, 1.1, STREET_LITTER),
    underConcrete: road('concrete_highway', 0, 0.6, HIGHWAY_LITTER),
    kerb: new MeshStandardMaterial({
      map: getTexture('bridge_concrete'),
      vertexColors: true,
      roughness: 0.9,
      metalness: 0,
    }),
    // the parkway's sloped edge kerb (`edgeKerb`): the Jerseys' weathered precast scan, its grimy foot at the road
    edgeKerb: jerseyMaterial(),
    // road grit swept into the corner at that kerb's foot: blended over the asphalt like the paint
    kerbDirt: new MeshStandardMaterial({
      map: getTexture('kerb_dirt'),
      vertexColors: true,
      transparent: true,
      alphaTest: 0.02,
      depthWrite: false,
      roughness: 0.95,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
    }),
    // the bare earth verge behind that kerb (`edgeKerb`): the terrain's dirt, blended over the grass
    vergeDirt: vergeDirtMaterial(),
    // the worn paint tile of v1 / Vodno (world/road-markings.ts): blended, so a line stays soft from afar
    paint: new MeshStandardMaterial({
      map: getTexture('road_paint'),
      vertexColors: true,
      transparent: true,
      alphaTest: 0.02,
      depthWrite: false,
      roughness: 0.8,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
    }),
    // fresh paint on a newly laid road (`PlainTile.fresh`): even, no worn specks - the new tiles' own lines (drawn with
    // the see-through things, after the paving: without a depth write of its own a paving drawn later would cover it)
    paintFresh: new MeshStandardMaterial({
      color: FRESH_PAINT,
      vertexColors: true,
      transparent: true,
      roughness: 0.75,
      metalness: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
    }),
  };
  mats.sidewalk.color.setRGB(0.92, 0.91, 0.88);
  mats.island.color.copy(mats.sidewalk.color);
  mats.underWalk.color.copy(mats.sidewalk.color);
  return mats;
}

class Tiles {
  private map = new Map<string, Acc>();
  private gravels = new Map<string, GravelAcc>();
  /** The gravel ribbon piece of the tile at (x, z) (a surveyed stage's own: its holes in the shader). */
  gravel(
    x: number,
    z: number,
    relief?: GravelRelief,
    stone?: GravelStone,
  ): GravelAcc {
    const k = `${relief ? 'stage:' : stone ? 'side:' : ''}${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
    let a = this.gravels.get(k);
    if (!a) this.gravels.set(k, (a = new GravelAcc(relief, stone)));
    return a;
  }
  at(mat: MatId, x: number, z: number): Acc {
    const k = `${mat}|${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
    let a = this.map.get(k);
    if (!a) this.map.set(k, (a = new Acc()));
    return a;
  }
  build(group: Group): void {
    const m = materials();
    for (const acc of this.gravels.values()) {
      const mesh = acc.build();
      if (mesh) group.add(mesh);
    }
    for (const [k, acc] of this.map) {
      const id = k.slice(0, k.indexOf('|')) as MatId;
      const [tex, jtex] = id.slice(id.indexOf(':') + 1).split('>');
      const mesh = id.startsWith('roadj:')
        ? acc.build(
            getRoadMaterial(tex as RoadTexture, 1, jtex as RoadSurfaceId),
            true,
          )
        : acc.build(
            id.startsWith('road:')
              ? getRoadMaterial(tex as RoadTexture, 1)
              : m[id as NetMatId],
          );
      if (!mesh) continue;
      mesh.name = `net:${id}`;
      // (the paint lies on the road: drawn before the other see-through things over it, batched or not)
      if (
        id === 'paint' ||
        id === 'paintFresh' ||
        id === 'kerbDirt' ||
        id === 'vergeDirt'
      )
        mesh.renderOrder = -0.1;
      group.add(mesh);
    }
  }
}

/**
 * The v2 structures' stone and concrete: the bridge materials (same programs) with more sky light, so a wall or barrier
 * on the shade side reads as pale weathered concrete / tan-grey ashlar (the drive videos), not dark slate. The sunny side
 * hardly changes (the sun dominates it). The stone is a little greyer than the bridges' sandstone. The concrete (walls,
 * copings, abutments, decks, bores) is the CC0 Poly Haven cast-concrete scan `concrete_wall_008` with its relief and
 * roughness (`scripts/facades/bake-concrete.py`), one 2.71 m scan per tile on the walls' metre uvs.
 */
let structMats:
  { stone: MeshStandardMaterial; concrete: MeshStandardMaterial } | undefined;
/**
 * Village masonry (`NetworkDef.masonry`): each stone's scan, the size one 512 px tile covers (m, `rubble`'s holds its
 * scan twice each way), its material's tint and its walls' vertex colour. The rubble and the large rough blocks are CC0
 * Poly Haven scans (`scripts/facades/bake.py`); old concrete is the bridges' own (`bridgeMaterials`).
 */
const MASONRY: Record<
  Masonry,
  { url?: string; tile: number; tint: RGB; color: RGB }
> = {
  rubble: {
    url: rubbleUrl,
    tile: 4.2,
    tint: [0.7, 0.64, 0.57],
    color: [0.95, 0.92, 0.86],
  },
  block: {
    url: roughStoneUrl,
    tile: 3,
    tint: [0.8, 0.74, 0.66],
    color: [0.95, 0.92, 0.86],
  },
  aged: { tile: 4, tint: [1, 1, 1], color: [0.6, 0.51, 0.4] },
};
const masonryMats = new Map<Masonry, MeshStandardMaterial>();
function masonryMaterial(kind: 'rubble' | 'block'): MeshStandardMaterial {
  let mat = masonryMats.get(kind);
  if (mat) return mat;
  const { url, tile, tint } = MASONRY[kind];
  const map = imageTexture(url!, 512, 512, `v2:wall-${kind}`);
  // (the walls' `stone`-like uv unit is 2 m, `Parts`)
  map.repeat.setScalar(2 / tile);
  mat = new MeshStandardMaterial({
    map,
    color: new Color().setRGB(...tint),
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    side: DoubleSide,
  });
  daylightFudge(mat, 0, SHADE_SKY);
  masonryMats.set(kind, mat);
  return mat;
}
/** A village wall's top stones: a slab this thick (m), standing this far proud of the face, in this shade. */
const COPE_H = 0.2;
const COPE_OUT = 0.07;
const COPE: RGB = [0.52, 0.43, 0.32];
const COPE_L = 1.4;
/** ... the tone of the moss and damp at the foot. */
const MOSS: RGB = [0.44, 0.66, 0.24];
const mossNoise = new Noise2D(2741);

type FacePoint = { x: number; z: number; bot: number; top: number };

/** A village wall's face: green and dark at the foot, in patches (vertex colours only, no extra triangles). */
function mossyFace(b: Builder, face: FacePoint[], color: RGB): void {
  const tone = (k: number, green: number): RGB => [
    color[0] * k * (1 + (MOSS[0] - 1) * green),
    color[1] * k * (1 + (MOSS[1] - 1) * green),
    color[2] * k * (1 + (MOSS[2] - 1) * green),
  ];
  b.bands(
    face.map((p) => {
      const m = Math.min(
        1,
        Math.max(0, 0.5 + 0.9 * mossNoise.noise2(p.x / 3.1, p.z / 3.1)),
      );
      // (lighter and darker stretches, so the scan's repeat does not show)
      const k = 1 + 0.16 * mossNoise.noise2(p.x / 2.2 + 40, p.z / 2.2);
      return {
        x: p.x,
        z: p.z,
        rows: [
          // (`bot` lies a little under the ground)
          [p.bot, tone(0.45 * k, 0.6 + 0.4 * m)],
          [p.top, tone(1.05 * k, 0.4 * m * m)],
        ],
      };
    }),
  );
}

/**
 * The top stones along a village wall: separate slabs about `COPE_L` long, each its own shade, standing proud of the
 * face. `back` is the far side of the wall's body, `depth` the stones' (m).
 */
function copingStones(
  b: Builder,
  face: FacePoint[],
  back: FacePoint[],
  depth: number,
): void {
  if (back.length !== face.length) return;
  const at = (i: number, u: number) => {
    const lerp = (p: FacePoint, q: FacePoint) => ({
      x: p.x + (q.x - p.x) * u,
      z: p.z + (q.z - p.z) * u,
      top: p.top + (q.top - p.top) * u,
    });
    const f = lerp(face[i], face[i + 1]);
    const r = lerp(back[i], back[i + 1]);
    const d = Math.hypot(f.x - r.x, f.z - r.z) || 1;
    const nx = (f.x - r.x) / d;
    const nz = (f.z - r.z) / d;
    return {
      front: [f.x + nx * COPE_OUT, f.z + nz * COPE_OUT],
      face: [f.x, f.z],
      rear: [f.x - nx * depth, f.z - nz * depth],
      top: f.top,
    };
  };
  for (let i = 0; i + 1 < face.length; i++) {
    const len = Math.hypot(
      face[i + 1].x - face[i].x,
      face[i + 1].z - face[i].z,
    );
    const n = Math.max(1, Math.round(len / COPE_L));
    for (let k = 0; k < n; k++) {
      // (a 2 cm joint between two stones)
      const gap = Math.min(0.2, 0.01 / Math.max(0.05, len / n));
      const ends = [at(i, (k + gap) / n), at(i, (k + 1 - gap) / n)];
      const [x, z] = ends[0].face;
      const h = hash3(Math.round(x * 10), Math.round(z * 10), 41) / 2 ** 32;
      const tone = 0.8 + 0.4 * h;
      const col: RGB = [COPE[0] * tone, COPE[1] * tone, COPE[2] * tone];
      const lift =
        (0.03 * hash3(Math.round(z * 10), Math.round(x * 10), 43)) / 2 ** 32;
      const y0 = (e: (typeof ends)[0]) => e.top + 0.05 - COPE_H + lift;
      const y1 = (e: (typeof ends)[0]) => e.top + 0.05 + lift;
      // (the front and the top only: the rest is buried in the wall and the land behind it)
      b.wall(
        ends.map((e) => ({
          x: e.front[0],
          z: e.front[1],
          bot: y0(e),
          top: y1(e),
        })),
        col,
      );
      b.grid(
        ends.map((e) => [
          [e.front[0], y1(e), e.front[1]],
          [e.rear[0], y1(e), e.rear[1]],
        ]),
        col,
      );
    }
  }
}

/** The cast-concrete scan's size (m). */
const CAST_SCAN_M = 2.71;
function structureMaterials() {
  if (structMats) return structMats;
  const b = bridgeMaterials();
  const stone = b.stone.clone();
  stone.color.setRGB(0.8, 0.78, 0.75);
  daylightFudge(stone, 0, SHADE_SKY);
  const concrete = b.concrete.clone();
  concrete.color.setScalar(CONCRETE_ALBEDO);
  // (the `conc` builders' uv unit is 4 m, `Parts`)
  const rep = 4 / CAST_SCAN_M;
  const map = imageTexture(castConcreteUrl, 1024, 1024, 'v2:cast-concrete');
  const normalMap = imageTexture(
    castConcreteNormalUrl,
    1024,
    1024,
    'v2:cast-concrete-n',
    '#8080ff',
    false,
  );
  const roughnessMap = imageTexture(
    castConcreteRoughUrl,
    512,
    512,
    'v2:cast-concrete-r',
    '#e6e6e6',
    false,
  );
  for (const t of [map, normalMap, roughnessMap]) t.repeat.setScalar(rep);
  concrete.map = map;
  concrete.normalMap = normalMap;
  concrete.roughnessMap = roughnessMap;
  concrete.roughness = 1;
  // (the Jerseys' bounce light, `jerseyMaterial`: a face in shade - a deck's fascia, the far wall - stays a mid grey,
  // not near black beside the sunlit wall; the same cast concrete in the drive video 1:39)
  concrete.emissive.setHex(0xd8d2c4);
  concrete.emissiveMap = map;
  daylightFudge(concrete, CONCRETE_BOUNCE, CONCRETE_SKY);
  castFormwork(concrete);
  return (structMats = { stone, concrete });
}
/**
 * Cast-in-place concrete's face (drive videos: the walls at 4 282 m and Metropolitan Ave): the formwork's plywood panels
 * (FORM_W x FORM_H m) printed as thin dark joints with a tie hole grid (FORM_TIE m), and run-off staining - darker
 * streaks running down the face and blotches - on every vertical face of the material, in world space (the walls'
 * uvs run per run). Faded out where a joint would be under a pixel (no moire far off). Noise as the culverts'
 * weathering (`CW_NOISE_GLSL`).
 */
const FORM_W = 2.44;
const FORM_H = 1.22;
const FORM_TIE = 0.61;
function castFormwork(m: MeshStandardMaterial): void {
  m.onBeforeCompile = (sh) => {
    addWorldUniforms(sh);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFwP;
varying vec3 vFwN;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vFwP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
vFwN = normalize( mat3( modelMatrix ) * objectNormal );`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFwP;
varying vec3 vFwN;
${CW_NOISE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  {
    float vert = 1.0 - smoothstep( 0.35, 0.6, abs( vFwN.y ) );
    if ( vert > 0.0 ) {
      // (along the face: the world axis closest to it, steady over a face whose normals wander - no chevrons)
      float a = abs( vFwN.x ) > abs( vFwN.z ) ? vFwP.z : vFwP.x;
      float y = vFwP.y;
      float px = max( fwidth( a ), fwidth( y ) );
      float near = 1.0 - smoothstep( 0.012, 0.035, px );
      vec2 f = fract( vec2( a / ${FORM_W.toFixed(2)}, y / ${FORM_H.toFixed(2)} ) );
      vec2 d = min( f, 1.0 - f ) * vec2( ${FORM_W.toFixed(2)}, ${FORM_H.toFixed(2)} );
      float jw = max( 0.008, px );
      float joint = 1.0 - smoothstep( jw * 0.5, jw * 1.5, min( d.x, d.y ) );
      vec2 t = ( fract( vec2( a, y ) / ${FORM_TIE.toFixed(2)} + 0.5 ) - 0.5 ) * ${FORM_TIE.toFixed(2)};
      float tie = 1.0 - smoothstep( 0.012, 0.02 + px, length( t ) );
      // run-off: streaks down the face, heavier under the panel joints, and blotches
      float streak = cwNoise( vec2( a * 3.1, y * 0.35 ) );
      float run = smoothstep( 0.55, 0.85, streak ) * ( 0.55 + 0.45 * cwFbm( vec2( a * 0.7, y * 0.2 ) ) );
      float blot = cwFbm( vec2( a, y ) * 0.8 + 5.0 );
      diffuseColor.rgb *= mix( 1.0, 0.86 + 0.24 * blot, vert );
      diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.68, 0.65, 0.6 ), vert * run * 0.55 );
      diffuseColor.rgb *= 1.0 - vert * near * ( 0.32 * joint + 0.5 * tie );
    }
  }`,
      );
  };
  m.customProgramCacheKey = () => 'v2-cast-formwork';
}

/**
 * Every Jersey (median, wall foot, ramp): one precast concrete, the CC0 Poly Haven barrier scan `concrete_road_barrier_02`
 * (`scripts/facades/bake-jersey.py`: weathered tan face, grey aggregate and grime at the foot), one tile per JERSEY_TEX_M m
 * along and the barrier's height up (the Builders' uv unit is 4 m); the sections' vertex tints shade it.
 */
let jerseyMat: MeshStandardMaterial | undefined;
/** The barrier scan tile's length along the barrier (m): the scan's face at its own scale, mirrored once. */
const JERSEY_TEX_M = 1.54;
function jerseyMaterial(): MeshStandardMaterial {
  if (jerseyMat) return jerseyMat;
  const map = imageTexture(jerseyUrl, 1024, 512, 'v2:jersey');
  const normalMap = imageTexture(
    jerseyNormalUrl,
    1024,
    512,
    'v2:jersey-n',
    '#8080ff',
    false,
  );
  const roughnessMap = imageTexture(
    jerseyRoughUrl,
    1024,
    512,
    'v2:jersey-r',
    '#e6e6e6',
    false,
  );
  for (const t of [map, normalMap, roughnessMap]) {
    t.repeat.set(4 / JERSEY_TEX_M, 4 / JERSEY_H);
    // (foot to top once: no grime bleeding over the top edge)
    t.wrapT = ClampToEdgeWrapping;
  }
  // (a little of its own colour as light: the bounce off the cut walls and the road that keeps a barrier in shade a
  // light grey in the drive videos, not the sky's dark blue)
  jerseyMat = new MeshStandardMaterial({
    map,
    normalMap,
    roughnessMap,
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    emissive: 0xcfd0cf,
    emissiveMap: map,
  });
  daylightFudge(jerseyMat, JERSEY_BOUNCE, SHADE_SKY);
  return jerseyMat;
}
/** The guard rails' galvanised steel (Vodno's W-beam, barrier-mesh.ts). */
let railMat: MeshStandardMaterial | undefined;
/** A steel deck's painted girders (`deckStyles` 'steel'): dull paint, vertex colour (not the railings' bare metal). */
let paintMat: MeshStandardMaterial | undefined;
function paintedSteel(): MeshStandardMaterial {
  if (paintMat) return paintMat;
  paintMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.1,
    side: DoubleSide,
  });
  daylightFudge(paintMat, 0, SHADE_SKY);
  weatheredSteel(paintMat);
  return paintMat;
}
/**
 * Old painted and galvanised steel out in the weather (drive video 3:34-3:36, Myrtle Ave: the girders' paint chalky
 * and patchy, dark run-off down the fascia, the railing a dull grey with dirt and rust spots): world-space blotches that
 * fade the colour towards a pale chalky grey, grime streaks running down the vertical faces, rust spots with their
 * bleed under them, and dirt on the tops. Noise as the cast concrete's (`castFormwork`, `CW_NOISE_GLSL`).
 */
function weatheredSteel(m: MeshStandardMaterial, rusty = false): void {
  m.onBeforeCompile = (sh) => {
    addWorldUniforms(sh);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWsP;
varying vec3 vWsN;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vWsP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
vWsN = normalize( mat3( modelMatrix ) * objectNormal );`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWsP;
varying vec3 vWsN;
${CW_NOISE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  {
    vec3 N = normalize( vWsN );
    float vert = 1.0 - smoothstep( 0.35, 0.6, abs( N.y ) );
    // along the face (vertical faces: the world axis closest to it, steady over a face whose normals wander) or the
    // ground plane (tops, soffits)
    vec2 q = vert > 0.5 ? vec2( abs( N.x ) > abs( N.z ) ? vWsP.z : vWsP.x, vWsP.y ) : vWsP.xz;
    vec3 c = diffuseColor.rgb;
    float l = dot( c, vec3( 0.3, 0.5, 0.2 ) );
${rusty ? RUSTY_STEEL_GLSL : CHALKY_PAINT_GLSL}
    // fine mottling
    c *= 0.8 + 0.34 * cwFbm( q * 3.7 + 11.0 );
    // grime running down the faces
    float run = smoothstep( 0.4, 0.8, cwNoise( vec2( q.x * 2.3, q.y * 0.3 ) ) ) * ( 0.4 + 0.6 * cwFbm( q * vec2( 0.6, 0.15 ) ) );
    c = mix( c, c * vec3( 0.5, 0.48, 0.44 ), vert * run * 0.8 );
    // rust spots and their bleed under them
    float spot = smoothstep( 0.76, 0.9, cwFbm( q * 2.6 + 21.0 ) );
    float bleed = smoothstep( 0.7, 0.88, cwFbm( vec2( q.x * 2.6, q.y * 0.55 ) + 21.0 ) ) * vert;
    vec3 rust = vec3( 0.17, 0.1, 0.06 ) * ( 0.75 + 0.5 * cwNoise( q * 9.0 ) );
    c = mix( c, rust, clamp( spot * 0.7 + bleed * 0.22, 0.0, 0.7 ) );
    // dirt settled on the tops
    float top = smoothstep( 0.6, 0.9, N.y );
    c = mix( c, vec3( 0.2, 0.18, 0.15 ), top * ( 0.35 + 0.35 * cwFbm( q * 1.7 ) ) );
    diffuseColor.rgb = c;
  }`,
      );
  };
  m.customProgramCacheKey = () =>
    rusty ? 'v2-weathered-steel-rusty' : 'v2-weathered-steel';
}
/** Painted steel in the open: chalky, faded paint in patches. */
const CHALKY_PAINT_GLSL = `
    float fade = smoothstep( 0.3, 0.72, cwFbm( q * vec2( 0.45, 0.9 ) + 3.0 ) );
    c = mix( c, mix( vec3( l ), c, 0.45 ) * 1.3 + 0.02, fade * 0.85 );`;
/**
 * Old steel in a tunnel (drive video, westbound under Queens Blvd 0:48-0:54: the stringers and girders black with soot
 * where the paint holds, rust-brown where it has flaked off): the paint in patches over rust, orange blooms of fresh
 * rust, soot on the undersides.
 */
const RUSTY_STEEL_GLSL = `
    float paint = smoothstep( 0.3, 0.56, cwFbm( q * vec2( 0.9, 1.8 ) + 5.0 ) );
    vec3 scale = vec3( 0.2, 0.12, 0.07 ) * ( 0.6 + 0.7 * cwFbm( q * 5.3 + 7.0 ) );
    c = mix( scale, c, paint );
    float bloom = smoothstep( 0.74, 0.88, cwFbm( q * 3.1 + 31.0 ) );
    c = mix( c, vec3( 0.3, 0.15, 0.07 ), bloom * 0.45 );
    c *= 1.0 - smoothstep( 0.6, 0.9, -N.y ) * 0.35 * cwFbm( q * 1.3 + 2.0 );`;
/** Sky (environment) light on the v2 structures relative to other materials. */
const SHADE_SKY = 3.2;
/**
 * The structures' extra sky light and bounce glow (emissive) stand in for the daylight that bounces off the road and
 * the walls. At night there is none of it: moonlit concrete and the Jerseys would stay a pale flat grey under the dark
 * trees. `setStructureNight` scales them away with how dark it is, down to this share of the emissive (and the sky
 * light the plain scene gets).
 */
const NIGHT_BOUNCE = 0.1;
interface Fudge {
  m: MeshStandardMaterial;
  emissive: number;
  sky: number;
}
const fudged: Fudge[] = [];
/** 0..1: how dark it is (`Environment.lightNeed`). */
let structureNight = 0;
function applyNight(f: Fudge): void {
  f.m.emissiveIntensity =
    f.emissive * (1 - (1 - NIGHT_BOUNCE) * structureNight);
  f.m.envMapIntensity = f.sky + (Math.min(f.sky, 1) - f.sky) * structureNight;
}
/** Keep `m`'s bounce glow and extra sky light daylight-only (see `NIGHT_BOUNCE`). */
function daylightFudge(
  m: MeshStandardMaterial,
  emissive: number,
  sky: number,
): void {
  const f = { m, emissive, sky };
  fudged.push(f);
  applyNight(f);
}
/** Night level for the structure materials (the game and the viewers call it with `Environment.lightNeed`). */
export function setStructureNight(level: number): void {
  structureNight = level;
  for (const f of fudged) applyNight(f);
}
/**
 * ... on their cast concrete (walls, copings, abutments): less, so a wall in shade is a mid grey about as bright as the
 * Jerseys in front of it (drive video 1:39), not a pale face that outshines them; in the sun it hardly changes.
 */
const CONCRETE_SKY = 2.2;
/** The cast concrete's albedo scale (times the wall / deck vertex colours): darker than the bridges' 0.6 - a cut wall in the
 * sun read as a pale face, half again brighter than the asphalt (drive video 1:39: about as bright as the road). */
const CONCRETE_ALBEDO = 0.35;
/** ... and its bounce light (emissive, times the scan's colour). */
const CONCRETE_BOUNCE = 0.15;
/** A tunnel's soffit and girders: the structures' concrete / painted steel with the light from below (CEILING_BOUNCE). */
let ceilMats:
  { concrete: MeshStandardMaterial; steel: MeshStandardMaterial } | undefined;
function ceilingMaterials() {
  if (ceilMats) return ceilMats;
  const concrete = structureMaterials().concrete.clone();
  concrete.emissive.setRGB(
    TUNNEL_SOFFIT[0],
    TUNNEL_SOFFIT[1],
    TUNNEL_SOFFIT[2],
  );
  concrete.emissiveMap = concrete.map;
  daylightFudge(concrete, CEILING_BOUNCE, CONCRETE_SKY);
  const steel = paintedSteel().clone();
  // (a clone drops the shader patch: the tunnel's own, rusty)
  weatheredSteel(steel, true);
  steel.emissive.setRGB(STRINGER[0], STRINGER[1], STRINGER[2]);
  daylightFudge(steel, GIRDER_BOUNCE, SHADE_SKY);
  return (ceilMats = { concrete, steel });
}

/** Structure builders per tile (stone, concrete, metal, lamps). */
/** Side (m) of the squares the barrier pieces are batched by (`Pieces`): smaller ones cost more in draws than they save. */
const PIECE_CELL = 512;
/**
 * Barrier pieces drawn as copies of one model each - a precast Jersey section, a W-beam panel, a rail post - as they
 * are built: one BatchedMesh per material and `PIECE_CELL` m square (one draw, culled whole, then per piece), a placement
 * (and a tint) per piece, in place of a swept mesh along every run. One batch for the whole map had every piece of it
 * (Glasbach: rails on both sides of 5 km) tested against the view once a pass, 1 ms a frame.
 */
class Pieces {
  private models = new Map<string, BufferGeometry>();
  /** By `<material>:<cell>`. */
  private placed = new Map<
    string,
    {
      mat: 'jersey' | 'rail';
      list: { model: string; at: Matrix4; tint?: RGB }[];
    }
  >();
  /** Model `key` (made by `make` the first time: a builder in the piece's own frame, +X along, +Y up). */
  model(key: string, make: () => Builder): string {
    if (!this.models.has(key)) {
      const b = make();
      const m = b.build(jerseyMaterial());
      this.models.set(key, m.geometry);
    }
    return key;
  }
  /**
   * A piece of model `key` (`len` m long along +X) from p0 to p1 (its +X end), standing upright, its +Z to the left of
   * p0 -> p1 (the frame of a `Row` with tangent (1, 0)); tinted (vertex colour times `tint`).
   */
  place(
    mat: 'jersey' | 'rail',
    key: string,
    len: number,
    p0: [number, number, number],
    p1: [number, number, number],
    tint?: RGB,
  ): void {
    const dx = p1[0] - p0[0];
    const dz = p1[2] - p0[2];
    const L = Math.hypot(dx, dz) || 1;
    const tx = dx / L;
    const tz = dz / L;
    const k = 1 / len;
    const at = new Matrix4().set(
      dx * k,
      0,
      -tz,
      p0[0],
      (p1[1] - p0[1]) * k,
      1,
      0,
      p0[1],
      dz * k,
      0,
      tx,
      p0[2],
      0,
      0,
      0,
      1,
    );
    const cell = `${mat}:${Math.floor(p0[0] / PIECE_CELL)}:${Math.floor(p0[2] / PIECE_CELL)}`;
    let set = this.placed.get(cell);
    if (!set) this.placed.set(cell, (set = { mat, list: [] }));
    set.list.push({ model: key, at, tint });
  }
  build(group: Group): void {
    for (const { mat, list } of this.placed.values()) {
      let vertices = 0;
      let indices = 0;
      for (const key of new Set(list.map((p) => p.model))) {
        const g = this.models.get(key)!;
        vertices += g.attributes.position.count;
        indices += g.index!.count;
      }
      const b = new BatchedMesh(
        list.length,
        vertices,
        indices,
        mat === 'jersey' ? jerseyMaterial() : (railMat ??= guardRailMaterial()),
      );
      b.name = `net:part:${mat}-pieces`;
      b.castShadow = true;
      b.receiveShadow = true;
      farShadowCaster(b);
      // (no per-frame sort: opaque, spread out)
      b.sortObjects = false;
      b.matrixAutoUpdate = false;
      const ids = new Map<string, number>();
      const c = new Color();
      for (const { model, at, tint } of list) {
        let g = ids.get(model);
        if (g === undefined)
          ids.set(model, (g = b.addGeometry(this.models.get(model)!)));
        const id = b.addInstance(g);
        b.setMatrixAt(id, at);
        if (tint) b.setColorAt(id, c.setRGB(tint[0], tint[1], tint[2]));
      }
      b.computeBoundingSphere();
      group.add(b);
    }
  }
}

class Parts {
  private map = new Map<
    string,
    {
      stone: Builder;
      conc: Builder;
      /** Village masonry (`NetworkDef.masonry`, `MASONRY`); `aged` also its walls' top stones. */
      rubble: Builder;
      block: Builder;
      aged: Builder;
      jersey: Builder;
      metal: Builder;
      rail: Builder;
      paint: Builder;
      light: Builder;
      fence: Builder;
      mfence: Builder;
      /** The map's ground fences beside the stage road (`roadFences`): dark green mesh, teal privacy slats. */
      gfence: Builder;
      sfence: Builder;
      /** A tunnel's soffit (concrete) and girders (steel), lit from below. */
      ceil: Builder;
      girder: Builder;
    }
  >();
  /** Name / clearance plates on portal headwalls (one mesh per texture). */
  readonly plates = new Plates();
  /** Jersey sections, W-beam panels and their posts: copies of one model each. */
  readonly pieces = new Pieces();
  at(x: number, z: number) {
    const k = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
    let p = this.map.get(k);
    if (!p)
      this.map.set(
        k,
        (p = {
          stone: new Builder(2),
          conc: new Builder(4),
          rubble: new Builder(2),
          block: new Builder(2),
          aged: new Builder(4),
          jersey: new Builder(4),
          metal: new Builder(4),
          rail: new Builder(8),
          paint: new Builder(4),
          light: new Builder(4),
          fence: new Builder(FENCE_TS),
          mfence: new Builder(FENCE_TS),
          gfence: new Builder(FENCE_TS),
          sfence: new Builder(FENCE_TS),
          ceil: new Builder(4),
          girder: new Builder(4),
        }),
      );
    return p;
  }
  build(group: Group): void {
    const m = {
      // (the bridges' cast concrete: no formwork joints, unlike the structures')
      agedConcrete: bridgeMaterials().concrete,
      ...bridgeMaterials(),
      ...structureMaterials(),
    };
    const glow = new MeshStandardMaterial({
      vertexColors: true,
      emissive: 0xfff2d0,
      emissiveIntensity: 1.6,
      roughness: 0.6,
    });
    const add = (o: Mesh, k: string) => {
      o.name = `net:part:${k}`;
      group.add(o);
    };
    for (const p of this.map.values()) {
      if (!p.stone.empty()) add(p.stone.build(m.stone), 'stone');
      if (!p.conc.empty()) add(p.conc.build(m.concrete), 'conc');
      if (!p.rubble.empty())
        add(p.rubble.build(masonryMaterial('rubble')), 'rubble');
      if (!p.block.empty())
        add(p.block.build(masonryMaterial('block')), 'block');
      if (!p.aged.empty()) add(p.aged.build(m.agedConcrete), 'aged');
      if (!p.jersey.empty()) add(p.jersey.build(jerseyMaterial()), 'jersey');
      if (!p.metal.empty()) add(p.metal.build(m.metal), 'metal');
      if (!p.rail.empty())
        add(p.rail.build((railMat ??= guardRailMaterial())), 'rail');
      if (!p.paint.empty()) add(p.paint.build(paintedSteel()), 'paint');
      if (!p.light.empty()) add(p.light.build(glow), 'light');
      if (!p.ceil.empty())
        add(p.ceil.build(ceilingMaterials().concrete), 'ceil');
      if (!p.girder.empty())
        add(p.girder.build(ceilingMaterials().steel), 'girder');
      if (!p.fence.empty()) {
        const f = p.fence.build(chainLinkMaterial());
        f.castShadow = false;
        add(f, 'fence');
      }
      if (!p.mfence.empty()) {
        const f = p.mfence.build(medianFenceMaterial());
        f.castShadow = false;
        add(f, 'mfence');
      }
      if (!p.gfence.empty()) {
        const f = p.gfence.build(greenFenceMaterial());
        f.castShadow = false;
        add(f, 'gfence');
      }
      if (!p.sfence.empty()) add(p.sfence.build(slatFenceMaterial()), 'sfence');
    }
    this.plates.flush(group);
    this.pieces.build(group);
  }
}

/** A dark green coated chain-link (`roadFences` green) and teal privacy slats (`slatted`). */
let greenFenceMat: MeshStandardMaterial | undefined;
function greenFenceMaterial(): MeshStandardMaterial {
  if (!greenFenceMat) {
    greenFenceMat = chainLinkMaterial().clone();
    greenFenceMat.color.setRGB(0.1, 0.2, 0.15);
    greenFenceMat.metalness = 0;
    greenFenceMat.roughness = 0.9;
  }
  return greenFenceMat;
}
let slatFenceMat: MeshStandardMaterial | undefined;
function slatFenceMaterial(): MeshStandardMaterial {
  return (slatFenceMat ??= new MeshStandardMaterial({
    map: slatFenceTexture(),
    alphaTest: 0.4,
    roughness: 0.85,
    side: DoubleSide,
  }));
}

/** The median fence's chain-link: v1's mesh (cut-wall-mesh.ts) in weathered galvanised grey, not new bright steel. */
let medianFenceMat: MeshStandardMaterial | undefined;
function medianFenceMaterial(): MeshStandardMaterial {
  if (!medianFenceMat) {
    medianFenceMat = chainLinkMaterial().clone();
    medianFenceMat.color.setRGB(...MEDIAN_FENCE_TONE);
    // (dull: little of the sky in it, a dark mesh against it)
    medianFenceMat.metalness = 0.1;
    medianFenceMat.roughness = 0.85;
  }
  return medianFenceMat;
}

interface Frame {
  x: number;
  z: number;
  tx: number;
  tz: number;
  i: number;
  f: number;
  s: number;
  /** The way (its section laterals map to the world through `worldT`: a narrowed stage pavement). */
  w: Way;
}

function frameAt(w: Way, s: number): Frame {
  // (a row on a junction cut: square to the line the junction's mouth and the field end on, `cutAt`)
  const L = w.al.length;
  const onCut =
    (w.cut0 > 0 && Math.abs(s - w.cut0) < 1e-6) ||
    (w.cut1 > 0 && Math.abs(s - (L - w.cut1)) < 1e-6);
  const fr = (onCut ? cutAt : pointAt)(w.al, s, {
    x: 0,
    z: 0,
    tx: 0,
    tz: 0,
  });
  const i = sampleAt(w.al, s);
  const ds = w.al.s[i + 1] - w.al.s[i] || 1;
  const f = Math.min(1, Math.max(0, (s - w.al.s[i]) / ds));
  return { ...fr, i, f, s, w };
}

/** Arc lengths of the rows of a way between s0 and s1: the ends exact, every sample between. */
function rowsBetween(w: Way, s0: number, s1: number): number[] {
  const out = [s0];
  for (let i = 0; i < w.al.n; i++) {
    const s = w.al.s[i];
    if (s > s0 + 0.3 && s < s1 - 0.3) out.push(s);
  }
  out.push(s1);
  return out;
}

/**
 * Within this of the stage road (m) the city is drawn in full; past it (side streets, the blocks behind) with less
 * precision where nothing shows: bigger triangles on flat paving, fewer rows on straight even streets.
 */
export const STAGE_NEAR = 30;
const STAGE_CELL = 32;
const stageCells = new WeakMap<Network, Map<number, number[]>>();
/** (x, z) lies over STAGE_NEAR m from the stage road. */
export function farFromStage(net: Network, x: number, z: number): boolean {
  let cells = stageCells.get(net);
  if (!cells) {
    cells = new Map();
    const al = net.stage.al;
    for (let i = 0; i < al.n; i++) {
      const k = cellKey(
        Math.floor(al.x[i] / STAGE_CELL),
        Math.floor(al.z[i] / STAGE_CELL),
      );
      let l = cells.get(k);
      if (!l) cells.set(k, (l = []));
      l.push(al.x[i], al.z[i]);
    }
    stageCells.set(net, cells);
  }
  const cx = Math.floor(x / STAGE_CELL);
  const cz = Math.floor(z / STAGE_CELL);
  const r2 = STAGE_NEAR * STAGE_NEAR;
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) {
      const l = cells.get(cellKey(cx + i, cz + j));
      if (!l) continue;
      for (let k = 0; k < l.length; k += 2) {
        const dx = l[k] - x;
        const dz = l[k + 1] - z;
        if (dx * dx + dz * dz < r2) return false;
      }
    }
  return true;
}

/** Past STAGE_NEAR, a way's rows are this far apart at most (m)... */
const FAR_ROW_MAX = 10;
/** ...where the rows dropped lie on the straight line between those kept: in plan (m) and in height (m, under the
 * paint's lift: lines sampled on the true surface stay over the drawn one). */
const FAR_ROW_PLAN = 0.03;
const FAR_ROW_RISE = 0.003;

/**
 * Way w's rows `ss` with those that show nothing dropped: past STAGE_NEAR from the stage road, where no other road,
 * plaza or merge is near, and its pavement edges, kerbs and sidewalks run straight and even between the rows kept.
 */
function thinRows(
  net: Network,
  field: NetField,
  w: Way,
  ss: number[],
): number[] {
  if (w.stage || w.gore || w.merge0 || w.merge1 || scaled(w) || ss.length < 3)
    return ss;
  const sec = w.sec;
  const outL = sec.paveL + sec.left.reduce((a, e) => a + e.w, 0);
  const outR = sec.paveR + sec.right.reduce((a, e) => a + e.w, 0);
  const ts = [-outR - 2, -outR, -sec.paveR, 0, sec.paveL, outL, outL + 2];
  const rows = ss.map((s) => {
    const fr = frameAt(w, s);
    const pts = ts.map((t) => {
      const [x, z] = lat(fr, t);
      return [x, net.surfaceAt(w, fr.i, fr.f, t), z];
    });
    // (as waySurface's `clear` per kerb / sidewalk, at each pavement edge's skirt toe and beyond the section)
    const probes: number[] = [ts[0], ts[ts.length - 1], 0];
    for (const [sg, els, pave] of [
      [1, sec.left, sec.paveL],
      [-1, sec.right, sec.paveR],
    ] as const) {
      let u = pave;
      probes.push(sg * (pave + SKIRT_W));
      for (const el of els) {
        probes.push(sg * (u + el.w / 2));
        u += el.w;
      }
    }
    const quiet =
      farFromStage(net, fr.x, fr.z) &&
      probes.every((t) => {
        const [x, z] = lat(fr, t);
        const h = net.surfaceAt(w, fr.i, fr.f, t);
        return (
          !field.pavedByOther(x, z, h, w, 0.2, 1.5) &&
          field.plazaDrawn(x, z, 0) === undefined
        );
      });
    // (what else a row decides: its pavement, each side's skirt open or not, a wall or deck there; and no face down
    // to lower land beside it - `slabSkirt`, `kerbFace` - whose foot follows the land row by row)
    let mat = net.pavementAt(w, fr.i) === 'concrete' ? '1' : '0';
    let faced = false;
    const k = fr.f < 0.5 ? fr.i : Math.min(w.al.n - 1, fr.i + 1);
    for (const left of [true, false]) {
      const sg = left ? 1 : -1;
      const els = left ? sec.left : sec.right;
      const pave = left ? sec.paveL : sec.paveR;
      mat += `${w.wall[left ? 0 : 1][k]}${w.st[k]}`;
      let t: number;
      let top: number;
      if (els[0]?.kind === 'kerb') {
        t = sg * (pave + els[0].w);
        top = net.surfaceAt(w, fr.i, fr.f, t);
      } else {
        const row = skirtRow(net, field, w, s, left);
        mat += row.open ? 'o' : 'c';
        if (!row.open) continue;
        t = sg * (pave + SKIRT_W);
        top = row.toe[1];
      }
      const [x, z] = lat(fr, t);
      const land = faceLand(field, fr, x, z, sg);
      if (top - Math.max(top - FACE_MAX, Math.min(top, land - 0.05)) > 0.1)
        faced = true;
    }
    return { s, pts, quiet: quiet && !faced, mat };
  });
  const out = [ss[0]];
  let a = 0;
  while (a < rows.length - 1) {
    // (the furthest row c from a with every row between quiet and on the line a-c)
    let c = a + 1;
    for (let n = a + 2; n < rows.length; n++) {
      if (rows[n].s - rows[a].s > FAR_ROW_MAX) break;
      // (every row of the span quiet, its ends too: a junction mouth, a taper or a skipped piece ends a span)
      const b = n - 1;
      if (
        !rows[a].quiet ||
        !rows[n].quiet ||
        !rows[b].quiet ||
        rows[b].mat !== rows[a].mat ||
        rows[n].mat !== rows[a].mat
      )
        break;
      let ok = true;
      for (let m = a + 1; m < n && ok; m++) {
        const f = (rows[m].s - rows[a].s) / (rows[n].s - rows[a].s);
        for (let q = 0; q < ts.length && ok; q++) {
          const [ax, ay, az] = rows[a].pts[q];
          const [nx, ny, nz] = rows[n].pts[q];
          const [mx, my, mz] = rows[m].pts[q];
          ok =
            Math.hypot(ax + (nx - ax) * f - mx, az + (nz - az) * f - mz) <=
              FAR_ROW_PLAN && Math.abs(ay + (ny - ay) * f - my) <= FAR_ROW_RISE;
        }
      }
      if (!ok) break;
      c = n;
    }
    out.push(rows[c].s);
    a = c;
  }
  return out;
}

const lat = (fr: Frame, t0: number): [number, number] => {
  const t = scaled(fr.w) ? worldT(fr.w, fr.i, fr.f, t0) : t0;
  return [fr.x + fr.tz * t, fr.z - fr.tx * t];
};

/** The verge between the foot and a cut wall on the surveyed line at frame fr (m, `Way.wallOut`). */
function vergeAt(fr: Frame, side: 0 | 1): number {
  const o = fr.w.wallOut?.[side];
  if (!o) return 0;
  const a = o[Math.min(o.length - 1, fr.i)];
  const b = o[Math.min(o.length - 1, fr.i + 1)];
  return a + (b - a) * fr.f;
}

/**
 * World shift of a side's section elements at frame fr (0 unless the pavement is narrowed: its edge and everything
 * beyond move in by pave * (1 - k)): one-sided strips sweep rows moved by it (`rowOf`).
 */
function sideShift(fr: Frame, side: 0 | 1): number {
  const w = fr.w;
  if (!scaled(w)) return 0;
  const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
  return (side === 0 ? -1 : 1) * pave * (1 - scaleAt(w, fr.i, fr.f, side));
}

/** A sweep row at frame fr, height y, moved `shift` m sideways (`sideShift`), half width hw. */
function rowOf(fr: Frame, y: number, shift = 0, hw = 0): Row {
  return {
    x: fr.x + fr.tz * shift,
    z: fr.z - fr.tx * shift,
    y,
    tx: fr.tx,
    tz: fr.tz,
    d: fr.s,
    hw,
  };
}

export function* netMeshJob(
  world: World,
  capture?: { key: number; pts: StreetSpacePoints }[],
): Generator<void, Group | undefined> {
  const net = world.gen.net;
  const field = world.gen.netField;
  if (!net || !field) return undefined;
  const group = new Group();
  group.name = 'net';
  const tiles = new Tiles();
  const parts = new Parts();
  let n = 0;
  for (const w of net.ways) {
    if (w.internal) continue;
    if (w.tpl.footpath && net.stageRibbon) trailRibbon(world, field, w, tiles);
    waySurface(net, field, w, tiles, mouthOf(world, w));
    wayPaint(net, field, w, tiles);
    deckJoints(net, field, w, tiles);
    turnArrows(net, field, w, tiles);
    walls(net, field, w, parts, tiles);
    hallColumns(net, w, parts);
    decks(net, field, w, parts);
    medianDecks(net, w, parts);
    pairSlabs(net, w, parts);
    tunnel(net, field, w, parts, tiles);
    barriers(net, field, w, parts);
    wallAprons(net, field, w, parts, tiles);
    cutVerges(net, field, w, parts);
    if (w.stage) {
      roadFences(net, field, w, parts);
      laneBars(net, w, tiles);
    }
    if (++n % 20 === 0) yield;
  }
  if (net.stageOnNetwork) stageLines(world, net, field, tiles);
  for (const b of net.bridges) surveyedBridge(net, field, b, parts, tiles);
  for (const o of archOpenings(net, field)) stoneArch(net, field, o, parts);
  if (net.goreHatch) goreHatches(net, field, tiles);
  for (const m of net.stageMouths) mouthSurface(net, field, m, tiles);
  for (const j of net.junctions) {
    // (a junction inside a survey plaza: the plaza is its paving and has the crosswalks; its stop bars on the plaza)
    if (j.plaza) {
      crossings(net, field, j, tiles, true);
      continue;
    }
    // (a crossing of forest tracks or footpaths alone is no paving: the bare land, or the trails' own ribbons, `trailRibbon`)
    if (unpaved(j)) continue;
    junctionSurface(
      field,
      j,
      tiles,
      parts,
      j.mouth ? mouthTexture(world, j) : sideJunctionTexture(j),
      j.mouth ? mouthTextures(world, j).stage : undefined,
    );
    // (a stage mouth has the map's own lines; a through road's mouth its crosswalk, `throughJunctions`)
    if (!j.mouth || j.mouth.host) crossings(net, field, j, tiles);
    if (++n % 20 === 0) yield;
  }
  for (const c of net.channels) channelSurface(field, c, tiles);
  for (const pl of net.plazas) plazaSurface(net, field, pl, tiles);
  for (const u of net.under)
    underSurface(
      net,
      field,
      u,
      tiles,
      capture ? undefined : world.streetSpace,
      capture,
      world.streetSpaceStats,
    );
  underMedians(net, field, tiles);
  for (const pk of net.parks) parkMesh(field, pk, tiles, parts);
  for (const b of net.beds) raisedBed(field, b, tiles, parts, net.village);
  const pads = net.medianPads.map(
    (pad) => [pad.at, medianPad(field, pad.at, tiles, pad.rise)] as const,
  );
  medianBed(net, field, tiles, pads);
  bikeLanes(net, tiles);
  paintedMedians(net, field, tiles);
  paintedGores(net, field, tiles);
  kerbedIslands(net, field, tiles);
  for (const sh of net.shoulders) shoulderDirt(field, sh, tiles);
  tiles.build(group);
  parts.build(group);
  // each caster's own shadow-pass material (three's shared one switches program by draw order: the double-sided
  // railings' variant first compiled mid-stage, a 0.3-1.8 s stall at ~925 m)
  for (const o of group.children) {
    const m = o as Mesh;
    if (m.isMesh && m.castShadow && !m.customDepthMaterial)
      m.customDepthMaterial = plainDepthMaterial(m.material as Material);
  }
  return group;
}

// --- way sections ----------------------------------------------------------------------------------------------------

/** The network's own (world-tiled) material of each paving in the list (`props.ts`). */
const NET_MAT: Partial<Record<SurfacingId, MatId>> = {
  asphalt: 'asphalt',
  asphalt_hw: 'highway',
  stage: 'stage',
  concrete: 'concrete_pave',
};

/** Way `w`'s paving at s (m along it; default its middle), from its property track (roads 2.5, `props.ts`). */
const pavingAt = (w: Way, s = w.al.length / 2) =>
  SURFACINGS[w.props.at(s).material];

/** ... as one of the network's own materials (a way in a map road tile: asphalt under it). */
function pavedMat(w: Way, s?: number): MatId {
  if (w.stage || w.stageLook) return 'stage';
  return NET_MAT[pavingAt(w, s).id] ?? 'asphalt';
}

/**
 * ... as a map road tile laid across the pavement (the map's own v1 tiles under its stage ribbon, `stageRibbon`: the
 * village tarmac, a city map's street asphalt - `Network.resolveProps`; any way a `setProps` span gives one), not the
 * network's street asphalt; undefined = none.
 */
function sideTexture(w: Way, s?: number): RoadTexture | undefined {
  if (w.stage) return undefined;
  return pavingAt(w, s).tile as RoadTexture | undefined;
}

/**
 * A side way with a stage mouth (`Junction.mouth`) in a v1 tile that fades into junction asphalt (`MOUTH_TEX`): the
 * mouth's asphalt and the weight it has at a point (road-mesh.ts `mouthBlendAt`) - one surface from the stage road
 * through the mouth onto the way, no seam at its cut (the hotel lane, Vodno 448 m).
 */
function mouthOf(
  world: World,
  w: Way,
): { tex: RoadTexture; at: (x: number, z: number) => number } | undefined {
  const net = world.gen.net;
  if (!net?.stageRibbon) return undefined;
  const j = net.junctions.find((q) => q.mouth?.way === w);
  if (!j?.mouth) return undefined;
  // (its paving at the mouth's end)
  const tex = sideTexture(w, j.mouth.atEnd ? w.al.length : 0);
  if (!tex || !MOUTH_TEX.has(tex)) return undefined;
  const to = mouthTexture(world, j);
  if (!to) return undefined;
  // (a through road's mouth, `throughJunctions`, is that road's own tile: nothing to fade into)
  if (j.mouth.host) return undefined;
  return {
    tex: to,
    at: (x, z) => mouthBlendAt(world, x, z),
  };
}

/**
 * A stage mouth's paving: the junction asphalt the stage ribbon blends into there (road-mesh.ts `junctionMouths`), and
 * the stage road's own tile there (its material carries that asphalt by world XZ, as the ribbon's does).
 */
function mouthTexture(world: World, j: Junction): RoadTexture | undefined {
  return mouthTextures(world, j).junction;
}
function mouthTextures(
  world: World,
  j: Junction,
): { stage?: RoadTexture; junction?: RoadTexture } {
  const host = j.mouth?.host?.[0];
  if (host) {
    // (a through road's mouth, `throughJunctions`: that road's tile where the two meet)
    const at = sideTexture(
      host,
      host.nodes[1] === j.nodes[0].id ? host.al.length : 0,
    );
    // (laid by world XZ like a side junction's pad, `sideJunctionTexture`: one asphalt with the road, no pad showing)
    return { junction: at };
  }
  const q = newRoadQuery();
  world.road.query((j.minX + j.maxX) / 2, (j.minZ + j.maxZ) / 2, q);
  // (the stage road's paving there, from its track)
  const at = world.gen.net!.stage.props.at(q.found ? q.along : 0).material;
  return {
    stage: at as RoadTexture,
    junction: (junctionOf(at) ?? 'road_tarmac_junction') as RoadTexture,
  };
}

/**
 * Under the map's own stage ribbon a junction of side ways is paved in the v1 tile of the road running through it
 * (`sideTexture`: the tile most of its arms share, the widest arm's on a tie; a lane laid with the stage road first), not
 * the network's junction asphalt: the side ways and their junctions read as one road, as on the v1 map (446 m: the
 * hotel lane's dark asphalt through the T, the town street ending on it).
 */
function sideJunctionTexture(j: Junction): RoadTexture | undefined {
  const votes = new Map<RoadTexture, number>();
  for (const a of j.arms) {
    // (each arm's paving at its end on the junction)
    const tex = sideTexture(a.way, a.atEnd ? a.way.al.length : 0);
    if (!tex) continue;
    if (a.way.tpl.stageTarmac) return tex;
    const w = a.way.sec.paveL + a.way.sec.paveR;
    votes.set(tex, (votes.get(tex) ?? 0) + 1000 + w);
  }
  let best: RoadTexture | undefined;
  let score = -Infinity;
  for (const [tex, s] of votes)
    if (s > score) {
      score = s;
      best = tex;
    }
  return best;
}

/** Rows of a trail ribbon every this many m (`trailRibbon`): its end stops this close to a road's pavement. */
const TRAIL_STEP = 0.5;
/** A trail's ribbon reaches on from its end towards the stage road's edge at most this far (m). */
const TRAIL_REACH = 3;

/**
 * Under the map's own stage ribbon (`stageRibbon`) a footpath (`Template.footpath`, terrain only) gets the v1 map's trail
 * ribbon (road-mesh.ts: the gravel shader's trodden earth tread, u + 2) lying 3 cm over the land: the dirt splat alone
 * did not show on the bare forest floor. It stops at any road's pavement or sidewalk (`roadPaved`), and from an end just off the
 * stage road (its node pushed off the edge, network.ts `clearNodes`) it reaches on to the stage edge, as v1's does.
 */
function trailRibbon(
  world: World,
  field: NetField,
  w: Way,
  tiles: Tiles,
): void {
  const L = w.al.length;
  if (L < 0.5) return;
  const hf = world.analytic;
  const q = newRoadQuery();
  const hw = w.tpl.laneW / 2;
  // (centre points: x, z, tx, tz, distance along)
  const pts: number[][] = [];
  const n = Math.max(1, Math.ceil(L / TRAIL_STEP));
  for (let k = 0; k <= n; k++) {
    const fr = pointAt(w.al, (L * k) / n, { x: 0, z: 0, tx: 0, tz: 0 });
    pts.push([fr.x, fr.z, fr.tx, fr.tz, (L * k) / n]);
  }
  const offStage = (x: number, z: number) => {
    world.road.query(x, z, q);
    return !q.found || q.distance > q.halfWidth;
  };
  for (const atEnd of [false, true]) {
    const e = pts[atEnd ? pts.length - 1 : 0];
    world.road.query(e[0], e[1], q);
    if (!q.found || q.distance - q.halfWidth > TRAIL_REACH) continue;
    const sg = atEnd ? 1 : -1;
    for (let d = TRAIL_STEP; d <= TRAIL_REACH; d += TRAIL_STEP) {
      const x = e[0] + e[2] * sg * d;
      const z = e[1] + e[3] * sg * d;
      if (!offStage(x, z)) break;
      const p = [x, z, e[2], e[3], e[4] + sg * d];
      if (atEnd) pts.push(p);
      else pts.unshift(p);
    }
  }
  // (two trails crossing: each a few mm over the other, no flicker between their treads)
  const lift = 0.03 + 0.004 * (w.index % 4);
  const tl = texLength('road');
  const acc = tiles.at('road:road', pts[0][0], pts[0][1]);
  const across = [-1, -1 / 3, 1 / 3, 1];
  let prev: number[] | undefined;
  for (const [cx, cz, tx, tz, s] of pts) {
    const ok = across.every(
      (a) => !field.roadPaved(cx + tz * a * hw, cz - tx * a * hw, true),
    );
    if (!ok) {
      prev = undefined;
      continue;
    }
    const row = across.map((a) => {
      const x = cx + tz * a * hw;
      const z = cz - tx * a * hw;
      return acc.v(x, hf.height(x, z) + lift, z, 2 + (1 - (a + 1) / 2), s / tl);
    });
    if (prev)
      for (let c = 0; c + 1 < row.length; c++)
        acc.quad(prev[c], prev[c + 1], row[c], row[c + 1]);
    prev = row;
  }
}

function waySurface(
  net: Network,
  field: NetField,
  w: Way,
  tiles: Tiles,
  /** Its stage mouth's junction asphalt and weight by point (`mouthOf`): the way fades into it there. */
  mouth?: { tex: RoadTexture; at: (x: number, z: number) => number },
): void {
  const L = w.al.length;
  const s0 = w.cut0;
  const s1 = L - w.cut1;
  if (s1 - s0 < 0.4) return;
  const ss = thinRows(net, field, w, rowsBetween(w, s0, s1));
  const rowAt = (c: number) => {
    if (c <= s0 + 0.3 || c >= s1 - 0.3) return;
    const k = ss.findIndex((v) => v >= c);
    if (Math.abs(ss[k] - c) < 0.3) ss[k] = c;
    else if (k > 0 && Math.abs(ss[k - 1] - c) < 0.3) ss[k - 1] = c;
    else ss.splice(k, 0, c);
  };
  // (a row where the way's paving changes along it, `props.ts`: each stretch its own mesh, the change square across)
  for (const sp of w.props.spans)
    if (w.props.at(sp.from - 0.01).material !== sp.props.material)
      rowAt(sp.from);
  // (... and where a mouth on its edge begins and ends, `throughJunctions`: its kerb and sidewalk stop exactly there)
  for (const g of w.mouthGaps ?? []) {
    rowAt(g.from);
    rowAt((g.from + g.to) / 2);
    rowAt(g.to);
  }
  const sec = w.sec;
  const frames = ss.map((s) => frameAt(w, s));
  const mid = frames[frames.length >> 1];
  const els = (left: boolean) => (left ? sec.left : sec.right);
  // (a mouth on its edge, `Way.mouthGaps`, or a car park, `pavedLots`: the stretch between rows k and k + 1 / row k
  // lies in the opening)
  const gapped = (k: number, left: boolean, row = false) => {
    if (net.pavedLots.length && els(left)[0]) {
      const fr = frames[k];
      const to = row ? fr : frames[k + 1];
      const t =
        (left ? sec.paveL : -sec.paveR) + (left ? 0.5 : -0.5) * els(left)[0].w;
      const [x0, z0] = lat(fr, t);
      const [x1, z1] = lat(to, t);
      if (field.onLot((x0 + x1) / 2, (z0 + z1) / 2)) return true;
    }
    if (!w.mouthGaps) return false;
    const s = row ? frames[k].s : (frames[k].s + frames[k + 1].s) / 2;
    return w.mouthGaps.some(
      (g) => g.left === left && s > g.from + 0.01 && s < g.to - 0.01,
    );
  };
  if (w.tpl.pave === 'gravel') {
    gravelSurface(net, w, s0, s1, tiles);
    return;
  }
  // (`stageRibbon`: the map's own stage ribbon is the stage's pavement, road-mesh.ts)
  if (w.tpl.pave !== 'terrain' && !(w.stage && net.stageRibbon)) {
    // pavement columns (crown at 0, every <= 3.5 m)
    const cols: number[] = [];
    const span = sec.paveL + sec.paveR;
    const nc = Math.max(2, Math.ceil(span / 3.5));
    for (let k = 0; k <= nc; k++) cols.push(-sec.paveR + (span * k) / nc);
    if (!sec.oneway && !cols.some((c) => Math.abs(c) < 0.05)) {
      cols.push(0);
      cols.sort((a, b) => a - b);
    }
    // the pavement of each stretch between two rows: the map's (`pavement`, by stage station), else the way's own
    // there (its property track, `props.ts`: one of the network's pavings, or a map road tile - u across the pavement,
    // 0 = left edge, v along it - fading into its stage mouth's junction asphalt); a way crossing a change is split
    // into one mesh per material at the row
    const texOf = new Map<MatId, RoadTexture | undefined>();
    const own = (s: number): MatId => {
      const tex = sideTexture(w, s);
      const m: MatId = !tex
        ? pavedMat(w, s)
        : mouth
          ? `roadj:${tex}>${mouth.tex}`
          : `road:${tex}`;
      texOf.set(m, tex);
      return m;
    };
    const base = own((s0 + s1) / 2);
    const matOf = (fr: Frame, to: Frame): MatId =>
      net.pavementAt(w, fr.i) === 'concrete'
        ? 'concrete_pave'
        : w.props.uniform
          ? base
          : own((fr.s + to.s) / 2);
    const acc = tiles.at(base, mid.x, mid.z);
    // a merging way is stitched to its host's pavement edge: its columns inside the host move onto the edge (at the
    // host's surface), so the ramp's own pavement is exactly the part outside the host - no seam, no double edge
    const near = new Map<number, Projection>();
    const hostAt = (fr: Frame) => {
      const host =
        w.merge0 && fr.s < MERGE_STITCH
          ? w.into[0]
          : w.merge1 && L - fr.s < MERGE_STITCH
            ? w.into[1]
            : null;
      if (!host) return undefined;
      net.nearLines(fr.x, fr.z, 30, near, (q) => q !== host);
      const p = near.get(host.index);
      if (!p || p.s < host.cut0 || p.s > host.al.length - host.cut1)
        return undefined;
      // the host's near edge along this frame's cross line (`hostEdgeAcross`: on its surveyed width, `worldT`)
      const e = hostEdgeAcross(net, host, p, fr.tx, fr.tz);
      return e && { sg: e.sg, edge: e.u, hEdge: e.h };
    };
    // row points (x, h, z, u, v per column), then their vertices in each material's mesh (made on first use)
    // (a way with a gore has one more column per side: its pavement edge, or out on its host's edge over the gore
    // wedge - paved, no verge between the two roads)
    const colsX = w.gore ? [-Infinity, ...cols, Infinity] : cols;
    const pts: number[][] = frames.map((fr) => {
      const r: number[] = [];
      const h0 = hostAt(fr);
      for (const tc of colsX) {
        const g = Number.isFinite(tc)
          ? undefined
          : goreAt(w, fr.i, fr.f, tc > 0);
        const t0 = Number.isFinite(tc) ? tc : tc > 0 ? sec.paveL : -sec.paveR;
        let t = t0;
        let h: number;
        if (h0 && h0.sg * (t0 - h0.edge) > 0) {
          // (a little under the host's edge: no hairline between the two meshes; the host draws over it)
          t = h0.edge + h0.sg * MERGE_UNDERLAP;
          h = h0.hEdge - 0.02;
        } else if (g) {
          // (under the host's edge where it reaches it; at the island's nose its own edge on the land)
          t = Math.sign(t0) * (g.u + (g.nose ? 0 : MERGE_UNDERLAP));
          h = g.h - (g.nose ? 0 : 0.02);
        } else h = net.surfaceAt(w, fr.i, fr.f, t);
        const [x, z] = lat(fr, t);
        // (u of the network's world-tiled pavings, then of a tile laid edge to edge)
        r.push(
          x,
          h,
          z,
          t / TEX,
          0.5 - (t >= 0 ? t / sec.paveL : t / sec.paveR) / 2,
        );
      }
      return r;
    });
    const rowsIn = new Map<Acc, number[][]>();
    const rowOfIn = (a: Acc, m: MatId, k: number): number[] => {
      let rows = rowsIn.get(a);
      if (!rows) rowsIn.set(a, (rows = []));
      if (!rows[k]) {
        const p = pts[k];
        const tex = texOf.get(m);
        const v0 = frames[k].s / (tex ? texLength(tex) : TEX);
        rows[k] = colsX.map((_, c) => {
          const v = a.v(
            p[c * 5],
            p[c * 5 + 1],
            p[c * 5 + 2],
            p[c * 5 + (tex ? 4 : 3)],
            v0,
          );
          if (mouth) a.jw[v] = mouth.at(p[c * 5], p[c * 5 + 2]);
          return v;
        });
      }
      return rows[k];
    };
    for (let k = 0; k + 1 < frames.length; k++) {
      const m = matOf(frames[k], frames[k + 1]);
      const a = m === base ? acc : tiles.at(m, mid.x, mid.z);
      const r0 = rowOfIn(a, m, k);
      const r1 = rowOfIn(a, m, k + 1);
      for (let c = 0; c + 1 < colsX.length; c++)
        a.quad(r0[c], r0[c + 1], r1[c], r1[c + 1]);
    }
    // the slab's side (road-slab.ts rules): a kerbless pavement edge drops SKIRT_DEPTH, SKIRT_W out, into the verge
    // (NetField.meshSink lowers the drawn verge there); none where its toe lies on another way's pavement
    for (const side of [0, 1] as const) {
      const els = side === 0 ? sec.left : sec.right;
      if (els[0]?.kind === 'kerb') {
        kerbFace(
          net,
          field,
          w,
          frames,
          side === 0,
          els[0].w,
          tiles.at('kerb', mid.x, mid.z),
          (k) => gapped(k, side === 0),
        );
        continue;
      }
      slabSkirt(
        net,
        field,
        w,
        frames,
        side === 0,
        acc,
        tiles.at('kerb', mid.x, mid.z),
      );
    }
    edgeKerb(
      net,
      field,
      w,
      frames,
      tiles.at('edgeKerb', mid.x, mid.z),
      tiles.at('kerbDirt', mid.x, mid.z),
      tiles.at('vergeDirt', mid.x, mid.z),
    );
  }
  // kerbs, sidewalks - not where another road's pavement lies (a street's sidewalk never crosses a ramp lane), nor on
  // a plaza's paving (its surveyed islands stand there: a street's sidewalk end would stand loose on the plaza)
  const clear = (k: number, t0: number, t1: number) => {
    const fr = frames[k];
    const [x, z] = lat(fr, (t0 + t1) / 2);
    const h = net.surfaceAt(w, fr.i, fr.f, (t0 + t1) / 2);
    // (the way it carries on as through a T, `joinThrough`, is the same road: its end row is this way's own)
    const other = field.pavedByOther(x, z, h, w, 0.2, 1.5);
    return (
      (!other || net.sameRoad(w, other)) &&
      // (nor in a mouth on this way's edge, `throughJunctions`: the road joining it is paved through them)
      !(net.mouthHosts.has(w) && field.mouthOn(w, x, z)) &&
      field.plazaDrawn(x, z, 0) === undefined &&
      // (nor on the survey's roadbed: the street space paves it as the street it is - but not by a parkway, where the
      // street space is clipped back, `streetSpacePoints`)
      !(
        field.roadbed(x, z) &&
        field.parkwayCorridor(x, z) <= -CORRIDOR_RISE_REACH
      )
    );
  };
  for (const side of [0, 1] as const) {
    const sg = side === 0 ? 1 : -1;
    const els = side === 0 ? sec.left : sec.right;
    let u = side === 0 ? sec.paveL : sec.paveR;
    for (const e of els) {
      const t0 = sg * u;
      const t1 = sg * (u + e.w);
      if (e.kind === 'kerb') {
        const acc = tiles.at('kerb', mid.x, mid.z);
        // face (from the pavement edge up) + top
        const face: number[][] = [];
        const top: number[][] = [];
        for (const fr of frames) {
          const [x0, z0] = lat(fr, t0);
          const [x1, z1] = lat(fr, t1);
          const base = net.surfaceAt(w, fr.i, fr.f, sg * (u - 0.001));
          const h = base + e.rise;
          face.push([
            acc.v(x0, base - 0.02, z0, fr.s / 2, 0, 0.9),
            acc.v(x0, h, z0, fr.s / 2, e.rise, 0.95),
          ]);
          top.push([
            acc.v(x0, h, z0, fr.s / 2, 0, 1),
            acc.v(x1, h, z1, fr.s / 2, 0.2, 1),
          ]);
        }
        for (let k = 0; k + 1 < frames.length; k++) {
          if (!clear(k, t0, t1) || !clear(k + 1, t0, t1)) continue;
          if (gapped(k, side === 0)) continue;
          const [a, b] = side === 0 ? [0, 1] : [1, 0];
          acc.quad(face[k][a], face[k][b], face[k + 1][a], face[k + 1][b]);
          acc.quad(top[k][a], top[k][b], top[k + 1][a], top[k + 1][b]);
        }
      } else if (e.kind === 'sidewalk') {
        const acc = tiles.at('sidewalk', mid.x, mid.z);
        const rows: number[][] = [];
        for (const fr of frames) {
          const r: number[] = [];
          for (const t of [t0, t1]) {
            const [x, z] = lat(fr, t);
            r.push(
              acc.v(
                x,
                net.surfaceAt(w, fr.i, fr.f, t),
                z,
                t / SIDEWALK_TEX,
                fr.s / SIDEWALK_TEX,
              ),
            );
          }
          rows.push(r);
        }
        for (let k = 0; k + 1 < frames.length; k++) {
          if (!clear(k, t0, t1) || !clear(k + 1, t0, t1)) continue;
          if (gapped(k, side === 0)) continue;
          const [a, b] = side === 0 ? [0, 1] : [1, 0];
          acc.quad(rows[k][a], rows[k][b], rows[k + 1][a], rows[k + 1][b]);
        }
        // (its edge drop only where the strip itself is drawn)
        skirt(
          net,
          w,
          frames,
          t1,
          0.3,
          acc,
          side === 0,
          (k) => clear(k, t0, t1) && !gapped(k, side === 0, true),
        );
      }
      u += e.w;
    }
  }
}

/** Gravel ribbon rows along a surveyed stage / another gravel way (m) and the most column spacing across it (m). */
const GRAVEL_ROW_STAGE = 0.5;
const GRAVEL_ROW = 1;
const GRAVEL_COL = 0.45;
/** How far the ribbon reaches past the gravel's edge into the verge, where its stones thin out (m). */
const GRAVEL_OUT = 0.4;
/** Metres of road per gravel texture v (gravel-road.ts GR_TEXLEN). */
const GRAVEL_TEX = 7;

/**
 * A gravel way's ribbon (the terrain's own gravel, world/gravel-road.ts): rows every GRAVEL_ROW(_STAGE) m, columns
 * every GRAVEL_COL m out to GRAVEL_OUT past each edge, each vertex on the way's surface (on a surveyed stage its relief:
 * tracks, ridge, edge stones, washboard, potholes - the shape the physics drives). Its wheel tracks follow the stage's driven
 * line (`RoadRelief.line`), the same the relief's tracks lie on.
 */
function gravelSurface(
  net: Network,
  w: Way,
  s0: number,
  s1: number,
  tiles: Tiles,
): void {
  const rel = w.relief;
  // (a side road's end on the stage road's edge: its mouth is drawn from here on, `mouthSurface`)
  for (const m of net.stageMouths)
    if (m.way === w) {
      if (m.atEnd) s1 = Math.min(s1, w.al.length - m.start);
      else s0 = Math.max(s0, m.start);
    }
  if (s1 - s0 < 0.4) return;
  const side = rel ? undefined : sideStone(net);
  const step = rel ? GRAVEL_ROW_STAGE : GRAVEL_ROW;
  const nr = Math.max(1, Math.ceil((s1 - s0) / step));
  const sec = w.sec;
  let widest = 0;
  for (let i = 0; i < w.al.n; i++)
    widest = Math.max(widest, (sec.paveL + sec.paveR) * scaleAt(w, i));
  const nc = Math.max(4, Math.ceil((widest + 2 * GRAVEL_OUT) / GRAVEL_COL));
  // one ribbon piece per tile it starts in (rows shared at the joins: no crack)
  let acc: GravelAcc | undefined;
  let prev: number[] | undefined;
  let prevRow: number[] | undefined;
  for (let r = 0; r <= nr; r++) {
    const s = Math.min(s1, s0 + r * step);
    const fr = frameAt(w, s);
    const k = scaleAt(w, fr.i, fr.f);
    const hl = sec.paveL * k;
    const hr = sec.paveR * k;
    const line = rel ? rel.r.lineAt(s * rel.k) : 0;
    const span = hl + hr + 2 * GRAVEL_OUT;
    const a = tiles.gravel(fr.x, fr.z, rel, side);
    const row: number[] = [];
    for (let c = 0; c <= nc; c++) {
      const u = c / nc;
      const tw = -(hr + GRAVEL_OUT) + u * span;
      const ts = sectionT(w, fr.i, fr.f, tw);
      const h = net.surfaceAt(w, fr.i, fr.f, ts);
      row.push(
        fr.x + fr.tz * tw,
        h,
        fr.z - fr.tx * tw,
        // (u: 0 = right edge of the ribbon, 1 = left; the fade's 0.075 of it lies about GRAVEL_OUT past the edge)
        0.012 + 0.976 * u,
        s / GRAVEL_TEX,
        tw - line,
        (tw >= 0 ? hl : hr) - Math.abs(tw),
        line,
      );
    }
    if (a !== acc) {
      // a new piece: repeat the last row in it, so the pieces join
      acc = a;
      prevRow = prev ? acc.row(prev, nc) : undefined;
    }
    const cur = acc.row(row, nc);
    if (prevRow)
      for (let c = 0; c < nc; c++)
        acc.quad(prevRow[c], prevRow[c + 1], cur[c], cur[c + 1]);
    prevRow = cur;
    prev = row;
  }
}

/** A gravel ribbon piece: position, uv and the wheel-track frame `grX` (gravel-road.ts) per vertex. */
class GravelAcc {
  constructor(
    private relief?: GravelRelief,
    private stone?: GravelStone,
  ) {}
  pos: number[] = [];
  uv: number[] = [];
  grX: number[] = [];
  idx: number[] = [];
  /** Adds a row of vertices (8 values each: x, y, z, u, v, grX); returns their indices. */
  row(vals: number[], nc: number): number[] {
    const out: number[] = [];
    for (let c = 0; c <= nc; c++) {
      const o = c * 8;
      out.push(this.pos.length / 3);
      this.pos.push(vals[o], vals[o + 1], vals[o + 2]);
      this.uv.push(vals[o + 3], vals[o + 4]);
      this.grX.push(vals[o + 5], vals[o + 6], vals[o + 7]);
    }
    return out;
  }
  /** Quad between two rows (a, b on the earlier row, c, d on the later; across = right to left). */
  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, c, d, a, d, b);
  }
  /** A triangle facing up, whatever the order of its corners. */
  tri(a: number, b: number, c: number): void {
    const p = this.pos;
    const cross =
      (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2]) -
      (p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]);
    if (cross < 0) this.idx.push(a, b, c);
    else this.idx.push(a, c, b);
  }
  build(): Mesh | undefined {
    if (!this.idx.length) return undefined;
    const g = new BufferGeometry();
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(this.pos), 3),
    );
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('grX', new BufferAttribute(new Float32Array(this.grX), 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new Mesh(
      g,
      this.stone ? sideGravelMaterial(this.stone) : gravelMaterial(this.relief),
    );
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    // before the terrain (0): its fragments under the road fail the depth test and are never shaded (v1's ribbon)
    m.renderOrder = -0.2;
    m.name = 'net:gravel';
    return m;
  }
}

/** A surveyed stage's relief (Way.relief): its holes go in its ribbon's shader. */
type GravelRelief = NonNullable<Way['relief']>;
let gravelMat: MeshStandardMaterial | undefined;
const stageGravelMats = new WeakMap<GravelRelief, MeshStandardMaterial>();
const sideGravelMats = new WeakMap<GravelStone, MeshStandardMaterial>();
/** A surveyed map's side roads: its own crushed stone (`sideStone`), no holes. */
function sideGravelMaterial(stone: GravelStone): MeshStandardMaterial {
  let m = sideGravelMats.get(stone);
  if (m) return m;
  m = new MeshStandardMaterial({
    ...gravelBase(),
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -6,
  });
  m.defines = { RALLY_GROUND: 1, RALLY_WET: 0.15, RALLY_PUDDLES: 1 };
  setupGravelRibbon(m, undefined, stone);
  sideGravelMats.set(stone, m);
  return m;
}

const sideStones = new WeakMap<GravelStone, GravelStone>();
/**
 * The side roads' stone on a surveyed stage's map: the stage road's own crushed stone (the same quarry), a shade darker
 * and browner (less traffic: more fines and loose stone on top). Undefined elsewhere (v1's gravel scan).
 */
function sideStone(net: Network): GravelStone | undefined {
  const st = net.stage.relief?.stone;
  if (!st) return undefined;
  let s = sideStones.get(st);
  if (!s) {
    const [r, g, b] = st.tint ?? [1, 1, 1];
    s = {
      grey: st.grey * 0.8,
      bright: st.bright * 0.9,
      tint: [r * 1.04, g, b * 0.9],
      fine: st.fine,
      relief: st.relief,
      tracks: st.tracks,
    };
    sideStones.set(st, s);
  }
  return s;
}

/**
 * A side road's mouth on the stage road (`mouths.ts`): its gravel carried on from where its own ribbon starts to the
 * stage road's edge and round the two corner curves, on a 0.3 m grid. The ribbon's edge fade (u) comes from each point's
 * distance to the mouth's outline; along the stage road the paving runs on in under its edge, so the stage road's
 * ragged edge shows the side road's stones through it. Its height is the ground's, eased onto the ribbon's own over the
 * last 2 m before the ribbon starts.
 */
const MOUTH_NEAR = [
  [0.5, 0],
  [-0.5, 0],
  [0, 0.5],
  [0, -0.5],
] as const;

function mouthSurface(
  net: Network,
  field: NetField,
  m: StageMouth,
  tiles: Tiles,
): void {
  if (m.paved) {
    pavedMouth(net, field, m, tiles);
    return;
  }
  const w = m.way;
  const L = w.al.length;
  const stone = sideStone(net);
  const span = m.hl + m.hr + 2 * GRAVEL_OUT;
  const ps: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
  const cell = 0.3;
  const nx = Math.ceil((m.maxX - m.minX) / cell);
  const nz = Math.ceil((m.maxZ - m.minZ) / cell);
  const n = (nx + 1) * (nz + 1);
  const paved = new Uint8Array(n);
  const keep = new Uint8Array(n);
  const fromEnd = new Float32Array(n);
  const lat = new Float32Array(n);
  const stageOff = new Float32Array(n);
  const ins: number[] = [];
  const outs: number[] = [];
  const pr: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const k = j * (nx + 1) + i;
      const x = m.minX + i * cell;
      const z = m.minZ + j * cell;
      const on = mouthOnWay(m, x, z, pr);
      fromEnd[k] = on.fromEnd;
      lat[k] = on.t;
      paved[k] = mouthPaved(m, x, z) ? 1 : 0;
      (paved[k] ? ins : outs).push(k);
      stageOff[k] = mouthStageOffset(m, net.stage, x, z);
      keep[k] =
        on.fromEnd <= m.start + 0.6 && stageOff[k] >= -MOUTH_UNDER ? 1 : 0;
    }
  // signed distance to the outline (m, + inside), to GRAVEL_OUT + a little
  const dist = new Float32Array(n);
  const lim = GRAVEL_OUT + 1;
  for (let k = 0; k < n; k++) {
    const kx = k % (nx + 1);
    const kz = (k / (nx + 1)) | 0;
    let best = lim * lim;
    for (const o of paved[k] ? outs : ins) {
      const dx = (o % (nx + 1)) - kx;
      const dz = ((o / (nx + 1)) | 0) - kz;
      const d2 = (dx * dx + dz * dz) * cell * cell;
      if (d2 < best) best = d2;
    }
    // (half a cell: the outline lies between a paved point and an unpaved one)
    const d = Math.sqrt(best) - cell / 2;
    dist[k] = paved[k] ? d : -d;
  }
  const ids = new Int32Array(n).fill(-1);
  const cx = (m.minX + m.maxX) / 2;
  const cz = (m.minZ + m.maxZ) / 2;
  const acc = tiles.gravel(cx, cz, undefined, stone);
  const vert = (k: number): number => {
    if (ids[k] >= 0) return ids[k];
    const x = m.minX + (k % (nx + 1)) * cell;
    const z = m.minZ + ((k / (nx + 1)) | 0) * cell;
    const s = m.atEnd ? L - fromEnd[k] : fromEnd[k];
    const fr = frameAt(w, Math.max(0, Math.min(L, s)));
    const t = Math.max(-m.hr, Math.min(m.hl, lat[k]));
    const own = net.surfaceAt(w, fr.i, fr.f, sectionT(w, fr.i, fr.f, t));
    // (the highest ground within half a metre: the terrain's 1 m cells cut across a crease in it stand above the
    // exact height between their corners)
    let g = field.ground(x, z);
    for (const [dx, dz] of MOUTH_NEAR)
      g = Math.max(g, field.ground(x + dx, z + dz));
    // on the road's own surface (landed on the stage road's, `Network.mouthLandings`), over the corners falling off
    // it onto the ground at most 1:1, never under the ground; under the stage road's edge a little lower than its
    // paving (hidden there, no fighting it)
    const off = Math.max(0, lat[k] >= 0 ? lat[k] - m.hl : -lat[k] - m.hr);
    const under = 0.05 * smoothstep(0, -0.4, stageOff[k]);
    let y = Math.max(g + 0.03, own - 0.01 - off) - under;
    // (at the stage road's edge never over it, in under its paving below its surface there: on a banked road the
    // stones came up through the edge line)
    if (stageOff[k] < cell) {
      const p = mouthOnStage(m, net.stage, x, z, ps);
      const half =
        (p.t >= 0 ? net.stage.sec.paveL : net.stage.sec.paveR) *
        scaleAt(net.stage, p.i, p.f);
      const top = net.surfaceAt(
        net.stage,
        p.i,
        p.f,
        Math.max(-half, Math.min(half, p.t)),
      );
      y = Math.min(y, top - (stageOff[k] < 0 ? 0.03 : 0.01));
    }
    const u =
      0.012 +
      (0.976 * Math.min(span / 2, Math.max(0, dist[k] + GRAVEL_OUT))) / span;
    const row = [x, y, z, u, s / GRAVEL_TEX, lat[k], dist[k], 0];
    return (ids[k] = acc.row(row, 0)[0]);
  };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      if (!keep[a] || !keep[b] || !keep[c] || !keep[d]) continue;
      if (Math.max(dist[a], dist[b], dist[c], dist[d]) <= -GRAVEL_OUT) continue;
      const va = vert(a);
      const vb = vert(b);
      const vc = vert(c);
      const vd = vert(d);
      acc.tri(va, vb, vd);
      acc.tri(va, vd, vc);
    }
}

/** A paved mouth's surface eases from the side road's own height into the stage road's edge over this far (m). */
const PAVED_MOUTH_BLEND = 5;
/** ...at most this far out from the side road's own pavement (m): an acute corner's long thin tail stops there. */
const PAVED_MOUTH_OUT = 6;
/** ... and on in under the side road's own ribbon this far past its end (m). */
const PAVED_MOUTH_LAP = 0.5;
/** The side road's pavement counts this far past its cut (m). */
const PAVED_MOUTH_BAND = 20;
/** Grid of the paved mouth's outline (m). */
const PAVED_MOUTH_CELL = 0.25;

/** Squared Euclidean distance (cells^2) from each cell of an nx x nz grid to the nearest set cell (Felzenszwalb). */
function sqDistance(set: Uint8Array, nx: number, nz: number): Float64Array {
  const INF = 1e12;
  const d = new Float64Array(nx * nz);
  for (let k = 0; k < d.length; k++) d[k] = set[k] ? 0 : INF;
  const n = Math.max(nx, nz);
  const f = new Float64Array(n);
  const out = new Float64Array(n);
  const v = new Int32Array(n);
  const zz = new Float64Array(n + 1);
  const pass = (len: number) => {
    let k = 0;
    v[0] = 0;
    zz[0] = -INF;
    zz[1] = INF;
    for (let q = 1; q < len; q++) {
      let sx = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (sx <= zz[k]) {
        k--;
        sx = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      zz[k] = sx;
      zz[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (zz[k + 1] < q) k++;
      out[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) f[i] = d[j * nx + i];
    pass(nx);
    for (let i = 0; i < nx; i++) d[j * nx + i] = out[i];
  }
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) f[j] = d[j * nx + i];
    pass(nz);
    for (let j = 0; j < nz; j++) d[j * nx + i] = out[j];
  }
  return d;
}

/**
 * An asphalt side road's mouth on an at-grade stage road (`StageMouth.paved`): its own asphalt fills the gap from its
 * ribbon's end to the stage road's edge and rounds both corners onto that edge. The outline is, on each side of the
 * side road, the closing of its pavement and the stage road's by that corner's radius (`Corner.r`, from the reach the
 * map measured for that corner: a fillet following the side road's own curve; a square corner keeps the two edges),
 * cut at the ribbon's end, MOUTH_UNDER m in under the stage road's paving and PAVED_MOUTH_OUT m out from the side road;
 * each grid triangle is clipped exactly to it, so the outline is smooth and meets the ribbon's end row. Its surface runs from the side road's own (its landing, `Network.mouthLandings`) into the stage road's edge.
 */
function pavedMouth(
  net: Network,
  field: NetField,
  m: StageMouth,
  tiles: Tiles,
): void {
  const w = m.way;
  const L = w.al.length;
  const stage = net.stage;
  const cell = PAVED_MOUTH_CELL;
  const radii = m.corners.map((c) => c.r);
  const pad = Math.max(...radii) + 2;
  const x0 = m.minX - pad;
  const z0 = m.minZ - pad;
  const nx = Math.ceil((m.maxX + pad - x0) / cell) + 1;
  const nz = Math.ceil((m.maxZ + pad - z0) / cell) + 1;
  const n = nx * nz;
  const fromEnd = new Float32Array(n);
  const lat = new Float32Array(n);
  const stageOff = new Float32Array(n);
  const band = new Uint8Array(n);
  const paved = new Uint8Array(n);
  const pr: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = x0 + i * cell;
      const z = z0 + j * cell;
      const on = mouthOnWay(m, x, z, pr);
      fromEnd[k] = on.fromEnd;
      lat[k] = on.t;
      stageOff[k] = mouthStageOffset(m, stage, x, z);
      band[k] =
        on.t <= m.hl && on.t >= -m.hr && on.fromEnd < m.start + PAVED_MOUTH_BAND
          ? 1
          : 0;
      paved[k] = band[k] || stageOff[k] <= 0 ? 1 : 0;
    }
  // the closing by each corner's radius: out to R from the paving, then back in by R from what lies beyond that
  // (corners[0] lies on the side road's left, + lateral)
  const dPave = sqDistance(paved, nx, nz);
  const closings = radii.map((r) => {
    const R = r / cell;
    const beyond = new Uint8Array(n);
    for (let k = 0; k < n; k++) beyond[k] = dPave[k] > R * R ? 1 : 0;
    const d = sqDistance(beyond, nx, nz);
    for (let k = 0; k < n; k++) d[k] = Math.sqrt(d[k]) * cell - r - cell / 2;
    return d;
  });
  // (a corner reaches from the side road to the stage road: a closing that touches no stage paving is only the inside
  // of a bend further up the side road - a patch of asphalt through the walls between two streets)
  const corner = new Uint8Array(n);
  const todo: number[] = [];
  const reachCorner = (k: number) => {
    if (corner[k] || band[k] || closings[lat[k] >= 0 ? 0 : 1][k] < -cell)
      return;
    corner[k] = 1;
    todo.push(k);
  };
  for (let k = 0; k < n; k++) if (stageOff[k] <= cell) reachCorner(k);
  while (todo.length) {
    const k = todo.pop()!;
    const i = k % nx;
    if (i > 0) reachCorner(k - 1);
    if (i < nx - 1) reachCorner(k + 1);
    if (k >= nx) reachCorner(k - nx);
    if (k < n - nx) reachCorner(k + nx);
  }
  const dBand = sqDistance(band, nx, nz);
  const cut = m.start;
  // scalar fields, each >= 0 inside the mouth: closed paving, not under the stage road past MOUTH_UNDER, not on the
  // side road's own ribbon, not past PAVED_MOUTH_OUT from it
  const NF = 4;
  const fields = new Float32Array(n * NF);
  for (let k = 0; k < n; k++) {
    const out = Math.max(lat[k] - m.hl, -m.hr - lat[k]);
    // (the closing, or exactly inside the side road's band or under the stage road's paving)
    fields[k * NF] = Math.max(
      corner[k] ? closings[lat[k] >= 0 ? 0 : 1][k] : -Infinity,
      Math.min(m.hl - lat[k], lat[k] + m.hr),
      -stageOff[k],
    );
    fields[k * NF + 1] = stageOff[k] + MOUTH_UNDER;
    // (on in under the ribbon's end row by PAVED_MOUTH_LAP: its end follows the way's own curve, the mouth's cut a
    // straight line - a grass sliver showed between them)
    fields[k * NF + 2] = Math.max(cut + PAVED_MOUTH_LAP - fromEnd[k], out);
    // (nor near the band's own end: a closing round it is no corner of the mouth)
    fields[k * NF + 3] = Math.min(
      PAVED_MOUTH_OUT - Math.sqrt(dBand[k]) * cell,
      m.start + PAVED_MOUTH_BAND - PAVED_MOUTH_OUT - fromEnd[k],
    );
  }
  const acc = tiles.at(
    pavedMat(w),
    (m.minX + m.maxX) / 2,
    (m.minZ + m.maxZ) / 2,
  );
  const ps: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
  const ids = new Map<string, number>();
  const vert = (x: number, z: number): number => {
    const key = `${Math.round(x * 1000)},${Math.round(z * 1000)}`;
    const had = ids.get(key);
    if (had !== undefined) return had;
    const on = mouthOnWay(m, x, z, pr);
    const s0 = m.atEnd ? L - on.fromEnd : on.fromEnd;
    const fr = frameAt(w, Math.max(0, Math.min(L, s0)));
    const t = Math.max(-m.hr, Math.min(m.hl, on.t));
    const own = net.surfaceAt(w, fr.i, fr.f, sectionT(w, fr.i, fr.f, t));
    const p = mouthOnStage(m, stage, x, z, ps);
    const half =
      (p.t >= 0 ? stage.sec.paveL : stage.sec.paveR) * scaleAt(stage, p.i, p.f);
    const edge = net.surfaceAt(
      stage,
      p.i,
      p.f,
      Math.max(-half, Math.min(half, p.t)),
    );
    const off = mouthStageOffset(m, stage, x, z);
    // (into the stage road's edge over the corner's reach; under its paving a little lower, hidden there)
    const y =
      own +
      (edge - own) * smoothstep(PAVED_MOUTH_BLEND, 0, off) -
      0.04 * smoothstep(0, -0.3, off) -
      // (under the ribbon's end a little lower, hidden there)
      0.03 * smoothstep(cut, cut + 0.2, on.fromEnd);
    // (in under the stage road's paving: below its own surface there, which a bend's crossfall lifts or drops from
    // the edge - the mouth showed through on the low side of a banked stage)
    const yIn =
      off < 0 ? Math.min(y, net.surfaceAt(stage, p.i, p.f, p.t) - 0.03) : y;
    // (over the drawn terrain, not the exact land: its 1 m cells stand above the land between their corners and came
    // up through the asphalt in steps)
    const land = Math.max(field.ground(x, z), meshHeight(field, x, z));
    const id = acc.v(x, Math.max(land + 0.02, yIn), z, x / TEX, z / TEX);
    ids.set(key, id);
    return id;
  };
  // clip a grid triangle to every field >= 0 (Sutherland-Hodgman, fields interpolated linearly)
  type P = { x: number; z: number; f: number[] };
  const pt = (k: number): P => ({
    x: x0 + (k % nx) * cell,
    z: z0 + Math.floor(k / nx) * cell,
    f: Array.from({ length: NF }, (_, q) => fields[k * NF + q]),
  });
  const clip = (poly: P[], q: number): P[] => {
    const out: P[] = [];
    for (let a = 0; a < poly.length; a++) {
      const A = poly[a];
      const B = poly[(a + 1) % poly.length];
      const ia = A.f[q] >= 0;
      const ib = B.f[q] >= 0;
      if (ia) out.push(A);
      if (ia !== ib) {
        const u = A.f[q] / (A.f[q] - B.f[q]);
        out.push({
          x: A.x + (B.x - A.x) * u,
          z: A.z + (B.z - A.z) * u,
          f: A.f.map((fa, r) => fa + (B.f[r] - fa) * u),
        });
      }
    }
    return out;
  };
  const emit = (tri: number[]) => {
    let poly = tri.map(pt);
    if (poly.every((p) => p.f.every((v) => v >= 0))) {
      // (whole: no clipping)
    } else {
      for (let q = 0; q < NF && poly.length >= 3; q++) poly = clip(poly, q);
    }
    if (poly.length < 3) return;
    const vs = poly.map((p) => vert(p.x, p.z));
    for (let a = 1; a + 1 < vs.length; a++) {
      const [ax, az] = [poly[0].x, poly[0].z];
      const cross =
        (poly[a].x - ax) * (poly[a + 1].z - az) -
        (poly[a].z - az) * (poly[a + 1].x - ax);
      if (Math.abs(cross) < 1e-6) continue;
      if (cross < 0) acc.tri(vs[0], vs[a], vs[a + 1]);
      else acc.tri(vs[0], vs[a + 1], vs[a]);
    }
  };
  for (let j = 0; j + 1 < nz; j++)
    for (let i = 0; i + 1 < nx; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      // (skip cells wholly outside on one field)
      let out = false;
      for (let q = 0; q < NF && !out; q++)
        out =
          fields[a * NF + q] < 0 &&
          fields[b * NF + q] < 0 &&
          fields[c * NF + q] < 0 &&
          fields[d * NF + q] < 0;
      if (out) continue;
      emit([a, b, d]);
      emit([a, d, c]);
    }
}

/**
 * The gravel ribbon's material: v1's gravel road (road-mesh.ts `getRoadMaterial('road')`), on the same shader; a
 * surveyed stage's has its potholes and low spots per pixel, and the water in them (gravel-road.ts GR_HOLES).
 */
function gravelMaterial(relief?: GravelRelief): MeshStandardMaterial {
  if (relief) {
    let m = stageGravelMats.get(relief);
    if (!m) {
      m = new MeshStandardMaterial({
        ...gravelBase(),
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -6,
      });
      m.defines = { RALLY_GROUND: 1, RALLY_WET: 0.15, RALLY_PUDDLES: 1 };
      setupGravelRibbon(m, relief);
      stageGravelMats.set(relief, m);
    }
    return m;
  }
  if (gravelMat) return gravelMat;
  const m = new MeshStandardMaterial({
    ...gravelBase(),
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -6,
  });
  m.defines = { RALLY_GROUND: 1, RALLY_WET: 0.15, RALLY_PUDDLES: 1 };
  setupGravelRibbon(m);
  gravelMat = m;
  return m;
}

/**
 * The parkway's low concrete kerb on its outer edge where the map has no barrier there (`wallStyles` barrier 'none'):
 * a sloped (mountable) face, not an upright one (drive video 0:42, 1:21-1:31: a pale band leaning back from a dark joint
 * at the asphalt to the mown grass; the 3DEP lidar shows no step over about 0.1 m there), weathered (the Jerseys' scan)
 * with road grit swept into the corner at its foot (`kerb_dirt`). Across from the pavement edge:
 * the joint EDGE_KERB_JOINT, the face rising EDGE_KERB_H over EDGE_KERB_RUN, a rounded top to EDGE_KERB_W, the back
 * down to the grass. Visual only (a car rolls over it).
 */
const EDGE_KERB_JOINT = 0.03;
const EDGE_KERB_RUN = 0.3;
const EDGE_KERB_W = 0.42;
const EDGE_KERB_H = 0.11;
/** The grit in the corner at its foot: reaching this far out over the asphalt (m; `kerb_dirt`, ragged inside it). */
const KERB_DIRT_W = 0.35;
/** The verge strip's columns across and its lift over the drawn land (m). */
const VERGE_COLS = 6;
const VERGE_LIFT = 0.04;
/** ... its rows along (m), and the steepest land across it (rise per m) it lies on. */
const VERGE_STEP = 0.5;
const VERGE_SLOPE = 0.6;
/** The kerb's tint over the Jersey scan (`edgeKerb`). */
const KERB_TONE: RGB = [0.9, 0.94, 1];
function edgeKerb(
  net: Network,
  field: NetField,
  w: Way,
  frames: Frame[],
  acc: Acc,
  dirt: Acc,
  verge: Acc,
): void {
  // (not on a country road (`atGrade`): an open stretch there is a grass verge, delineator posts on it)
  if (!(w.stage || w.corr) || w.tpl.atGrade) return;
  const t0 = -w.sec.paveR;
  const tj = t0 - EDGE_KERB_JOINT;
  const tf = tj - EDGE_KERB_RUN;
  const t1 = t0 - EDGE_KERB_W;
  const td = t0 + KERB_DIRT_W;
  const rows: number[][] = [];
  const dirtRows: number[][] = [];
  const vergeRows: [number, number][][] = [];
  const vergeFoot: number[] = [];
  const on: boolean[] = [];
  for (const fr of frames) {
    const k = fr.f < 0.5 ? fr.i : Math.min(w.al.n - 1, fr.i + 1);
    const [xa, za] = lat(fr, t0);
    const [xj, zj] = lat(fr, tj);
    const [xf, zf] = lat(fr, tf);
    const [xb, zb] = lat(fr, t1);
    const [xd, zd] = lat(fr, td);
    const h = net.surfaceAt(w, fr.i, fr.f, t0);
    on.push(
      net.outerBarrier(w, k) === 'none' &&
        w.st[k] === ST_GROUND &&
        w.wall[1][k] === 0 &&
        // (nor along its own paved gore on that side: the wedge's hatch runs on to the other road, `goreAt`)
        !(w.gore && w.gore.t[k] < 0) &&
        !field.pavedByOther(xb, zb, h, w, 0.3, 0.6),
    );
    const land = Math.min(h, faceLand(field, fr, xb, zb, -1));
    const bot = Math.max(h - 1, land - 0.05);
    const top = h + EDGE_KERB_H;
    // (uv: 4 m a unit, `jerseyMaterial`; up the profile from the joint, so the scan's grimy foot lies at the road)
    const u = fr.s / 4;
    const vf = EDGE_KERB_JOINT / 4;
    const vt = vf + Math.hypot(EDGE_KERB_RUN, EDGE_KERB_H) / 4;
    const vb = vt + (EDGE_KERB_W - EDGE_KERB_JOINT - EDGE_KERB_RUN) / 4;
    // (a cooler grey than the Jerseys' tan: the drive video's kerb is pale grey concrete)
    const v = (x: number, y: number, z: number, vv: number, c: number) => {
      const i = acc.v(x, y, z, u, vv);
      acc.col.splice(i * 3, 3, ...KERB_TONE.map((t) => t * c));
      return i;
    };
    rows.push([
      // the joint: dark where the asphalt meets the concrete
      v(xa, h + 0.004, za, 0, 0.45),
      v(xj, h + 0.006, zj, vf, 0.45),
      // the sloped face, then the top, then the back
      v(xj, h + 0.006, zj, vf, 0.95),
      v(xf, top - 0.01, zf, vt, 0.95),
      v(xf, top - 0.01, zf, vt, 0.9),
      v(xb, top, zb, vb, 0.9),
      v(xb, top, zb, vb, 0.75),
      v(xb, bot, zb, vb + (top - bot) / 4, 0.75),
    ]);
    // (u across: 0 in the corner, 1 out on the road; v along, `kerb_dirt` 4 m a repeat)
    // (the verge: its columns from the kerb's back out, draped on the land after the loop)
    vergeRows.push(
      Array.from({ length: VERGE_COLS + 1 }, (_, j) =>
        lat(fr, t1 - (j / VERGE_COLS) * VERGE_W),
      ),
    );
    vergeFoot.push(bot);
    const hd = net.surfaceAt(w, fr.i, fr.f, td);
    dirtRows.push([
      dirt.v(xa, h + PAINT_LIFT, za, 0.01, fr.s / 4),
      dirt.v(xd, hd + PAINT_LIFT, zd, 0.99, fr.s / 4),
    ]);
  }
  for (let k = 0; k + 1 < frames.length; k++) {
    if (!on[k] || !on[k + 1]) continue;
    const a = rows[k];
    const b = rows[k + 1];
    // (the right side: each face wound to face up and out of the road, the back out to the grass)
    for (const [p, q] of [
      [1, 0],
      [3, 2],
      [5, 4],
      [7, 6],
    ])
      acc.quad(a[p], a[q], b[p], b[q]);
    const da = dirtRows[k];
    const db = dirtRows[k + 1];
    dirt.quad(da[0], da[1], db[0], db[1]);
    vergeStrip(field, verge, vergeRows[k], vergeRows[k + 1], vergeFoot[k]);
  }
}

/**
 * One stretch of the verge strip between two kerb rows: cut into VERGE_STEP m rows along, each column on the drawn
 * terrain mesh's own height (`meshHeight`: its 1 m grid, so no triangle of a bank behind the kerb pokes through the
 * strip in teeth) plus VERGE_LIFT. None where the land across it is steeper than VERGE_SLOPE (a cut bank).
 */
function vergeStrip(
  field: NetField,
  verge: Acc,
  a: [number, number][],
  b: [number, number][],
  foot: number,
  width = VERGE_W,
): void {
  const len = Math.hypot(b[0][0] - a[0][0], b[0][1] - a[0][1]);
  const n = Math.max(1, Math.ceil(len / VERGE_STEP));
  let prev: number[] | undefined;
  for (let r = 0; r <= n; r++) {
    const f = r / n;
    const ys: number[] = [];
    const ps = a.map(([x, z], j) => {
      const px = x + (b[j][0] - x) * f;
      const pz = z + (b[j][1] - z) * f;
      ys.push(meshHeight(field, px, pz) + VERGE_LIFT);
      return [px, pz];
    });
    if (Math.abs(ys[VERGE_COLS] - ys[0]) / width > VERGE_SLOPE) {
      prev = undefined;
      continue;
    }
    const row = ps.map(([px, pz], j) => {
      const i = verge.v(
        px,
        j ? ys[j] : Math.max(ys[j], foot + VERGE_LIFT),
        pz,
        px / VERGE_TILE,
        pz / VERGE_TILE,
      );
      const c = j / VERGE_COLS;
      verge.col.splice(i * 3, 3, c, c, c);
      return i;
    });
    if (prev)
      for (let j = 0; j < VERGE_COLS; j++)
        verge.quad(prev[j + 1], prev[j], row[j + 1], row[j]);
    prev = row;
  }
}

/**
 * An earth shoulder past a paved edge (`NetworkDef.shoulders`, its land `NetField.shoulderLevel`): the verge's bare
 * earth (`vergeStrip`) from the paving's edge out its width, the line's left.
 */
function shoulderDirt(
  field: NetField,
  sh: { line: number[]; width: number },
  tiles: Tiles,
): void {
  const L = sh.line;
  const n = L.length / 2;
  const rows: [number, number][][] = [];
  const foot: number[] = [];
  for (let k = 0; k < n; k++) {
    const px = L[k * 2];
    const pz = L[k * 2 + 1];
    const a = Math.max(0, k - 1);
    const b = Math.min(n - 1, k + 1);
    const tx = L[b * 2] - L[a * 2];
    const tz = L[b * 2 + 1] - L[a * 2 + 1];
    const l = Math.hypot(tx, tz) || 1;
    const nx = tz / l;
    const nz = -tx / l;
    rows.push(
      Array.from({ length: VERGE_COLS + 1 }, (_, j): [number, number] => [
        px + nx * (j / VERGE_COLS) * sh.width,
        pz + nz * (j / VERGE_COLS) * sh.width,
      ]),
    );
    // (its inner edge up to the paving's level a little in from the edge)
    const y = field.top(px - nx * 0.25, pz - nz * 0.25)?.h;
    foot.push(y === undefined ? -Infinity : y - 0.03);
  }
  for (let k = 0; k + 1 < n; k++) {
    const mx = (L[k * 2] + L[k * 2 + 2]) / 2;
    const mz = (L[k * 2 + 1] + L[k * 2 + 3]) / 2;
    vergeStrip(
      field,
      tiles.at('vergeDirt', mx, mz),
      rows[k],
      rows[k + 1],
      foot[k],
      sh.width,
    );
  }
}

/** The drawn terrain mesh's height at (x, z): its 1 m grid corners (the land less `meshSink`), bilinear between them. */
function meshHeight(field: NetField, x: number, z: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fz = z - z0;
  const g = (gx: number, gz: number) =>
    field.ground(gx, gz) - field.meshSink(gx, gz);
  return (
    (g(x0, z0) * (1 - fx) + g(x0 + 1, z0) * fx) * (1 - fz) +
    (g(x0, z0 + 1) * (1 - fx) + g(x0 + 1, z0 + 1) * fx) * fz
  );
}

/** A strip of street asphalt along rows (a -> b like `Builder.strip`), the street paving's own world-space texture. */
function asphaltStrip(tiles: Tiles, rows: Row[], a: SP, b: SP): void {
  if (rows.length < 2) return;
  const mid = rows[rows.length >> 1];
  const acc = tiles.at('junction', mid.x, mid.z);
  let prev: [number, number] | undefined;
  for (const r of rows) {
    const [ia, ib] = [a, b].map(([off, dy, frac]) => {
      const l = off + frac * r.hw;
      const x = r.x + r.tz * l;
      const z = r.z - r.tx * l;
      return acc.v(x, r.y + dy, z, x / TEX, z / TEX);
    });
    if (prev) acc.quad(prev[1], prev[0], ib, ia);
    prev = [ia, ib];
  }
}

/** A strip of mown lawn through rows of points (the tile's own world-space grass, uv 1 per 4 m). */
function lawnStrip(tiles: Tiles, rows: Row[], a: SP, b: SP): void {
  if (rows.length < 2) return;
  const mid = rows[rows.length >> 1];
  const acc = tiles.at('lawn', mid.x, mid.z);
  let prev: [number, number] | undefined;
  for (const r of rows) {
    const [ia, ib] = [a, b].map(([off, dy, frac]) => {
      const l = off + frac * r.hw;
      const x = r.x + r.tz * l;
      const z = r.z - r.tx * l;
      return acc.v(x, r.y + dy, z, x / 4, z / 4);
    });
    if (prev) acc.quad(prev[1], prev[0], ib, ia);
    prev = [ia, ib];
  }
}

/** Lawn behind a wall's coping, from the coping's height at lateral t0 to the drawn land's at t1 (rows across). */
function lawnToLand(
  tiles: Tiles,
  field: NetField,
  rows: Row[],
  t0: number,
  t1: number,
): void {
  if (rows.length < 2) return;
  const mid = rows[rows.length >> 1];
  const acc = tiles.at('lawn', mid.x, mid.z);
  const N = 4;
  let prev: number[] | undefined;
  for (const r of rows) {
    const row: number[] = [];
    const ox = r.x + r.tz * t1;
    const oz = r.z - r.tx * t1;
    const yo = meshHeight(field, ox, oz) + 0.03;
    for (let j = 0; j <= N; j++) {
      const u = j / N;
      const l = t0 + (t1 - t0) * u;
      const x = r.x + r.tz * l;
      const z = r.z - r.tx * l;
      // (eased: level at the coping, meeting the land's slope at the far edge)
      const y = r.y + (yo - r.y) * u * u;
      row.push(acc.v(x, y, z, x / 4, z / 4));
    }
    if (prev)
      // (lawnStrip's winding: near -> far edge either side)
      for (let j = 0; j < N; j++)
        acc.quad(prev[j + 1], prev[j], row[j + 1], row[j]);
    prev = row;
  }
}

/** A street-asphalt surface through rows of points (like `Builder.grid`), the street paving's world-space texture. */
function asphaltGrid(tiles: Tiles, rows: [number, number, number][][]): void {
  if (rows.length < 2) return;
  const mid = rows[rows.length >> 1][rows[0].length >> 1];
  const acc = tiles.at('junction', mid[0], mid[2]);
  const ids = rows.map((r) =>
    r.map(([x, y, z]) => acc.v(x, y, z, x / TEX, z / TEX)),
  );
  for (let i = 0; i + 1 < ids.length; i++)
    for (let j = 0; j + 1 < ids[i].length; j++)
      acc.quad(ids[i][j], ids[i][j + 1], ids[i + 1][j], ids[i + 1][j + 1]);
}

/** Shade of the slab's side (dark: the asphalt's cut edge, not lit like the top). */
const SKIRT_SHADE = 0.32;

/**
 * The slab's side at a kerbless pavement edge (main's road slab, world/road-slab.ts): from the edge down SKIRT_DEPTH to a
 * toe SKIRT_W further out, so it leans out (its normal tilts outward, lit like a bevel), darkened. Skipped where the toe
 * lies on another way's pavement (a ramp merging alongside, a street's mouth): the paving carries on there.
 */
/** One row of a slab skirt at arc length s: the pavement edge, the toe (SKIRT_W out, SKIRT_DEPTH down), drawn or not. */
export interface SkirtRow {
  edge: [number, number, number];
  toe: [number, number, number];
  open: boolean;
}

/** The skirt row of way `w`'s kerbless pavement edge on one side at arc length s (pure: the rule tests call it). */
export function skirtRow(
  net: Network,
  field: NetField,
  w: Way,
  s: number,
  left: boolean,
): SkirtRow {
  const fr = frameAt(w, s);
  const sg = left ? 1 : -1;
  // (over its own gore wedge: paved on to the host's edge, none; at the island's nose the wedge's edge on the land)
  const g = goreAt(w, fr.i, fr.f, left);
  const t = g ? sg * g.u : left ? w.sec.paveL : -w.sec.paveR;
  const [x, z] = lat(fr, t);
  const [xt, zt] = lat(fr, t + sg * SKIRT_W);
  const h = g ? g.h : net.surfaceAt(w, fr.i, fr.f, t);
  return {
    edge: [x, h, z],
    toe: [xt, h - SKIRT_DEPTH, zt],
    // (none against a gap's asphalt either: the dark side would draw a black line along the joint)
    open:
      (!g || g.nose) &&
      !field.pavedByOther(xt, zt, h, w, 0.05, 0.5) &&
      !field.gapPaved(xt, zt),
  };
}

function slabSkirt(
  net: Network,
  field: NetField,
  w: Way,
  frames: Frame[],
  left: boolean,
  acc: Acc,
  faceAcc: Acc,
): void {
  const r: number[][] = [];
  const open: boolean[] = [];
  // below the toe: a concrete face down to the drawn land where it lies lower (a strip beside a road a storey lower,
  // NetField.ground `STEP_SLOPE`), so the step is a clean face, not a terrain slope
  const face: number[][] = [];
  let anyFace = false;
  const side = left ? 0 : 1;
  const foot = left ? w.sec.footL : w.sec.footR;
  const shade = w.tpl.skirtShade ?? SKIRT_SHADE;
  for (const fr of frames) {
    const row = skirtRow(net, field, w, fr.s, left);
    // in front of a fill wall / on a deck the pavement runs on, level, to the wall's / parapet's inner face (one line):
    // no edge drop, no slot
    const k = fr.f < 0.5 ? fr.i : Math.min(w.al.n - 1, fr.i + 1);
    const walled = w.wall[side][k] === WALL_FILL || w.st[k] === ST_DECK;
    if (walled) {
      const [xw, zw] = lat(fr, (left ? 1 : -1) * (foot + PARAPET_IN + 0.05));
      row.toe = [xw, row.edge[1], zw];
      row.open = true;
    }
    open.push(row.open);
    const [xt, yt, zt] = row.toe;
    // (on a deck the land below is the road it spans: no face hangs down to it)
    const onDeck =
      w.st[fr.f < 0.5 ? fr.i : Math.min(w.al.n - 1, fr.i + 1)] === ST_DECK;
    const land =
      row.open && !onDeck && !walled
        ? faceLand(field, fr, xt, zt, left ? 1 : -1)
        : yt;
    const bot = Math.max(yt - FACE_MAX, Math.min(yt, land - 0.05));
    if (yt - bot > 0.1) anyFace = true;
    face.push([
      faceAcc.v(xt, yt, zt, fr.s / 4, 0, 0.82),
      faceAcc.v(xt, bot, zt, fr.s / 4, (yt - bot) / 4, 0.82),
    ]);
    r.push([
      acc.v(
        row.edge[0],
        row.edge[1],
        row.edge[2],
        fr.s / TEX,
        0,
        walled ? 1 : shade + 0.1,
      ),
      acc.v(
        row.toe[0],
        row.toe[1],
        row.toe[2],
        fr.s / TEX,
        SKIRT_DEPTH / TEX,
        walled ? 1 : shade,
      ),
    ]);
  }
  for (let k = 0; k + 1 < frames.length; k++) {
    if (!open[k] || !open[k + 1]) continue;
    const [a, b] = left ? [0, 1] : [1, 0];
    acc.quad(r[k][a], r[k][b], r[k + 1][a], r[k + 1][b]);
    if (anyFace)
      faceAcc.quad(face[k][a], face[k][b], face[k + 1][a], face[k + 1][b]);
  }
}
/**
 * The back of a kerb standing over lower land (a strip beside a road a storey lower, NetField.ground `STEP_SLOPE`): a
 * concrete face from the kerb's top down to the drawn land, where that lies more than 0.1 m lower; none over the
 * stretches `open` (rows k to k + 1).
 */
function kerbFace(
  net: Network,
  field: NetField,
  w: Way,
  frames: Frame[],
  left: boolean,
  kerbW: number,
  acc: Acc,
  open: (k: number) => boolean = () => false,
): void {
  const sg = left ? 1 : -1;
  const t = sg * ((left ? w.sec.paveL : w.sec.paveR) + kerbW);
  const rows: number[][] = [];
  const deep: boolean[] = [];
  // (none on a plaza's paving: the plaza meets the street there, as its sidewalk and kerb leave it - waySurface)
  const paved: boolean[] = [];
  for (const fr of frames) {
    const [x, z] = lat(fr, t);
    paved.push(field.plazaDrawn(x, z, 0) !== undefined);
    const top = net.surfaceAt(w, fr.i, fr.f, t);
    // (on a deck the land below is the road it spans: no face hangs down to it)
    const onDeck =
      w.st[fr.f < 0.5 ? fr.i : Math.min(w.al.n - 1, fr.i + 1)] === ST_DECK;
    const land = onDeck ? top : faceLand(field, fr, x, z, sg);
    const bot = Math.max(top - FACE_MAX, Math.min(top, land - 0.05));
    deep.push(top - bot > 0.1);
    rows.push([
      acc.v(x, top, z, fr.s / 4, 0, 0.82),
      acc.v(x, bot, z, fr.s / 4, (top - bot) / 4, 0.82),
    ]);
  }
  for (let k = 0; k + 1 < frames.length; k++) {
    if ((!deep[k] && !deep[k + 1]) || paved[k] || paved[k + 1]) continue;
    // (nor where the kerb itself is open: a mouth or a channel on this edge, `Way.mouthGaps`)
    if (open(k)) continue;
    const [a, b] = left ? [0, 1] : [1, 0];
    acc.quad(rows[k][a], rows[k][b], rows[k + 1][a], rows[k + 1][b]);
  }
}

/**
 * The drawn land a step's face at (x, z) reaches down to: the lowest of the land just outside and the cut band inside
 * (`NetField` stepCut), as the 1 m terrain mesh sags between them under the face's foot.
 */
function faceLand(
  field: NetField,
  fr: Frame,
  x: number,
  z: number,
  sg: number,
): number {
  // (over a tunnel bore the land below is the bore's floor under a slab: no face hangs down into it)
  if (field.overBore(x, z)) return Infinity;
  let low = Infinity;
  for (const o of [0.05, -0.5, -1.1]) {
    const px = x + fr.tz * sg * o;
    const pz = z - fr.tx * sg * o;
    low = Math.min(low, field.ground(px, pz) - field.meshSink(px, pz));
  }
  return low;
}

/** Deepest slab-side face down to lower land (m). */
const FACE_MAX = 4;

/** A vertical face hanging `depth` m under the section at lateral t (the body of the road). */
function skirt(
  net: Network,
  w: Way,
  frames: Frame[],
  t: number,
  depth: number,
  acc: Acc,
  left: boolean,
  drawn: (k: number) => boolean = () => true,
): void {
  const r: number[][] = [];
  for (const fr of frames) {
    const [x, z] = lat(fr, t);
    const h = net.surfaceAt(w, fr.i, fr.f, t);
    r.push([
      acc.v(x, h, z, fr.s / TEX, 0, 0.55),
      acc.v(x, h - depth, z, fr.s / TEX, depth / TEX, 0.4),
    ]);
  }
  for (let k = 0; k + 1 < frames.length; k++) {
    if (!drawn(k) || !drawn(k + 1)) continue;
    const [a, b] = left ? [0, 1] : [1, 0];
    acc.quad(r[k][a], r[k][b], r[k + 1][a], r[k + 1][b]);
  }
}

// --- paint ----------------------------------------------------------------------------------------------------------------

const WHITE = 0.92;
/** Faded, dirty parkway yellow (drive videos), times the paint tile. */
const YELLOW: RGB = [0.8, 0.64, 0.3];
/** NYC bus lane red, faded (2024 aerial), times the paint tile. */
const BUS_RED: RGB = [0.62, 0.26, 0.22];
/** Paint tile repeat along a line (m; `road_paint`). */
const PAINT_TILE = 4;

/**
 * A way's own paint height `own` carried onto a plaza: the plaza's paving, where the way runs at its level (NaN else -
 * a road down in the trench or in the hall under it has no paint up there).
 */
function paintOnPlaza(
  field: NetField,
  x: number,
  z: number,
  own: number,
): number {
  let p = field.plazaPaving(x, z);
  // (where a street runs on over the plaza, on that street's pavement)
  const st = p === undefined ? undefined : field.streetOnPlaza(x, z);
  if (p !== undefined && st !== undefined && st > p) p = st;
  return p === undefined || Math.abs(p - own) > PLAZA_PAINT_GRADE ? NaN : p;
}
const PLAZA_PAINT_GRADE = 0.6;
/** Plaza paint off the plaza's own field: on a road within this of the plaza's level (m; the trench is far deeper). */
const PLAZA_PAINT_DROP = 2;
/** A paint quad's largest height step between its corners (m): past it the paving steps under it, no quad there. */
const PAINT_STEP_MAX = 0.4;

function paintStrip(
  net: Network,
  w: Way,
  tiles: Tiles,
  sFrom: number,
  sTo: number,
  t: number,
  width: number,
  yellow: boolean | RGB,
  hidden?: (x: number, z: number, h: number) => boolean,
  plaza?: NetField,
): void {
  if (sTo - sFrom < 0.3) return;
  // (on a survey plaza: on its paving, none over its open cut)
  const H = (fr: Frame, t: number, x: number, z: number) =>
    plaza
      ? paintOnPlaza(plaza, x, z, net.surfaceAt(w, fr.i, fr.f, t))
      : net.surfaceAt(w, fr.i, fr.f, t);
  const tint = yellow === true ? YELLOW : yellow || undefined;
  const n = Math.max(1, Math.ceil((sTo - sFrom) / 2));
  const fr0 = frameAt(w, sFrom);
  const acc = tiles.at('paint', fr0.x, fr0.z);
  // row points first (x, h, z, v per edge), their vertices only for the rows drawn
  const pts: number[][] = [];
  const gaps = new Set<number>();
  const hs: number[][] = [];
  for (let k = 0; k <= n; k++) {
    const fr = frameAt(w, sFrom + ((sTo - sFrom) * k) / n);
    const r: number[] = [];
    const rh: number[] = [];
    hs.push(rh);
    for (const dt of [-width / 2, width / 2]) {
      const [x, z] = lat(fr, t + dt);
      const h0 = H(fr, t + dt, x, z);
      rh.push(h0);
      if (Number.isNaN(h0)) gaps.add(k);
      r.push(x, (Number.isNaN(h0) ? 0 : h0) + PAINT_LIFT, z, fr.s / PAINT_TILE);
    }
    pts.push(r);
  }
  const drawn = (k: number) => {
    if (gaps.has(k) || gaps.has(k + 1)) return false;
    // (no strip standing up where the paving under it steps: a kerb, a slab edge)
    const [a0, a1] = hs[k];
    const [b0, b1] = hs[k + 1];
    if (
      Math.max(Math.abs(a0 - b0), Math.abs(a1 - b1), Math.abs(a0 - a1)) >
      PAINT_STEP_MAX
    )
      return false;
    if (hidden) {
      const fr = frameAt(w, sFrom + ((sTo - sFrom) * (k + 0.5)) / n);
      const [x, z] = lat(fr, t);
      if (hidden(x, z, H(fr, t, x, z))) return false;
    }
    return true;
  };
  const segs = Array.from({ length: n }, (_, k) => drawn(k));
  // past STAGE_NEAR (`thinRows`): one quad over rows that lie on the straight line between its ends
  const kept: number[] = [0];
  // (each row past STAGE_NEAR: a long strip can pass the stage road between its ends)
  const far = pts.map((r) => !plaza && farFromStage(net, r[0], r[2]));
  for (let a = 0; a < n;) {
    let c = a + 1;
    if (far[a] && segs[a])
      for (let e = a + 2; e <= n; e++) {
        if (
          !segs[e - 1] ||
          !far[e - 1] ||
          !far[e] ||
          (e - a) * ((sTo - sFrom) / n) > FAR_ROW_MAX
        )
          break;
        let ok = true;
        for (let m = a + 1; m < e && ok; m++) {
          const f = (m - a) / (e - a);
          for (let q = 0; q < 8 && ok; q += 4) {
            const [ax, ay, az] = pts[a].slice(q, q + 3);
            const [ex, ey, ez] = pts[e].slice(q, q + 3);
            const [mx, my, mz] = pts[m].slice(q, q + 3);
            ok =
              Math.hypot(ax + (ex - ax) * f - mx, az + (ez - az) * f - mz) <=
                FAR_ROW_PLAN &&
              Math.abs(ay + (ey - ay) * f - my) <= FAR_ROW_RISE;
          }
        }
        if (!ok) break;
        c = e;
      }
    kept.push(c);
    a = c;
  }
  const rows = new Map<number, number[]>();
  const rowAt = (k: number) => {
    let r = rows.get(k);
    if (!r) {
      const p = pts[k];
      r = [0, 4].map((q) => {
        const v = acc.v(p[q], p[q + 1], p[q + 2], q ? 1 : 0, p[q + 3], WHITE);
        if (tint) acc.col.splice(v * 3, 3, ...tint);
        return v;
      });
      rows.set(k, r);
    }
    return r;
  };
  for (let i = 0; i + 1 < kept.length; i++) {
    const [k, e] = [kept[i], kept[i + 1]];
    if (e === k + 1 && !segs[k]) continue;
    const r0 = rowAt(k);
    const r1 = rowAt(e);
    acc.quad(r0[0], r0[1], r1[0], r1[1]);
  }
}

function wayPaint(net: Network, field: NetField, w: Way, tiles: Tiles): void {
  if (w.tpl.pave === 'terrain') return;
  const L = w.al.length;
  wayLines(
    net,
    field,
    w,
    tiles,
    w.cut0 + (w.cut0 > 0 ? 1.5 : 0),
    L - w.cut1 - (w.cut1 > 0 ? 1.5 : 0),
  );
  // cut back to a survey plaza's rim: its lines run on over the plaza's paving to its own junctions (the survey has the
  // lanes painted through)
  if (!w.plazaCut) return;
  const [p0, p1] = w.plazaCut;
  const a0 = p0 + (p0 > 0 ? 1.5 : 0);
  const b1 = L - p1 - (p1 > 0 ? 1.5 : 0);
  if (w.cut0 >= L) {
    wayLines(net, field, w, tiles, a0, b1, true);
    return;
  }
  if (w.cut0 > p0) wayLines(net, field, w, tiles, a0, w.cut0, true);
  if (w.cut1 > p1) wayLines(net, field, w, tiles, L - w.cut1, b1, true);
}

/** Classes whose deck ends carry a strip-seal expansion joint across the pavement (the limited-access roads, ramps). */
const JOINT_CLASSES = /^(motorway|trunk)/;
/** A strip-seal joint: the dark rubber seal between steel edges, and an elastomer header strip each side of it (m). */
const JOINT_SLOT = 0.1;
const JOINT_HEADER = 0.22;
const JOINT_SLOT_RGB: RGB = [0.07, 0.07, 0.075];
const JOINT_HEADER_RGB: RGB = [0.3, 0.3, 0.29];
const JOINT_NEAR = new Map<number, Projection>();

/**
 * Strip-seal joints across a limited-access way's pavement where its deck meets the ground (`deckSpan`'s ends): a dark
 * seal between two darker header strips, square to the way. None where the deck runs on into the next way piece's.
 */
function deckJoints(net: Network, field: NetField, w: Way, tiles: Tiles): void {
  if (!JOINT_CLASSES.test(w.kind) || w.tpl.pave === 'terrain') return;
  const L = w.al.length;
  for (const [i0, i1] of runsOf(w.st, ST_DECK)) {
    const span = net.bridgeOf(w)
      ? ([w.al.s[i0], w.al.s[i1]] as [number, number])
      : deckSpan(net, field, w, i0, i1);
    if (!span) continue;
    for (const [s, out] of [
      [span[0], -1],
      [span[1], 1],
    ] as const) {
      if (s < w.cut0 + 0.5 || s > L - w.cut1 - 0.5) continue;
      const fr = frameAt(w, s);
      const y0 = net.surfaceAt(w, fr.i, fr.f, 0);
      // (a way piece ending on its deck: the next piece's deck carries on there, no joint)
      if (s < 1 || s > L - 1) {
        const px = fr.x + fr.tx * out * 2;
        const pz = fr.z + fr.tz * out * 2;
        let on = false;
        for (const [qi, p] of net.nearLines(
          px,
          pz,
          4,
          JOINT_NEAR,
          (q) => q === w,
        )) {
          const q = net.ways[qi];
          if (
            q.st[p.i] === ST_DECK &&
            Math.abs(net.surfaceAt(q, p.i, p.f, p.t) - y0) < 0.6
          )
            on = true;
        }
        if (on) continue;
      }
      const surf = (x: number, z: number) => {
        const top = field.top(x, z, y0 + 0.5);
        if (!top || top.surface === 'grass' || Math.abs(top.h - y0) > 0.4)
          return undefined;
        return top.h;
      };
      const lo = -w.sec.paveR + 0.05;
      const hi = w.sec.paveL - 0.05;
      for (const [d, width, rgb] of [
        [-(JOINT_SLOT + JOINT_HEADER) / 2, JOINT_HEADER, JOINT_HEADER_RGB],
        [0, JOINT_SLOT, JOINT_SLOT_RGB],
        [(JOINT_SLOT + JOINT_HEADER) / 2, JOINT_HEADER, JOINT_HEADER_RGB],
      ] as const) {
        const f2 = frameAt(w, Math.min(L, Math.max(0, s + d)));
        paintLine(tiles, surf, ...lat(f2, lo), ...lat(f2, hi), width, rgb);
      }
    }
  }
}

/** A city street shorter than this between its junctions' cuts (m) paints no lane dashes (`wayLines`). */
const SHORT_LINK = 24;

/** Way w's lines over [s0, s1]: on its pavement, or `onPlaza` on the survey plaza's paving it is cut back from. */
function wayLines(
  net: Network,
  field: NetField,
  w: Way,
  tiles: Tiles,
  s0: number,
  s1: number,
  onPlaza = false,
): void {
  if (s1 - s0 < 2) return;
  const pf = onPlaza ? field : undefined;
  // a merge end's lines stop where it runs under its host (only its outer edge stays, as the taper)
  const hidden =
    w.merge0 || w.merge1
      ? (x: number, z: number, h: number) => {
          const o = field.pavedByOther(x, z, h, w, MERGE_LINE_GAP);
          return !!o && (o.tpl.rank > w.tpl.rank || w.into.includes(o));
        }
      : undefined;
  // a pavement edge line is broken (3 m in 9) where a ramp merges in / splits off alongside
  const rampBeside = (s: number, t: number) => {
    const fr = frameAt(w, s);
    const out = t + Math.sign(t) * 1.2;
    const [x, z] = lat(fr, out);
    const o = field.pavedByOther(
      x,
      z,
      net.surfaceAt(w, fr.i, fr.f, t),
      w,
      0,
      0.6,
    );
    if (!o || !(o.into.includes(w) || w.into.includes(o))) return false;
    // (solid beside the ramp's painted gore and its Jersey divider: `paintGore` / `divider` patches)
    const near = new Map<number, Projection>();
    net.nearLines(x, z, 12, near);
    const p = near.get(o.index);
    if (!p) return true;
    const sd = p.t > 0 ? 0 : 1;
    return ![
      ...(net.paintGoreSpans.get(`${o.id}/${sd}`) ?? []),
      ...net.dividerRuns(o, sd),
    ].some(([a, b]) => p.s >= a - 1 && p.s <= b + 1);
  };
  // (a city street's short link between two junctions keeps no lane dashes: two loose dashes between the junctions'
  // paving read as lines ending in the middle of it - Union Tpke at Austin St, 7 140 m)
  const shortLink =
    !onPlaza &&
    w.tpl.kerbH > 0 &&
    !w.stage &&
    !w.corr &&
    w.cut0 > 0 &&
    w.cut1 > 0 &&
    w.al.length - w.cut0 - w.cut1 < SHORT_LINK;
  for (const line of w.sec.paint) {
    if (shortLink && line.dash) continue;
    const ts = line.double ? [line.t - 0.11, line.t + 0.11] : [line.t];
    // (an edge line a `noEdgeLine` patch leaves out over part of the way: painted only on the rest)
    const gaps = line.edge
      ? (net.noEdgeLines.get(`${w.id}/${line.t > 0 ? 0 : 1}`) ?? [])
      : [];
    const runs = gaps.length ? keepRuns(s0, s1, gaps) : [[s0, s1]];
    for (const t of ts)
      for (const [s0, s1] of runs) {
        if (
          !line.dash &&
          line.edge &&
          (w.merge0 || w.merge1 || w.tpl.rank >= 6)
        ) {
          // (the map's lane-drop dots, `rampLineDots`: a dot at the start of each step)
          const dots = net.rampLineDots;
          const step = dots?.every ?? 3;
          let runFrom = s0;
          for (let a = s0; a < s1; a += step) {
            const b = Math.min(s1, a + step);
            const beside = rampBeside((a + b) / 2, t);
            if (beside) {
              if (runFrom < a)
                paintStrip(
                  net,
                  w,
                  tiles,
                  runFrom,
                  a,
                  t,
                  line.w,
                  line.color === 'yellow',
                  hidden,
                  pf,
                );
              if (dots || Math.round(a / 3) % 3 === 0)
                paintStrip(
                  net,
                  w,
                  tiles,
                  a,
                  dots ? Math.min(b, a + dots.dash) : b,
                  t,
                  line.w,
                  line.color === 'yellow',
                  hidden,
                  pf,
                );
              runFrom = b;
            }
          }
          if (runFrom < s1)
            paintStrip(
              net,
              w,
              tiles,
              runFrom,
              s1,
              t,
              line.w,
              line.color === 'yellow',
              hidden,
              pf,
            );
          continue;
        }
        if (!line.dash) {
          paintStrip(
            net,
            w,
            tiles,
            s0,
            s1,
            t,
            line.w,
            line.color === 'yellow',
            hidden,
            pf,
          );
          continue;
        }
        // a white lane line in the tight curves of a template with `solidLaneRadius`: double solid there
        const solid =
          line.color === 'white' ? solidLaneRuns(w, s0, s1, net.stage) : [];
        // (and the map's own double solid stretches of the stage road, `solidLanes`, merged with the curves')
        if (line.color === 'white' && w.stage && net.solidLanes.length)
          solid.splice(
            0,
            solid.length,
            ...mergeRuns([
              ...solid,
              ...net.solidLanes.map((r): [number, number] => [
                Math.max(s0, r.from),
                Math.min(s1, r.to),
              ]),
            ]),
          );
        for (const [a, b] of solid)
          for (const d of [-SOLID_GAP / 2, SOLID_GAP / 2])
            paintStrip(net, w, tiles, a, b, t + d, line.w, false, hidden, pf);
        const dashLen = line.dashLen ?? 3;
        const every = line.dashEvery ?? 12;
        const inSolid = (a: number) =>
          solid.some(([u, v]) => a + dashLen > u && a < v);
        for (let a = Math.ceil(s0 / every) * every; a < s1; a += every)
          if (!inSolid(a))
            paintStrip(
              net,
              w,
              tiles,
              a,
              Math.min(s1, a + dashLen),
              t,
              line.w,
              false,
              hidden,
              pf,
            );
      }
  }
}

/**
 * The network stage way's pavement edges at each of the stage Road's samples (m, left and right of its line): the
 * template's pavement times the way's scale on that side (`scaleAt`: surveyed widths, a lane added along the road).
 * The stage way runs on the samples' own distances (`Network.addStage`), so sample i lies on the way at its `dist`.
 */
export function stageEdges(
  net: Network,
  samples: readonly { dist: number }[],
): { l: Float64Array; r: Float64Array } {
  const w = net.stage;
  const l = new Float64Array(samples.length);
  const r = new Float64Array(samples.length);
  samples.forEach((p, k) => {
    const fr = frameAt(w, p.dist);
    l[k] = w.sec.paveL * scaleAt(w, fr.i, fr.f, 0);
    r[k] = w.sec.paveR * scaleAt(w, fr.i, fr.f, 1);
  });
  return { l, r };
}

/** A lined road tile's plain twin (`Surfacing.plain`), the tile the stage ribbon lays under painted lines. */
export function plainTwin(tex: RoadTexture): RoadTexture | undefined {
  return SURFACINGS[tex as SurfacingId]?.plain?.tile as RoadTexture | undefined;
}

/** The stage road's painted lines (`stageLines`): rows this far apart (m), the shortest piece kept (m). */
const STAGE_LINE_ROW = 0.5;
const STAGE_LINE_MIN = 1;
/** Fresh road paint's colour (sRGB; the worn tile's `ROAD_PAINT`, engine/textures.ts). */
const FRESH_PAINT = '#d6d6ce';
/** A paint piece shorter than this is left out (m). */
const STAGE_LINE_PIECE = 0.05;
/** Over the ribbon: v1's road paint lift over the land the ribbon lies on (world/road-markings.ts LIFT). */
const STAGE_LINE_LIFT = 0.036;
/** An edge line stops where another paving lies this far past the edge (m), or a mouth's blend passes this weight. */
const STAGE_LINE_PROBE = 0.6;
const STAGE_LINE_MOUTH = 0.2;
/**
 * A lane beside the stage road (`stageLines`): looked for this far past the edge (m), running within this |cos| of
 * the road, its paving within this gap of the edge (m).
 */
const STAGE_LANE_PROBE = 1.5;
const STAGE_LANE_COS = 0.94;
const STAGE_LANE_GAP = 0.6;

/**
 * Roads 2.5 (`NetworkDef.stageOnNetwork`): the stage road's lines as paint on its curve, where its paving's tile had them
 * (`Surfacing.plain`: the ribbon lays the plain twin). Each edge line keeps `inset` m in from its own pavement edge (a
 * road widening on one side moves that line alone), the centre line lies on the lane boundary (the reference line of a
 * two-way road), so the lines are no longer a share of the road's width. An edge line stops where the edge opens: a
 * side road's mouth, a lane or a landmark's paving beside it.
 */
function stageLines(
  world: World,
  net: Network,
  field: NetField,
  tiles: Tiles,
): void {
  const w = net.stage;
  const hf = world.analytic;
  const edgeL = (fr: Frame) => w.sec.paveL * scaleAt(w, fr.i, fr.f, 0);
  const edgeR = (fr: Frame) => w.sec.paveR * scaleAt(w, fr.i, fr.f, 1);
  // (a stretch's edge line stops where the edge opens: a mouth, a lane or a landmark's paving beside it)
  const open = (fr: Frame, t: number, sg: number, inset: number) => {
    const o = t + sg * (inset + STAGE_LINE_PROBE);
    const ox = fr.x + fr.tz * o;
    const oz = fr.z - fr.tx * o;
    return (
      mouthBlendAt(world, fr.x + fr.tz * t, fr.z - fr.tx * t) >=
        STAGE_LINE_MOUTH ||
      field.pavedByOther(ox, oz, hf.height(ox, oz), w, 0, 0.6) ||
      world.landmarks.some((l) => l.surfaceAt?.(ox, oz) === 'tarmac')
    );
  };
  // a lane running on beside the edge (a third lane paved as its own way): the stage lateral of its outer edge
  const near = new Map<number, Projection>();
  const laneOut = (fr: Frame, sg: number, edge: number) => {
    const ox = fr.x + fr.tz * sg * (edge + STAGE_LANE_PROBE);
    const oz = fr.z - fr.tx * sg * (edge + STAGE_LANE_PROBE);
    let out: number | undefined;
    for (const [qi, p] of net.nearLines(
      ox,
      oz,
      STAGE_LANE_PROBE + 1,
      near,
      (q) => q === w || q.internal || !!q.tpl.footpath,
    )) {
      const q = net.ways[qi];
      const al = q.al;
      const i = Math.min(al.n - 2, p.i);
      if (Math.abs(fr.tx * al.tx[i] + fr.tz * al.tz[i]) < STAGE_LANE_COS)
        continue;
      const cx = al.x[i] + (al.x[i + 1] - al.x[i]) * p.f;
      const cz = al.z[i] + (al.z[i + 1] - al.z[i]) * p.f;
      const c = sg * ((cx - fr.x) * fr.tz - (cz - fr.z) * fr.tx);
      const half = (q.sec.paveL + q.sec.paveR) / 2;
      // (a lane against the edge, not a road beyond a verge)
      if (c - half > edge + STAGE_LANE_GAP) continue;
      out = Math.max(out ?? -Infinity, c + half);
    }
    return out;
  };
  for (const sp of w.props.spans) {
    const pr = sp.props;
    const set: LineSet | undefined = pr.lines
      ? LINE_SETS[pr.lines]
      : SURFACINGS[pr.material].plain;
    if (!set) continue;
    const n = Math.max(1, Math.round((sp.to - sp.from) / STAGE_LINE_ROW));
    const rows = Array.from({ length: n + 1 }, (_, k) =>
      frameAt(w, sp.from + ((sp.to - sp.from) * k) / n),
    );
    const lines: StageLine[] = [];
    for (const side of [0, 1] as const) {
      const sg = side === 0 ? 1 : -1;
      const at = (fr: Frame) =>
        sg * ((side === 0 ? edgeL : edgeR)(fr) - set.inset);
      const gap =
        pr.gap === 'both' || pr.gap === (side === 0 ? 'left' : 'right');
      const edge = (fr: Frame) => (side === 0 ? edgeL : edgeR)(fr);
      // a lane or a widening paved beside the edge (its own way): the edge line runs on, inset from the stage road's
      // edge (the owner's drawing at the big hairpin: lanes keep their width where the paving widens)
      const beside = (fr: Frame) => laneOut(fr, sg, edge(fr)) !== undefined;
      lines.push({
        at,
        paint: side === 0 ? set.left : set.right,
        // (a stretch's own lines open where its data says, a tile's where the edge opens)
        shown: (fr) =>
          !gap &&
          (!!pr.lines || beside(fr) || !open(fr, at(fr), sg, set.inset)),
      });
    }
    lines.push(...laneLines(w, pr, set, edgeL, edgeR));
    for (const line of lines) {
      const shown = rows.map((fr) => line.shown?.(fr) ?? true);
      // runs of shown rows, each cut into the line's paint pieces, each piece one strip
      for (let a = 0; a < rows.length;) {
        if (!shown[a]) {
          a++;
          continue;
        }
        let b = a;
        while (b + 1 < rows.length && shown[b + 1]) b++;
        const s0 = rows[a].s;
        const s1 = rows[b].s;
        a = b + 1;
        if (s1 - s0 < STAGE_LINE_MIN) continue;
        const origin = line.dashFromRun ? s0 : 0;
        for (const [p0, p1] of paintPieces(
          line.paint,
          set.period,
          s0,
          s1,
          origin,
        ))
          stagePaint(w, hf, tiles, line.at, set, line.width, p0, p1);
      }
    }
  }
}

/** One line of the stage road: its lateral (m, + left) at a row, its paint, where it shows (default everywhere). */
interface StageLine {
  at: (fr: Frame) => number;
  paint: LinePaint;
  shown?: (fr: Frame) => boolean;
  /** Its width (default the set's), and whether its dashes start where its run does (lane lines) or at the road's 0. */
  width?: number;
  dashFromRun?: boolean;
}

/** A double centre line: each line this far off the lane boundary and this wide (m; Vodno's first crossroad). */
const DOUBLE_LINE = { off: 0.12, width: 0.13 };
/** A line between two lanes of one direction shows where the lane it opens is this share of a lane wide. */
const LANE_ROOM = 0.45;

/**
 * A stretch's lines between its lanes (`RoadProps.lanes`): the line where the directions meet (`centre`: single,
 * double or none) and the lines between lanes of one direction. With the template's lanes the directions meet on the
 * reference line; where one direction has lanes the template does not (a lane added along the road) the other keeps
 * its lanes, `laneW` each from its own edge, and the gaining side shares the rest - so the lines follow the lanes, not
 * a share of the road's width, whether the road was widened by its lanes (`Way.kx`) or by the map's own widths.
 */
export function laneLines(
  w: Way,
  pr: RoadProps,
  set: LineSet,
  edgeL: (fr: Frame) => number,
  edgeR: (fr: Frame) => number,
): StageLine[] {
  const [f, b] = pr.lanes;
  const [f0, b0] = w.tpl.lanes;
  const out: StageLine[] = [];
  const meet: (fr: Frame) => number =
    w.sec.oneway || (f === f0 && b === b0)
      ? () => 0
      : b === b0
        ? (fr) => edgeL(fr) - b * pr.laneW
        : f === f0
          ? (fr) => f * pr.laneW - edgeR(fr)
          : () => 0;
  if (!w.sec.oneway && f > 0 && b > 0) {
    const kind = pr.centre ?? 'single';
    if (kind === 'single') out.push({ at: meet, paint: set.centre });
    else if (kind === 'double')
      for (const d of [-DOUBLE_LINE.off, DOUBLE_LINE.off])
        out.push({
          at: (fr) => meet(fr) + d,
          paint: set.centre,
          width: DOUBLE_LINE.width,
        });
  }
  // the lanes of each direction share its part of the road; a line between them shows where the lane it opens is wide
  // enough (`LANE_ROOM`)
  const parts: [
    number,
    number,
    (fr: Frame) => number,
    (fr: Frame) => number,
  ][] = w.sec.oneway
    ? [[f, f0, (fr) => -edgeR(fr), edgeL]]
    : [
        [f, f0, (fr) => -edgeR(fr), meet],
        [b, b0, meet, edgeL],
      ];
  for (const [nl, nl0, lo, hi] of parts)
    for (let k = 1; k < nl; k++)
      out.push({
        at: (fr) => lo(fr) + ((hi(fr) - lo(fr)) * k) / nl,
        paint: set.lane,
        dashFromRun: true,
        shown: (fr) =>
          hi(fr) - lo(fr) - Math.min(nl - 1, nl0) * pr.laneW >=
          LANE_ROOM * pr.laneW,
      });
  return out;
}

/**
 * The pieces of `paint` (repeating every `period` m from `origin`, default the road's 0) inside [s0, s1]: one piece
 * for a solid line.
 */
export function paintPieces(
  paint: LinePaint,
  period: number,
  s0: number,
  s1: number,
  origin = 0,
): [number, number][] {
  if (paint === 'solid') return [[s0, s1]];
  const out: [number, number][] = [];
  for (
    let k = Math.floor((s0 - origin) / period);
    origin + k * period < s1;
    k++
  )
    for (const [a, b] of paint) {
      const from = Math.max(s0, origin + k * period + a);
      const to = Math.min(s1, origin + k * period + b);
      if (to - from >= STAGE_LINE_PIECE) out.push([from, to]);
    }
  return out;
}

/** One strip of paint along `w` from s0 to s1 at the lateral `at` gives (rows every STAGE_LINE_ROW m). */
function stagePaint(
  w: Way,
  hf: World['analytic'],
  tiles: Tiles,
  at: (fr: Frame) => number,
  set: LineSet,
  lineWidth: number | undefined,
  s0: number,
  s1: number,
): void {
  const n = Math.max(1, Math.ceil((s1 - s0) / STAGE_LINE_ROW));
  const fr0 = frameAt(w, s0);
  const width = lineWidth ?? set.width;
  const acc = tiles.at(set.fresh ? 'paintFresh' : 'paint', fr0.x, fr0.z);
  let prev: [number, number] | undefined;
  for (let k = 0; k <= n; k++) {
    const fr = k === 0 ? fr0 : frameAt(w, s0 + ((s1 - s0) * k) / n);
    const t = at(fr);
    const ids = [-width / 2, width / 2].map((d) => {
      const x = fr.x + fr.tz * (t + d);
      const z = fr.z - fr.tx * (t + d);
      return acc.v(
        x,
        hf.height(x, z) + STAGE_LINE_LIFT,
        z,
        d < 0 ? 0 : 1,
        fr.s / PAINT_TILE,
        set.tone,
      );
    }) as [number, number];
    // (the right point first: wound to face up as the way's rows)
    if (prev) acc.idx.push(prev[0], ids[0], ids[1], prev[0], ids[1], prev[1]);
    prev = ids;
  }
}

/** [s0, s1] less the runs `gaps` leaves out (each kept run at least 0.5 m long). */
function keepRuns(
  s0: number,
  s1: number,
  gaps: [number, number][],
): [number, number][] {
  let out: [number, number][] = [[s0, s1]];
  for (const [a, b] of gaps)
    out = out.flatMap(([u, v]): [number, number][] =>
      b <= u || a >= v
        ? [[u, v]]
        : [
            ...(a > u ? [[u, a] as [number, number]] : []),
            ...(b < v ? [[b, v] as [number, number]] : []),
          ],
    );
  return out.filter(([u, v]) => v - u >= 0.5);
}

/** A turn arrow's length, its stem's width, the head's length and width (m; NYC street arrows). */
const ARROW_L = 4.2;
const ARROW_STEM = 0.22;
const ARROW_HEAD_L = 1.3;
const ARROW_HEAD_W = 0.95;
/** Turn arrows stand this far before a way's end (the stop line), a second set ARROW_AGAIN further back (m). */
const ARROW_BEFORE = 9;
const ARROW_AGAIN = 30;

/**
 * One arrow glyph as convex pieces in (u along the lane, v to its left), m: a stem and a head per direction of
 * `turn` (an OSM turn:lanes entry, e.g. "through;right"); empty for none.
 */
export function arrowGlyph(turn: string): [number, number][][] {
  const out: [number, number][][] = [];
  const st = ARROW_STEM / 2;
  const head = (u: number, v: number, du: number, dv: number) => {
    // a head at (u, v) pointing along (du, dv)
    const n = Math.hypot(du, dv);
    const ax = du / n;
    const ay = dv / n;
    const bu = u - ax * ARROW_HEAD_L;
    const bv = v - ay * ARROW_HEAD_L;
    out.push([
      [u, v],
      [bu - ay * (ARROW_HEAD_W / 2), bv + ax * (ARROW_HEAD_W / 2)],
      [bu + ay * (ARROW_HEAD_W / 2), bv - ax * (ARROW_HEAD_W / 2)],
    ]);
    return [bu, bv] as const;
  };
  const kinds = turn.split(';').map((k) => k.trim());
  const bend = ARROW_L - ARROW_HEAD_L - 0.9;
  let stem = 0;
  for (const k of kinds) {
    if (k === 'through') {
      head(ARROW_L, 0, 1, 0);
      stem = Math.max(stem, ARROW_L - ARROW_HEAD_L);
    } else if (k === 'left' || k === 'right') {
      const sg = k === 'left' ? 1 : -1;
      const [, bv] = head(bend + st, sg * 1.75, 0, sg);
      out.push([
        [bend - st, 0],
        [bend + st, 0],
        [bend + st, bv],
        [bend - st, bv],
      ]);
      stem = Math.max(stem, bend + st);
    } else if (
      k === 'slight_left' ||
      k === 'slight_right' ||
      k.startsWith('merge_to')
    ) {
      const sg = k === 'slight_left' || k === 'merge_to_left' ? 1 : -1;
      const [bu, bv] = head(ARROW_L - 0.2, sg * 0.9, 1, sg * 0.6);
      out.push([
        [bend - 0.6, -st],
        [bend - 0.6, st],
        [bu, bv + st],
        [bu, bv - st],
      ]);
      stem = Math.max(stem, bend - 0.6);
    }
  }
  if (stem > 0)
    out.push([
      [0, -st],
      [stem, -st],
      [stem, st],
      [0, st],
    ]);
  return out;
}

/**
 * Turn arrows from OSM `turn:lanes` (`TagSet.turnFwd` / `turnBack`) in each lane before a way's ends at a junction:
 * one set ARROW_BEFORE m before the stop line, a second ARROW_AGAIN m further back on a long approach (drive videos,
 * the Kew Gardens streets). Lanes from the way's own lane lines, counted from the centre (one-way: from its left).
 */
function turnArrows(net: Network, field: NetField, w: Way, tiles: Tiles): void {
  const { turnFwd, turnBack } = w.tags;
  if (w.stage || w.tpl.pave === 'terrain' || (!turnFwd && !turnBack)) return;
  const L = w.al.length;
  // (cut back to a survey plaza's rim: out to its own junctions, on the plaza's paving)
  const s0 = w.plazaCut ? w.plazaCut[0] : w.cut0;
  const s1 = L - (w.plazaCut ? w.plazaCut[1] : w.cut1);
  const onPlaza = (s: number) => s < w.cut0 || s > L - w.cut1;
  const sec = w.sec;
  const centre = sec.oneway
    ? sec.paveL
    : (sec.paint.find((p) => p.color === 'yellow')?.t ?? 0);
  const bounds = [...new Set(sec.paint.map((p) => +p.t.toFixed(2)))];
  const lanesOf = (dir: 1 | -1, n: number): number[] => {
    // the lane line laterals on this direction's side, from its left (the centre) outwards
    const edges = [centre, ...bounds.filter((t) => (t - centre) * dir < -0.3)]
      .concat(dir === 1 ? [-sec.paveR] : [sec.paveL])
      .sort((a, b) => (b - a) * dir);
    const uniq = edges.filter(
      (t, i) => i === 0 || Math.abs(t - edges[i - 1]) > 1.5,
    );
    const out: number[] = [];
    for (let i = 0; i + 1 < uniq.length && out.length < n; i++)
      out.push((uniq[i] + uniq[i + 1]) / 2);
    return out;
  };
  const place = (turns: string, dir: 1 | -1, end: number) => {
    const list = turns.split('|');
    const lanes = lanesOf(dir, list.length);
    if (lanes.length < list.length) return;
    for (const back of [ARROW_BEFORE, ARROW_BEFORE + ARROW_AGAIN]) {
      const sTip = end - dir * back;
      const sTail = sTip - dir * ARROW_L;
      if (sTail < s0 + 2 || sTail > s1 - 2 || sTip < s0 + 2 || sTip > s1 - 2)
        continue;
      for (let i = 0; i < list.length; i++) {
        const glyph = arrowGlyph(list[i]);
        if (!glyph.length) continue;
        const t0 = lanes[i];
        const at = (u: number, v: number) => {
          const fr = frameAt(w, sTail + dir * u);
          const t = t0 + dir * v;
          const [x, z] = lat(fr, t);
          const own = net.surfaceAt(w, fr.i, fr.f, t);
          const h = onPlaza(fr.s) ? paintOnPlaza(field, x, z, own) : own;
          return { x, z, h: h + PAINT_LIFT * 1.5 };
        };
        const mid = at(ARROW_L / 2, 0);
        if (
          Number.isNaN(mid.h) ||
          Number.isNaN(at(0, 0).h) ||
          Number.isNaN(at(ARROW_L, 0).h)
        )
          continue;
        const o = field.pavedByOther(mid.x, mid.z, mid.h, w, 0.5);
        if (o && o.tpl.rank > w.tpl.rank) continue;
        const acc = tiles.at('paint', mid.x, mid.z);
        for (const poly of glyph) {
          const vs = poly.map(([u, v]) => {
            const p = at(u, v);
            return acc.v(p.x, p.h, p.z, v, u / PAINT_TILE, WHITE);
          });
          // (front faces up: a piece counter-clockwise in (u, v) is so seen from above, either direction - a turn of
          // 180 degrees; a clockwise one is wound the other way)
          let area = 0;
          for (let k = 0; k < poly.length; k++) {
            const [u0, v0] = poly[k];
            const [u1, v1] = poly[(k + 1) % poly.length];
            area += u0 * v1 - u1 * v0;
          }
          for (let k = 1; k + 1 < vs.length; k++)
            if (area > 0) acc.tri(vs[0], vs[k], vs[k + 1]);
            else acc.tri(vs[0], vs[k + 1], vs[k]);
        }
      }
    }
  };
  if (turnFwd && !w.merge1) place(turnFwd, 1, s1);
  if (turnBack && !sec.oneway && !w.merge0) place(turnBack, -1, s0);
}

/** The two lines of a double solid lane line, centre to centre (m). */
const SOLID_GAP = 0.22;
/** A tight curve's double solid line runs on this far past it (m); straights shorter than SOLID_JOIN keep it. */
const SOLID_HOLD = 30;
const SOLID_JOIN = 150;
/** Runs [a, b] sorted and joined where they overlap (empty ones dropped). */
function mergeRuns(runs: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of runs
    .filter(([a, b]) => b > a)
    .sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Shortest double solid run (m, holds included): a lone short bend stays dashed. */
const SOLID_MIN = 200;

/**
 * Stretches [s0, s1] of way `w` between from / to where its lane line is double solid (`Template.solidLaneRadius`). The
 * stage road's other carriageway (`corr`) takes the stage road's curves at its station: one corridor, the line in the
 * same bends (drive videos, both directions); its own OSM line wobbles where the ramps join.
 */
export function solidLaneRuns(
  w: Way,
  from: number,
  to: number,
  stage?: Way,
): [number, number][] {
  const R = w.tpl.solidLaneRadius;
  if (!R) return [];
  const { n, s, k } = w.al;
  const corr = stage && stage !== w ? w.corr : undefined;
  const step = stage ? stage.al.length / Math.max(1, stage.al.n - 1) : 1;
  const runs: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    let ki = k[i];
    if (corr) {
      // (off the corridor: no stage curve to follow, dashed)
      if (Number.isNaN(corr[i])) continue;
      ki = stage!.al.k[Math.min(stage!.al.n - 1, Math.round(corr[i] / step))];
    }
    if (Math.abs(ki) * R <= 1) continue;
    const a = Math.max(from, s[i] - SOLID_HOLD);
    const b = Math.min(to, s[i] + SOLID_HOLD);
    if (b <= a) continue;
    const last = runs[runs.length - 1];
    if (last && a - last[1] < SOLID_JOIN) last[1] = Math.max(last[1], b);
    else runs.push([a, b]);
  }
  // a single short bend keeps its dashed line (drive video 0:10-0:16, the start bend); the long winding runs get it
  return runs.filter(([a, b]) => b - a >= SOLID_MIN);
}

/** Crosswalks (NYC ladder) and stop bars on the arms of a junction with sidewalks. */
/** A crossing's ladder runs along its arm unless the way at the cut turns further from it than this (cos, ~20 deg). */
const CROSSING_BEND = 0.94;
/** A way shorter than this between its junctions (m) gets one crossing, at its far end: two ladders side by side with a
 * stop bar between them otherwise (80th Road between Kew Gardens Road and Queens Blvd, 7 420 m): one ladder, its stop bar
 * and the other ladder take 12 m, and two ladders 2 m apart still read as one doubled. */
const CROSSING_ONE = 15;
/** A survey plaza's OSM crossing across the same street this close to a junction arm's ladder (m) is that crossing: the
 * arm paints none (two ladders 4.7 m apart one behind the other on Kew Gardens Road at the Queens Blvd plaza, 7 420 m). */
const CROSSING_TWIN = 6;

/** The nearest point to (x, z) on the segments of a polyline (flat x, z) running across direction (dx, dz) (within 60
 * deg of square to it), and its distance: a crossing over the same street, not one over the next arm round the corner. */
function acrossNearest(
  pts: number[],
  x: number,
  z: number,
  dx: number,
  dz: number,
): { d: number; x: number; z: number } {
  let best = { d: Infinity, x, z };
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const ax = pts[k];
    const az = pts[k + 1];
    const ex = pts[k + 2] - ax;
    const ez = pts[k + 3] - az;
    const l2 = ex * ex + ez * ez || 1e-9;
    if (Math.abs(ex * dx + ez * dz) > 0.5 * Math.sqrt(l2)) continue;
    const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
    const px = ax + ex * u;
    const pz = az + ez * u;
    const d = Math.hypot(px - x, pz - z);
    if (d < best.d) best = { d, x: px, z: pz };
  }
  return best;
}

function crossings(
  net: Network,
  field: NetField,
  j: Junction,
  tiles: Tiles,
  onPlaza = false,
): void {
  const pf = onPlaza ? field : undefined;
  // (a mouth on a through road, `throughJunctions`: across that road too, each side of the mouth - no stop bar on it)
  const hostArms = j.mouth?.hostArms ?? [];
  for (const a of [...j.arms, ...hostArms]) {
    const w = a.way;
    if (w.tpl.kerbH <= 0 || w.tpl.sidewalkW <= 0) continue;
    // never painted on a higher-ranked road's pavement (a street whose OSM line bends onto the parkway beside it)
    const hidden = (x: number, z: number, h: number) => {
      const o = field.pavedByOther(x, z, h, w);
      return !!o && o.tpl.rank > w.tpl.rank;
    };
    const L = w.al.length;
    const room = onPlaza
      ? L - (w.plazaCut?.[0] ?? w.cut0) - (w.plazaCut?.[1] ?? w.cut1)
      : L - w.cut0 - w.cut1;
    if (room - (hostArms.includes(a) ? a.cut : 0) < 9) continue;
    const at = (d: number) => (a.atEnd ? L - a.cut - d : a.cut + d);
    const sec = w.sec;
    // ladder bars along the street, 0.6 m wide every 1.2 m across the pavement
    // (off a plaza: square to the junction's edge, straight out along the arm from the way's point at the cut - a way
    // bending into its node drew them skewed, fanned or with bars of growing length, Kew Gardens 7 000 / 7 140 m)
    const fr0 = frameAt(w, at(0));
    const h0 = net.surfaceAt(w, fr0.i, fr0.f, 0);
    // (out along the arm; where the way leaves its node at a sharp bend, along the way itself at the cut - the arm's
    // line would swing the ladder across the next arm's crossing, Kew Gardens 7 420 m)
    const sgo = a.atEnd ? -1 : 1;
    const bent = fr0.tx * sgo * a.dx + fr0.tz * sgo * a.dz < CROSSING_BEND;
    const ox = bent ? fr0.tx * sgo : a.dx;
    const oz = bent ? fr0.tz * sgo : a.dz;
    // (the way's own lateral: left of its running direction)
    const [vx, vz] = a.atEnd ? [-ox, -oz] : [ox, oz];
    const pt = (d: number, t: number): [number, number] => [
      fr0.x + ox * d + vz * t,
      fr0.z + oz * d - vx * t,
    ];
    const surf = (x: number, z: number) => {
      const top = field.top(x, z, h0 + 0.5);
      if (!top || top.surface === 'grass' || Math.abs(top.h - h0) > 0.5)
        return undefined;
      return hidden(x, z, top.h) ? undefined : top.h;
    };
    // (the plaza's own crossing over this arm, from OSM: painted by the plaza)
    const [mx, mz] = pt(2.1, (sec.paveL - sec.paveR) / 2);
    // (how far out along the arm that crossing lies: the stop bar stands behind it)
    let twinD: number | undefined;
    for (const p of net.plazas) {
      if (mx < p.minX - 10 || mx > p.maxX + 10) continue;
      if (mz < p.minZ - 10 || mz > p.maxZ + 10) continue;
      for (const c of p.crosswalks) {
        const n = acrossNearest(c, mx, mz, ox, oz);
        if (n.d < CROSSING_TWIN)
          twinD = 2.1 + (n.x - mx) * ox + (n.z - mz) * oz;
      }
    }
    const twin = twinD !== undefined;
    if (!onPlaza && !twin && (a.atEnd || room >= CROSSING_ONE)) {
      // (whole bars only, and none where most of them would lie off the pavement - over a trench beside the street,
      // broken stubs of bars at Austin St's portal, 7 140 m)
      const bars: number[] = [];
      let all = 0;
      for (let t = -sec.paveR + 0.45; t < sec.paveL - 0.3; t += 1.2) {
        all++;
        let whole = true;
        for (const d of [0.6, 2.1, 3.6])
          for (const e of [0, 0.6])
            if (surf(...pt(d, t + e)) === undefined) whole = false;
        if (whole) bars.push(t);
      }
      if (bars.length >= Math.max(2, all * CROSSING_KEEP))
        for (const t of bars)
          paintLine(
            tiles,
            surf,
            ...pt(0.6, t + 0.3),
            ...pt(3.6, t + 0.3),
            0.6,
            false,
          );
    }
    if (hostArms.includes(a)) continue;
    // stop bar across the lanes coming in
    let tIn0: number;
    let tIn1: number;
    if (sec.oneway) {
      if (!a.atEnd) continue;
      tIn0 = -sec.paveR;
      tIn1 = sec.paveL;
    } else if (a.atEnd) {
      tIn0 = -sec.paveR;
      tIn1 = 0;
    } else {
      tIn0 = 0;
      tIn1 = sec.paveL;
    }
    const b0 = Math.min(at(4.3), at(4.75));
    const b1 = Math.max(at(4.3), at(4.75));
    // (in 0.6 m pieces across: each one is tested against the higher road's pavement on its own)
    const lo = Math.min(tIn0, tIn1) + 0.15;
    const hi = Math.max(tIn0, tIn1) - 0.15;
    if (!onPlaza) {
      // (behind the plaza's own crossing where it has one: never left standing in front of it, 2 438,-1 747)
      const bar = twinD !== undefined ? twinD + 2.8 : 4.525;
      // (none where most of it would lie off the pavement: stubs of a bar over the trench beside the street, Austin
      // St's portal, 7 140 m)
      let on = 0;
      let all = 0;
      for (let t = lo; t <= hi; t += 0.3, all++)
        if (surf(...pt(bar, t)) !== undefined) on++;
      if (on >= all * CROSSING_KEEP)
        paintLine(tiles, surf, ...pt(bar, lo), ...pt(bar, hi), 0.45, false);
      continue;
    }
    const pieces = Math.max(1, Math.round((hi - lo) / 0.6));
    for (let k = 0; k < pieces; k++)
      paintStrip(
        net,
        w,
        tiles,
        b0,
        b1,
        lo + ((k + 0.5) * (hi - lo)) / pieces,
        (hi - lo) / pieces,
        false,
        hidden,
        pf,
      );
  }
}

// --- junctions ---------------------------------------------------------------------------------------------------------

/** Triangulate a flat outline and split the triangles until no edge is longer than `max` m. */
/** A raised plaza island's kerb over the paving (m, v1 plazas.ts `ISLAND_KERB`). */
const PLAZA_KERB = 0.15;

/**
 * A survey plaza (`NetworkDef.plazas`): one paved surface over its area on the plaza's height field (none over the open
 * cut below), its islands / sidewalks raised by PLAZA_KERB with a kerb face round them.
 */
/** A raised plaza island narrower than this on average (2 area / perimeter, m) or smaller (m²) is a clip sliver. */
const ISLAND_MIN_W = 1.2;
const ISLAND_MIN_AREA = 10;
/** An island's top keeps to its own level within this (m): no part of it follows the paving down a drop. */
const ISLAND_STEP = 1;
/** ... within this distance of the open cut (m); further away a long island follows the paving's slope. */
const ISLAND_NEAR_CUT = 4;
/** An island kerb face's step along its edge (m). */
const KERB_STEP = 0.75;

/**
 * The plaza's raised islands drawn: the planimetric layers overlap (an island and the sidewalk over it, the same
 * polygon twice) and leave clip slivers, so the largest go first, a piece mostly inside one already kept is dropped
 * (two coplanar tops fight) and slivers are dropped.
 */
function raisedIslands(pl: Plaza): Plaza['islands'] {
  const size = (p: number[]) => {
    let a = 0;
    let l = 0;
    for (let k = 0, n = p.length; k < n; k += 2) {
      const q = (k + 2) % n;
      a += p[k] * p[q + 1] - p[q] * p[k + 1];
      l += Math.hypot(p[q] - p[k], p[q + 1] - p[k + 1]);
    }
    return { a: Math.abs(a) / 2, w: l ? Math.abs(a) / l : 0 };
  };
  const all = pl.islands
    .filter((il) => il.kind !== 'painted' && il.pts.length >= 6)
    .map((il) => ({ il, ...size(il.pts) }))
    .filter((c) => c.a >= ISLAND_MIN_AREA && c.w >= ISLAND_MIN_W)
    .sort((a, b) => b.a - a.a);
  const kept: Plaza['islands'] = [];
  for (const { il } of all) {
    const n = il.pts.length / 2;
    const covered = kept.some((o) => {
      let k = 0;
      for (let i = 0; i < il.pts.length; i += 2)
        if (
          inPolygon(o.pts, il.pts[i], il.pts[i + 1]) ||
          polygonDistance(o.pts, il.pts[i], il.pts[i + 1]) < 0.3
        )
          k++;
      return k > n / 2;
    });
    if (!covered) kept.push(il);
  }
  return kept;
}

/** How far (x, z) lies inside the open cut below a plaza (m, < 0 on the paving side): wall lines and portal line. */
export function cutMargin(
  net: Network,
  field: NetField,
  x: number,
  z: number,
): number {
  const line = portalLine(net, x, z);
  const lat = field.cutLateral(x, z, !!line);
  if (lat === -Infinity) {
    // (over the bore past its portal line: the true distance to that line too - a flat -CUT_FAR put the clip on the
    // inner vertex of every grid edge across it, the paving's edge in 1 m steps past the headwall fence, Queens Blvd
    // west hall portal)
    if (!line) return -CUT_FAR;
    const along =
      -((x - line.x) * line.tx + (z - line.z) * line.tz) * line.inward;
    if (along < 0) return Math.max(along, -CUT_FAR);
    // (just behind it, where the field's nearest sample is still the bore's: inside the walls a metre on into the cut)
    if (
      along < PORTAL_BAND &&
      field.cutLateral(
        x - line.tx * line.inward * PORTAL_BAND,
        z - line.tz * line.inward * PORTAL_BAND,
        true,
      ) > 0
    )
      return along;
    return -CUT_FAR;
  }
  // (away from a portal the wall lines alone: their true distance on the paving side too - a flat -CUT_FAR there put
  // the clip on the inner vertex of every grid edge across the line, the paving's edge in 1 m teeth over the coping,
  // Austin St 7 140 m)
  if (!line) return lat;
  const along =
    -((x - line.x) * line.tx + (z - line.z) * line.tz) * line.inward;
  // (outside both, the nearer of the two: past the wall lines over the bore just behind the portal line the line is
  // the edge - the wall line's distance there put the clip 0.5 m out over the cut, teeth past the headwall fence,
  // Queens Blvd west hall portal)
  return lat < 0 && along < 0 ? Math.max(lat, along) : Math.min(lat, along);
}

/** A paving triangle steeper than 60 degrees and over PAVE_STEP_MAX m tall hangs between two levels - a corner took
 * the road down in the cut or under a deck, the others the street level - and would stand as a wall: none drawn. */
const PAVE_STEP_MAX = 1;

function hanging(
  pts: [number, number][],
  hs: (number | undefined)[],
  a: number,
  b: number,
  c: number,
): boolean {
  const ha = hs[a];
  const hb = hs[b];
  const hc = hs[c];
  if (ha === undefined || hb === undefined || hc === undefined) return false;
  if (Math.max(ha, hb, hc) - Math.min(ha, hb, hc) <= PAVE_STEP_MAX)
    return false;
  // (steeper than 60 degrees: its normal under half way up)
  const ux = pts[b][0] - pts[a][0];
  const uy = hb - ha;
  const uz = pts[b][1] - pts[a][1];
  const vx = pts[c][0] - pts[a][0];
  const vy = hc - ha;
  const vz = pts[c][1] - pts[a][1];
  const ny = uz * vx - ux * vz;
  return (
    Math.abs(ny) < 0.5 * Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx)
  );
}

/** A cut edge vertex takes the height between its edge's two ends only within this of each other (m): past it the
 * outside end is down in the trench and the paving would hang into it - the inside end's height. */
const CLIP_STEP_MAX = 1;

/**
 * The paving side (margin < 0) of triangle t, cut along margin 0 by linear interpolation: one triangle or two. A new
 * vertex takes the height between its edge's two ends (the inside one's own, or the outside one's where it has none).
 */
function clipToCut(
  acc: Acc,
  pts: [number, number][],
  hs: (number | undefined)[],
  cm: number[],
  t: number[],
  ids: number[],
  rise: number,
  tex: number,
  up: boolean,
): void {
  const poly: number[] = [];
  for (let e = 0; e < 3; e++) {
    const a = t[e];
    const b = t[(e + 1) % 3];
    if (cm[a] <= 0) {
      if (ids[a] < 0) return;
      poly.push(ids[a]);
    }
    if (cm[a] <= 0 !== cm[b] <= 0) {
      const f = cm[a] / (cm[a] - cm[b]);
      const x = pts[a][0] + (pts[b][0] - pts[a][0]) * f;
      const z = pts[a][1] + (pts[b][1] - pts[a][1]) * f;
      const ha = hs[a];
      const hb = hs[b];
      const h =
        ha !== undefined &&
        hb !== undefined &&
        Math.abs(hb - ha) <= CLIP_STEP_MAX
          ? ha + (hb - ha) * f
          : cm[a] <= 0
            ? ha
            : hb;
      if (h === undefined) return;
      const id = acc.v(x, h + rise, z, x / tex, z / tex);
      if (up) acc.up.push(id);
      poly.push(id);
    }
  }
  if (poly.length < 3) return;
  // (the outline keeps the triangle's own winding: the same test as the caller's on its first three corners)
  const X = (v: number) => acc.pos[v * 3];
  const Z = (v: number) => acc.pos[v * 3 + 2];
  const Y = (v: number) => acc.pos[v * 3 + 1];
  const order = (p: number, q: number, r: number) => {
    // (and none of its pieces hanging between two levels either)
    if (
      hanging(
        [
          [X(p), Z(p)],
          [X(q), Z(q)],
          [X(r), Z(r)],
        ],
        [Y(p), Y(q), Y(r)],
        0,
        1,
        2,
      )
    )
      return;
    const cross = (X(q) - X(p)) * (Z(r) - Z(p)) - (Z(q) - Z(p)) * (X(r) - X(p));
    if (cross < 0) acc.tri(p, q, r);
    else acc.tri(p, r, q);
  };
  order(poly[0], poly[1], poly[2]);
  if (poly.length === 4) order(poly[0], poly[2], poly[3]);
}

function plazaSurface(
  net: Network,
  field: NetField,
  pl: Plaza,
  tiles: Tiles,
): void {
  const cx = (pl.minX + pl.maxX) / 2;
  const cz = (pl.minZ + pl.maxZ) / 2;
  // an island also stands where the plaza leaves the land to the roads (a median strip in a verge beside them), on
  // that land, or on a street's pavement where the survey's median divides its roadways (Queens Blvd's raised
  // medians between the main lanes and the service roads) - never on a road down in the trench
  // (on the highest paving under it at the plaza's level - the plaza, a street running onto it, a road through it - so
  // no asphalt stands up through the island's top)
  const islandH = (x: number, z: number) => {
    // (an outline point just past the paved area: the plaza's rim there, not the land beyond - teeth up the bank)
    const base =
      field.plazaDrawn(x, z, 0) ??
      field.streetOnPlaza(x, z) ??
      field.plazaNear(x, z);
    const ref = base ?? field.ground(x, z);
    const road = field.top(x, z, ref + 0.5)?.h;
    let h: number | undefined;
    for (const v of [base, road])
      if (v !== undefined && Math.abs(v - ref) < 1)
        h = Math.max(h ?? -Infinity, v);
    if (h !== undefined) return h;
    return field.onPaving(x, z, 0.3) ? undefined : field.ground(x, z);
  };
  const fill = (
    poly: number[],
    mat: MatId,
    rise: number,
    tex: number,
    height: (x: number, z: number) => number | undefined = (x, z) =>
      field.plazaHeight(x, z),
    holes: number[][] = [],
    up = false,
    under: number[][] = [],
    cut?: (x: number, z: number) => number,
    edgeFill = CUT_EDGE_FILL,
  ) => {
    const acc = tiles.at(mat, cx, cz);
    const { pts, tris } = triangulate(poly, 1.5, holes);
    // (under the end of a street running onto it the plaza stays just below that street's pavement)
    const hs = pts.map(([x, z]) => {
      const h = height(x, z);
      return h === undefined ? h : field.underStreet(x, z, h);
    });
    // (clipped to the open cut's edge: a vertex just outside it without a height of its own takes the plaza's nearest)
    const cm = cut ? pts.map(([x, z]) => cut(x, z)) : undefined;
    if (cm)
      for (let k = 0; k < pts.length; k++)
        if (hs[k] === undefined && cm[k] < 0 && cm[k] > -edgeFill)
          hs[k] = field.plazaNear(pts[k][0], pts[k][1]);
    const ids = pts.map(([x, z], k) =>
      hs[k] === undefined
        ? -1
        : acc.v(x, (hs[k] as number) + rise, z, x / tex, z / tex),
    );
    if (up) for (const i of ids) if (i >= 0) acc.up.push(i);
    for (const [a, b, c] of tris) {
      // (one across the cut's edge is clipped first, its corner down in the cut left out - a whole triangle dropped
      // as hanging left 1.5 m teeth along the headwall fence, Queens Blvd west hall portal; the pieces are checked)
      if (cm && (cm[a] > 0 || cm[b] > 0 || cm[c] > 0)) {
        clipToCut(acc, pts, hs, cm, [a, b, c], ids, rise, tex, up);
        continue;
      }
      if (hanging(pts, hs, a, b, c)) continue;
      if (ids[a] < 0 || ids[b] < 0 || ids[c] < 0) continue;
      const [ax, az] = pts[a];
      const [bx, bz] = pts[b];
      const [qx, qz] = pts[c];
      // (only a triangle wholly on the island: one reaching past its outline would leave a gap in the paving)
      const on = (u: number[], x: number, z: number) =>
        inPolygon(u, x, z) || polygonDistance(u, x, z) < 0.05;
      if (under.some((u) => on(u, ax, az) && on(u, bx, bz) && on(u, qx, qz)))
        continue;
      const cross = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
      if (cross < 0) acc.tri(ids[a], ids[b], ids[c]);
      else acc.tri(ids[a], ids[c], ids[b]);
    }
  };
  // (the raised islands are holes in the paving: nothing lies under their tops to show through at a distance)
  const holes: number[][] = [];
  const inside = (p: number[], q: number[]) => {
    for (let k = 0; k < p.length; k += 2)
      if (inPolygon(q, p[k], p[k + 1])) return true;
    return false;
  };
  // (none under a carriageway's own barrier: the survey's median there is the parkway's, asphalt to the barrier foot)
  const raised = raisedIslands(pl).filter((il) => {
    for (let k = 0; k < il.pts.length; k += 2) {
      const [x, z] = [il.pts[k], il.pts[k + 1]];
      if (barrierFoot(net, x, z, islandH(x, z)) !== undefined) return false;
    }
    return true;
  });
  for (const il of raised) {
    let ok = true;
    for (let k = 0; k < il.pts.length && ok; k += 2)
      if (
        !inPolygon(pl.area, il.pts[k], il.pts[k + 1]) ||
        polygonDistance(pl.area, il.pts[k], il.pts[k + 1]) < 0.05
      )
        ok = false;
    if (ok && holes.every((h) => !inside(il.pts, h) && !inside(h, il.pts)))
      holes.push(il.pts);
  }
  fill(
    pl.area,
    'junction',
    0,
    TEX,
    (x, z) => field.plazaDrawn(x, z, PLAZA_UNDER),
    holes,
    true,
    // (and none under an island that could not be a hole - one on the plaza's edge)
    raised.filter((il) => !holes.includes(il.pts)).map((il) => il.pts),
    // (its edge over the trench: straight along the portal line and the wall lines, not the field's 1 m cells)
    (x, z) => cutMargin(net, field, x, z),
    // (and a vertex on its outline just past the field's cells: the plaza's nearest)
    Infinity,
  );
  const kerb = tiles.at('kerb', cx, cz);
  for (const il of raised) {
    // (one level per island: where the paving under it drops away - an island over a tunnel portal, the ramp down in
    // its cut beside the slab - the top ends rather than draping down into the cut)
    const m = il.pts.length / 2;
    const at: number[] = [];
    for (let k = 0; k < m; k++) {
      const h = islandH(il.pts[k * 2], il.pts[k * 2 + 1]);
      if (h !== undefined) at.push(h);
    }
    at.sort((a, b) => a - b);
    const ref = at[at.length >> 1];
    // (clipped to the open cut's edge like the paving: an island never hangs out over the road down in the cut)
    const cut = (x: number, z: number) => cutMargin(net, field, x, z);
    // (a long island follows the paving's slope; only near the cut its top keeps the one level)
    const topH = (x: number, z: number) => {
      const h = islandH(x, z);
      return h === undefined ||
        (Math.abs(h - ref) > ISLAND_STEP && cut(x, z) > -ISLAND_NEAR_CUT)
        ? undefined
        : h;
    };
    fill(
      il.pts,
      il.kind === 'planted' ? 'lawn' : 'island',
      PLAZA_KERB + 0.01,
      SIDEWALK_TEX,
      topH,
      [],
      true,
      [],
      cut,
    );
    // the kerb face: along each edge in short steps on the top's own heights (no teeth where the top's fill bends
    // between the outline's corners), its foot down under the paving beside it
    const foot = (x: number, z: number, h: number) => {
      const p = field.plazaDrawn(x, z, PLAZA_UNDER);
      const pave = Math.min(p ?? h, field.underStreet(x, z, h));
      return Math.min(h, pave) - 0.05;
    };
    let area = 0;
    for (let k = 0; k < m; k++) {
      const q = (k + 1) % m;
      area +=
        il.pts[k * 2] * il.pts[q * 2 + 1] - il.pts[q * 2] * il.pts[k * 2 + 1];
    }
    const ccw = area > 0;
    for (let k = 0; k < m; k++) {
      const [ax, az] = [il.pts[k * 2], il.pts[k * 2 + 1]];
      const q = (k + 1) % m;
      const [bx, bz] = [il.pts[q * 2], il.pts[q * 2 + 1]];
      const L = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(L / KERB_STEP));
      // (the face (a, b, up) turns to the edge's left seen from above: outward on a clockwise outline in x, z)
      const out = !ccw;
      let prev: [number, number] | undefined;
      for (let e = 0; e <= n; e++) {
        const x = ax + ((bx - ax) * e) / n;
        const z = az + ((bz - az) * e) / n;
        const h = cut(x, z) > 0 ? undefined : topH(x, z);
        if (h === undefined) {
          prev = undefined;
          continue;
        }
        const u = e / n;
        const lo = kerb.v(x, foot(x, z, h), z, u, 0, 0.9);
        const hi = kerb.v(x, h + PLAZA_KERB, z, u, 0.15, 0.95);
        if (prev) {
          const [p0, p1] = prev;
          // (one face, turned out of the island: two windings on shared corners would cancel its normals)
          if (out) kerb.idx.push(p0, lo, hi, p0, hi, p1);
          else kerb.idx.push(p0, hi, lo, p0, p1, hi);
        }
        prev = [lo, hi];
      }
    }
  }
  plazaPaint(field, pl, tiles);
}

// --- city street space -------------------------------------------------------------------------------------------------

/** A street space vertex this far (m) under a drawn surface's top is kept ROAD_UNDER under it. */
const UNDER_POKE = 0.5;

/** The street space's height at (x, z), or near it (within 2 m) at the open cut's edge. */
function underNear(field: NetField, x: number, z: number): number | undefined {
  const h = field.underDrawn(x, z, true);
  if (h !== undefined) return h;
  for (const r of [0.75, 1.5, 2.25])
    for (let a = 0; a < 8; a++) {
      const v = field.underDrawn(
        x + r * Math.cos((a * Math.PI) / 4),
        z + r * Math.sin((a * Math.PI) / 4),
      );
      if (v !== undefined) return v;
    }
  return undefined;
}

/**
 * The cut margin and the height of the street space at each point (mm steps, NaN = no height): worked out from the
 * field, or read from the bake (street-space-bake.ts) by `underSurface`. Exported for the bake and its test.
 */
/** Street space within this far (m) of a parkway's corridor never stands over this much above its foot (m). */
const CORRIDOR_RISE_REACH = 3;
const CORRIDOR_RISE = 0.3;
const CORRIDOR_EDGE = { h: 0 };
/** ... nor on a gore island: cut this far (m) past the island's pavement edges. */
const GORE_CUT = 1;
/** A street space point behind a cut wall is lifted to its top (`NetField.cutWallTop`) only past this much (m). */
const UNDER_WALL_LIFT = 0.15;
/** ... and kept under that top within this far of the wall's face (m: the ledge to the street's kerb; the land there is
 * cut down to the road in the cut, NetField `wallCut`). */
const UNDER_WALL_SINK_REACH = 1.6;
export function streetSpacePoints(
  net: Network,
  field: NetField,
  pts: [number, number][],
): StreetSpacePoints {
  const cm = new Float64Array(pts.length);
  const hs = new Float64Array(pts.length);
  pts.forEach(([x, z], k) => {
    // (never into a parkway's own corridor: its verges and median, `parkwayCorridor`)
    const corridor = field.parkwayCorridor(x, z, CORRIDOR_EDGE);
    // (nor on a gore island between a ramp and its road: grass to the pavements' edges, no strip of city paving left
    // along the barrier with a saw-tooth edge - the run-out past the finish, 7 650 m)
    const gore = field.goreIsland(x, z);
    const margin = Math.max(
      cutMargin(net, field, x, z),
      corridor,
      gore < 0 ? -Infinity : gore + GORE_CUT,
    );
    // (a vertex on the outline can fall just outside the field's cells: the height next to it)
    // (never up through a drawn surface: its field is smoothed between cells, the street over it has its own heights)
    const h =
      margin < 0 ? underNear(field, x, z) : field.underDrawn(x, z, true);
    // (nor rising beside it, in the strip out to a bridge's end wall: the street's slope down under the deck stood up
    // in pieces behind the parkway's barrier, Union Tpke 6 660-6 690 m; clipped there like the open cut, on the line
    // where it passes that rise - no 1 m teeth where whole cells were dropped)
    const rise =
      h !== undefined && corridor > -CORRIDOR_RISE_REACH
        ? h - CORRIDOR_EDGE.h - CORRIDOR_RISE
        : -Infinity;
    cm[k] = mm(Math.max(margin, rise));
    if (h === undefined) {
      hs[k] = NaN;
      return;
    }
    const t = field.top(x, z, h + UNDER_POKE);
    let cap = t && t.surface !== 'grass' ? t.h : Infinity;
    // (nor up through a plaza's paving: by the cut's edge too, where the paving runs on at its nearest height)
    if (net.plazas.some((pl) => inPolygon(pl.area, x, z))) {
      const p = field.plazaPaving(x, z) ?? field.plazaNear(x, z);
      if (p !== undefined && p < h + UNDER_POKE) cap = Math.min(cap, p);
    }
    // (at a motorway's median barrier under a deck: at its road, never climbing towards the deck)
    const foot = barrierFoot(net, x, z, h, true);
    if (foot !== undefined && (field.top(x, z)?.h ?? -Infinity) > foot + 2.5)
      cap = Math.min(cap, foot);
    // (nothing drawn over it behind a cut wall, the street beyond at the wall's top: just under that top, not sloping
    // down towards the road in the cut - the wall's cap stood up as a band with its face to the street - nor up through
    // the ledge on the wall between it and the street's kerb, Union Tpke 7 228 m)
    const wt = cap === Infinity ? field.cutWallTop(x, z) : undefined;
    const y =
      wt !== undefined &&
      (wt - ROAD_UNDER > h + UNDER_WALL_LIFT ||
        (h > wt - ROAD_UNDER / 2 &&
          field.cutWallTop(x, z, UNDER_WALL_SINK_REACH) === wt))
        ? wt - ROAD_UNDER
        : h;
    hs[k] = mm(cap - ROAD_UNDER < y ? cap - ROAD_UNDER : y);
  });
  return { cm, hs };
}

/**
 * Every piece of street space's points, keyed for the bake (street-space-bake.ts): worked out during a whole build of
 * the road network, in its order (the field keeps a few lookups for reuse, so a point asked first elsewhere can come out
 * a little differently).
 */
export function streetSpaceBakeOf(
  world: World,
): { key: number; pts: StreetSpacePoints }[] {
  const capture: { key: number; pts: StreetSpacePoints }[] = [];
  const job = netMeshJob(world, capture);
  while (!job.next().done);
  return capture;
}

/**
 * A piece of city street space (`NetworkDef.streetSpace`): one paved surface over it on NetField `underDrawn`, under
 * the roads, sidewalks, junctions and plazas there and level between them; clipped to the open cut's edge.
 */
function underSurface(
  net: Network,
  field: NetField,
  u: Under,
  tiles: Tiles,
  bake?: Map<number, StreetSpacePoints[]>,
  capture?: { key: number; pts: StreetSpacePoints }[],
  stats?: { baked: number; live: number },
): void {
  const mat: MatId = u.kind === 'walk' ? 'underWalk' : 'underRoad';
  const tex = u.kind === 'walk' ? SIDEWALK_TEX : TEX;
  const acc = tiles.at(mat, (u.minX + u.maxX) / 2, (u.minZ + u.maxZ) / 2);
  const { pts, tris } = triangulate(u.area, 1, u.holes);
  const baked = bake?.get(underKey(u))?.find((b) => b.cm.length === pts.length);
  const live = baked ?? streetSpacePoints(net, field, pts);
  capture?.push({ key: underKey(u), pts: live });
  if (stats) stats[baked ? 'baked' : 'live']++;
  const cm = Array.from(live.cm);
  const hs = Array.from(live.hs, (h) => (Number.isNaN(h) ? undefined : h));
  // (the roadbed between ribbons paved in concrete where the roads beside it are, `NetworkDef.pavement`: no asphalt
  // band along a barrier on a concrete parkway)
  const accs = [acc];
  const idsOf: number[][] = [];
  const idsFor = (m: number) => {
    if (idsOf[m]) return idsOf[m];
    const a = m
      ? tiles.at('underConcrete', (u.minX + u.maxX) / 2, (u.minZ + u.maxZ) / 2)
      : acc;
    accs[m] = a;
    idsOf[m] = pts.map(([x, z], k) =>
      hs[k] === undefined ? -1 : a.v(x, hs[k] as number, z, x / tex, z / tex),
    );
    for (const i of idsOf[m]) if (i >= 0) a.up.push(i);
    return idsOf[m];
  };
  for (const [a, b, c] of tris) {
    if (hanging(pts, hs, a, b, c)) continue;
    const m =
      u.kind !== 'walk' &&
      concreteBed(
        net,
        (pts[a][0] + pts[b][0] + pts[c][0]) / 3,
        (pts[a][1] + pts[b][1] + pts[c][1]) / 3,
      )
        ? 1
        : 0;
    const ids = idsFor(m);
    const ac = accs[m];
    if (cm[a] > 0 || cm[b] > 0 || cm[c] > 0) {
      clipToCut(ac, pts, hs, cm, [a, b, c], ids, 0, tex, true);
      continue;
    }
    if (ids[a] < 0 || ids[b] < 0 || ids[c] < 0) continue;
    const [ax, az] = pts[a];
    const [bx, bz] = pts[b];
    const [qx, qz] = pts[c];
    const cross = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
    if (cross < 0) ac.tri(ids[a], ids[b], ids[c]);
    else ac.tri(ids[a], ids[c], ids[b]);
  }
}

/** The roadbed at (x, z) lies by a parkway paved in concrete (`NetworkDef.pavement`): the nearest way within reach. */
const CONCRETE_BED_REACH = 12;
const CONCRETE_NEAR = new Map<number, Projection>();
/**
 * Grid cells (NEAR_CELL m) within `reach` of a way segment that `keep` picks, per network and purpose: a street space
 * point outside them has no such segment near, so its per-point lookup is skipped (`concreteBed`, `barrierFoot`).
 */
const NEAR_CELL = 16;
const nearCells = new WeakMap<Network, Map<string, Set<number>>>();
const cellKey = (cx: number, cz: number) => (cx + 32768) * 65536 + cz + 32768;
function segsNear(
  net: Network,
  purpose: string,
  reach: number,
  keep: (w: Way, i: number) => boolean,
  x: number,
  z: number,
): boolean {
  let byPurpose = nearCells.get(net);
  if (!byPurpose) nearCells.set(net, (byPurpose = new Map()));
  let cells = byPurpose.get(purpose);
  if (!cells) {
    cells = new Set();
    const r = reach + 1;
    for (const w of net.ways)
      for (let i = 0; i + 1 < w.al.n; i++) {
        if (!keep(w, i)) continue;
        const { x: ax, z: az } = w.al;
        const x1 = Math.floor((Math.max(ax[i], ax[i + 1]) + r) / NEAR_CELL);
        const z1 = Math.floor((Math.max(az[i], az[i + 1]) + r) / NEAR_CELL);
        for (
          let cx = Math.floor((Math.min(ax[i], ax[i + 1]) - r) / NEAR_CELL);
          cx <= x1;
          cx++
        )
          for (
            let cz = Math.floor((Math.min(az[i], az[i + 1]) - r) / NEAR_CELL);
            cz <= z1;
            cz++
          )
            cells.add(cellKey(cx, cz));
      }
    byPurpose.set(purpose, cells);
  }
  return cells.has(
    cellKey(Math.floor(x / NEAR_CELL), Math.floor(z / NEAR_CELL)),
  );
}

function concreteBed(net: Network, x: number, z: number): boolean {
  // (no concrete segment within reach: the nearest way there is not paved in concrete)
  const concrete = (w: Way, i: number) =>
    !w.internal && net.pavementAt(w, i) === 'concrete';
  if (!segsNear(net, 'concrete', CONCRETE_BED_REACH, concrete, x, z))
    return false;
  let best: [Way, Projection] | undefined;
  for (const [wi, p] of net.nearLines(
    x,
    z,
    CONCRETE_BED_REACH,
    CONCRETE_NEAR,
  )) {
    const w = net.ways[wi];
    if (w.internal) continue;
    if (!best || p.d < best[1].d) best = [w, p];
  }
  if (!best) return false;
  const [w, p] = best;
  return net.pavementAt(w, p.i) === 'concrete';
}

/** Past a way's foot on a side with a barrier, this far (m): the barrier's and its foot's ground, no raised median. */
const MEDIAN_BARRIER_REACH = 1.5;
const BARRIER_NEAR = new Map<number, Projection>();

/** Under a deck this far (m) over a motorway: the street space there is the deck's street, not the barrier's foot. */
const BARRIER_DECK_CLEAR = 4;

/**
 * A motorway carriageway's own barrier stands at (x, z), a street space point at height h (or none yet): the way's
 * surface there - its asphalt runs to the barrier's foot, no survey median is raised under it, and the street space
 * under it stays at the road (not climbing to a deck over it). Undefined where no such barrier stands (with
 * `medianOnly`, no median barrier: its left side).
 */
function barrierFoot(
  net: Network,
  x: number,
  z: number,
  h: number | undefined,
  medianOnly = false,
): number | undefined {
  // (no motorway segment with a barrier within reach)
  if (
    !segsNear(
      net,
      'barrier',
      MEDIAN_BARRIER_REACH + 8,
      (w) => w.kind === 'motorway' && !!(w.sec.barrier[0] || w.sec.barrier[1]),
      x,
      z,
    )
  )
    return undefined;
  for (const [wi, p] of net.nearLines(
    x,
    z,
    MEDIAN_BARRIER_REACH + 8,
    BARRIER_NEAR,
  )) {
    const w = net.ways[wi];
    const side = p.t >= 0 ? 0 : 1;
    // (a motorway carriageway's: a street's or a ramp's islands are the survey's own)
    if (!w.sec.barrier[side] || w.kind !== 'motorway') continue;
    if (medianOnly && side !== 0) continue;
    const foot = side === 0 ? w.sec.footL : w.sec.footR;
    if (Math.abs(p.t) > foot + MEDIAN_BARRIER_REACH) continue;
    const y = net.surfaceAt(w, p.i, p.f, p.t);
    if (h === undefined || (h > y - 1.5 && h < y + BARRIER_DECK_CLEAR))
      return y;
  }
  return undefined;
}

/**
 * The street space's raised medians: a kerb high over its paving with a kerb face round them, never on a drawn road
 * (an OSM carriageway lying over the surveyed median keeps its lane) nor over the open cut.
 */
function underMedians(net: Network, field: NetField, tiles: Tiles): void {
  const free = (x: number, z: number) => {
    if (cutMargin(net, field, x, z) > -0.3) return undefined;
    if (field.parkwayCorridor(x, z) > -0.3) return undefined;
    if (barrierFoot(net, x, z, field.underDrawn(x, z)) !== undefined)
      return undefined;
    const h = field.underDrawn(x, z);
    if (h === undefined) return undefined;
    const t = field.top(x, z, h + 0.5);
    return t && t.surface !== 'grass' && t.h > h - 0.5 ? undefined : h;
  };
  for (const m of net.underMedians) {
    let cx = 0;
    let cz = 0;
    for (let k = 0; k < m.length; k += 2) {
      cx += m[k];
      cz += m[k + 1];
    }
    cx /= m.length / 2;
    cz /= m.length / 2;
    const acc = tiles.at('island', cx, cz);
    const { pts, tris } = triangulate(m, 1.5);
    const hs = pts.map(([x, z]) => free(x, z));
    const ids = pts.map(([x, z], k) =>
      hs[k] === undefined
        ? -1
        : acc.v(
            x,
            (hs[k] as number) + ROAD_UNDER + PLAZA_KERB,
            z,
            x / SIDEWALK_TEX,
            z / SIDEWALK_TEX,
          ),
    );
    for (const i of ids) if (i >= 0) acc.up.push(i);
    for (const [a, b, c] of tris) {
      if (hanging(pts, hs, a, b, c)) continue;
      if (ids[a] < 0 || ids[b] < 0 || ids[c] < 0) continue;
      const [ax, az] = pts[a];
      const [bx, bz] = pts[b];
      const [qx, qz] = pts[c];
      const cross = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
      if (cross < 0) acc.tri(ids[a], ids[b], ids[c]);
      else acc.tri(ids[a], ids[c], ids[b]);
    }
    // the kerb face along the outline, both windings (the outline's direction is the survey's)
    const kerb = tiles.at('kerb', cx, cz);
    const n = m.length / 2;
    for (let k = 0; k < n; k++) {
      const [ax, az] = [m[k * 2], m[k * 2 + 1]];
      const q = (k + 1) % n;
      const [bx, bz] = [m[q * 2], m[q * 2 + 1]];
      const L = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(L / KERB_STEP));
      let prev: [number, number] | undefined;
      for (let e = 0; e <= steps; e++) {
        const x = ax + ((bx - ax) * e) / steps;
        const z = az + ((bz - az) * e) / steps;
        const h = free(x, z);
        if (h === undefined) {
          prev = undefined;
          continue;
        }
        const lo = kerb.v(x, h - 0.05, z, e / steps, 0, 0.9);
        const hi = kerb.v(
          x,
          h + ROAD_UNDER + PLAZA_KERB,
          z,
          e / steps,
          0.15,
          0.95,
        );
        if (prev) {
          const [p0, p1] = prev;
          kerb.idx.push(p0, lo, hi, p0, hi, p1, p0, hi, lo, p0, p1, hi);
        }
        prev = [lo, hi];
      }
    }
  }
}

/**
 * Kerbed gore islands (`NetworkDef.kerbedIslands`): a kerb high over the paving under them (the way's `goreNose` paves
 * the whole wedge, no thin strip of land between the kerbs), mown grass with a concrete nose and a kerb face round them;
 * their open end (the wide one) drops to the land over KERBED_FADE.
 */
function kerbedIslands(net: Network, field: NetField, tiles: Tiles): void {
  const al = net.stage.al;
  const frame = (s: number) => {
    let i = 0;
    while (i < al.n - 2 && al.s[i + 1] < s) i++;
    const f = Math.min(
      1,
      Math.max(0, (s - al.s[i]) / Math.max(1e-6, al.s[i + 1] - al.s[i])),
    );
    const tx = al.tx[i] + (al.tx[i + 1] - al.tx[i]) * f;
    const tz = al.tz[i] + (al.tz[i + 1] - al.tz[i]) * f;
    const l = Math.hypot(tx, tz) || 1;
    return {
      x: al.x[i] + (al.x[i + 1] - al.x[i]) * f,
      z: al.z[i] + (al.z[i + 1] - al.z[i]) * f,
      // (right of travel)
      rx: -tz / l,
      rz: tx / l,
    };
  };
  // (the paving under the island: the highest surface there, else the land)
  const base = (x: number, z: number) =>
    field.top(x, z)?.h ?? field.ground(x, z);
  for (const il of net.kerbedIslands) {
    const st = il.stations;
    if (st.length < 2) continue;
    const s0 = st[0][0];
    const s1 = st[st.length - 1][0];
    const rows: { s: number; a: number; b: number }[] = [];
    for (let s = s0; s < s1; s += KERBED_STEP) {
      let k = 0;
      while (k < st.length - 2 && st[k + 1][0] < s) k++;
      const f = (s - st[k][0]) / Math.max(1e-6, st[k + 1][0] - st[k][0]);
      rows.push({
        s,
        a: st[k][1] + (st[k + 1][1] - st[k][1]) * f,
        b: st[k][2] + (st[k + 1][2] - st[k][2]) * f,
      });
    }
    rows.push({ s: s1, a: st[st.length - 1][1], b: st[st.length - 1][2] });
    // each row: its outline on the paving (side a, side b) and its top a kerb high over it (down to the land at the open
    // end), set in from the outline by the kerb's sloped face (the parkway's edge kerb, the drive video's small kerb)
    const rowsAt = rows.map((r) => {
      const fr = frame(r.s);
      const fade = Math.min(1, (r.s - s0) / KERBED_FADE);
      const inset = Math.min(KERBED_IN, Math.abs(r.b - r.a) / 2);
      const dir = Math.sign(r.b - r.a) || 1;
      const at = (t: number) => {
        const x = fr.x + fr.rx * t;
        const z = fr.z + fr.rz * t;
        const h = base(x, z);
        return { x, z, h, top: h + KERBED_H * fade };
      };
      return {
        foot: [at(r.a), at(r.b)],
        top: [
          at(r.a + dir * inset),
          at((r.a + r.b) / 2),
          at(r.b - dir * inset),
        ],
      };
    });
    const cx = rowsAt[0].top[1].x;
    const cz = rowsAt[0].top[1].z;
    const lawn = tiles.at('lawn', cx, cz);
    const conc = tiles.at('edgeKerb', cx, cz);
    // (wound facing up as the street medians are: by the turn in x, z)
    const tri = (
      acc: Acc,
      a: number,
      b: number,
      c: number,
      pa: { x: number; z: number },
      pb: { x: number; z: number },
      pc: { x: number; z: number },
    ) => {
      const cross =
        (pb.x - pa.x) * (pc.z - pa.z) - (pb.z - pa.z) * (pc.x - pa.x);
      if (cross < 0) acc.tri(a, b, c);
      else acc.tri(a, c, b);
    };
    for (let k = 0; k + 1 < rows.length; k++) {
      const isNose = rows[k + 1].s > s1 - il.nose;
      const acc = isNose ? conc : lawn;
      const tex = isNose ? 4 : TEX;
      const id = (p: { x: number; z: number; top: number }) =>
        acc.v(p.x, p.top, p.z, p.x / tex, p.z / tex, isNose ? 0.82 : 1);
      const p0 = rowsAt[k].top;
      const p1 = rowsAt[k + 1].top;
      const r0 = p0.map(id);
      const r1 = p1.map(id);
      for (const i of [...r0, ...r1]) acc.up.push(i);
      for (let c = 0; c < 2; c++) {
        tri(acc, r0[c], r1[c], r1[c + 1], p0[c], p1[c], p1[c + 1]);
        tri(acc, r0[c], r1[c + 1], r0[c + 1], p0[c], p1[c + 1], p0[c + 1]);
      }
    }
    // the kerb's sloped face: up side a to the nose and back down side b, from the outline's foot to the top's edge,
    // both windings
    const ring = [
      ...rowsAt.map((r) => [r.foot[0], r.top[0]] as const),
      ...rowsAt.map((r) => [r.foot[1], r.top[2]] as const).reverse(),
    ];
    let prev: [number, number] | undefined;
    let run = 0;
    for (let k = 0; k < ring.length; k++) {
      const [f, t] = ring[k];
      if (k > 0)
        run += Math.hypot(f.x - ring[k - 1][0].x, f.z - ring[k - 1][0].z);
      // (uv as the edge kerb's: 4 m a unit, the scan's grimy foot at the road)
      const lo = conc.v(f.x, f.h - 0.03, f.z, run / 4, 0, 0.85);
      const hi = conc.v(t.x, t.top, t.z, run / 4, 0.06, 0.95);
      if (prev) {
        const [p0, p1] = prev;
        conc.idx.push(p0, lo, hi, p0, hi, p1, p0, hi, lo, p0, p1, hi);
      }
      prev = [lo, hi];
    }
  }
}

// --- bike lanes ---------------------------------------------------------------------------------------------------------

/** A protected bike lane: green, this wide, this far in from the kerb, a white line on its traffic side (m). */
const BIKE_GREEN: RGB = [0.3, 0.62, 0.36];
const BIKE_W = 1.8;
const BIKE_IN = 0.3;
const BIKE_LINE = 0.12;
/** Roadways beside a lane's centreline: within this reach (m), parallel to it (|cos|). */
const BIKE_REACH = 28;
const BIKE_COS = 0.92;
/** A roadway this close to the centreline carries the lane at its own kerb on the lane's side (m). */
const BIKE_CENTRED = 4;
/** ... and a service road's median: another roadway within this far past its foot (m). */
const BIKE_MEDIAN = 6;

/**
 * Protected bike lanes (`NetworkDef.bikeLanes`, NYC DOT lines on the street centrelines): on the lane's side of the line,
 * the outermost parallel kerbed roadway carries it - a boulevard's service road along its median edge (the side facing
 * the centreline), a plain street at its kerb on that side. Painted on the drawn stretch of that roadway only.
 */
function bikeLanes(net: Network, tiles: Tiles): void {
  const near = new Map<number, Projection>();
  const other = new Map<number, Projection>();
  // another parallel kerbed roadway just past way w's foot on side sg (+1 left) at sample i
  const beside = (w: Way, i: number, sg: number): boolean => {
    const tx = w.al.tx[i];
    const tz = w.al.tz[i];
    const t = sg * ((sg > 0 ? w.sec.footL : w.sec.footR) + BIKE_MEDIAN);
    net.nearLines(
      w.al.x[i] + tz * t,
      w.al.z[i] - tx * t,
      BIKE_MEDIAN,
      other,
      (q) => q === w || q.stage || !!q.internal || q.tpl.kerbH <= 0,
    );
    for (const [qi, q] of other) {
      const o = net.ways[qi];
      if (Math.abs(o.al.tx[q.i] * tx + o.al.tz[q.i] * tz) >= BIKE_COS)
        return true;
    }
    return false;
  };
  for (const ln of net.bikeLanes) {
    const side = ln[0];
    const n = (ln.length - 1) / 2;
    // runs of [way, its side (+1 left / -1 right), s from, s to]
    const runs: [Way, number, number, number][] = [];
    for (let k = 0; k + 1 < n; k++) {
      const [ax, az, bx, bz] = [
        ln[1 + k * 2],
        ln[2 + k * 2],
        ln[3 + k * 2],
        ln[4 + k * 2],
      ];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.5) continue;
      const ux = (bx - ax) / L;
      const uz = (bz - az) / L;
      // the lane's side of the line (travel along it: right = (-uz, ux), +Z south)
      const rx = -uz * side;
      const rz = ux * side;
      for (let d = 1; d < L; d += 2) {
        const cx = ax + ux * d;
        const cz = az + uz * d;
        net.nearLines(
          cx,
          cz,
          BIKE_REACH,
          near,
          (w) => w.stage || !!w.internal || w.tpl.kerbH <= 0,
        );
        let best: [Way, number, number] | undefined;
        let bestOff = -Infinity;
        for (const [wi, p] of near) {
          const w = net.ways[wi];
          if (p.s < w.cut0 + 1 || p.s > w.al.length - w.cut1 - 1) continue;
          const i = p.i;
          const tx = w.al.tx[i];
          const tz = w.al.tz[i];
          if (Math.abs(tx * ux + tz * uz) < BIKE_COS) continue;
          // the way's centre relative to the line, along the lane's side
          const off = (w.al.x[i] - cx) * rx + (w.al.z[i] - cz) * rz;
          if (off < -BIKE_CENTRED || off <= bestOff) continue;
          // the way's side carrying the lane: facing the line, or the lane's side for a centred street
          const lx = tz;
          const lz = -tx;
          let ws = Math.sign(rx * lx + rz * lz) || 1;
          // a boulevard's service road (another roadway beside it on one side only): its median side
          const l = beside(w, i, 1);
          const r = beside(w, i, -1);
          if (l !== r) ws = l ? 1 : -1;
          bestOff = off;
          best = [w, ws, p.s];
        }
        if (!best) continue;
        const [w, ws, s] = best;
        const r = runs[runs.length - 1];
        if (r && r[0] === w && r[1] === ws && Math.abs(s - r[3]) < 4) {
          r[2] = Math.min(r[2], s);
          r[3] = Math.max(r[3], s);
        } else runs.push([w, ws, s, s]);
      }
    }
    for (const [w, ws, s0, s1] of runs) {
      const pave = ws > 0 ? w.sec.paveL : w.sec.paveR;
      // (room for it and a travel lane: a one-way service road's pavement is both halves)
      if (w.sec.paveL + w.sec.paveR < BIKE_W + BIKE_IN + 3) continue;
      const a = Math.max(w.cut0 + 1, s0 - 1);
      const b = Math.min(w.al.length - w.cut1 - 1, s1 + 1);
      paintStrip(
        net,
        w,
        tiles,
        a,
        b,
        ws * (pave - BIKE_IN - BIKE_W / 2),
        BIKE_W,
        BIKE_GREEN,
      );
      paintStrip(
        net,
        w,
        tiles,
        a,
        b,
        ws * (pave - BIKE_IN - BIKE_W - BIKE_LINE / 2),
        BIKE_LINE,
        false,
      );
    }
  }
}

// --- parks --------------------------------------------------------------------------------------------------------------

/** A park path's lift over the drawn land (m: the 1 m terrain mesh between its vertices stays under it). */
const PATH_LIFT = 0.05;
/** A fountain basin: its rim (wall thickness, height over the land, water this far below the coping, the foundation
 * below the land) and the lobes of its quatrefoil outline (share of the radius) (m). */
const BASIN_WALL = 0.4;
const BASIN_H = 0.55;
const WATER_DOWN = 0.2;
const BASIN_FOOT = 0.3;
const BASIN_LOBE = 0.12;
const FOUNTAIN_STONE: RGB = [0.74, 0.7, 0.62];
const FOUNTAIN_WATER: RGB = [0.16, 0.22, 0.23];
/** The centrepiece: pedestal, bowl and finial (radius, top over the water, m). */
const TIERS: [r: number, top: number][] = [
  [0.7, 1.1],
  [1.8, 1.3],
  [0.3, 2.3],
];

/** A median's concrete pad above its land (`NetworkDef.medianPads`, convex outline, m). */
const PAD_LIFT = 0.05;
/** Texture repeat of an old footing's weathered cast concrete (m, the bridges' concrete). */
const PAD_OLD_TEX = 3;

/** A concrete pad in a median (`NetworkDef.medianPads`): a slab `rise` (a hand) over the land under it (a plane: it
 * follows the bed's fall), sides into the land. Returns its top. */
function medianPad(
  field: NetField,
  pad: number[],
  tiles: Tiles,
  rise = PAD_LIFT,
): (x: number, z: number) => number {
  const n = pad.length / 2;
  if (n < 3) return () => -Infinity;
  const land = (x: number, z: number) =>
    field.ground(x, z) - field.meshSink(x, z);
  let cx = 0;
  let cz = 0;
  for (let k = 0; k < n; k++) {
    cx += pad[k * 2] / n;
    cz += pad[k * 2 + 1] / n;
  }
  // (a plane fitted to the land under it - the field's, not the sunk drawn terrain at the barriers - on a 0.5 m grid
  // between the centre and each edge: it follows the bed's fall)
  const A = [0, 0, 0, 0, 0, 0];
  const B = [0, 0, 0];
  for (let k = 0; k < n; k++) {
    const [ax, az] = [pad[k * 2], pad[k * 2 + 1]];
    const [bx, bz] = [pad[((k + 1) % n) * 2], pad[((k + 1) % n) * 2 + 1]];
    const m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5));
    for (let i = 0; i <= m; i++) {
      const ex = ax + ((bx - ax) * i) / m;
      const ez = az + ((bz - az) * i) / m;
      const r = Math.max(1, Math.ceil(Math.hypot(ex - cx, ez - cz) / 0.5));
      for (let j = 0; j <= r; j++) {
        const x = cx + ((ex - cx) * j) / r;
        const z = cz + ((ez - cz) * j) / r;
        // (the median's own land, not the carriageways' edges under its rim)
        if (field.occupied(x, z)) continue;
        const [u, v, h] = [x - cx, z - cz, field.ground(x, z)];
        A[0] += 1;
        A[1] += u;
        A[2] += v;
        A[3] += u * u;
        A[4] += u * v;
        A[5] += v * v;
        B[0] += h;
        B[1] += u * h;
        B[2] += v * h;
      }
    }
  }
  const plane = fitPlane(A, B);
  if (!plane) return () => -Infinity;
  const top = (x: number, z: number) =>
    plane[0] + plane[1] * (x - cx) + plane[2] * (z - cz) + rise;
  // (a footing standing proud of the land - an old pier's base, lidar - is weathered cast concrete, not paving slabs)
  const old = rise > 0.3;
  const tex = old ? PAD_OLD_TEX : SIDEWALK_TEX;
  const acc = tiles.at(old ? 'kerb' : 'sidewalk', cx, cz);
  // (its top a shade under fresh, its sides grimier down to a dark foot where the soil splashes)
  const cTop = old ? 0.88 : 1;
  const cUp = old ? 0.8 : 1;
  const cFoot = old ? 0.55 : 1;
  const uv = (x: number, z: number): [number, number] => [x / tex, z / tex];
  const c = acc.v(cx, top(cx, cz), cz, ...uv(cx, cz), cTop);
  for (let k = 0; k < n; k++) {
    const [ax, az] = [pad[k * 2], pad[k * 2 + 1]];
    const [bx, bz] = [pad[((k + 1) % n) * 2], pad[((k + 1) % n) * 2 + 1]];
    const a = acc.v(ax, top(ax, az), az, ...uv(ax, az), cTop);
    const b = acc.v(bx, top(bx, bz), bz, ...uv(bx, bz), cTop);
    // (facing up whichever way the map's outline turns)
    if ((ax - cx) * (bz - cz) - (az - cz) * (bx - cx) < 0)
      acc.idx.push(c, a, b);
    else acc.idx.push(c, b, a);
    // (the side faces away from the centre)
    const out =
      (bx - ax) * ((az + bz) / 2 - cz) - (bz - az) * ((ax + bx) / 2 - cx) > 0;
    // its side down into the land, every <= 1 m
    const L = Math.hypot(bx - ax, bz - az);
    const m = Math.max(1, Math.ceil(L));
    let prev: [number, number] | undefined;
    for (let i = 0; i <= m; i++) {
      const x = ax + ((bx - ax) * i) / m;
      const z = az + ((bz - az) * i) / m;
      const d = (L * i) / m / tex;
      const up = acc.v(x, top(x, z), z, d, 0, cUp);
      const dn = acc.v(
        x,
        land(x, z) - 0.2,
        z,
        d,
        (top(x, z) - land(x, z) + 0.2) / tex,
        cFoot,
      );
      if (prev) {
        if (out) acc.idx.push(prev[0], prev[1], dn, prev[0], dn, up);
        else acc.idx.push(prev[0], up, dn, prev[0], dn, prev[1]);
      }
      prev = [up, dn];
    }
  }
  return top;
}

/** Least squares plane h = a + b u + c v from its sums (A: n, Σu, Σv, Σu², Σuv, Σv²; B: Σh, Σuh, Σvh); undefined if flat-out. */
function fitPlane(
  A: number[],
  B: number[],
): [number, number, number] | undefined {
  const m = [
    [A[0], A[1], A[2]],
    [A[1], A[3], A[4]],
    [A[2], A[4], A[5]],
  ];
  const det = (q: number[][]) =>
    q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1]) -
    q[0][1] * (q[1][0] * q[2][2] - q[1][2] * q[2][0]) +
    q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0]);
  const d = det(m);
  if (!(Math.abs(d) > 1e-9)) return undefined;
  const col = (k: number) =>
    det(m.map((r, i) => r.map((x, j) => (j === k ? B[i] : x))));
  return [col(0) / d, col(1) / d, col(2) / d];
}

/** The planting bed's lawn over its land, this far from a carriageway's median Jersey centre (m: in its upper face). */
const BED_TUCK = 0.05;
/** ... and this far over the land (m), a little under a pad's top within its outline. */
const BED_LIFT = 0.02;
const BED_UNDER_PAD = 0.2;

/**
 * A raised planting bed between the stage road and its other carriageway (`NetworkDef.medianBeds`): a lawn over the
 * field's raised land from one median Jersey to the other, so the 1 m terrain's step under the Jerseys never shows as
 * teeth along their backs.
 */
function medianBed(
  net: Network,
  field: NetField,
  tiles: Tiles,
  pads: readonly (readonly [number[], (x: number, z: number) => number])[],
): void {
  const w = net.stage;
  const L = w.al.s[w.al.n - 1];
  const ACROSS = 0.5;
  let prev: number[] | undefined;
  let prevUnder: boolean[] = [];
  let acc: ReturnType<Tiles['at']> | undefined;
  for (let s = 0; s <= L; s += 1) {
    const fr = frameAt(w, s);
    if (!(net.medianBedRise(w, fr.i) > 0) || w.st[fr.i] !== ST_GROUND) {
      prev = undefined;
      continue;
    }
    const near = w.sec.paveL + barrierOff(w, 0, fr.i, fr.f) + BED_TUCK;
    // the far carriageway's pavement edge: where the land drops off the bed again
    let far = NaN;
    let last = field.ground(...lat(fr, near + 1));
    for (let t = near + 1.25; t < near + 20; t += 0.25) {
      const h = field.ground(...lat(fr, t));
      if (h < last - 0.3) {
        far = t - 0.125 - BARRIER_OFF - BED_TUCK;
        break;
      }
      last = h;
    }
    if (!(far > near + 1)) {
      prev = undefined;
      continue;
    }
    const m = Math.max(1, Math.ceil((far - near) / ACROSS));
    acc ??= tiles.at('lawn', fr.x, fr.z);
    const row: number[] = [];
    const under: boolean[] = [];
    for (let j = 0; j <= m; j++) {
      const t = near + ((far - near) * j) / m;
      const [x, z] = lat(fr, t);
      // (the Jersey's upper face holds the bed at its edges: the land just past it there)
      const tl = Math.min(Math.max(t, near + 0.25), far - 0.25);
      let y = field.ground(...lat(fr, tl)) + BED_LIFT;
      let u = false;
      for (const [pad, top] of pads)
        if (inPolygon(pad, x, z)) {
          y = Math.min(y, top(x, z) - BED_UNDER_PAD);
          u = true;
        }
      row.push(acc.v(x, y, z, x / 4, z / 4));
      under.push(u);
    }
    if (prev && prev.length === row.length) {
      for (let j = 0; j < m; j++)
        // (none under a pad: the lawn's polygon offset would draw it over the pad's top)
        if (!(prevUnder[j] && prevUnder[j + 1] && under[j] && under[j + 1]))
          acc.quad(prev[j], prev[j + 1], row[j], row[j + 1]);
    } else if (prev) {
      // (a row of another count: each new point to the nearest of the last row)
      for (let j = 0; j < m; j++) {
        const a = prev[Math.round((j * (prev.length - 1)) / m)];
        const b = prev[Math.round(((j + 1) * (prev.length - 1)) / m)];
        if (a === b) acc.tri(a, row[j], row[j + 1]);
        else acc.quad(a, b, row[j], row[j + 1]);
      }
    }
    prev = row;
    prevUnder = under;
  }
}

/** A small park (`NetworkDef.parks`): its footpaths paved on the drawn land, its fountains in stone. */
function parkMesh(
  field: NetField,
  pk: NetPark,
  tiles: Tiles,
  parts: Parts,
): void {
  const land = (x: number, z: number) =>
    field.ground(x, z) - field.meshSink(x, z);
  const hw = pk.pathWidth / 2;
  for (const p of pk.paths) {
    const n = p.length / 2;
    if (n < 2) continue;
    const acc = tiles.at('sidewalk', p[0], p[1]);
    // points every <= 1 m, each with the mean normal of its segments
    const pts: [number, number][] = [];
    for (let k = 0; k + 1 < n; k++) {
      const [ax, az, bx, bz] = [
        p[k * 2],
        p[k * 2 + 1],
        p[k * 2 + 2],
        p[k * 2 + 3],
      ];
      const m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let i = 0; i < m; i++)
        pts.push([ax + ((bx - ax) * i) / m, az + ((bz - az) * i) / m]);
    }
    pts.push([p[n * 2 - 2], p[n * 2 - 1]]);
    let d = 0;
    let prev: [number, number] | undefined;
    for (let k = 0; k < pts.length; k++) {
      const [x, z] = pts[k];
      const [px, pz] = pts[Math.max(0, k - 1)];
      const [qx, qz] = pts[Math.min(pts.length - 1, k + 1)];
      const L = Math.hypot(qx - px, qz - pz) || 1;
      const ox = (-(qz - pz) / L) * hw;
      const oz = ((qx - px) / L) * hw;
      if (k) d += Math.hypot(x - pts[k - 1][0], z - pts[k - 1][1]);
      const a = acc.v(
        x - ox,
        land(x - ox, z - oz) + PATH_LIFT,
        z - oz,
        -hw / SIDEWALK_TEX,
        d / SIDEWALK_TEX,
      );
      const b = acc.v(
        x + ox,
        land(x + ox, z + oz) + PATH_LIFT,
        z + oz,
        hw / SIDEWALK_TEX,
        d / SIDEWALK_TEX,
      );
      // (left offset -> right: a then b; these rows face up in this order)
      if (prev) acc.idx.push(prev[0], prev[1], b, prev[0], b, a);
      prev = [a, b];
    }
  }
  for (const f of pk.fountains) fountain(f.x, f.z, f.r, land(f.x, f.z), parts);
}

/** A raised bed's stone edging: this thick (m), its top this far over the lawn (m). */
const BED_EDGE = 0.16;
const BED_EDGE_UP = 0.05;
/** ... its foot this far under the land (m), and its wall's thickness (m). */
const BED_FOOT = 0.15;
const BED_WALL = 0.25;
const BED_STONE: RGB = [0.66, 0.63, 0.58];
const BED_WALL_C: RGB = [0.3, 0.26, 0.22];
/** ... with village masonry, its rubble's colour. */
const BED_WALL_RUBBLE: RGB = [0.7, 0.66, 0.6];

/** A raised round flower bed (`NetworkDef.beds`): a lawn top in a stone edging, a higher dark wall along part of it. */
function raisedBed(
  field: NetField,
  b: NonNullable<NetworkDef['beds']>[number],
  tiles: Tiles,
  parts: Parts,
  village: boolean,
): void {
  const land = (x: number, z: number) =>
    field.ground(x, z) - field.meshSink(x, z);
  const top = land(b.x, b.z) + b.h;
  const { stone, rubble } = parts.at(b.x, b.z);
  const N = 48;
  const at = (rad: number, a: number): [number, number] => [
    b.x + Math.cos(a) * rad,
    b.z + Math.sin(a) * rad,
  ];
  // the lawn: a fan inside the edging
  const lawn = tiles.at('lawn', b.x, b.z);
  const c = lawn.v(b.x, top, b.z, b.x / TEX, b.z / TEX);
  const ring: number[] = [];
  const ringXZ: [number, number][] = [];
  for (let k = 0; k < N; k++) {
    const [x, z] = at(b.r - BED_EDGE, (k / N) * Math.PI * 2);
    ring.push(lawn.v(x, top, z, x / TEX, z / TEX));
    ringXZ.push([x, z]);
  }
  for (let k = 0; k < N; k++) {
    const q = (k + 1) % N;
    const [ax, az] = ringXZ[k];
    const [bx, bz] = ringXZ[q];
    const cross = (ax - b.x) * (bz - b.z) - (az - b.z) * (bx - b.x);
    if (cross < 0) lawn.tri(c, ring[k], ring[q]);
    else lawn.tri(c, ring[q], ring[k]);
  }
  // the edging and the wall: two faces each way (the builders' meshes are one-sided) and a top
  const band = (
    from: number,
    to: number,
    rIn: number,
    rOut: number,
    y: number,
    col: RGB,
    into = stone,
  ) => {
    const n = Math.max(2, Math.ceil(((to - from) / (Math.PI * 2)) * N));
    const rows = (rad: number) => {
      const pts = [];
      for (let k = 0; k <= n; k++) {
        const [x, z] = at(rad, from + ((to - from) * k) / n);
        pts.push({ x, z, bot: land(x, z) - BED_FOOT, top: y });
      }
      return pts;
    };
    for (const rad of [rIn, rOut]) {
      const pts = rows(rad);
      into.wall(pts, col);
      into.wall([...pts].reverse(), col);
    }
    const lid = [rIn, rOut].map((rad) =>
      rows(rad).map((p) => [p.x, y, p.z] as [number, number, number]),
    );
    into.grid(lid, col);
    into.grid([...lid].reverse(), col);
  };
  band(0, Math.PI * 2, b.r - BED_EDGE, b.r, top + BED_EDGE_UP, BED_STONE);
  if (b.paving) bedPaving(field, b.paving, b.x, b.z, b.r, tiles);
  if (b.wall) {
    const deg = Math.PI / 180;
    band(
      b.wall.from * deg,
      b.wall.to * deg,
      b.r,
      b.r + BED_WALL,
      land(b.x, b.z) + b.wall.h,
      village ? BED_WALL_RUBBLE : BED_WALL_C,
      village ? rubble : stone,
    );
  }
}

/** A bed's paved yard: grid cells (m) and their lift over the land (m). */
const YARD_CELL = 0.2;
const YARD_LIFT = 0.04;

/** The paved yard round a raised bed: slabs on the land inside `poly`, up under the bed's edging. */
function bedPaving(
  field: NetField,
  poly: number[],
  cx: number,
  cz: number,
  r: number,
  tiles: Tiles,
): void {
  const xs = poly.filter((_, i) => i % 2 === 0);
  const zs = poly.filter((_, i) => i % 2 === 1);
  const x0 = Math.min(...xs);
  const z0 = Math.min(...zs);
  const nx = Math.ceil((Math.max(...xs) - x0) / YARD_CELL);
  const nz = Math.ceil((Math.max(...zs) - z0) / YARD_CELL);
  const acc = tiles.at('sidewalk', cx, cz);
  const ids = new Map<number, number>();
  const vert = (i: number, j: number) => {
    const key = j * (nx + 1) + i;
    let id = ids.get(key);
    if (id === undefined) {
      const x = x0 + i * YARD_CELL;
      const z = z0 + j * YARD_CELL;
      // (over the drawn terrain mesh, bilinear between its 1 m corners: on the land's own height it dipped under it)
      const y = meshHeight(field, x, z) + YARD_LIFT;
      id = acc.v(x, y, z, x / SIDEWALK_TEX, z / SIDEWALK_TEX);
      ids.set(key, id);
    }
    return id;
  };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * YARD_CELL;
      const z = z0 + (j + 0.5) * YARD_CELL;
      // (its inner edge hidden under the bed's raised edging)
      if (!inPolygon(poly, x, z) || Math.hypot(x - cx, z - cz) < r - 0.1)
        continue;
      const a = vert(i, j);
      const bq = vert(i + 1, j);
      const c = vert(i, j + 1);
      const d = vert(i + 1, j + 1);
      // (x right, z down the rows: these face up)
      acc.idx.push(a, c, bq, bq, c, d);
    }
}

/** A round stone fountain: a quatrefoil basin of radius r with its water, a tiered centrepiece. */
function fountain(
  cx: number,
  cz: number,
  r: number,
  g: number,
  parts: Parts,
): void {
  const { stone, conc } = parts.at(cx, cz);
  const N = 64;
  const ring = (rad: (a: number) => number, y: number) => {
    const out: [number, number, number][] = [];
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * Math.PI * 2;
      out.push([cx + Math.cos(a) * rad(a), y, cz + Math.sin(a) * rad(a)]);
    }
    return out;
  };
  // (both faces: the builders' meshes are one-sided)
  const sheet = (b: Builder, rows: [number, number, number][][], c: RGB) => {
    b.grid(rows, c);
    b.grid([...rows].reverse(), c);
  };
  const tube = (
    b: Builder,
    rad: (a: number) => number,
    bot: number,
    top: number,
    c: RGB,
  ) => {
    const pts = ring(rad, 0).map(([x, , z]) => ({ x, z, bot, top }));
    b.wall(pts, c);
    b.wall([...pts].reverse(), c);
  };
  const outer = (a: number) =>
    r * (1 - BASIN_LOBE + BASIN_LOBE * Math.abs(Math.cos(2 * a)));
  const inner = (a: number) => outer(a) - BASIN_WALL;
  const top = g + BASIN_H;
  const water = top - WATER_DOWN;
  tube(stone, outer, g - BASIN_FOOT, top, FOUNTAIN_STONE);
  tube(stone, inner, water - 0.05, top, FOUNTAIN_STONE);
  sheet(stone, [ring(inner, top), ring(outer, top)], FOUNTAIN_STONE);
  sheet(conc, [ring(() => 0.01, water), ring(inner, water)], FOUNTAIN_WATER);
  // the centrepiece: pedestal, a shallow bowl with its lip, the finial
  let base = water;
  for (const [tr, tt] of TIERS) {
    const y = water + tt;
    tube(stone, () => tr, base - 0.05, y, FOUNTAIN_STONE);
    sheet(stone, [ring(() => 0.01, y), ring(() => tr, y)], FOUNTAIN_STONE);
    base = y - (tr > 1 ? 0.2 : 0);
  }
}

/** A painted island's hatch: yellow bars at 45 degrees to its longest edge, this far apart and wide (m). */
const HATCH_STEP = 2.4;
const HATCH_W = 0.3;
/** ... inside a yellow outline this wide (m). */
const OUTLINE_W = 0.15;
/** A plaza crosswalk's NYC ladder: bars LADDER_BAR wide every LADDER_STEP along the crossing, LADDER_LEN long (m). */
const LADDER_STEP = 1.2;
const LADDER_BAR = 0.6;
const LADDER_LEN = 3;

/**
 * A survey plaza's markings: each painted island (NYC planimetric median 360010) as a yellow outline + hatch, each OSM
 * zebra crossing as ladder bars; on the paving under them (plaza field or the road through it), inside the area and
 * off the raised islands.
 */
function plazaPaint(field: NetField, pl: Plaza, tiles: Tiles): void {
  const raised = pl.islands.filter(
    (il) => il.kind !== 'painted' && il.pts.length >= 6,
  );
  const surf = (x: number, z: number): number | undefined => {
    // (a crossing running on past the area: on the street there, or the city street space)
    // (never on a lawn there: no bars across the grass corner, Kew Gardens 7 420 m)
    if (!inPolygon(pl.area, x, z)) {
      const t = field.top(x, z);
      if (t) return t.surface !== 'grass' ? t.h : undefined;
      return field.underDrawn(x, z);
    }
    if (raised.some((il) => inPolygon(il.pts, x, z))) return undefined;
    let h = field.plazaHeight(x, z);
    if (h === undefined) {
      // (off the plaza's own field: on a road at its level, never one down in the trench below it)
      const t = field.top(x, z)?.h;
      const near = field.plazaNear(x, z);
      if (
        t !== undefined &&
        (near === undefined || Math.abs(t - near) < PLAZA_PAINT_DROP)
      )
        h = t;
    }
    // (on the paving drawn on top where it lies higher than that road: bars under it showed as stubs, Austin St's
    // portal, 7 140 m)
    const top = field.plazaDrawn(x, z, PLAZA_UNDER);
    if (h !== undefined && top !== undefined && top > h) h = top;
    // (no street paint on a parkway lane the survey area reaches over)
    if (h !== undefined && field.limitedAt(x, z, h)) return undefined;
    return h;
  };
  markings(
    tiles,
    surf,
    pl.islands.filter((il) => il.kind === 'painted').map((il) => il.pts),
    pl.crosswalks,
    // (the Queens Blvd junction's channelizing islands are hatched white)
    false,
  );
}

/**
 * Painted medians outside the survey plazas (`NetworkDef.paintedMedians`): hatched on the highest paving under them (a
 * street on its deck, not the road below).
 */
function paintedMedians(net: Network, field: NetField, tiles: Tiles): void {
  const own = net.paintedMedians.filter((p) => {
    let cx = 0;
    let cz = 0;
    for (let k = 0; k < p.length; k += 2) {
      cx += p[k];
      cz += p[k + 1];
    }
    cx /= p.length / 2;
    cz /= p.length / 2;
    return !net.plazas.some((pl) => inPolygon(pl.area, cx, cz));
  });
  // (never across the parkway's lanes or its shoulder to the wall: an outline drawn over the stage road, 6 300 m)
  const surf = (x: number, z: number): number | undefined => {
    const h = field.top(x, z)?.h;
    if (h === undefined) return undefined;
    const lim = field.limitedAt(x, z, h, 1.2, 1.5);
    return lim && lim.tpl.rank >= 9 ? undefined : h;
  };
  markings(tiles, surf, own, [], true, net.busLanes);
}

/** A painted gore's chevrons: this far apart along it (m). */
const CHEVRON_STEP = 4;

/**
 * Painted gores (`NetworkDef.paintedGores`): a white outline and chevrons on the highest paving under them, each
 * chevron's point on the gore's middle line toward its tip, its arms running on to the two edges (NYC gore markings).
 */
function paintedGores(net: Network, field: NetField, tiles: Tiles): void {
  const surf = (x: number, z: number) => field.top(x, z)?.h;
  for (const p of net.paintedGores) {
    const m = p.length / 2;
    if (m < 3) continue;
    for (let k = 0; k < m; k++) {
      const q = (k + 1) % m;
      paintLine(
        tiles,
        surf,
        p[k * 2],
        p[k * 2 + 1],
        p[q * 2],
        p[q * 2 + 1],
        OUTLINE_W,
        false,
      );
    }
    // the gore's axis: from its tip (first vertex) to the middle of the far end
    let fx = 0;
    let fz = 0;
    let far = -1;
    for (let k = 1; k < m; k++) {
      const d = Math.hypot(p[k * 2] - p[0], p[k * 2 + 1] - p[1]);
      if (d > far) far = d;
    }
    let n = 0;
    for (let k = 1; k < m; k++)
      if (Math.hypot(p[k * 2] - p[0], p[k * 2 + 1] - p[1]) > far * 0.8) {
        fx += p[k * 2];
        fz += p[k * 2 + 1];
        n++;
      }
    fx /= n;
    fz /= n;
    const L = Math.hypot(fx - p[0], fz - p[1]);
    if (L < 2) continue;
    const ux = (fx - p[0]) / L;
    const uz = (fz - p[1]) / L;
    // the outline's cross section at d along the axis: [lo, hi] across it (undefined past the outline)
    const across = (d: number): [number, number] | undefined => {
      const ts: number[] = [];
      for (let k = 0; k < m; k++) {
        const q = (k + 1) % m;
        const da = (p[k * 2] - p[0]) * ux + (p[k * 2 + 1] - p[1]) * uz - d;
        const db = (p[q * 2] - p[0]) * ux + (p[q * 2 + 1] - p[1]) * uz - d;
        if (da < 0 === db < 0) continue;
        const f = da / (da - db);
        const x = p[k * 2] + (p[q * 2] - p[k * 2]) * f - p[0];
        const z = p[k * 2 + 1] + (p[q * 2 + 1] - p[k * 2 + 1]) * f - p[1];
        ts.push(-x * uz + z * ux);
      }
      if (ts.length < 2) return undefined;
      return [Math.min(...ts), Math.max(...ts)];
    };
    const at = (d: number, t: number): [number, number] => [
      p[0] + ux * d - uz * t,
      p[1] + uz * d + ux * t,
    ];
    for (let d = CHEVRON_STEP / 2; d < L - 0.5; d += CHEVRON_STEP) {
      const c = across(d);
      if (!c || c[1] - c[0] < 0.6) continue;
      const mid = (c[0] + c[1]) / 2;
      const half = (c[1] - c[0]) / 2 - OUTLINE_W;
      // (the point toward the tip, where traffic meets it; the arms run on away from it at 45 degrees to each edge)
      for (const sg of [-1, 1]) {
        const e = across(d + half);
        if (!e) continue;
        const edge = sg < 0 ? e[0] + OUTLINE_W : e[1] - OUTLINE_W;
        const [ax, az] = at(d, mid);
        const [bx, bz] = at(d + Math.abs(edge - mid), edge);
        paintLine(tiles, surf, ax, az, bx, bz, HATCH_W, false);
      }
    }
  }
}

/** A marking line's sample step and its shortest piece left after the paving clips it (m). */
const PAINT_STEP = 0.3;
const PAINT_MIN_RUN = 0.5;

/** A straight painted line from a to b, `width` wide, on the surface `surf` gives (undefined = none there). */
function paintLine(
  tiles: Tiles,
  surf: (x: number, z: number) => number | undefined,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  width: number,
  yellow: boolean | RGB,
): void {
  const L = Math.hypot(bx - ax, bz - az);
  if (L < PAINT_MIN_RUN) return;
  // (sampled finely: a line never spans land or an island between two paved points; the pieces the paving clips
  // it into are kept from PAINT_MIN_RUN long - no loose bits)
  const n = Math.max(1, Math.ceil(L / PAINT_STEP));
  const ox = (-(bz - az) / L) * (width / 2);
  const oz = ((bx - ax) / L) * (width / 2);
  const acc = tiles.at('paint', ax, az);
  // (a bus lane's red under the lane lines on it)
  const lift = yellow === BUS_RED ? PAINT_LIFT / 2 : PAINT_LIFT;
  const runs: [number, number, number, number][][] = [];
  let run: [number, number, number, number][] | undefined;
  for (let k = 0; k <= n; k++) {
    const x = ax + ((bx - ax) * k) / n;
    const z = az + ((bz - az) * k) / n;
    const h = surf(x, z);
    // (and none across a step in the paving: a kerb, a slab edge)
    if (
      h === undefined ||
      (run && Math.abs(h - run[run.length - 1][2]) > PAINT_STEP * 0.3)
    ) {
      run = undefined;
      if (h === undefined) continue;
    }
    if (!run) runs.push((run = []));
    run.push([x, z, h, (L * k) / n]);
  }
  for (const r of runs) {
    if (r.length < 2 || r[r.length - 1][3] - r[0][3] < PAINT_MIN_RUN) continue;
    let prev: [number, number, number, number] | undefined;
    for (const [x, z, h, s] of r) {
      const d = s / PAINT_TILE;
      const a = acc.v(x - ox, h + lift, z - oz, 0, d, WHITE);
      const b = acc.v(x + ox, h + lift, z + oz, 1, d, WHITE);
      if (yellow) {
        const c = yellow === true ? YELLOW : yellow;
        acc.col.splice(a * 3, 3, ...c);
        acc.col.splice(b * 3, 3, ...c);
      }
      if (prev) {
        // (face up whichever way the line runs)
        const up = (x - prev[2]) * oz - (z - prev[3]) * ox > 0;
        if (up) acc.idx.push(prev[0], prev[1], b, prev[0], b, a);
        else acc.idx.push(prev[0], b, prev[1], prev[0], a, b);
      }
      prev = [a, b, x, z];
    }
  }
}

/** Yellow-hatched painted islands and NYC ladder crosswalks on the surface `surf` gives (undefined = none there). */
function markings(
  tiles: Tiles,
  surf: (x: number, z: number) => number | undefined,
  painted: number[][],
  crosswalks: number[][],
  hatchYellow = true,
  bus: number[][] = [],
): void {
  const line = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    width: number,
    yellow: boolean | RGB,
  ) => paintLine(tiles, surf, ax, az, bx, bz, width, yellow);
  for (const [ax, az, bx, bz, w] of bus) line(ax, az, bx, bz, w, BUS_RED);
  for (const p of painted) {
    if (p.length < 6) continue;
    const m = p.length / 2;
    let best = 0;
    let dir = 0;
    for (let k = 0; k < m; k++) {
      const q = (k + 1) % m;
      const dx = p[q * 2] - p[k * 2];
      const dz = p[q * 2 + 1] - p[k * 2 + 1];
      const l = Math.hypot(dx, dz);
      if (l > best) {
        best = l;
        dir = Math.atan2(dz, dx);
      }
      line(
        p[k * 2],
        p[k * 2 + 1],
        p[q * 2],
        p[q * 2 + 1],
        OUTLINE_W,
        hatchYellow,
      );
    }
    // hatch lines across the island at 45 degrees: each cut by the outline into its inside runs
    const hx = Math.cos(dir + Math.PI / 4);
    const hz = Math.sin(dir + Math.PI / 4);
    const nx = -hz;
    const nz = hx;
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < m; k++) {
      const o = p[k * 2] * nx + p[k * 2 + 1] * nz;
      lo = Math.min(lo, o);
      hi = Math.max(hi, o);
    }
    for (let o = lo + HATCH_STEP / 2; o < hi; o += HATCH_STEP) {
      const ts: number[] = [];
      for (let k = 0; k < m; k++) {
        const q = (k + 1) % m;
        const oa = p[k * 2] * nx + p[k * 2 + 1] * nz - o;
        const ob = p[q * 2] * nx + p[q * 2 + 1] * nz - o;
        if (oa < 0 === ob < 0) continue;
        const f = oa / (oa - ob);
        const x = p[k * 2] + (p[q * 2] - p[k * 2]) * f;
        const z = p[k * 2 + 1] + (p[q * 2 + 1] - p[k * 2 + 1]) * f;
        ts.push(x * hx + z * hz);
      }
      ts.sort((a, b) => a - b);
      for (let k = 0; k + 1 < ts.length; k += 2) {
        const t0 = ts[k] + OUTLINE_W;
        const t1 = ts[k + 1] - OUTLINE_W;
        if (t1 - t0 < 0.3) continue;
        line(
          nx * o + hx * t0,
          nz * o + hz * t0,
          nx * o + hx * t1,
          nz * o + hz * t1,
          HATCH_W,
          hatchYellow,
        );
      }
    }
  }
  for (const cw of crosswalks) {
    for (let k = 0; k + 3 < cw.length; k += 2) {
      const [ax, az, bx, bz] = [cw[k], cw[k + 1], cw[k + 2], cw[k + 3]];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.5) continue;
      const ux = (bx - ax) / L;
      const uz = (bz - az) / L;
      for (let d = LADDER_STEP / 2; d < L; d += LADDER_STEP) {
        const x = ax + ux * d;
        const z = az + uz * d;
        const h = LADDER_LEN / 2;
        line(x + uz * h, z - ux * h, x - uz * h, z + ux * h, LADDER_BAR, false);
      }
    }
  }
}

/** A crosswalk keeps its bars only with at least this share of them on paving end to end. */
const CROSSING_KEEP = 0.6;

function triangulate(
  poly: number[],
  max: number,
  holes: number[][] = [],
): { pts: [number, number][]; tris: number[][] } {
  const ring = (p: number[]) => {
    const r: Vector2[] = [];
    for (let k = 0; k < p.length; k += 2) r.push(new Vector2(p[k], p[k + 1]));
    return r;
  };
  const contour = ring(poly);
  const hs = holes.map(ring);
  const faces = ShapeUtils.triangulateShape(contour, hs);
  const pts: [number, number][] = [contour, ...hs].flatMap((r) =>
    r.map((v): [number, number] => [v.x, v.y]),
  );
  const key = new Map<string, number>();
  const mid = (a: number, b: number) => {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    let m = key.get(k);
    if (m === undefined) {
      m = pts.length;
      pts.push([(pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2]);
      key.set(k, m);
    }
    return m;
  };
  // (an edge is split by its own length alone: the triangles on both sides of it share its middle point, so no crack
  // opens there on a curved surface)
  const len = (p: number, q: number) =>
    Math.hypot(pts[p][0] - pts[q][0], pts[p][1] - pts[q][1]);
  let tris = faces.map((f) => [...f]);
  for (let round = 0; round < 5; round++) {
    let split = false;
    const out: number[][] = [];
    for (const t of tris) {
      const long = t.map((p, k) => len(p, t[(k + 1) % 3]) > max);
      const n = long.filter(Boolean).length;
      if (!n) {
        out.push(t);
        continue;
      }
      split = true;
      // (turned so that a -> b is split; with two, b -> c as well)
      const k = n === 2 ? (long.indexOf(false) + 1) % 3 : long.indexOf(true);
      const [a, b, c] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]];
      const ab = mid(a, b);
      if (n === 1) {
        out.push([a, ab, c], [ab, b, c]);
        continue;
      }
      const bc = mid(b, c);
      if (n === 2) {
        out.push([ab, b, bc]);
        if (len(a, bc) < len(ab, c)) out.push([a, ab, bc], [a, bc, c]);
        else out.push([a, ab, c], [ab, bc, c]);
        continue;
      }
      const ca = mid(c, a);
      out.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
    }
    tris = out;
    if (!split) break;
  }
  return { pts, tris };
}

/** A corner's sidewalk whose middle lies on a car park (`pavedLots`): the lot opens there. */
function cornerOnLot(field: NetField, poly: number[]): boolean {
  let x = 0;
  let z = 0;
  for (let k = 0; k < poly.length; k += 2) {
    x += poly[k];
    z += poly[k + 1];
  }
  return field.onLot((x * 2) / poly.length, (z * 2) / poly.length);
}

function junctionSurface(
  field: NetField,
  j: Junction,
  tiles: Tiles,
  parts: Parts,
  /** A stage mouth's junction asphalt (`mouthTexture`), or the side ways' own tile (`sideJunctionTexture`). */
  mouth?: RoadTexture,
  /** A stage mouth's stage road tile (`mouthTextures`): the pad is its material at full junction weight. */
  stageTex?: RoadTexture,
): void {
  if (j.poly.length < 6) return;
  const cx = (j.minX + j.maxX) / 2;
  const cz = (j.minZ + j.maxZ) / 2;
  let bridged = false;
  const fill = (
    poly: number[],
    mat: MatId,
    rise: number,
    tex: number,
    down = false,
    jw?: number,
  ) => {
    const acc = tiles.at(mat, cx, cz);
    const { pts, tris } = triangulate(poly, 2.5);
    const hs = pts.map(([x, z]) => field.junctionHeight(j, x, z));
    const ids = pts.map(([x, z], k) => {
      const h = hs[k];
      // a road more than a storey below the junction: this junction spans it (a street grid over a trench) -
      // unless a tunnel slab already carries it
      if (
        !down &&
        rise === 0 &&
        field.top(x, z, h - 3) &&
        field.slabAt(x, z) === undefined &&
        // (nor a deck's structure: a skewed bridge's end under the junction - Myrtle Ave at 82nd Ave)
        !field.net.overDeck(x, z)
      )
        bridged = true;
      const v = acc.v(x, h + rise, z, x / tex, z / tex);
      if (jw !== undefined) acc.jw[v] = jw;
      return v;
    });
    for (const [a, b, c] of tris) {
      if (hanging(pts, hs, a, b, c)) continue;
      // face up (down for a soffit)
      const [ax, az] = pts[a];
      const [bx, bz] = pts[b];
      const [qx, qz] = pts[c];
      // (none on a plaza's paving: the plaza is drawn there, a pad over it fights it from afar)
      if (
        !down &&
        field.plazaDrawn((ax + bx + qx) / 3, (az + bz + qz) / 3, 0) !==
          undefined
      )
        continue;
      const cross = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
      if (cross < 0 !== down) acc.tri(ids[a], ids[b], ids[c]);
      else acc.tri(ids[a], ids[c], ids[b]);
    }
    return acc;
  };
  // (a stage mouth: the stage road's material wholly its junction asphalt, sampled by world XZ exactly as the stage
  // ribbon samples it where it blends into the mouth - one surface, no seam along the stage edge; a v1 side road
  // junction: the tile by world XZ)
  if (j.mouth && mouth && stageTex)
    fill(j.poly, `roadj:${stageTex}>${mouth}`, 0, texLength(mouth), false, 1);
  else if (mouth) fill(j.poly, `road:${mouth}`, 0, texLength(mouth));
  else {
    // (one surface per junction: its highest-class road's asphalt)
    let top = j.arms[0]?.way;
    for (const a of j.arms)
      if (a.way.tpl.rank > (top?.tpl.rank ?? -1)) top = a.way;
    // (its paving at its end on the junction, `props.ts`)
    let end = 0;
    for (const a of j.arms) if (a.way === top && a.atEnd) end = top.al.length;
    const own = top ? pavedMat(top, end) : 'asphalt';
    // (a junction at the stage road's run-on takes the street asphalt: the parkway tile reads flat over a whole box)
    fill(
      j.poly,
      own === 'asphalt' || top?.stageLook ? 'junction' : 'junctionHw',
      0,
      TEX,
    );
  }
  if (bridged) {
    fill(j.poly, 'kerb', -DECK_DEPTH, TEX, true);
    const p = parts.at(cx, cz);
    const pts: { x: number; z: number; bot: number; top: number }[] = [];
    const m = j.poly.length / 2;
    for (let k = 0; k <= m; k++) {
      const x = j.poly[(k % m) * 2];
      const z = j.poly[(k % m) * 2 + 1];
      const h = field.junctionHeight(j, x, z);
      pts.push({ x, z, bot: h - DECK_DEPTH, top: h + 0.02 });
    }
    p.conc.wall(pts, CONC);
  }
  for (const c of j.corners) {
    // (a corner reaching onto a plaza's paving: the plaza's surveyed islands stand there, a corner would overlap
    // them or stand loose on the plaza)
    let onPlaza = false;
    for (let k = 0; k < c.poly.length && !onPlaza; k += 2)
      onPlaza = field.plazaDrawn(c.poly[k], c.poly[k + 1], 0) !== undefined;
    if (onPlaza || cornerOnLot(field, c.poly)) continue;
    const acc = fill(c.poly, 'sidewalk', c.rise, SIDEWALK_TEX);
    // kerb face along the junction side
    const kerb = tiles.at('kerb', cx, cz);
    const n = c.kerbN;
    for (let k = 0; k + 1 < n; k++) {
      const [ax, az] = [c.poly[k * 2], c.poly[k * 2 + 1]];
      const [bx, bz] = [c.poly[k * 2 + 2], c.poly[k * 2 + 3]];
      const ha = field.junctionHeight(j, ax, az);
      const hb = field.junctionHeight(j, bx, bz);
      const a0 = kerb.v(ax, ha - 0.02, az, 0, 0, 0.9);
      const a1 = kerb.v(ax, ha + c.rise, az, 0, 0.15, 0.95);
      const b0 = kerb.v(bx, hb - 0.02, bz, 1, 0, 0.9);
      const b1 = kerb.v(bx, hb + c.rise, bz, 1, 0.15, 0.95);
      kerb.idx.push(a0, b0, b1, a0, b1, a1, a0, b1, b0, a0, a1, b1);
    }
    // outer edge drops
    const m = c.poly.length / 2;
    for (let k = n - 1; k < m; k++) {
      const p = k;
      const q = (k + 1) % m;
      if (q === 0) break;
      const [ax, az] = [c.poly[p * 2], c.poly[p * 2 + 1]];
      const [bx, bz] = [c.poly[q * 2], c.poly[q * 2 + 1]];
      const ha = field.junctionHeight(j, ax, az) + c.rise;
      const hb = field.junctionHeight(j, bx, bz) + c.rise;
      const a0 = acc.v(ax, ha, az, 0, 0, 0.7);
      const a1 = acc.v(ax, ha - 0.3, az, 0, 0.1, 0.6);
      const b0 = acc.v(bx, hb, bz, 1, 0, 0.7);
      const b1 = acc.v(bx, hb - 0.3, bz, 1, 0.1, 0.6);
      acc.idx.push(a0, b0, b1, a0, b1, a1, a0, b1, b0, a0, a1, b1);
    }
  }
}

/** A planted island's soil lies this far under its kerb stones' top (m). */
const ISLAND_SOIL = 0.03;
/** A channel's fill dips this far under the pavements round it at its rim (m): no two pavings in one plane there. */
const CHANNEL_DIP = 0.03;

/**
 * A space lanes enclose (`Network.channels`, roads 2.5 step 3): its fill paved in the asphalt of the road beside it,
 * level with the pavements' edges from the gap's rim inwards and dipping under them outside it; its islands raised a
 * kerb's height with a kerb face all round - concrete, or kerb stones round a planted bed (`Channel.islands` bed).
 */
function channelSurface(field: NetField, c: NetChannel, tiles: Tiles): void {
  const cx = (c.minX + c.maxX) / 2;
  const cz = (c.minZ + c.maxZ) / 2;
  const tile = c.way && sideTexture(c.way, c.way.al.length / 2);
  const mat: MatId = tile
    ? `road:${tile}`
    : c.way && pavedMat(c.way, c.way.al.length / 2) !== 'asphalt'
      ? 'junctionHw'
      : 'junction';
  const tex = tile ? texLength(tile) : TEX;
  // (rise: per point index of the triangulation - its outline's points first, then each hole's, then the split points)
  const slab = (
    poly: number[],
    m: MatId,
    rise: (k: number) => number,
    ts: number,
    max: number,
    holes: number[][] = [],
  ) => {
    const acc = tiles.at(m, cx, cz);
    const { pts, tris } = triangulate(poly, max, holes);
    const ids = pts.map(([x, z], k) =>
      acc.v(x, field.channelLevel(c, x, z) + rise(k), z, x / ts, z / ts),
    );
    for (const [a, b, q] of tris) {
      const [ax, az] = pts[a];
      const [bx, bz] = pts[b];
      const [qx, qz] = pts[q];
      const cross = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
      if (cross < 0) acc.tri(ids[a], ids[b], ids[q]);
      else acc.tri(ids[a], ids[q], ids[b]);
    }
  };
  for (const ring of c.gap) slab(ring, mat, () => 0, tex, 2.5);
  // (the strip from the gap's rim out under the pavements: level at the gap, dipped at the far side)
  for (const ring of c.fill) {
    const holes = c.gap.filter((g) => inPolygon(ring, g[0], g[1]));
    const n = ring.length / 2;
    slab(ring, mat, (k) => (k < n ? -CHANNEL_DIP : 0), tex, Infinity, holes);
  }
  const kerb = tiles.at('kerb', cx, cz);
  for (const il of c.islands) {
    // (a small island: concrete all over; a big one: its kerb stones round a planted bed, the soil just under their top)
    if (il.bed) {
      slab(il.outline, 'island', () => c.kerbH, SIDEWALK_TEX, Infinity, [
        il.bed,
      ]);
      slab(il.bed, 'lawn', () => c.kerbH - ISLAND_SOIL, TEX, 2.5);
    } else slab(il.outline, 'island', () => c.kerbH, SIDEWALK_TEX, 2.5);
    const o = il.outline;
    const n = o.length / 2;
    // (which way the outline turns: each face wound to look out of the island - two windings on shared corners would
    // cancel its normals)
    let turn = 0;
    for (let i = 0, j = n - 1; i < n; j = i++)
      turn += o[j * 2] * o[i * 2 + 1] - o[i * 2] * o[j * 2 + 1];
    let u = 0;
    for (let k = 0; k < n; k++) {
      const [ax, az] = [o[k * 2], o[k * 2 + 1]];
      const [bx, bz] = [o[((k + 1) % n) * 2], o[((k + 1) % n) * 2 + 1]];
      const ha = field.channelLevel(c, ax, az);
      const hb = field.channelLevel(c, bx, bz);
      const l = Math.hypot(bx - ax, bz - az);
      const a0 = kerb.v(ax, ha - 0.05, az, u, 0, 0.9);
      const a1 = kerb.v(ax, ha + c.kerbH, az, u, 0.15, 0.95);
      const b0 = kerb.v(bx, hb - 0.05, bz, u + l, 0, 0.9);
      const b1 = kerb.v(bx, hb + c.kerbH, bz, u + l, 0.15, 0.95);
      u += l;
      if (turn > 0) kerb.idx.push(a0, b1, b0, a0, a1, b1);
      else kerb.idx.push(a0, b0, b1, a0, b1, a1);
    }
  }
}

// --- walls ------------------------------------------------------------------------------------------------------------------

/** Chain-link on a cut wall: height, post spacing (m), mesh texture scale (half v1's: ~10 cm diamonds, frames s07). */
const FENCE_H = 2.2;
const FENCE_POST = 3;
const FENCE_TS = 0.8;
const STEEL: RGB = [0.52, 0.54, 0.55];
/** Posts of the coated fences (`roadFences` green, slatted). */
const FENCE_GREEN: RGB = [0.12, 0.2, 0.16];
/** Chain-link on the parapets of a bridge over the parkway (m over the parapet cap): 2.5 m over the walk (video 1:39). */
const PARAPET_FENCE_H = 1.9;
/** Chain-link on a tunnel's own headwall coping (m). */
const HEADWALL_FENCE_H = 2.4;
/** ... on a low parapet (m over the deck). */
const FENCED_PARAPET_H = 0.6;
/** Chain-link on the median barrier (m over the barrier's top). */
const MEDIAN_FENCE_H = 1.8;
/** Its mesh darker than a new fence: weathered galvanised steel (opposite-lane frames s07 1:05-1:11). */
const MEDIAN_FENCE_TONE: [number, number, number] = [0.22, 0.21, 0.2];
/** ... on thin dark posts. */
const MEDIAN_FENCE_POST: RGB = [0.2, 0.2, 0.19];

/** Chain-link mesh on posts along `rows` at lateral `off`, from `base` m over the rows' height, `h` m tall. */
function chainLink(
  p: ReturnType<Parts['at']>,
  rows: Row[],
  off: number,
  base: number,
  h: number,
  mesh: Builder = p.fence,
  post: RGB = STEEL,
): void {
  mesh.strip(rows, [off, base, 0], [off, base + h, 0], [1, 1, 1]);
  p.metal.strip(rows, [off, base + h, 0], [off, base + h + 0.05, 0], post);
  const pw = post === STEEL ? 0.05 : 0.035;
  let next = rows[0].d;
  for (const r of rows) {
    if (r.d < next) continue;
    next = r.d + FENCE_POST;
    const [x, z] = [r.x + r.tz * off, r.z - r.tx * off];
    p.metal.box(
      x,
      z,
      r.tx,
      r.tz,
      pw,
      pw,
      r.y + base - 0.04,
      r.y + base + h + 0.05,
      post,
    );
  }
}

/**
 * A deck's pipe railing (`deckStyles` railing 'pipe', Myrtle Ave, drive video 3:34): galvanised pipe rails on posts of
 * paired flat bars, each post carried on above as a bare arm curving out over the road beneath. Rail heights over the
 * parapet (m), post spacing (m), the arms' rise over the top rail and their reach out at the top (m).
 */
const PIPE_RAILS = [0.12, 0.38, 0.64, 0.9, 1.15];
const PIPE_R = 0.025;
const PIPE_POST = 2.4;
const PIPE_ARM_H = 1.35;
const PIPE_ARM_OUT = 0.45;
const PIPE_ARM_STEPS = 9;
/** The arm bar's half thickness along the rail (m). */
const PIPE_ARM_HL = 0.018;
const GALVANISED: RGB = [0.44, 0.45, 0.44];

/** A pipe railing along `rows` at lateral `off` (`sg`: the deck's side, + = left; the arms lean out that way). */
function pipeRail(b: Builder, rows: Row[], off: number, sg: number): void {
  const col = GALVANISED;
  const top = PIPE_RAILS[PIPE_RAILS.length - 1];
  for (const h of PIPE_RAILS) {
    const [lo, hi] = [h - PIPE_R, h + PIPE_R];
    b.strip(rows, [off - PIPE_R, lo, 0], [off - PIPE_R, hi, 0], col);
    b.strip(rows, [off + PIPE_R, hi, 0], [off + PIPE_R, lo, 0], col);
    b.strip(rows, [off - PIPE_R, hi, 0], [off + PIPE_R, hi, 0], col, false);
    b.strip(rows, [off + PIPE_R, lo, 0], [off - PIPE_R, lo, 0], col, false);
  }
  let post = rows[0].d + 0.3;
  for (let k = 0; k + 1 < rows.length; k++) {
    const r = rows[k];
    const q = rows[k + 1];
    const len = q.d - r.d;
    if (len <= 0) continue;
    for (; post <= q.d; post += PIPE_POST) {
      const f = (post - r.d) / len;
      const cx = r.x + (q.x - r.x) * f + r.tz * off;
      const cz = r.z + (q.z - r.z) * f - r.tx * off;
      const y = r.y + (q.y - r.y) * f;
      // the post: two flat bars a hand apart along the rail
      for (const a of [-0.045, 0.045])
        b.box(
          cx + r.tx * a,
          cz + r.tz * a,
          r.tx,
          r.tz,
          0.008,
          0.035,
          y - 0.05,
          y + top + 0.04,
          col,
        );
      // its arm: a bar swept on up from the top rail, bending out over the road beneath (smooth, no stepped boxes)
      const ring: [number, number, number][][] = [];
      for (let j = 0; j <= PIPE_ARM_STEPS; j++) {
        const t = j / PIPE_ARM_STEPS;
        const out = sg * PIPE_ARM_OUT * t * t;
        const ay = y + top + PIPE_ARM_H * t;
        const ax = cx + r.tz * out;
        const az = cz - r.tx * out;
        const hn = 0.02 + 0.04 * t;
        ring.push(
          [
            [-PIPE_ARM_HL, -hn],
            [PIPE_ARM_HL, -hn],
            [PIPE_ARM_HL, hn],
            [-PIPE_ARM_HL, hn],
            [-PIPE_ARM_HL, -hn],
          ].map(([al, ac]) => [
            ax + r.tx * al + r.tz * ac,
            ay,
            az + r.tz * al - r.tx * ac,
          ]),
        );
      }
      b.grid(ring, col);
    }
  }
}

/** A ground fence's default distance from the pavement edge (m), height, its sample step and the low wall's height. */
const ROAD_FENCE_OFF = 2.2;
const ROAD_FENCE_H: Record<'chainlink' | 'green' | 'slatted', number> = {
  chainlink: 1.8,
  green: 2.4,
  slatted: 1.9,
};
const ROAD_FENCE_STEP = 2;
const ROAD_FENCE_WALL = 0.6;
/** No fence where the ground at it stands further than this off the road surface (a cut wall, a drop): m. */
const ROAD_FENCE_DY = 2;
/** How far out a fence along exit ramps (`roadFences` ramps) steps behind a ramp's foot at most, m. */
const ROAD_FENCE_RAMP = 14;
/** The most it steps out or in from one row to the next (m): more is a road met across, the fence breaks there. */
const ROAD_FENCE_JUMP = 2.5;

/**
 * The map's fences on the ground beside the stage road's outer side (`NetworkDef.roadFences`): each run follows the
 * ground at its offset, broken where the ground there leaves the road's level or another road's foot reaches it.
 */
/**
 * The runs of the map's fences beside way `w`'s outer side (`NetworkDef.roadFences`): ground rows `offset` m beyond its
 * pavement edge, broken where the ground there stands more than ROAD_FENCE_DY m off the road or another road's foot
 * reaches it. The mesh draws them, the colliders make them solid (a fence back from an open verge stops the car).
 */
export function roadFenceRuns(
  net: Network,
  field: NetField,
  w: Way,
): { look: 'chainlink' | 'green' | 'slatted'; h: number; rows: Row[] }[] {
  const out: {
    look: 'chainlink' | 'green' | 'slatted';
    h: number;
    rows: Row[];
  }[] = [];
  for (const r of net.roadFences) {
    const s0 = Math.max(r.from, w.cut0);
    const s1 = Math.min(r.to, w.al.length - w.cut1);
    if (s1 - s0 < 4) continue;
    const off = r.offset ?? ROAD_FENCE_OFF;
    const h = r.height ?? ROAD_FENCE_H[r.look];
    let run: Row[] = [];
    const flush = () => {
      if (run.length >= 2) out.push({ look: r.look, h, rows: run });
      run = [];
    };
    const n = Math.max(1, Math.ceil((s1 - s0) / ROAD_FENCE_STEP));
    // (`ramps`: where an exit ramp's foot reaches the row, the fence steps out behind it - the least step clear of it
    // over a few rows, so it bends away with the ramp; a road met across, which no short step clears, still breaks it)
    const out0 = new Float64Array(n + 1);
    for (let k = 0; k <= n; k++) {
      const fr = frameAt(w, s0 + ((s1 - s0) * k) / n);
      const t = -(w.sec.paveR + off) + sideShift(fr, 1);
      let e = 0;
      if (r.ramps)
        while (e <= ROAD_FENCE_RAMP && field.occupied(...lat(fr, t - e), 0.3))
          e += 0.5;
      out0[k] = e > ROAD_FENCE_RAMP ? NaN : e && e + 1;
    }
    const outs = new Float64Array(n + 1);
    for (let k = 0; k <= n; k++) {
      let e = out0[k];
      for (let j = Math.max(0, k - 2); j <= Math.min(n, k + 2); j++)
        if (!Number.isNaN(out0[j])) e = Math.max(e, out0[j]);
      outs[k] = e;
    }
    for (let k = 0; k <= n; k++) {
      const fr = frameAt(w, s0 + ((s1 - s0) * k) / n);
      const t = -(w.sec.paveR + off + outs[k]);
      const [x, z] = lat(fr, t + sideShift(fr, 1));
      const y = field.ground(x, z);
      const road = net.surfaceAt(w, fr.i, fr.f, -w.sec.paveR);
      if (
        Number.isNaN(outs[k]) ||
        (k > 0 && Math.abs(outs[k] - outs[k - 1]) > ROAD_FENCE_JUMP) ||
        !Number.isFinite(y) ||
        Math.abs(y - road) > ROAD_FENCE_DY ||
        field.occupied(x, z, 0.3)
      ) {
        flush();
        continue;
      }
      run.push({ x, z, y, tx: fr.tx, tz: fr.tz, d: fr.s, hw: 0 });
    }
    flush();
  }
  return out;
}

function roadFences(net: Network, field: NetField, w: Way, parts: Parts): void {
  for (const { look, h, rows: run } of roadFenceRuns(net, field, w)) {
    const p = parts.at(run[0].x, run[0].z);
    if (look === 'slatted') {
      p.conc.wall(
        run.map((q) => ({
          x: q.x,
          z: q.z,
          bot: q.y - 0.4,
          top: q.y + ROAD_FENCE_WALL,
        })),
        CONC,
      );
      p.sfence.strip(
        run,
        [0, ROAD_FENCE_WALL, 0],
        [0, ROAD_FENCE_WALL + h, 0],
        [1, 1, 1],
      );
      let next = run[0].d;
      for (const q of run) {
        if (q.d < next) continue;
        next = q.d + FENCE_POST;
        p.metal.box(
          q.x,
          q.z,
          q.tx,
          q.tz,
          0.05,
          0.05,
          q.y,
          q.y + ROAD_FENCE_WALL + h + 0.05,
          FENCE_GREEN,
        );
      }
    } else if (look === 'green')
      chainLink(p, run, 0, 0, h, p.gfence, FENCE_GREEN);
    else chainLink(p, run, 0, 0, h);
  }
}

/** A lane bar group (`NetworkDef.laneBars`): bars, their spacing and length along, and the gap at the lane line (m): five
 * thin lines across each lane (drive video 1:32), not a crosswalk. */
const BAR_N = 5;
const BAR_STEP = 1.2;
const BAR_L = 0.35;
const BAR_GAP = 0.5;

/** White bars across each lane of the stage road (`NetworkDef.laneBars`): a group of short ones, one per lane. */
function laneBars(net: Network, w: Way, tiles: Tiles): void {
  if (!net.laneBars.length) return;
  const [shL, shR] = w.tpl.shoulder;
  const left = w.sec.paveL - shL - 0.25;
  const right = -(w.sec.paveR - shR - 0.25);
  const mid = (left + right) / 2;
  for (const at of net.laneBars)
    for (let b = 0; b < BAR_N; b++) {
      const a = at + b * BAR_STEP;
      if (a < w.cut0 || a + BAR_L > w.al.length - w.cut1) continue;
      for (const [lo, hi] of [
        [right, mid - BAR_GAP / 2],
        [mid + BAR_GAP / 2, left],
      ])
        paintStrip(net, w, tiles, a, a + BAR_L, (lo + hi) / 2, hi - lo, false);
    }
}

/**
 * White hatching over the gores of the ramps leaving / joining the stage road (`NetworkDef.goreHatch`): the wedge between
 * the ramp's pavement edge and the stage road's, from where they part by GORE_HATCH_MIN m to where the gore ends.
 */
const GORE_HATCH_MIN = 0.4;
function goreHatches(net: Network, field: NetField, tiles: Tiles): void {
  const polys: number[][] = [];
  for (const w of net.ways) {
    const g = w.gore;
    if (!g || w.stage) continue;
    if (!(w.merge0 && w.into[0]?.stage) && !(w.merge1 && w.into[1]?.stage))
      continue;
    let inner: number[] = [];
    let outer: number[] = [];
    const flush = () => {
      if (inner.length >= 6) {
        const back: number[] = [];
        for (let k = outer.length - 2; k >= 0; k -= 2)
          back.push(outer[k], outer[k + 1]);
        polys.push([...inner, ...back]);
      }
      inner = [];
      outer = [];
    };
    // (none where a patch paints that side's gore itself, `paintGore`, on to its Jersey's end past the barrels, or
    // stands a Jersey in it, `divider`)
    const patched = (i: number) => {
      const sd = g.side[i] > 0 ? 0 : 1;
      const s = w.al.s[i];
      const div = net.dividerRuns(w, sd);
      if (net.paintGoreSpans.has(`${w.id}/${sd}`))
        return (
          s <=
          Math.max(
            ...div.map(([, b]) => b + 1),
            ...net.paintGoreSpans.get(`${w.id}/${sd}`)!.map(([, b]) => b),
          )
        );
      return div.some(([a, b]) => s >= a - 1 && s <= b + 1);
    };
    for (let i = 0; i < w.al.n; i++) {
      const pave = g.side[i] > 0 ? w.sec.paveL : w.sec.paveR;
      if (patched(i)) {
        flush();
        continue;
      }
      // (the paved wedge, `goreAt`: back to the ramp's edge at the island's nose)
      const u = Number.isNaN(g.t[i])
        ? 0
        : (goreAt(w, i, 0, g.side[i] > 0)?.u ?? 0);
      if (u - pave < GORE_HATCH_MIN) {
        flush();
        continue;
      }
      const t = g.side[i] * u;
      const fr = frameAt(w, w.al.s[i]);
      inner.push(...lat(fr, g.side[i] * pave));
      const [x, z] = [fr.x + fr.tz * t, fr.z - fr.tx * t];
      outer.push(x, z);
    }
    flush();
  }
  if (polys.length)
    markings(tiles, (x, z) => field.top(x, z)?.h, polys, [], false);
}

/** The wall look of way `w` at sample i (`Network.wallStyle`): past a tunnel's own headwall, the cut's beside it. */
function wallLook(
  net: Network,
  w: Way,
  i: number,
): ReturnType<Network['wallStyle']> {
  if (pastHeadwall(net, w, i)) {
    for (let d = 1; d <= PAST_REACH; d++)
      for (const j of [i - d, i + d])
        if (j >= 0 && j < w.al.n && w.st[j] !== ST_TUNNEL)
          return net.wallStyle(w, j);
    // (a bore way ending just past the headwall: the cut's look on the way it runs on into - not the bore's grey wall
    // standing out of the portal, Queens Blvd west service road)
    const node = i < w.al.n / 2 ? w.nodes[0] : w.nodes[w.nodes.length - 1];
    for (const o of net.ways) {
      if (o === w) continue;
      const j =
        o.nodes[0] === node
          ? 0
          : o.nodes[o.nodes.length - 1] === node
            ? o.al.n - 1
            : -1;
      if (j >= 0 && o.st[j] !== ST_TUNNEL) return net.wallStyle(o, j);
    }
  }
  return net.wallStyle(w, i);
}

/** Runs of one wall kind on a side, split where the wall look (`Network.wallStyle`) changes. */
/** A lane wall in a hall (a tunnel wall between a lane and the carriageway alongside): not built, `hallColumns`. */
export function hallLane(w: Way, side: 0 | 1, i: number): boolean {
  return w.st[i] === ST_TUNNEL && w.wallLane[side][i] === 1;
}

function styledRuns(
  net: Network,
  w: Way,
  side: 0 | 1,
  kind: number,
): [number, number][] {
  const out: [number, number][] = [];
  const keyOf = (i: number) =>
    JSON.stringify(wallLook(net, w, i)) +
    +hallLane(w, side, i) +
    +w.wallWing[side][i];
  for (const [i0, i1] of runsOf(w.wall[side], kind)) {
    let a = i0;
    let key = keyOf(i0);
    for (let i = i0 + 1; i <= i1; i++) {
      const k = keyOf(i);
      if (k === key) continue;
      out.push([a, i - 1]);
      a = i - 1;
      key = k;
    }
    out.push([a, i1]);
  }
  return out;
}

/**
 * One hall over side-by-side bores (Queens Blvd, drive frames: the carriageways split by a barrier only, each
 * carriageway's outer barrier running on unbroken through the hall with a column row right behind it, the outer lanes
 * seen between the columns): along a tunnel lane wall a steel column every HALL_COLUMN_EVERY m, standing on the floor
 * just behind the carriageway's barrier, up to a long beam under the soffit. The lane wall itself is not built.
 */
function hallColumns(net: Network, w: Way, parts: Parts): void {
  if (!w.slab) return;
  const near = new Map<number, Projection>();
  // the column line in w's frame at frame fr (raw lateral, m) and the floor there: just behind the barrier of the
  // carriageway alongside, on the side facing w
  const columnAt = (
    fr: Frame,
    t: number,
  ): { t: number; floor: number } | undefined => {
    const [px, pz] = lat(fr, t);
    let q: Way | undefined;
    let p: Projection | undefined;
    for (const [qi, pr] of net.nearLines(
      px,
      pz,
      HALL_REACH,
      near,
      (o) => o === w || !(o.stage || o.corr),
    ))
      if (!p || pr.d < p.d) {
        p = pr;
        q = net.ways[qi];
      }
    if (!q || !p) return undefined;
    const qside = p.t > 0 ? 0 : 1;
    const qsg = qside === 0 ? 1 : -1;
    const qfr = frameAt(q, p.s);
    const tq =
      qsg *
      ((qside === 0 ? q.sec.paveL : q.sec.paveR) +
        BARRIER_OFF +
        HALL_COLUMN_BACK);
    const shift = sideShift(qfr, qside);
    const cx = qfr.x + qfr.tz * (shift + tq);
    const cz = qfr.z - qfr.tx * (shift + tq);
    return {
      t: (cx - fr.x) * fr.tz - (cz - fr.z) * fr.tx,
      floor: net.surfaceAt(q, qfr.i, qfr.f, tq),
    };
  };
  for (const side of [0, 1] as const) {
    const sg = side === 0 ? 1 : -1;
    const foot = side === 0 ? w.sec.footL : w.sec.footR;
    const lane = new Uint8Array(w.al.n);
    for (let i = 0; i < w.al.n; i++)
      lane[i] =
        w.st[i] === ST_TUNNEL &&
        w.wall[side][i] === WALL_CUT &&
        w.wallLane[side][i]
          ? 1
          : 0;
    for (const [i0, i1] of runsOf(lane, 1)) {
      const s0 = w.al.s[i0];
      const s1 = w.al.s[i1];
      if (s1 - s0 < HALL_COLUMN_EVERY) continue;
      const t = sg * (foot + w.tpl.daylight.wallOffset + LANE_WALL_W / 2);
      const beam: Row[] = [];
      for (const s of rowsBetween(w, s0, s1)) {
        const fr = frameAt(w, s);
        const c = columnAt(fr, t);
        const ceil = net.surfaceAt(w, fr.i, fr.f, 0) + w.tpl.clearance + 0.4;
        beam.push(rowOf(fr, ceil - net.girderAt(w, fr.i), (c?.t ?? t) - t));
      }
      const p = parts.at(beam[0].x, beam[0].z);
      // the side girder: a deep riveted plate girder along the column line, from the soffit down past the stringers
      for (let k = 1; k < beam.length; k++) {
        const a = beam[k - 1];
        const b = beam[k];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 0.01) continue;
        const ux = (b.x - a.x) / len;
        const uz = (b.z - a.z) / len;
        const [ax, az] = [a.x + uz * t, a.z - ux * t];
        const [bx, bz] = [b.x + uz * t, b.z - ux * t];
        const yb = Math.min(a.y, b.y);
        p.girder.box(
          (ax + bx) / 2,
          (az + bz) / 2,
          ux,
          uz,
          len / 2 + 0.02,
          SIDE_GIRDER_HALF,
          yb - SIDE_GIRDER_DROP,
          yb + net.girderAt(w, 0),
          SIDE_GIRDER,
        );
      }
      for (let s = s0 + HALL_COLUMN_EVERY / 2; s < s1; s += HALL_COLUMN_EVERY) {
        const fr = frameAt(w, s);
        const c = columnAt(fr, t);
        const [px, pz] = lat(fr, c?.t ?? t);
        const E = c?.floor ?? net.surfaceAt(w, fr.i, fr.f, sg * foot);
        const ceil = net.surfaceAt(w, fr.i, fr.f, 0) + w.tpl.clearance + 0.4;
        const top = ceil - net.girderAt(w, fr.i) - SIDE_GIRDER_DROP;
        p.paint.box(px, pz, fr.tx, fr.tz, ...COLUMN_HALF, E, top, COLUMN);
        p.paint.box(
          px,
          pz,
          fr.tx,
          fr.tz,
          COLUMN_HALF[0] + 0.01,
          COLUMN_HALF[1] + 0.01,
          E,
          E + COLUMN_RUST_H,
          COLUMN_RUST,
        );
      }
    }
  }
}

/** Before a joint a wall's line and top ease over this length (m) to where they meet the next way's (`jointStep`). */
const JOINT_EASE = 12;
/** ... and runs on this far past the node (m), into the next way's wall. */
const JOINT_OVERLAP = 0.15;

/**
 * Way `w`'s wall (`side`, `kind`) at its end `end` where the next way's wall runs on from a joint: how far its face line
 * moves out to meet the next one's (m; the narrower way's wall moves out to the wider one's line, never onto a pavement)
 * and half the step from its top to the next one's. Both meet on one line at one height at the node (different
 * sections: the face lines differ by the step in their widths). Undefined where no wall of that kind runs on there
 * (`Network.jointWalls` joins the runs).
 */
function jointStep(
  net: Network,
  w: Way,
  end: 0 | 1,
  side: 0 | 1,
  kind: number,
): { dt: number; dTop: number } | undefined {
  const nd = net.nodes.get(w.nodes[end]);
  if (!nd || nd.kind !== 'joint' || nd.ends.length !== 2) return undefined;
  if (end ? w.merge1 : w.merge0) return undefined;
  const o = nd.ends.find((e) => e.way !== w);
  if (!o) return undefined;
  const q = o.way;
  const qs = ((end === 1) !== o.atEnd ? side : 1 - side) as 0 | 1;
  const iw = end ? w.al.n - 1 : 0;
  const iq = o.atEnd ? q.al.n - 1 : 0;
  if (w.wall[side][iw] !== kind || q.wall[qs][iq] !== kind) return undefined;
  const line = (v: Way, i: number, sd: 0 | 1) => {
    const foot = sd === 0 ? v.sec.footL : v.sec.footR;
    const t = foot + (kind === WALL_FILL ? PARAPET_OUT : wallOff(v, i, sd));
    return Math.abs(worldT(v, i, 0, sd === 0 ? t : -t));
  };
  const top = (v: Way, i: number, sd: 0 | 1) => {
    const E = net.surfaceAt(
      v,
      i,
      0,
      (sd === 0 ? 1 : -1) * (sd === 0 ? v.sec.footL : v.sec.footR),
    );
    return kind === WALL_FILL
      ? E + PARAPET_H
      : Math.max(v.wallTop[sd][i], E + 0.6) + 0.12;
  };
  // (a tunnel wall's top is the slab's)
  const tunnel = w.st[iw] === ST_TUNNEL || q.st[iq] === ST_TUNNEL;
  return {
    dt: Math.max(0, line(q, iq, qs) - line(w, iw, side)),
    dTop: tunnel ? 0 : (top(q, iq, qs) - top(w, iw, side)) / 2,
  };
}

function walls(
  net: Network,
  field: NetField,
  w: Way,
  parts: Parts,
  tiles: Tiles,
): void {
  const dl = w.tpl.daylight;
  for (const side of [0, 1] as const) {
    const sg = side === 0 ? 1 : -1;
    const foot = side === 0 ? w.sec.footL : w.sec.footR;
    const tCut = sg * (foot + dl.wallOffset);
    for (const kind of [WALL_CUT, WALL_FILL]) {
      // (a fill wall is a parapet on the ground: the deck parapet's face line, one coping where the two meet)
      const tWall = kind === WALL_FILL ? sg * (foot + PARAPET_OUT) : tCut;
      for (const [i0, i1] of styledRuns(net, w, side, kind)) {
        if (i1 - i0 < 1) continue;
        // (the run's own sample: its first may be the one it shares with the run before - a two-sample run took that
        // run's look, the bore's grey wall standing out past the Queens Blvd west headwall)
        const im = (i0 + i1 + 1) >> 1;
        // (a lane wall in the hall is not built: the carriageway's barrier runs on there, `hallColumns`)
        if (hallLane(w, side, im)) continue;
        const style = wallLook(net, w, im);
        // (a village wall, `Daylight.coping`: its body behind the thin top lies under the grass falling to the land)
        const thin =
          kind === WALL_CUT &&
          style.cap === 'lawn' &&
          style.coping !== undefined;
        // (an underpass wall's wing past the deck, `Network.wallsOf`: a run's last sample is its own, the first may be
        // the wall it steps down from)
        const wingRun = kind === WALL_CUT && !!w.wallWing[side][i1];
        // (a bore running on past its tunnel's own headwall: the wall there is the cut's, not the tunnel's up to the
        // slab - no block of it standing out of the portal)
        const past = new Uint8Array(w.al.n);
        if (kind === WALL_CUT)
          for (let i = i0; i <= i1; i++) past[i] = +pastHeadwall(net, w, i);
        const pastTop = (k: number) => {
          for (let d = 1; d <= PAST_REACH; d++)
            for (const j of [k - d, k + d])
              if (j >= i0 && j <= i1 && w.st[j] !== ST_TUNNEL)
                return w.wallTop[side][j];
          // (else the land it holds, just behind its body)
          const fr = frameAt(w, w.al.s[k]);
          const [bx, bz] = lat(fr, tCut + sg * (WALL_BACK + 1));
          return field.ground(bx, bz) + 0.15;
        };
        const face: { x: number; z: number; bot: number; top: number }[] = [];
        const inner: { x: number; z: number; bot: number; top: number }[] = [];
        const rear: { x: number; z: number; bot: number; top: number }[] = [];
        const cap: Row[] = [];
        // (a fill wall next to a deck starts where its parapet ends - one coping, no end face between the two)
        const deck0 = kind === WALL_FILL && i0 > 0 && w.st[i0 - 1] === ST_DECK;
        const deck1 =
          kind === WALL_FILL && i1 < w.al.n - 1 && w.st[i1 + 1] === ST_DECK;
        // (a wall whose wing runs on from its end stops on their shared sample: its metre past it stood up out of the
        // falling wing as a spike, start bridge 108 m)
        const toWing = (j: number) =>
          kind === WALL_CUT &&
          !wingRun &&
          j >= 0 &&
          j < w.al.n &&
          !!w.wallWing[side][j];
        // (where the wall runs on in another look, `styledRuns`: the two meet on their shared sample - each reaching a
        // metre past it overlapped them, one face standing out of the other, 1 897 m in-game)
        const split = (j: number) =>
          j >= 0 && j < w.al.n && w.wall[side][j] === kind;
        let s0 = deck0
          ? w.al.s[i0 - 1] + 1
          : toWing(i0 - 1) || split(i0 - 1)
            ? w.al.s[i0]
            : Math.max(0, w.al.s[i0] - 1);
        let s1 = deck1
          ? w.al.s[i1 + 1] - 1
          : toWing(i1 + 1) || split(i1 + 1)
            ? w.al.s[i1]
            : Math.min(w.al.length, w.al.s[i1] + 1);
        // (where a bore's wall meets the cut's at its tunnel's own headwall: both end on the portal line - the bore's
        // wall reaching out to their shared sample stood up past the headwall as a grey strip, its top sloping up to
        // the slab, Queens Blvd west portal)
        const runPast = kind === WALL_CUT && !!past[im];
        let onLine = false;
        if (kind === WALL_CUT) {
          const pastAt = (j: number) =>
            j >= 0 && j < w.al.n && pastHeadwall(net, w, j);
          const inside = (j: number) =>
            j >= 0 && j < w.al.n && w.st[j] === ST_TUNNEL && !pastAt(j);
          if (
            runPast
              ? inside(i0) && pastAt(i0 + 1)
              : pastAt(i0) && inside(i0 + 1)
          ) {
            s0 = portalCross(net, w, i0, i0 + 1) ?? s0;
            onLine = true;
          }
          if (
            runPast
              ? pastAt(i1) && inside(i1 + 1)
              : inside(i1) && pastAt(i1 + 1)
          ) {
            s1 = portalCross(net, w, i1, i1 + 1) ?? s1;
            onLine = true;
          }
        }
        // (at a joint the next way's wall runs on: line and top ease to where the two meet)
        const j0 = i0 === 0 ? jointStep(net, w, 0, side, kind) : undefined;
        const j1 =
          i1 === w.al.n - 1 ? jointStep(net, w, 1, side, kind) : undefined;
        const ease = (d: number) => {
          const u = Math.max(0, 1 - d / JOINT_EASE);
          return u * u * (3 - 2 * u);
        };
        for (const s of rowsBetween(w, s0, s1)) {
          const fr = frameAt(w, s);
          // (a joint end reaches a little past the node: the two ways' walls overlap there, no wedge where they kink)
          const ext =
            s === s1 && j1
              ? JOINT_OVERLAP
              : s === s0 && j0
                ? -JOINT_OVERLAP
                : 0;
          fr.x += fr.tx * ext;
          fr.z += fr.tz * ext;
          const e0 = j0 ? ease(s) : 0;
          const e1 = j1 ? ease(w.al.length - s) : 0;
          const jt = sg * ((j0?.dt ?? 0) * e0 + (j1?.dt ?? 0) * e1);
          const jTop = (j0?.dTop ?? 0) * e0 + (j1?.dTop ?? 0) * e1;
          const k = Math.min(
            w.al.n - 1,
            Math.round(s / (w.al.length / (w.al.n - 1))),
          );
          const E = net.surfaceAt(w, fr.i, fr.f, sg * foot);
          // (a cut wall out on the surveyed line past a verge, `wallOut`: the row moves out with it)
          const v = (kind === WALL_CUT ? sg * vergeAt(fr, side) : 0) + jt;
          const [x, z] = lat(fr, tWall + v);
          if (kind === WALL_CUT) {
            const kk = Math.min(i1, Math.max(i0, k));
            // (the top between this row's samples, within the run: a stepped-down end reads as a slope, not stairs)
            const ka = Math.min(i1, Math.max(i0, fr.i));
            const kb = Math.min(i1, ka + 1);
            const wt = w.wallTop[side];
            const tf = ka === fr.i && kb === fr.i + 1 ? fr.f : 0;
            // a tunnel wall stops just under the slab (the road on top is drawn over it, and where that road dips
            // below the slab's level the wall's top comes down under it, as the slab's does); elsewhere the coping
            // stands a little above the land it holds
            // (a lane wall in a tunnel is the hall's outer barrier: a low wall under a column row, `hallColumns`)
            const bk = w.wallLane[side][kk] ? LANE_WALL_W : WALL_BACK;
            let top =
              w.st[kk] === ST_TUNNEL && w.slab && !(onLine ? runPast : past[kk])
                ? w.wallLane[side][kk]
                  ? E + HALL_WALL_H
                  : Math.min(
                      underStreets(field, w, x, z, w.slab[kk] - 0.03),
                      underStreets(
                        field,
                        w,
                        ...lat(fr, tWall + v + sg * bk),
                        w.slab[kk] - 0.03,
                      ),
                    )
                : Math.max(
                    (onLine ? runPast : past[kk])
                      ? pastTop(kk)
                      : wt[ka] + (wt[kb] - wt[ka]) * tf,
                    E + 0.6,
                  ) +
                  0.12 +
                  jTop;
            // (a wing's open end: its last metre comes down to the land in front of it, the bank meeting the coping -
            // no end face with the bank's toe standing out in front of it)
            const tip =
              wingRun &&
              ((s === s1 &&
                i1 + 1 < w.al.n &&
                w.wall[side][i1 + 1] !== WALL_CUT) ||
                (s === s0 &&
                  !!w.wallWing[side][i0] &&
                  i0 > 0 &&
                  w.wall[side][i0 - 1] !== WALL_CUT));
            if (tip) {
              const [gx, gz] = lat(fr, tWall + v - sg * 0.3);
              const g = Math.max(E, field.ground(gx, gz));
              top = Math.min(top, g + 0.15);
            }
            // (between a fork's two streets: the wall's body reaches in under the upper one, its top never through it)
            if (net.forked.has(w))
              for (let o = 0; o <= WALL_BACK; o += WALL_BACK / 4)
                top = Math.max(
                  E,
                  underStreets(field, w, ...lat(fr, tWall + v + sg * o), top),
                );
            face.push({ x, z, bot: E - 0.3, top });
            // the back of the coping drops to the land it holds (a lane wall is a thin body in the gap)
            const back = w.wallLane[side][kk] ? LANE_WALL_W : WALL_BACK;
            const [rx, rz] = lat(fr, tWall + v + sg * back);
            rear.push({
              x: rx,
              z: rz,
              // (a lane wall's back reaches the floor of the bore beside it, which may lie lower: no gap under it)
              bot: w.wallLane[side][kk]
                ? Math.min(
                    E,
                    field.ground(rx + fr.tz * sg * 0.3, rz - fr.tx * sg * 0.3),
                  ) - 0.3
                : // (down to its road: buried where the land behind stands higher, closing the body where it falls -
                  // the end of a run, a lowered wall)
                  Math.min(
                    E,
                    field.ground(rx + fr.tz * sg * 0.8, rz - fr.tx * sg * 0.8),
                  ) - 0.4,
              top: wingRun
                ? top - WING_SINK
                : thin
                  ? Math.min(top - WING_SINK, meshHeight(field, rx, rz) - 0.2)
                  : top,
            });
            cap.push(rowOf(fr, top, sideShift(fr, side) + v));
          } else {
            // (under the map's Jersey for this stretch, `barrierRuns`: a low edge beam as on the deck beside it)
            const top =
              E +
              (net.edgeWallAt(w, k, side)
                ? EDGE_WALL_H
                : jerseyOnFill(net, w, side, k)
                  ? DECK_EDGE_H
                  : PARAPET_H) +
              jTop;
            const [ox, oz] = lat(fr, tWall + v + sg * 0.05);
            // (the DRAWN land at its foot, a little out and further down the bank: the face reaches it, no gap)
            let ground = Infinity;
            for (const o of [0.6, 1.5]) {
              const gx = ox + fr.tz * sg * o;
              const gz = oz - fr.tx * sg * o;
              ground = Math.min(
                ground,
                field.ground(gx, gz) - field.meshSink(gx, gz),
              );
            }
            face.push({ x, z, bot: Math.min(ground, E) - 0.4, top });
            const [ix, iz] = lat(fr, tWall + v - sg * FILL_W);
            inner.push({ x: ix, z: iz, bot: E - 0.1, top });
            cap.push(rowOf(fr, top, sideShift(fr, side) + v));
          }
        }
        const p = parts.at(face[0].x, face[0].z);
        const village = style.wall === 'stone' ? net.masonryOf(w) : undefined;
        const b = village
          ? p[village]
          : style.wall === 'stone'
            ? p.stone
            : p.conc;
        const color = village
          ? MASONRY[village].color
          : style.wall === 'stone'
            ? STONE
            : RETAIN;
        // (a `wallStyles` low wall's flat top: weathered like its face, no bright coping line - drive video 1:39)
        const capColor: RGB =
          kind === WALL_CUT && side === 1 && net.lowWallAt(w, im) !== undefined
            ? LOW_CAP
            : color;
        // on top of a cut wall holding open land: the railing / chain-link of that stretch (not on a lane wall, a
        // tunnel wall or a wall carrying another road's edge - but the stage road's chain-link runs on along the rim
        // over that, as on the tall wall past the Cypress Hills St arch, video 1:42, unless the map's road fence
        // already stands in front of it: one fence there, 1:56), a little behind the face
        const carriedFence = (k: number) =>
          w.stage &&
          style.fence === 'chainlink' &&
          !(
            side === 1 &&
            net.roadFences.some((r) => w.al.s[k] >= r.from && w.al.s[k] <= r.to)
          );
        if (kind === WALL_CUT && style.fence !== 'none') {
          let run: Row[] = [];
          const flush = () => {
            if (run.length >= 2) {
              const off = tWall + sg * 0.25;
              if (style.fence === 'railing')
                railing(p.metal, run, off, 0.02, 0);
              else chainLink(p, run, off, 0.14, FENCE_H);
            }
            run = [];
          };
          cap.forEach((r, k) => {
            const kk = Math.min(
              i1,
              Math.max(
                i0,
                i0 + Math.round((k / Math.max(1, cap.length - 1)) * (i1 - i0)),
              ),
            );
            const open =
              !w.wallLane[side][kk] &&
              !w.wallWing[side][kk] &&
              (!w.wallCarried[side][kk] || carriedFence(kk)) &&
              w.st[kk] !== ST_TUNNEL;
            if (open) run.push(r);
            else flush();
          });
          flush();
        }
        // (a concrete cut wall: cast panels with their joints, rain streaks from the coping, a damp foot - the released
        // map's weathered walls, in the retaining walls' grey; reversed: that face's winding runs the other way)
        if (kind === WALL_CUT && style.wall !== 'stone')
          weatheredFace(b, [...face].reverse(), RETAIN, WALL_RAIN);
        else if (village) {
          mossyFace(b, face, color);
          copingStones(
            p.aged,
            face,
            kind === WALL_CUT ? rear : inner,
            style.coping ?? WALL_COPING,
          );
        } else b.wall(face, color);
        if (inner.length) b.wall(inner, color);
        // (a cut wall's cap - not a wing's, nor a lane wall's - over a street or sidewalk behind it is that pavement)
        const ledge = kind === WALL_CUT && !w.wallLane[side][i0] && !wingRun;
        // (a street or its sidewalk just behind the cap, at the cap's level: the cap is that pavement)
        // (a street's asphalt behind it, not a sidewalk: the cap is that street's paving out to the coping)
        const street: boolean[] = [];
        const paved = cap.map((r, k) => {
          street[k] = false;
          if (!ledge) return false;
          const kk = Math.min(
            i1,
            Math.max(
              i0,
              i0 + Math.round((k / Math.max(1, cap.length - 1)) * (i1 - i0)),
            ),
          );
          const off = tWall + sg * WALL_BACK + sg * WALK_PROBE;
          const hit = field.top(r.x + r.tz * off, r.z - r.tx * off);
          // (at the cap's level only: a coping rising above the street behind it stays the wall's own stone, no pale
          // slab sloping up from the sidewalk - Myrtle Ave's NE corner)
          const level = !!hit && Math.abs(hit.h - r.y) < WALL_STREET_LEVEL;
          // (a city street's trench only: along the parkway's cut the top is a sidewalk, Queens Blvd 7 600 m)
          street[k] =
            !isLimited(w) && !!hit && hit.surface.startsWith('asphalt');
          if (w.wallCarried[side][kk])
            return level || !hit || hit.h > r.y - WALL_STREET_KERB;
          return level;
        });
        const carriedAt = (k: number) => paved[k];
        // (a street's roadway right behind the coping: the pavement stops at it - a ledge as wide as the land between,
        // never a slab over that street's lanes and edge line, Kew Gardens 6 950 m)
        // (and how far that roadway lies under the cap: a kerb's step)
        const capStep = cap.map(() => 0);
        const capBack = cap.map((r, k) => {
          if (!paved[k]) return tWall + sg * WALL_BACK;
          for (let o = WALL_COPING + 0.1; o < WALL_BACK; o += 0.1) {
            const off = tWall + sg * o;
            const hit = field.top(r.x + r.tz * off, r.z - r.tx * off);
            if (
              hit &&
              ROADWAY.has(hit.surface) &&
              Math.abs(hit.h - r.y) < 0.6
            ) {
              capStep[k] = r.y - hit.h;
              return tWall + sg * Math.max(WALL_COPING + 0.2, o);
            }
          }
          return tWall + sg * WALL_BACK;
        });
        // (beyond a short ledge the body's top lies under that street: no slab edge standing out of its lanes)
        const short = capBack.map(
          (t, k) => paved[k] && Math.abs(t - tWall) < WALL_BACK - 0.05,
        );
        rear.forEach((r, k) => {
          if (short[k]) r.top -= LEDGE_SINK;
        });
        if (rear.length) b.wall(rear, color);
        // coping / cap: a slab on top reaching back over the land behind
        const back =
          kind === WALL_CUT
            ? sg * (w.wallLane[side][i0] ? LANE_WALL_W : WALL_BACK)
            : -sg * FILL_W;
        if (wingRun && !thin) {
          // a wing: the stone coping along its face, the body behind it under the earth it holds (no wide slab on top
          // seen from the driver's seat, as on the abutment it steps down from)
          const tc = tWall + sg * WALL_COPING;
          b.strip(cap, [tWall - sg * 0.08, 0, 0], [tc, 0, 0], color, false);
          b.strip(cap, [tc, 0, 0], [tc, -WING_SINK, 0], color);
          b.strip(
            cap,
            [tc, -WING_SINK, 0],
            [tWall + back, -WING_SINK, 0],
            color,
            false,
          );
        } else if (kind === WALL_CUT && !w.wallLane[side][i0]) {
          // the coping in the wall's stone; behind it, over a wall carrying a street's edge or with one right behind, the sidewalk
          // (drive videos s06 0:55-0:59: a thin coping, the railing, then the pavement - no band of stone)
          const tc = tWall + sg * WALL_COPING;
          b.strip(cap, [tWall - sg * 0.08, 0, 0], [tc, 0, 0], color, false);
          // (a wall carrying a street's edge a few metres back: the cap reaches on to that edge - no strip of land
          // dug down between the coping and the street, nor a mound standing in it)
          const reach = cap.map((r, k) => {
            const kk = Math.min(
              i1,
              Math.max(
                i0,
                i0 + Math.round((k / Math.max(1, cap.length - 1)) * (i1 - i0)),
              ),
            );
            // (only where the cap is that pavement: no slab at the cap's height standing over a lower sidewalk, a
            // grey ramp up from it - Myrtle Ave's NE corner)
            if (!w.wallCarried[side][kk] || !paved[k]) return 0;
            for (let o = 0.5; o <= CAP_REACH; o += 0.5) {
              const off = tWall + back + sg * o;
              // (the city street space paves the land behind the wall: no cap over it, which stood as a grey slab
              // over the street, Kew Gardens 6 950 m)
              if (
                field.underDrawn(r.x + r.tz * off, r.z - r.tx * off) !==
                undefined
              )
                return 0;
              const hit = field.top(r.x + r.tz * off, r.z - r.tx * off);
              if (hit && hit.surface !== 'grass' && Math.abs(hit.h - r.y) < 0.6)
                return o;
            }
            return 0;
          });
          // (a street behind: its asphalt, Austin St 7 140 m - the concrete was a sidewalk standing where there is none)
          const paving = (run: Row[], a: SP, b: SP, asphalt: boolean): void => {
            if (asphalt) asphaltStrip(tiles, run, a, b);
            else p.conc.strip(run, a, b, WALK, false);
          };
          if (reach.some((o) => o > 0)) {
            const rows = cap.map((r, k) => ({
              ...r,
              hw: reach[k] + (reach[k] ? 0.3 : 0),
            }));
            let a = 0;
            for (let k = 1; k <= rows.length; k++) {
              if (k < rows.length && street[k] === street[a]) continue;
              paving(
                rows.slice(Math.max(0, a - 1), Math.min(rows.length, k + 1)),
                [tWall + back - sg * 0.05, 0, 0],
                [tWall + back - sg * 0.05, 0, sg],
                street[a],
              );
              a = k;
            }
          }
          let a = 0;
          for (let k = 1; k <= cap.length; k++) {
            if (k < cap.length && carriedAt(k) === carriedAt(a)) continue;
            // (the step between a paved stretch and the coping is the coping's: no pale slab sloping up to it)
            const run = carriedAt(a)
              ? cap.slice(a, k)
              : cap.slice(Math.max(0, a - 1), Math.min(cap.length, k + 1));
            if (run.length >= 2) {
              if (carriedAt(a)) {
                const hw = run.map((r, j) => ({
                  ...r,
                  hw: capBack[a + j] - tc,
                }));
                // (a street's asphalt out to the coping, `street`; a short ledge stays its own concrete strip)
                const asph = (j: number) => street[a + j] && !short[a + j];
                let c = 0;
                for (let q = 1; q <= hw.length; q++) {
                  if (q < hw.length && asph(q) === asph(c)) continue;
                  const sub = hw.slice(
                    Math.max(0, c - 1),
                    Math.min(hw.length, q + 1),
                  );
                  if (sub.length >= 2)
                    paving(sub, [tc, 0, 0], [tc, 0, 1], asph(c));
                  c = q;
                }
                // (the body's top beyond a short ledge: sunk under the street, with a step down at the ledge's edge)
                b.strip(
                  hw.map((r, j) => ({
                    ...r,
                    y: r.y - (short[a + j] ? LEDGE_SINK : 0),
                  })),
                  [tc, 0, 1],
                  [tWall + back, 0, 0],
                  capColor,
                  false,
                );
                b.strip(hw, [tc, 0, 1], [tc, -LEDGE_SINK, 1], capColor);
                // (a short ledge's street edge is a kerb, its stone top and face, on to the ledge's end - not only
                // where the survey's sidewalk kerb runs: Grenfell corner 6 955 m, past the crosswalk)
                let j0 = 0;
                for (let j = 1; j <= hw.length; j++) {
                  const kerbAt = (q: number) =>
                    short[a + q] && capStep[a + q] > LEDGE_KERB_STEP;
                  if (j < hw.length && kerbAt(j) === kerbAt(j0)) continue;
                  const seg = hw.slice(j0, j);
                  if (kerbAt(j0) && seg.length >= 2) {
                    const kt = tc - sg * LEDGE_KERB_W;
                    p.conc.strip(
                      seg,
                      [kt, 0.005, 1],
                      [tc, 0.005, 1],
                      LEDGE_KERB,
                      false,
                    );
                    p.conc.strip(
                      seg,
                      [tc, 0.005, 1],
                      [tc, -LEDGE_SINK, 1],
                      LEDGE_KERB,
                    );
                    p.conc.strip(
                      seg,
                      [tc, -LEDGE_SINK, 1],
                      [tc, 0.005, 1],
                      LEDGE_KERB,
                    );
                  }
                  j0 = j;
                }
              } else if (style.cap === 'lawn') {
                // (the cap behind the coping is mown lawn out to the land: the dip it covers reads as grass, not a
                // ramp of paving stones - a street's cut under the parkway, `wallStyles` cap)
                const tl = tWall + sg * (style.coping ?? WALL_COPING);
                b.strip(
                  run,
                  [tWall - sg * 0.08, 0, 0],
                  [tl, 0, 0],
                  capColor,
                  false,
                );
                if (style.coping === undefined)
                  lawnStrip(
                    tiles,
                    run.map((r) => ({ ...r, hw: Math.abs(tWall + back - tl) })),
                    [tl, 0, 0],
                    [tl, 0, sg],
                  );
                // (a village wall: the grass behind its top falls (or rises) to the drawn land at the cap's far edge -
                // no lawn shelf standing over the field)
                else lawnToLand(tiles, field, run, tl, tWall + back);
              } else
                b.strip(run, [tc, 0, 0], [tWall + back, 0, 0], capColor, false);
            }
            a = k;
          }
        } else
          b.strip(
            cap,
            [kind === WALL_FILL ? tWall : tWall - sg * 0.08, 0, 0],
            [tWall + back, 0, 0],
            capColor,
            false,
          );
        // end faces close the body (a wall is an object, not a skin)
        const other = kind === WALL_CUT ? rear : inner;
        for (const k of [0, face.length - 1]) {
          if ((k === 0 && deck0) || (k > 0 && deck1)) continue;
          const a = face[k];
          const o = other[k];
          const bot = Math.min(a.bot, o.bot);
          if (thin && style.coping !== undefined) {
            // (a village wall: its end is the thin top's depth of stone, then the grass's own fall to the land
            // (`lawnToLand`) - not a 3 m block sloping off the top)
            const span = Math.hypot(o.x - a.x, o.z - a.z) || 1;
            const c = Math.min(1, style.coping / span);
            const land = meshHeight(field, o.x, o.z) + 0.03;
            const pts = [{ x: a.x, z: a.z, bot, top: a.top }];
            for (let q = 0; q <= 4; q++) {
              const u = q / 4;
              const f = c + (1 - c) * u;
              pts.push({
                x: a.x + (o.x - a.x) * f,
                z: a.z + (o.z - a.z) * f,
                bot,
                top: a.top + (land - a.top) * u * u - (q ? 0.02 : 0),
              });
            }
            b.wall(pts, color);
            continue;
          }
          b.wall(
            [
              { x: a.x, z: a.z, bot, top: a.top },
              { x: o.x, z: o.z, bot, top: o.top },
            ],
            color,
          );
        }
      }
    }
  }
}

// --- decks + tunnels ---------------------------------------------------------------------------------------------------------

/**
 * A deck run's sides: how far the structure reaches past the street's feet (map `deckStyles` edges, lidar: a sidewalk
 * out to the parapet) and its outer edges, left / right of the way's line (m).
 */
function deckSides(
  net: Network,
  w: Way,
  i0: number,
  i1: number,
): { wideL: number; wideR: number; edgeL: number; edgeR: number } {
  const edges = net.deckEdges(w);
  // (not on a side joined to another deck of the structure: the slab between them is the deck there, `pairSlabs`)
  const joined = (side: 0 | 1) => {
    for (let i = i0; i <= i1; i++) if (net.innerDeckOf(w, i, side)) return true;
    return false;
  };
  const wideL = joined(0)
    ? 0
    : Math.max(0, (edges?.[0] ?? 0) - w.sec.footL - PARAPET_OUT);
  const wideR = joined(1)
    ? 0
    : Math.max(0, (edges?.[1] ?? 0) - w.sec.footR - PARAPET_OUT);
  return {
    wideL,
    wideR,
    edgeL: w.sec.footL + wideL + PARAPET_OUT,
    edgeR: w.sec.footR + wideR + PARAPET_OUT,
  };
}

function decks(net: Network, field: NetField, w: Way, parts: Parts): void {
  // (a bridge with its own survey is built whole from it, `surveyedBridges`)
  if (net.bridgeOf(w)) return;
  const L = w.al.length;
  // (a stone arch bridge, map `deckArches`: masonry down to the ground, the openings built by `stoneArch`)
  const arch = archSidesOf(net, field, w);
  for (const [i0, i1] of runsOf(w.st, ST_DECK)) {
    // (the structure to the deck's own ends where a road passes under that end, `deckSpan`)
    const span = deckSpan(net, field, w, i0, i1);
    if (!span) continue;
    const [s0, s1] = span;
    const ss = rowsBetween(w, s0, s1);
    const sMid = (s0 + s1) / 2;
    const mid = frameAt(w, sMid);
    const p = parts.at(mid.x, mid.z);
    // a bridge over a road whose own decks are stone (the 1930s parkway) was built with it: stone face, chain-link on
    // the parapets (drive videos: every street arch over the parkway)
    const overStone = net.crossings.some(
      (c) =>
        c.upper === w &&
        !c.overSlab &&
        c.lower.tpl.deck === 'stone' &&
        c.sU >= s0 - 2 &&
        c.sU <= s1 + 2,
    );
    // a one-off structure from the map data (`NetworkDef.decks`): its own parapet type, one span (no piers)
    const own = net.ownDeckAt(w, (s0 + s1) / 2);
    const jersey = own?.parapet === 'jersey';
    const masonry =
      !!arch ||
      (net.deckFacing(w, sMid) !== 'concrete' &&
        (net.deckStyle(w, mid.i) === 'stone' || overStone));
    // (a low parapet under a tall chain-link fence: the street bridges over the parkway)
    const fenced = overStone || !!arch;
    const stone = !jersey && masonry;
    // a painted plate-girder bridge (map `deckStyles`): steel fascia and girders, the abutments stay masonry (or the
    // map's `abutment`)
    const steel = net.deckFacing(w, sMid) === 'steel';
    // (a modern steel viaduct, map `deckStyles`: its own paint, concrete parapets on the girders, bents under it)
    const look = steel ? net.deckLook(w, sMid) : undefined;
    const paintCol: RGB = look?.paint ?? STEEL_PAINT;
    const concParapet = look?.parapet === 'concrete';
    const bents = look?.piers === 'bents';
    const stoneCol = (arch && archStone.get(w)) || STONE;
    const face = steel ? p.paint : stone ? p.stone : p.conc;
    const faceCol = steel ? paintCol : stone ? stoneCol : CONC;
    // (a stone bridge given a modern Jersey parapet keeps its masonry abutments: no pale concrete walls beside the
    // street under it, 2 764 / 3 568 m; a concrete abutment is weathered like the retaining walls, not near-white)
    const abutStone =
      (net.deckAbutment(w, sMid) ??
        (masonry || steel ? 'stone' : 'concrete')) === 'stone';
    const abut = abutStone ? p.stone : p.conc;
    const abutCol = abutStone ? stoneCol : RETAIN;
    const { wideL, wideR, edgeL, edgeR } = deckSides(net, w, i0, i1);
    // (one half per side: on a narrowed pavement each side's edge moves in by its own shift; hw = that shift, so the
    // halves meet on the centreline)
    const soffitL: Row[] = [];
    const soffitR: Row[] = [];
    // (steel: the slab's underside higher up, the girders below it reach the same depth - the clearance is unchanged)
    const slabUnder = steel ? STEEL_SLAB : DECK_DEPTH;
    const deckRows: Row[] = [];
    for (const s of ss) {
      const fr = frameAt(w, s);
      const y = net.surfaceAt(w, fr.i, fr.f, 0) - slabUnder;
      const dL = sideShift(fr, 0);
      const dR = sideShift(fr, 1);
      soffitL.push(rowOf(fr, y, dL, -dL));
      soffitR.push(rowOf(fr, y, dR, dR));
      deckRows.push(rowOf(fr, y + slabUnder));
    }
    const under = steel ? p.paint : p.conc;
    const underCol = steel ? GIRDER : SOFFIT;
    if (!arch) {
      under.strip(soffitR, [-edgeR, 0, 0], [0, 0, -1], underCol, false);
      under.strip(soffitL, [0, 0, 1], [edgeL, 0, 0], underCol, false);
    }
    if (steel) {
      // longitudinal girders under the slab (drive video: dark steel stringers across the parkway), web + bottom flange
      const n = Math.max(2, Math.round((edgeL + edgeR) / STEEL_GIRDER_GAP));
      // (the inner girders wear the fascia's paint, seen in the deck's shade)
      const inCol: RGB = look?.paint
        ? [
            paintCol[0] * GIRDER_SHADE,
            paintCol[1] * GIRDER_SHADE,
            paintCol[2] * GIRDER_SHADE,
          ]
        : GIRDER;
      const at = (k: number) => -edgeR + 0.35 + ((edgeL + edgeR - 0.7) * k) / n;
      for (let k = 0; k <= n; k++) {
        const t = at(k);
        p.paint.strip(
          deckRows,
          [t, -STEEL_SLAB, 0],
          [t, -DECK_DEPTH, 0],
          inCol,
        );
        p.paint.strip(
          deckRows,
          [t - 0.18, -DECK_DEPTH, 0],
          [t + 0.18, -DECK_DEPTH, 0],
          inCol,
          false,
        );
      }
      // cross frames between the girders: a chord under the slab, one over the bottom flanges, two diagonals per bay
      if (bents)
        for (let s = s0 + FRAME_EVERY / 2; s < s1; s += FRAME_EVERY) {
          const fr = frameAt(w, s);
          const y = net.surfaceAt(w, fr.i, fr.f, 0);
          const hi = y - STEEL_SLAB - 0.08;
          const lo = y - DECK_DEPTH + 0.08;
          const pt = (t: number, h: number): [number, number, number] => {
            const [x, z] = lat(fr, t);
            return [x, h, z];
          };
          const bar = (t0: number, h0: number, t1: number, h1: number) =>
            p.paint.grid(
              [
                [pt(t0, h0), pt(t1, h1)],
                [pt(t0, h0 + FRAME_BAR), pt(t1, h1 + FRAME_BAR)],
              ],
              FRAME_STEEL,
            );
          bar(at(0), lo, at(n), lo);
          bar(at(0), hi - FRAME_BAR, at(n), hi - FRAME_BAR);
          for (let k = 0; k < n; k++) {
            bar(at(k), lo, at(k + 1), hi - FRAME_BAR);
            bar(at(k), hi - FRAME_BAR, at(k + 1), lo);
          }
        }
    }
    // fascia + parapet per side: the fascia (the slab's side) over the whole deck, the parapet on it open where another
    // road runs alongside at the deck's level (a ramp merging) - an open parapet never opens the side; neither on the
    // median side of twin decks (one structure, `medianDecks`)
    for (const side of [0, 1] as const) {
      const sg = side === 0 ? 1 : -1;
      const foot = side === 0 ? w.sec.footL : w.sec.footR;
      const edge = side === 0 ? edgeL : edgeR;
      // the parapet's inner face (past the deck's own sidewalk where the structure is wider than the street)
      const inner = foot + (side === 0 ? wideL : wideR);
      // the map's Jersey barrier for this stretch on the outer side (`wallStyles` barrier): a modern deck edge, the
      // precast barrier standing on the deck (barrierRuns) and a low concrete edge beam behind it, the fascia below
      // in the deck's own face (a stone arch keeps its stone)
      const jersey =
        side === 1 && net.outerBarrier(w, (i0 + i1) >> 1) === 'jersey';
      const sFace = jersey || concParapet ? p.conc : face;
      const sCol = jersey || concParapet ? CONC : faceCol;
      // (a street bridge over the parkway: a low parapet under a tall chain-link fence - drive video 1:39)
      const capH = jersey ? DECK_EDGE_H : fenced ? FENCED_PARAPET_H : PARAPET_H;
      // (an arch bridge's side: `arch` holds its openings along the way)
      const openings = arch?.[side];
      // (the slab's edge a band standing out of it, a line along the bridge: concrete, on a stone arch its coping)
      const band = steel && !concParapet ? p.paint : p.conc;
      const bandCol = steel && !concParapet ? paintCol : CONC;
      for (const [r0, r1] of parapetRuns(
        net,
        field,
        w,
        side,
        i0,
        i1,
        false,
        true,
      )
        .map(([a, b]) => [Math.max(a, s0), Math.min(b, s1)])
        .filter(([a, b]) => b - a >= 2)) {
        const fa: { x: number; z: number; bot: number; top: number }[] = [];
        const ba: typeof fa = [];
        const rows: Row[] = [];
        for (const s of rowsBetween(w, r0, r1)) {
          const fr = frameAt(w, s);
          const y = net.surfaceAt(w, fr.i, fr.f, 0);
          const h = net.surfaceAt(w, fr.i, fr.f, sg * foot);
          const [x, z] = lat(fr, sg * edge);
          const [bx, bz] = lat(fr, sg * (edge + SLAB_BAND_OUT));
          fa.push({ x, z, bot: y - DECK_DEPTH, top: h - SLAB_BAND });
          ba.push({ x: bx, z: bz, bot: h - SLAB_BAND, top: h });
          rows.push(rowOf(fr, h, sideShift(fr, side)));
        }
        if (openings?.length) {
          // masonry from the deck's level down to the ground between the openings (walled fill)
          let from = r0;
          const solid: [number, number][] = [];
          for (const [a, b] of openings) {
            if (a > from) solid.push([from, Math.min(a, r1)]);
            from = Math.max(from, b);
          }
          if (from < r1) solid.push([from, r1]);
          for (const [a, b] of solid) {
            if (b - a < 0.05) continue;
            face.wall(
              rowsBetween(w, a, b).map((q) => {
                const fr = frameAt(w, q);
                const [x, z] = lat(fr, sg * edge);
                const [ox, oz] = lat(fr, sg * (edge + ARCH_GROUND_OUT));
                return {
                  x,
                  z,
                  bot: Math.min(field.ground(x, z), field.ground(ox, oz)) - 0.5,
                  top: net.surfaceAt(w, fr.i, fr.f, sg * foot),
                };
              }),
              faceCol,
            );
          }
          continue;
        }
        face.wall(fa, stone || steel ? faceCol : DECK_FACE);
        // (a plate girder's face: bottom flange and web stiffeners - drive video 3:34-3:36)
        if (steel && rows.length >= 2) {
          const bottom = rows.map((r, k) => ({ ...r, y: fa[k].bot }));
          p.paint.strip(
            bottom,
            [sg * edge, 0, 0],
            [sg * (edge + GIRDER_FLANGE), 0, 0],
            paintCol,
            false,
          );
          p.paint.strip(
            bottom,
            [sg * (edge + GIRDER_FLANGE), 0, 0],
            [sg * (edge + GIRDER_FLANGE), GIRDER_FLANGE_T, 0],
            paintCol,
          );
          let next = rows[0].d + GIRDER_STIFFENER / 2;
          for (let k = 0; k < rows.length; k++) {
            const r = rows[k];
            if (r.d < next) continue;
            next = r.d + GIRDER_STIFFENER;
            const [x, z] = [
              r.x + r.tz * sg * (edge + 0.06),
              r.z - r.tx * sg * (edge + 0.06),
            ];
            p.paint.box(
              x,
              z,
              r.tx,
              r.tz,
              0.03,
              0.06,
              fa[k].bot,
              fa[k].top,
              paintCol,
            );
          }
        }
        band.wall(ba, bandCol);
        // (past the street's cut, under a junction: no parapet, the deck's top out to its edge - the junction's paving
        // may stop short of it)
        for (const piece of [
          rows.filter((r) => r.d < w.cut0),
          rows.filter((r) => r.d > L - w.cut1),
        ])
          if (piece.length >= 2) {
            // (out only as far as it covers a drop - the road beneath, its cut: over the earth behind an abutment at
            // the deck's level the ground carries on, no pale wedge of slab beside the wall - Myrtle Ave's NE corner)
            const reach = piece.map((r) => {
              let t = foot;
              for (
                let u = foot + DECK_TOP_STEP;
                u <= edge + 1e-6;
                u += DECK_TOP_STEP
              ) {
                const l = sg * u;
                if (
                  field.ground(r.x + r.tz * l, r.z - r.tx * l) >
                  r.y - DECK_TOP_DROP
                )
                  break;
                t = u;
              }
              return t > edge - DECK_TOP_STEP ? edge : t;
            });
            const grid = piece.map((r, k): [number, number, number][] =>
              [foot, reach[k]].map((t): [number, number, number] => [
                r.x + r.tz * sg * t,
                r.y - 0.02,
                r.z - r.tx * sg * t,
              ]),
            );
            if (reach.some((t) => t > foot + 0.1)) p.conc.grid(grid, CONC);
          }
        for (const dy of [-SLAB_BAND, 0])
          band.strip(
            rows,
            [sg * edge, dy, 0],
            [sg * (edge + SLAB_BAND_OUT), dy, 0],
            bandCol,
            false,
          );
      }
      // (a Jersey edge: where no precast barrier stands on the deck - a run cut short - the barrier is cast on it)
      const precast = jersey ? barrierRuns(net, field, w, 1) : [];
      for (const [r0, r1] of deckParapetRuns(
        net,
        field,
        w,
        side,
        i0,
        i1,
        s0,
        s1,
      )) {
        const fa: { x: number; z: number; bot: number; top: number }[] = [];
        const pa: typeof fa = [];
        const cap: Row[] = [];
        const walk: Row[] = [];
        if (jersey)
          for (const [g0, g1] of gapsOf(r0, r1, precast))
            if (g1 - g0 >= 2) jerseyParapet(net, w, p, side, g0, g1);
        for (const s of rowsBetween(w, r0, r1)) {
          const fr = frameAt(w, s);
          const h = net.surfaceAt(w, fr.i, fr.f, sg * foot);
          const [x, z] = lat(fr, sg * edge);
          const [ix, iz] = lat(fr, sg * (inner + PARAPET_IN));
          fa.push({ x, z, bot: h - 0.05, top: h + capH });
          pa.push({ x: ix, z: iz, bot: h - 0.05, top: h + capH });
          cap.push(rowOf(fr, h + capH, sideShift(fr, side)));
          walk.push(rowOf(fr, h, sideShift(fr, side)));
        }
        sFace.wall(fa, sCol);
        sFace.wall(pa, sCol);
        // end faces close the parapet body (no look into it past its end, where a fill wall carries on)
        if (fa.length >= 2)
          for (const k of [0, fa.length - 1])
            sFace.wall(
              [
                { x: fa[k].x, z: fa[k].z, bot: pa[k].bot, top: fa[k].top },
                { x: pa[k].x, z: pa[k].z, bot: pa[k].bot, top: pa[k].top },
              ],
              sCol,
            );
        sFace.strip(
          cap,
          [sg * (inner + PARAPET_IN), 0, 0],
          [sg * edge, 0, 0],
          sCol,
          false,
        );
        if (inner > foot + 0.05) {
          const far = inner + PARAPET_IN;
          // (under a junction's pavement the deck's walk is the part the street's own paving and sidewalk leave
          // free, over a drop only: the junction's asphalt reaches past the section's foot at a turned end, and over
          // the earth behind an abutment the ground carries on - no grey slab on the lane or the bank, Myrtle Ave's
          // NE corner)
          const under = (r: Row) => r.d < w.cut0 || r.d > L - w.cut1;
          const open = walk.filter((r) => !under(r));
          if (open.length >= 2)
            p.conc.strip(
              open,
              [sg * foot, 0, 0],
              [sg * far, 0, 0],
              CONC,
              false,
            );
          for (const piece of [
            walk.filter((r) => r.d < w.cut0),
            walk.filter((r) => r.d > L - w.cut1),
          ]) {
            if (piece.length < 2) continue;
            const ends = piece.map((r): [number, number] => {
              const at = (t: number) => {
                const l = sg * t;
                return [r.x + r.tz * l, r.z - r.tx * l] as const;
              };
              let t = foot;
              // (past the paving: no asphalt, no sidewalk of the street's)
              for (; t < far; t += DECK_TOP_STEP) {
                const top = field.top(...at(t));
                if (!top || top.h < r.y - 1.5 || top.surface === 'grass') break;
                if (!/^(asphalt|tarmac|paint|concrete)/.test(top.surface))
                  break;
              }
              let u = t;
              for (; u + DECK_TOP_STEP <= far; u += DECK_TOP_STEP)
                if (
                  field.ground(...at(u + DECK_TOP_STEP)) >
                  r.y - DECK_TOP_DROP
                )
                  break;
              return [Math.min(t, far), u > t ? u : t];
            });
            const grid = piece.map((r, k): [number, number, number][] =>
              ends[k].map((t): [number, number, number] => [
                r.x + r.tz * sg * t,
                r.y,
                r.z - r.tx * sg * t,
              ]),
            );
            if (ends.some(([a, b]) => b > a + 0.1)) p.conc.grid(grid, CONC);
          }
        }
        // coping: the cap standing out over the parapet's outer face, its lip face below
        if (!jersey && cap.length >= 2) {
          sFace.strip(
            cap,
            [sg * edge, 0, 0],
            [sg * (edge + COPING_OUT), 0, 0],
            sCol,
            false,
          );
          sFace.strip(
            cap,
            [sg * (edge + COPING_OUT), -COPING_H, 0],
            [sg * (edge + COPING_OUT), 0, 0],
            sCol,
          );
          sFace.strip(
            cap,
            [sg * edge, -COPING_H, 0],
            [sg * (edge + COPING_OUT), -COPING_H, 0],
            sCol,
            false,
          );
        }
        // (a map's pipe railing on the girder's parapet in place of the chain-link: Myrtle Ave, drive video 3:34)
        // (on the painted steel's weathered material: dull galvanising, grime and rust bleed)
        if (!jersey && cap.length >= 2 && net.deckRailing(w) === 'pipe')
          pipeRail(
            p.paint,
            cap,
            sg * (inner + (PARAPET_IN + edge - inner) / 2),
            sg,
          );
        else if (fenced && !jersey && cap.length >= 2)
          chainLink(
            p,
            cap,
            sg * (inner + (PARAPET_IN + edge - inner) / 2),
            0,
            PARAPET_FENCE_H,
          );
      }
    }
    // abutments: the deck ends sit on a wall down to the ground
    for (const [s, atRunEnd] of [
      [s0, i0 > 0],
      [s1, i1 < w.al.n - 1],
    ] as const) {
      const fr = frameAt(w, s);
      const y = net.surfaceAt(w, fr.i, fr.f, 0);
      // (a girder deck's end: the end cross girder closes the girders' depth under the slab, at every end of the run)
      if (steel) {
        const ends: { x: number; z: number; bot: number; top: number }[] = [];
        for (const t of [-edgeR, edgeL]) {
          const [x, z] = lat(fr, t);
          ends.push({ x, z, bot: y - DECK_DEPTH, top: y - STEEL_SLAB });
        }
        p.paint.wall(ends, GIRDER);
      }
      if (!atRunEnd) continue;
      const pts: { x: number; z: number; bot: number; top: number }[] = [];
      const soffit = y - DECK_DEPTH + 0.02;
      for (
        let t = -edgeR;
        t <= edgeL + 0.01;
        t += Math.max(0.5, (edgeL + edgeR) / 8)
      ) {
        const [x, z] = lat(fr, t);
        // over a road passing under the deck end the abutment stops at the soffit (the span continues)
        const under = field.top(x, z, soffit - 0.5);
        const onRoad = under !== undefined;
        pts.push({
          x,
          z,
          bot: onRoad ? soffit - 0.3 : field.ground(x, z) - 0.5,
          top: soffit,
        });
      }
      abut.wall(pts, abutCol);
    }
    // a pier wall in the median of each divided road beneath (both carriageways' crossings), else piers under long
    // decks, clear of the roads beneath
    const clear = !!arch || net.deckClearSpan(w);
    // (a viaduct stands on its bents alone, no wall in a median under it)
    const piers =
      clear || bents
        ? 0
        : medianPiers(net, field, w, s0, s1, edgeL, edgeR, p, abutStone);
    const len = s1 - s0;
    if (len > 28 && !own && !piers && !clear) {
      const n = Math.round(len / 24);
      for (let k = 1; k < n; k++) {
        const s = s0 + (len * k) / n;
        const fr = frameAt(w, s);
        const y = net.surfaceAt(w, fr.i, fr.f, 0);
        const g = field.ground(fr.x, fr.z);
        if (y - DECK_DEPTH - g < 1.5) continue;
        // twin carriageway decks (one structure): one pier wall across both, built with the stage road's deck
        const twin = net.medianDeckOf(w, fr.i);
        if (twin && !w.stage) continue;
        let hn = Math.min(2.5, (edgeL + edgeR) * 0.3);
        let top = y - DECK_DEPTH;
        let pf = { x: fr.x, z: fr.z, tx: fr.tx, tz: fr.tz };
        const other = twin ? net.twinAt(s) : undefined;
        if (other) {
          const ft = frameAt(other.w, other.w.al.s[other.i]);
          const ox = ft.x - fr.x;
          const oz = ft.z - fr.z;
          // (along the stage road's cross axis, from its centre to the other's)
          const v = ox * fr.tz - oz * fr.tx;
          hn += Math.abs(v) / 2;
          pf = { ...pf, x: fr.x + (fr.tz * v) / 2, z: fr.z - (fr.tx * v) / 2 };
          top = Math.min(top, net.surfaceAt(ft.w, ft.i, ft.f, 0) - DECK_DEPTH);
        }
        if (!pierClear(field, w, pf, hn, top)) continue;
        // (its foot: the lowest drawn land around its footprint, a cell past each corner - on a bank the downhill end
        // would hang over the 1 m terrain cells)
        let foot = g;
        for (let k = 0; k <= 4; k++)
          for (const a of [-1.2, 0, 1.2]) {
            const v = -hn - 1 + ((2 * hn + 2) * k) / 4;
            const fx = pf.x + pf.tz * v + pf.tx * a;
            const fz = pf.z - pf.tx * v + pf.tz * a;
            foot = Math.min(
              foot,
              field.ground(fx, fz) - field.meshSink(fx, fz),
            );
          }
        if (bents) {
          // (the cap beam out under the outer girders where no road runs under its ends)
          const full = (edgeL + edgeR) / 2 - 0.5;
          const cap =
            full > hn + 0.4 && pierClear(field, w, pf, full, top - BENT_CAP_H)
              ? full
              : hn + 0.3;
          bent(p, pf, hn, cap, foot - 0.3, top);
        } else
          p.conc.box(pf.x, pf.z, pf.tx, pf.tz, 0.7, hn, foot - 0.3, top, CONC);
      }
    }
  }
}

/**
 * A viaduct's bent (`deckStyles` piers 'bents'; drive video westbound 0:05-0:17, the Kew Gardens interchange): round
 * columns under a cap beam across the deck, the beam's underside stepped in towards the columns. Two columns at the
 * ends of the pier's footprint (half length `hn` across the deck), one under a narrow ramp (a hammerhead).
 */
const BENT_COLUMN_R = 0.7;
const BENT_SIDES = 12;
const BENT_CAP_H = 1.1;
const BENT_CAP_HALF = 0.7;
/** New concrete, a shade under the parapets' (nothing on a structure is near white). */
const BENT_CONC: RGB = [0.72, 0.71, 0.68];
function bent(
  p: ReturnType<Parts['at']>,
  pf: { x: number; z: number; tx: number; tz: number },
  hn: number,
  cap: number,
  foot: number,
  top: number,
): void {
  const two = hn >= 2 * BENT_COLUMN_R + 0.1;
  const at = two ? [-(hn - BENT_COLUMN_R), hn - BENT_COLUMN_R] : [0];
  const mid = top - BENT_CAP_H / 2;
  const haunch = Math.min(cap, (two ? hn : BENT_COLUMN_R) + 0.45);
  p.conc.box(pf.x, pf.z, pf.tx, pf.tz, BENT_CAP_HALF, cap, mid, top, BENT_CONC);
  p.conc.box(
    pf.x,
    pf.z,
    pf.tx,
    pf.tz,
    BENT_CAP_HALF,
    haunch,
    top - BENT_CAP_H,
    mid,
    BENT_CONC,
  );
  for (const v of at) {
    const cx = pf.x + pf.tz * v;
    const cz = pf.z - pf.tx * v;
    p.conc.wall(
      Array.from({ length: BENT_SIDES + 1 }, (_, k) => {
        const a = (k / BENT_SIDES) * Math.PI * 2;
        return {
          x: cx + Math.cos(a) * BENT_COLUMN_R,
          z: cz + Math.sin(a) * BENT_COLUMN_R,
          bot: foot,
          top: top - BENT_CAP_H,
        };
      }),
      BENT_CONC,
    );
  }
}

/**
 * The parkway's median under a deck holds a pier wall from this wide to MEDIAN_PIER_MAX (m between feet; a barrier
 * median too - Myrtle Ave's median support, drive video 3:33-3:35).
 */
const MEDIAN_PIER_MIN = 0.8;
/** ... between the carriageways of another divided road from this wide. */
const MEDIAN_PIER_WIDE = 1.6;
const MEDIAN_PIER_MAX = 16;
/** A median pier wall's half thickness (m), at most half the median. */
const MEDIAN_PIER_HW = 0.45;

/**
 * Pier walls in the medians of the divided roads under way `w`'s deck [s0, s1]: one wall per median, along the road
 * beneath, from deck edge to deck edge (twin carriageway decks: across both, built with the stage road's), its top at
 * the soffit. Returns how many it built.
 */
function medianPiers(
  net: Network,
  field: NetField,
  w: Way,
  s0: number,
  s1: number,
  edgeL: number,
  edgeR: number,
  p: ReturnType<Parts['at']>,
  stone = false,
): number {
  const cs = net.crossings.filter(
    (c) => c.upper === w && !c.overSlab && c.sU >= s0 && c.sU <= s1,
  );
  // (the two carriageways of one road: one name - the parkway's by its corridor - no ramp, opposite directions; the
  // nearest such pair with room for it only: not a wall in every gore between the ramps of an interchange beneath)
  const parkwayName = net.ways.find((u) => u.corr && u.name)?.name;
  const road = (u: Way) =>
    u.kind.endsWith('_link')
      ? undefined
      : u.stage || u.corr || (u.name && u.name === parkwayName)
        ? 'parkway'
        : u.name || undefined;
  const picks: [number, number, number][] = [];
  for (let a = 0; a < cs.length; a++)
    for (let b = a + 1; b < cs.length; b++) {
      const u1 = cs[a].lower;
      const u2 = cs[b].lower;
      if (u1 === u2 || road(u1) === undefined || road(u1) !== road(u2))
        continue;
      const f1 = frameAt(u1, cs[a].sL);
      const f2 = frameAt(u2, cs[b].sL);
      const dot = f1.tx * f2.tx + f1.tz * f2.tz;
      if (u1.oneway && u2.oneway ? dot > -0.9 : Math.abs(dot) < 0.9) continue;
      const pr = (f2.x - f1.x) * f1.tz - (f2.z - f1.z) * f1.tx;
      const q = (f1.x - f2.x) * f2.tz - (f1.z - f2.z) * f2.tx;
      const d = Math.abs(pr);
      const gap =
        d -
        (pr >= 0 ? u1.sec.footL : u1.sec.footR) -
        (q >= 0 ? u2.sec.footL : u2.sec.footR);
      const min = road(u1) === 'parkway' ? MEDIAN_PIER_MIN : MEDIAN_PIER_WIDE;
      if (gap < min || gap > MEDIAN_PIER_MAX) continue;
      picks.push([a, b, d]);
    }
  let built = 0;
  // (the nearest pair that holds one)
  for (const [a, b] of picks.sort((u, v) => u[2] - v[2])) {
    {
      const c1 = cs[a];
      const c2 = cs[b];
      const f1 = frameAt(c1.lower, c1.sL);
      const f2 = frameAt(c2.lower, c2.sL);
      const dx = f2.x - f1.x;
      const dz = f2.z - f1.z;
      const perp = dx * f1.tz - dz * f1.tx;
      const ft1 = perp >= 0 ? c1.lower.sec.footL : c1.lower.sec.footR;
      const q = (dx * f2.tz - dz * f2.tx) * -1;
      const ft2 = q >= 0 ? c2.lower.sec.footL : c2.lower.sec.footR;
      const gap = Math.abs(perp) - ft1 - ft2;
      // (a barrier median only between the parkway's two carriageways)
      const parkway = road(c1.lower) === 'parkway';
      if (gap < (parkway ? MEDIAN_PIER_MIN : MEDIAN_PIER_WIDE)) continue;
      if (gap > MEDIAN_PIER_MAX) continue;
      // the median's middle on the upper way's centreline
      const k = (ft1 + gap / 2) / Math.abs(perp);
      const sm = c1.sU + (c2.sU - c1.sU) * k;
      const fr = frameAt(w, sm);
      if (net.medianDeckOf(w, fr.i) && !w.stage) continue;
      // (the deck's footprint across its own axis; twin decks: out to the other carriageway's outer edge)
      let lo = -edgeR;
      let hi = edgeL;
      let soffit = net.surfaceAt(w, fr.i, fr.f, 0) - DECK_DEPTH;
      const twin = net.medianDeckOf(w, fr.i) ? net.twinAt(sm) : undefined;
      if (twin) {
        const ft = frameAt(twin.w, twin.w.al.s[twin.i]);
        const v = (ft.x - fr.x) * fr.tz - (ft.z - fr.z) * fr.tx;
        const half = Math.max(ft.w.sec.footL, ft.w.sec.footR) + PARAPET_OUT;
        lo = Math.min(lo, v - half);
        hi = Math.max(hi, v + half);
        soffit = Math.min(
          soffit,
          net.surfaceAt(ft.w, ft.i, ft.f, 0) - DECK_DEPTH,
        );
      }
      // (along the road beneath: its tangent crosses the upper way's axis at sin)
      const tx = f1.tx;
      const tz = f1.tz;
      const across = tx * fr.tz - tz * fr.tx;
      if (Math.abs(across) < 0.2) continue;
      const u0 = (lo + 0.6) / across;
      const u1 = (hi - 0.6) / across;
      const um = (u0 + u1) / 2;
      const hl = Math.abs(u1 - u0) / 2;
      const cx = fr.x + tx * um;
      const cz = fr.z + tz * um;
      const hw = Math.min(MEDIAN_PIER_HW, gap / 2);
      // (its foot: the lowest land along it; never across another road's pavement)
      let foot = Infinity;
      let clear = true;
      for (let j = 0; j <= 8; j++) {
        const u = -hl + (2 * hl * j) / 8;
        for (const n of [-hw, hw]) {
          const x = cx + tx * u + tz * n;
          const z = cz + tz * u - tx * n;
          const g = field.ground(x, z);
          foot = Math.min(foot, g - field.meshSink(x, z));
          if (
            field.pavedByOther(x, z, (g + soffit) / 2, w, 0.3, (soffit - g) / 2)
          )
            clear = false;
        }
      }
      if (!clear || soffit - foot < 1.5) continue;
      // (in the abutments' masonry under a stone or plate-girder bridge)
      if (stone) p.stone.box(cx, cz, tx, tz, hl, hw, foot - 0.3, soffit, STONE);
      else p.conc.box(cx, cz, tx, tz, hl, hw, foot - 0.3, soffit, CONC);
      built++;
      break;
    }
  }
  return built;
}

/**
 * A deck's Jersey parapet (`NetworkDef.decks` `parapet: 'jersey'`): the roadside barrier carried over the deck, cast on
 * its edge - the Jersey face towards the road from the parapet's inner face, a flat top out to the fascia line, the
 * fascia (concrete, down to the soffit) below the outer face. Profile: section m beyond the foot, height over the deck.
 */
const JERSEY_PARAPET: [number, number][] = [
  [PARAPET_IN, -0.05],
  [PARAPET_IN, 0],
  [PARAPET_IN + 0.1, 0.08],
  [PARAPET_IN + 0.2, 0.33],
  [PARAPET_IN + 0.225, JERSEY_H],
  [PARAPET_OUT, JERSEY_H],
];

/** The parts of [a, b] outside every run of `runs`. */
function gapsOf(
  a: number,
  b: number,
  runs: [number, number][],
): [number, number][] {
  const out: [number, number][] = [];
  let at = a;
  for (const [r0, r1] of [...runs].sort((u, v) => u[0] - v[0])) {
    if (r1 <= at || r0 >= b) continue;
    if (r0 > at) out.push([at, r0]);
    at = Math.max(at, r1);
  }
  if (b > at) out.push([at, b]);
  return out;
}

function jerseyParapet(
  net: Network,
  w: Way,
  p: ReturnType<Parts['at']>,
  side: 0 | 1,
  r0: number,
  r1: number,
): void {
  const sg = side === 0 ? 1 : -1;
  const foot = side === 0 ? w.sec.footL : w.sec.footR;
  const edge = foot + PARAPET_OUT;
  const rows: Row[] = [];
  const fa: { x: number; z: number; bot: number; top: number }[] = [];
  for (const s of rowsBetween(w, r0, r1)) {
    const fr = frameAt(w, s);
    const h = net.surfaceAt(w, fr.i, fr.f, sg * foot);
    rows.push(rowOf(fr, h, sideShift(fr, side)));
    const [x, z] = lat(fr, sg * edge);
    fa.push({ x, z, bot: h + DECK_EDGE_H, top: h + JERSEY_H });
  }
  if (rows.length < 2) return;
  p.conc.wall(fa, CONC);
  // (one-sided material: the profile runs towards + lateral, as the barriers' JERSEY does)
  const prof = JERSEY_PARAPET.map(([o, y]) => [sg * (foot + o), y] as const);
  if (sg < 0) prof.reverse();
  // (one parapet run: one age, by its start)
  const n = Math.round(r0 / JERSEY_SEG);
  const weathered = net.weatheredAt(w, sampleAt(w.al, r0));
  for (let k = 0; k + 1 < prof.length; k++)
    p.jersey.strip(
      rows,
      [prof[k][0], prof[k][1], 0],
      [prof[k + 1][0], prof[k + 1][1], 0],
      jerseyColor(w, side, n, Math.min(prof[k][1], prof[k + 1][1]), weathered),
      true,
      true,
    );
  // end faces close the parapet body, seen from either side
  for (const r of [rows[0], rows[rows.length - 1]]) {
    const pts = JERSEY_PARAPET.slice(1).map(([o, y]) => {
      const l = sg * (foot + o);
      return {
        x: r.x + r.tz * l,
        z: r.z - r.tx * l,
        bot: r.y - 0.05,
        top: r.y + y,
      };
    });
    const col = jerseyColor(w, side, n, 1, weathered);
    p.jersey.wall(pts, col);
    p.jersey.wall([...pts].reverse(), col);
  }
}

/** A decked median is at most this wide between the two carriageways' parapets (m). */
const MEDIAN_DECK_MAX = 12;

/**
 * One structure under both carriageways (`NetworkDef.decks` `median`): the slab between the stage road's deck and the
 * other carriageway's, from parapet to parapet (top, soffit, faces at its ends), over the road beneath.
 */
function medianDecks(net: Network, w: Way, parts: Parts): void {
  const stage = net.stage;
  if (!w.corr || !net.medianDecks.length) return;
  const step = stage.al.length / Math.max(1, stage.al.n - 1);
  // (top from each deck's foot - no parapet on the median side, `parapetRuns` - the soffit from its fascia line)
  type Edge = { x: number; z: number; y: number; tx: number; tz: number };
  let run: [Edge, Edge][] = [];
  // (where the corridor way's median paving covers the slab, `Network.medianGores`: no concrete top there)
  let paved: boolean[] = [];
  const flush = () => {
    if (run.length >= 2) {
      const p = parts.at(run[0][0].x, run[0][0].z);
      // (top and soffit, each wound both ways: the run's direction along the corridor decides which one faces out)
      for (const dy of [0, -DECK_DEPTH]) {
        const pieces: [Edge, Edge][][] = [];
        if (dy === 0) {
          let cur: [Edge, Edge][] = [];
          run.forEach((r, k) => {
            if (paved[k]) {
              if (cur.length >= 2) pieces.push(cur);
              cur = [];
            } else cur.push(r);
          });
          if (cur.length >= 2) pieces.push(cur);
        } else pieces.push(run);
        for (const piece of pieces) {
          const rows = piece.map(([a, b]) =>
            dy === 0
              ? [
                  [a.tx, a.y, a.tz],
                  [b.tx, b.y, b.tz],
                ]
              : [
                  [a.x, a.y + dy, a.z],
                  [b.x, b.y + dy, b.z],
                ],
          ) as [number, number, number][][];
          p.conc.grid(rows, CONC);
          p.conc.grid(
            rows.map((r) => [r[1], r[0]]),
            CONC,
          );
        }
      }
      for (const [a, b] of [run[0], run[run.length - 1]])
        p.conc.wall(
          [
            { x: a.x, z: a.z, bot: a.y - DECK_DEPTH, top: a.y },
            { x: b.x, z: b.z, bot: b.y - DECK_DEPTH, top: b.y },
          ],
          CONC,
        );
    }
    run = [];
    paved = [];
  };
  for (let i = 0; i < w.al.n; i++) {
    const st = w.corr[i];
    const j = Math.round(st / step);
    if (
      w.st[i] !== ST_DECK ||
      Number.isNaN(st) ||
      !net.medianDeckAt(st) ||
      stage.st[Math.min(stage.al.n - 1, j)] !== ST_DECK
    ) {
      flush();
      continue;
    }
    // each deck's edge (its parapet's outer face) on the side facing the other
    const fw = frameAt(w, w.al.s[i]);
    const fs = frameAt(stage, st);
    const facing = (fr: Frame, ox: number, oz: number) =>
      (ox - fr.x) * fr.tz - (oz - fr.z) * fr.tx >= 0 ? 1 : -1;
    const sgW = facing(fw, fs.x, fs.z);
    const sgS = facing(fs, fw.x, fw.z);
    const edge = (fr: Frame, sg: number): Edge => {
      const foot = sg > 0 ? fr.w.sec.footL : fr.w.sec.footR;
      const [x, z] = lat(fr, sg * (foot + PARAPET_OUT));
      const [tx, tz] = lat(fr, sg * foot);
      return { x, z, tx, tz, y: net.surfaceAt(fr.w, fr.i, fr.f, sg * foot) };
    };
    const a = edge(fs, sgS);
    const b = edge(fw, sgW);
    if (Math.hypot(a.x - b.x, a.z - b.z) > MEDIAN_DECK_MAX) {
      flush();
      continue;
    }
    run.push([a, b]);
    paved.push(w.gore?.median?.[i] === 1);
  }
  flush();
}

/** A surveyed bridge's parapet: thickness (m) and its coping's overhang past the fascia. */
const BRIDGE_PARAPET_T = 0.35;
/** Grid cells along / across a surveyed bridge's slab. */
const BRIDGE_CELLS = 12;
/** A surveyed bridge's sidewalk kerb over the roadbed (m), the kerb's face and the parapet's cap. */
const BRIDGE_KERB = 0.15;
const BRIDGE_KERB_C: RGB = [0.6, 0.59, 0.56];
const BRIDGE_CAP: RGB = [0.62, 0.61, 0.58];
/** Its soffit: old concrete in the shade, stained darker than the fascia (drive video 1:39). */
const BRIDGE_SOFFIT: RGB = [0.5, 0.49, 0.46];
/** Short rain streaks down the parapet's inner face from its cap (m). */
const BRIDGE_PARAPET_RAIN = {
  reach: [0.2, 0.8],
  dark: [0.06, 0.16],
  share: 0.5,
} as const;

/** A point on a surveyed bridge's deck: u along its fascias (0 at the first abutment), v across (0 on the first fascia). */
export function bridgePoint(
  b: NetBridge,
  u: number,
  v: number,
): [number, number] {
  const o = b.outline;
  const ax = o[0] + (o[2] - o[0]) * u;
  const az = o[1] + (o[3] - o[1]) * u;
  const bx = o[6] + (o[4] - o[6]) * u;
  const bz = o[7] + (o[5] - o[7]) * u;
  return [ax + (bx - ax) * v, az + (bz - az) * v];
}

/** The deck top of a surveyed bridge at (x, z): the nearest of its streets' deck surfaces (their own height line). */
export function bridgeTop(
  net: Network,
  b: NetBridge,
  x: number,
  z: number,
): number {
  // (each street's nearest sample, weighted by how near: no step half way between two carriageways)
  let sw = 0;
  let sy = 0;
  for (const w of net.ways) {
    if (net.bridgeOf(w) !== b) continue;
    const { n, x: wx, z: wz } = w.al;
    let best = Infinity;
    let y = 0;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(wx[i] - x, wz[i] - z);
      if (d < best) {
        best = d;
        y = net.surfaceAt(w, i, 0, 0);
      }
    }
    const k = 1 / (best + 1) ** 2;
    sw += k;
    sy += y * k;
  }
  return sw ? sy / sw : 0;
}

/** The slab's depth under the top at u along the span: the arch's crown at the middle, its springing at the abutments. */
function bridgeDepth(b: NetBridge, u: number): number {
  const k = 2 * u - 1;
  return b.depth[0] + (b.depth[1] - b.depth[0]) * k * k;
}

/**
 * A street bridge from its own survey (`NetworkDef.bridges`): one slab over the whole outline (the streets' ribbons on
 * it, the sidewalks its own top), its underside arched from abutment to abutment, plain concrete fascias, a concrete
 * parapet with the chain-link fence on each fascia, and the abutment walls down to the ground along the outline's ends
 * (drive video 1:39: Cypress Hills St).
 */
function surveyedBridge(
  net: Network,
  field: NetField,
  b: NetBridge,
  parts: Parts,
  tiles: Tiles,
): void {
  const N = BRIDGE_CELLS;
  const [cx, cz] = bridgePoint(b, 0.5, 0.5);
  const p = parts.at(cx, cz);
  // the fascias' width across (m per unit v) at the middle: the sidewalks' and parapets' share of v
  const [ax, az] = bridgePoint(b, 0.5, 0);
  const [bx, bz] = bridgePoint(b, 0.5, 1);
  const across = Math.hypot(bx - ax, bz - az);
  const tp = BRIDGE_PARAPET_T / across;
  const w0 = b.walks[0] / across;
  const w1 = 1 - b.walks[1] / across;
  const topAt = (u: number, v: number) => {
    const [x, z] = bridgePoint(b, u, v);
    return [x, bridgeTop(net, b, x, z), z] as const;
  };
  // a grid of the deck top between v0 and v1, `lift` over it, in `mat` (world-mapped like the street space)
  const deckGrid = (
    mat: MatId,
    tex: number,
    v0: number,
    v1: number,
    lift: number,
    cols: number,
  ) => {
    const acc = tiles.at(mat, cx, cz);
    const ids: number[][] = [];
    for (let i = 0; i <= N; i++) {
      ids.push([]);
      for (let j = 0; j <= cols; j++) {
        const [x, y, z] = topAt(i / N, v0 + ((v1 - v0) * j) / cols);
        const id = acc.v(x, y + lift, z, x / tex, z / tex);
        acc.up.push(id);
        ids[i].push(id);
      }
    }
    for (let i = 0; i < N; i++)
      for (let j = 0; j < cols; j++) {
        const [q, r, t, k] = [
          ids[i][j],
          ids[i][j + 1],
          ids[i + 1][j],
          ids[i + 1][j + 1],
        ];
        // (faces up whichever way the outline turns)
        const [x0, , z0] = topAt(i / N, v0);
        const [x1, , z1] = topAt((i + 1) / N, v0);
        const [x2, , z2] = topAt(i / N, v1);
        const up = (x1 - x0) * (z2 - z0) - (z1 - z0) * (x2 - x0) < 0;
        if (up) acc.idx.push(q, t, k, q, k, r);
        else acc.idx.push(q, k, t, q, r, k);
      }
  };
  // the roadbed under the streets, the sidewalks on their kerbs along the parapets
  deckGrid('underRoad', TEX, w0, w1, -ROAD_UNDER, 8);
  deckGrid('sidewalk', SIDEWALK_TEX, tp, w0, BRIDGE_KERB, 2);
  deckGrid('sidewalk', SIDEWALK_TEX, w1, 1 - tp, BRIDGE_KERB, 2);
  for (const v of [w0, w1]) {
    const face: { x: number; z: number; bot: number; top: number }[] = [];
    for (let i = 0; i <= N; i++) {
      const [x, y, z] = topAt(i / N, v);
      face.push({ x, z, bot: y - ROAD_UNDER - 0.05, top: y + BRIDGE_KERB });
    }
    p.conc.wall(face, BRIDGE_KERB_C);
    p.conc.wall([...face].reverse(), BRIDGE_KERB_C);
  }
  // the arched soffit, under the whole outline
  const bot: [number, number, number][][] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const dp = bridgeDepth(b, u);
    const rb: [number, number, number][] = [];
    for (let j = 0; j <= N; j++) {
      const [x, y, z] = topAt(u, j / N);
      rb.push([x, y - dp, z]);
    }
    bot.push(rb);
  }
  p.conc.grid(bot, BRIDGE_SOFFIT);
  p.conc.grid(
    bot.map((r) => [...r].reverse()),
    BRIDGE_SOFFIT,
  );
  // fascias + parapets (v 0 and 1), the parapet's inner face, its cap and the fence on it
  for (const v of [0, 1]) {
    const inward = v === 0 ? 1 : -1;
    const face: { x: number; z: number; bot: number; top: number }[] = [];
    const back: typeof face = [];
    const cap: Row[] = [];
    let d = 0;
    for (let i = 0; i <= N * 2; i++) {
      const u = i / (N * 2);
      const [x, z] = bridgePoint(b, u, v);
      const [bx2, bz2] = bridgePoint(b, u, v + inward * tp);
      const y = bridgeTop(net, b, x, z);
      face.push({ x, z, bot: y - bridgeDepth(b, u), top: y + b.parapet });
      back.push({ x: bx2, z: bz2, bot: y, top: y + b.parapet });
      const [nx, nz] = bridgePoint(b, Math.min(1, u + 0.01), v);
      const [px, pz] = bridgePoint(b, Math.max(0, u - 0.01), v);
      const l = Math.hypot(nx - px, nz - pz) || 1;
      if (i) d += Math.hypot(x - face[i - 1].x, z - face[i - 1].z);
      cap.push({
        x: (x + bx2) / 2,
        z: (z + bz2) / 2,
        y: y + b.parapet,
        tx: (nx - px) / l,
        tz: (nz - pz) / l,
        d,
        hw: 0,
      });
    }
    // (weathered like the cut walls beside it: rain streaks from the parapet's top, drive video 1:39)
    weatheredFace(p.conc, face, RETAIN, WALL_RAIN);
    weatheredFace(p.conc, [...face].reverse(), RETAIN, WALL_RAIN);
    weatheredFace(p.conc, back, RETAIN, BRIDGE_PARAPET_RAIN);
    weatheredFace(p.conc, [...back].reverse(), RETAIN, BRIDGE_PARAPET_RAIN);
    for (const rows of [
      face.map((f, k) => [
        [f.x, f.top, f.z],
        [back[k].x, back[k].top, back[k].z],
      ]),
      face.map((f, k) => [
        [back[k].x, back[k].top, back[k].z],
        [f.x, f.top, f.z],
      ]),
    ] as [number, number, number][][][])
      p.conc.grid(rows, BRIDGE_CAP);
    if (b.fence > 0) chainLink(p, cap, 0, 0, b.fence);
  }
  // abutments: the outline's ends, from the ground to the arch's springing
  for (const u of [0, 1]) {
    const pts: { x: number; z: number; bot: number; top: number }[] = [];
    for (let j = 0; j <= N; j++) {
      const [x, y, z] = topAt(u, j / N);
      pts.push({
        x,
        z,
        bot: field.ground(x, z) - 0.5,
        top: y - bridgeDepth(b, u) + 0.02,
      });
    }
    weatheredFace(p.conc, pts, RETAIN, WALL_RAIN);
    weatheredFace(p.conc, [...pts].reverse(), RETAIN, WALL_RAIN);
  }
}

// --- stone arches (`NetworkDef.deckArches`) --------------------------------------------------------------------------

/** A stone arch's ring of upright stones along its edge: its height, a stone's width, how far it stands out (m). */
const ARCH_RING_H = 0.72;
const ARCH_STONE = 0.38;
const ARCH_RING_OUT = 0.07;
/** The ring's stones: darker than the coursed face over them, each its own tone (drive video 0:20). */
const ARCH_RING_TONE = [0.62, 0.3] as const;
/** The vault's cells along the span: one board band each, their tone this far apart (board-marked old concrete, 0:22). */
const ARCH_CELLS = 24;
const ARCH_BOARD_TONE = [0.84, 0.3] as const;
const ARCH_SEED = 0x41c5;
/** An opening's abutment stands this far in front of the wall line of the road beneath (m). */
const ARCH_WALL_IN = 0.04;
/** The masonry between the openings reaches the lower of the ground at its face and this far out from it (m). */
const ARCH_GROUND_OUT = 0.6;
/** Plates on the fascia: centred this far over the arch's edge (m), off the face. */
const ARCH_PLATE_UP = 0.55;
const ARCH_PLATE_OFF = 0.09;

/** One fascia of an opening: a way's deck side, its edge and foot laterals, the abutments' stations along the way. */
interface ArchFascia {
  w: Way;
  side: 0 | 1;
  edge: number;
  foot: number;
  /** u = 0 / 1 of the span (a0 > a1 where the way runs against the first fascia's). */
  a0: number;
  a1: number;
}
interface ArchOpening {
  def: NetArch;
  f: [ArchFascia, ArchFascia];
}
const archCache = new WeakMap<Network, ArchOpening[]>();

type XZ = { x: number; z: number };

/** How many times segment a-b crosses way `l`'s centreline. */
function centreCrossings(l: Way, a: XZ, b: XZ): number {
  const { n, x, z } = l.al;
  const side = (
    px: number,
    pz: number,
    qx: number,
    qz: number,
    rx: number,
    rz: number,
  ): number => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  let k = 0;
  for (let i = 0; i + 1 < n; i++) {
    const d1 = side(a.x, a.z, b.x, b.z, x[i], z[i]);
    const d2 = side(a.x, a.z, b.x, b.z, x[i + 1], z[i + 1]);
    if (d1 * d2 > 0) continue;
    const d3 = side(x[i], z[i], x[i + 1], z[i + 1], a.x, a.z);
    const d4 = side(x[i], z[i], x[i + 1], z[i + 1], b.x, b.z);
    if (d3 * d4 <= 0 && d1 !== d2) k++;
  }
  return k;
}

/** (x, z) lies between the wall lines of way `l` (its feet + the template's wall offset), not past its ends. */
function inCorridor(l: Way, x: number, z: number): boolean {
  const { n, x: lx, z: lz } = l.al;
  const wo = l.tpl.daylight.wallOffset - ARCH_WALL_IN;
  let best = Infinity;
  let t = 0;
  let past = false;
  for (let i = 0; i + 1 < n; i++) {
    if (Math.abs(lx[i] - x) > 80 || Math.abs(lz[i] - z) > 80) continue;
    const dx = lx[i + 1] - lx[i];
    const dz = lz[i + 1] - lz[i];
    const l2 = dx * dx + dz * dz || 1;
    const f0 = ((x - lx[i]) * dx + (z - lz[i]) * dz) / l2;
    const f = Math.max(0, Math.min(1, f0));
    const qx = lx[i] + dx * f;
    const qz = lz[i] + dz * f;
    const d = Math.hypot(x - qx, z - qz);
    if (d < best) {
      best = d;
      t = ((x - qx) * dz - (z - qz) * dx) / Math.sqrt(l2);
      past = (i === 0 && f0 < 0) || (i === n - 2 && f0 > 1);
    }
  }
  return (
    best < Infinity &&
    !past &&
    t <= l.sec.footL + wo &&
    t >= -(l.sec.footR + wo)
  );
}

/** A point of an opening's fascia at u along the span: its place on the deck's edge and the deck top there. */
function archPoint(
  net: Network,
  f: ArchFascia,
  u: number,
): { x: number; z: number; y: number; tx: number; tz: number } {
  const fr = frameAt(f.w, f.a0 + (f.a1 - f.a0) * u);
  const sg = f.side === 0 ? 1 : -1;
  const [x, z] = lat(fr, sg * f.edge);
  return {
    x,
    z,
    y: net.surfaceAt(f.w, fr.i, fr.f, sg * f.foot),
    tx: fr.tx,
    tz: fr.tz,
  };
}

/** The structure's depth under the deck top at u along the span: the crown at the middle, the springing at the ends. */
function archDepth(def: NetArch, u: number): number {
  const k = 2 * u - 1;
  return def.depth[0] + (def.depth[1] - def.depth[0]) * k * k;
}

/**
 * The map's stone arches (`NetworkDef.deckArches`) placed on the network: per opening its two fascias with the
 * abutments' stations, found where each deck edge lies over the roads beneath, wall line to wall line.
 */
function archOpenings(net: Network, field: NetField): ArchOpening[] {
  let out = archCache.get(net);
  if (out) return out;
  out = [];
  archCache.set(net, out);
  for (const def of net.deckArches) {
    const lowers = def.under
      .map((id) => net.ways.find((q) => q.id === id))
      .filter((q): q is Way => !!q);
    const fs: ArchFascia[] = [];
    for (const { edge: id, side } of def.fascias) {
      const w = net.ways.find((q) => q.id === id);
      if (!w) continue;
      const sg = side === 0 ? 1 : -1;
      let a0 = Infinity;
      let a1 = -Infinity;
      let edge = 0;
      for (const [i0, i1] of runsOf(w.st, ST_DECK)) {
        const span = deckSpan(net, field, w, i0, i1);
        if (!span) continue;
        const sides = deckSides(net, w, i0, i1);
        const e = side === 0 ? sides.edgeL : sides.edgeR;
        for (let q = span[0]; q <= span[1]; q += 0.25) {
          const [x, z] = lat(frameAt(w, q), sg * e);
          if (!lowers.some((l) => inCorridor(l, x, z))) continue;
          a0 = Math.min(a0, q);
          a1 = Math.max(a1, q);
          edge = e;
        }
      }
      if (a1 - a0 >= 3)
        fs.push({
          w,
          side,
          edge,
          foot: side === 0 ? w.sec.footL : w.sec.footR,
          a0,
          a1,
        });
    }
    if (fs.length !== 2) continue;
    // (each abutment joins the fascias' ends on one side of the roads beneath: the pairing whose abutments cross none
    // of their centrelines (a skewed vault's nearer end is often the far side's: its abutments then closed the opening
    // across the lanes), else the nearer ends)
    const p0 = archPoint(net, fs[0], 0);
    const p1 = archPoint(net, fs[0], 1);
    const q0 = archPoint(net, fs[1], 0);
    const q1 = archPoint(net, fs[1], 1);
    const across = (a: XZ, b: XZ): number =>
      lowers.reduce((k, l) => k + centreCrossings(l, a, b), 0);
    const keep = across(p0, q0) + across(p1, q1);
    const swap = across(p0, q1) + across(p1, q0);
    if (
      swap < keep ||
      (swap === keep &&
        Math.hypot(q0.x - p0.x, q0.z - p0.z) >
          Math.hypot(q1.x - p0.x, q1.z - p0.z))
    )
      [fs[1].a0, fs[1].a1] = [fs[1].a1, fs[1].a0];
    out.push({ def, f: [fs[0], fs[1]] });
  }
  return out;
}

const archSides = new WeakMap<
  Network,
  Map<Way, [[number, number][], [number, number][]]>
>();
/** An arch bridge way's own masonry tint (its first opening's `stone`). */
const archStone = new WeakMap<Way, RGB>();
/**
 * The openings along way `w`'s deck sides [left, right] (m along it, in order), undefined when it is no arch bridge.
 * Without `field` only what an earlier call found (the mesh job's ways come first).
 */
function archSidesOf(
  net: Network,
  field: NetField | undefined,
  w: Way,
): [[number, number][], [number, number][]] | undefined {
  if (!net.deckArches.length) return undefined;
  let m = archSides.get(net);
  if (!m) {
    if (!field) return undefined;
    m = new Map();
    archSides.set(net, m);
    for (const o of archOpenings(net, field))
      for (const f of o.f) {
        let e = m.get(f.w);
        if (!e) m.set(f.w, (e = [[], []]));
        e[f.side].push([Math.min(f.a0, f.a1), Math.max(f.a0, f.a1)]);
        if (o.def.stone && !archStone.has(f.w)) archStone.set(f.w, o.def.stone);
      }
    for (const e of m.values())
      for (const l of e) l.sort((a, b) => a[0] - b[0]);
  }
  return m.get(w);
}

/**
 * One opening of a stone arch bridge (`NetworkDef.deckArches`; drive video 0:18-0:26, the Highland Blvd bridges): the
 * board-marked concrete vault from fascia to fascia, the abutment walls under its springing, on each fascia the coursed
 * masonry over the arch with a ring of upright stones along its edge, and the plates. The deck top, the parapets and
 * the masonry between the openings are the ways' own (`decks`).
 */
function stoneArch(
  net: Network,
  field: NetField,
  o: ArchOpening,
  parts: Parts,
): void {
  const { def, f } = o;
  const stone = def.stone ?? STONE;
  const N = ARCH_CELLS;
  const A = Array.from({ length: N + 1 }, (_, i) =>
    archPoint(net, f[0], i / N),
  );
  const B = Array.from({ length: N + 1 }, (_, i) =>
    archPoint(net, f[1], i / N),
  );
  const mid = N >> 1;
  const p = parts.at((A[mid].x + B[mid].x) / 2, (A[mid].z + B[mid].z) / 2);
  const M = Math.max(
    2,
    Math.round(Math.hypot(B[mid].x - A[mid].x, B[mid].z - A[mid].z) / 3),
  );
  const across = (i: number, v: number): [number, number, number] => [
    A[i].x + (B[i].x - A[i].x) * v,
    A[i].y + (B[i].y - A[i].y) * v - archDepth(def, i / N),
    A[i].z + (B[i].z - A[i].z) * v,
  ];
  const tone = (k: number, seed: number, t: readonly [number, number]) =>
    t[0] + (t[1] * hash3(k, N, seed, ARCH_SEED)) / 0xffffffff;
  // the vault: one band per cell, the boards' marks across the span
  for (let i = 0; i < N; i++) {
    const k = tone(i, 1, ARCH_BOARD_TONE);
    p.conc.grid(
      [i, i + 1].map((r) =>
        Array.from({ length: M + 1 }, (_, j) => across(r, j / M)),
      ),
      [BRIDGE_SOFFIT[0] * k, BRIDGE_SOFFIT[1] * k, BRIDGE_SOFFIT[2] * k],
    );
  }
  // the abutments: from the ground to the springing, stained like the cut walls
  for (const i of [0, N])
    weatheredFace(
      p.conc,
      Array.from({ length: 2 * M + 1 }, (_, j) => {
        const [x, y, z] = across(i, j / (2 * M));
        return { x, z, bot: field.ground(x, z) - 0.5, top: y + 0.02 };
      }),
      RETAIN,
      WALL_RAIN,
    );
  f.forEach((q, n) => {
    const own = n === 0 ? A : B;
    const far = n === 0 ? B : A;
    // the coursed face over the arch, up to the deck's level (the parapet on it is the deck's)
    p.stone.wall(
      own.map((a, i) => ({
        x: a.x,
        z: a.z,
        bot: a.y - archDepth(def, i / N),
        top: a.y,
      })),
      stone,
    );
    // out of the structure: away from the other fascia
    const out = (i: number): [number, number] => {
      const dx = own[i].x - far[i].x;
      const dz = own[i].z - far[i].z;
      const l = Math.hypot(dx, dz) || 1;
      return [dx / l, dz / l];
    };
    // the ring: upright stones side by side along the arch's edge
    const len = Math.abs(q.a1 - q.a0);
    const stones = Math.max(1, Math.round(len / ARCH_STONE));
    for (let k = 0; k < stones; k++) {
      const u = (k + 0.5) / stones;
      const a = archPoint(net, q, u);
      const bot = a.y - archDepth(def, u) - 0.03;
      const c = tone(k, 2 + n, ARCH_RING_TONE);
      p.stone.box(
        a.x,
        a.z,
        a.tx,
        a.tz,
        len / stones / 2 - 0.012,
        ARCH_RING_OUT,
        bot,
        bot + ARCH_RING_H,
        [stone[0] * c, stone[1] * c, stone[2] * c],
      );
    }
    if (!def.plates) return;
    // the plates, read by the drivers running in under this fascia: their lanes are the right half of the opening
    const [ox, oz] = out(mid);
    const right =
      (own[N].x - own[0].x) * oz - (own[N].z - own[0].z) * ox > 0 ? 1 : -1;
    const plate = (
      tex: ReturnType<typeof clearancePlateTexture>,
      u: number,
      w: number,
      h: number,
    ) => {
      const a = archPoint(net, q, u);
      // (square to the fascia where it hangs: a skewed bridge's face is not square to the roads under it)
      const sg = a.tz * ox - a.tx * oz > 0 ? 1 : -1;
      const nx = a.tz * sg;
      const nz = -a.tx * sg;
      parts.plates.add(
        tex,
        a.x + nx * ARCH_PLATE_OFF,
        a.y - archDepth(def, u) + ARCH_PLATE_UP,
        a.z + nz * ARCH_PLATE_OFF,
        nx,
        nz,
        w,
        h,
      );
    };
    plate(
      clearancePlateTexture(def.plates.crown),
      0.5 + 0.06 * right,
      0.96,
      0.6,
    );
    plate(clearancePlateTexture(def.plates.side), 0.5 + 0.4 * right, 0.96, 0.6);
    if (def.plates.name)
      plate(namePlateTexture(def.plates.name), 0.5 - 0.1 * right, 2.2, 0.55);
  });
}

/**
 * The deck between two ways of one structure side by side (`Network.deckPairs`, a divided street's two carriageways):
 * top from foot to foot, soffit between the fascia lines, built once per pair.
 */
function pairSlabs(net: Network, w: Way, parts: Parts): void {
  if (net.bridgeOf(w)) return;
  for (const pr of net.deckPairs) {
    if (pr.w !== w || w.index > pr.other.index) continue;
    const o = pr.other;
    const back = net.deckPairs.find((q) => q.w === o && q.other === w);
    if (!back) continue;
    const sg = pr.side === 0 ? 1 : -1;
    const sgO = back.side === 0 ? 1 : -1;
    const footW = pr.side === 0 ? w.sec.footL : w.sec.footR;
    const footO = back.side === 0 ? o.sec.footL : o.sec.footR;
    const top: [number, number, number][][] = [];
    const bot: [number, number, number][][] = [];
    for (const s of rowsBetween(w, pr.from, pr.to)) {
      const fr = frameAt(w, s);
      if (w.st[fr.i] !== ST_DECK) continue;
      // (the other way's nearest point on its deck)
      let bj = -1;
      let bd = Infinity;
      for (let j = 0; j < o.al.n; j++) {
        const d = Math.hypot(o.al.x[j] - fr.x, o.al.z[j] - fr.z);
        if (d < bd) {
          bd = d;
          bj = j;
        }
      }
      if (bj < 0 || o.st[bj] !== ST_DECK) continue;
      const fo = frameAt(o, o.al.s[bj]);
      const yW = net.surfaceAt(w, fr.i, fr.f, sg * footW);
      const yO = net.surfaceAt(o, fo.i, fo.f, sgO * footO);
      const [ax, az] = lat(fr, sg * footW);
      const [bx, bz] = lat(fo, sgO * footO);
      const [cx, cz] = lat(fr, sg * (footW + PARAPET_OUT));
      const [dx, dz] = lat(fo, sgO * (footO + PARAPET_OUT));
      top.push([
        [ax, yW, az],
        [bx, yO, bz],
      ]);
      bot.push([
        [cx, yW - DECK_DEPTH, cz],
        [dx, yO - DECK_DEPTH, dz],
      ]);
    }
    if (top.length < 2) continue;
    const p = parts.at(top[0][0][0], top[0][0][2]);
    // (one roadbed: the pavement between them is the paved gore wedge, `Network.gores`; the slab under it only)
    // (an arch bridge's vault is its underside, `stoneArch`)
    const vault =
      !!archSidesOf(net, undefined, w) || !!archSidesOf(net, undefined, o);
    for (const rows of [
      ...(sharesDeck(w, o) ? [] : [top]),
      ...(vault ? [] : [bot]),
    ]) {
      p.conc.grid(rows, CONC);
      p.conc.grid(
        rows.map((r) => [r[1], r[0]]),
        CONC,
      );
    }
  }
}

/** Earth over a street bore's slab under the parkway stands this far over the slab top (m). */
const SLAB_EARTH = 0.04;
/** The earth over a street's bore is filled up to the highest land these far beyond the slab's sides (m), at most
 * COVER_MAX over the slab (m): level with the median's humps, never sunk under them. */
const COVER_PROBE = [1.5, 3, 4.5];
/** ... drawn in this many pieces a side per slab cell (the cells are ~1.5 m). */
const EARTH_SUB = 3;
/** ... and on past the slab's sides this far (m), down to the land: over the band the land is cut for the bore. */
const EARTH_SKIRT = 2.5;
/** Offsets (m) where an earth piece over a slab looks for the street space beside it: one metre out, the outline's cells. */
const EARTH_STREET_PROBE: [number, number][] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const COVER_MAX = 2.5;
/** A carriageway under the earth's corner counts this far below or above it (m): the earth filled up to the banks
 * (COVER_MAX) stands that much over the road, and still ends on its edge (no dark teeth over its shoulder). */
const EARTH_TOL = COVER_MAX + 1;
/** ... and beside it the earth no higher than a slope up from its pavement's edge (rise over run), this far out (m). */
const EARTH_RAMP = 0.6;
const EARTH_RAMP_W = (COVER_MAX + 1) / EARTH_RAMP;

/**
 * A surveyed stage's lidar low spots in world space, for the terrain's water on the shoulder (terrain-material.ts
 * `setLowWater`, the same dishes as relief.ts `lowDips`): per spot two texels (centre x, z, reach, depth) and (first
 * axis texel, count, half length, half width), then its axis every metre (x, z, metres from the middle, 0). Undefined
 * when the stage has none.
 */
export function lowWaterData(
  net: Network,
): { data: Float32Array; count: number } | undefined {
  const w = net.ways.find((q) => q.relief);
  const rel = w?.relief;
  if (!w || !rel || !rel.r.lows.length) return undefined;
  const lows = rel.r.lows;
  const pts: number[] = [];
  const heads: number[] = [];
  let at = 2 * lows.length;
  for (const p of lows) {
    const mid = (p.s0 + p.s1) / 2;
    const half = (p.s1 - p.s0) / 2;
    const first = at;
    let cx = 0;
    let cz = 0;
    let m = 0;
    const axis: [number, number][] = [];
    for (let st = p.s0; st <= p.s1 + 1e-6; st += 1) {
      const fr = frameAt(w, Math.min(w.al.length, Math.max(0, st / rel.k)));
      const x = fr.x + fr.tz * p.t;
      const z = fr.z - fr.tx * p.t;
      axis.push([x, z]);
      pts.push(x, z, st - mid, 0);
      cx += x;
      cz += z;
      m++;
      at++;
    }
    cx /= m;
    cz /= m;
    const reach =
      Math.max(...axis.map(([x, z]) => Math.hypot(x - cx, z - cz))) + p.rt;
    heads.push(cx, cz, reach, p.d, first, m, half, p.rt);
  }
  return { data: new Float32Array([...heads, ...pts]), count: lows.length };
}

/** Share of the sky light under a tunnel roof (dark inside, the lamps and the portals' daylight only: drive videos). */
export const TUNNEL_SHADE = 0.8;
/** Length of one roof zone along a bore (m). */
const ROOF_STEP = 12;

/**
 * Every bore's roof as zones for the world shading (`setDryZones`: dry in the rain, dark under the slab): capsules
 * ROOF_STEP m long over the bore's width, below its soffit, the first and last marked as portals.
 */
export function tunnelRoofs(net: Network): DryZone[] {
  const out: DryZone[] = [];
  for (const w of net.ways) {
    if (!w.slab) continue;
    const off = w.tpl.daylight.wallOffset;
    const edgeL = w.sec.footL + off;
    const edgeR = w.sec.footR + off;
    const midT = (edgeL - edgeR) / 2;
    for (const [i0, i1] of runsOf(w.st, ST_TUNNEL)) {
      const s0 = w.al.s[i0];
      const s1 = w.al.s[i1];
      const n = Math.max(1, Math.round((s1 - s0) / ROOF_STEP));
      for (let k = 0; k < n; k++) {
        const fa = frameAt(w, s0 + ((s1 - s0) * k) / n);
        const fb = frameAt(w, s0 + ((s1 - s0) * (k + 1)) / n);
        const [ax, az] = lat(fa, midT);
        const [bx, bz] = lat(fb, midT);
        const top = Math.max(
          net.surfaceAt(w, fa.i, fa.f, 0),
          net.surfaceAt(w, fb.i, fb.f, 0),
        );
        // (never over the slab's top along the zone: on a bore climbing under the parkway the soffit at its high end
        // stood over the road on the slab at its low end - that road shaded as in the bore, Valley Rd 2 870 m)
        let slabTop = Infinity;
        for (let i = fa.i; i <= Math.min(w.al.n - 1, fb.i + 1); i++)
          if (w.st[i] === ST_TUNNEL)
            slabTop = Math.min(slabTop, w.slab[i] - SLAB_UNDER - 0.05);
        out.push({
          ax,
          az,
          bx,
          bz,
          radius: (edgeL + edgeR) / 2 + 0.6,
          top: Math.min(top + w.tpl.clearance + 0.45, slabTop),
          shade: net.tunnelAt(w, fa.i)?.shade ?? TUNNEL_SHADE,
          ends: (k === 0 ? 1 : 0) + (k === n - 1 ? 2 : 0),
        });
      }
    }
  }
  return mergeHalls(out);
}

/**
 * Bores side by side under one roof (the Queens Blvd hall: both carriageways and the service lanes) become one row of
 * zones over the hall's whole width: the shading takes only the nearest DRY_ZONES, and four bores' worth would leave
 * lit blocks inside. A zone takes in its neighbour from another bore when they run parallel (|cos| > HALL_COS), their
 * middles lie within ROOF_STEP m along and their edges within HALL_GAP m across.
 */
const HALL_COS = 0.9;
const HALL_GAP = 3;
function mergeHalls(zones: DryZone[]): DryZone[] {
  const out = zones.slice();
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++)
      for (let j = i + 1; j < out.length && !merged; j++) {
        const a = out[i];
        const b = out[j];
        const ux = a.bx - a.ax;
        const uz = a.bz - a.az;
        const la = Math.hypot(ux, uz) || 1;
        const tx = ux / la;
        const tz = uz / la;
        const vx = b.bx - b.ax;
        const vz = b.bz - b.az;
        const lb = Math.hypot(vx, vz) || 1;
        const cos = (tx * vx + tz * vz) / lb;
        if (Math.abs(cos) < HALL_COS) continue;
        const dx = (b.ax + b.bx) / 2 - (a.ax + a.bx) / 2;
        const dz = (b.az + b.bz) / 2 - (a.az + a.bz) / 2;
        const along = dx * tx + dz * tz;
        const across = dx * tz - dz * tx;
        if (Math.abs(along) > ROOF_STEP * 0.75) continue;
        if (Math.abs(across) > a.radius + b.radius + HALL_GAP) continue;
        // the union across (a's frame: + = a's left), centred, over a's length
        const lo = Math.min(-a.radius, across - b.radius);
        const hi = Math.max(a.radius, across + b.radius);
        const mid = (lo + hi) / 2;
        const ox = tz * mid;
        const oz = -tx * mid;
        out[i] = {
          ax: a.ax + ox,
          az: a.az + oz,
          bx: a.bx + ox,
          bz: a.bz + oz,
          radius: (hi - lo) / 2,
          top: Math.max(a.top, b.top),
          shade: Math.max(a.shade ?? 0, b.shade ?? 0),
          // (b's ends in a's direction)
          ends:
            (a.ends ?? 0) |
            (cos >= 0
              ? (b.ends ?? 0)
              : (((b.ends ?? 0) & 1) << 1) | (((b.ends ?? 0) & 2) >> 1)),
        };
        out.splice(j, 1);
        merged = true;
      }
  }
  return out;
}

function tunnel(
  net: Network,
  field: NetField,
  w: Way,
  parts: Parts,
  tiles: Tiles,
): void {
  if (!w.slab) return;
  const off = w.tpl.daylight.wallOffset;
  const edgeL = w.sec.footL + off;
  const edgeR = w.sec.footR + off;
  for (const [i0, i1] of runsOf(w.st, ST_TUNNEL)) {
    // (a tunnel with its own headwall: the slab ends on the portal line, never a strip of it past the headwall)
    let sa = w.al.s[i0];
    let sb = w.al.s[i1];
    for (const [i, dir] of [
      [i0, 1],
      [i1, -1],
    ] as const) {
      if (!net.tunnelAt(w, i)?.headwall) continue;
      const line = portalLine(net, w.al.x[i], w.al.z[i]);
      if (!line) continue;
      const side = (s: number) => {
        const fr = frameAt(w, s);
        return (fr.x - line.x) * line.tx + (fr.z - line.z) * line.tz;
      };
      const s0 = dir > 0 ? sa : sb;
      const d0 = side(s0);
      // (this end lies outside the line when walking inwards crosses it)
      for (let s = s0 + dir; dir > 0 ? s < sb : s > sa; s += dir) {
        if (Math.sign(side(s)) === Math.sign(d0)) continue;
        if (dir > 0) sa = s;
        else sb = s;
        break;
      }
    }
    const ss = rowsBetween(w, sa, sb);
    const roof: Row[] = [];
    const mid = frameAt(w, (w.al.s[i0] + w.al.s[i1]) / 2);
    const p = parts.at(mid.x, mid.z);
    for (const s of ss) {
      const fr = frameAt(w, s);
      const y = net.surfaceAt(w, fr.i, fr.f, 0);
      roof.push({
        x: fr.x,
        z: fr.z,
        y: y + w.tpl.clearance + 0.4,
        tx: fr.tx,
        tz: fr.tz,
        d: s,
        hw: 0,
      });
    }
    // the soffit is a steel ceiling (drive videos, Queens Blvd: transverse stringers every STRINGER_EVERY m, rusty
    // black steel) with a row of boxy lamps along each side hung from the stringers
    const span = edgeL + edgeR + 1.2;
    const midT = (edgeL - edgeR) / 2;
    for (let s = sa + STRINGER_EVERY / 2; s < sb; s += STRINGER_EVERY) {
      const fr = frameAt(w, s);
      const ceil = net.surfaceAt(w, fr.i, fr.f, 0) + w.tpl.clearance + 0.4;
      const girder = net.girderAt(w, fr.i);
      const [cx, cz] = lat(fr, midT);
      p.girder.box(
        cx,
        cz,
        fr.tx,
        fr.tz,
        STRINGER_HALF,
        span / 2,
        ceil - girder,
        ceil,
        STRINGER,
      );
      const n = Math.round((s - sa) / STRINGER_EVERY);
      if (n % TLAMP_EVERY === 0)
        for (const t of [edgeL - TLAMP_IN, -(edgeR - TLAMP_IN)]) {
          const [lx, lz] = lat(fr, t);
          const y = ceil - girder;
          p.paint.box(
            lx,
            lz,
            fr.tx,
            fr.tz,
            ...TLAMP_HALF,
            y - 0.2,
            y,
            TLAMP_HOUSING,
          );
          p.light.box(
            lx,
            lz,
            fr.tx,
            fr.tz,
            TLAMP_HALF[0] - 0.04,
            TLAMP_HALF[1] - 0.04,
            y - 0.22,
            y - 0.2,
            [1, 0.96, 0.82],
          );
        }
    }
    p.ceil.strip(
      roof,
      [-edgeR - 0.6, 0, 0],
      [edgeL + 0.6, 0, 0],
      TUNNEL_SOFFIT,
      false,
    );
    // the slab's top (the street level over the trench) and its long edges down to the roof
    // (under a street running over it lower than the slab's level - streets dropping across the bores - the slab top
    // and its edges come down to that street: never a slab face or top standing in its lanes)
    const under = (x: number, z: number, y: number) =>
      underStreets(field, w, x, z, y);
    const top: [number, number, number][][] = [];
    const sideL: { x: number; z: number; bot: number; top: number }[] = [];
    const sideR: typeof sideL = [];
    const reachL = edgeL + SLAB_REACH;
    const reachR = edgeR + SLAB_REACH;
    const nCol = Math.max(2, Math.ceil((reachL + reachR) / 1.5));
    for (const s of ss) {
      const fr = frameAt(w, s);
      const k = Math.min(
        w.al.n - 1,
        Math.round(s / (w.al.length / (w.al.n - 1))),
      );
      const y = net.surfaceAt(w, fr.i, fr.f, 0);
      const bot = y + w.tpl.clearance + 0.3;
      // (the street surfaces on top are drawn over the slab: its top sits just under them)
      const row: [number, number, number][] = [];
      for (let c = 0; c <= nCol; c++) {
        const [x, z] = toPortal(
          net,
          fr,
          ...lat(fr, -reachR + ((reachL + reachR) * c) / nCol),
        );
        row.push([x, Math.max(bot, under(x, z, w.slab[k] - SLAB_UNDER)), z]);
      }
      top.push(row);
      const [lx, lz] = toPortal(net, fr, ...lat(fr, reachL));
      const [rx, rz] = toPortal(net, fr, ...lat(fr, -reachR));
      sideL.push({ x: lx, z: lz, bot, top: row[nCol][1] });
      sideR.push({ x: rx, z: rz, bot, top: row[0][1] });
    }
    // (under a survey plaza's streets: where their paving leaves it bare at the portal it is that street's asphalt,
    // not a grey slab standing in the street - Austin St, 7 140 m)
    const byPlaza = top.map((row) => {
      const [x, , z] = row[row.length >> 1];
      return field.plazaNear(x, z) !== undefined;
    });
    for (let a = 0, k = 1; k <= top.length; k++) {
      if (k < top.length && byPlaza[k] === byPlaza[a]) continue;
      const run = top.slice(Math.max(0, a - 1), k);
      if (byPlaza[a]) asphaltGrid(tiles, run);
      else p.conc.grid(run, SLAB_TOP);
      a = k;
    }
    p.conc.wall(sideL, CONC);
    p.conc.wall(sideR, CONC);
    // a street's bore under the parkway (no street grid on it): earth over the slab where no road runs on it - the
    // median and the banks over the bore are grass, as round it
    // (filled up to the land beside the bore: the earth runs on level with the median and the banks either side, not
    // a sheet sunk between humps with the slab's pale sides showing - Wesley Way, 2 580 m)
    const cover = ss.map((s) => {
      const fr = frameAt(w, s);
      return [-1, 1].map((sg) =>
        Math.max(
          ...COVER_PROBE.map((o) =>
            field.ground(...lat(fr, sg * ((sg > 0 ? reachL : reachR) + o))),
          ),
        ),
      );
    });
    const earth = (r: number, c: number): number => {
      const y = top[r][c][1] + SLAB_EARTH;
      const [gR, gL] = cover[r];
      const g = gR + ((gL - gR) * c) / nCol;
      return Math.min(Math.max(y, g), y + COVER_MAX);
    };
    // (and a skirt either side out past the land's cut for the bore, down to the land there: no strip of ground cut
    // down to the street's level between the slab's side and the median showing the bore's walls - Wesley Way, 2 590 m)
    const skirt = top.map((row, r) => {
      const fr = frameAt(w, ss[r]);
      return [
        [-(reachR + EARTH_SKIRT), 0],
        [reachL + EARTH_SKIRT, nCol],
      ].map(([t, c]): [number, number, number] => {
        const [x, z] = lat(fr, t);
        const e = earth(r, c);
        const g = field.ground(x, z);
        return [x, g < row[c][1] - 0.5 ? e : Math.min(g, e + COVER_MAX), z];
      });
    });
    const eTop = top.map((row, r) => [
      skirt[r][0],
      ...row.map(([x, , z], c): [number, number, number] => [
        x,
        earth(r, c),
        z,
      ]),
      skirt[r][1],
    ]);
    const eFloor = (r: number, c: number) =>
      c === 0 || c === nCol + 2 ? -1e6 : top[r][c - 1][1];
    const near = new Map<number, Projection>();
    if (!w.stage && !w.corr)
      for (let r = 0; r + 1 < top.length; r++)
        for (let c = 0; c < nCol + 2; c++) {
          const q = [
            eTop[r][c],
            eTop[r][c + 1],
            eTop[r + 1][c],
            eTop[r + 1][c + 1],
          ];
          // (the slab's top under the earth: the ramp beside a carriageway never sinks the earth into it)
          const floor = [
            eFloor(r, c),
            eFloor(r, c + 1),
            eFloor(r + 1, c),
            eFloor(r + 1, c + 1),
          ];
          const floorAt = (u: number, v: number): number =>
            SLAB_EARTH +
            (floor[0] * (1 - u) + floor[1] * u) * (1 - v) +
            (floor[2] * (1 - u) + floor[3] * u) * v;
          // (in EARTH_SUB x EARTH_SUB pieces: up to the edge of a carriageway over it, no pale slab corner left bare
          // between the grass and the pavement)
          const at = (u: number, v: number): [number, number, number] =>
            [0, 1, 2].map(
              (j) =>
                (q[0][j] * (1 - u) + q[1][j] * u) * (1 - v) +
                (q[2][j] * (1 - u) + q[3][j] * u) * v,
            ) as [number, number, number];
          for (let a0 = 0; a0 < EARTH_SUB; a0++)
            for (let b0 = 0; b0 < EARTH_SUB; b0++) {
              const [u0, u1] = [a0 / EARTH_SUB, (a0 + 1) / EARTH_SUB];
              const [v0, v1] = [b0 / EARTH_SUB, (b0 + 1) / EARTH_SUB];
              const [mx, my, mz] = at((u0 + u1) / 2, (v0 + v1) / 2);
              if (field.plazaPaving(mx, mz) !== undefined) continue;
              const corners = [at(u0, v0), at(u1, v0), at(u0, v1), at(u1, v1)];
              // (on the city street space's outline over the slab: the piece paved like the street around it, no grass
              // squares in the asphalt at the parkway barrier's foot - the Austin St bore, Kew Gardens, 2 490 m)
              const streetAt = (x: number, z: number, y: number) => {
                for (const [dx, dz] of EARTH_STREET_PROBE) {
                  const h = field.underDrawn(x + dx, z + dz, true);
                  if (h !== undefined && Math.abs(h - y) < EARTH_TOL) return h;
                }
                return undefined;
              };
              // (and by a survey plaza's paving: the street's asphalt, no grass patch on top of the portal, Austin St)
              const street =
                field.plazaNear(mx, mz) !== undefined ||
                [[mx, my, mz], ...corners].some(
                  ([x, y, z]) => streetAt(x, z, y) !== undefined,
                );
              const floors = [
                floorAt(u0, v0),
                floorAt(u1, v0),
                floorAt(u0, v1),
                floorAt(u1, v1),
              ];
              const paved = corners.map(([x, y, z]) =>
                field.pavedByOther(x, z, y, w, 0, EARTH_TOL),
              );
              if (paved.every(Boolean)) continue;
              if (
                !paved.some(Boolean) &&
                field.pavedByOther(mx, mz, my, w, 0.2, EARTH_TOL) !== undefined
              )
                continue;
              // (a corner on a carriageway's pavement moves out across it onto its edge line, at most at its level: the
              // grass ends on the road's own edge, no saw teeth of grid cells along it - Wesley Way, 2 575 m)
              const acc = tiles.at(street ? 'underRoad' : 'lawn', mx, mz);
              const tex = street ? TEX : 4;
              const [a, b, cc, d] = corners.map(([x, y, z], k) => {
                const o = paved[k];
                const p =
                  o &&
                  net.nearLines(x, z, 40, near, (q) => q !== o).get(o.index);
                if (!o || !p) {
                  // (beside a carriageway: no higher than a slope up from its edge, the earth's rise to the bank
                  // behind it one smooth ramp - no dark teeth of grid pieces dropping from the bank to the edge)
                  const v = field.pavedByOther(
                    x,
                    z,
                    y,
                    w,
                    EARTH_RAMP_W,
                    EARTH_TOL,
                  );
                  const pv =
                    v &&
                    net.nearLines(x, z, 40, near, (q) => q !== v).get(v.index);
                  let yv = y;
                  if (v && pv) {
                    const sd = pv.t >= 0 ? 1 : -1;
                    const pave = sd > 0 ? v.sec.paveL : v.sec.paveR;
                    const out = Math.max(
                      0,
                      sd *
                        (worldT(v, pv.i, pv.f, pv.t) -
                          worldT(v, pv.i, pv.f, sd * pave)),
                    );
                    yv = Math.min(
                      y,
                      Math.max(
                        floors[k],
                        net.surfaceAt(v, pv.i, pv.f, sd * pave) +
                          EARTH_RAMP * out,
                      ),
                    );
                  }
                  if (street) yv = Math.min(yv, streetAt(x, z, yv) ?? yv);
                  return acc.v(x, yv, z, x / tex, z / tex);
                }
                const sd = p.t >= 0 ? 1 : -1;
                const pave = sd > 0 ? o.sec.paveL : o.sec.paveR;
                // (in world metres: the projection's lateral is the section's on a way narrowed or widened by `k`)
                const dt =
                  worldT(o, p.i, p.f, sd * pave) - worldT(o, p.i, p.f, p.t);
                const j = Math.min(o.al.n - 1, p.i);
                const ex = x + o.al.tz[j] * dt;
                const ez = z - o.al.tx[j] * dt;
                const ey = Math.min(y, net.surfaceAt(o, p.i, p.f, sd * pave));
                return acc.v(ex, ey, ez, ex / tex, ez / tex);
              });
              acc.quad(a, b, cc, d);
            }
        }
    // headwalls: from the roof up to the slab top, across the cut; a parapet on top only where no road runs over
    // the portal's end (a headwall never cuts into the street above)
    // (a tunnel with its own record: one straight headwall across all its bores, on the stage road's portal line at
    // one coping level, in the record's material - Queens Blvd: one coursed-stone wall over both carriageways)
    for (const i of [i0, i1]) {
      const fr = frameAt(w, w.al.s[i]);
      const y = net.surfaceAt(w, fr.i, fr.f, 0);
      const rec = net.tunnelAt(w, i);
      const line = rec?.headwall ? portalLine(net, fr.x, fr.z) : undefined;
      const slabTop = line ? line.top : w.slab[i];
      const look = rec?.headwall ?? w.tpl.deck;
      const mat = look === 'stone' ? p.stone : p.conc;
      const col = look === 'stone' ? STONE : CONC;
      const pts: { x: number; z: number; bot: number; top: number }[] = [];
      const para: typeof pts = [];
      for (let t = -edgeR - 0.6; t <= edgeL + 0.61; t += 1) {
        let [x, z] = lat(fr, t);
        if (line) {
          const d = (x - line.x) * line.tx + (z - line.z) * line.tz;
          x -= line.tx * d;
          z -= line.tz * d;
        }
        pts.push({
          x,
          z,
          bot: y + w.tpl.clearance + 0.4 - net.girderAt(w, i),
          top: under(x, z, slabTop),
        });
        const over = field.top(x, z);
        // (a tunnel's own headwall is one straight coping across its bores, nothing on top: drive video s05 0:45-0:48)
        const open = !line && (!over || Math.abs(over.h - slabTop) > 0.6);
        if (open)
          para.push({
            x,
            z,
            bot: slabTop - 0.02,
            top: slabTop + PARAPET_H,
          });
        else if (para.length > 1) {
          mat.wall(para, col);
          para.length = 0;
        } else para.length = 0;
      }
      if (para.length > 1) mat.wall(para, col);
      mat.wall(pts, col);
      // (on a tunnel's own headwall the street's chain-link fence stands on the coping, as on the street bridges over
      // the parkway: Queens Blvd)
      if (line && pts.length >= 2) {
        const a = pts[0];
        const b = pts[pts.length - 1];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const tx = (b.x - a.x) / l;
        const tz = (b.z - a.z) / l;
        chainLink(
          p,
          pts.map((q) => ({
            x: q.x,
            z: q.z,
            y: q.top,
            tx,
            tz,
            d: (q.x - a.x) * tx + (q.z - a.z) * tz,
            hw: 0,
          })),
          0,
          0,
          HEADWALL_FENCE_H,
        );
      }
      portalPlates(net, w, i, i0, i1, fr, y, midT, parts, line);
    }
  }
}

/** Sample i of bore `w` lies past its tunnel's own headwall line (the bore runs on beyond the portal in OSM). */
/** Where way `w` crosses its tunnel's portal line between samples a and b (m along w), if it does. */
function portalCross(
  net: Network,
  w: Way,
  a: number,
  b: number,
): number | undefined {
  const j = net.tunnelAt(w, a)?.headwall ? a : b;
  const line = portalLine(net, w.al.x[j], w.al.z[j]);
  if (!line) return undefined;
  const d = (s: number) => {
    const fr = frameAt(w, s);
    return (fr.x - line.x) * line.tx + (fr.z - line.z) * line.tz;
  };
  let lo = w.al.s[a];
  let hi = w.al.s[b];
  const dl = d(lo);
  if (Math.sign(dl) === Math.sign(d(hi))) return undefined;
  for (let k = 0; k < 20; k++) {
    const m = (lo + hi) / 2;
    if (Math.sign(d(m)) === Math.sign(dl)) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
function pastHeadwall(net: Network, w: Way, i: number): boolean {
  if (w.st[i] !== ST_TUNNEL || !net.tunnelAt(w, i)?.headwall) return false;
  const line = portalLine(net, w.al.x[i], w.al.z[i]);
  if (!line) return false;
  const d = (w.al.x[i] - line.x) * line.tx + (w.al.z[i] - line.z) * line.tz;
  return d * line.inward < 0;
}

/**
 * The stage road's portal nearest to (x, z) within PORTAL_LINE_REACH m along: the point and direction of the line a
 * tunnel's own headwall stands on, and its coping level (the stage bore's slab top there).
 */
/** The stage road's tunnel runs (asked for every street space point: the network is final by the mesh build). */
const tunnelRuns = new WeakMap<Way, [number, number][]>();
/**
 * Point (x, z) of a bore's slab at frame fr, out past the stage's portal line over the open cut: slid back along the
 * road onto that line. A road of the hall meeting the skewed headwall at its own station put its slab top's end out
 * past the fence in steps, one per road (Queens Blvd west hall portal).
 */
function toPortal(
  net: Network,
  fr: Frame,
  x: number,
  z: number,
): [number, number] {
  const line = portalLine(net, x, z);
  if (!line) return [x, z];
  const along =
    -((x - line.x) * line.tx + (z - line.z) * line.tz) * line.inward;
  const d = (fr.tx * line.tx + fr.tz * line.tz) * line.inward;
  if (along <= 0 || Math.abs(d) < 0.3) return [x, z];
  const u = along / d;
  return [x + fr.tx * u, z + fr.tz * u];
}

function portalLine(
  net: Network,
  x: number,
  z: number,
):
  | {
      x: number;
      z: number;
      tx: number;
      tz: number;
      top: number;
      /** +1 / -1: the bore lies ahead of / behind the line along (tx, tz). */
      inward: number;
    }
  | undefined {
  const st = net.stage;
  if (!st.slab) return undefined;
  let best:
    | {
        x: number;
        z: number;
        tx: number;
        tz: number;
        top: number;
        inward: number;
      }
    | undefined;
  let bestD = PORTAL_LINE_REACH;
  let runs = tunnelRuns.get(st);
  if (!runs) tunnelRuns.set(st, (runs = runsOf(st.st, ST_TUNNEL)));
  for (const run of runs)
    for (const j of run) {
      const d = Math.abs(
        (x - st.al.x[j]) * st.al.tx[j] + (z - st.al.z[j]) * st.al.tz[j],
      );
      if (d >= bestD || Math.hypot(x - st.al.x[j], z - st.al.z[j]) > 40)
        continue;
      bestD = d;
      best = {
        x: st.al.x[j],
        z: st.al.z[j],
        tx: st.al.tx[j],
        tz: st.al.tz[j],
        top: st.slab[j],
        inward: j === run[0] ? 1 : -1,
      };
    }
  return best;
}

/**
 * What the plates on bore `w`'s headwall at sample i (i0 or i1 of its run) say, undefined where it has none (a one-way
 * bore's exit end, a headwall too low): the street the structure carries - the widest named one over the bore (Queens
 * Blvd, not a side street at a portal) - and the clearance under the girders (feet-inches).
 */
export function portalPlateText(
  net: Network,
  w: Way,
  i: number,
  i0: number,
  i1: number,
): { name?: string; clearance: string } | undefined {
  if (i !== i0 && (w.oneway || w.stage)) return undefined;
  const y = net.surfaceAt(w, i, 0, 0);
  const girder = net.girderAt(w, i);
  const bot = y + w.tpl.clearance + 0.4 - girder;
  if ((w.slab?.[i] ?? bot) - bot < 0.75) return undefined;
  let name: string | undefined;
  let best = 0;
  for (const c of net.crossings) {
    if (c.lower !== w || !c.upper.name) continue;
    if (c.sL < w.al.s[i0] - 10 || c.sL > w.al.s[i1] + 10) continue;
    const wide = c.upper.sec.footL + c.upper.sec.footR;
    if (wide > best) {
      best = wide;
      name = c.upper.name;
    }
  }
  return { name, clearance: feetInches(w.tpl.clearance - girder + 0.4) };
}

/**
 * The plates on a portal headwall, facing the drivers who enter the bore there (v1 `portals.ts` / bridge-mesh: drive
 * video, Queens Blvd 5:26-5:27): the green name plate of the street over the portal over the left lane, the white
 * clearance plate (to the girders) over the right one. A one-way bore has them at its entry end only.
 */
/** A bore's end this far (m) from its tunnel's straight headwall has no plates. */
const PLATE_OFF_LINE = 2;
/** Name plate centre past the left clearance plate's centre (m): half of each plate + 0.3 m. */
const NAME_BESIDE = 0.48 + 1.1 + 0.3;

function portalPlates(
  net: Network,
  w: Way,
  i: number,
  i0: number,
  i1: number,
  fr: Frame,
  y: number,
  midT: number,
  parts: Parts,
  line?: { x: number; z: number; tx: number; tz: number },
): void {
  const entry = i === i0;
  const text = portalPlateText(net, w, i, i0, i1);
  if (!text) return;
  const { name, clearance } = text;
  const bot = y + w.tpl.clearance + 0.4 - net.girderAt(w, i);
  const head = (w.slab?.[i] ?? bot) - bot;
  // facing out of the bore, towards the drivers approaching this end
  const out = entry ? -1 : 1;
  const nx = fr.tx * out;
  const nz = fr.tz * out;
  const py = bot + Math.min(0.55, head / 2);
  // the drivers' left / right: lateral +t is left of the way's direction (entry); the exit end is seen the other way
  // (on a tunnel's one straight headwall: on that wall's face; a bore whose own end lies back inside the hall, away
  // from that face, has none - nobody sees its end, only the plate's back from the portal)
  if (line) {
    const [x, z] = lat(fr, midT);
    if (
      Math.abs((x - line.x) * line.tx + (z - line.z) * line.tz) > PLATE_OFF_LINE
    )
      return;
  }
  const side = (t: number) => {
    let [x, z] = lat(fr, midT + t * -out);
    if (line) {
      const d = (x - line.x) * line.tx + (z - line.z) * line.tz;
      x -= line.tx * d;
      z -= line.tz * d;
    }
    return [x + nx * 0.09, z + nz * 0.09] as const;
  };
  // (the map's own plates for this carriageway's entry, `tunnels` entryPlates: a clearance over each lane)
  const own = net
    .tunnelAt(w, i)
    ?.entryPlates?.find((r) =>
      r.carriageway === 'stage'
        ? !!w.stage
        : !w.stage && /^(motorway|trunk)$/.test(w.kind),
    );
  const plates: [number, string][] = own
    ? [
        [-1.7, own.clearances[1]],
        [0.9, own.clearances[0]],
      ]
    : [[-1.7, clearance]];
  for (const [t, text] of plates) {
    const [cx, cz] = side(t);
    parts.plates.add(
      clearancePlateTexture(text),
      cx,
      py,
      cz,
      nx,
      nz,
      0.96,
      0.6,
    );
  }
  if (name) {
    let [ax, az] = side(1.9);
    if (own) {
      // beside the left lane's plate on the wall's face (a skewed bore's lateral is foreshortened on that face)
      const [lx, lz] = side(0.9);
      const [rx, rz] = side(-1.7);
      const d = Math.hypot(lx - rx, lz - rz) || 1;
      ax = lx + ((lx - rx) / d) * NAME_BESIDE;
      az = lz + ((lz - rz) / d) * NAME_BESIDE;
    }
    parts.plates.add(namePlateTexture(name), ax, py, az, nx, nz, 2.2, 0.55);
  }
}

// --- barriers --------------------------------------------------------------------------------------------------------------

/**
 * The structure of way `w`'s deck run [i0, i1] along it (m): to the deck's own ends, under a junction's pavement too,
 * where a road passes under that end (a skewed bridge's junction stands on it, not on the air over the road beneath -
 * Myrtle Ave at 82nd Ave), else to the junction cuts. Undefined when under 2 m.
 */
export function deckSpan(
  net: Network,
  field: NetField,
  w: Way,
  i0: number,
  i1: number,
): [number, number] | undefined {
  const L = w.al.length;
  const e0 = Math.max(0, w.al.s[i0] - (i0 > 0 ? 1 : 0));
  const e1 = Math.min(L, w.al.s[i1] + (i1 < w.al.n - 1 ? 1 : 0));
  const ed = net.deckEdges(w);
  const spans = (a: number, b: number): boolean => {
    for (let s = a; s <= b; s += 1) {
      const fr = frameAt(w, s);
      const y = net.surfaceAt(w, fr.i, fr.f, 0);
      for (const t of [-(ed?.[1] ?? w.sec.footR), 0, ed?.[0] ?? w.sec.footL])
        if (field.top(...lat(fr, t), y - 3)) return true;
    }
    return false;
  };
  const s0 = e0 < w.cut0 && spans(e0, w.cut0) ? e0 : Math.max(w.cut0, e0);
  const s1 =
    e1 > L - w.cut1 && spans(L - w.cut1, e1) ? e1 : Math.min(L - w.cut1, e1);
  return s1 - s0 < 2 ? undefined : [s0, s1];
}

/**
 * A deck's parapet runs on one side within its structure [s0, s1] (`deckSpan`): past a junction's cut too, where the
 * structure runs on over a road beneath (Myrtle Ave's railing along the whole girder), open where the junction or a
 * street leaves that side at the deck's level. The mesh and the colliders share it.
 */
export function deckParapetRuns(
  net: Network,
  field: NetField,
  w: Way,
  side: 0 | 1,
  i0: number,
  i1: number,
  s0: number,
  s1: number,
): [number, number][] {
  const L = w.al.length;
  const sg = side === 0 ? 1 : -1;
  const foot = side === 0 ? w.sec.footL : w.sec.footR;
  const edge = Math.max(foot + PARAPET_OUT, net.deckEdges(w)?.[side] ?? 0);
  const runs: [number, number][] = [];
  for (const [a, b] of parapetRuns(net, field, w, side, i0, i1, true, true)) {
    const c0 = Math.max(a, s0);
    const c1 = Math.min(b, s1);
    if (c1 - c0 < 2) continue;
    const n = Math.ceil(c1 - c0);
    let r0 = -1;
    let prev = c0;
    for (let k = 0; k <= n + 1; k++) {
      const sv = c0 + ((c1 - c0) * Math.min(k, n)) / n;
      let ok = k <= n;
      if (ok && (sv < w.cut0 || sv > L - w.cut1)) {
        const fr = frameAt(w, sv);
        const h = net.surfaceAt(w, fr.i, fr.f, sg * foot);
        const hit = field.top(...lat(fr, sg * (edge + 0.6)), h + 1);
        if (hit && Math.abs(hit.h - h) < 1.5) ok = false;
      }
      if (ok && r0 < 0) r0 = sv;
      if (!ok && r0 >= 0) {
        if (prev - r0 >= 2) runs.push([r0, prev]);
        r0 = -1;
      }
      prev = sv;
    }
  }
  return runs;
}

/**
 * Where a deck's parapet stands on one side: the deck's samples, not where another road runs alongside at its level
 * (`alongside` false: where its edge is, the fascia - open only on a decked median; `uncut`: to the deck's own ends,
 * under a junction's pavement too).
 */
export function parapetRuns(
  net: Network,
  field: NetField,
  w: Way,
  side: 0 | 1,
  i0: number,
  i1: number,
  alongside = true,
  uncut = false,
): [number, number][] {
  const sg = side === 0 ? 1 : -1;
  const foot = side === 0 ? w.sec.footL : w.sec.footR;
  const t = sg * (foot + 0.3);
  const L = w.al.length;
  const out: [number, number][] = [];
  let a = -1;
  for (let i = i0; i <= i1 + 1; i++) {
    // (twin carriageway decks: no edge on the median side, the median slab carries on - `medianDecks`)
    let ok = i <= i1 && !net.innerDeckOf(w, i, side);
    if (ok && alongside) {
      const x = w.al.x[i] + w.al.tz[i] * worldT(w, i, 0, t);
      const z = w.al.z[i] - w.al.tx[i] * worldT(w, i, 0, t);
      const h = net.surfaceAt(w, i, 0, sg * foot);
      if (field.pavedByOther(x, z, h, w, 0.8, 3)) ok = false;
    }
    if (ok && a < 0) a = i;
    if (!ok && a >= 0) {
      const s0 = Math.max(
        uncut ? 0 : w.cut0,
        w.al.s[a] - (a === i0 && a > 0 ? 1 : 0),
      );
      const s1 = Math.min(
        uncut ? L : L - w.cut1,
        w.al.s[i - 1] + (i - 1 === i1 && i1 < w.al.n - 1 ? 1 : 0),
      );
      if (s1 - s0 >= 2) out.push([s0, s1]);
      a = -1;
    }
  }
  return out;
}

/** Where a way's barrier stands on one side: [from, to] arc lengths (no deck, no wall, no road alongside, no junction). */
/**
 * A pier across the deck at `fr` (half length `hn`, soffit `top`) stands clear of every road beneath, along its whole
 * length: no pavement anywhere between the land and the soffit.
 */
export function pierClear(
  field: NetField,
  w: Way,
  fr: { x: number; z: number; tx: number; tz: number },
  hn: number,
  top: number,
): boolean {
  for (const v of [-hn, -hn / 2, 0, hn / 2, hn]) {
    const x = fr.x + fr.tz * v;
    const z = fr.z - fr.tx * v;
    const g = field.ground(x, z);
    if (field.pavedByOther(x, z, (g + top) / 2, w, 1.5, (top - g) / 2 + 1.2))
      return false;
  }
  return true;
}

/** A German rail opens this far (m) either side of a side road's pavement where it meets the stage road. */
const DE_MOUTH = 3.5;
/**
 * Where a German rail (`railStyle` 'de') on the stage road opens for the side roads and tracks meeting it on side `side`:
 * [from, to] m along `w`, the side road's pavement and DE_MOUTH m either side (the rails' ends lower into the ground on
 * both sides of the mouth). Other rail styles run on as before.
 */
function railMouths(net: Network, w: Way, side: 0 | 1): [number, number][] {
  if (w.tpl.railStyle !== 'de' || !w.stage) return [];
  const out: [number, number][] = [];
  const al = w.al;
  for (const nd of net.nodes.values()) {
    if (nd.stage < 0) continue;
    for (const e of nd.ends) {
      const o = e.way;
      if (o === w || o.internal || o.stage) continue;
      // (the node's place on w: its nearest sample, within the road's width)
      let bi = -1;
      let bd = Infinity;
      for (let i = 0; i < al.n; i++) {
        const d = Math.hypot(al.x[i] - nd.x, al.z[i] - nd.z);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      }
      if (bi < 0 || bd > w.sec.paveL + w.sec.paveR + 2) continue;
      // (the side it leaves to: + = left of w, as the lateral t)
      const k = e.atEnd ? Math.max(0, o.al.n - 6) : Math.min(o.al.n - 1, 5);
      const dx = o.al.x[k] - nd.x;
      const dz = o.al.z[k] - nd.z;
      const lat = dx * al.tz[bi] - dz * al.tx[bi];
      if ((lat >= 0 ? 0 : 1) !== side) continue;
      // (a skewed road's mouth is longer along the stage)
      const sin = Math.max(0.35, Math.abs(lat) / (Math.hypot(dx, dz) || 1));
      const half = (o.sec.paveL + o.sec.paveR) / 2 / sin + DE_MOUTH;
      out.push([al.s[bi] - half, al.s[bi] + half]);
    }
  }
  return out;
}

export function barrierRuns(
  net: Network,
  field: NetField,
  w: Way,
  side: 0 | 1,
  atCutWall = false,
  minLen = 6,
): [number, number][] {
  const kind = atCutWall
    ? (w.tpl.cutBarrier ?? net.rampBarrier(w))
    : w.sec.barrier[side];
  if (!kind || w.internal) return [];
  if (side === 0 && !atCutWall && w.tpl.sharedMedian)
    minLen = Math.max(minLen, SHARED_MEDIAN_MIN);
  const sg = side === 0 ? 1 : -1;
  const t = sg * ((side === 0 ? w.sec.paveL : w.sec.paveR) + BARRIER_OFF);
  const L = w.al.length;
  const ok: boolean[] = [];
  const foot = side === 0 ? w.sec.footL : w.sec.footR;
  // (where the way carries straight on into the next piece the run goes up to its end: one line across the joint)
  const joint0 = net.nodes.get(w.nodes[0])?.kind === 'joint' && !w.merge0;
  const joint1 = net.nodes.get(w.nodes[1])?.kind === 'joint' && !w.merge1;
  const mouths = !atCutWall ? railMouths(net, w, side) : [];
  for (let i = 0; i < w.al.n; i++) {
    const s = w.al.s[i];
    if (mouths.some(([a, b]) => s > a && s < b)) {
      ok.push(false);
      continue;
    }
    // on a deck the parapet is the barrier - except where another road runs alongside (the parapet opens there: two
    // carriageway decks side by side keep their median barrier)
    // (the median barrier runs on over a decked median: twin decks are one structure)
    let deckOk =
      w.st[i] !== ST_DECK ||
      (side === 1 && !atCutWall && net.outerBarrier(w, i) === 'jersey') ||
      (side === 0 && !atCutWall && net.medianDeckOf(w, i));
    if (!deckOk) {
      const tp = sg * (foot + 0.3);
      const px = w.al.x[i] + w.al.tz[i] * worldT(w, i, 0, tp);
      const pz = w.al.z[i] - w.al.tx[i] * worldT(w, i, 0, tp);
      deckOk = !!field.pavedByOther(
        px,
        pz,
        net.surfaceAt(w, i, 0, sg * foot),
        w,
        0.8,
        3,
      );
    }
    let good =
      deckOk &&
      (atCutWall
        ? w.wall[side][i] === WALL_CUT
        : w.wall[side][i] === 0 ||
          jerseyOnFill(net, w, side, i) ||
          net.edgeWallAt(w, i, side)) &&
      (joint0 || s > w.cut0 + 1) &&
      (joint1 || s < L - w.cut1 - 1) &&
      !(w.merge0 && s < net.rampRailFrom(w)) &&
      !(w.merge1 && L - s < net.rampRailTo(w));
    if (good) {
      const x = w.al.x[i] + w.al.tz[i] * worldT(w, i, 0, t);
      const z = w.al.z[i] - w.al.tx[i] * worldT(w, i, 0, t);
      const h = net.surfaceAt(w, i, 0, t);
      // open where a ramp merges in / out, or where the roadway alongside outranks this one (its barrier stands in
      // the gap); a painted gore alongside opens it too, up to the gore's end (the aerial photos: the hatching lies on
      // one pavement with the main road, the barrier starts behind it) (in a hall the lane wall beside it is not
      // built: the barrier runs on through, `hallLane`)
      const o = field.pavedByOther(x, z, h, w, 1.2, 3);
      // never across another road's pavement (a street crossing it at grade, a ramp's end under it): it would block
      // the lanes - a street running alongside whose edge only grazes the line keeps it (Union Tpke beside the
      // parkway west of Queens Blvd: one barrier between the two)
      // (and a street's pavement reaching over a limited-access road's barrier line is a junction beside or under it,
      // never an opening: the 2024 aerial photo at Union Tpke, 7 080-7 095, the barrier unbroken past the junction)
      const on = field.pavedByOther(x, z, h, w, 0, 3, false);
      // (a shared median: the higher road close beside has the barrier between them)
      const shared =
        side === 0 &&
        !atCutWall &&
        w.tpl.sharedMedian &&
        field.pavedByOther(x, z, h, w, SHARED_MEDIAN_REACH, 3);
      if (shared && shared.tpl.rank > w.tpl.rank) good = false;
      else if (on && !alongside(net, w, i, on, x, z) && !streetBeside(w, on))
        good = false;
      else if (o) {
        const merging = o.into.includes(w) || w.into.includes(o);
        const outranked = o.tpl.rank > w.tpl.rank;
        // (one roadbed with it: the painted gore between them, no barrier - `Network.sharedRoadbed`)
        if (merging || outranked || net.sharedRoadbed(w, o)) good = false;
      }
    }
    ok.push(good);
  }
  const out: [number, number][] = [];
  let a = -1;
  for (let i = 0; i <= ok.length; i++) {
    if (i < ok.length && ok[i]) {
      if (a < 0) a = i;
    } else if (a >= 0) {
      // (a run ending at a deck's parapet reaches into it: no gap between the parapet's end and the barrier's)
      let s0 =
        w.al.s[a] - (a > 0 && w.st[a - 1] === ST_DECK ? DECK_BARRIER_LAP : 0);
      let s1 =
        w.al.s[i - 1] +
        (i < w.al.n && w.st[i] === ST_DECK ? DECK_BARRIER_LAP : 0);
      // (on over a handover to the Jersey of the carriageway beside: `medianHandover`)
      if (side === 0 && !atCutWall)
        for (const [f, t] of w.medianLead ?? []) {
          if (Math.abs(t - s0) < 1e-6) s0 = f;
          if (Math.abs(f - s1) < 1e-6) s1 = t;
        }
      if (s1 - s0 >= minLen) out.push([s0, s1]);
      a = -1;
    }
  }
  // (an on-ramp whose rail the map runs on to the merge, `rampRails` to 0: on to its very end - or to its deck's
  // Jersey - where the road's own barrier takes over - the merging pavement beside it opened its last metres,
  // westbound video 6:30-6:31: the W-beam runs into the bridge Jersey)
  const last = out[out.length - 1];
  if (
    last &&
    !atCutWall &&
    w.merge1 &&
    net.rampRailTo(w) === 0 &&
    L - last[1] < RAMP_RAIL_END &&
    !w.st.some(
      (st, i) =>
        st === ST_DECK &&
        w.al.s[i] > last[1] &&
        !(side === 1 && net.outerBarrier(w, i) === 'jersey'),
    )
  )
    last[1] = L;
  return out;
}

/** An on-ramp's rail run on to the merge (`rampRails` to 0) reaches its end from this close (m). */
const RAMP_RAIL_END = 12;

/** How far apart (m along) the stage's median Jersey end and the end of the Jersey beside it may be: `medianHandover`. */
const HANDOVER_GAP = 12;
/** ... and how far its line may step out to meet it, past BARRIER_OFF (m). */
const HANDOVER_OUT = 2.5;
/** The stage's Jersey eases from the handover point onto its own line over this far (m). */
const HANDOVER_EASE = 20;
/** ... starting this far into the other's end (m). */
const HANDOVER_LAP = 0.3;

/**
 * Where the stage road's median Jersey starts or ends a few metres from the end of another carriageway's left Jersey
 * (the parkway's start: a carriageway merging in from the left keeps the stage's line open, the Jersey beside it ends
 * where that paving reaches the stage), the stage's Jersey runs on to that end and eases out to its line: one barrier,
 * never a hole and a sideways step between two ends. Sets `Way.medianLead` and `Way.medianBar` on the stage. Run once,
 * after the walls are decided (`barrierRuns` reads them).
 */
export function medianHandover(net: Network, field: NetField): void {
  const st = net.stage;
  if (st?.sec.barrier[0] !== 'jersey') return;
  const al = st.al;
  const pave = (i: number) => Math.abs(worldT(st, i, 0, st.sec.paveL));
  const near = new Map<number, Projection>();
  const runs = barrierRuns(net, field, st, 0);
  const ends: { s: number; dir: -1 | 1 }[] = [];
  for (const [a, b] of runs) ends.push({ s: a, dir: -1 }, { s: b, dir: 1 });
  const others = new Map<Way, [number, number][]>();
  const lead: [number, number][] = [];
  let m = st.medianBar;
  for (const end of ends) {
    const i0 = Math.min(al.n - 1, sampleAt(al, end.s));
    const px = al.x[i0];
    const pz = al.z[i0];
    let best: { s: number; d: number; q: Way; qs: number } | undefined;
    net.nearLines(
      px,
      pz,
      HANDOVER_GAP + 15,
      near,
      (q) => q.stage || q.internal || !q.sec.barrier[0],
    );
    for (const qi of near.keys()) {
      const q = net.ways[qi];
      let qr = others.get(q);
      if (!qr) others.set(q, (qr = barrierRuns(net, field, q, 0)));
      for (const [qa, qb] of qr)
        for (const qs of [qa, qb]) {
          const j = Math.min(q.al.n - 2, sampleAt(q.al, qs));
          const f = Math.min(
            1,
            Math.max(0, (qs - q.al.s[j]) / (q.al.s[j + 1] - q.al.s[j] || 1)),
          );
          const [cx, cz] = [
            q.al.x[j] + (q.al.x[j + 1] - q.al.x[j]) * f,
            q.al.z[j] + (q.al.z[j + 1] - q.al.z[j]) * f,
          ];
          const lq =
            Math.abs(worldT(q, j, f, q.sec.paveL)) + barrierOff(q, 0, j, f);
          const qx = cx + q.al.tz[j] * lq;
          const qz = cz - q.al.tx[j] * lq;
          // that end on the stage: along it behind our start (ahead of our end), on its left, a step out from our line
          const sp = net
            .nearLines(qx, qz, 15, new Map(), (o) => o !== st)
            .get(st.index);
          if (!sp) continue;
          const ds = (sp.s - end.s) * end.dir;
          if (ds < 0.5 || ds > HANDOVER_GAP) continue;
          const d = worldT(st, sp.i, sp.f, sp.t) - pave(sp.i);
          if (d < BARRIER_OFF - 0.2 || d > BARRIER_OFF + HANDOVER_OUT) continue;
          if (!best || Math.abs(ds) < Math.abs(best.s - end.s))
            best = { s: sp.s, d, q, qs };
        }
    }
    if (!best) continue;
    m ??= new Float64Array(al.n).fill(BARRIER_OFF);
    // the line from the handover point onto the stage's own: d there, easing to its offset HANDOVER_EASE on
    const sE = end.s - end.dir * HANDOVER_EASE;
    const iE = Math.min(al.n - 1, Math.max(0, sampleAt(al, sE)));
    const dE = m[iE];
    const lo = Math.min(best.s, sE);
    const hi = Math.max(best.s, sE);
    for (let i = 0; i < al.n; i++) {
      const s = al.s[i];
      if (s < lo - 2 || s > hi) continue;
      const u = Math.min(1, Math.max(0, (s - best.s) / (sE - best.s)));
      m[i] = best.d + (dE - best.d) * u;
    }
    // (a little into the other's end: no light between the two on the curve)
    const s2 = best.s + end.dir * HANDOVER_LAP;
    lead.push(end.dir < 0 ? [s2, end.s] : [end.s, s2]);
    (st.barrierJoin ??= []).push(s2);
    (best.q.barrierJoin ??= []).push(best.qs);
  }
  if (!lead.length) return;
  st.medianBar = m;
  st.medianLead = lead;
}

/**
 * The map's Jersey on the outer side (`wallStyles` barrier) over a fill wall: the barrier runs on along it (one line
 * from the bank onto the deck, not a fill-wall parapet between two Jersey ends: 82nd Rd, video 3:50-3:53), the wall
 * under it a low edge beam.
 */
function jerseyOnFill(net: Network, w: Way, side: 0 | 1, i: number): boolean {
  return (
    side === 1 &&
    w.wall[side][i] === WALL_FILL &&
    net.outerBarrier(w, i) === 'jersey'
  );
}

/** Street o's pavement next to limited-access road w is never an at-grade crossing of it (only ramps meet it). */
function streetBeside(w: Way, o: Way): boolean {
  return (
    isLimited(w) &&
    !isLimited(o) &&
    !/_link$/.test(o.kind) &&
    !o.into.includes(w) &&
    !w.into.includes(o)
  );
}

/** Way o runs alongside w at w's sample i (near (x, z)): parallel to it and not merging into or out of it. */
function alongside(
  net: Network,
  w: Way,
  i: number,
  o: Way,
  x: number,
  z: number,
): boolean {
  if (o.into.includes(w) || w.into.includes(o)) return false;
  const p = net.nearLines(x, z, 40, ALONGSIDE_NEAR).get(o.index);
  if (!p) return false;
  const dot = w.al.tx[i] * o.al.tx[p.i] + w.al.tz[i] * o.al.tz[p.i];
  return Math.abs(dot) > ALONGSIDE_COS;
}
const ALONGSIDE_NEAR = new Map<number, Projection>();
const ALONGSIDE_COS = 0.97;

/**
 * The barrier runs of a way's side and their kind: the section's barrier where no wall stands, and the template's
 * `cutBarrier` along its cut walls (the drive videos: a concrete barrier at the foot of the parkway's stone walls).
 */
export function barrierPlan(
  net: Network,
  field: NetField,
  w: Way,
  side: 0 | 1,
): { kind: string; runs: [number, number][] }[] {
  const byKind = new Map<string, [number, number][]>();
  const add = (k: string, a: number, b: number) => {
    if (b - a <= 0) return;
    if (!byKind.has(k)) byKind.set(k, []);
    byKind.get(k)!.push([a, b]);
  };
  const kind = w.sec.barrier[side];
  if (kind)
    // the outer side: the map's barrier for that stretch (`wallStyles` barrier), split where it changes
    for (const [s0, s1] of barrierRuns(net, field, w, side, false, 0)) {
      const kindAt = (s: number) =>
        (side === 1
          ? (net.outerBarrier(w, sampleAt(w.al, s)) ?? net.rampBarrier(w))
          : undefined) ?? kind;
      let a = s0;
      let k = kindAt(s0);
      for (const s of rowsBetween(w, s0, s1)) {
        const kk = kindAt(s);
        if (kk === k) continue;
        add(k, a, s);
        a = s;
        k = kk;
      }
      add(k, a, s1);
    }
  const cutKind = w.tpl.cutBarrier ?? net.rampBarrier(w);
  if (cutKind)
    // along the cut walls: the map's barrier at the wall's foot for that stretch (`wallStyles` cutBarrier), split where
    // it changes
    for (const [s0, s1] of barrierRuns(net, field, w, side, true, 0)) {
      const kindAt = (s: number) =>
        net.cutBarrierAt(w, sampleAt(w.al, s)) ?? cutKind;
      let a = s0;
      let k = kindAt(s0);
      for (const s of rowsBetween(w, s0, s1)) {
        const kk = kindAt(s);
        if (kk === k) continue;
        add(k, a, s);
        a = s;
        k = kk;
      }
      add(k, a, s1);
    }
  // the map's dividers (`divider` patches): a Jersey there, in place of whatever else that side had
  const div = net.dividerRuns(w, side);
  if (div.length) {
    for (const [k, pieces] of byKind)
      byKind.set(
        k,
        pieces.flatMap(([a, b]) => {
          let segs: [number, number][] = [[a, b]];
          for (const [c, d] of div)
            segs = segs.flatMap(([p, q]): [number, number][] =>
              q <= c || p >= d
                ? [[p, q]]
                : [
                    ...(p < c ? [[p, c] as [number, number]] : []),
                    ...(q > d ? [[d, q] as [number, number]] : []),
                  ],
            );
          return segs;
        }),
      );
    for (const [a, b] of div) add('jersey', a, b);
  }
  // one line where a run along a wall and one past it meet (a sample apart): no hole and no two ends between them
  const out: { kind: string; runs: [number, number][] }[] = [];
  for (const [k, pieces] of byKind) {
    if (k === 'none') continue;
    pieces.sort((p, q) => p[0] - q[0]);
    const runs: [number, number][] = [];
    for (const [a, b] of pieces) {
      const last = runs[runs.length - 1];
      if (last && a - last[1] <= BARRIER_JOIN) last[1] = Math.max(last[1], b);
      else runs.push([a, b]);
    }
    const kept = runs.filter(([a, b]) => b - a >= BARRIER_MIN);
    if (kept.length) out.push({ kind: k, runs: kept });
  }
  // where one kind ends just short of the next one's start (the outer rail up to the cut's Jersey): the earlier runs on
  // to it, no gap between them
  const starts = out.flatMap((p) => p.runs.map((r) => r[0]));
  for (const p of out)
    for (const r of p.runs) {
      const next = starts.filter(
        (a) => a > r[1] && a - r[1] <= BARRIER_KIND_JOIN,
      );
      if (next.length) r[1] = Math.min(...next);
    }
  return out;
}

/**
 * The world lateral (m, + = left of w's line, as `lat`) of the centre of w's barrier on `side` at arc length s, where a
 * barrier stands there (`barrierPlan`), else undefined: a sign gantry's post stands on it (overhead-signs.ts).
 */
export function barrierLateral(
  net: Network,
  field: NetField,
  w: Way,
  s: number,
  side: 0 | 1,
  /** Plans already made, by `w.index * 2 + side` (many lookups on the same ways). */
  plans?: Map<number, ReturnType<typeof barrierPlan>>,
): number | undefined {
  return barrierInfo(net, field, w, s, side, plans)?.lat;
}

/** `barrierLateral` and the barrier's kind (`jersey` or a rail kind) at that spot. */
export function barrierInfo(
  net: Network,
  field: NetField,
  w: Way,
  s: number,
  side: 0 | 1,
  plans?: Map<number, ReturnType<typeof barrierPlan>>,
): { lat: number; kind: string } | undefined {
  const key = w.index * 2 + side;
  let plan = plans?.get(key);
  if (!plan) {
    plan = barrierPlan(net, field, w, side);
    plans?.set(key, plan);
  }
  for (const { kind, runs } of plan)
    for (const [a, b] of runs) {
      if (s < a || s > b) continue;
      const fr = frameAt(w, s);
      const sg = side === 0 ? 1 : -1;
      const t =
        sg *
        ((side === 0 ? w.sec.paveL : w.sec.paveR) +
          barrierOff(w, side, fr.i, fr.f));
      return { lat: sideShift(fr, side) + t, kind };
    }
  return undefined;
}

/** The world point (x, z) of the centre of w's barrier on `side` at arc length s (`barrierLateral`), if one stands. */
export function barrierPoint(
  net: Network,
  field: NetField,
  w: Way,
  s: number,
  side: 0 | 1,
): [number, number] | undefined {
  return barrierPointInfo(net, field, w, s, side)?.pt;
}

/** `barrierPoint` and the barrier's kind. */
export function barrierPointInfo(
  net: Network,
  field: NetField,
  w: Way,
  s: number,
  side: 0 | 1,
): { pt: [number, number]; kind: string } | undefined {
  const b = barrierInfo(net, field, w, s, side);
  return b && { pt: lat(frameAt(w, s), b.lat), kind: b.kind };
}

/** A precast Jersey section's model (m along) and a W-beam panel's (two post spacings). */
const JERSEY_PIECE = JERSEY_SEG + JERSEY_LAP;
const RAIL_PIECE = 4;
/** A W-beam panel's middle row off its chord by more than this (m): two short panels there. */
const RAIL_BEND = 0.02;
const pieceRow = (d: number, u: number): Row => ({
  x: d,
  z: 0,
  y: 0,
  tx: 1,
  tz: 0,
  d: u + d,
  hw: 0,
});
/**
 * The Jersey section: v1's profile, its foot band shaded `grime`, a dark joint at both ends and closed end faces; the
 * texture from `u0` m along (the narrow top runs across the tile's top rows, not one row smeared along).
 */
function jerseyModel(grime: number, u0: number): Builder {
  const b = new Builder(4);
  const L = JERSEY_PIECE;
  const rows = [0, JERSEY_JOINT, L - JERSEY_JOINT, L].map((d) =>
    pieceRow(d, u0),
  );
  for (let k = 0; k + 1 < JERSEY.length; k++) {
    const [pa, ya] = JERSEY[k];
    const [pb, yb] = JERSEY[k + 1];
    const f = Math.min(ya, yb) < JERSEY_GRIME_Y ? grime : 1;
    const v0 = b.pos.length / 3;
    b.strip(rows, [pa, ya, 0], [pb, yb, 0], [f, f, f], true, true);
    const top = ya === JERSEY_H && yb === JERSEY_H;
    for (let v = v0; v < b.pos.length / 3; v++) {
      const row = (v - v0) >> 1;
      if (row === 0 || row === rows.length - 1)
        for (let c = 0; c < 3; c++) b.col[v * 3 + c] *= JERSEY_JOINT_SHADE;
      if (top) {
        const o = (v - v0) & 1 ? pb : pa;
        b.uv[v * 2 + 1] = (JERSEY_H - 0.15 + (o - JERSEY[k][0])) / 4;
      }
    }
  }
  // the end faces (the profile, fanned from its middle), each facing out of the section
  const n = JERSEY.length;
  let cy = 0;
  for (const [, y] of JERSEY) cy += y / n;
  for (const [d, out] of [
    [0, -1],
    [L, 1],
  ] as const) {
    const v0 = b.pos.length / 3;
    const shade = JERSEY_JOINT_SHADE * grime;
    b.pos.push(d, cy, 0);
    b.col.push(shade, shade, shade);
    b.uv.push(0, cy / 4);
    for (const [o, y] of JERSEY) {
      b.pos.push(d, y, -o);
      b.col.push(shade, shade, shade);
      b.uv.push(o / 4, y / 4);
    }
    for (let k = 0; k + 1 < n; k++)
      if (out > 0) b.idx.push(v0, v0 + 2 + k, v0 + 1 + k);
      else b.idx.push(v0, v0 + 1 + k, v0 + 2 + k);
  }
  return b;
}
/** German rail (`railStyle` 'de'): the post's centre behind the beam's ribs (m), the ramp at a free end (m long, m
 * down), a delineator cap every this many m, its top over the ground (m), its colours (linear). */
const DE_POST_BACK = 0.25;
/** The second beam's drop under the first (m): two beams stacked on the same posts (barrier-mesh.ts `TIER2`). */
const DE_TIER2 = 0.32;
const DE_RAMP = 12;
const DE_DROP = 0.8;
const DE_DELINEATOR = 50;
const DE_CAP_TOP = 1.02;
const DE_WHITE: RGB = [0.78, 0.78, 0.76];
const DE_BLACK: RGB = [0.03, 0.03, 0.03];
/**
 * A German rail post on side `sg` (+1 left of the way): the Sigma section (a 10 cm deep C of pressed steel, its back
 * to the road, open away from it) up to just under the beam's top, and the spacer that holds the beam off it.
 */
function sigmaPost(sg: number): Builder {
  const b = new Builder(8);
  // (+Z = left of travel: the road is at -sg)
  const road = -sg;
  // the back (web) facing the road, the two flanges, their lips
  b.box(0, road * 0.05, 1, 0, 0.03, 0.003, -0.2, 0.72, RAIL_POST);
  for (const e of [-1, 1]) {
    b.box(e * 0.028, 0, 1, 0, 0.003, 0.05, -0.2, 0.72, RAIL_POST);
    b.box(e * 0.02, -road * 0.048, 1, 0, 0.008, 0.003, -0.2, 0.72, RAIL_POST);
  }
  // the spacer from the post's back to the beam's back (a deep C on its side)
  const back = DE_POST_BACK - 0.08 - 0.05;
  b.box(
    0,
    road * (0.05 + back / 2),
    1,
    0,
    0.035,
    back / 2,
    0.47,
    0.75,
    RAIL_STEEL,
  );
  return b;
}
/** The W-beam panel on side `sg` (ribs to the road), its grime map from u0 (u = along / 8, v = height). */
function railModel(sg: number, u0: number): Builder {
  const b = new Builder(8);
  const rows = [pieceRow(0, 0), pieceRow(RAIL_PIECE, 0)];
  for (let k = 0; k + 1 < RAIL.length; k++) {
    const v0 = b.pos.length / 3;
    const [oa, ya] = RAIL[k];
    const [ob, yb] = RAIL[k + 1];
    b.strip(rows, [sg * oa, ya, 0], [sg * ob, yb, 0], RAIL_STEEL);
    for (let v = v0, j = 0; v < b.pos.length / 3; v++, j++) {
      b.uv[v * 2] = u0 + rows[j >> 1].d / 8;
      b.uv[v * 2 + 1] = j & 1 ? yb : ya;
    }
  }
  return b;
}

/**
 * Where the map makes a cut wall the road's edge (`wallStyles` cutBarrier 'none'): a concrete apron at the road edge's
 * level from the pavement to the wall's face, no earth between them (drive video 1:42). The same under a cut's Jersey.
 */
function wallAprons(
  net: Network,
  field: NetField,
  w: Way,
  parts: Parts,
  tiles: Tiles,
): void {
  if (!w.tpl.cutBarrier) return;
  for (const side of [0, 1] as const) {
    const sg = side === 0 ? 1 : -1;
    const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
    const foot = side === 0 ? w.sec.footL : w.sec.footR;
    for (const [s0, s1] of barrierRuns(net, field, w, side, true, 0)) {
      let rows: Row[] = [];
      let face: number[] = [];
      let frs: Frame[] = [];
      let low = false;
      const flush = () => {
        if (rows.length >= 2 && low) {
          // (at a low wall the lane's own asphalt runs on as the shoulder up to its foot: drive video 1:39)
          const acc = tiles.at(pavedMat(w, frs[0].s), rows[0].x, rows[0].z);
          const vs = rows.map((r, k) =>
            [sg * pave, sg * face[k]].map((t) => {
              const [x, z] = lat(frs[k], t);
              return acc.v(x, r.y, z, t / TEX, frs[k].s / TEX);
            }),
          );
          for (let k = 0; k + 1 < rows.length; k++)
            if (side === 0)
              acc.quad(vs[k][0], vs[k][1], vs[k + 1][0], vs[k + 1][1]);
            else acc.quad(vs[k][1], vs[k][0], vs[k + 1][1], vs[k + 1][0]);
        } else if (rows.length >= 2) {
          // (the face's lateral varies along: one strip per row pair, from the pavement edge to the face)
          const p = parts.at(rows[0].x, rows[0].z);
          for (let k = 0; k + 1 < rows.length; k++) {
            const pr = [rows[k], rows[k + 1]];
            const o = Math.min(face[k], face[k + 1]);
            p.conc.strip(
              pr,
              side === 0 ? [sg * pave, 0, 0] : [sg * o, 0, 0],
              side === 0 ? [sg * o, 0, 0] : [sg * pave, 0, 0],
              APRON,
              false,
            );
          }
        }
        rows = [];
        face = [];
        frs = [];
      };
      for (const s of rowsBetween(w, s0, s1)) {
        const i = sampleAt(w.al, s);
        // (and under a Jersey at the road edge in a cut: the apron on to the wall's face behind it, no earth strip on the
        // trench floor between the two - the Union Tpke trench, 6 620-6 960)
        const ck = net.cutBarrierAt(w, i) ?? w.tpl.cutBarrier;
        if (ck !== 'none' && ck !== 'jersey') {
          flush();
          continue;
        }
        const lw = side === 1 && net.lowWallAt(w, i) !== undefined;
        if (lw !== low) {
          if (rows.length) {
            // (the run goes on in the other colour from this row)
            const r = rows[rows.length - 1];
            const f = face[face.length - 1];
            const q = frs[frs.length - 1];
            flush();
            rows.push(r);
            face.push(f);
            frs.push(q);
          }
          low = lw;
        }
        const fr = frameAt(w, s);
        rows.push(
          rowOf(
            fr,
            net.surfaceAt(w, fr.i, fr.f, sg * pave) + 0.01,
            sideShift(fr, side),
          ),
        );
        face.push(foot + wallOff(w, i, side));
        frs.push(fr);
      }
      flush();
    }
  }
}

/**
 * A street in an open cut (its approach to a short tunnel, Austin St at 7 140 m): the strip between its pavement edge and
 * the cut wall's face is a concrete apron at the road's level (`wallAprons`' look), no earth on the trench floor.
 */
function cutVerges(net: Network, field: NetField, w: Way, parts: Parts): void {
  if (w.stage || w.tpl.cutBarrier || w.internal) return;
  const ports = streetPortals(net);
  // (a trench: walls both sides, near a street tunnel's portal - not a street along a cut wall with a grass verge)
  const trench = (i: number) =>
    w.wall[0][i] === WALL_CUT &&
    w.wall[1][i] === WALL_CUT &&
    w.st[i] !== ST_TUNNEL &&
    ports.some(
      ([x, z]) => Math.hypot(w.al.x[i] - x, w.al.z[i] - z) < CUT_VERGE_PORTAL,
    );
  for (const side of [0, 1] as const) {
    const sg = side === 0 ? 1 : -1;
    const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
    const foot = side === 0 ? w.sec.footL : w.sec.footR;
    const cut = (i: number) =>
      trench(i) && foot + wallOff(w, i, side) - pave > CUT_VERGE_MIN;
    let i0 = -1;
    for (let i = 0; i <= w.al.n; i++) {
      if (i < w.al.n && cut(i)) {
        if (i0 < 0) i0 = i;
        continue;
      }
      if (i0 >= 0 && i - 1 > i0) {
        const rows: Row[] = [];
        const face: number[] = [];
        for (const s of rowsBetween(w, w.al.s[i0], w.al.s[i - 1])) {
          const fr = frameAt(w, s);
          rows.push(
            rowOf(
              fr,
              net.surfaceAt(w, fr.i, fr.f, sg * pave) + 0.01,
              sideShift(fr, side),
            ),
          );
          face.push(foot + wallOff(w, sampleAt(w.al, s), side));
        }
        const p = parts.at(rows[0].x, rows[0].z);
        // (over the land drawn at the wall's foot where it lies higher: the apron rises to it, no earth showing)
        const rise = (r: Row, t: number) =>
          Math.max(
            0,
            field.ground(r.x + r.tz * t, r.z - r.tx * t) -
              field.meshSink(r.x + r.tz * t, r.z - r.tx * t) -
              r.y +
              0.03,
          );
        for (let k = 0; k + 1 < rows.length; k++) {
          const pr = [rows[k], rows[k + 1]];
          const o = Math.min(face[k], face[k + 1]);
          const dIn = Math.max(...pr.map((r) => rise(r, sg * (pave + 0.2))));
          const dOut = Math.max(...pr.map((r) => rise(r, sg * (o - 0.2))));
          p.conc.strip(
            pr,
            side === 0 ? [sg * pave, dIn, 0] : [sg * o, dOut, 0],
            side === 0 ? [sg * o, dOut, 0] : [sg * pave, dIn, 0],
            APRON,
            false,
          );
        }
      }
      i0 = -1;
    }
  }
}
/** A cut wall's face this far out past the pavement edge at least (m) has an apron in front of it (`cutVerges`), within
 * this far of a street tunnel's portal (m). */
const CUT_VERGE_MIN = 0.3;
const CUT_VERGE_PORTAL = 60;
/** The portals (x, z) of the streets' tunnels (not the stage road's), once per network. */
const portalsOf = new WeakMap<Network, [number, number][]>();
function streetPortals(net: Network): [number, number][] {
  let ps = portalsOf.get(net);
  if (ps) return ps;
  ps = [];
  for (const w of net.ways) {
    if (w.stage || w.internal) continue;
    for (let i = 0; i < w.al.n; i++)
      if (
        w.st[i] === ST_TUNNEL &&
        (i === 0 ||
          i === w.al.n - 1 ||
          w.st[i - 1] !== ST_TUNNEL ||
          w.st[i + 1] !== ST_TUNNEL)
      )
        ps.push([w.al.x[i], w.al.z[i]]);
  }
  portalsOf.set(net, ps);
  return ps;
}

function barriers(net: Network, field: NetField, w: Way, parts: Parts): void {
  for (const side of [0, 1] as const) {
    const sg = side === 0 ? 1 : -1;
    const t = sg * ((side === 0 ? w.sec.paveL : w.sec.paveR) + BARRIER_OFF);
    for (const { kind, runs } of barrierPlan(net, field, w, side))
      for (const [s0, s1] of runs) {
        const rows: Row[] = [];
        // (the stage road's median Jersey centred in a shared median: each row moved out by its own offset, `barrierOff`)
        const rowAt = (fr: Frame): Row => {
          const off = barrierOff(w, side, fr.i, fr.f) - BARRIER_OFF;
          return rowOf(
            fr,
            jerseyFoot(net, w, side, fr.i, fr.f),
            sideShift(fr, side) + sg * off,
          );
        };
        for (const s of rowsBetween(w, s0, s1)) rows.push(rowAt(frameAt(w, s)));
        if (rows.length < 2) continue;
        const p = parts.at(rows[0].x, rows[0].z);
        if (kind === 'jersey') {
          // one strip per precast section: a dark joint between them, each a little lighter / darker (weathering)
          const row = (d: number) => rowAt(frameAt(w, d));
          let j = 0;
          // (the sections start at the run's start: where it carries on from the previous way piece, a joint there -
          // a colour changes only at a section's joint, never part way along one)
          for (let a = s0; a < s1; a += JERSEY_SEG) {
            const lo = a;
            const hi = Math.min(s1, a + JERSEY_SEG + JERSEY_LAP);
            if (hi - lo < 0.3) continue;
            const seg: Row[] = [row(lo)];
            while (j < rows.length && rows[j].d <= lo + 0.3) j++;
            for (let k = j; k < rows.length && rows[k].d < hi - 0.3; k++)
              seg.push(rows[k]);
            seg.push(row(hi));
            // a free run end (not where the run carries on into the next way piece) turns down into the ground over
            // JERSEY_END m: the sloped end of a precast run (drive videos 5:45-5:49 at the ramp merges)
            let sloped = false;
            // (nor where it carries on into the Jersey of the carriageway beside: `medianHandover`)
            const joined = (s: number) =>
              side === 0 &&
              !!w.barrierJoin?.some((j) => Math.abs(j - s) < 0.05);
            for (const r of seg) {
              const fromA =
                s0 > w.cut0 + 1 && !joined(s0) ? r.d - s0 : Infinity;
              const toB =
                s1 < w.al.length - w.cut1 - 1 && !joined(s1)
                  ? s1 - r.d
                  : Infinity;
              const k = Math.min(fromA, toB) / JERSEY_END;
              if (k < 1) {
                r.y -= JERSEY_H * (1 - Math.max(0, k)) * 1.05;
                sloped = true;
              }
            }
            const n = Math.round(a / JERSEY_SEG);
            const weathered = net.weatheredAt(w, sampleAt(w.al, a));
            // (a straight section: a copy of the precast model, end to end along its chord; a turned-down end swept)
            if (!sloped) {
              const look = jerseyLook(w, side, n, weathered);
              const u0 = (((n % 3) + 3) % 3) * JERSEY_SEG;
              const key = parts.pieces.model(`jersey:${look.grime}:${u0}`, () =>
                jerseyModel(look.grime, u0),
              );
              const r0 = seg[0];
              const r1 = seg[seg.length - 1];
              parts.pieces.place(
                'jersey',
                key,
                JERSEY_PIECE,
                [r0.x + r0.tz * t, r0.y, r0.z - r0.tx * t],
                [r1.x + r1.tz * t, r1.y, r1.z - r1.tx * t],
                look.base,
              );
              continue;
            }
            for (let k = 0; k + 1 < JERSEY.length; k++) {
              const [pa, ya] = JERSEY[k];
              const [pb, yb] = JERSEY[k + 1];
              p.jersey.strip(
                seg,
                [t + pa, ya, 0],
                [t + pb, yb, 0],
                jerseyColor(w, side, n, Math.min(ya, yb), weathered),
                true,
                true,
              );
            }
          }
          // the chain-link on the median barrier where the map has one (`medianFences`)
          if (side === 0 && w.stage) {
            let run: Row[] = [];
            const flush = () => {
              if (run.length >= 2)
                chainLink(
                  p,
                  run,
                  t,
                  JERSEY_H,
                  MEDIAN_FENCE_H,
                  p.mfence,
                  MEDIAN_FENCE_POST,
                );
              run = [];
            };
            for (const r of rows) {
              const fr = frameAt(w, r.d);
              if (net.medianFenceAt(w, fr.f < 0.5 ? fr.i : fr.i + 1))
                run.push(r);
              else flush();
            }
            flush();
          }
        } else {
          // the galvanised W-beam on posts every 2 m of the hand-placed rails (barrier-mesh.ts `RAIL`, its grime map:
          // u = along / 8, v = height), the ribs facing the road
          const de = w.tpl.railStyle === 'de';
          const beamT = t - sg * 0.12;
          const postT = beamT + sg * (de ? DE_POST_BACK : 0.14);
          const ramped = new Set<Row>();
          if (de) {
            // (a German rail's free end - a side-road mouth, the run's start or end, not where it carries on into the
            // next piece of the way - goes down into the ground over DE_RAMP m, posts and all)
            const L = w.al.length;
            const joint0 =
              net.nodes.get(w.nodes[0])?.kind === 'joint' && !w.merge0;
            const joint1 =
              net.nodes.get(w.nodes[1])?.kind === 'joint' && !w.merge1;
            const joined = (s: number) =>
              !!w.barrierJoin?.some((j) => Math.abs(j - s) < 0.05);
            const free0 = !(joint0 && s0 < 0.1) && !joined(s0);
            const free1 = !(joint1 && s1 > L - 0.1) && !joined(s1);
            for (const r of rows) {
              const k =
                Math.min(
                  free0 ? r.d - s0 : Infinity,
                  free1 ? s1 - r.d : Infinity,
                ) / DE_RAMP;
              if (k < 1) {
                r.y -= DE_DROP * (1 - Math.max(0, k)) ** 1.5;
                ramped.add(r);
              }
            }
          }
          const at = (r: Row, off: number): [number, number, number] => [
            r.x + r.tz * off,
            r.y,
            r.z - r.tx * off,
          ];
          // (a panel over two rows - 4 m, its posts 2 m apart - copies of one model along their chords)
          // (one post spacing where the row between bends off the chord: a tight ramp's rail is curved to it)
          for (let k = 0; k + 1 < rows.length;) {
            let e = Math.min(k + 2, rows.length - 1);
            if (e === k + 2) {
              const [ax, , az] = at(rows[k], beamT);
              const [mx, my, mz] = at(rows[k + 1], beamT);
              const [bx, by, bz] = at(rows[e], beamT);
              const f = (rows[k + 1].d - rows[k].d) / (rows[e].d - rows[k].d);
              const [, ay] = at(rows[k], beamT);
              if (
                Math.hypot(ax + (bx - ax) * f - mx, az + (bz - az) * f - mz) >
                  RAIL_BEND ||
                Math.abs(ay + (by - ay) * f - my) > RAIL_BEND
              )
                e = k + 1;
            }
            const u0 = (((rows[k].d / 8) % 1) + 1) % 1 < 0.5 ? 0 : 0.5;
            const key = parts.pieces.model(`rail:${sg}:${u0}`, () =>
              railModel(sg, u0),
            );
            parts.pieces.place(
              'rail',
              key,
              RAIL_PIECE,
              at(rows[k], beamT),
              at(rows[e], beamT),
            );
            // (a German course rail: a second beam under the first on the same posts, the motorsport double rail)
            if (de) {
              const lo = (r: Row): [number, number, number] => {
                const q = at(r, beamT);
                return [q[0], q[1] - DE_TIER2, q[2]];
              };
              parts.pieces.place(
                'rail',
                key,
                RAIL_PIECE,
                lo(rows[k]),
                lo(rows[e]),
              );
            }
            k = e;
          }
          const post = de
            ? parts.pieces.model(`rail:post:de:${sg}`, () => sigmaPost(sg))
            : parts.pieces.model('rail:post', () => {
                const b = new Builder(8);
                b.box(0, 0, 1, 0, 0.045, 0.04, -0.2, 0.78, RAIL_POST);
                return b;
              });
          for (const r of rows)
            if (Math.round(r.d) % 2 === 0) {
              const q = at(r, postT);
              parts.pieces.place('rail', post, 1, q, [
                q[0] + r.tx,
                q[1],
                q[2] + r.tz,
              ]);
              // the white delineator cap on a post every 50 m (by the way's own metres), its black band at the top
              if (
                de &&
                !ramped.has(r) &&
                Math.round(r.d) % DE_DELINEATOR === 0
              ) {
                const top = r.y + DE_CAP_TOP;
                p.paint.box(
                  q[0],
                  q[2],
                  r.tx,
                  r.tz,
                  0.05,
                  0.035,
                  top - 0.42,
                  top - 0.12,
                  DE_WHITE,
                );
                p.paint.box(
                  q[0],
                  q[2],
                  r.tx,
                  r.tz,
                  0.052,
                  0.037,
                  top - 0.12,
                  top,
                  DE_BLACK,
                );
              }
            }
        }
      }
  }
}
