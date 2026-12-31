/**
 * The worn outer edge of the network's side roads (`NetworkDef.wornEdges`), as country tarmac ages in the hills: the
 * verge's earth lies blown onto the asphalt along it, and here and there rain has washed the verge away, so the broken
 * side of the asphalt and the gravel bed under it stand out over the ground - more where the land falls away from the road.
 * The ground is lowered in the drawn terrain only (`sink`): wheels and placement keep theirs.
 *
 * A paving's edges are laid when something first asks for them near it (its mesh, or the ground beside it): laid with the
 * network they were half the load of a map with every road on it.
 */
import { Noise2D } from '../../../../shared/noise';
import { newPathQuery, type PathNetwork } from '../real-data';
import type { Road } from '../road';
import { newRoadQuery } from '../road';
import { STAGE_EDGE } from '../road-slab';
import { inPolygon, smoothstep } from './alignment';
import type { NetField } from './field';
import type { MatId, Tiles } from './mesh-base';
import { frameAt, lat } from './mesh-base';
import type { Junction, Network, Way } from './network';

/** A step along the edges (m). */
const STEP = 0.25;
/** Metres in from the edge over which the earth on it thins out into the clean asphalt. */
const DUST_W = 1.1;
/** ... and how much further in the tile keeps its place along the edge (m): a triangle across the band's end has no jump in it. */
const DUST_PAST = 1;
/** The verge lies at most this much lower where it has washed away (m): the asphalt layer and some of its bed. */
const WASH = 0.13;
/** ... all of it out to WASH_FLAT m from the edge, easing back to the land at WASH_REACH. */
const WASH_FLAT = 0.7;
const WASH_REACH = 2.2;
/** Length of the washed stretches and the gaps between them (m, the noise's scale). */
const WASH_LENGTH = 13;
/** Land falling this steeply from the edge washes out more (rise over run), by this much of the noise's range. */
const STEEP = 0.35;
const STEEP_GAIN = 0.5;
const STEEP_STEPS = 4;
/** Metres from the stage road over which a side road's edge comes back to the stage's own. */
const STAGE_EASE = 1.5;
/** A lane of the map's own is looked for this far out of an edge (m). */
const PATH_OUT = 1.5;
/** The asphalt layer (m), and how far its broken rim juts out over the washed ground at most. */
const ASPHALT = 0.07;
const RIM = 0.2;
/** Steps past a washed stretch over which its edge keeps a row every step, and the steps from row to row elsewhere. */
const WASH_END = 4;
const PLAIN_STEPS = 16;
/** ... on a straight: a row at least at every turn of this much (cos). */
const PLAIN_TURN = 0.997;
/** The width of road the tile is laid for on the broken rim (m). */
const LIP_ROAD_W = 7;
const CELL = 2;
/** Pavings are looked up in cells this large (m) when the ground near them is asked for. */
const LAY_CELL = 64;
/** Size (m) of the squares marked as having an edge point within WASH_REACH: most of the ground is in none. */
const REACH_CELL = 4;

const cellKey = (cx: number, cz: number): number =>
  ((cx + 16384) << 15) | (cz + 16384);

interface EdgePoint {
  /** The paving it is the edge of. */
  of: Way | Junction;
  x: number;
  z: number;
  /** Out of the paving. */
  nx: number;
  nz: number;
  h: number;
  /** Metres along its edge, and which way they run: 1 = the outward normal turned from +x towards +z. */
  s: number;
  way: 1 | -1;
  /** 0..1: how far the verge has washed away. */
  wash: number;
  /** Its paving's place in the network: where two edges meet in one point the first one counts. */
  rank: number;
}
interface EdgeRun {
  of: Way | Junction;
  pts: EdgePoint[];
}
/** (one or two points: the ground still washes there, too short for a side of its own) */
const drawn = (run: EdgeRun): boolean => run.pts.length > 2;
/** A paving's edges as a worker hands them over: its rank, then each run's points, FIELDS numbers each. */
export interface PackedEdges {
  rank: number;
  runs: Float64Array[];
}
const FIELDS = 8;

export class WornEdges {
  /** The pavings with a worn edge, by their place in the network, and which of them reach each `LAY_CELL`. */
  private readonly rank = new Map<Way | Junction, number>();
  private readonly cells = new Map<number, Set<Way | Junction>>();
  private readonly laid = new Map<Way | Junction, EdgeRun[]>();
  /** Laid by a worker, not asked for here yet (by rank). */
  private readonly given = new Map<number, Float64Array[]>();
  private readonly grid = new Map<number, EdgePoint[]>();
  private readonly reached = new Set<number>();
  private readonly noise = new Noise2D(7360);
  private readonly rq = newRoadQuery();
  private readonly pq = newPathQuery();

