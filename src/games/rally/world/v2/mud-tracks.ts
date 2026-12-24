/**
 * The dirt cars bring out of an unpaved lane onto the asphalt it comes in to (`NetworkDef.wornJunctions`): earth
 * scattered over its first metres, then wheel tracks that thin out and break up. Where the lane runs on as a paved one they
 * go straight on, where it comes in to a road's side they turn onto it, both ways. A map's own stage ribbon has its own
 * (road-wear.ts); a stage road the network draws gets these.
 */
import {
  DataTexture,
  type Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Mesh,
  MeshStandardMaterial,
  MirroredRepeatWrapping,
  SRGBColorSpace,
} from 'three';
import { Noise2D } from '../../../../shared/noise';
import { type World } from '../world';
import { type Projection, pointAt, smoothstep } from './alignment';
import { type Line, onCurve } from './junction-tracks';
import { type Network, type Way } from './network';
import {
  boxOf,
  filmOver,
  LINE_STEP,
  pointOn,
  type Turn,
  turnsOnto,
} from './turn-tracks';

/** The dirt reaches this far onto the asphalt (m), and its tile is this wide. */
const LENGTH = 16;
const WIDTH = 5;
/** How far of the dirt's length short of that it still lies, on the paving of the mouth. */
const BEFORE = 0.2;
/** A lane narrower than this is walked, not driven (m). */
const DRIVEN = 2.4;
/** A lane ends on a road when its end is this near the road's paving (m), at the road's own end when this near that. */
const REACH = 1;
const AT_END = 1.5;
/** How far a lane's and a road's lines are followed (m). */
const LANE = 20;
const ROAD = 30;
/** Dry earth on asphalt. */
const EARTH = 0x79654f;
/** Half the distance between a car's wheels (m). */
const WHEELS = 0.76;
/** The cars that came out: how far off the lane's middle, how far their tracks reach, a track's half width (m), how much. */
const PASSES = [
  [0, 16, 0.14, 1],
  [0.24, 12, 0.12, 0.75],
  [-0.3, 9, 0.12, 0.8],
  [0.52, 7, 0.11, 0.65],
  [-0.58, 6, 0.11, 0.65],
];

/** A line of dirt: where on it the asphalt begins (m). */
export interface MudTrack extends Pick<Turn, 'line' | 'box'> {
  from: number;
}

/** A road's middle from `s` on a way, onwards (`dir`) up to `length` m: on over joints of two ways. */
function roadLine(net: Network, way: Way, s: number, dir: 1 | -1): Line {
  const line: Line = [];
  let [w, at, d] = [way, s, dir as number];
  for (let k = 0; k * LINE_STEP <= ROAD; k++) {
    const over = d > 0 ? at - w.al.length : -at;
    if (over > 0) {
      const node = net.nodes.get(w.nodes[d > 0 ? 1 : 0]);
      const next = node?.ends.find((e) => e.way !== w);
      if (node?.ends.length !== 2 || !next || next.way.stage) break;
      w = next.way;
      d = next.atEnd ? -1 : 1;
      at = next.atEnd ? w.al.length - over : over;
    }
    const p = pointAt(w.al, at, { x: 0, z: 0, tx: 0, tz: 0 });
    const off = (w.sec.paveL - w.sec.paveR) / 2;
    line.push([
      p.x + p.tz * off,
      p.z - p.tx * off,
      p.tx * d,
      p.tz * d,
      (w.sec.paveL + w.sec.paveR) / 2,
      k * LINE_STEP,
    ]);
    at += d * LINE_STEP;
  }
  return line;
}

/** A lane's middle from its end on a road back up the lane, its tangent pointing that way. */
function laneLine(pts: number[], atEnd: boolean, hw: number): Line {
  const n = pts.length / 2;
  const knot = (k: number) => {
    const i = atEnd ? n - 1 - k : k;
    return [pts[i * 2], pts[i * 2 + 1]];
  };
  const line: Line = [];
  let s = 0;
  for (let k = 0; k + 1 < n && s < LANE; k++) {
    const [[x, z], [ex, ez]] = [knot(k), knot(k + 1)];
    const l = Math.hypot(ex - x, ez - z) || 1;
    const [tx, tz] = [(ex - x) / l, (ez - z) / l];
    for (let d = 0; d < l; d += LINE_STEP)
      line.push([x + tx * d, z + tz * d, tx, tz, hw, s + d]);
    s += l;
  }
  return line;
}

