import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CREW_SUIT } from '../../engine/crew-suit.data';
import { dataView } from '../../../../shared/data-bin';
import { BONE, BONES } from './people-body';
import type { Surf } from './people-surf';

/**
 * The crew's race suit: a MakeHuman shirt and trousers moved onto the game's male body (scripts/crew/suit.py +
 * pack-suit.mjs; credits: THIRD-PARTY.md), as the surface crew.ts cuts the livery's colours into and poses. Its uvs are
 * for its own fold and shading maps (engine/materials.ts `crew_suit`).
 */

await MeshoptDecoder.ready;

/** Bytes of a packed vertex (scripts/crew/pack-suit.mjs). */
const STRIDE = 24;
const ARM = [BONE.upL, BONE.upR, BONE.foreL, BONE.foreR] as const;
const LEG = [
  BONE.thighL,
  BONE.thighR,
  BONE.shinL,
  BONE.shinR,
  BONE.footL,
  BONE.footR,
] as const;

const cache: (Surf | undefined)[] = [];

/** The suit in the body's rest frame at a level of detail (0 = close up, 1 = mid range). Do not change it. */
export function suitSurf(level: number): Surf {
  // Two levels are packed; anything further off takes the mid one.
  const lod = Math.min(level, CREW_SUIT.lods.length - 1);
  let s = cache[lod];
  if (s) return s;
  const u8 = CREW_SUIT.lods[lod];
  const dv = dataView(u8);
  const n = dv.getUint32(0, true);
  const nt = dv.getUint32(4, true);
  const vertexBytes = dv.getUint32(8, true);
  const lo = [12, 16, 20].map((o) => dv.getFloat32(o, true));
  const size = [24, 28, 32].map((o) => dv.getFloat32(o, true));
  const vertex = new Uint8Array(n * STRIDE);
  MeshoptDecoder.decodeVertexBuffer(
    vertex,
    n,
    STRIDE,
    u8.subarray(36, 36 + vertexBytes),
  );
  const indexBytes = new Uint8Array(nt * 6);
  MeshoptDecoder.decodeIndexBuffer(
    indexBytes,
    nt * 3,
    2,
    u8.subarray(36 + vertexBytes),
  );
  const v = new DataView(vertex.buffer);
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const w = new Float32Array(n * BONES);
  const arm = new Float32Array(n);
  const leg = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const at = k * STRIDE;
    for (let c = 0; c < 3; c++) {
      pos[k * 3 + c] =
        lo[c] + (size[c] * v.getUint16(at + c * 2, true)) / 65535;
      nor[k * 3 + c] = v.getInt8(at + 12 + c) / 127;
    }
    uv[k * 2] = v.getUint16(at + 8, true) / 65535;
    uv[k * 2 + 1] = v.getUint16(at + 10, true) / 65535;
    for (let c = 0; c < 4; c++)
      w[k * BONES + v.getUint8(at + 16 + c)] += v.getUint8(at + 20 + c) / 255;
    for (const b of ARM) arm[k] += w[k * BONES + b];
    for (const b of LEG) leg[k] += w[k * BONES + b];
  }
  s = {
    n,
    a: { pos, nor, uv, w, arm, leg },
    idx: Array.from(new Uint16Array(indexBytes.buffer)),
  };
  cache[lod] = s;
  return s;
}