  constructor(
    private readonly net: Network,
    private readonly field: NetField,
    private readonly stage: Road,
    private readonly ground: (x: number, z: number) => number,
    /** Share of the edges washed out, about (0..1). */
    private readonly share: number,
    /** The map's own roads and lanes (`NetworkDef.pathsKept`): where one comes in to the edge it is no open edge. */
    private readonly paths?: PathNetwork,
  ) {
    for (const w of net.ways) {
      if (w.internal || w.stage) continue;
      if (w.tpl.pave === 'gravel' || w.tpl.pave === 'terrain') continue;
      // (a motorway's shoulder is kept up)
      if (w.tpl.pave === 'asphalt_mw') continue;
      const r = Math.max(w.sec.paveL, w.sec.paveR);
      this.rank.set(w, this.rank.size);
      for (let i = 0; i < w.al.n; i++)
        this.enter(
          w,
          w.al.x[i] - r,
          w.al.z[i] - r,
          w.al.x[i] + r,
          w.al.z[i] + r,
        );
    }
    for (const j of net.junctions) {
      if (j.plaza || j.poly.length < 6) continue;
      this.rank.set(j, this.rank.size);
      this.enter(j, j.minX, j.minZ, j.maxX, j.maxZ);
    }
  }

  /** Paving `of` lies in this box: its edges matter to the ground in every cell within reach of it. */
  private enter(
    of: Way | Junction,
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
  ): void {
    // (+ the metres between two samples of a way)
    const m = WASH_REACH + 2 * CELL;
    const at = (v: number) => Math.floor(v / LAY_CELL);
    for (let cx = at(minX - m); cx <= at(maxX + m); cx++)
      for (let cz = at(minZ - m); cz <= at(maxZ + m); cz++) {
        const k = cellKey(cx, cz);
        const l = this.cells.get(k);
        if (l) l.add(of);
        else this.cells.set(k, new Set([of]));
      }
  }

  /** The open stretches of a paving's edges, laid the first time. */
  private lay(of: Way | Junction): EdgeRun[] {
    let runs = this.laid.get(of);
    if (runs) return runs;
    this.laid.set(of, (runs = []));
    const rank = this.rank.get(of);
    if (rank === undefined) return runs;
    const given = this.given.get(rank);
    if (given) {
      this.given.delete(rank);
      for (const run of given) runs.push(this.unpack(of, rank, run));
    } else if ('al' in of) this.layWay(of, runs);
    else this.layJunction(of, runs);
    return runs;
  }

  /** Every paving's edges laid so far, for `take` in another thread's own network. */
  pack(): PackedEdges[] {
    return [...this.laid].flatMap(([of, runs]) => {
      const rank = this.rank.get(of);
      if (rank === undefined) return [];
      return {
        rank,
        runs: runs.map(({ pts }) =>
          Float64Array.from(
            pts.flatMap((p) => [p.x, p.z, p.nx, p.nz, p.h, p.s, p.way, p.wash]),
          ),
        ),
      };
    });
  }

  /** Edges laid elsewhere: laying them here, when the ground asks, would take a drive's frame. */
  take(list: PackedEdges[]): void {
    for (const { rank, runs } of list) this.given.set(rank, runs);
  }

  private unpack(of: Way | Junction, rank: number, a: Float64Array): EdgeRun {
    const pts: EdgePoint[] = [];
    for (let k = 0; k < a.length; k += FIELDS) {
      const [x, z, nx, nz, h, s, way, wash] = a.subarray(k, k + FIELDS);
      const e = { of, x, z, nx, nz, h, s, way: way as 1 | -1, wash, rank };
      pts.push(e);
      this.enlist(e);
    }
    return { of, pts };
  }

  private enlist(e: EdgePoint): void {
    const key = cellKey(Math.floor(e.x / CELL), Math.floor(e.z / CELL));
    const l = this.grid.get(key);
    if (l) l.push(e);
    else this.grid.set(key, [e]);
    const at = (v: number) => Math.floor(v / REACH_CELL);
    for (let cx = at(e.x - WASH_REACH); cx <= at(e.x + WASH_REACH); cx++)
      for (let cz = at(e.z - WASH_REACH); cz <= at(e.z + WASH_REACH); cz++)
        this.reached.add(cellKey(cx, cz));
  }

