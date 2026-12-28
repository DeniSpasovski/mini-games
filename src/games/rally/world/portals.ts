import type { EdgeDrop, TrenchFill } from '../maps/shared/types';
import type { PathNetwork } from './real-data';
import { newPathQuery } from './real-data';
import { newRoadQuery, type Road, type RoadQuery } from './road';

/**
 * Portals: the structures a sunken parkway runs UNDER (`RoadSpan` kind `under`, OSM `tunnel=yes layer=-1`
 * on the route): a cut-and-cover slab between the retaining walls of the cut, carrying the street grid
 * on top (Queens Boulevard over the finish of the Jackie, Myrtle Avenue, the Union Turnpike overlook).
 *
 * - The slab is one structure per span: footprint = the span's length x wall to wall (the far wall of the
 *   opposite carriageway included), top = road + clearance. bridge-mesh.ts draws the soffit with its
 *   beams, the stone headwalls at both ends with name / clearance plates, the parapets along the long
 *   edges, the piers in the median; world.ts makes the piers solid.
 * - The land around the structure is a pad at the slab top (`padRaise`, applied in
 *   TerrainGenerator.naturalHeight): the lidar DEM holds the trench floor there, the street grid on top
 *   of the structure is the real ground. Streets inside the trench footprint (a service lane beside the
 *   carriageways) and the carriageways themselves are not raised.
 * - Decks of streets crossing the slab (under-bridges.ts makes them) are lifted to the slab top and drawn
 *   without their own fascia / parapets / abutments inside the footprint (the slab is the structure).
 *
 * Pure (no three.js scene): the world tests run it in node.
 */

/** Row spacing along the span (m). */
export const PORTAL_STEP = 2;
/** Slab thickness (m): the soffit sits this far below the slab top, the beams hang below it. */
export const SLAB_T = 0.55;
/** Pier spacing along a portal's median (m). */
export const PIER_GAP = 6;
/** Deck slab overhang beyond the road edge, parapet height and thickness (m) - bridge-mesh.ts draws them, world.ts makes them solid. */
export const DECK_OVERHANG = 0.45;
export const PARAPET_H = 1.0;
export const PARAPET_T = 0.4;
/** The pad fades out over this distance beyond the span ends (m along the road)... */
const PAD_ALONG = 30;
/** ... and over this distance beyond its lateral reach (m). */
const PAD_LAT = 25;
/** The pad reaches this far beyond the outer wall lines (the top of the structure: streets, plazas) (m). */
const PAD_OVER = 40;
/** How far beside the stage road a carriageway is looked for (m). */
const CARRIAGEWAY_REACH = 30;

export interface PortalRow {
  along: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  /** Stage road height. */
  y: number;
  /** Slab top (street level). */
  top: number;
  /** Lateral extent of the slab (wall lines): left (> 0) and right (< 0), + = left of travel. */
  latL: number;
  latR: number;
  /** The cut's wall lines (= latL / latR unless a skewed end trims the slab there). */
  latL0: number;
  latR0: number;
}

export interface Portal {
  from: number;
  to: number;
  rows: PortalRow[];
  /** Street name on the headwall plate (the widest named deck crossing it), if known. */
  name?: string;
}

export interface PortalHit {
  portal: Portal;
  along: number;
  /** Signed lateral offset from the stage road centre (+ = left). */
  lateral: number;
  /** Metres beyond the span ends along the road (0 inside). */
  outside: number;
  top: number;
  latL: number;
  latR: number;
  /** The cut's wall lines here (wider than the slab where a skewed end trims it). */
  latL0: number;
  latR0: number;
  /** Inside the slab footprint (between the walls, within the span). */
  inside: boolean;
}

export interface PortalOptions {
  /** Free height between the road and the slab top (m). */
  clearance: number;
  /** Wall line beyond a carriageway edge: verge + retaining wall offset (m). */
  wallOffset: number;
  /** Carriageways of the divided highway (the far wall stands beyond them). */
  isCarriageway?: (pi: number) => boolean;
}

/** An edge drop's cut eases back to none no steeper than this (m per m, `Portals.dropLower`). */
const DROP_TAPER = 0.3;
/** ... and past its line's ends over this (m, `EdgeDrop.endEase`). */
const DROP_END = 4;

/** An edge drop's cut has eased out this far from its line (m). */
const dropTo = (dr: EdgeDrop): number =>
  Math.max(dr.reach, dr.reach * 0.6 + dr.depth / DROP_TAPER);

