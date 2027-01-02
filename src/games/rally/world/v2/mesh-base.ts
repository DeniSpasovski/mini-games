/**
 * Shared pieces of the network mesh (world/v2/mesh.ts): sizes, materials, the per-tile accumulators, rows and frames.
 */
import {
  BatchedMesh,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
} from 'three';
import rubbleUrl from '../../engine/facades/rubble.webp';
import ashlarMixUrl from '../../engine/facades/ashlar_mix.webp';
import roughStoneUrl from '../../engine/facades/rough_stone.webp';
import { gpuMaterial } from '../../engine/gpu/switch';
import type { VergeData } from '../../engine/gpu/props';
import {
  GROUND_LAYER,
  GROUND_MEAN,
  GROUND_SCAN,
} from '../../engine/ground-textures';
import castConcreteUrl from '../../engine/facades/cast-concrete.webp';
import castConcreteNormalUrl from '../../engine/facades/cast-concrete_n.webp';
import castConcreteRoughUrl from '../../engine/facades/cast-concrete_r.webp';
import jerseyUrl from '../../engine/facades/jersey.webp';
import jerseyNormalUrl from '../../engine/facades/jersey_n.webp';
import jerseyRoughUrl from '../../engine/facades/jersey_r.webp';
import { type SurfaceId } from '../../physics/surfaces';
import { imageTexture } from '../../engine/image-texture';
import { addWorldUniforms } from '../../engine/world-shading';
import { getTexture, wearTexture, type TextureId } from '../../engine/textures';
import { mapPaving, type PavingId, countryWear } from '../../engine/paving';
import { mapRoadCanopy, type RoadSurfaceId } from '../../engine/road-surface';
import { getRoadMaterial } from '../road-mesh';
import { type RoadTexture } from '../../maps/shared/types';
import { hash3, hashString } from '../../../../shared/rng';
import {
  bridgeMaterials,
  Builder,
  Plates,
  structureMesh,
  type RGB,
  type Row,
} from '../bridge-mesh';
import { guardRailMaterial } from '../barrier-mesh';
import { chainLinkMaterial } from '../cut-wall-mesh';
import { CW_NOISE_GLSL } from '../weathered-concrete';
import { getTerrainMaterial, RELIEF_FADE } from '../terrain-material';
import { slatFenceTexture } from '../../engine/structure-textures';
import { farShadowCaster } from '../far-shadow';
import { SKIRT_DEPTH, SKIRT_W } from '../road-slab';
import { gravelBase, setupGravelRibbon } from '../gravel-road';
import {
  ROAD_LITTER_DEFINES,
  ROAD_LITTER_GLSL,
  addRoadLitterUniforms,
  roadLitterData,
} from '../road-litter';
import { pointAt, cutAt, sampleAt } from './alignment';
import { type NetField, PLAZA_UNDER } from './field';
import {
  goreAt,
  BARRIER_OFF,
  type Network,
  scaleAt,
  scaled,
  type Way,
  worldT,
} from './network';
import { provideNetMaterials } from './net-material';
import { type GravelStone, type Masonry } from './types';

const TILE = 256;
export const TEX = 8;
export const SIDEWALK_TEX = 3;
export const PAINT_LIFT = 0.012;
/** A merging way is stitched to its host's pavement edge over this length before its merge node (m). */
export const MERGE_STITCH = 160;
/** A merging way's pavement reaches this far under its host's edge (m), so the join shows no seam. */
export const MERGE_UNDERLAP = 0.3;
/** A merging way's lines stop this close to its host's pavement (m): the host's broken edge line is the lane line. */
export const MERGE_LINE_GAP = 1;
/**
 * A cut wall's coping reaches this far back over the land it holds: past the drawn terrain's low band behind the face
 * (field.ts WALL_CELL) by more than a 1 m cell's diagonal, so no mesh triangle dips into that band beyond it (stairs).
 */
export const WALL_BACK = 3.1;
/** The stone coping on top of a cut wall (m back from its face). */
export const WALL_COPING = 0.6;
/** A wing's body top lies this far under its coping: below the retained earth behind it (field.ts, 0.15 under). */
export const WING_SINK = 0.35;
/**
 * Rain streaks down a concrete cut wall from its coping, in metres (cut-wall-mesh.ts weatheredFace): soft and as long
 * on a low wall beside an abutment as on the tall cut beside it, not dark stripes over a low wall's whole height.
 */
export const WALL_RAIN = {
  reach: [0.8, 3.2],
  dark: [0.1, 0.28],
  share: 0.7,
} as const;
/** A carried wall's cap reaches on over the land behind it to the street it holds, this far at most (m). */
export const CAP_REACH = 6;
/** A street's paving right behind a cut wall (`walls`): the wall's cap is that pavement where it lies within
 * WALL_STREET_LEVEL of the cap's top, or (a wall carrying it) at most WALL_STREET_KERB under it (m). */
