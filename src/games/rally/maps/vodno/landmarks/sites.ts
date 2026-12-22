import { toLocal, toWorld, type Site } from '../../ajvatovci/hilltop/site';
import type { FlatArea } from '../../shared/types';

export { toLocal, toWorld } from '../../ajvatovci/hilltop/site';
export type { Site } from '../../ajvatovci/hilltop/site';

/**
 * Where the Vodno landmarks stand (world metres, +X east, +Z south, origin 41.97219 N, 21.40287 E). Positions and
 * outlines are the OpenStreetMap ways / nodes reprojected with the baker's projection (`scripts/realmap/bake.py`
 * `Proj`); the OSM ids are in the map's DETAILS.md "Landmarks". A `Site` is a structure's local frame (see the Ajvatovci
 * hilltop `site.ts`): local +x runs along `yaw` (rad, from +X towards +Z), +z is 90 degrees clockwise from it.
 * Pure data (runs in node).
 */
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** Church of the Nativity of the Theotokos (Middle Vodno monastery), OSM way 689815741: three-lobed (triconch) plan. */
export const SREDNO_CHURCH: Site = { x: 464.27, z: -528.81, yaw: rad(-16.5) };

/**
 * The car parks (modelled in car-parks.ts, levelled in ../lots.ts). Sredno Vodno lot: local x runs from the road (where it
 * opens onto the stage road) up the slope; centre lines in local metres; half widths in m.
 */
export const SREDNO_LOT: Site = {
  x: 511.5,
  z: -359,
  yaw: Math.atan2(-48, -83),
};
/**
 * The two Sredno Vodno car parks as the owner drew them on a top view: straight bands along the lot's axis (local x up the
 * slope, z to the right / north-east), their long sides parallel, their west ends on ONE straight line (`LOT_WEST_X`), their
 * east ends following the stage road (car-parks.ts clamps every row to it, so the centre lines only have to reach it).
 * The top lot lies between z `TOP_Z`, the lower one between `LOW_Z` (the 10 m of land between them stays).
 */
export const LOT_WEST_X = 60.2;
const TOP_Z: [number, number] = [-21.4, 13.5];
const LOW_Z: [number, number] = [-54.8, -31.8];
const band = (x0: number, [z0, z1]: [number, number]) => ({
  centre: [
    [x0, (z0 + z1) / 2],
    [LOT_WEST_X, (z0 + z1) / 2],
  ] as [number, number][],
  hw: (z1 - z0) / 2,
});
const TOP = band(-62, TOP_Z);
const LOW = band(-16, LOW_Z);
export const SREDNO_LOT_CENTRE = TOP.centre;
export const SREDNO_LOT_WIDTHS = [TOP.hw, TOP.hw];
/** The half width (the scatter's clearance area, the lamps). */
export const SREDNO_LOT_HW = TOP.hw;
/** The lower lot (OSM draws it as a service road ring off the stage road, the bus turnaround): the same frame, 10 m south of the top one. */
export const SREDNO_BUS_LOT: Site = SREDNO_LOT;
export const SREDNO_BUS_CENTRE = LOW.centre;
export const SREDNO_BUS_WIDTHS = [LOW.hw, LOW.hw];
/** Local z of the top lot's two long sides and of the lower lot's (south, north): the scatter areas, tests. */
export const SREDNO_BANDS = { top: TOP_Z, low: LOW_Z };
/** Vidikovec viewpoint lot beside the hairpin: a terrace along the road, on its outer (north) side. */
/** The gravel pull-off at ~2 300 m (left going up; the `gazebo_pulloff` pad in ../lots.ts and its gazebo landmark): its outline. */
export const PULLOFF_GRAVEL: [number, number][] = [
  // (traced by eye from the aerial: the open ground by the road, round the wooded island in its middle and the clump of
  // trees in front of the gazebo, a strip by the road between them and the road, and a narrow track north behind a grass strip by the road: the bus
  // drive video at 12:30-12:36)
  [1942.4, -225.2],
  [1940.3, -225.6],
  [1939.2, -229],
  [1938.4, -234],
  [1936, -237.6],
  [1930.5, -238.4],
  [1928.4, -236.4],
  [1924.5, -236.2],
  [1919, -235.6],
  [1915.5, -237],
  [1916, -239.6],
  [1920.6, -239.8],
  [1923, -238.8],
  [1926.8, -239.2],
  [1929.6, -242],
  [1929.6, -246],
  [1927.4, -249],
  [1923.5, -249.6],
  [1921.2, -250.4],
  [1920.4, -254],
  [1923.6, -258.6],
  [1928.4, -262.2],
  [1931.8, -266],
  [1932, -273.5],
  [1932.6, -282.5],
  [1935.4, -282.5],
  [1935.2, -273],
  [1935.4, -265.6],
  [1936.4, -263.1],
  // (the road side: 0.35 m off the asphalt's edge, following its curve)
  [1936.3, -260.5],
  [1936.5, -258.0],
  [1936.7, -255.4],
  [1937.0, -252.9],
  [1937.4, -250.4],
  [1937.8, -247.9],
  [1938.3, -245.4],
  [1938.8, -242.9],
  [1939.4, -240.4],
  [1940.0, -238.0],
  [1940.7, -235.5],
  [1941.4, -233.1],
  [1942.2, -230.7],
  [1943.1, -228.3],
  [1943.7, -225.8],
];
/** How many of PULLOFF_GRAVEL's last points (with its first) run along the road's edge. */
export const PULLOFF_FRONTAGE_FROM = PULLOFF_GRAVEL.length - 16;
/**
 * The grass under the pull-off's trees (`MapDef.terrain.lawns`, rough): the wooded island, the clump by the gazebo, the row
 * of trees past the north end and the strip between the north track and the road.
 */
