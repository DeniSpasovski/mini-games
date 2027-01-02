/** The network mesh's walls and fences: chain link, pipe rails, road fences, wall runs. */
import { Builder, railing, type RGB, type Row, type SP } from '../bridge-mesh';
import { weatheredFace } from '../cut-wall-mesh';
import { type Projection } from './alignment';
import type { EdgeData } from './types';
import { isLimited, type NetField } from './field';
import {
  goreAt,
  BARRIER_OFF,
  type Network,
  runsOf,
  ST_DECK,
  ST_TUNNEL,
  WALL_CUT,
  WALL_FILL,
  wallOff,
  type Way,
  worldT,
} from './network';
import {
  CAP_REACH,
  COLUMN,
  COLUMN_HALF,
  COLUMN_RUST,
  COLUMN_RUST_H,
  CONC,
  DECK_EDGE_H,
  EDGE_WALL_H,
  FILL_W,
  type Frame,
  HALL_COLUMN_BACK,
  HALL_COLUMN_EVERY,
  HALL_REACH,
  HALL_WALL_H,
  LANE_WALL_W,
  LEDGE_KERB,
  LEDGE_KERB_STEP,
  LEDGE_ROAD_REACH,
  LEDGE_SLIT,
  LEDGE_SLIT_STEP,
  PIT_LIFT,
  PIT_MAX,
  PIT_MIN,
  LEDGE_KERB_W,
  LEDGE_LAP,
  LEDGE_LIP,
  LEDGE_SINK,
  LOW_CAP,
  MASONRY,
  PARAPET_H,
  PARAPET_OUT,
  PAST_REACH,
  Parts,
  RETAIN,
  PARAPET_MIN,
  PARAPET_REACH,
  ROADWAY,
  SIDE_GIRDER,
  SIDE_GIRDER_DROP,
  SIDE_GIRDER_HALF,
  STONE,
  Tiles,
  WALK,
  WALK_PROBE,
  WALL_BACK,
  WALL_COPING,
  WALL_RAIN,
  WALL_STREET_KERB,
  WALL_STREET_LEVEL,
  WING_SINK,
  frameAt,
  lat,
  rowOf,
  rowsBetween,
  sideShift,
  underStreets,
  vergeAt,
} from './mesh-base';
import { markings, paintStrip } from './mesh-paint';
import { pastHeadwall, portalCross } from './mesh-tunnels';
import {
  asphaltStrip,
  lawnStrip,
  lawnToLand,
  meshHeight,
  stepsDown,
  walkStrip,
} from './mesh-ways';
import { jerseyOnFill } from './mesh-barriers';
import { Noise2D } from '../../../../shared/noise';
import { hash3 } from '../../../../shared/rng';

// --- walls ------------------------------------------------------------------------------------------------------------------

/** A village wall's top stones: a slab this thick (m), standing this far proud of the face, in this shade. */
const COPE_H = 0.2;
const COPE_OUT = 0.07;
const COPE: RGB = [0.52, 0.43, 0.32];
/** ... the same on the darker stone scans (rubble and block walls). */
const COPE_STONE: RGB = [0.95, 0.82, 0.64];
const COPE_L = 1.4;
/** ... the tone of the moss and damp at the foot. */
const MOSS: RGB = [0.44, 0.66, 0.24];
const mossNoise = new Noise2D(2741);

type FacePoint = { x: number; z: number; bot: number; top: number };

/** The stained stone walls' coping: a concrete course this high (m) along the top of the face. */
const MIXED_COPE_H = 0.3;
const MIXED_COPE: RGB = [0.72, 0.67, 0.58];
/** ... the big pale blocks at their foot: this high over the road, this proud of the face (m). */
const MIXED_FOOT_H = 0.5;
const MIXED_FOOT_OUT = 0.05;
const MIXED_FOOT: RGB = [0.74, 0.7, 0.64];
/** ... the soot under the coping: how deep it reaches (m). */
const SOOT_H = 1.6;

