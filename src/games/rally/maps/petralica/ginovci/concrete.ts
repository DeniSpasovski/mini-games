import { BufferAttribute, Color, Mesh, MeshStandardMaterial } from 'three';
import { Noise2D, smoothstep } from '../../../../../shared/noise';
import { getTexture } from '../../../engine/textures';
import { named } from '../../../world/named-materials';
import type { World } from '../../../world/world';
import { lotAsphalt } from '../../vodno/landmarks/gap-asphalt';
import { TILE } from '../../vodno/landmarks/start-lot';
import { offLine, type P } from './layout';
import type { Lift } from './runs';

/** Poured concrete, years old: bays of a scan (engine/paving.ts), darkened by damp and dirt in patches and along its edges. */

/** Metres of the scan's tile, two bays each way. */
const BAYS = 4.6;
const OLD = new Color().setRGB(0.92, 0.85, 0.74);
const STAIN = new Color().setRGB(0.5, 0.44, 0.36);
const big = new Noise2D(0x81);
const fine = new Noise2D(0x82);

const material = named('old concrete', () => {
  const m = new MeshStandardMaterial({
    map: getTexture('sidewalk'),
    vertexColors: true,
    roughness: 0.95,
    // (under the street's edge, over the land, as the asphalt of the lots)
    polygonOffset: true,
    polygonOffsetFactor: -0.5,
    polygonOffsetUnits: -1,
  });
  m.defines = { ...m.defines, RALLY_GROUND: 1 };
  return m;
});

export function concrete(
  name: string,
  outlines: P[][],
  world: World,
  lift: number,
  land: Lift,
): Mesh {
  const { geometry } = lotAsphalt(name, outlines, world, lift, undefined, land);
  const { position, uv } = geometry.attributes;
  const colors = new Float32Array(position.count * 3);
  const c = new Color();
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, (uv.getX(i) * TILE) / BAYS, (uv.getY(i) * TILE) / BAYS);
    const [x, z] = [position.getX(i), position.getZ(i)];
    const edge = Math.min(...outlines.map((o) => offLine([...o, o[0]], x, z)));
    const n = 0.5 * big.noise2(x * 0.28, z * 0.28) + 0.35 * fine.noise2(x, z);
    c.lerpColors(
      STAIN,
      OLD,
      smoothstep(-0.55, 0.35, n) * (0.55 + 0.45 * smoothstep(0, 1.1, edge)),
    ).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  const mesh = new Mesh(geometry, material());
  mesh.name = name;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