export const PULLOFF_LAWNS: [number, number][][] = [
  [
    [1928.6, -262.6],
    [1931.4, -265.8],
    [1931.6, -273.5],
    [1932.2, -284],
    [1927, -285],
    [1926, -272],
    [1925.6, -264],
  ],
  [
    [1935.8, -265.4],
    [1937.2, -265.4],
    [1937.8, -283],
    [1935.8, -283],
    [1935.6, -273],
  ],
  [
    [1921.4, -240.4],
    [1926.4, -239.8],
    [1929, -242.4],
    [1929, -245.8],
    [1927, -248.6],
    [1922.4, -249.6],
    [1920.4, -246],
  ],
  [
    [1928.6, -237.4],
    [1935.6, -237],
    [1937.8, -233.5],
    [1938.6, -228.5],
    [1939.5, -225.8],
    [1935, -225.4],
    [1929.5, -227.8],
    [1926.5, -231.5],
  ],
];

export const VIDIKOVEC_LOT: Site = { x: 1565, z: -586, yaw: 0 };
export const VIDIKOVEC_LOT_CENTRE: [number, number][] = [
  [1621, -581],
  [1608.2, -591.8],
  [1592.6, -595.9],
  [1569.3, -596.3],
  [1549.8, -591.7],
  [1530.6, -585.2],
  [1507, -573.9],
].map(([x, z]) => [x - 1565, z + 586]);
export const VIDIKOVEC_LOT_HW = 7.8;

/** The flagpole of the Sredno Vodno car park: on the lawn behind the kerb near the entrance. */
export const LOT_FLAGPOLE: Site = (() => {
  const [x, z] = toWorld(SREDNO_LOT, -14, TOP_Z[1] + 2.2);
  return { x, z, yaw: 0 };
})();

/**
 * The restaurant beside the Sredno Vodno church (restaurant.ts): its site is the centre of OSM building 3974 (a 72 x 41 m grey
 * box of seven notches that it replaces), turned to the box's long side (0.433 rad); local +z, the front, faces the plaza.
 */
export const RESTAURANT: Site = { x: 502.9, z: -485.9, yaw: 0.433 };
/** The levelled ground under its hall and plaza: a flat circle at local (x, z) of the site. */
export const RESTAURANT_PAD = { x: 6, z: 18, radius: 22, blend: 10 };

/** The Millennium Cross platform, OSM way 618009929: a round platform of 24 m on twelve columns. */
export const PLATFORM: Site = { x: -700.6, z: 796.4, yaw: 0 };
export const PLATFORM_RADIUS = 12;

/** Dare Dzambaz mountain lodge, OSM way 229939243: a round tower house and a fan-shaped hall to the south. */
export const LODGE: Site = { x: -650.73, z: 750.38, yaw: 0 };
/** Its outline (local metres from the site, as OSM draws it): circle part north, fan south. */
export const LODGE_OUTLINE: [number, number][] = [
  [4.8, -7.1],
  [3.7, -7.8],
  [2.5, -8.4],
  [1.0, -8.6],
  [-0.4, -8.5],
  [-1.8, -8.1],
  [-3.0, -7.4],
  [-4.1, -6.3],
  [-4.9, -5.0],
  [-5.3, -3.8],
  [-5.4, -2.4],
  [-5.2, -1.0],
  [-4.7, 0.4],
  [-11.1, 2.3],
  [-9.8, 4.8],
  [-8.3, 6.6],
  [-6.1, 8.2],
  [-3.7, 9.3],
  [-1.5, 9.9],
  [0.8, 10.1],
  [3.0, 9.9],
  [4.9, 9.4],
  [5.8, 9.0],
  [6.7, 8.7],
  [3.6, 2.2],
  [6.0, 0.8],
  [6.7, -0.8],
  [6.9, -2.4],
  [6.8, -3.6],
  [6.5, -4.7],
  [5.8, -6.0],
];

