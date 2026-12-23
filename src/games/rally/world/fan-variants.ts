import {
  CREW_LONG,
  SPECTATOR_BARE_ARMS,
  SPECTATOR_CAST,
  SPECTATOR_FLAG_FROM,
  SPECTATOR_SEATED_COUNT,
  SPECTATOR_SEATED_FROM,
  SPECTATOR_VARIANTS,
  SPECTATOR_WINTER,
} from '../assets/catalog';
import type { Country } from '../maps/shared/types';
import type { ScatterInstance } from './scatter';

/** Share of the standing fans that wave their country's hand flag. */
export const FLAG_SHARE = 0.4;

/** Index of the first hand-flag variant of a country (6 outfits each: North Macedonia, the USA, Germany). */
const FLAG_BASE: Record<Country, number> = {
  mk: SPECTATOR_FLAG_FROM,
  us: SPECTATOR_FLAG_FROM + 6,
  de: SPECTATOR_FLAG_FROM + 12,
};

/** The hand-flag spectator variant for `country`, picked by `r` in [0, 1). */
export const flagVariant = (country: Country, r: number): number =>
  FLAG_BASE[country] + Math.min(5, Math.floor(r * 6));

/**
 * A spectator variant for a map in `country`, from ONE random number `r` in [0, 1) (so callers keep their random
 * sequence): a share of the standing fans wave the country's flag - never another country's, whatever the variant
 * count says. `standing` = no sitting / squatting ones.
 */
export function fanVariant(
  r: number,
  country: Country | undefined,
  standing = false,
): number {
  const n = standing
    ? SPECTATOR_VARIANTS
    : SPECTATOR_SEATED_FROM + SPECTATOR_SEATED_COUNT;
  if (country && r < FLAG_SHARE) return flagVariant(country, r / FLAG_SHARE);
  const rest = country ? (r - FLAG_SHARE) / (1 - FLAG_SHARE) : r;
  return Math.min(n - 1, Math.floor(rest * n));
}

/** Low fans, in two halves of the seated range: sitting (6 legs out, 6 knees up), then the squat. */
const SIT_COUNT = 12;
/** A fan sits only where the ground drops this much towards what they watch (rad), and not too steeply or askew. */
const SIT_PITCH = [0.16, 0.6] as const;
const SIT_ROLL = 0.3;

/**
 * A low spectator takes the pose its ground allows: seated on a slope that falls away in front, leaning with it, and
 * squatting anywhere else. Anything else is left alone. Same person either way where the two ranges allow.
 */
export function settleLowFan(
  inst: ScatterInstance,
  height: (x: number, z: number) => number,
): void {
  const n = inst.variant - SPECTATOR_SEATED_FROM;
  if (inst.asset !== 'spectator' || n < 0 || n >= SPECTATOR_SEATED_COUNT)
    return;
  const fx = Math.sin(inst.rotY);
  const fz = Math.cos(inst.rotY);
  const at = (ahead: number, side: number): number =>
    height(inst.x + fx * ahead + fz * side, inst.z + fz * ahead - fx * side);
  const pitch = Math.atan2(at(-0.4, 0) - at(0.8, 0), 1.2);
  const roll = Math.atan2(at(0, 0.4) - at(0, -0.4), 0.8);
  // Not on a deck or a sidewalk above the land: that is flat.
  const sits =
    Math.abs(inst.y - at(0, 0)) < 0.15 &&
    pitch >= SIT_PITCH[0] &&
    pitch <= SIT_PITCH[1] &&
    Math.abs(roll) <= SIT_ROLL;
  inst.variant =
    SPECTATOR_SEATED_FROM +
    (sits
      ? n % SIT_COUNT
      : SIT_COUNT + (n % (SPECTATOR_SEATED_COUNT - SIT_COUNT)));
  inst.tiltX = sits ? pitch : 0;
  inst.tiltZ = sits ? roll : 0;
}

/** Below these air temperatures (deg C): no short sleeves, shorts or bare legs; and everyone in a jacket. */
export const SLEEVES_BELOW = 18;
export const JACKETS_BELOW = 8;

/** Visitor personas with bare arms (people.ts `VISITORS`), and the children (covered, they stay as they are). */
const BARE_PERSONAS = [7, 11];
const CHILD_PERSONAS = [2, 10];
/** The spectator standing as a visitor's pose does (walk, drink, phone, stand): stand, pockets, filming, stand. */
const VISITOR_AS_FAN = [0, 3, 7, 0];

const bare = (v: number): boolean =>
  SPECTATOR_BARE_ARMS.includes(v % SPECTATOR_CAST);

/** The variants that pose alike round `v`, in the order to try them. */
function alike(v: number): number[] {
  // Standing: every eighth one. Sitting, squatting and each country's flag wavers: their own block.
  if (v < SPECTATOR_SEATED_FROM) return [v + 8, v + 16].map((n) => n % 24);
  const [from, size] =
    v >= SPECTATOR_FLAG_FROM
      ? [v - ((v - SPECTATOR_FLAG_FROM) % 6), 6]
      : v < SPECTATOR_SEATED_FROM + SIT_COUNT
        ? [v - ((v - SPECTATOR_SEATED_FROM) % 6), 6]
        : [SPECTATOR_SEATED_FROM + SIT_COUNT, 6];
  return Array.from(
    { length: size - 1 },
    (_, i) => from + ((v - from + i + 1) % size),
  );
}

/**
 * Dresses a person for the air temperature (deg C) where they are: covered arms and legs below `SLEEVES_BELOW`, jackets
 * below `JACKETS_BELOW`. After `settleLowFan`; the pose stays.
 */
export function dressForAir(inst: ScatterInstance, air: number): void {
  if (air >= SLEEVES_BELOW) return;
  if (inst.asset === 'crew') {
    const warmth = air < JACKETS_BELOW ? 2 : 1;
    inst.variant = (inst.variant % CREW_LONG) + warmth * CREW_LONG;
    return;
  }
  if (inst.asset === 'visitor') {
    // The fans' clothes are the better ones: a visitor who would be bare or cold turns out as one.
    const persona = Math.floor(inst.variant / 4) % 12;
    const change =
      BARE_PERSONAS.includes(persona) ||
      (air < JACKETS_BELOW && !CHILD_PERSONAS.includes(persona));
    if (!change) return;
    inst.asset = 'spectator';
    inst.variant = VISITOR_AS_FAN[inst.variant % 4] + 8 * (persona % 3);
  }
  if (inst.asset !== 'spectator' || inst.variant >= SPECTATOR_WINTER) return;
  if (air < JACKETS_BELOW) inst.variant += SPECTATOR_WINTER;
  else if (bare(inst.variant))
    inst.variant = alike(inst.variant).find((n) => !bare(n)) ?? inst.variant;
}