/** A driven, unpaved lane: its line [x, z, ...] and width (m). */
interface Lane {
  pts: number[];
  width: number;
}

/** The unpaved lanes: the map's own dirt paths (a v1 map's) and the network's unpaved tracks. */
function lanes(world: World, net: Network): Lane[] {
  const paths: Lane[] = (world.gen.paths?.paths ?? []).filter(
    (p) => p.surface === 'dirt' && !p.bridge,
  );
  const tracks = net.ways
    .filter(
      (w) =>
        w.tpl.pave === 'terrain' &&
        // (a city park's path is not driven out of)
        w.tpl.id !== 'park_track' &&
        !w.tpl.footpath &&
        !w.internal &&
        !w.tags.bridge,
    )
    .map((w) => ({
      pts: Array.from(w.al.x).flatMap((x, k) => [x, w.al.z[k]]),
      width: w.sec.paveL + w.sec.paveR,
    }));
  return [...paths, ...tracks].filter((l) => l.width >= DRIVEN);
}

/** The dirt out of every driven, unpaved lane that ends on a road of the network. */
export function mudTracksOf(world: World, net: Network): MudTrack[] {
  const out: MudTrack[] = [];
  const near = new Map<number, Projection>();
  lanes(world, net).forEach((p, i) => {
    for (const atEnd of [false, true]) {
      const e = atEnd ? p.pts.length - 2 : 0;
      const [x, z] = [p.pts[e], p.pts[e + 1]];
      let found: { way: Way; at: Projection } | undefined;
      net.nearLines(
        x,
        z,
        12,
        near,
        (w) =>
          (w.stage && net.stageRibbon) ||
          w.internal ||
          w.tpl.pave !== 'asphalt',
      );
      for (const [k, at] of near) {
        const way = net.ways[k];
        const pave = at.t > 0 ? way.sec.paveL : way.sec.paveR;
        if (at.d < pave + REACH && (!found || at.d < found.at.d))
          found = { way, at: { ...at } };
      }
      if (!found) continue;
      const { way, at } = found;
      const end = ([0, 1] as const).find(
        (k) => Math.abs(at.s - k * way.al.length) < AT_END,
      );
      if (
        end !== undefined &&
        net.nodes.get(way.nodes[end])?.ends.length === 1
      ) {
        const line = roadLine(net, way, end * way.al.length, end ? -1 : 1);
        if (line.length > 1) out.push({ line, box: boxOf(line), from: 0 });
        continue;
      }
      const ahead = roadLine(net, way, at.s, 1);
      const back = roadLine(net, way, at.s, -1).slice(1).reverse();
      const road = [
        ...back.map((v) => [v[0], v[1], -v[2], -v[3], v[4], -v[5]]),
        ...ahead,
      ];
      const lane = laneLine(p.pts, atEnd, p.width / 2);
      if (road.length < 2 || lane.length < 2) continue;
      for (const { line, onto } of turnsOnto(lane, road, i)) {
        // (on along the road from where the turn ends)
        const [first, last] = [road[0][5], road[road.length - 1][5]];
        const s0 = line[line.length - 1][5];
        for (let d = 1; d <= LENGTH; d++) {
          const s = onto.s + onto.dir * d;
          if (s < first || s > last) break;
          const v = pointOn(road, s);
          line.push([
            v[0],
            v[1],
            v[2] * onto.dir,
            v[3] * onto.dir,
            v[4],
            s0 + d,
          ]);
        }
        const start = line.find((v) => {
          const m = onCurve(road, v[0], v[1]);
          return Math.abs(m.t) < m.hw;
        });
        if (start) out.push({ line, box: boxOf(line), from: start[5] });
      }
    }
  });
  return out;
}

