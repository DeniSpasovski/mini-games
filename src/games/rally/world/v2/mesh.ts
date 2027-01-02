/**
 * Meshes of the v2 road network: every way's section swept along its reference line (pavement, kerbs, sidewalks - with
 * a body: the edges drop as faces, so no terrain shows between road and ground), junction paving and sidewalk corners,
 * paint (lines, dashes, crosswalks, stop bars), retaining walls, decks (slab, fascia, parapets, abutments, piers), the
 * tunnel (roof, headwalls, lamps) and the barriers. Merged per 256 m tile and material.
 *
 * Built in stages, one module each: `mesh-base` (sizes, materials, tiles, rows), `mesh-ways` (way sections, gravel,
 * mouths, kerbs, verges), `mesh-paint`, `mesh-junctions`, `mesh-street-space` (city streets, medians, bike lanes,
 * parks), `mesh-walls`, `mesh-decks` (bridges, arches), `mesh-tunnels`, `mesh-barriers`; this file runs them
 * (`netGeometry`, `netMeshes`).
 */

import { Group, Material, Mesh } from 'three';
import { plainDepthMaterial } from '../../engine/materials';
import { mapPaving } from '../../engine/paving';
import { plateMesh } from '../bridge-mesh';
import { texLength } from '../road-mesh';
import { type World } from '../world';
import { type NetField } from './field';
import { type NetPart, netChunks, WHOLE } from './net-chunks';
import { type Junction, type Network, unpaved, type Way } from './network';
import { type StreetSpacePoints } from './street-space-bake';
import {
  gravelMesh,
  type MatId,
  partMesh,
  Parts,
  pieceMesh,
  tileMesh,
  Tiles,
} from './mesh-base';
import type { NetGeometry } from './net-geometry';
import {
  mouthOf,
  mouthSurface,
  mouthTexture,
  sideStone,
  junctionTracks,
  mouthTextures,
  shoulderDirt,
  sideJunctionTexture,
  sideTexture,
  trailRibbon,
  waySurface,
} from './mesh-ways';
import {
  crossings,
  dashedLines,
  deckJoints,
  paintedGores,
  islandRings,
  aerialLines,
  cornerLines,
  paintedMedians,
  stageLines,
  turnArrows,
  wayPaint,
  wornLines,
  zebras,
} from './mesh-paint';
import {
  fenceBeside,
  goreHatches,
  hallColumns,
  laneBars,
  roadFences,
  sidewalkWalls,
  walls,
} from './mesh-walls';
import { streetWear } from './mesh-wear';
import {
  archOpenings,
  decks,
  medianDecks,
  pairSlabs,
  stoneArch,
  surveyedBridge,
} from './mesh-decks';
import { tunnel } from './mesh-tunnels';
import { barriers, cutVerges, wallAprons } from './mesh-barriers';
import {
  channelSurface,
  junctionSurface,
  plazaSurface,
} from './mesh-junctions';
import {
  bikeLanes,
  kerbedIslands,
  medianBed,
  medianPad,
  parkMesh,
  raisedBed,
  underMedians,
  underSurface,
} from './mesh-street-space';
export {
  BARRIER_OFF,
  JERSEY_END,
  JERSEY_H,
  PARAPET_H,
  PARAPET_IN,
  PARAPET_OUT,
  STAGE_NEAR,
  farFromStage,
  setStructureNight,
  skirtRow,
} from './mesh-base';
export type { SkirtRow } from './mesh-base';
export {
  arrowGlyph,
  laneLines,
  paintPieces,
  plainTwin,
  solidLaneRuns,
  stageEdges,
} from './mesh-paint';
export { cutMargin } from './mesh-junctions';
export { streetSpaceBakeOf, streetSpacePoints } from './mesh-street-space';
export { fenceBesideRuns, hallLane, roadFenceRuns } from './mesh-walls';
export { bridgePoint, bridgeTop } from './mesh-decks';
export {
  TUNNEL_SHADE,
  lowWaterData,
  portalPlateText,
  tunnelRoofs,
} from './mesh-tunnels';
export {
  barrierInfo,
  barrierLateral,
  barrierPlan,
  barrierPoint,
  barrierPointInfo,
  barrierRuns,
  deckParapetRuns,
  deckSpan,
  medianHandover,
  parapetRuns,
  pierClear,
} from './mesh-barriers';
export { turnTracksMesh } from './turn-tracks';
export { mudTracksMesh } from './mud-tracks';

/** The tile whose dusty rim a paving's worn edge shows (`WornEdges.draw`), and its length (m). */
function wornRim(world: World, of: Way | Junction): [MatId, number] {
  const tex =
    ('al' in of
      ? sideTexture(of)
      : of.mouth
        ? mouthTextures(world, of).stage
        : sideJunctionTexture(of)) ?? 'road_tarmac';
  return [`rim:${tex}`, texLength(tex)];
}

