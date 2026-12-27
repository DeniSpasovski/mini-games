import type { NetworkDef } from './types';

/**
 * Road profiles: the network's build rules that come as a set (`NetworkDef` switches), named by the kind of map, so a
 * new map picks one instead of turning the switches on one by one (`withProfile`). A map overrides a field only where
 * it must, with a one-line reason beside it.
 */
export type RoadRules = Pick<
  NetworkDef,
  | 'spotTrust'
  | 'stageRibbon'
  | 'stageOnNetwork'
  | 'carvedLand'
  | 'sideMouths'
  | 'throughJunctions'
  | 'wornJunctions'
  | 'levelCorners'
  | 'streetAhead'
  | 'stageKept'
  | 'pathsKept'
  | 'exactJunctions'
  | 'islands'
  | 'goreHatch'
>;

export const ROAD_PROFILES = {
  /**
   * The template's roads throughout (Glasbach, Rattler): the stage way is paved and lined like every other way from its
   * template, junctions are pads, the land is the network's own daylight.
   */
  network: {},
  /** `network` on a city parkway with ramps (Jackie): the ramps' gores hatched in white; through junctions, worn by
   * turning cars; sidewalk corners level with their streets' sidewalks. */
  city: {
    goreHatch: true,
    throughJunctions: true,
    wornJunctions: true,
    levelCorners: true,
    streetAhead: true,
  },
  /**
   * A stage on a checked line (Vodno): the map's own stage ribbon (tarmac, lines and patches it already checked against
   * the references) drawn from the network's stage way with its lines as paint on the curve; the land carved by the
   * stage's own cut and fill rules; side ways meet the stage road in v1-style mouths; through junctions, their paving
   * exactly on its arms, worn by turning cars; islands from the lanes; survey spots trusted to the depth of the v1
   * road's cuts.
   */
  checkedLine: {
    spotTrust: 9,
    stageRibbon: true,
    stageOnNetwork: true,
    carvedLand: true,
    sideMouths: true,
    throughJunctions: true,
    wornJunctions: true,
    exactJunctions: true,
    islands: true,
  },
  /**
   * A released v1 map moved onto the network (Ajvatovci): its stage road and far roads stay as they were, the network
   * draws the side roads and junctions round the stage.
   */
  overV1: {
    stageRibbon: true,
    stageKept: true,
    pathsKept: true,
    carvedLand: true,
    sideMouths: true,
    wornJunctions: true,
    islands: true,
  },
} satisfies Record<string, RoadRules>;

export type RoadProfileId = keyof typeof ROAD_PROFILES;

/** A map's network on a profile: the profile's rules, then the map's own fields (an override wins). */
export function withProfile(
  profile: RoadProfileId,
  def: Omit<NetworkDef, 'profile'>,
): NetworkDef {
  return { ...ROAD_PROFILES[profile], ...def, profile };
}