/**
 * The cable car stations: the building (x along the rope line, +x up the line) ends at the rope's end point (the OSM
 * station node), so the ropes run into its end wall. Upper: OSM way 229939244 (23.4 m long, 6 m wide) at the summit.
 */
export const LINE_YAW = Math.atan2(741 - -455, -684 - 380);
export const STATION_LENGTH = 23.4;
export const STATION_WIDTH = 6.4;
/**
 * The lower station stands on OSM's 24 x 6.5 m building (baked building 3951, a "house" on the rope line's axis, 17 m
 * up-line of the OSM node (380, -455) that only carried a placeholder box); the owner had that building replaced by the
 * station. Its rope end (the node) follows it: the up-line end wall is 1 m past the node.
 */
export const LOWER_STATION: Site = { x: 376.2, z: -449.2, yaw: LINE_YAW };
export const LOWER_NODE = {
  x: LOWER_STATION.x + Math.cos(LINE_YAW) * (STATION_LENGTH / 2 - 1),
  z: LOWER_STATION.z + Math.sin(LINE_YAW) * (STATION_LENGTH / 2 - 1),
};
/** Rope end of the upper station (OSM node 1830721339). */
export const UPPER_NODE = { x: -683.9, z: 740.7 };
export const UPPER_STATION: Site = {
  x: -680.87,
  z: 737.21,
  yaw: LINE_YAW,
};

/** St. Panteleimon, Gorno Nerezi (1164), OSM way 1330278523: the five-domed church, axis a little north of east. */
export const NEREZI_CHURCH: Site = { x: -2356.1, z: -524.6, yaw: rad(8) };

/** Observation tower on Abedishte (OSM node 4299022626) and Markovi Kuli, the Byzantine fort ruins (node 3951819342). */
export const LOOKOUT: Site = { x: -1731.8, z: 919.2, yaw: rad(20) };
export const RUINS: Site = { x: 2365.5, z: 440.5, yaw: rad(-25) };

/** A landmark's protected ground (scatter stays off it): a local rectangle (x0, x1, z0, z1), a circle of `r` m or a local polygon. */
export interface Area {
  site: Site;
  rect?: readonly [number, number, number, number];
  r?: number;
  poly?: readonly (readonly [number, number])[];
}

/** (x, z) inside the polygon (even-odd ray cast). */
export function inPolygon(
  poly: readonly (readonly [number, number])[],
  x: number,
  z: number,
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
      inside = !inside;
  }
  return inside;
}

/** (x, z) within `margin` of the polygon's edge. */
function nearEdge(
  poly: readonly (readonly [number, number])[],
  x: number,
  z: number,
  margin: number,
): boolean {
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j];
    const ex = poly[i][0] - ax;
    const ez = poly[i][1] - az;
    const u = Math.max(
      0,
      Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)),
    );
    if (Math.hypot(x - ax - ex * u, z - az - ez * u) < margin) return true;
  }
  return false;
}

type Box = [number, number, number, number];
const boxes = new WeakMap<Area, Box>();

/**
 * An area's world box (min x, max x, min z, max z), not a reach from its site: a polygon may lie far from it (the
 * hairpin's are in world metres, site 0, 0). Scatter asks for every blade of grass, so the reject must be tight.
 */
function areaBox(area: Area): Box {
  let box = boxes.get(area);
  if (box) return box;
  const { site, rect, r, poly } = area;
  if (r !== undefined) box = [site.x - r, site.x + r, site.z - r, site.z + r];
  else {
    const pts = (
      poly ?? [
        [rect![0], rect![2]],
        [rect![0], rect![3]],
        [rect![1], rect![2]],
        [rect![1], rect![3]],
      ]
    ).map(([x, z]) => toWorld(site, x, z));
    const xs = pts.map((p) => p[0]);
    const zs = pts.map((p) => p[1]);
    box = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  }
  boxes.set(area, box);
  return box;
}

/** True when (x, z), grown by `margin`, lies inside one of the areas. */
export function onAreas(
  areas: readonly Area[],
  x: number,
  z: number,
  margin: number,
): boolean {
  return areas.some((area) => {
    const { site, rect, r, poly } = area;
    // (a rectangle grown by `margin` reaches further out at its turned corners)
    const box = areaBox(area);
    const m = margin * Math.SQRT2;
    if (x < box[0] - m || x > box[1] + m) return false;
    if (z < box[2] - m || z > box[3] + m) return false;
    const [lx, lz] = toLocal(site, x, z);
    if (r !== undefined) return Math.hypot(lx, lz) < r + margin;
    if (poly) return inPolygon(poly, lx, lz) || nearEdge(poly, lx, lz, margin);
    return (
      lx > rect![0] - margin &&
      lx < rect![1] + margin &&
      lz > rect![2] - margin &&
      lz < rect![3] + margin
    );
  });
}