  /** Lays the edges the ground at (x, z) can ask for. */
  layNear(x: number, z: number): void {
    const k = cellKey(Math.floor(x / LAY_CELL), Math.floor(z / LAY_CELL));
    const here = this.cells.get(k);
    if (!here) return;
    this.cells.delete(k);
    for (const of of here) this.lay(of);
  }

  /** Every open stretch there is (tests). */
  get runs(): EdgeRun[] {
    return [...this.rank.keys()].flatMap((of) => this.lay(of)).filter(drawn);
  }

  private layWay(w: Way, runs: EdgeRun[]): void {
    for (const left of [true, false]) {
      if ((left ? w.sec.left : w.sec.right)[0]?.kind === 'kerb') continue;
      const t = left ? w.sec.paveL : -w.sec.paveR;
      const sg = left ? 1 : -1;
      const line: number[][] = [];
      const from = w.cut0;
      const n = Math.ceil((w.al.length - w.cut1 - from) / STEP);
      for (let i = 0; i <= n; i++) {
        const s = from + ((w.al.length - w.cut1 - from) * i) / n;
        const fr = frameAt(w, s);
        const [x, z] = lat(fr, t);
        line.push([
          x,
          z,
          sg * fr.tz,
          -sg * fr.tx,
          this.net.surfaceAt(w, fr.i, fr.f, t),
        ]);
      }
      this.add(w, line, runs);
    }
  }

