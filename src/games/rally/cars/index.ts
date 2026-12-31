import { CARS_LIST, released } from '../release';
import { abarth500 } from './abarth-500/abarth-500';
import { audiQuatroGto } from './audi-quatro-gto/audi-quatro-gto';
import { audiRs6 } from './audi-rs6/audi-rs6';
import { bimmerGt2 } from './bimmer-gt2/bimmer-gt2';
import { bimmerM3 } from './bimmer-m3/bimmer-m3';
import { citroenC4 } from './citroen-c4/citroen-c4';
import { citroenSaxo } from './citroen-saxo/citroen-saxo';
import { fiesta } from './fiesta/fiesta';
import { fordGt3 } from './ford-gt3/ford-gt3';
import { merc190 } from './merc-190/merc-190';
import { lancerEvo6 } from './lancer-evo-6/lancer-evo-6';
import { peugeot206 } from './peugeot-206/peugeot-206';
import { normaM20Fc } from './norma-m20-fc/norma-m20-fc';
import { pezetka } from './pezetka/pezetka';
import { porsche911930 } from './porsche-911-930/porsche-911-930';
import { renaultClio } from './renault-clio/renault-clio';
import type { CarDef } from './shared/types';
import { rimacNevera } from './rimac-nevera/rimac-nevera';
import { skodaRally } from './skoda-rally/skoda-rally';
import { subie22b } from './subie-22b/subie-22b';
import { subieWrxSti } from './subie-wrx-sti/subie-wrx-sti';
import { zastava101 } from './zastava-101/zastava-101';
import { yugoRally } from './yugo-rally/yugo-rally';
import { zastavaRally } from './zastava-rally/zastava-rally';

/** Car registry in menu order (AWD, FWD, RWD; each by name), test-only cars included. Add new cars here + a `hideInProd` row to CARS_LIST in release.ts (see .claude/skills/rally-content). */
export const ALL_CARS: CarDef[] = [
  citroenC4,
  fiesta,
  lancerEvo6,
  audiQuatroGto,
  audiRs6,
  rimacNevera,
  skodaRally,
  subie22b,
  subieWrxSti,
  // FWD, by name
  abarth500,
  citroenSaxo,
  peugeot206,
  renaultClio,
  zastava101,
  zastavaRally,
  yugoRally,
  // RWD, by name
  bimmerGt2,
  bimmerM3,
  fordGt3,
  merc190,
  pezetka,
  normaM20Fc,
  porsche911930,
];

/** Cars this build offers: ALL_CARS on the dev server, those without `hideInProd` in the published build (release.ts). */
export const CARS: CarDef[] = released(ALL_CARS, CARS_LIST);

/** Must be a released car (it's the fallback for hidden / unknown ids). */
export const DEFAULT_CAR = skodaRally.id;

/** An available car; hidden (test-only in the published build) or unknown ids fall back to the default. */
export function getCar(id: string): CarDef {
  return CARS.find((c) => c.id === id) ?? skodaRally;
}

/** Display name for any saved id (leaderboards can hold runs with a car this build hides). */
export function carName(id: string): string {
  return ALL_CARS.find((c) => c.id === id)?.name ?? id;
}
