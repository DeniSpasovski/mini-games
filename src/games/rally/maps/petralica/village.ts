import type { BuildingDef } from '../shared/types';
import data from './village.json';

/**
 * The houses of Ginovci, Petralica and the hamlets around the stage (village.json: placed by eye from aerial photos).
 * They replace the baked houses that no data set has: the ones generated on built-up land (WorldCover also marks
 * earthworks and farm yards as built-up) and the rough hand-placed ones.
 */

/** First id of the hand-placed houses (baked ids stay below). */
export const VILLAGE_ID = 900000;

/** Generated houses are kept only this far from the stage road, where nothing was placed by hand (m). */
const KEEP_FAR = 900;

/** The valley villages (south of this line) are rendered and brick houses; old stone ones are up in the hills. */
const VALLEY_Z = 2000;

/** The photos show the roof: the walls stand this much inside it, all round (m, both ends together). */
const EAVES = 0.7;
/** A small house or an outbuilding has one floor (m2). */
const SMALL = 85;

/** Halls wider than this are drawn as sheds with a shallow gable roof in their real colour (m2). */
const HALL_AREA = 150;
const ROOF_COLOR: Record<string, string> = {
  g: '#97968f',
  w: '#d9dad6',
  b: '#46718c',
};

type Row = [number, number, number, number, number, number, string, number];

/** The walls of the houses at the street's edge as they are (by row). */
const WALLS: Record<number, BuildingDef['walls']> = {
  144: 3,
  146: 0,
  129: 0,
  148: 0,
  239: 3,
  240: 3,
  241: 2,
  242: 0,
  243: 0,
  245: 0,
  281: 0,
  285: 0,
  246: 0,
  284: 0,
  287: 0,
};

/** Bungalows, though their plan is as big as a house's (by row). */
const LOW = new Set([240, 281]);
/** Houses of two floors, though their roofs look grey from above (by row). */
const TILED = new Set([129]);

function placed(row: Row, i: number): BuildingDef {
  const [x, z, rw, rd, angle, storeys, roof, along] = row;
  const w = rw - EAVES;
  const d = rd - EAVES;
  const floors = w * d < SMALL || LOW.has(i) ? 1 : TILED.has(i) ? 2 : storeys;
  const b: BuildingDef = {
    id: VILLAGE_ID + i,
    x,
    z,
    w,
    d,
    angle,
    h: floors >= 2 ? 5.8 : 3.1,
    floors,
    type: 'house',
    source: 'manual',
    along,
  };
  if (WALLS[i] !== undefined) b.walls = WALLS[i];
  const color = TILED.has(i) ? undefined : ROOF_COLOR[roof];
  if (!color) {
    if (z > VALLEY_Z) b.stone = false;
    return b;
  }
  b.type = 'flat';
  if (w * d < HALL_AREA) return { ...b, h: floors >= 2 ? 6.4 : 3.4 };
  return {
    ...b,
    h: floors >= 2 ? 7 : 4,
    floors: 1,
    kind: 'industrial',
    roof: 'gable',
    roofColor: color,
  };
}

/** Is a baked building still wanted: a mapped one, the one at the finish, or a generated one far from all of this. */
function keep(b: BuildingDef, route: [number, number][]): boolean {
  if (b.source === 'manual') return b.z < -3000;
  if (b.source !== 'wc') return true;
  // South of the river and far east: hill villages too far off to place house by house.
  if (b.z < 4150 && b.x < 1500) return false;
  return route.every(([x, z]) => Math.hypot(b.x - x, b.z - z) > KEEP_FAR);
}

/** The gardens and meadows in and around the plots: watered, green through the summer (`terrain.lawns`). */
export const villageLawns = (data.lawns as number[][]).map((pts) => ({
  pts,
  wet: 0.55,
}));

/** What a house's roof looks like from above (by row): `r` clay, `d` dark clay, else a colour of `ROOF_COLOR`. */
export const villageRoof = (i: number): string => (data.rows as Row[])[i][6];
/** Rows of the two hamlets that are built house by house (hamlets/). */
const REBUILT = new Set([
  63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 85,
]);

/** The house of one row. */
export const villageRow = (i: number): BuildingDef =>
  placed((data.rows as Row[])[i], i);

/** The houses placed by hand. */
export const villageHouses = (data.rows as Row[])
  .map(placed)
  .filter((_, i) => !REBUILT.has(i));

export function villageBuildings(
  baked: BuildingDef[],
  route: [number, number][],
): BuildingDef[] {
  const stage = route.filter((_, i) => i % 40 === 0);
  return [...baked.filter((b) => keep(b, stage)), ...villageHouses];
}