  private layJunction(j: Junction, runs: EdgeRun[]): void {
    const n = j.poly.length / 2;
    const line: number[][] = [];
    for (let k = 0; k < n; k++) {
      const q = (k + 1) % n;
      const [ax, az] = [j.poly[k * 2], j.poly[k * 2 + 1]];
      const [bx, bz] = [j.poly[q * 2], j.poly[q * 2 + 1]];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 1e-3) continue;
      let [nx, nz] = [(bz - az) / l, -(bx - ax) / l];
      if (
        inPolygon(j.poly, (ax + bx) / 2 + nx * 0.02, (az + bz) / 2 + nz * 0.02)
      )
        [nx, nz] = [-nx, -nz];
      const steps = Math.max(1, Math.round(l / STEP));
      // (both its ends, so an open side reaches its corners)
      for (let i = 0; i <= steps; i++) {
        const [x, z] = [
          ax + ((bx - ax) * i) / steps,
          az + ((bz - az) * i) / steps,
        ];
        line.push([x, z, nx, nz, this.field.junctionHeight(j, x, z)]);
      }
    }
    // (from a point that is no open edge, so a run is not cut where the outline happens to start)
    const at = line.findIndex((p) => !this.open(p));
    this.add(
      j,
      at > 0 ? [...line.slice(at), ...line.slice(0, at)] : line,
      runs,
    );
  }

  /** Nothing else is paved just past this edge point. */
  private open([x, z, nx, nz]: number[]): boolean {
    const [ox, oz] = [x + nx * 0.2, z + nz * 0.2];
    if (this.stageGap(ox, oz) <= 0 || this.field.onPaving(ox, oz)) return false;
    // (further out than the map's own ribbon under this very road reaches)
    const q = this.paths?.query(x + nx * PATH_OUT, z + nz * PATH_OUT, this.pq);
    return !q?.found || q.distance >= q.halfWidth;
  }

  /** Metres from (x, z) to the stage road's edge (0 = on it). */
  private stageGap(x: number, z: number): number {
    const q = this.stage.query(x, z, this.rq);
    return q.found ? Math.max(0, q.distance - q.halfWidth * STAGE_EDGE) : 1e3;
  }

  private add(of: Way | Junction, line: number[][], runs: EdgeRun[]): void {
    const rank = this.rank.get(of)!;
    let run: EdgePoint[] = [];
    let s = 0;
    this.steepAt = -1;
    const end = () => {
      if (run.length) runs.push({ of, pts: run });
      run = [];
    };
    line.forEach((p, k) => {
      const [x, z, nx, nz, h] = p;
      if (k) s += Math.hypot(x - line[k - 1][0], z - line[k - 1][1]);
      if (!this.open(p)) return end();
      const a = line[Math.max(0, k - 1)];
      const b = line[Math.min(line.length - 1, k + 1)];
      const way = (b[1] - a[1]) * nx - (b[0] - a[0]) * nz >= 0 ? 1 : -1;
      const e: EdgePoint = {
        of,
        x,
        z,
        nx,
        nz,
        h,
        s,
        way,
        wash: this.washAt(p, k),
        rank,
      };
      run.push(e);
      this.enlist(e);
    });
    end();
  }

  /** How steeply the land falls from the edge (0..1), of the last point it was measured at, and that point's number. */
  private steep = 0;
  private steepAt = -1;

  private washAt([x, z, nx, nz]: number[], k: number): number {
    const n = this.noise.noise2(x / WASH_LENGTH, z / WASH_LENGTH);
    const level = 0.8 - 1.4 * this.share;
    // (the ground's height is the slow part: measured every metre, and only where it can matter)
    if (n <= level - STEEP_GAIN) {
      this.steepAt = -1;
      return 0;
    }
    if (
      this.steepAt < 0 ||
      k - this.steepAt >= STEEP_STEPS ||
      k < this.steepAt
    ) {
      const fall =
        (this.ground(x + nx * 0.3, z + nz * 0.3) -
          this.ground(x + nx * 2.3, z + nz * 2.3)) /
        2;
      this.steep = Math.min(1, Math.max(0, fall / STEEP));
      this.steepAt = k;
    }
    const from = level - STEEP_GAIN * this.steep;
    return (
      smoothstep(from, from + 0.35, n) *
      smoothstep(0, STAGE_EASE, this.stageGap(x, z))
    );
  }

  /**
   * The nearest open edge point (of the paving `of`) within `r` m of (x, z), and the distance to its edge (m).
   * `r`: WASH_REACH at most (`reached`).
   */
  private near(
    x: number,
    z: number,
    r: number,
    of?: Way | Junction,
  ): [EdgePoint, number] | null {
    if (of) this.lay(of);
    else this.layNear(x, z);
    if (
      !this.reached.has(
        cellKey(Math.floor(x / REACH_CELL), Math.floor(z / REACH_CELL)),
      )
    )
      return null;
    let best: EdgePoint | undefined;
    let d2 = r * r;
    for (let cx = Math.floor((x - r) / CELL); cx <= (x + r) / CELL; cx++)
      for (let cz = Math.floor((z - r) / CELL); cz <= (z + r) / CELL; cz++) {
        const here = this.grid.get(cellKey(cx, cz));
        if (!here) continue;
        for (const p of here) {
          if (of && p.of !== of) continue;
          const d = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d < d2 || (best && d === d2 && p.rank < best.rank))
            [best, d2] = [p, d];
        }
      }
    if (!best) return null;
    // (past the last point of an edge: the distance to that point, else to the edge's line)
    const side = Math.abs((x - best.x) * best.nx + (z - best.z) * best.nz);
    const past = d2 - side * side > STEP * STEP;
    return [best, past ? Math.sqrt(d2) : side];
  }

  /**
   * The edge band of the paving `of` at (x, z): the clean asphalt's weight (0 at the edge .. 1 further in than DUST_W), metres in from
   * the edge and along it; null = no open edge near.
   */
  band(
    of: Way | Junction,
    x: number,
    z: number,
  ): { clean: number; d: number; s: number } | null {
    const e = this.near(x, z, DUST_W + DUST_PAST, of);
    if (!e) return null;
    const [p, d] = e;
    // (on along the edge from that point: whole steps smeared the tile)
    const s = p.s + p.way * ((z - p.z) * p.nx - (x - p.x) * p.nz);
    return { clean: smoothstep(0.3, DUST_W, d), d, s };
  }

  /** How far the drawn ground lies lower at (x, z) (m). */
  sink(x: number, z: number): number {
    const e = this.near(x, z, WASH_REACH);
    if (!e) return 0;
    return WASH * e[0].wash * (1 - smoothstep(WASH_FLAT, WASH_REACH, e[1]));
  }

  /** The broken rim and side of a paving's asphalt along its washed stretches, `rim` = its own tile. */
  draw(
    tiles: Tiles,
    of: Way | Junction,
    rim: (of: Way | Junction) => [MatId, number],
  ): void {
    for (const run of this.lay(of).filter(drawn)) {
      const { pts } = run;
      const [mat, len] = rim(run.of);
      // (a row every step along the washed stretches and on past their ends, where the ground comes back up to the edge;
      // sparse on the rest, where the side only closes the joint with the ground)
      let last = 0;
      const kept = pts.filter((p, k) => {
        const q = pts[last];
        const keep =
          k === 0 ||
          k === pts.length - 1 ||
          k - last >= PLAIN_STEPS ||
          // (round a bend, or over a crest)
          p.nx * q.nx + p.nz * q.nz < PLAIN_TURN ||
          Math.abs(p.h - q.h - (pts[last + 1].h - q.h) * (k - last)) > 0.01 ||
          pts
            .slice(Math.max(0, k - WASH_END), k + 1 + WASH_END)
            .some((o) => o.wash > 0);
        if (keep) last = k;
        return keep;
      });
      const rows = kept.map((p) => {
        const w = smoothstep(0.05, 0.4, p.wash);
        // (ragged: broken off in pieces a hand to half a metre long, small bites between)
        const n =
          0.6 * this.noise.noise2(p.x * 1.7, p.z * 1.7) +
          0.4 * this.noise.noise2(p.x * 4.1 + 50, p.z * 4.1);
        const out = w * RIM * (0.5 + 0.5 * n);
        const at = (o: number): [number, number] => [
          p.x + p.nx * o,
          p.z + p.nz * o,
        ];
        const depth = 0.05 + WASH * p.wash;
        return { p, w, out, at, depth, n };
      });
      for (let k = 0; k + 1 < rows.length; k++) {
        const pair = [rows[k], rows[k + 1]];
        // (in the tiles of its own place: they are hidden by distance)
        const top = tiles.at(mat, pair[0].p.x, pair[0].p.z);
        const face = tiles.at('brokenEdge', pair[0].p.x, pair[0].p.z);
        const col = (
          o: (r: (typeof rows)[0]) => number,
          y: (r: (typeof rows)[0]) => number,
        ) =>
          pair.map((r): [number, number, number] => {
            const [x, z] = r.at(o(r));
            return [x, r.p.h - y(r), z];
          });
        const inner = col(
          () => -0.05,
          () => 0.004,
        );
        const lip = col(
          (r) => r.out,
          (r) => 0.006 + (0.016 - 0.014 * r.n) * r.w,
        );
        const under = col(
          (r) => r.out + 0.015 - 0.02 * r.n * r.w,
          () => ASPHALT,
        );
        const foot = col(
          (r) => r.out + 0.05 + 0.03 * r.n,
          (r) => ASPHALT + r.depth,
        );
        // (out of the paving on the left of the run's direction, or on its right: the faces look outwards)
        const a = pair[0].p;
        const flip = a.way > 0;
        const quad = (
          acc: ReturnType<Tiles['at']>,
          p: [number, number, number][],
          q: [number, number, number][],
          v: (c: [number, number, number], k: number, low: boolean) => number,
        ) => {
          const i = [
            v(p[0], 0, false),
            v(p[1], 1, false),
            v(q[0], 0, true),
            v(q[1], 1, true),
          ];
          if (flip) acc.quad(i[0], i[2], i[1], i[3]);
          else acc.quad(i[2], i[0], i[3], i[1]);
        };
        quad(top, inner, lip, (c, m, low) =>
          top.v(
            c[0],
            c[1],
            c[2],
            // (the tile's dusty rim, on past the edge)
            low ? (pair[m].out + 0.05) / LIP_ROAD_W : 0,
            pair[m].p.s / len,
          ),
        );
        const tint =
          (rgb: [number, number, number], u: number) =>
          (c: [number, number, number], m: number, low: boolean) => {
            const i = face.v(
              c[0],
              c[1],
              c[2],
              pair[m].p.s / 0.8,
              u + (low ? 0.09 : 0),
            );
            const shade = 0.85 + 0.15 * pair[m].n;
            for (let q = 0; q < 3; q++) {
              // (earth lies against the side where nothing has washed out)
              const c = rgb[q] + (BED_TINT[q] - rgb[q]) * (1 - pair[m].w);
              face.col[i * 3 + q] = c * shade;
            }
            return i;
          };
        quad(face, lip, under, tint(ASPHALT_TINT, 0));
        quad(face, under, foot, tint(BED_TINT, 0.4));
      }
    }
  }
}

/** The gravel tile's tint on the asphalt's broken side (dark, bound in bitumen) and on the bed under it. */
const ASPHALT_TINT: [number, number, number] = [1, 1, 1.02];
const BED_TINT: [number, number, number] = [1.7, 1.5, 1.25];
