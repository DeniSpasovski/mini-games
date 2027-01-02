import './canvas-stub';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { Vector3 } from 'three';
import { getStage, loadMap } from '../../maps';
import { geoToWorld } from '../../world/real-data';
import { stageSeason } from '../../maps/shared/climate';
import { mapInSeason } from '../../maps/shared/season-map';
import { seasonParam } from '../../season';
import { newRoadQuery } from '../../world/road';
import { World } from '../../world/world';
import { BUILDERS } from '../../assets/library';
import { BESIDE, describeIssue, placementIssues } from './checks';
import { crownOn, pick, pinRay, thingsAlong, type Pins, type Ray } from './pin';
import { outline, rank, townOf, type Outline, type Top } from './houses';
import { planSvg } from './plan';
import { drawLandmarks, kitHit, sourceOf, trace } from './origins';
import {
  alongOf,
  describeThing,
  stageAreas,
  groupOfAsset,
  thingsIn,
  unbuilt,
} from './things';

// (materials without textures: nothing is drawn here)
console.warn = () => {};

const argv = process.argv.slice(2);
const command = argv[0];
const opt = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? undefined : argv[i + 1];
};
const num = (name: string): number | undefined => {
  const v = opt(name);
  return v === undefined ? undefined : Number(v);
};

/** A path given on the command line, from the folder the command was run in. */
const given = (p: string): string =>
  path.resolve(process.env.MAP_TOOL_FROM ?? '.', p);

