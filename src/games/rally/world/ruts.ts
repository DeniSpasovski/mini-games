import type { RoadSample } from './road';
import { newRoadQuery } from './road';
import type { World } from './world';
import type { Rut } from '../physics/types';

type Spread = readonly [number, number, number, number];
interface RutShape {
  dry: { value: number };
  wet: { value: number };
  readonly floor: number;
  readonly wall: number;
  readonly bend: number;
  readonly edge: number;
  readonly wander: readonly (readonly [number, number, number])[];
  readonly half: Spread;
  readonly width: Spread;
  readonly hold: readonly [number, number];
  readonly tread: number;
}

/**
 * Deep wheel tracks in the gravel of a stage road (trial, `?earth=march`): one shape for the picture (engine/gpu/gravel.ts
 * `walkGravel` walks through it) and for the tyres (`World.rut`, physics/vehicle.ts), so a wheel is held by the wall it
 * can be seen standing against. The road's own height is the tracks' floor; the loose gravel beside them stands higher.
 * DOM-free. Tests: tests/rally/ruts.test.ts.
 */
export const RUT: RutShape = {
  /** How far the loose gravel stands over the tracks (m), on dry and on soaked ground; the console may change them live. */
  dry: { value: 0.07 },
  wet: { value: 0.11 },
  /** Half the flat floor and the width of the wall beside it, of the track's own width (`trackAt` w: 0.24 .. 0.32 m). */
  floor: 0.25,
  wall: 1,
  /** How much shallower they are where a bend pulls the line over (1 / share at the tightest). */
  bend: 0.35,
  /** The gravel thins out over this many metres to the road's edge. */
  edge: 0.5,
  /** How the pair wanders along the road: [wave (m), across (m), noise row], long enough to follow at speed. */
  wander: [
    [110, 0.4, 3.1],
    [18, 0.03, 8.3],
  ],
  /** Half the distance between the pair and the track's width: [middle, spread, wave (m), noise row]. */
  half: [0.775, 0.08, 37, 1.7],
  width: [0.28, 0.05, 23, 5.5],
  /** The walls push a tyre back this many times harder than their slope alone (its shoulder digs in): dry, soaked. */
  hold: [2, 3],
  /** A tyre's tread is this wide to either side (m): it bridges a wall's foot and lip. */
  tread: 0.07,
};

const fract = (x: number) => x - Math.floor(x);
/** The shaders' `floorHash` (engine/gpu/world.ts) at (x, y). */
function hash(x: number, y: number): number {
  let a = fract(x * 0.1031);
  let b = fract(y * 0.1031);
  let c = a;
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d;
  b += d;
  c += d;
  return fract((a + b) * c);
}
const smooth = (t: number) => t * t * (3 - 2 * t);
/** The gravel shader's `along1`: smooth noise 0..1 along the road. */
function noise(x: number, row: number): number {
  const i = Math.floor(x);
  const a = hash(i, row);
  return a + (hash(i + 1, row) - a) * smooth(x - i);
}

/** Height over the tracks' floor and its slope to the left, `x` m left of the driven line, `v` m along the road. */
export function rutAcross(
  v: number,
  x: number,
  /** Metres to the road's edge, and how far the driven line cuts into the bend (m). */
  edge: number,
  line: number,
  /** Ground wetness 0..1. */
  wet: number,
): { h: number; slope: number } {
  if (edge <= 0) return { h: 0, slope: 0 };
  for (const [wave, across, row] of RUT.wander)
    x += (noise(v / wave, row) - 0.5) * across;
  const spread = (d: Spread) => d[0] + (noise(v / d[2], d[3]) - 0.5) * d[1];
  const half = spread(RUT.half);
  const w = spread(RUT.width);
  const deep =
    (RUT.dry.value + (RUT.wet.value - RUT.dry.value) * wet) *
    (1 - RUT.bend * Math.min(1, Math.abs(line) / 1.2)) *
    smooth(Math.min(1, edge / RUT.edge));
  const wall = w * RUT.wall;
  let h = 0;
  let slope = 0;
  for (const [at, share] of [
    [-RUT.tread, 0.25],
    [0, 0.5],
    [RUT.tread, 0.25],
  ]) {
    const off = Math.abs(x + at) - half;
    const q = Math.min(1, Math.max(0, (Math.abs(off) - w * RUT.floor) / wall));
    h += share * deep * smooth(q);
    slope +=
      ((share * deep * 6 * q * (1 - q)) / wall) *
      Math.sign(off) *
      Math.sign(x + at);
  }
  return { h, slope };
}

/** The tracks of a stage's gravel road, for `World.rut`. `line` = the driven line per road sample (road-mesh.ts). */
export function stageRuts(
  world: Pick<World, 'road' | 'gen'>,
  line: Float32Array,
  gravel: (along: number) => boolean,
): (x: number, z: number, wet: number, out: Rut) => Rut {
  const samples: readonly RoadSample[] = world.road.samples;
  const loose = samples.map((s) => gravel(s.dist));
  const q = newRoadQuery();
  const field = world.gen.netField;
  return (x, z, wet, out) => {
    out.h = out.gx = out.gz = 0;
    out.hold = RUT.hold[0] + (RUT.hold[1] - RUT.hold[0]) * wet;
    // (a surveyed stage keeps its own stations; its ribbon's `v` counts the same metres)
    const on = field?.surveyedAt(x, z);
    if (on) {
      const r = rutAcross(on.v, on.t - on.line, on.edge, on.line, wet);
      out.h = r.h;
      out.gx = r.slope * on.tz;
      out.gz = -r.slope * on.tx;
      return out;
    }
    if (field && !world.gen.keptLand) return out;
    world.road.query(x, z, q);
    if (!q.found || q.distance >= q.halfWidth || !loose[q.index]) return out;
    const a = samples[q.index];
    const b = samples[q.index + 1] ?? a;
    const f = b === a ? 0 : (q.along - a.dist) / (b.dist - a.dist || 1);
    const l =
      line[q.index] +
      ((line[q.index + 1] ?? line[q.index]) - line[q.index]) * f;
    const r = rutAcross(
      q.along,
      q.lateral - l,
      q.halfWidth - q.distance,
      l,
      wet,
    );
    // (left = (tz, -tx))
    out.h = r.h;
    out.gx = r.slope * a.tz;
    out.gz = -r.slope * a.tx;
    return out;
  };
}