/** Draws the network, or one part of it, into `tiles` and `parts`. */
export function* drawNetwork(
  world: World,
  net: Network,
  field: NetField,
  tiles: Tiles,
  parts: Parts,
  { has, rest }: NetPart = WHOLE,
  capture?: { key: number; pts: StreetSpacePoints }[],
): Generator<void> {
  let n = 0;
  for (const w of net.ways) {
    if (!has(w)) continue;
    // (`NetworkDef.stageKept`: the stage road, its bridge and fences are the v1 map's own)
    if (w.internal || (w.stage && net.stageKept)) continue;
    if (w.tpl.footpath && net.stageRibbon) trailRibbon(world, field, w, tiles);
    waySurface(net, field, w, tiles, mouthOf(world, w));
    wayPaint(net, field, w, tiles);
    dashedLines(net, w, tiles);
    deckJoints(net, field, w, tiles);
    turnArrows(net, field, w, tiles);
    walls(net, field, w, parts, tiles);
    hallColumns(net, w, parts);
    decks(net, field, w, parts, tiles);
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
  if (rest) {
    if (net.stageOnNetwork) stageLines(world, net, field, tiles);
    for (const b of net.bridges) surveyedBridge(net, field, b, parts, tiles);
    for (const o of archOpenings(net, field)) stoneArch(net, field, o, parts);
    if (net.goreHatch) goreHatches(net, field, tiles);
    for (const m of net.stageMouths) mouthSurface(net, field, m, tiles);
  }
  for (const j of net.junctions) {
    if (!has(j)) continue;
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
      junctionTracks(net, j),
    );
    // (a stage mouth has the map's own lines; a through road's mouth its crosswalk, `throughJunctions`)
    // (none where the map lists its marked crossings, `zebras`)
    if ((!j.mouth || j.mouth.host) && !net.zebras.length)
      crossings(net, field, j, tiles);
    cornerLines(field, j, tiles);
    if (++n % 20 === 0) yield;
  }
  if (net.worn)
    for (const of of [...net.ways, ...net.junctions]) {
      if (!has(of)) continue;
      net.worn.draw(tiles, of, (o) => wornRim(world, o));
      if (++n % 20 === 0) yield;
    }
  if (mapPaving()) streetWear(net, tiles, has);
  if (!rest) return;
  fenceBeside(net, field, parts);
  sidewalkWalls(net, field, parts);
  zebras(world, net, field, tiles);
  wornLines(net, field, tiles);
  for (const c of net.channels)
    channelSurface(field, c, tiles, net.leanIslands);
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
  islandRings(net, field, tiles);
  aerialLines(net, field, tiles);
  paintedGores(net, field, tiles);
  kerbedIslands(net, field, tiles);
  for (const sh of net.shoulders) shoulderDirt(field, sh, tiles);
}

/** The network's geometry; `first`: only what the stage loads with (`NetworkDef.loadFirst`). */
export function* netGeometry(
  world: World,
  first = false,
  capture?: { key: number; pts: StreetSpacePoints }[],
): Generator<void, NetGeometry | undefined> {
  const net = world.gen.net;
  const field = world.gen.netField;
  if (!net || !field) return undefined;
  const tiles = new Tiles();
  const parts = new Parts(net.stained);
  const part = first ? netChunks(net)?.first : undefined;
  yield* drawNetwork(world, net, field, tiles, parts, part, capture);
  const out: NetGeometry = {
    gravel: [],
    paving: [],
    parts: [],
    plates: [...parts.plates.geometries()],
    models: [...parts.pieces.models],
    pieces: [...parts.pieces.placed.values()],
  };
  for (const [{ relief, stone }, g] of tiles.gravelGeometries()) {
    const of = net.ways.findIndex((w) => relief && w.relief === relief);
    out.gravel.push([of >= 0 ? of : stone ? 'side' : 'plain', g]);
    yield;
  }
  for (const g of tiles.geometries(net.drape)) {
    out.paving.push(g);
    yield;
  }
  for (const g of parts.geometries()) {
    out.parts.push(g);
    yield;
  }
  return out;
}

/** The meshes of the network's geometry (made here or in a worker). */
export function* netMeshes(
  net: Network,
  made: NetGeometry,
): Generator<void, Group> {
  const group = new Group();
  group.name = 'net';
  for (const [of, g] of made.gravel) {
    const look =
      typeof of === 'number'
        ? { relief: net.ways[of].relief }
        : { stone: of === 'side' ? sideStone(net) : undefined };
    group.add(gravelMesh(look, g));
    yield;
  }
  for (const [id, g] of made.paving) {
    group.add(tileMesh(id, g));
    yield;
  }
  for (const [id, g] of made.parts) {
    group.add(partMesh(id, g));
    yield;
  }
  for (const [plate, g] of made.plates) group.add(plateMesh(plate, g));
  const models = new Map(made.models);
  for (const set of made.pieces) {
    group.add(pieceMesh(set, models));
    yield;
  }
  // each caster's own shadow-pass material (three's shared one switches program by draw order: the double-sided
  // railings' variant first compiled mid-stage, a 0.3-1.8 s stall at ~925 m)
  for (const o of group.children) {
    const m = o as Mesh;
    if (m.isMesh && m.castShadow && !m.customDepthMaterial)
      m.customDepthMaterial = plainDepthMaterial(m.material as Material);
  }
  return group;
}
