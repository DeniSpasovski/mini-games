import type { Material } from 'three';
import { getMaterial } from '../engine/materials';
import { PEOPLE_CAST } from '../engine/people-cast.data';
import { bodySkinMaterial } from '../engine/people-skin-material';
import { suitMaterial } from './builders/crew-suit-paint';
import { PEOPLE_BUILDERS } from './people-builders';
import { fromWire } from './people-wire';
import type { CastFile, PersonRequest, PersonResult } from './people-worker';
import { castLookMaterial } from './shirts/spectator-shirts';
import type { BuiltAsset } from './types';
import { WorkerPool } from '../../../shared/worker-pool';

/** The material a look stands for (people.ts `withLooks`, builders/crew.ts `CrewLook`). */
export function materialOf(look: string): Material {
  if (look === 'atlas') return getMaterial('people');
  if (look === 'crew_gloss') return getMaterial('crew_gloss');
  if (look.startsWith('crew_suit|'))
    return suitMaterial(JSON.parse(look.slice('crew_suit|'.length)));
  if (look === 'flag') return getMaterial('people_flag');
  if (look.startsWith('cast|') || look.startsWith('castlow|')) {
    const [kind, i, paint] = look.split('|');
    return castLookMaterial(Number(i), kind === 'castlow', paint);
  }
  const [, model, ...tone] = look.split('|');
  return bodySkinMaterial(model as 'male' | 'female', tone.join('|'));
}

const pool = new WorkerPool<PersonResult>(
  () => {
    const worker = new Worker(new URL('./people-worker.ts', import.meta.url), {
      type: 'module',
    });
    // The page has the cast's file (9 MB) already: each worker gets a copy, none downloads it.
    const cast = PEOPLE_CAST[0].atlas.buffer as ArrayBuffer;
    worker.postMessage({ cast } satisfies CastFile);
    return worker;
  },
  undefined,
  'people',
);

/** True when `requestPerson` can build `asset` (it is a person and a worker runs). */
export function canRequestPerson(asset: string): boolean {
  return asset in PEOPLE_BUILDERS && pool.available;
}

/**
 * Builds a level in a worker (people-worker.ts): the long builds (tens of ms each) never land in a frame and the load
 * does not wait for them. `done` gets it, or null when no worker could (then build it on this thread).
 */
export function requestPerson(
  asset: string,
  seed: number,
  variant: number,
  lod: number,
  done: (a: BuiltAsset | null) => void,
  params?: unknown,
): void {
  const req: Omit<PersonRequest, 'id'> = { asset, seed, variant, lod, params };
  const sent = pool.post(req, [], (r) =>
    done(
      r?.parts
        ? {
            parts: r.parts.map((p) => ({
              geometry: fromWire(p),
              material: materialOf(p.look),
            })),
          }
        : null,
    ),
  );
  if (!sent) done(null);
}
