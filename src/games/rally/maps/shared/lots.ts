import type { BuildingDef, BuildingLot } from './types';

/** A sunlit roof in the aerial photo, brought down to the colour of the material. */
function albedo(hex: string): string {
  const n = parseInt(hex, 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) =>
    Math.round(v * 0.84)
      .toString(16)
      .padStart(2, '0'),
  );
  return `#${c.join('')}`;
}

/**
 * The city's tax lot record, roof colour, 3-D shape and measured roof laid over the baked buildings
 * (lots.json / shapes3d.json / roofs.json of `scripts/realmap/nyc_buildings.py`). A roof measured on the lidar wins
 * over the 3-D shape, which is a flat block here.
 */
export function withLots(
  buildings: BuildingDef[],
  lots: { fields: string[]; rows: (number | string | null)[][] },
  shapes: { shapes: Record<string, NonNullable<BuildingLot['shape']>> },
  roofs: {
    flat: number[];
    pitched: Record<
      string,
      {
        eave: number;
        walls: number[][];
        roofs: number[][];
        dormers?: number[][][];
      }
    >;
  },
): BuildingDef[] {
  const col = (name: string) => lots.fields.indexOf(name);
  const [id, cls, year, floors, prox, front, h, roof, dist] = [
    'id',
    'cls',
    'year',
    'floors',
    'prox',
    'front',
    'h',
    'roof',
    'dist',
  ].map(col);
  const byId = new Map(lots.rows.map((r) => [r[id] as number, r]));
  const flat = new Set(roofs.flat);
  return buildings.map((b) => {
    const r = byId.get(b.id);
    if (!r) return b;
    const deg = r[front] as number | null;
    const top = r[h] as number;
    const pitched = roofs.pitched[String(b.id)];
    const out: BuildingDef = {
      ...b,
      lot: {
        cls: r[cls] as string,
        year: r[year] as number,
        prox: r[prox] as number,
        front: deg == null ? undefined : (deg * Math.PI) / 180,
        dist: r[dist] as number,
        shape: pitched
          ? {
              walls: pitched.walls,
              roofs: pitched.roofs,
              dormers: pitched.dormers,
              pitched: true,
            }
          : shapes.shapes[String(b.id)],
      },
    };
    const n = Math.round(r[floors] as number);
    if (n > 0) out.floors = n;
    // The city's roof height (ridge or parapet); pitched roofs keep their eaves below it.
    if (flat.has(b.id)) out.roof = 'flat';
    if (top > 2.4) out.h = out.roof === 'gable' ? top * 0.74 : top;
    if (pitched) {
      out.roof = 'gable';
      out.h = pitched.eave / 10;
    }
    if (r[roof]) out.roofColor = albedo(r[roof] as string);
    return out;
  });
}