let earth: MeshStandardMaterial | undefined;
/** Earth, as much of it as lies there: across the lane (u), and on along the asphalt from its edge (v). */
function earthMaterial(): MeshStandardMaterial {
  if (earth) return earth;
  const [w, h] = [256, 512];
  const data = new Uint8Array(w * h * 4);
  const noise = new Noise2D(7);
  const n = (x: number, y: number) => 0.5 + 0.5 * noise.noise2(x, y);
  const [r, g, b] = [EARTH >> 16, (EARTH >> 8) & 255, EARTH & 255];
  for (let y = 0; y < h; y++) {
    const d = (y / (h - 1)) * LENGTH;
    for (let x = 0; x < w; x++) {
      const t = ((x + 0.5) / w - 0.5) * WIDTH;
      // the lane's earth, spread over the first metres
      const edge = d + 1.6 * (n(t * 0.7, d * 0.5) - 0.5);
      const spread =
        (1 - smoothstep(0, 3.2, edge)) *
        (1 - smoothstep(WIDTH * 0.43, WIDTH * 0.5, Math.abs(t)));
      let track = 0;
      PASSES.forEach(([off, reach, half, much], k) => {
        const thin = Math.max(0, 1 - d / reach) ** 1.1;
        for (const side of [-1, 1]) {
          const at =
            off +
            side * WHEELS +
            0.22 * (n(d / 8, k * 5.3) - 0.5) +
            0.05 * (n(d / 1.7, k * 5.3 + side) - 0.5);
          const wide = half * (0.8 + 0.5 * n(d / 2.3, k * 3.1 + side));
          const on = 1 - smoothstep(wide * 0.2, wide * 1.8, Math.abs(t - at));
          track = Math.max(track, much * thin * on);
        }
      });
      const much = Math.max(spread, track);
      // it breaks up as it thins: patches, then clods
      const gaps =
        0.4 * n(d / 1.1, t * 2 + 9) +
        0.3 * n(d / 0.35, t * 4 + 21) +
        0.3 * n(d / 0.09, t * 12 + 40);
      const lies = smoothstep(gaps * 0.8 - 0.3, gaps * 0.8 + 0.4, much);
      const o = (y * w + x) * 4;
      const tone = 0.86 + 0.22 * n(d / 0.12 + 5, t * 9);
      data[o] = Math.min(255, r * tone);
      data[o + 1] = Math.min(255, g * tone);
      data[o + 2] = Math.min(255, b * tone);
      data[o + 3] =
        y === h - 1 || x === 0 || x === w - 1
          ? 0
          : Math.round(255 * lies * smoothstep(0.02, 0.2, much));
    }
  }
  const map = new DataTexture(data, w, h);
  map.colorSpace = SRGBColorSpace;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  // (short of where the asphalt begins the earth mirrors, not one row of it drawn out in stripes)
  map.wrapT = MirroredRepeatWrapping;
  map.needsUpdate = true;
  return (earth = new MeshStandardMaterial({
    map,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    roughness: 1,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -8,
  }));
}

/** The dirt over the paving drawn in `road`. */
export function mudTracksMesh(world: World, road: Group): Mesh[] {
  const net = world.gen.net;
  if (!net?.wornJunctions) return [];
  const lines = mudTracksOf(world, net);
  if (!lines.length) return [];
  return filmOver(world, road, lines, {
    name: 'mudTracks',
    material: earthMaterial(),
    // (over the wheel tracks)
    renderOrder: -0.09,
    at: ({ line, from }, x, z) => {
      const m = onCurve(line, x, z);
      // (a road shorter than that: thinned out by its end)
      const reach = Math.min(LENGTH, line[line.length - 1][5] - from);
      return [0.5 - m.t / WIDTH, (m.s - from) / reach];
    },
    empty: (uv) =>
      uv.every((v) => v[1] >= 1) ||
      uv.every((v) => v[1] < -BEFORE) ||
      uv.every((v) => v[0] <= 0) ||
      uv.every((v) => v[0] >= 1),
  });
}