/** A PNG data URL of 8-bit RGB. */
function png(w: number, h: number, rgb: Uint8Array): string {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++)
    rows.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  const file = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${file.toString('base64')}`;
}

async function worldOf(id: string, shown?: string): Promise<World> {
  const stage = getStage(id);
  if (stage.id !== id) throw new Error(`Unknown stage "${id}"`);
  const map = await loadMap(stage.map);
  const def = map.stages.find((s) => s.id === id)!;
  const season = seasonParam(
    opt('season') ?? shown ?? null,
    stageSeason({ season: def.season, environment: map.environment }),
  );
  // (who made each thing: not asked for when counting pixels, and it slows every list down)
  if (command !== 'rank' && command !== 'outline') trace();
  return new World(mapInSeason(map, season), id);
}

const HELP = `node scripts/rally/map.mjs <command>
  check --stage <id> [--from m] [--to m] [--type "open fence end"]     badly placed things
  plan  --stage <id> [--from m] [--to m] [--margin m] [--issues]       top-down drawing, .verify/plan.png
        [--out file.png] [--photo north-up.jpg --box x0,x1,z0,z1]
  near  --stage <id> --along m [--side left|right] [--radius m]        what stands there and what places it
  pin   <picture> <x%> <y%>                                           what is under a pin (reads <picture>.pins.json)
  pin   --stage <id> --ray ox,oy,oz,dx,dy,dz                          what a map viewer note points at
  rank  --stage <id>[,<id>] [--from m] [--to m] [--every m] [--max n]  buildings by how much of the driver's screen they fill
  outline --stage <id> --ids 12,40 | --from m --to m [--out file.png]  a building's outline against the laser scan's
        (scan: python scripts/realmap/nyc_buildings.py tops; picture: outline over roof from above; both grey, scan more red, game more blue)
  --season spring|summer|autumn                                       default: the stage's own
  (views, photos: what tour.mjs and photo.mjs ask for, as JSON)`;

/** "vodno 1234 m, 6 m left". */
function placeOf(world: World, p: Vector3): string {
  const w = alongOf(world)(p.x, p.z);
  return w
    ? `${w.along.toFixed(0)} m, ${Math.abs(w.off).toFixed(1)} m ${w.off >= 0 ? 'left' : 'right'}`
    : `x ${p.x.toFixed(1)}, z ${p.z.toFixed(1)}`;
}

function pinCommand(world: World, rays: Ray[]): void {
  drawLandmarks(world);
  // (a pin is put by eye: the ray through it, then eight round it, about 1% of the picture out)
  const seen = new Set<string>();
  rays.forEach((ray, n) => {
    const things = thingsAlong(world, ray, sourceOf);
    const hit = pick(world, things, ray);
    const land = ray.o.distanceTo(hit.ground);
    const lines: string[] = [];
    const t = hit.thing;
    const d = kitHit(ray, land + 0.6);
    const leaves = crownOn(
      things,
      ray,
      Math.min(land, t?.dist ?? land, d?.dist ?? land),
    );
    if (leaves) lines.push(`the leaves of ${describeThing(leaves.thing!)}`);
    if (t && (!d || t.dist <= d.dist + 0.5))
      lines.push(describeThing(t.thing!));
    if (d && (!t || d.dist < t.dist + 0.5))
      lines.push(`${placeOf(world, d.point)}: hand-built surface (${d.src})`);
    if (!t && !d && n === 0)
      lines.push(
        `${placeOf(world, hit.ground)}: the ground (x ${hit.ground.x.toFixed(1)}, z ${hit.ground.z.toFixed(1)})`,
      );
    for (const line of lines) {
      // (the same thing a few cm on is the same answer)
      const what = line.slice(line.indexOf(': '));
      if (!seen.has(what)) {
        seen.add(what);
        console.log(`${n === 0 ? 'under the pin ' : 'close by      '}${line}`);
      }
    }
  });
}

/** A photo with where it was taken from (scripts/rally/photo.mjs): a map position and heading, or a spot on the road. */
interface Photo {
  name: string;
  file: string;
  stage: string;
  lat?: number;
  lon?: number;
  /** Degrees clockwise from north. */
  heading?: number;
  /** Degrees above level. */
  pitch?: number;
  /** Vertical field of view, degrees. */
  fov?: number;
  along?: number;
  side?: string;
  /** Camera above the ground (m). */
  height?: number;
  /** `false` = leave a street picture where its position says (not moved onto the road). */
  snap?: boolean;
}

/** A street camera's place from the road's middle (m), and how far off it a recorded position may be (m). */
const LANE = 1.4;
const SNAP = 9;

/**
 * Street pictures are taken from the road, but the position a maps link gives is often several metres beside it (or
 * the road on the map is): from a point that close to the stage road, the camera is moved into its lane.
 */
function ontoRoad(world: World, x: number, z: number): [number, number] {
  const q = world.stageRoad.query(x, z, newRoadQuery());
  if (!q.found || q.distance <= LANE || q.distance > SNAP) return [x, z];
  const s = world.stageRoad.at(q.along);
  const k = LANE / q.distance;
  return [s.x + (x - s.x) * k, s.z + (z - s.z) * k];
}

/** The kept photos of a stage as game views from the same spot. */
async function photoViews(
  world: World,
  stageId: string,
  from: number,
  to?: number,
) {
  const map = await loadMap(getStage(stageId).map);
  const asked = opt('list');
  const list = asked
    ? given(asked)
    : path.resolve(`sources/maps/${map.id}/photos.json`);
  const photos = existsSync(list)
    ? (JSON.parse(readFileSync(list, 'utf8')) as Photo[])
    : [];
  const where = alongOf(world, 200);
  const round = (n: number) => Math.round(n * 100) / 100;
  const views = [];
  for (const p of photos) {
    if (p.stage !== stageId || (opt('name') && p.name !== opt('name')))
      continue;
    let x: number;
    let z: number;
    let dx: number;
    let dz: number;
    if (p.lat !== undefined && p.lon !== undefined) {
      if (!map.geo) throw new Error(`${map.id} has no real-world position`);
      ({ x, z } = geoToWorld(map.geo, p.lat, p.lon));
      if (p.snap !== false) [x, z] = ontoRoad(world, x, z);
      const h = ((p.heading ?? 0) * Math.PI) / 180;
      [dx, dz] = [Math.sin(h), -Math.cos(h)];
    } else {
      const s = world.stageRoad.at(p.along ?? 0);
      const k = p.side === 'left' ? 1 : p.side === 'right' ? -1 : 0;
      [x, z] = [s.x, s.z];
      [dx, dz] = k ? [k * s.tz, -k * s.tx] : [s.tx, s.tz];
    }
    const along = where(x, z)?.along;
    if (
      along !== undefined &&
      (along < from || (to !== undefined && along > to))
    )
      continue;
    const height = p.height ?? 2.2;
    const lx = x + dx * 20;
    const lz = z + dz * 20;
    const up =
      world.heightAt(x, z) +
      height +
      20 * Math.tan(((p.pitch ?? 0) * Math.PI) / 180) -
      world.heightAt(lx, lz);
    views.push({
      name: p.name,
      file: path.resolve(path.dirname(list), p.file),
      along,
      cam: {
        atWorld: [round(x), round(z), height],
        lookWorld: [round(lx), round(lz)],
        lookUp: round(up),
        fov: p.fov ?? 60,
      },
    });
  }
  views.sort((a, b) => (a.along ?? 0) - (b.along ?? 0));
  return { map: map.id, list, views };
}

/** The pictures of a street tour: from eye height on the road, to each side and a little ahead. */
function tourViews(world: World, from: number, to: number) {
  const road = world.stageRoad;
  const every = num('every') ?? 40;
  const sides = opt('side') ? [opt('side')!] : ['left', 'right'];
  const at = opt('along')?.split(',').map(Number) ?? [];
  if (!at.length)
    for (let d = from; d <= Math.min(to, road.length); d += every) at.push(d);
  const round = (n: number) => Math.round(n * 100) / 100;
  const views = at.flatMap((d) => {
    const s = road.at(d);
    return sides.map((side) => {
      const k = side === 'left' ? 1 : -1;
      // (tx, tz) runs ahead, (tz, -tx) to the left
      return {
        id: `${String(Math.round(d)).padStart(5, '0')}-${side}`,
        along: d,
        side,
        cam: {
          atWorld: [round(s.x), round(s.z), 1.7],
          lookWorld: [
            round(s.x + s.tx * 5 + k * s.tz * 12),
            round(s.z + s.tz * 5 - k * s.tx * 12),
          ],
          lookUp: 1.2,
          fov: 70,
        },
      };
    });
  });
  const groups = Object.fromEntries(
    Object.keys(BUILDERS).map((id) => [id, groupOfAsset(id, false)]),
  );
  return { views, groups };
}

/** The stage's buildings by screen share; with two stages (both ways along one road) the mean of the two drives. */
async function rankCommand(stages: string[]): Promise<void> {
  const total = new Map<
    number,
    { share: number; peak: number; at: string; byHand: boolean; lot: string }
  >();
  for (const id of stages) {
    const world = await worldOf(id);
    const from = num('from') ?? 0;
    const to = Math.min(num('to') ?? Infinity, world.stageRoad.length);
    const town = await townOf(world, from, to);
    const { list, buildings } = rank(town, from, to, num('every'));
    console.log(
      `${id}: ${list.length} buildings seen, ${buildings.toFixed(1)}% of the screen on average`,
    );
    for (const r of list) {
      const b = town.buildings.get(r.id)!;
      const t = total.get(r.id);
      const at = `${id} ${r.along.toFixed(0)} m`;
      const share = r.share / stages.length;
      if (!t)
        total.set(r.id, {
          share,
          peak: r.peak,
          at,
          byHand: r.byHand,
          lot: `${b.lot?.cls ?? ''} ${b.lot?.year || ''} ${b.h.toFixed(0)} m high, ${b.lot?.dist ?? '?'} m off`,
        });
      else {
        t.share += share;
        if (r.peak > t.peak) Object.assign(t, { peak: r.peak, at });
      }
    }
  }
  let sum = 0;
  const list = [...total].sort((a, b) => b[1].share - a[1].share);
  for (const [n, [id, r]] of list.slice(0, num('max') ?? 60).entries()) {
    sum += r.share;
    console.log(
      `${n + 1}. #${id}: ${r.share.toFixed(2)}% (${sum.toFixed(0)}% so far), largest ${r.peak.toFixed(1)}% of the screen at ${r.at}; ${r.lot}${r.byHand ? '; hand-built' : ''}`,
    );
  }
  if (opt('json'))
    writeFileSync(
      given(opt('json')!),
      JSON.stringify(list.map(([id, r]) => ({ id, ...r }))),
    );
}

