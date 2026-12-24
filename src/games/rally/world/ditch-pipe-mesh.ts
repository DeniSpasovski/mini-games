import { Group, Mesh } from 'three';
import { merge } from '../engine/geo';
import { pipeMouth, toWorld } from './culvert-mesh';
import { ditchPipeEnds, ditchPipeInvert } from './ditch-pipes';
import { farShadowCaster } from './far-shadow';
import { weatheredConcrete } from './weathered-concrete';
import type { World } from './world';

/** The pipe runs on into the fill this far behind its dark inside (m). */
const INTO = 1.2;

/** Draws the ends of the pipes under ways over a ditch (world/ditch-pipes.ts), a mesh per pipe. */
export function* ditchPipeMeshJob(
  world: World,
): Generator<void, Group | undefined> {
  const { gen } = world;
  const group = new Group();
  group.name = 'ditch-pipes';
  for (const pipe of gen.ditchPipes) {
    const deep = gen.ditchOf(pipe.channel)!.water;
    const ends = ditchPipeEnds(
      pipe,
      gen.channels!,
      (x, z) => gen.height(x, z),
      (channel, along) => gen.channelWaterLevel(channel, along),
    );
    if (!ends.length) continue;
    const parts = ends.flatMap((e) =>
      toWorld(
        pipeMouth(pipe.radius, -e.depth - INTO, -e.depth, 0),
        e.x,
        ditchPipeInvert(e.water - deep),
        e.z,
        Math.atan2(e.dx, e.dz),
      ),
    );
    const mesh = new Mesh(merge(parts), weatheredConcrete());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    farShadowCaster(mesh);
    group.add(mesh);
    yield;
  }
  return group.children.length ? group : undefined;
}