/** A stained stone wall's face: sooty under the coping in stretches, splashed dark at the foot (vertex colours). */
function sootyFace(b: Builder, face: FacePoint[], color: RGB): void {
  const tone = (k: number): RGB => [color[0] * k, color[1] * k, color[2] * k];
  b.bands(
    face.map((p) => {
      const h = Math.max(0.1, p.top - p.bot);
      const soot = 0.66 + 0.24 * mossNoise.noise2(p.x / 9 + 70, p.z / 9 + 70);
      const k = 1 + 0.1 * mossNoise.noise2(p.x / 5, p.z / 5);
      return {
        x: p.x,
        z: p.z,
        rows: [
          [p.bot, tone(0.62 * k)],
          [p.bot + Math.min(1.1, h * 0.3), tone(k)],
          [p.top - Math.min(SOOT_H, h * 0.4), tone(k)],
          [p.top, tone(soot)],
        ],
      };
    }),
  );
}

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
 * The top stones along a village wall (in its own material, so no extra mesh): separate slabs about `COPE_L` long, each
 * its own shade, standing proud of the face. `back` is the far side of the wall's body, `depth` the stones' (m).
 */
function copingStones(
  b: Builder,
  face: FacePoint[],
  back: FacePoint[],
  depth: number,
  base: RGB,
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
      const col: RGB = [base[0] * tone, base[1] * tone, base[2] * tone];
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

/** Chain-link on a cut wall: height, post spacing (m), mesh texture scale (half v1's: ~10 cm diamonds, frames s07). */
const FENCE_H = 2.2;
const FENCE_POST = 3;
const STEEL: RGB = [0.52, 0.54, 0.55];
/** Posts of the coated fences (`roadFences` green, slatted). */
const FENCE_GREEN: RGB = [0.12, 0.2, 0.16];
/** Chain-link on the parapets of a bridge over the parkway (m over the parapet cap): 2.5 m over the walk (video 1:39). */
export const PARAPET_FENCE_H = 1.9;
/** Chain-link on a tunnel's own headwall coping (m). */
export const HEADWALL_FENCE_H = 2.4;
/** ... on a low parapet (m over the deck). */
export const FENCED_PARAPET_H = 0.6;
/** Chain-link on the median barrier (m over the barrier's top). */
export const MEDIAN_FENCE_H = 1.8;
/** ... on thin dark posts. */
export const MEDIAN_FENCE_POST: RGB = [0.2, 0.2, 0.19];

/** Chain-link mesh on posts along `rows` at lateral `off`, from `base` m over the rows' height, `h` m tall. */
export function chainLink(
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
export function pipeRail(
  b: Builder,
  rows: Row[],
  off: number,
  sg: number,
): void {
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

/** A fence of `NetworkDef.fenceBeside`: its height, and its rows' spacing (m). */
const SIDE_FENCE_H = 1.4;
const SIDE_FENCE_STEP = 2;

/** The ground rows of each of `NetworkDef.fenceBeside`, broken where a road is in the way. */
export function fenceBesideRuns(net: Network, field: NetField): Row[][] {
  return net.fenceBeside.flatMap(({ edge, side, off, to }) =>
    net.ways
      .filter((w) => (w as Way & { edge?: EdgeData }).edge?.id === edge)
      .flatMap((w) => {
        const out: Row[][] = [];
        let run: Row[] = [];
        const flush = () => {
          if (run.length >= 2) out.push(run);
          run = [];
        };
        const t = side === 0 ? w.sec.paveL + off : -(w.sec.paveR + off);
        const end = Math.min(to ?? Infinity, w.al.length);
        const n = Math.ceil(end / SIDE_FENCE_STEP);
        for (let k = 0; k <= n; k++) {
          const fr = frameAt(w, (end * k) / n);
          const [x, z] = lat(fr, t + sideShift(fr, side));
          const y = field.ground(x, z);
          // (pavement alone: the A2's shoulder is the grass it stands in)
          if (
            !Number.isFinite(y) ||
            field.pavedByOther(x, z, y, w, 0.2, 1.5, false)
          )
            flush();
          else run.push({ x, z, y, tx: fr.tx, tz: fr.tz, d: fr.s, hw: 0 });
        }
        flush();
        return out;
      }),
  );
}

export function fenceBeside(net: Network, field: NetField, parts: Parts): void {
  for (const run of fenceBesideRuns(net, field))
    chainLink(parts.at(run[0].x, run[0].z), run, 0, 0, SIDE_FENCE_H);
}

/** A sidewalk's stone wall (m): its thickness, its coping's height and overhang, a point at least this often. */
const WALK_WALL_W = 0.45;
const WALK_COPE_H = 0.22;
const WALK_COPE_OUT = 0.05;
const WALK_WALL_STEP = 2;

/** `NetworkDef.sidewalkWalls`: both faces down to the pavement and to the land below, under a flat coping. */
export function sidewalkWalls(
  net: Network,
  field: NetField,
  parts: Parts,
): void {
  for (const { at, height } of net.sidewalkWalls) {
    const street: FacePoint[] = [];
    const land: FacePoint[] = [];
    const line = polyline(at, WALK_WALL_STEP);
    let pavement = 0;
    line.forEach(([x, z], i) => {
      const a = line[Math.max(0, i - 1)];
      const b = line[Math.min(line.length - 1, i + 1)];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      // (out over the land below: left of the line)
      const nx = (b[1] - a[1]) / d;
      const nz = -(b[0] - a[0]) / d;
      pavement = field.top(x - nx * 0.3, z - nz * 0.3)?.h ?? pavement;
      const top = pavement + height;
      street.push({ x, z, bot: pavement - 0.2, top });
      let foot = pavement;
      for (const o of [0.3, 0.8, 1.5]) {
        const gx = x + nx * (WALK_WALL_W + o);
        const gz = z + nz * (WALK_WALL_W + o);
        foot = Math.min(foot, field.ground(gx, gz) - field.meshSink(gx, gz));
      }
      land.push({
        x: x + nx * WALK_WALL_W,
        z: z + nz * WALK_WALL_W,
        bot: foot - 0.4,
        top,
      });
    });
    const { stone } = parts.masonryAt(at[0], at[1]);
    const { conc } = parts.at(at[0], at[1]);
    // (the faces' winding: the land's runs against the line)
    sootyFace(stone, street, STONE);
    sootyFace(stone, [...land].reverse(), STONE);
    const ends = [
      [land[0], street[0]],
      [street[street.length - 1], land[land.length - 1]],
    ];
    for (const end of ends) sootyFace(stone, end, STONE);
    const cope = (p: FacePoint, q: FacePoint) => {
      const k = WALK_COPE_OUT / WALK_WALL_W;
      const x = p.x + (p.x - q.x) * k;
      const z = p.z + (p.z - q.z) * k;
      return { x, z, bot: p.top - WALK_COPE_H, top: p.top };
    };
    const front = street.map((p, i) => cope(p, land[i]));
    const back = land.map((p, i) => cope(p, street[i]));
    conc.wall(front, MIXED_COPE);
    conc.wall([...back].reverse(), MIXED_COPE);
    conc.wall([back[0], front[0]], MIXED_COPE);
    conc.wall([front[front.length - 1], back[back.length - 1]], MIXED_COPE);
    conc.grid(
      front.map((p, i) => [
        [p.x, p.top, p.z],
        [back[i].x, back[i].top, back[i].z],
      ]),
      MIXED_COPE,
    );
  }
}

/** The points of a line (x, z pairs), one at least every `step` m. */
function polyline(at: number[], step: number): [number, number][] {
  const out: [number, number][] = [[at[0], at[1]]];
  for (let i = 2; i < at.length; i += 2) {
    const [x0, z0, x1, z1] = at.slice(i - 2, i + 2);
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step);
    for (let k = 1; k <= n; k++)
      out.push([x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n]);
  }
  return out;
}

export function roadFences(
  net: Network,
  field: NetField,
  w: Way,
  parts: Parts,
): void {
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
export function laneBars(net: Network, w: Way, tiles: Tiles): void {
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
export function goreHatches(net: Network, field: NetField, tiles: Tiles): void {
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
    +w.wallWing[side][i] +
    +net.ownWall(w, side, w.al.s[i]);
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
export function hallColumns(net: Network, w: Way, parts: Parts): void {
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
  // (the two halves of a road running on through a T meet as at a joint, on the side no road joins)
  const ends =
    nd && net.wallRunsPast(nd) && nd.through!.includes(w)
      ? nd.ends.filter((e) => nd.through!.includes(e.way))
      : nd?.kind === 'joint'
        ? nd.ends
        : [];
  if (ends.length !== 2) return undefined;
  if (end ? w.merge1 : w.merge0) return undefined;
  const o = ends.find((e) => e.way !== w);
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
  // (nor does it ease to one under a street bridge, on down there: no dip in the coping before the bridge)
  const under = net.measuredWays().some((m) => {
    const x = w.al.x[iw];
    const z = w.al.z[iw];
    return m.al.x.some((mx, k) => Math.hypot(mx - x, m.al.z[k] - z) < 15);
  });
  return {
    dt: Math.max(0, line(q, iq, qs) - line(w, iw, side)),
    dTop: tunnel || under ? 0 : (top(q, iq, qs) - top(w, iw, side)) / 2,
  };
}

/**
 * The city street's level over a cut wall's top that lies in a pit under it, open to the sky: the wall comes out from
 * under a deck there and still stands at the soffit's height. -Infinity elsewhere.
 */
function streetOver(
  field: NetField,
  fr: Frame,
  t: number,
  sg: number,
  top: number,
): number {
  let level = -Infinity;
  let n = 0;
  for (const o of [WALL_BACK * 0.4, WALL_BACK * 0.7, WALL_BACK]) {
    const [x, z] = lat(fr, t + sg * o);
    const over = field.top(x, z);
    if (over && over.h > top + PIT_MIN) return -Infinity;
    const h = field.underDrawn(x, z);
    if (h === undefined) continue;
    if (h < top + PIT_MIN || h > top + PIT_MAX) return -Infinity;
    level = Math.max(level, h);
    n++;
  }
  if (n < 2) return -Infinity;
  // (beside a street bridge's end that street is paved over it)
  return field.net.bridgeEndStreet(...lat(fr, t))
    ? level - PIT_LIFT
    : level + PIT_LIFT;
}

/** A wall under a street bridge's end stops this far under its road (m): the crossing street may lie lower there. */
const WALL_UNDER_STREET = 1.1;
/** That bridge's deck reaches this far past its first / last deck sample (m). */
const DECK_LAP = 1.5;

/** The road level of the street bridge of measured width (patch `sideWidths`) over (x, z), undefined elsewhere. */
function deckOver(net: Network, x: number, z: number): number | undefined {
  for (const q of net.measuredWays()) {
    const edges = net.deckEdges(q);
    if (!edges) continue;
    for (const [a, b] of runsOf(q.st, ST_DECK))
      for (let i = a; i <= b; i++) {
        const dx = x - q.al.x[i];
        const dz = z - q.al.z[i];
        const along = dx * q.al.tx[i] + dz * q.al.tz[i];
        const t = dx * q.al.tz[i] - dz * q.al.tx[i];
        if (t > edges[0] || t < -edges[1]) continue;
        const step = q.al.s[Math.min(i + 1, q.al.n - 1)] - q.al.s[i] || 2;
        if (
          along < (i === a ? -DECK_LAP : -step / 2 - 0.05) ||
          along > (i === b ? DECK_LAP : step / 2 + 0.05)
        )
          continue;
        return net.surfaceAt(q, i, 0, 0);
      }
  }
  return undefined;
}

export function walls(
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
        // (the map's landmark draws this face itself)
        if (kind === WALL_CUT && net.ownWall(w, side, w.al.s[im])) continue;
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
        // (dirty stone: the course of big blocks at the foot of a cut wall)
        const footing: FacePoint[] = [];
        const cap: Row[] = [];
        // (per row: brought up to the street over it, `streetOver`)
        const raised: boolean[] = [];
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
            // (past the edge of the deck it runs under: up to the street behind it again, no pit in the pavement beside
            // the bridge's sidewalk, 6 860 m)
            const over =
              w.wallLane[side][kk] || wingRun
                ? -Infinity
                : streetOver(field, fr, tWall + v, sg, top);
            raised.push(over > top);
            top = Math.max(top, over);
            // (under a street bridge's corner the crossing street is paved over it, `streetApron`: none of its stones in
            // those lanes, Park Lane's bridge 6 850 m)
            if (!w.wallLane[side][kk] && w.st[kk] !== ST_TUNNEL)
              for (const o of [0, WALL_BACK]) {
                const deck = deckOver(net, ...lat(fr, tWall + v + sg * o));
                if (deck !== undefined && Math.abs(deck - top) < 1.5)
                  top = Math.min(top, deck - WALL_UNDER_STREET);
              }
            face.push({ x, z, bot: E - 0.3, top });
            const [fx, fz] = lat(fr, tWall + v - sg * MIXED_FOOT_OUT);
            footing.push({
              x: fx,
              z: fz,
              bot: E - 0.3,
              top: Math.min(E + MIXED_FOOT_H, top - MIXED_COPE_H),
            });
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
        const mixed = net.stained && style.wall === 'stone' && !village;
        const b = village
          ? parts.masonryAt(face[0].x, face[0].z)[village]
          : style.wall === 'stone'
            ? // (gathered over 2 x 2 tiles where the copings are meshes of their own)
              (mixed ? parts.masonryAt(face[0].x, face[0].z) : p).stone
            : p.conc;
        const color = village
          ? MASONRY[village].color
          : style.wall === 'stone'
            ? STONE
            : (style.tint ?? RETAIN);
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
          weatheredFace(b, [...face].reverse(), color, WALL_RAIN);
        else if (village) {
          mossyFace(b, face, color);
          copingStones(
            b,
            face,
            kind === WALL_CUT ? rear : inner,
            style.coping ?? WALL_COPING,
            village === 'aged' ? COPE : COPE_STONE,
          );
        } else if (mixed) {
          sootyFace(b, face, color);
          if (footing.length > 1 && !wingRun && !w.wallLane[side][i0])
            p.conc.wall(footing, MIXED_FOOT);
        } else b.wall(face, color);
        if (inner.length) b.wall(inner, color);
        // (a cut wall's cap - not a wing's, nor a lane wall's - over a street or sidewalk behind it is that pavement)
        const ledge = kind === WALL_CUT && !w.wallLane[side][i0] && !wingRun;
        // (a street or its sidewalk just behind the cap, at the cap's level: the cap is that pavement)
        // (a street's asphalt behind it, not a sidewalk: the cap is that street's paving out to the coping)
        const street: boolean[] = [];
        const levelAt = cap.map(() => Infinity);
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
          if (hit) levelAt[k] = Math.abs(hit.h - r.y);
          const level = levelAt[k] < WALL_STREET_LEVEL;
          // (a city street's trench only: along the parkway's cut the top is a sidewalk, Queens Blvd 7 600 m)
          street[k] =
            !isLimited(w) && !!hit && hit.surface.startsWith('asphalt');
          if (w.wallCarried[side][kk])
            return level || !hit || hit.h > r.y - WALL_STREET_KERB;
          return level;
        });
        // (one sample a little further off that level, between two that are on it, is the same pavement: no lone block of
        // the wall's stone in it, the bridge at 6 850 m)
        for (let k = 1; k < cap.length - 1; k++)
          if (!paved[k] && paved[k - 1] && paved[k + 1])
            paved[k] = levelAt[k] < WALL_STREET_LEVEL * 2;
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
        // (... on the survey's own roadbed there is no ledge: the street's asphalt runs out to the coping, Union Tpke
        // 7 150 m)
        const at = (k: number, off: number): [number, number] => [
          cap[k].x + cap[k].tz * off,
          cap[k].z - cap[k].tx * off,
        ];
        const onBed = cap.map((r, k) => {
          if (!paved[k]) return false;
          // (not where the wall's top steps down to another level: no sheet of asphalt down that step)
          if (
            [cap[k - 1], cap[k + 1]].some((q) => q && Math.abs(q.y - r.y) > 1)
          )
            return false;
          // (a city street's own trench: no pale strip between its wall and the street beside it, Austin St 7 140 m)
          return (
            !isLimited(w) ||
            field.roadbed(...at(k, (tWall + sg * WALL_COPING + capBack[k]) / 2))
          );
        });
        const roadwayAt = (k: number, back: number) => {
          const hit = field.top(...at(k, capBack[k] + sg * back));
          return !!hit && ROADWAY.has(hit.surface);
        };
        // (with a roadway drawn right behind it: a ledge before a strip of land stays, Highland Blvd)
        const onRoad = onBed.map(
          (on, k) => raised[k] || (on && roadwayAt(k, 0.15)),
        );
        // (... and on along that street to where its lanes draw away from the wall: no pale corner left at the end, the
        // bridge at 6 850 m)
        for (const d of [1, -1])
          for (let q = 1; q < cap.length; q++) {
            const k = d > 0 ? q : cap.length - 1 - q;
            if (onRoad[k - d] && onBed[k] && !onRoad[k])
              onRoad[k] = LEDGE_ROAD_REACH.some((o) => roadwayAt(k, o));
          }
        // (its outer edge at the street's own: no lip of 2-3 cm along the lanes, a dark line at 6 930 m)
        const lip = cap.map((r, k) => {
          if (!onRoad[k]) return 0;
          const hit = field.top(...at(k, capBack[k] + sg * 0.15));
          const d = hit && ROADWAY.has(hit.surface) ? hit.h - r.y : 0;
          return Math.abs(d) < LEDGE_LIP ? d - 0.003 : 0;
        });
        // (... and where the lanes draw away from the wall, on out to their edge: no slit between, the bridge at 6 885 m)
        const beyond = cap.map((r, k) => {
          if (!onRoad[k] || roadwayAt(k, 0.15)) return undefined;
          for (let o = 0.25; o <= LEDGE_SLIT; o += 0.1) {
            const hit = field.top(...at(k, capBack[k] + sg * o));
            if (
              hit &&
              ROADWAY.has(hit.surface) &&
              Math.abs(hit.h - r.y) < LEDGE_SLIT_STEP
            )
              return { o: o + 0.1, d: hit.h - r.y - 0.005 };
          }
          return undefined;
        });
        for (let k = 1; k < cap.length; k++) {
          const pair = [k - 1, k];
          if (!pair.every((q) => onRoad[q]) || !pair.some((q) => beyond[q]))
            continue;
          const rows = pair.map((q) => ({
            ...cap[q],
            x: at(q, capBack[q] - sg * 0.02)[0],
            y: cap[q].y + lip[q],
            z: at(q, capBack[q] - sg * 0.02)[1],
            hw: (beyond[q]?.o ?? 0) + 0.04,
          }));
          asphaltStrip(
            tiles,
            rows,
            [0, 0, 0],
            [0, 0, sg],
            pair.map((q) => beyond[q]?.d ?? 0),
          );
        }
        // (beyond a short ledge the body's top lies under that street: no slab edge standing out of its lanes)
        const short = capBack.map(
          (t, k) => paved[k] && Math.abs(t - tWall) < WALL_BACK - 0.05,
        );
        // (a street's roadway close behind and lower than the cap: the wall is a parapet along that street - its thin
        // top, its own back, the asphalt out to it - never a shelf as wide as the body, Austin St 7 080 m)
        const beside = cap.map((r, k) => {
          if (!street[k]) return undefined;
          for (let o = WALL_COPING + 0.1; o < WALL_BACK; o += 0.1) {
            const off = tWall + sg * o;
            const hit = field.top(r.x + r.tz * off, r.z - r.tx * off);
            if (
              hit &&
              ROADWAY.has(hit.surface) &&
              hit.h < r.y - PARAPET_MIN &&
              hit.h > r.y - PARAPET_REACH
            )
              return { o, h: hit.h };
          }
          return undefined;
        });
        const over = beside.map((q, k) => (paved[k] ? undefined : q));
        // (and on along it where the cap comes down near a ledge's height: one top, no slab across the street)
        for (let k = 1; k < over.length; k++)
          if (over[k - 1]) over[k] ??= beside[k];
        for (let k = over.length - 2; k >= 0; k--)
          if (over[k + 1]) over[k] ??= beside[k];
        rear.forEach((r, k) => {
          if (short[k]) r.top -= LEDGE_SINK + Math.max(0, capStep[k]);
          const st = over[k];
          if (st) r.top = Math.min(r.top, st.h - LEDGE_SINK);
        });
        if (rear.length) b.wall(rear, color);
        // coping / cap: a slab on top reaching back over the land behind
        const back =
          kind === WALL_CUT
            ? sg * (w.wallLane[side][i0] ? LANE_WALL_W : WALL_BACK)
            : -sg * FILL_W;
        // (dirty stone: a concrete course along the top, its front down the face)
        const top: Builder = mixed ? p.conc : b;
        const topColor = mixed ? MIXED_COPE : capColor;
        const copeFront = (out: number) => {
          if (mixed)
            p.conc.strip(cap, [out, -MIXED_COPE_H, 0], [out, 0, 0], MIXED_COPE);
        };
        /** The coping's offsets, front to back: its ends are closed between them. */
        let cope: [number, number] | undefined;
        const copeTop = (tc: number) => {
          const out = tWall - sg * 0.08;
          cope = [out, tc];
          const col = mixed ? MIXED_COPE : color;
          top.strip(cap, [out, 0, 0], [tc, 0, 0], col, false);
          copeFront(out);
        };
        if (wingRun && !thin) {
          // a wing: the stone coping along its face, the body behind it under the earth it holds (no wide slab on top
          // seen from the driver's seat, as on the abutment it steps down from)
          const tc = tWall + sg * WALL_COPING;
          copeTop(tc);
          b.strip(cap, [tc, 0, 0], [tc, -WING_SINK, 0], color);
          b.strip(
            cap,
            [tc, -WING_SINK, 0],
            [tWall + back, -WING_SINK, 0],
            color,
            false,
          );
        } else if (kind === WALL_CUT && !w.wallLane[side][i0]) {
          // the coping (the wall's stone, or concrete on dirty stone); behind it, over a wall carrying a street's edge or with one right behind, the sidewalk
          // (drive videos s06 0:55-0:59: a thin coping, the railing, then the pavement - no band of stone)
          const tc = tWall + sg * WALL_COPING;
          copeTop(tc);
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
          // (a wall along the city's streets: its ledge is a sidewalk, in their own jointed slabs)
          const city = cap.some((r, k) => {
            const off = tWall + sg * WALL_BACK;
            return (
              paved[k] &&
              field.underDrawn(r.x + r.tz * off, r.z - r.tx * off, true) !==
                undefined
            );
          });
          // (a street behind: its asphalt, Austin St 7 140 m - the concrete was a sidewalk standing where there is none)
          const paving = (
            run: Row[],
            a: SP,
            b: SP,
            asphalt: boolean,
            rise?: number[],
          ): void => {
            if (asphalt) asphaltStrip(tiles, run, a, b, rise);
            else if (city && !stepsDown(run)) walkStrip(tiles, run, a, b);
            else p.conc.strip(run, a, b, WALK, false);
          };
          const asphalt = (k: number) => street[k] || onRoad[k];
          if (reach.some((o) => o > 0)) {
            const rows = cap.map((r, k) => ({
              ...r,
              hw: reach[k] + (reach[k] ? 0.3 : 0),
            }));
            let a = 0;
            for (let k = 1; k <= rows.length; k++) {
              if (k < rows.length && asphalt(k) === asphalt(a)) continue;
              paving(
                rows.slice(Math.max(0, a - 1), Math.min(rows.length, k + 1)),
                [tWall + back - sg * 0.05, 0, 0],
                [tWall + back - sg * 0.05, 0, sg],
                asphalt(a),
              );
              a = k;
            }
          }
          let a = 0;
          for (let k = 1; k <= cap.length; k++) {
            if (
              k < cap.length &&
              carriedAt(k) === carriedAt(a) &&
              !over[k] === !over[a]
            )
              continue;
            // (the step between a paved stretch and the coping is the coping's: no pale slab sloping up to it)
            const run = carriedAt(a)
              ? cap.slice(a, k)
              : cap.slice(Math.max(0, a - 1), Math.min(cap.length, k + 1));
            if (run.length >= 2 && over[a]) {
              // (a row it shares with the next stretch: the street's level carries on)
              const at = (j: number) =>
                over[Math.max(a, Math.min(k - 1, Math.max(0, a - 1) + j))]!;
              const road = run.map((r, j) => ({
                ...r,
                y: at(j).h,
                hw: at(j).o - WALL_COPING + 0.15,
              }));
              const drop = run.map((r, j) => ({
                ...r,
                hw: r.y - at(j).h + LEDGE_SINK,
              }));
              asphaltStrip(tiles, road, [tc, 0.004, 0], [tc, 0.004, sg]);
              for (let j = 1; j < drop.length; j++) {
                const y = Math.max(drop[j - 1].hw, drop[j].hw);
                b.strip(
                  [run[j - 1], run[j]],
                  [tc, 0, 0],
                  [tc, -y, 0],
                  capColor,
                );
                b.strip(
                  [run[j - 1], run[j]],
                  [tc, -y, 0],
                  [tc, 0, 0],
                  capColor,
                );
              }
            } else if (run.length >= 2) {
              if (carriedAt(a)) {
                const hw = run.map((r, j) => ({
                  ...r,
                  hw: capBack[a + j] - tc,
                }));
                // (a street's asphalt out to the coping, `street`; a short ledge stays its own concrete strip)
                const asph = (j: number) =>
                  onRoad[a + j] || (street[a + j] && !short[a + j]);
                // (one paving from row to row: the last piece before the asphalt is asphalt too, no pale wedge there)
                const piece = (q: number) => asph(q) || asph(q + 1);
                let c = 0;
                for (let q = 1; q < hw.length; q++) {
                  if (q + 1 < hw.length && piece(q) === piece(c)) continue;
                  paving(
                    // (... lapping a hair under it, no gap between the two)
                    hw.slice(c, q + 1).map((r, j) => ({
                      ...r,
                      hw: r.hw + (lip[a + c + j] ? sg * LEDGE_LAP : 0),
                    })),
                    [tc, 0, 0],
                    [tc, 0, 1],
                    piece(c),
                    lip.slice(a + c, a + q + 1),
                  );
                  c = q;
                }
                // (the body's top beyond a short ledge: sunk under the street, with a step down at the ledge's edge)
                b.strip(
                  hw.map((r, j) => ({
                    ...r,
                    // (... under that street itself, where the wall stands up from it)
                    y:
                      r.y -
                      (short[a + j]
                        ? LEDGE_SINK + Math.max(0, capStep[a + j])
                        : 0),
                  })),
                  [tc, 0, 1],
                  [tWall + back, 0, 0],
                  capColor,
                  false,
                );
                b.strip(hw, [tc, 0, 1], [tc, -LEDGE_SINK, 1], capColor);
                // (... down to a street lying further under it)
                if (hw.some((_, j) => capStep[a + j] > LEDGE_SINK - 0.05))
                  b.strip(
                    hw,
                    [tc, -LEDGE_SINK, 1],
                    [tc, -2 * LEDGE_SINK, 1],
                    capColor,
                  );
                // (a short ledge's street edge is a kerb, its stone top and face, on to the ledge's end - not only
                // where the survey's sidewalk kerb runs: Grenfell corner 6 955 m, past the crosswalk)
                let j0 = 0;
                for (let j = 1; j <= hw.length; j++) {
                  const kerbAt = (q: number) =>
                    short[a + q] &&
                    !onRoad[a + q] &&
                    capStep[a + q] > LEDGE_KERB_STEP;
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
                top.strip(
                  run,
                  [tWall - sg * 0.08, 0, 0],
                  [tl, 0, 0],
                  topColor,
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
                top.strip(
                  run,
                  [tc, 0, 0],
                  [tWall + back, 0, 0],
                  topColor,
                  false,
                );
            }
            a = k;
          }
        } else {
          // (a fill wall is a parapet: its concrete course shows on both sides)
          const fill = kind === WALL_FILL;
          const lip = mixed ? sg * 0.03 : 0;
          const out = fill ? tWall + lip : tWall - sg * 0.08;
          const rim = tWall + back - (fill ? lip : 0);
          top.strip(cap, [out, 0, 0], [rim, 0, 0], topColor, false);
          copeFront(out);
          if (fill) copeFront(rim);
          cope = [out, rim];
        }
        // end faces close the body (a wall is an object, not a skin)
        const other = kind === WALL_CUT ? rear : inner;
        for (const k of [0, face.length - 1]) {
          if ((k === 0 && deck0) || (k > 0 && deck1)) continue;
          const a = face[k];
          const o = other[k];
          const bot = Math.min(a.bot, o.bot);
          const r = cap[k ? cap.length - 1 : 0];
          if (mixed && cope && r) {
            const on = k ? 0.02 : -0.02; // m past the end face
            p.conc.wall(
              cope.map((off) => ({
                x: r.x + r.tz * off + r.tx * on,
                z: r.z - r.tx * off + r.tz * on,
                bot: r.y - MIXED_COPE_H,
                top: r.y,
              })),
              MIXED_COPE,
            );
          }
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
