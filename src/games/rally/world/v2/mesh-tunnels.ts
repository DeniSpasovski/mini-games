/** The network mesh's tunnels: earth cover, roofs, halls, portals and their plates. */
import { type DryZone } from '../../engine/world-shading';
import { type Row } from '../bridge-mesh';
import {
  clearancePlateTexture,
  feetInches,
  namePlateTexture,
} from '../../engine/structure-textures';
import { type Projection } from './alignment';
import { inPolygon } from './alignment';
import { type NetField, SLAB_REACH } from './field';
import { type Network, runsOf, ST_TUNNEL, type Way, worldT } from './network';
import {
  CONC,
  type Frame,
  PARAPET_H,
  PLAZA_KERB,
  PORTAL_LINE_REACH,
  Parts,
  SLAB_TOP,
  SLAB_UNDER,
  STONE,
  STRINGER,
  STRINGER_EVERY,
  STRINGER_HALF,
  TEX,
  TLAMP_EVERY,
  TLAMP_HALF,
  TLAMP_HOUSING,
  TLAMP_IN,
  TUNNEL_SOFFIT,
  Tiles,
  frameAt,
  lat,
  rowsBetween,
  underStreets,
} from './mesh-base';
import { asphaltGrid } from './mesh-ways';
import { HEADWALL_FENCE_H, chainLink } from './mesh-walls';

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

export function tunnel(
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
      // (under a survey plaza: one straight coping at its islands' level, the paving's edge behind it)
      const ends = [pts[0], pts[pts.length - 1]].map((q) =>
        line ? undefined : field.plazaNear(q.x, q.z),
      );
      if (ends[0] !== undefined && ends[1] !== undefined) {
        const [h0, h1] = [ends[0], ends[1]];
        const inn = i === i0 ? COPING_BACK : -COPING_BACK;
        // (a kerb up only before an island: beside it the coping lies under the street's paving)
        const onIsland = (x: number, z: number) =>
          net.plazas.some((pl) =>
            pl.islands.some(
              (il) =>
                il.kind !== 'painted' &&
                [2, 4].some((d) =>
                  inPolygon(il.pts, x + fr.tx * inn * d, z + fr.tz * inn * d),
                ),
            ),
          );
        const [a, b] = [pts[0], pts[pts.length - 1]];
        const n = (pts.length - 1) * 8;
        pts.length = 0;
        for (let k = 0; k <= n; k++) {
          const mix = (u: number, v: number) => u + ((v - u) * k) / n;
          const x = mix(a.x, b.x);
          const z = mix(a.z, b.z);
          pts.push({
            x,
            z,
            bot: a.bot,
            top: mix(h0, h1) + (onIsland(x, z) ? PLAZA_KERB + 0.02 : -0.03),
          });
        }
        mat.grid(
          pts.map((q): [number, number, number][] => {
            const a: [number, number, number] = [q.x, q.top, q.z];
            const b: [number, number, number] = [
              q.x + fr.tx * inn,
              q.top,
              q.z + fr.tz * inn,
            ];
            return i === i0 ? [a, b] : [b, a];
          }),
          col,
        );
      }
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
export function portalCross(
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
export function pastHeadwall(net: Network, w: Way, i: number): boolean {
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

/** A street bore's opening: a line across it, the bore's side of it, half its width. */
interface Mouth {
  x: number;
  z: number;
  tx: number;
  tz: number;
  inward: number;
  half: number;
}
const mouthsOf = new WeakMap<Network, Mouth[]>();

/**
 * The opening of a street's own bore (no `tunnels` record) within reach of (x, z): the paving over it ends on that
 * line, not on the field's cells (the island over Austin St's underpass, 7 100 m).
 */
export function streetMouth(
  net: Network,
  x: number,
  z: number,
): Mouth | undefined {
  let all = mouthsOf.get(net);
  if (!all) {
    all = [];
    for (const w of net.ways) {
      if (w.stage || w.internal || !w.slab) continue;
      for (const [a, b] of runsOf(w.st, ST_TUNNEL))
        for (const i of [a, b]) {
          if (net.tunnelAt(w, i)?.headwall) continue;
          const { x: ax, z: az, tx, tz, n } = w.al;
          // (a joint inside a longer tunnel is no opening)
          const on =
            (i === 0 || i === n - 1) &&
            net.ways.some(
              (q) =>
                q !== w &&
                [0, q.al.n - 1].some(
                  (e) =>
                    q.st[e] === ST_TUNNEL &&
                    Math.hypot(q.al.x[e] - ax[i], q.al.z[e] - az[i]) < 1,
                ),
            );
          if (on) continue;
          all.push({
            x: ax[i],
            z: az[i],
            tx: tx[i],
            tz: tz[i],
            inward: i === a ? 1 : -1,
            half: Math.max(w.sec.footL, w.sec.footR),
          });
        }
    }
    mouthsOf.set(net, all);
  }
  return all.find((m) => {
    const dx = x - m.x;
    const dz = z - m.z;
    return (
      Math.abs(dx * m.tx + dz * m.tz) < PORTAL_LINE_REACH &&
      Math.abs(dx * m.tz - dz * m.tx) < m.half + MOUTH_SIDE
    );
  });
}
/** A street bore's opening line holds this far past the road's foot (m): out to the walls. */
const MOUTH_SIDE = 2;

export function portalLine(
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
/** A street portal's coping under a plaza: this deep (m). */
const COPING_BACK = 0.35;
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