const signed = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}`;

/** Each asked building from the road beside it: game outline against the scan's, and a picture of both. */
async function outlineCommand(world: World, from: number, to: number) {
  const file = path.resolve(
    `sources/maps/${world.map.id}/nyc-buildings/tops.json`,
  );
  if (!existsSync(file))
    throw new Error(
      `no scan kept (${file}): python scripts/realmap/nyc_buildings.py tops scripts/realmap/${world.map.id}.json`,
    );
  const scan = JSON.parse(readFileSync(file, 'utf8')) as {
    cell: number;
    buildings: Record<string, Top>;
  };
  const town = await townOf(world, from, to);
  const where = alongOf(world, 200);
  const asked = opt('ids')?.split(',').map(Number);
  const done: Outline[] = [];
  for (const [id, b] of town.buildings) {
    const top = scan.buildings[id];
    const along = where(b.x, b.z)?.along;
    if (!top || along === undefined || (asked && !asked.includes(id))) continue;
    if (!asked && (along < from || along > to)) continue;
    // (a little before it, as the driver comes up to it)
    const o = outline(town, id, Math.max(0, along - 25), top, scan.cell);
    if (o) done.push(o);
  }
  done.sort((a, b) => a.roof - b.roof);
  for (const o of done)
    console.log(
      `#${o.id} from ${o.along.toFixed(0)} m, ${o.off.toFixed(0)} m off${town.byHand.has(o.id) ? ', hand-built' : ''}: overlap ${o.overlap.toFixed(0)}%, roof line ${signed(o.high)} m (90% within ${o.rough.toFixed(1)}), width ${signed(o.wide)} m; from above ${o.roof.toFixed(0)}% of the roof fits, middle ${signed(o.above)} m${o.seen < 70 ? `, scan saw only ${o.seen.toFixed(0)}%` : ''}${o.newer ? `, built ${o.newer}: newer than the scan` : ''}`,
    );
  const out = opt('out');
  if (!out || !done.length) return;
  const shown = done.slice(0, 40);
  const { w, h } = shown[0].mask;
  const across = Math.min(8, shown.length);
  const wide = across * w;
  // (the outline from the road, and the roof from above under it)
  const high = Math.ceil(shown.length / across) * h * 2;
  const rgb = new Uint8Array(wide * high * 3);
  const ink = [
    [245, 245, 245],
    [214, 60, 50],
    [60, 105, 205],
    [120, 120, 120],
  ];
  shown.forEach((o, n) => {
    const [ox, oy] = [(n % across) * w, Math.floor(n / across) * h * 2];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        rgb.set(
          x === 0 || y === 0 ? [180, 180, 180] : ink[o.mask.px[y * w + x]],
          ((oy + y) * wide + ox + x) * 3,
        );
    const k = Math.max(o.diff.length, o.diff[0].length) / (w - 8);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const d =
          o.diff[Math.floor((y - 4) * k)]?.[Math.floor((x - 4) * k)] ?? NaN;
        // (grey = the same roof, redder = the scan is higher, bluer = the game is; full colour at 4 m)
        const t = Math.min(1, Math.max(0, (Math.abs(d) - 0.5) / 3.5));
        const to = ink[d < 0 ? 1 : 2];
        rgb.set(
          Number.isNaN(d) ? ink[0] : to.map((c) => 150 + (c - 150) * t),
          ((oy + h + y) * wide + ox + x) * 3,
        );
      }
  });
  writeFileSync(
    given(out),
    Buffer.from(png(wide, high, rgb).split(',')[1], 'base64'),
  );
  console.log(
    `${out}: left to right ${shown.map((o) => `#${o.id}`).join(' ')}`,
  );
}