export const WALL_STREET_KERB = 0.12;
export const WALL_STREET_LEVEL = 0.35;
/** A bore wall past its headwall takes the top of the cut wall within this many samples (else the land's). */
export const PAST_REACH = 6;
/** A tunnel lane wall's thickness (m). */
export const LANE_WALL_W = 0.25;
/** A tunnel's slab top is drawn this far under the street surfaces on it. */
/** A barrier run beside a deck reaches this far into its parapet (m): the parapet ends 1 m past the deck's last sample. */
export const DECK_BARRIER_LAP = 1.5;
export const SLAB_UNDER = 0.06;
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
export function underStreets(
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
export const JERSEY: [number, number][] = [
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
export const JERSEY_SEG = 3.66;
export const JERSEY_LAP = 0.01;
export const JERSEY_JOINT = 0.03;
export const JERSEY_JOINT_SHADE = 0.35;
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
export const JERSEY_GRIME_Y = 0.34;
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
export function jerseyColor(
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
export function jerseyLook(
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
export const SHARED_MEDIAN_REACH = 3.8;
export const SHARED_MEDIAN_MIN = 50;
/** Barrier pieces a sample apart (m) are one run; a run shorter than BARRIER_MIN m is dropped. */
export const BARRIER_JOIN = 2.6;
/** A run of one kind ending this short (m) of the next kind's start runs on to it. */
export const BARRIER_KIND_JOIN = 4;
export const BARRIER_MIN = 6;
export const PARAPET_H = 1.0;
/** A deck's slab edge: a band this tall standing this far out of the fascia below it (m). */
export const SLAB_BAND = 0.45;
export const SLAB_BAND_OUT = 0.05;
/** A parapet's coping: standing out over its outer face, lip height (m). */
export const COPING_OUT = 0.06;
export const COPING_H = 0.12;
/** A concrete deck's fascia below the slab band: weathered, darker than the band (drive videos). */
export const DECK_FACE: RGB = [0.64, 0.62, 0.59];
/** Deck parapet: inner face / outer face (= fascia) beyond the section's outer edge (m). */
export const PARAPET_IN = 0.12;
export const PARAPET_OUT = 0.52;
/** A deck edge under a Jersey barrier (`wallStyles` barrier 'jersey'): the edge beam's height over the deck (m). */
export const DECK_EDGE_H = 0.2;
/** A wall up to the stage road's edge (`NetworkDef.edgeWalls`): its coping this far over the asphalt (m). */
export const EDGE_WALL_H = 0.05;
/** A fill wall's thickness: the deck parapet's (a parapet on the ground). */
export const FILL_W = PARAPET_OUT - PARAPET_IN;
export const SOFFIT: RGB = [0.45, 0.44, 0.42];
/** Dark painted steel (a steel deck's girders). */
export const GIRDER: RGB = [0.3, 0.28, 0.26];
/**
 * A tunnel's ceiling (drive video, westbound under Queens Blvd 0:48-0:54): a dark soffit between dense rusty-black
 * stringers about every STRINGER_EVERY m, deep riveted side girders in dark rusty brown along the hall's column lines,
 * built-up steel columns in off-white paint peeling to rust at the foot, boxy lamps in a row along each side.
 */
export const TUNNEL_SOFFIT: RGB = [0.24, 0.23, 0.22];
export const STRINGER: RGB = [0.15, 0.12, 0.1];
export const STRINGER_EVERY = 1.1;
/** Stringer half flange (m along). */
export const STRINGER_HALF = 0.1;
export const SIDE_GIRDER: RGB = [0.27, 0.19, 0.14];
/** The side girder's half thickness (m across) and its depth below the stringers' underside (m). */
export const SIDE_GIRDER_HALF = 0.2;
export const SIDE_GIRDER_DROP = 0.45;
/** A hall column: half sizes along / across (m), its paint, and the rusty foot (m tall). */
export const COLUMN_HALF: [number, number] = [0.24, 0.2];
export const COLUMN: RGB = [0.66, 0.65, 0.61];
export const COLUMN_RUST: RGB = [0.4, 0.3, 0.23];
export const COLUMN_RUST_H = 0.7;
/** Tunnel lamps: a boxy fitting (half sizes along / across, m) every LAMP_EVERY stringers, this far in from the bore's edge. */
export const TLAMP_HALF: [number, number] = [0.32, 0.16];
export const TLAMP_EVERY = 4;
export const TLAMP_IN = 0.7;
export const TLAMP_HOUSING: RGB = [0.36, 0.36, 0.35];
/** The hall's outer barrier (`hallColumns`): low wall height (m) and the column spacing along it (m). */
export const HALL_WALL_H = 1.1;
/** How far from a lane wall the carriageway alongside is looked for (m), and the columns' centre behind its barrier. */
export const HALL_REACH = 15;
export const HALL_COLUMN_BACK = 0.55;
export const HALL_COLUMN_EVERY = 7.8;
/** A bore's end this far along from the stage road's portal shares its headwall line (`portalLine`, m). */
export const PORTAL_LINE_REACH = 8;
/** Mown grass (m), WebGPU: the blades on `lawn`. */
const LAWN = { height: 0.075, apart: 0.03 };
/** A raised plaza island's kerb over the paving (m, v1 plazas.ts `ISLAND_KERB`). */
export const PLAZA_KERB = 0.15;
/** A plaza's clip to the open cut (`cutMargin`): margin far from any cut, and the band outside its edge (m) where a
 * vertex without a paving height of its own takes the nearest. */
export const CUT_FAR = 100;
export const CUT_EDGE_FILL = 2;
/** Behind a portal line this far (m) a point the field still finds over the bore takes its distance to the line. */
export const PORTAL_BAND = 1.5;
/**
 * A steel deck (`deckStyles` 'steel'): the fascia girders' dull grey-green paint (drive video 3:34-3:36, Myrtle Ave),
 * the slab's underside above its girders (m under the deck top) and the girder spacing across the deck (m).
 */
export const STEEL_PAINT: RGB = [0.07, 0.16, 0.1];
export const STEEL_SLAB = 0.45;
/** A plate girder fascia's bottom flange: out from the web, thick (m); its web stiffeners every so many m. */
export const GIRDER_FLANGE = 0.16;
export const GIRDER_FLANGE_T = 0.04;
export const GIRDER_STIFFENER = 1.8;
export const STEEL_GIRDER_GAP = 2.2;
/** A painted viaduct (`deckStyles` paint): its inner girders in the deck's shade, this share of the fascia's paint. */
export const GIRDER_SHADE = 0.55;
/** ... its cross frames (weathered brown bracing, drive video westbound 0:09): every so many m, a bar this deep (m). */
export const FRAME_EVERY = 6;
export const FRAME_BAR = 0.12;
export const FRAME_STEEL: RGB = [0.3, 0.2, 0.15];
/** A deck's top past its street's cut reaches out (step, m) only while the ground under it lies this far down (m). */
export const DECK_TOP_STEP = 0.5;
export const DECK_TOP_DROP = 0.6;
/** Top of a tunnel slab (weathered concrete paving). */
export const SLAB_TOP: RGB = [0.62, 0.61, 0.59];
export const CONC: RGB = [0.8, 0.78, 0.75];
/** A retaining wall's poured concrete: weathered mid grey, darker than a deck's fresh concrete (drive video 1:39 -
 * at CONC with the structures' extra sky light a cut wall in the sun read as a blank near-white face; the video's walls
 * are about as bright as the asphalt beside them, 0.85-1.05 of it). */
export const RETAIN: RGB = [0.4, 0.39, 0.37];
/** A wall's concrete apron at road level (dirty, darker than the wall above it: drive video 1:42). */
export const APRON: RGB = [0.52, 0.51, 0.48];
/** A `wallStyles` low wall's top (its face colour in the sun read as a white line: drive video 1:39). */
export const LOW_CAP: RGB = [0.26, 0.25, 0.24];
/** The sidewalk behind a cut wall's coping where it carries a street's edge. */
export const WALK: RGB = [0.74, 0.73, 0.7];
/** A street's roadway (lanes, their paint): the pavement behind a carrying wall's coping stops at it. */
export const ROADWAY = new Set<SurfaceId>(['asphalt_city', 'tarmac', 'paint']);
/** ... and the wall's body beyond it lies this far under its cap (m), under that street. */
export const LEDGE_SINK = 0.3;
/** ... and its street edge a kerb: a stone top this wide (m) and its face, in the survey kerbs' pale tone. */
export const LEDGE_KERB_W = 0.15;
/** ... where the street's roadway lies this far or more under the ledge (m). */
export const LEDGE_KERB_STEP = 0.04;
export const LEDGE_KERB: RGB = [0.86, 0.85, 0.82];
/** How far behind a wall's ledge a roadway still joins it to the street's asphalt that runs beside it (m). */
export const LEDGE_ROAD_REACH = [0.6, 1.2, 1.8, 2.4];
/** ... and an open strip this wide (m) between the two is paved over, the lanes at most this far over / under it. */
export const LEDGE_SLIT = 2.6;
export const LEDGE_SLIT_STEP = 0.35;
/** ... whose outer edge meets that street's edge where the two are closer than this in height (m). */
export const LEDGE_LIP = 0.08;
/** ... and laps this far under it (m). */
export const LEDGE_LAP = 0.04;
/** A wall's top this far (m, least and most) under the street paved over it lies in a pit beside a deck (`streetOver`). */
export const PIT_MIN = 0.5;
export const PIT_MAX = 2.5;
/** ... and is brought up to that street's paving, this much over it (m). */
export const PIT_LIFT = 0.03;
/** ... found by a road surface this far behind the cap's back edge (m). */
export const WALK_PROBE = 1.5;
/** A cut wall is a parapet along the street right behind it when that roadway lies within this under its top (m). */
export const PARAPET_REACH = 1.2;
/** ... and at least this. */
export const PARAPET_MIN = 0.1;
export const STONE: RGB = [0.95, 0.92, 0.86];

export class Acc {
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
  geometry(blend = false): BufferGeometry | undefined {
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
    return g;
  }
}

/**
 * Paving draped on the ground (`Network.drape`) is lit as that ground: a sliver across a small step in it stands nearly
 * on edge, and its own normal drew it as a dark notch.
 */
function lightAsGround(
  g: BufferGeometry,
  ground: (x: number, z: number) => number,
): void {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  // (the slope over a few metres: a step in the ground shades no darker than the ground round it)
  const e = 2;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    if (Math.abs(pos.getY(i) - ground(x, z)) > 0.1) continue;
    const dx = (ground(x + e, z) - ground(x - e, z)) / (2 * e);
    const dz = (ground(x, z + e) - ground(x, z - e)) / (2 * e);
    const l = Math.hypot(dx, 1, dz);
    nor.setXYZ(i, -dx / l, 1 / l, -dz / l);
  }
}

/** The network's own materials (`materials`). */
type NetMatId = Exclude<
  MatId,
  `road:${string}` | `roadj:${string}` | `rim:${string}` | keyof typeof BAKED
>;
/** The pavings on a baked road surface (engine/road-surface.ts): its id, layer and tone. */
const BAKED = {
  motorway: ['road_motorway', 2, 2.6],
  // (a fork: the same asphalt with no direction, brought to the motorway's own tone)
  junctionMw: ['road_tarmac_new_junction', 1, 2.9],
} as const;

export type MatId =
  | 'asphalt'
  | 'highway'
  | 'motorway'
  | 'stage'
  | 'concrete_pave'
  | 'junction'
  | 'junctionHw'
  | 'junctionMw'
  // a map's own v1 road tile (`stageRibbon`: its side ways and mouths), road-mesh.ts getRoadMaterial
  | `road:${RoadTexture}`
  // ... fading into its stage mouth's junction asphalt (the second tile) by the vertices' `jw`, as v1's side roads do
  | `roadj:${RoadTexture}>${RoadTexture}`
  // a worn edge's ragged rim in its paving's own tile (`WornEdges.draw`), drawn near the camera only
  | `rim:${RoadTexture}`
  | 'sidewalk'
  | 'island'
  | 'lawn'
  | 'kerb'
  | 'edgeKerb'
  | 'kerbDirt'
  | 'vergeDirt'
  | 'brokenEdge'
  | 'paint'
  | 'paintFresh'
  // street wear decals (`mesh-wear.ts`)
  | 'wear'
  | 'underWalk'
  | 'underRoad'
  | 'underConcrete';

/**
 * The worn verge behind the parkway's edge kerb (drive videos 1:21-1:23, 2:58-2:59; review kerb-dist): bare earth with old
 * litter from the kerb's back VERGE_W m out, its far edge and its ends ragged into the grass, here and there the grass
 * reaching the kerb. The terrain's own scans where the terrain has them (`GROUND_LAYER`, world space), so it runs on into the bare
 * ground behind a guard rail. Vertex colour: red = the way across (0 at the kerb, 1 at the outer edge), green = the way
 * in from the strip's end (0 there, 1 = whole).
 */
export const VERGE_W = 1.5;
function vergeDirtMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    roughness: 0.96,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  const land = getTerrainMaterial().userData.uniforms as VergeData['uniforms'];
  gpuMaterial(m, 'verge', { uniforms: land, reliefFade: RELIEF_FADE });
  m.onBeforeCompile = (sh) => {
    addWorldUniforms(sh);
    for (const k of [
      'tGround',
      'tGroundN',
      'uDetail',
      'uRelief',
      'uScanRelief',
    ])
      sh.uniforms[k] = land[k];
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
uniform mediump sampler2DArray tGround;
uniform mediump sampler2DArray tGroundN;
uniform float uDetail;
uniform float uRelief;
uniform float uScanRelief;
vec2 vdSlope = vec2( 0.0 );
float vdRough = 0.96;
${CW_NOISE_GLSL}
// One scan as the terrain draws it (\`gVar\`): p metres, s = 1 / its size, ml its mean; its slope into \`sl\`.
vec4 vdScan( float layer, vec2 p, float s, float ml, vec2 dx, vec2 dy, float near, out vec2 sl ) {
  vec4 c = textureGrad( tGround, vec3( p * s, layer ), dx * s, dy * s );
  sl = vec2( 0.0 );
  if ( near > 0.0 ) {
    mat2 R = mat2( 0.8, -0.6, 0.6, 0.8 );
    float t = s * 0.31;
    vec3 b = textureGrad( tGround, vec3( ( R * p + 31.7 ) * t, layer ), R * dx * 6.0 * t, R * dy * 6.0 * t ).rgb;
    float h = mix( 1.0, dot( b, vec3( 0.2126, 0.7152, 0.0722 ) ) / ml, near );
    c.rgb *= mix( 1.0, clamp( h, 0.45, 2.0 ), 0.55 );
    vec2 n = textureGrad( tGroundN, vec3( p * s, layer ), dx * s, dy * s ).rg * 2.0 - 1.0;
    sl = - n / max( sqrt( max( 1.0 - dot( n, n ), 0.0 ) ), 0.35 );
  }
  return c;
}`,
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
    // its ends break up into patches
    a *= smoothstep( 0.0, 0.25, vColor.g * 1.3 - cwFbm( q * 1.4 + 17.0 ) );
    vec2 dx = dFdx( q );
    vec2 dy = dFdy( q );
    float away = length( vVdP - cameraPosition );
    float near = uDetail > 0.0 ? 1.0 - smoothstep( uDetail * 0.8, uDetail, away ) : 0.0;
    vec2 s1, s2;
    vec4 soil = vdScan( VD_SOIL, q, VD_SOIL_SCALE, VD_SOIL_MEAN, dx, dy, near, s1 );
    vec4 old = vdScan( VD_LITTER, q, VD_LITTER_SCALE, VD_LITTER_MEAN, dx, dy, near, s2 );
    // old leaves and stalks in drifts on the earth, leaf by leaf (the bright ones on top)
    float lie = 0.1 + 0.6 * smoothstep( 0.35, 0.65, cwFbm( q * 0.8 + 23.0 ) );
    float h = dot( old.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) / VD_LITTER_MEAN - dot( soil.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) / VD_SOIL_MEAN;
    float k = smoothstep( -0.12, 0.12, lie - 0.5 + 0.15 * clamp( h, -1.0, 1.0 ) );
    diffuseColor.rgb = mix( soil.rgb, old.rgb, k );
    diffuseColor.a *= a;
    float shown = uDetail > 0.0 ? 1.0 - smoothstep( uDetail * ${RELIEF_FADE.toFixed(2)}, uDetail, away ) : 0.0;
    vdRough = mix( 0.96, mix( soil.a, old.a, k ), shown );
    vdSlope = mix( s1, s2, k ) * shown * uRelief * uScanRelief;
  }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = vdRough;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
normal = normalize( normal - ( viewMatrix * vec4( vdSlope.x, 0.0, vdSlope.y, 0.0 ) ).xyz );`,
      );
  };
  m.defines = { ...m.defines, ...VERGE_DEFINES };
  m.customProgramCacheKey = () => 'v2-verge-dirt';
  return m;
}
const VERGE_DEFINES = {
  VD_SOIL: GROUND_LAYER.soil.toFixed(1),
  VD_SOIL_SCALE: (1 / GROUND_SCAN.soil).toFixed(4),
  VD_SOIL_MEAN: GROUND_MEAN.soil.toFixed(4),
  VD_LITTER: GROUND_LAYER.litter.toFixed(1),
  VD_LITTER_SCALE: (1 / GROUND_SCAN.litter).toFixed(4),
  VD_LITTER_MEAN: GROUND_MEAN.litter.toFixed(4),
};

/**
 * Fallen litter on the paving under the crowns (world/road-litter.ts), by how much traffic and sweeping leave: a
 * highway's lanes are blown nearly clean, a street keeps some, a sidewalk most. No lanes here, so a scatter all across.
 */
const HIGHWAY_LITTER = 0.12;
const STREET_LITTER = 0.3;
const WALK_LITTER = 0.6;
/** `asphalt`: metres a unit of its uv covers, 0 = no asphalt (its own stones close up, engine/gpu/asphalt.ts `grain`). */
function pavingLitter(
  m: MeshStandardMaterial,
  amount: number,
  asphalt: number,
): void {
  Object.assign(m.defines ?? {}, ROAD_LITTER_DEFINES, {
    RL_AMOUNT: amount.toFixed(2),
  });
  gpuMaterial(m, 'paving', { ...roadLitterData(), amount, asphalt });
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

function bakedMaterial(id: keyof typeof BAKED): MeshStandardMaterial {
  const [surface, layer, tone] = BAKED[id];
  return getRoadMaterial(surface, layer, undefined, tone);
}

let mats: Record<NetMatId, MeshStandardMaterial> | undefined;
/** The `mapRoadCanopy` and `mapPaving` the cached materials were made for. */
let matsCanopy: boolean | undefined;
let matsPaving: PavingId | undefined;
provideNetMaterials((id) => materials()[id as NetMatId]);
function materials(): Record<NetMatId, MeshStandardMaterial> {
  if (mats && matsCanopy === mapRoadCanopy() && matsPaving === mapPaving())
    return mats;
  matsCanopy = mapRoadCanopy();
  matsPaving = mapPaving();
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
    // In the rain: the paving's gloss, and the puddles the wheels meet (physics/puddles.ts) on the carriageways.
    if (tex === 'sidewalk') m.defines.RALLY_WET = 0.25;
    else if (tex !== 'grass')
      m.defines = { ...m.defines, RALLY_WET: 0.15, RALLY_PUDDLES: 1 };
    if (litter > 0)
      pavingLitter(m, litter, tex.startsWith('asphalt') ? TEX : 0);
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
    // the bare earth verge behind that kerb (`edgeKerb`): the terrain's soil and litter, blended over the grass
    vergeDirt: vergeDirtMaterial(),
    // the asphalt's broken side and the gravel bed under it (`worn-edges.ts`)
    brokenEdge: new MeshStandardMaterial({
      map: getTexture('gravel'),
      bumpMap: getTexture('gravel'),
      bumpScale: 2,
      vertexColors: true,
      roughness: 0.95,
      metalness: 0,
    }),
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
    // patches, manholes and potholes on the paving, under its paint (`mesh-wear.ts`: only on maps with paving scans)
    wear: new MeshStandardMaterial({
      map: wearTexture() ?? null,
      vertexColors: true,
      transparent: true,
      alphaTest: 0.02,
      depthWrite: false,
      // (matte, the crack sealing too: glossy tar mirrors the blue sky, on the real parkway it is a dull slate grey)
      roughness: 0.9,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -3.5,
      polygonOffsetUnits: -7,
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
  // The lines lie under the same water as the road they are painted on.
  for (const m of [mats.paint, mats.paintFresh])
    m.defines = { ...m.defines, RALLY_WET: 0.15, RALLY_PUDDLES: 1 };
  // (a patch on the stage road dries with it where the cars run, world/drying-line.ts)
  mats.wear.defines = {
    ...mats.asphalt.defines,
    RALLY_DRIVEN: 1,
    RALLY_DRIVEN_MESH: 1,
  };
  // (not a city's: its atlas has iron covers, which have no stones)
  if (countryWear()) gpuMaterial(mats.wear, 'wear');
  mats.sidewalk.color.setRGB(0.92, 0.91, 0.88);
  // (grass soaks less dark than soil: engine/world-shading.ts)
  mats.lawn.defines = { ...mats.lawn.defines, WS_PLANTS: '1.0' };
  gpuMaterial(mats.lawn, 'lawn', LAWN);
  mats.island.color.copy(mats.sidewalk.color);
  mats.underWalk.color.copy(mats.sidewalk.color);
  return mats;
}

/** A worn edge's broken rim and side are drawn only within this of the camera (m): past it they are a pixel or two. */
export const EDGE_DRAW = 80;
/** ... so they are cut into tiles this size (m), each hidden on its own (world/distance-cull.ts). */
const EDGE_TILE = 64;
const nearOnly = (id: MatId): boolean =>
  id === 'brokenEdge' || id.startsWith('rim:');

export class Tiles {
  private map = new Map<string, Acc>();
  private gravels = new Map<string, GravelAcc>();
  /** @param size of a tile (m); Infinity = one tile of everything. */
  constructor(private readonly size = TILE) {}
  private key(x: number, z: number, size = this.size): string {
    if (size === Infinity) return '0,0';
    return `${Math.floor(x / size)},${Math.floor(z / size)}`;
  }
  /**
   * These tiles, with everything added to them put in the tile at (x, z): the pieces of a line broken along its way
   * stay one mesh.
   */
  pinned(x: number, z: number): Tiles {
    const view = Object.create(this) as Tiles;
    view.at = (mat) => this.at(mat, x, z);
    return view;
  }

  /** The gravel ribbon piece of the tile at (x, z) (a surveyed stage's own: its holes in the shader). */
  gravel(
    x: number,
    z: number,
    relief?: GravelRelief,
    stone?: GravelStone,
  ): GravelAcc {
    const k = `${relief ? 'stage:' : stone ? 'side:' : ''}${this.key(x, z)}`;
    let a = this.gravels.get(k);
    if (!a) this.gravels.set(k, (a = new GravelAcc(relief, stone)));
    return a;
  }
  at(mat: MatId, x: number, z: number): Acc {
    const size = nearOnly(mat) ? EDGE_TILE : this.size;
    const k = `${mat}|${this.key(x, z, size)}`;
    let a = this.map.get(k);
    if (!a) this.map.set(k, (a = new Acc()));
    return a;
  }
  /** The tiles' geometries, each with its material's id. */
  *geometries(
    ground?: (x: number, z: number) => number,
  ): Generator<[MatId, BufferGeometry]> {
    for (const [k, acc] of this.map) {
      const id = k.slice(0, k.indexOf('|')) as MatId;
      const g = acc.geometry(id.startsWith('roadj:'));
      if (!g) continue;
      // (a face, not paving)
      if (ground && id !== 'brokenEdge') lightAsGround(g, ground);
      yield [id, g];
    }
  }
  /** The gravel pieces' geometries, each with its look. */
  *gravelGeometries(): Generator<[GravelLook, BufferGeometry]> {
    for (const acc of this.gravels.values()) {
      const g = acc.geometry();
      if (g) yield [acc, g];
    }
  }
}

/** A paving tile's material. */
function tileMaterial(id: MatId): Material {
  const [tex, jtex] = id.slice(id.indexOf(':') + 1).split('>');
  if (id.startsWith('roadj:'))
    return getRoadMaterial(tex as RoadTexture, 1, jtex as RoadSurfaceId);
  if (id.startsWith('road:') || id.startsWith('rim:'))
    return getRoadMaterial(tex as RoadTexture, 1);
  if (id === 'motorway' || id === 'junctionMw') return bakedMaterial(id);
  return materials()[id as NetMatId];
}

/** A paving tile's mesh. */
export function tileMesh(id: MatId, g: BufferGeometry): Mesh {
  const mesh = new Mesh(g, tileMaterial(id));
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.name = `net:${id}`;
  if (nearOnly(id)) mesh.userData.drawDistance = EDGE_DRAW;
  // (the wear lies under the paint)
  if (id === 'wear') mesh.renderOrder = -0.2;
  // (the paint lies on the road: drawn before the other see-through things over it, batched or not)
  if (
    id === 'paint' ||
    id === 'paintFresh' ||
    id === 'kerbDirt' ||
    id === 'vergeDirt'
  )
    mesh.renderOrder = -0.1;
  return mesh;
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
export const MASONRY: Record<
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
/** The mixed stone wall's tile (m, scripts/facades/bake-ashlar-mix.py) and its expansion joints (m apart). */
const MIXED_TILE = 4.8;
const MIXED_JOINT = 6.8;
let mixedMat: MeshStandardMaterial | undefined;
/**
 * The parkway's stained stone walls (`NetworkDef.stone`): long flat blocks, mostly yellow tan, with soot and rain
 * streaks running down the face, pale lime blooms and dark expansion joints, along the walls' own uvs (2 m units).
 */
function mixedStone(): MeshStandardMaterial {
  if (mixedMat) return mixedMat;
  const map = imageTexture(ashlarMixUrl, 1024, 1024, 'v2:wall-mixed');
  map.repeat.setScalar(2 / MIXED_TILE);
  const m = new MeshStandardMaterial({
    map,
    // (measured against street photos in sun and shade: our warm daylight turns the tile orange without the blue)
    color: new Color().setRGB(1.36, 1.44, 1.72),
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    side: DoubleSide,
  });
  daylightFudge(m, 0, SHADE_SKY);
  const every = MIXED_JOINT.toFixed(1);
  gpuMaterial(m, 'stained stone', { joint: MIXED_JOINT });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMsP;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvMsP = uv * 2.0;',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec2 vMsP;\n${CW_NOISE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  {
    float run = smoothstep( 0.42, 0.8, cwNoise( vMsP * vec2( 1.9, 0.16 ) ) ) * ( 0.4 + 0.6 * cwFbm( vMsP * vec2( 0.5, 0.25 ) ) );
    float soot = smoothstep( 0.35, 0.7, cwFbm( vMsP * vec2( 0.22, 0.3 ) + 3.0 ) );
    float lime = smoothstep( 0.58, 0.8, cwFbm( vMsP * vec2( 0.55, 0.4 ) + 20.0 ) ) * smoothstep( 0.35, 0.7, cwNoise( vMsP * vec2( 5.0, 1.3 ) ) );
    float px = fwidth( vMsP.x );
    float off = abs( fract( vMsP.x / ${every} ) - 0.5 ) * ${every};
    float joint = ( 1.0 - smoothstep( 0.012, 0.03 + px, off ) ) * ( 1.0 - smoothstep( 0.05, 0.15, px ) );
    float seep = ( 1.0 - smoothstep( 0.0, 0.45, off ) ) * cwNoise( vMsP * vec2( 3.0, 0.5 ) + 9.0 );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.44, 0.435, 0.43 ), clamp( run * 0.7 + soot * 0.4 + seep * 0.6, 0.0, 1.0 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.5, 0.47, 0.43 ), lime * 0.4 );
    diffuseColor.rgb *= 1.0 - 0.75 * joint;
  }`,
      );
  };
  m.customProgramCacheKey = () => 'v2-stained-stone';
  return (mixedMat = m);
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
  gpuMaterial(m, 'formwork', { wide: FORM_W, high: FORM_H, tie: FORM_TIE });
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
  gpuMaterial(m, 'steel', { rusty });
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
/** 0..1: the sunlight left to bounce under the weather's clouds, off wet ground (`bounceUnder`). */
let weatherBounce = 1;
/**
 * What still bounces under a closed deck (share of a clear day's): the sky's own light, seen by a camera that opens up.
 * With it wet concrete drops about as much from its dry look as the road does, and stays paler than wet asphalt.
 */
const SKY_BOUNCE = 0.5;
/**
 * A weather's share of the dry day's bounce light: it is sunlight off the road, so clouds take most of it, and a wet road
 * and a wet face throw back half. Without it wet concrete stayed as bright as in the sun, beside stone that goes dark.
 */
const bounceUnder = (look: { sun: number; wet: number }): number =>
  Math.min(1, look.sun + SKY_BOUNCE) * (1 - 0.5 * look.wet);
function applyNight(f: Fudge): void {
  f.m.emissiveIntensity =
    f.emissive * (1 - (1 - NIGHT_BOUNCE) * structureNight) * weatherBounce;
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
/**
 * Night level and weather for the structure materials (the game and the viewers call it with `Environment.lightNeed` and
 * `Environment.weatherLook`).
 */
export function setStructureNight(
  level: number,
  look: { sun: number; wet: number } = { sun: 1, wet: 0 },
): void {
  structureNight = level;
  weatherBounce = bounceUnder(look);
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
  readonly models = new Map<string, BufferGeometry>();
  /** By `<material>:<cell>`. */
  readonly placed = new Map<string, PieceSet>();
  /** Model `key` (made by `make` the first time: a builder in the piece's own frame, +X along, +Y up). */
  model(key: string, make: () => Builder): string {
    if (!this.models.has(key)) this.models.set(key, make().geometry());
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
    const at = PIECE_AT.set(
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
    if (!set)
      this.placed.set(cell, (set = { mat, models: [], at: [], tints: [] }));
    at.toArray(set.at, set.models.length * 16);
    set.models.push(key);
    set.tints.push(tint);
  }
}
const PIECE_AT = new Matrix4();
/** The pieces of one batch: each one's model, matrix (16 numbers) and tint. */
export interface PieceSet {
  mat: 'jersey' | 'rail';
  models: string[];
  at: number[];
  tints: (RGB | undefined)[];
}

/** The batch of a set of pieces. */
export function pieceMesh(
  { mat, models: list, at, tints }: PieceSet,
  models: ReadonlyMap<string, BufferGeometry>,
): BatchedMesh {
  let vertices = 0;
  let indices = 0;
  for (const key of new Set(list)) {
    const g = models.get(key)!;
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
  list.forEach((model, i) => {
    let g = ids.get(model);
    if (g === undefined)
      ids.set(model, (g = b.addGeometry(models.get(model)!)));
    const id = b.addInstance(g);
    b.setMatrixAt(id, PIECE_AT.fromArray(at, i * 16));
    const tint = tints[i];
    if (tint) b.setColorAt(id, c.setRGB(tint[0], tint[1], tint[2]));
  });
  b.computeBoundingSphere();
  return b;
}

export class Parts {
  private map = new Map<
    string,
    {
      stone: Builder;
      conc: Builder;
      /** Village masonry (`NetworkDef.masonry`, `MASONRY`). */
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
  /** `stained`: the `stone` is the map's dirty mixed stone. */
  constructor(private readonly stained = false) {}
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
  /** The builders village masonry and dirty stone walls go in: gathered over 2 x 2 tiles, for fewer meshes of the little there is. */
  masonryAt(x: number, z: number) {
    const s = 2 * TILE;
    return this.at(Math.floor(x / s) * s, Math.floor(z / s) * s);
  }
  /** The builders' geometries, each with its part's name. */
  *geometries(): Generator<[PartId, BufferGeometry]> {
    for (const p of this.map.values())
      for (const id of PART_IDS)
        if (!p[id].empty())
          yield [
            id === 'stone' && this.stained ? 'mixed' : id,
            p[id].geometry(),
          ];
  }
}

/** The parts in the order they are added to the scene. */
const PART_IDS = [
  'stone',
  'conc',
  'rubble',
  'block',
  'aged',
  'jersey',
  'metal',
  'rail',
  'paint',
  'light',
  'ceil',
  'girder',
  'fence',
  'mfence',
  'gfence',
  'sfence',
] as const;
export type PartId = (typeof PART_IDS)[number] | 'mixed';

const PART_MATERIALS: Record<PartId, () => MeshStandardMaterial> = {
  stone: () => structureMaterials().stone,
  conc: () => structureMaterials().concrete,
  rubble: () => masonryMaterial('rubble'),
  block: () => masonryMaterial('block'),
  // (the bridges' cast concrete: no formwork joints, unlike the structures')
  aged: () => bridgeMaterials().concrete,
  mixed: () => mixedStone(),
  jersey: () => jerseyMaterial(),
  metal: () => bridgeMaterials().metal,
  rail: () => (railMat ??= guardRailMaterial()),
  paint: () => paintedSteel(),
  light: () =>
    (glowMat ??= new MeshStandardMaterial({
      vertexColors: true,
      emissive: 0xfff2d0,
      emissiveIntensity: 1.6,
      roughness: 0.6,
    })),
  ceil: () => ceilingMaterials().concrete,
  girder: () => ceilingMaterials().steel,
  fence: () => chainLinkMaterial(),
  mfence: () => medianFenceMaterial(),
  gfence: () => greenFenceMaterial(),
  sfence: () => slatFenceMaterial(),
};
let glowMat: MeshStandardMaterial | undefined;

/** The mesh of a part's geometry. */
export function partMesh(id: PartId, g: BufferGeometry): Mesh {
  const m = structureMesh(g, PART_MATERIALS[id]());
  m.name = `net:part:${id}`;
  if (id === 'fence' || id === 'mfence' || id === 'gfence')
    m.castShadow = false;
  return m;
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

export interface Frame {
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

export function frameAt(w: Way, s: number): Frame {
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
export function rowsBetween(w: Way, s0: number, s1: number): number[] {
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
export const FAR_ROW_MAX = 10;
/** ...where the rows dropped lie on the straight line between those kept: in plan (m) and in height (m, under the
 * paint's lift: lines sampled on the true surface stay over the drawn one). */
export const FAR_ROW_PLAN = 0.03;
export const FAR_ROW_RISE = 0.003;

/**
 * Way w's rows `ss` with those that show nothing dropped: past STAGE_NEAR from the stage road, where no other road,
 * plaza or merge is near, and its pavement edges, kerbs and sidewalks run straight and even between the rows kept.
 */
export function thinRows(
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
  // (a row's place is cheap to ask for, what stands beside it is not: most rows drop out on the first)
  const frames = ss.map((s) => frameAt(w, s));
  const once = <T>(of: (k: number) => T) => {
    const known: (T | undefined)[] = [];
    return (k: number): T => (known[k] ??= of(k));
  };
  const pts = once((k) =>
    ts.map((t) => {
      const fr = frames[k];
      const [x, z] = lat(fr, t);
      return [x, net.surfaceAt(w, fr.i, fr.f, t), z];
    }),
  );
  const quiet = once((k) => {
    const fr = frames[k];
    if (!farFromStage(net, fr.x, fr.z)) return false;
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
    return probes.every((t) => {
      const [x, z] = lat(fr, t);
      const h = net.surfaceAt(w, fr.i, fr.f, t);
      return (
        !field.pavedByOther(x, z, h, w, 0.2, 1.5) &&
        field.plazaDrawn(x, z, 0) === undefined
      );
    });
  });
  // (what else a row decides: its pavement, each side's skirt open or not, a wall or deck there; '' where a face runs
  // down to lower land beside it - `slabSkirt`, `kerbFace` - whose foot follows the land row by row)
  const look = once((row) => {
    const fr = frames[row];
    let mat = net.pavementAt(w, fr.i) === 'concrete' ? '1' : '0';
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
        const skirt = skirtRow(net, field, w, ss[row], left);
        mat += skirt.open ? 'o' : 'c';
        if (!skirt.open) continue;
        t = sg * (pave + SKIRT_W);
        top = skirt.toe[1];
      }
      const [x, z] = lat(fr, t);
      const land = faceLand(field, fr, x, z, sg);
      if (top - Math.max(top - FACE_MAX, Math.min(top, land - 0.05)) > 0.1)
        return '';
    }
    return mat;
  });
  const out = [ss[0]];
  let a = 0;
  while (a < ss.length - 1) {
    // (the furthest row c from a with every row between quiet and on the line a-c)
    let c = a + 1;
    for (let n = a + 2; n < ss.length; n++) {
      if (ss[n] - ss[a] > FAR_ROW_MAX) break;
      let ok = true;
      for (let m = a + 1; m < n && ok; m++) {
        const f = (ss[m] - ss[a]) / (ss[n] - ss[a]);
        for (let q = 0; q < ts.length && ok; q++) {
          const [ax, ay, az] = pts(a)[q];
          const [nx, ny, nz] = pts(n)[q];
          const [mx, my, mz] = pts(m)[q];
          ok =
            Math.hypot(ax + (nx - ax) * f - mx, az + (nz - az) * f - mz) <=
              FAR_ROW_PLAN && Math.abs(ay + (ny - ay) * f - my) <= FAR_ROW_RISE;
        }
      }
      if (!ok) break;
      // (every row of the span quiet, its ends too: a junction mouth, a taper or a skipped piece ends a span)
      const b = n - 1;
      if (
        !quiet(a) ||
        !quiet(n) ||
        !quiet(b) ||
        !look(a) ||
        look(b) !== look(a) ||
        look(n) !== look(a)
      )
        break;
      c = n;
    }
    out.push(ss[c]);
    a = c;
  }
  return out;
}

export const lat = (fr: Frame, t0: number): [number, number] => {
  const t = scaled(fr.w) ? worldT(fr.w, fr.i, fr.f, t0) : t0;
  return [fr.x + fr.tz * t, fr.z - fr.tx * t];
};

/** The verge between the foot and a cut wall on the surveyed line at frame fr (m, `Way.wallOut`). */
export function vergeAt(fr: Frame, side: 0 | 1): number {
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
export function sideShift(fr: Frame, side: 0 | 1): number {
  const w = fr.w;
  if (!scaled(w)) return 0;
  const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
  return (side === 0 ? -1 : 1) * pave * (1 - scaleAt(w, fr.i, fr.f, side));
}

/** A sweep row at frame fr, height y, moved `shift` m sideways (`sideShift`), half width hw. */
export function rowOf(fr: Frame, y: number, shift = 0, hw = 0): Row {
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

/** A gravel ribbon piece: position, uv and the wheel-track frame `grX` (gravel-road.ts) per vertex. */
export class GravelAcc {
  constructor(
    readonly relief?: GravelRelief,
    readonly stone?: GravelStone,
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
  geometry(): BufferGeometry | undefined {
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
    return g;
  }
}

/** What a gravel ribbon is made of: a surveyed stage's relief, its map's side roads' stone, or neither (v1's gravel). */
export interface GravelLook {
  relief?: GravelRelief;
  stone?: GravelStone;
}

/** The mesh of a gravel ribbon piece. */
export function gravelMesh(
  { relief, stone }: GravelLook,
  g: BufferGeometry,
): Mesh {
  const m = new Mesh(
    g,
    stone ? sideGravelMaterial(stone) : gravelMaterial(relief),
  );
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  // before the terrain (0): its fragments under the road fail the depth test and are never shaded (v1's ribbon)
  m.renderOrder = -0.2;
  m.name = 'net:gravel';
  return m;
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

/**
 * The drawn land a step's face at (x, z) reaches down to: the lowest of the land just outside and the cut band inside
 * (`NetField` stepCut), as the 1 m terrain mesh sags between them under the face's foot.
 */
export function faceLand(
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
export const FACE_MAX = 4;
/** Fresh road paint's colour (sRGB; the worn tile's `ROAD_PAINT`, engine/textures.ts). */
const FRESH_PAINT = '#d6d6ce';
export const cellKey = (cx: number, cz: number) =>
  (cx + 32768) * 65536 + cz + 32768;
const FENCE_TS = 0.8;
/** Its mesh darker than a new fence: weathered galvanised steel (opposite-lane frames s07 1:05-1:11). */
const MEDIAN_FENCE_TONE: [number, number, number] = [0.22, 0.21, 0.2];