/** The world box (min x, max x, min z, max z) round every area: a cheap reject before `onAreas`. */
export function areasBox(areas: readonly Area[]): Box {
  const box: Box = [Infinity, -Infinity, Infinity, -Infinity];
  for (const area of areas) {
    // (2 m more: a margin's turned corners, `onAreas`)
    const b = areaBox(area);
    box[0] = Math.min(box[0], b[0] - 2);
    box[1] = Math.max(box[1], b[1] + 2);
    box[2] = Math.min(box[2], b[2] - 2);
    box[3] = Math.max(box[3], b[3] + 2);
  }
  return box;
}

export const SREDNO_AREAS: Area[] = [
  { site: SREDNO_CHURCH, rect: [-13.2, 5.8, -6.9, 6.9] },
  { site: LOWER_STATION, rect: [-12.7, 12.7, -4.5, 4.5] },
];
export const SUMMIT_AREAS: Area[] = [
  { site: PLATFORM, r: PLATFORM_RADIUS + 1 },
  { site: LODGE, r: 13 },
  { site: UPPER_STATION, rect: [-12.7, 8, -4.2, 4.2] },
];
export const NEREZI_AREAS: Area[] = [
  { site: NEREZI_CHURCH, rect: [-9, 9.5, -6, 6] },
];
export const OUTPOST_AREAS: Area[] = [
  { site: LOOKOUT, r: 6 },
  { site: RUINS, r: 14 },
];

/**
 * Levelled ground (MapDef.terrain.flatAreas): the ~30 m elevation model gives these hillsides slopes the real structures
 * do not stand on (terraces, a platform, a church lawn). Named: `?spawn=<name>`; no map viewer labels.
 */
export const VODNO_FLATS: FlatArea[] = [
  {
    name: 'sredno_church',
    x: SREDNO_CHURCH.x,
    z: SREDNO_CHURCH.z,
    radius: 15.5,
    blend: 9,
    label: false,
  },
  {
    name: 'cable_lower',
    x: LOWER_STATION.x,
    z: LOWER_STATION.z,
    radius: 12.5,
    blend: 9,
    label: false,
  },
  {
    name: 'cross',
    x: PLATFORM.x,
    z: PLATFORM.z,
    radius: 17.5,
    blend: 10,
    label: false,
  },
  {
    name: 'lodge',
    x: LODGE.x,
    z: LODGE.z,
    radius: 12,
    blend: 8,
    label: false,
  },
  {
    name: 'cable_upper',
    x: UPPER_STATION.x,
    z: UPPER_STATION.z,
    radius: 12.5,
    blend: 9,
    label: false,
  },
  {
    name: 'nerezi',
    x: NEREZI_CHURCH.x,
    z: NEREZI_CHURCH.z,
    radius: 10,
    blend: 9,
    label: false,
  },
  {
    name: 'lookout',
    x: LOOKOUT.x,
    z: LOOKOUT.z,
    radius: 4.5,
    blend: 5,
    label: false,
  },
  {
    name: 'restaurant',
    x: toWorld(RESTAURANT, RESTAURANT_PAD.x, RESTAURANT_PAD.z)[0],
    z: toWorld(RESTAURANT, RESTAURANT_PAD.x, RESTAURANT_PAD.z)[1],
    radius: RESTAURANT_PAD.radius,
    blend: RESTAURANT_PAD.blend,
    label: false,
  },
  {
    name: 'markovi_kuli',
    x: RUINS.x,
    z: RUINS.z,
    radius: 14,
    blend: 9,
    label: false,
  },
];

/** The roadside gazebo near 1000 m (octagonal, `apothem` m to a side) and its levelled ground (`roadside_gazebo` pad in ../lots.ts). */
export const ROADSIDE_GAZEBO: Site = { x: 2106, z: -428.6, yaw: 0.346 };
export const ROADSIDE_GAZEBO_APOTHEM = 3.4;

/** A site's ground in its own frame, for a `Local` standing there: height at local (x, z) less the height at its origin. */
export const groundIn =
  (site: Site, ground: (x: number, z: number) => number) =>
  (x: number, z: number): number => {
    const [wx, wz] = toWorld(site, x, z);
    return ground(wx, wz) - ground(site.x, site.z);
  };

/** The gravel pull-off's gazebo (at the end of the path, by the clump of trees: the aerial's dark square roof and the owner's photos). */
export const PULLOFF_GAZEBO: Site = { x: 1927, z: -234, yaw: -1.912 };
export const PULLOFF_GAZEBO_APOTHEM = 1.9;