/** The smaller of a and b, rounded over k where they meet (never above either). */
function softMin(a: number, b: number, k: number): number {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function buildPortals(
  road: Road,
  net: PathNetwork | undefined,
  opts: PortalOptions,
): Portal[] {
  const out: Portal[] = [];
  const pq = newPathQuery();
  for (const sp of road.def.spans ?? []) {
    if (sp.kind !== 'under') continue;
    const rows: PortalRow[] = [];
    for (let a = sp.from; ; a += PORTAL_STEP) {
      const along = Math.min(a, sp.to);
      const s = road.at(along);
      const own = s.halfWidth + opts.wallOffset;
      // Outermost carriageway edge on each side within reach, else the stage road's own wall line.
      const extent = (side: 1 | -1): number => {
        if (!net || !opts.isCarriageway) return own;
        let far = 0;
        for (let l = s.halfWidth; l <= CARRIAGEWAY_REACH; l += 1) {
          const x = s.x + s.tz * l * side;
          const z = s.z - s.tx * l * side;
          net.query(x, z, pq, 'tarmac', opts.isCarriageway);
          if (pq.found && pq.distance <= pq.halfWidth + 0.3) far = l;
        }
        return far > 0 ? far + 0.5 + opts.wallOffset : own;
      };
      rows.push({
        along,
        x: s.x,
        z: s.z,
        tx: s.tx,
        tz: s.tz,
        y: s.y,
        top: s.y + opts.clearance,
        latL: Math.max(own, extent(1)),
        latR: -Math.max(own, extent(-1)),
        latL0: 0,
        latR0: 0,
      });
      if (along >= sp.to) break;
    }
    if (rows.length < 2) continue;
    // Smooth the extents (the carriageway probe is coarse) and the top.
    for (const key of ['latL', 'latR', 'top'] as const) {
      const v = rows.map((r) => r[key]);
      rows.forEach((r, i) => {
        let sum = 0;
        let n = 0;
        for (let k = -3; k <= 3; k++) {
          const j = i + k;
          if (j < 0 || j >= v.length) continue;
          sum += v[j];
          n++;
        }
        r[key] = sum / n;
      });
    }
    // The smoothing never takes the top below the clearance.
    for (const r of rows) r.top = Math.max(r.top, r.y + opts.clearance);
    // Skewed ends (RoadSpan.skew): each row keeps only the laterals the slab covers there.
    for (const r of rows) {
      r.latL0 = r.latL;
      r.latR0 = r.latR;
      const [k0, k1] = sp.skew ?? [0, 0];
      const d = r.along - sp.from;
      const e = sp.to - r.along;
      if (k0 < 0) r.latR = Math.max(r.latR, r.latL0 + d / k0);
      if (k0 > 0) r.latL = Math.min(r.latL, r.latR0 + d / k0);
      if (k1 < 0) r.latL = Math.min(r.latL, r.latR0 - e / k1);
      if (k1 > 0) r.latR = Math.max(r.latR, r.latL0 - e / k1);
    }
    while (rows.length > 2 && rows[0].latL - rows[0].latR < 1) rows.shift();
    while (
      rows.length > 2 &&
      rows[rows.length - 1].latL - rows[rows.length - 1].latR < 1
    )
      rows.pop();
    // Name on the headwall: the widest named deck that crosses the slab.
    let name: string | undefined;
    if (net) {
      let best = 0;
      const pt = { x: 0, z: 0 };
      const q = newRoadQuery();
      net.paths.forEach((p, pi) => {
        if (!p.bridge || !p.name || p.width <= best) return;
        const L = net.lengths[pi];
        for (let a = 0; a <= L; a += 3) {
          net.pointAt(pi, a, pt);
          road.query(pt.x, pt.z, q);
          if (
            q.found &&
            q.along >= sp.from &&
            q.along <= sp.to &&
            q.distance <= q.halfWidth + 2
          ) {
            best = p.width;
            name = p.name;
            break;
          }
        }
      });
    }
    out.push({
      from: rows[0].along,
      to: rows[rows.length - 1].along,
      rows,
      name,
    });
  }
  return out;
}

/** Spatial lookup of the portals of a map (and of the trench fills, `RoadDef.trenchFills`, which pad the land the same way). */
export class Portals {
  private q: RoadQuery = newRoadQuery();
  private readonly fills: TrenchFill[];
  private readonly drops: EdgeDrop[];
  /** Each drop's top: the road's height at each point of its line (`dropTops`). */
  private dropTop?: number[][];
  /** Each drop's box [minX, maxX, minZ, maxZ]: past it no land falls. */
  private readonly dropBox: [number, number, number, number][];
  constructor(
    readonly list: Portal[],
    private readonly road: Road,
  ) {
    this.fills = road.def.trenchFills ?? [];
    this.drops = road.def.edgeDrops ?? [];
    this.dropBox = this.drops.map((dr) => {
      const xs = dr.line.filter((_, i) => i % 2 === 0);
      const zs = dr.line.filter((_, i) => i % 2 === 1);
      const r =
        dropTo(dr) + Math.max(...(dr.endEase ?? [DROP_END, DROP_END])) + 1;
      return [
        Math.min(...xs) - r,
        Math.max(...xs) + r,
        Math.min(...zs) - r,
        Math.max(...zs) + r,
      ];
    });
  }

  /**
   * The road's height at each point of each drop's line, carried on from the nearest point that has one where the road
   * lies past its reach: looked up per sample, the cut stopped dead where the line's point lost the road (a 3 m step).
   */
  private dropTops(): number[][] {
    return (this.dropTop ??= this.drops.map((dr) => {
      const n = dr.line.length / 2;
      const tops: (number | undefined)[] = [];
      for (let k = 0; k < n; k++) {
        const q = this.road.query(dr.line[k * 2], dr.line[k * 2 + 1], this.q);
        tops.push(q.found ? q.height : undefined);
      }
      const near = (k: number): number => {
        for (let r = 1; r < n; r++)
          for (const j of [k - r, k + r])
            if (j >= 0 && j < n && tops[j] !== undefined) return tops[j]!;
        return 0;
      };
      return tops.map((t, k) => t ?? near(k));
    }));
  }

  get empty(): boolean {
    return (
      this.list.length === 0 &&
      this.fills.length === 0 &&
      this.drops.length === 0
    );
  }

  /** The land lowered past a traced edge (`RoadDef.edgeDrops`, never raised): `h` -> the fallen land's height. */
  dropLower(x: number, z: number, h: number): number {
    const tops = this.drops.length ? this.dropTops() : [];
    for (let di = 0; di < this.drops.length; di++) {
      const box = this.dropBox[di];
      if (x < box[0] || x > box[1] || z < box[2] || z > box[3]) continue;
      const dr = this.drops[di];
      const L = dr.line;
      let best = Infinity;
      let lat = 0;
      let top = 0;
      let endOut = 0;
      let ends = 0;
      for (let k = 0; k + 3 < L.length; k += 2) {
        const ax = L[k];
        const az = L[k + 1];
        const tx = L[k + 2] - ax;
        const tz = L[k + 3] - az;
        const l2 = tx * tx + tz * tz;
        const raw = ((x - ax) * tx + (z - az) * tz) / l2;
        const t = Math.min(1, Math.max(0, raw));
        const d = Math.hypot(x - ax - tx * t, z - az - tz * t);
        if (d >= best) continue;
        best = d;
        top = tops[di][k / 2] + (tops[di][k / 2 + 1] - tops[di][k / 2]) * t;
        const l = Math.sqrt(l2);
        // (left of the line's direction: +; as far out as the point lies from the line, not from its segment's straight
        // run: past a bend the run ends short of the point, and the land stepped there - creases down the slope)
        const across = (x - ax) * tz - (z - az) * tx;
        lat = Math.sign(across) * d;
        endOut =
          (k === 0 && raw < 0 ? -raw : 0) * l +
          (k + 4 >= L.length && raw > 1 ? raw - 1 : 0) * l;
        // (past the line's ends it runs on straight, easing out along it)
        if (endOut > 0) lat = across / l;
        ends = dr.endEase?.[raw > 1 ? 1 : 0] ?? DROP_END;
      }
      const d = lat * dr.side;
      // (the cut eases out from 0.6 reach, rising at most DROP_TAPER m per m: over the reach alone it climbed back 4.5 m
      // in 6 m, a trench along the foot of the drop)
      const from = dr.reach * 0.6;
      const to = dropTo(dr);
      if (d <= 0 || d > to || endOut > ends) continue;
      const target = top - (dr.lip ?? 0.3) - dr.slope * d;
      // (into the full depth on a curve, not a corner: the slope's foot rounded)
      const cut = softMin(dr.depth, Math.max(0, h - target), dr.depth * 0.3);
      h -=
        cut * (1 - smoothstep(from, to, d)) * (1 - smoothstep(0, ends, endOut));
    }
    return h;
  }

  /** Portal row data at (x, z) when within `margin` m along of a span, else undefined. */
  at(x: number, z: number, margin = 0): PortalHit | undefined {
    if (!this.list.length) return undefined;
    const q = this.road.query(x, z, this.q);
    if (!q.found) return undefined;
    for (const p of this.list) {
      if (q.along < p.from - margin || q.along > p.to + margin) continue;
      const outside = Math.max(0, p.from - q.along, q.along - p.to);
      const t = Math.min(
        p.rows.length - 1,
        Math.max(0, (q.along - p.from) / PORTAL_STEP),
      );
      const i = Math.floor(t);
      const f = t - i;
      const a = p.rows[i];
      const b = p.rows[Math.min(p.rows.length - 1, i + 1)];
      const lerp = (u: number, v: number) => u + (v - u) * f;
      const latL = lerp(a.latL, b.latL);
      const latR = lerp(a.latR, b.latR);
      return {
        portal: p,
        along: q.along,
        lateral: q.lateral,
        outside,
        top: lerp(a.top, b.top),
        latL,
        latR,
        latL0: lerp(a.latL0, b.latL0),
        latR0: lerp(a.latR0, b.latR0),
        inside: outside === 0 && q.lateral <= latL && q.lateral >= latR,
      };
    }
    return undefined;
  }

  /** The land raised onto the structure's top around a portal / along a trench fill (never lowered): `h` -> pad height. */
  padRaise(x: number, z: number, h: number): number {
    if (this.fills.length) {
      const q = this.road.query(x, z, this.q);
      if (q.found)
        for (const f of this.fills) {
          // (beyond each end over its own fade, PAD_LAT by default)
          const before = f.from - q.along;
          const fade =
            before > 0 ? (f.fade?.[0] ?? PAD_LAT) : (f.fade?.[1] ?? PAD_LAT);
          const outside = Math.max(0, before, q.along - f.to);
          if (outside > fade || (f.side && f.side * q.lateral < 0)) continue;
          const t = Math.min(
            1,
            Math.max(0, (q.along - f.from) / (f.to - f.from)),
          );
          const top = q.height + f.depth[0] + (f.depth[1] - f.depth[0]) * t;
          const w =
            (outside > 0 ? 1 - smoothstep(0, fade, outside) : 1) *
            (1 - smoothstep(f.halfWidth, f.halfWidth + PAD_LAT, q.distance));
          if (w > 0 && top > h) h += (top - h) * w;
        }
    }
    const hit = this.at(x, z, PAD_ALONG);
    if (!hit) return h;
    const wa = 1 - smoothstep(0, PAD_ALONG, hit.outside);
    const outer = Math.max(hit.latL, -hit.latR) + PAD_OVER;
    const wl = 1 - smoothstep(outer, outer + PAD_LAT, Math.abs(hit.lateral));
    const w = wa * wl;
    if (w <= 0 || hit.top <= h) return h;
    return h + (hit.top - h) * w;
  }

  /** True when (x, z) lies on a slab (inside the footprint). */
  inside(x: number, z: number): boolean {
    return !!this.at(x, z)?.inside;
  }
}

/** A wall under a portal slab between a parkway lane and the parkway (bridge-mesh.ts draws it, world.ts makes it solid). */
export interface LaneWallRow {
  along: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  /** Stage road height (the wall foot) and the slab top. */
  y: number;
  top: number;
}

/** Half the free gap between a lane and the roadway inside it: the wall stands in the middle of the gap (m). */
const LANE_WALL_GAP = 0.6;

/**
 * Walls under a portal slab between each parkway lane (MapDef.parkwayLanes) and the parkway beside it: in the tunnel
 * the lanes run in their own bore (lane | wall | carriageway | barrier | stage road | wall | lane). One run of rows per
 * side, along the lane's inner edge.
 */
export function laneWalls(
  portal: Portal,
  net: PathNetwork,
  isLane: (pi: number) => boolean,
): LaneWallRow[][] {
  const pq = newPathQuery();
  const out: LaneWallRow[][] = [];
  for (const side of [1, -1] as const) {
    let run: LaneWallRow[] = [];
    for (const r of portal.rows) {
      let edge = NaN;
      for (let l = 1; l <= 30; l += 0.25) {
        net.query(
          r.x + r.tz * l * side,
          r.z - r.tx * l * side,
          pq,
          'tarmac',
          isLane,
        );
        if (pq.found && pq.distance <= pq.halfWidth) {
          edge = l;
          break;
        }
      }
      if (Number.isNaN(edge)) {
        if (run.length > 1) out.push(run);
        run = [];
        continue;
      }
      const lat = side * (edge - LANE_WALL_GAP);
      // Not where a skewed end leaves the lane in the open (the wall stands under the slab only).
      if (lat > r.latL || lat < r.latR) {
        if (run.length > 1) out.push(run);
        run = [];
        continue;
      }
      run.push({
        along: r.along,
        x: r.x + r.tz * lat,
        z: r.z - r.tx * lat,
        tx: r.tx,
        tz: r.tz,
        y: r.y,
        top: r.top,
      });
    }
    if (run.length > 1) out.push(run);
  }
  return out;
}