async function main(): Promise<void> {
  if (!command || command === '--help') return console.log(HELP);
  let pins: Pins | undefined;
  const rays: Ray[] = [];
  if (command === 'pin' && !opt('ray')) {
    const [picture, x, y] = argv.slice(1);
    const file = given(
      picture?.endsWith('.json') ? picture : `${picture}.pins.json`,
    );
    if (!picture || !existsSync(file))
      throw new Error(`pin: no cameras kept for this picture (${file})`);
    pins = JSON.parse(readFileSync(file, 'utf8')) as Pins;
    const at = [Number.parseFloat(x) / 100, Number.parseFloat(y) / 100];
    for (const [dx, dy] of [
      [0, 0],
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => [
        Math.cos((k * Math.PI) / 4) * 0.008,
        Math.sin((k * Math.PI) / 4) * 0.008,
      ]),
    ]) {
      const r = pinRay(pins, at[0] + dx, at[1] + dy);
      if (!r) continue;
      if (!rays.length)
        console.log(`view: ${r.tile.label ?? 'the picture'} (${pins.stage})`);
      rays.push(r.ray);
    }
    if (!rays.length) throw new Error('pin: no view at that spot');
  }
  const stageId = opt('stage') ?? pins?.stage;
  if (!stageId) throw new Error('--stage <stage id> is needed');
  if (command === 'rank') return rankCommand(stageId.split(','));
  const t0 = Date.now();
  const world = await worldOf(stageId, pins?.season);
  const from = num('from') ?? 0;
  const to = num('to') ?? world.stageRoad.length;
  if (command === 'pin') {
    const ray = opt('ray')?.split(',').map(Number);
    if (ray)
      rays.push({
        o: new Vector3(ray[0], ray[1], ray[2]),
        d: new Vector3(ray[3], ray[4], ray[5]).normalize(),
      });
    pinCommand(world, rays);
  } else if (command === 'check' || command === 'plan') {
    const margin = num('margin') ?? (command === 'plan' ? 35 : 45);
    const things = thingsIn(
      world,
      stageAreas(world, from - BESIDE, to + BESIDE, margin + BESIDE),
      sourceOf,
    );
    const only = opt('type');
    const issues = placementIssues(world, things).filter(
      (i) => i.along! >= from && i.along! <= to && (!only || i.type === only),
    );
    if (command === 'plan') {
      const out = opt('out')
        ? given(opt('out')!)
        : path.resolve('.verify/plan.png');
      const photo = opt('photo') && given(opt('photo')!);
      const box = opt('box')?.split(',').map(Number);
      const shown = argv.includes('--issues') ? issues : [];
      const plan = planSvg(world, things, shown, {
        from,
        to: Math.min(to, world.stageRoad.length),
        margin,
        png,
        photo:
          photo && box
            ? {
                url: `data:image/${photo.endsWith('.png') ? 'png' : 'jpeg'};base64,${readFileSync(photo).toString('base64')}`,
                box: box as [number, number, number, number],
              }
            : undefined,
      });
      mkdirSync(path.dirname(out), { recursive: true });
      writeFileSync(out.replace(/\.\w+$/, '.svg'), plan.svg);
      shown.forEach((i, n) => console.log(`${n + 1}. ${describeIssue(i)}`));
      return;
    }
    for (const i of issues) console.log(describeIssue(i));
    const byType = new Map<string, number>();
    for (const i of issues) byType.set(i.type, (byType.get(i.type) ?? 0) + 1);
    console.log(
      `\n${issues.length} to look at, ${from.toFixed(0)}-${to.toFixed(0)} m: ${[...byType].map(([k, n]) => `${k} ${n}`).join(', ')} (${((Date.now() - t0) / 1000).toFixed(1)} s)`,
    );
  } else if (command === 'outline') {
    await outlineCommand(world, from, to);
  } else if (command === 'photos') {
    console.log(
      JSON.stringify(await photoViews(world, stageId, from, num('to'))),
    );
  } else if (command === 'views') {
    console.log(JSON.stringify(tourViews(world, from, to)));
  } else if (command === 'near') {
    const along = num('along');
    if (along === undefined) throw new Error('near: --along <m> is needed');
    const radius = num('radius') ?? 12;
    const side = opt('side');
    const things = thingsIn(
      world,
      stageAreas(world, along - radius, along + radius),
      sourceOf,
    )
      .filter(
        (t) =>
          t.along !== undefined &&
          Math.abs(t.along - along) <= radius &&
          (!side || (side === 'left') === t.off! >= 0),
      )
      .sort((a, b) => Math.abs(a.off!) - Math.abs(b.off!));
    const max = num('max') ?? 60;
    for (const t of things.slice(0, max)) console.log(describeThing(t));
    if (things.length > max)
      console.log(`... ${things.length - max} more (--max)`);
  } else throw new Error(`Unknown command "${command}"\n${HELP}`);
}

main()
  .then(() => {
    for (const [id, why] of unbuilt)
      console.error(
        `(no geometry for ${id}, its footprint is a guess: ${why})`,
      );
  })
  .catch((err: unknown) => {
    console.error(err instanceof Error ? (err.stack ?? err.message) : err);
    process.exit(1);
  });
