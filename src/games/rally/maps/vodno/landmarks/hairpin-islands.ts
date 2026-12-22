import { ShapeUtils, Vector2 } from 'three';
import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import type { World } from '../../../world/world';
import { cylinderCollider, placeAt, type Local, type V3 } from './common';
import { areasBox, inPolygon, type Area, type Site } from './sites';
import { gapAsphalt } from './gap-asphalt';

/**
 * The big hairpin's channelised junction (~2 000 m), as the owner drew it over the aerial view: the outer lane round the
 * stage road's exit leg (the network's lanes, network-patches.json) runs behind a curved island of grey concrete pavers
 * in a white kerb, pointed at both ends; at the junction with the closed side road two kerbed triangle islands, one
 * between the stage road and the link to the side road, one at the side road's mouth with a yellow-black bollard and a
 * blue keep-right sign on its tip; a keep-right sign on the paver island's end and a give-way sign on the triangle
 * island; the asphalt between them one surface, and its lane lines and hatching painted (`PAINT_LINES`). World metres.
 */

/**
 * The curved island of pavers between the stage road's apex and the lower lane (world x, z outline): the owner's
 * drawing, each long side fitted with a smooth curve to its pointed ends.
 */
export const BRICK_ISLAND: number[] = [
  2125.5, -57.5, 2126.5, -57.2, 2127.7, -56.7, 2128.9, -56.2, 2130.1, -55.7,
  2131.3, -55.1, 2132.5, -54.5, 2133.7, -54.0, 2134.9, -53.5, 2136.1, -53.1,
  2137.3, -52.7, 2138.5, -52.5, 2139.7, -52.3, 2140.9, -52.3, 2142.1, -52.3,
  2143.3, -52.4, 2144.5, -52.6, 2145.7, -52.8, 2146.9, -53.1, 2148.1, -53.4,
  2149.3, -53.8, 2150.5, -54.2, 2151.7, -54.5, 2152.9, -54.9, 2154.1, -55.1,
  2155.3, -55.3, 2156.5, -55.3, 2157.7, -55.1, 2158.6, -54.9, 2157.7, -53.9,
  2156.5, -52.8, 2155.3, -51.9, 2154.1, -51.3, 2152.9, -50.7, 2151.7, -50.4,
  2150.5, -50.1, 2149.3, -49.9, 2148.1, -49.7, 2146.9, -49.5, 2145.7, -49.4,
  2144.5, -49.4, 2143.3, -49.4, 2142.1, -49.4, 2140.9, -49.5, 2139.7, -49.6,
  2138.5, -49.8, 2137.3, -50.1, 2136.1, -50.4, 2134.9, -50.8, 2133.7, -51.3,
  2132.5, -51.9, 2131.3, -52.5, 2130.1, -53.3, 2128.9, -54.2, 2127.7, -55.2,
  2126.5, -56.4,
];
/** The kerbed triangle between the stage road and the link up to the side road (world x, z outline). */
export const SPLIT_ISLAND: number[] = [
  2154.2, -61.0, 2156.5, -67.1, 2158.9, -60.9,
];
/** The kerbed triangle island at the side road's mouth (world x, z outline): its tip with the bollard faces the outer lane. */
export const TRIANGLE: number[] = [2163.2, -45.0, 2158.9, -48.0, 2162.4, -50.4];

/**
 * The asphalt the network's ribbons leave bare round the junction (the owner's drawing: one paved surface from the stage
 * road to the lanes): the pockets round the islands, the seam between the stage road and the lane up the approach and
 * the side road's flare, each 0.5 m in under the ribbons at its rim (world x, z). The land under it is the
 * same surface (`NetworkDef.levelGaps`, map.ts; `GapSkin`).
 */
// prettier-ignore
export const ASPHALT_FILL: number[][] = [
  [2093.0, -164.2, 2092.2, -165.0, 2092.2, -170.0, 2092.5, -170.2, 2093.5, -170.2, 2093.8, -170.0, 2093.8, -168.5, 2094.2, -168.0, 2094.2, -166.0],
  [2095.5, -145.8, 2094.8, -146.5, 2095.5, -147.2, 2096.2, -146.5],
  [2096.0, -144.2, 2095.2, -145.0, 2096.0, -145.8, 2096.8, -145.0],
  [2152.8, -86.5, 2151.8, -87.5, 2151.8, -88.0, 2150.2, -89.5, 2150.2, -90.0, 2148.8, -91.5, 2148.8, -92.0, 2140.0, -100.8, 2139.5, -100.8, 2138.5, -101.8, 2138.0, -101.8, 2135.5, -103.8, 2134.0, -104.2, 2133.0, -105.2, 2132.5, -105.2, 2131.0, -106.2, 2130.5, -106.2, 2129.5, -107.2, 2129.0, -107.2, 2128.0, -108.2, 2127.5, -108.2, 2126.5, -109.2, 2126.0, -109.2, 2125.0, -110.2, 2124.5, -110.2, 2123.0, -111.8, 2122.5, -111.8, 2120.5, -113.8, 2120.0, -113.8, 2118.0, -115.8, 2117.5, -115.8, 2109.8, -123.5, 2109.8, -124.0, 2107.8, -126.0, 2107.8, -126.5, 2105.2, -129.0, 2105.2, -129.5, 2103.2, -131.5, 2103.2, -132.0, 2102.2, -133.0, 2102.2, -133.5, 2101.2, -134.5, 2101.2, -135.0, 2100.2, -136.0, 2100.2, -136.5, 2099.5, -137.2, 2098.8, -136.5, 2099.8, -135.0, 2099.8, -134.5, 2100.8, -133.5, 2100.8, -133.0, 2102.8, -130.5, 2102.8, -130.0, 2103.8, -129.0, 2103.8, -128.5, 2107.8, -124.0, 2107.8, -123.5, 2110.2, -121.0, 2110.2, -120.5, 2113.5, -117.2, 2114.0, -117.2, 2117.5, -113.8, 2118.0, -113.8, 2120.0, -111.8, 2120.5, -111.8, 2124.0, -108.8, 2124.5, -108.8, 2126.0, -107.2, 2126.5, -107.2, 2129.0, -105.2, 2129.5, -105.2, 2131.0, -104.2, 2131.5, -104.2, 2132.5, -103.2, 2134.0, -102.8, 2135.0, -101.8, 2136.5, -101.2, 2137.5, -100.2, 2138.0, -100.2, 2139.5, -98.8, 2140.0, -98.8, 2146.8, -92.0, 2146.8, -91.5, 2148.8, -89.5, 2148.8, -89.0, 2149.8, -88.0, 2149.8, -87.5, 2150.8, -86.5, 2150.8, -86.0, 2151.8, -85.0, 2151.8, -84.5, 2152.8, -83.0, 2152.8, -82.0, 2153.8, -80.5, 2153.8, -79.5, 2154.8, -78.0, 2154.8, -76.5, 2155.2, -76.0, 2155.2, -74.0, 2155.2, -72.9, 2155.8, -72.5, 2155.8, -69.5, 2155.2, -69.0, 2155.2, -67.0, 2154.8, -66.5, 2154.8, -65.0, 2153.2, -62.5, 2153.2, -62.0, 2152.2, -61.0, 2152.2, -60.5, 2151.0, -59.2, 2150.5, -59.2, 2149.0, -57.8, 2148.5, -57.8, 2147.5, -56.8, 2147.0, -56.8, 2145.5, -55.8, 2144.0, -55.8, 2143.5, -55.2, 2141.0, -55.2, 2140.5, -54.8, 2136.0, -54.8, 2135.5, -55.2, 2133.0, -55.2, 2132.5, -55.8, 2130.5, -55.8, 2130.0, -56.2, 2129.0, -56.2, 2127.5, -57.2, 2126.0, -57.8, 2125.5, -58.2, 2125.0, -58.2, 2124.0, -59.2, 2123.5, -59.2, 2119.5, -63.2, 2118.8, -62.5, 2119.2, -62.0, 2119.2, -61.5, 2120.2, -60.5, 2120.2, -60.0, 2123.5, -56.8, 2125.0, -56.2, 2126.0, -55.2, 2126.2, -55.1, 2126.2, -53.5, 2126.5, -53.5, 2126.5, -52.2, 2127.0, -52.2, 2127.0, -52.0, 2127.2, -52.0, 2127.2, -51.8, 2127.5, -51.8, 2127.5, -51.5, 2127.8, -51.5, 2128.0, -51.0, 2128.8, -51.0, 2128.8, -50.5, 2130.5, -48.8, 2131.0, -48.8, 2131.5, -48.2, 2132.5, -48.2, 2133.0, -47.8, 2134.0, -47.8, 2134.5, -47.2, 2136.0, -47.2, 2136.5, -46.8, 2138.5, -46.8, 2139.0, -46.2, 2142.0, -46.2, 2142.5, -45.8, 2150.0, -45.8, 2150.5, -45.2, 2151.0, -45.2, 2151.5, -45.8, 2152.0, -45.8, 2154.2, -48.0, 2154.8, -49.5, 2156.2, -51.0, 2156.2, -51.5, 2157.5, -52.8, 2158.0, -52.8, 2160.0, -54.8, 2160.5, -54.8, 2162.0, -56.2, 2163.5, -56.8, 2164.8, -58.0, 2164.8, -59.5, 2160.5, -63.8, 2160.0, -63.8, 2159.0, -64.8, 2158.5, -64.8, 2157.8, -65.5, 2157.8, -66.5, 2157.2, -67.0, 2157.8, -67.5, 2157.8, -69.0, 2157.2, -69.5, 2157.2, -72.5, 2157.2, -73.9, 2156.8, -74.0, 2156.8, -77.5, 2156.2, -78.0, 2156.2, -79.0, 2155.8, -79.5, 2155.8, -79.8, 2156.8, -79.8, 2156.8, -80.0, 2157.2, -80.0, 2157.2, -80.2, 2157.8, -80.2, 2157.8, -81.5, 2157.5, -81.5, 2157.5, -81.8, 2157.2, -81.8, 2157.2, -82.0, 2156.8, -82.2, 2156.8, -82.8, 2156.5, -82.8, 2156.5, -83.0, 2156.2, -83.0, 2156.2, -83.2, 2156.0, -83.2, 2156.0, -83.5, 2155.8, -83.5, 2155.8, -83.8, 2155.5, -83.8, 2155.5, -84.0, 2155.0, -84.2, 2155.0, -84.8, 2154.8, -84.8, 2154.5, -85.2, 2154.2, -85.2, 2154.2, -85.5, 2154.0, -85.5, 2154.0, -85.8, 2153.0, -85.8, 2152.8, -86.0],
  [2164.5, -65.2, 2162.5, -65.2, 2161.2, -66.5, 2161.2, -67.5, 2160.2, -69.0, 2160.2, -70.5, 2159.8, -71.0, 2159.8, -73.5, 2159.2, -74.0, 2159.2, -78.0, 2158.8, -78.5, 2159.5, -79.2, 2160.0, -79.2, 2161.2, -78.0, 2161.2, -77.5, 2161.8, -77.0, 2161.8, -76.5, 2162.2, -76.0, 2162.2, -75.5, 2162.8, -75.0, 2162.8, -74.5, 2163.2, -74.0, 2163.8, -72.5, 2164.8, -71.5, 2164.8, -70.0, 2165.2, -69.5, 2165.2, -66.0],
  [2163.5, -40.2, 2163.0, -40.8, 2162.5, -40.8, 2162.0, -41.2, 2161.5, -41.2, 2161.0, -41.8, 2160.5, -41.8, 2160.0, -42.2, 2158.5, -42.8, 2156.2, -45.0, 2156.2, -46.5, 2156.8, -47.0, 2156.8, -47.5, 2161.2, -52.0, 2161.2, -52.5, 2162.0, -53.2, 2163.8, -51.5, 2163.8, -50.5, 2164.2, -50.0, 2164.2, -41.0],
  [2164.5, -22.2, 2163.8, -23.0, 2163.8, -24.5, 2163.2, -25.0, 2163.8, -25.5, 2163.8, -26.5, 2163.2, -27.0, 2163.2, -28.0, 2162.8, -28.5, 2162.8, -30.0, 2162.2, -30.5, 2162.2, -32.0, 2161.8, -32.5, 2161.8, -33.5, 2161.2, -34.0, 2161.2, -35.0, 2158.8, -38.5, 2158.1, -39.1, 2158.3, -39.8, 2159.5, -39.2, 2160.0, -39.2, 2160.5, -38.8, 2161.0, -38.8, 2162.5, -37.8, 2163.0, -37.8, 2164.8, -36.0, 2164.8, -27.5, 2165.2, -27.0, 2165.2, -23.0],
];

/**
 * The outer (east) edge of the paving from the approach down to the sand piles (world x, z, north to south): the earth
 * shoulder past it under the rusty rail (`NetworkDef.shoulders`, map.ts), where the land falls away to the city.
 */
// prettier-ignore
export const EAST_SHOULDER: number[] = [
  2096.9, -162.2, 2096.7, -159.6, 2096.9, -157.1, 2097.3, -154.6, 2097.8, -152.1, 2098.4, -149.7,
  2099.0, -147.2, 2099.7, -144.8, 2100.6, -142.4, 2101.6, -140.2, 2102.9, -138.0, 2104.2, -135.9,
  2105.7, -133.8, 2107.3, -131.8, 2108.9, -129.9, 2110.6, -128.0, 2112.4, -126.3, 2114.2, -124.6,
  2116.2, -123.0, 2118.1, -121.4, 2120.2, -119.9, 2122.2, -118.5, 2124.3, -117.1, 2126.4, -115.7,
  2128.5, -114.3, 2130.6, -113.0, 2132.6, -111.6, 2134.7, -110.2, 2136.8, -108.8, 2138.8, -107.3,
  2140.9, -105.9, 2142.9, -104.5, 2144.9, -103.0, 2146.8, -101.4, 2148.7, -99.8, 2150.5, -98.1,
  2152.2, -96.3, 2153.9, -94.4, 2155.5, -92.5, 2157.0, -90.6, 2158.5, -88.5, 2159.8, -86.5,
  2161.2, -84.4, 2162.4, -82.2, 2163.6, -80.0, 2164.8, -77.8, 2166.0, -75.6, 2167.0, -73.4,
  2168.0, -71.1, 2168.9, -68.8, 2169.7, -66.5, 2170.5, -64.1, 2171.2, -61.7, 2171.9, -59.3,
  2172.7, -56.9, 2173.4, -54.5, 2174.0, -52.2, 2174.4, -49.8, 2174.7, -47.3, 2174.8, -44.8,
  2174.8, -42.3, 2174.9, -39.8, 2175.0, -37.3, 2175.1, -34.8, 2175.2, -30.7,
];

/** The stage road's end of the painted stretch (m along the stage line): past it the exit leg's own lines go on. */
export const PAINTED_TO = 2054.5;
/**
 * The junction's paint (the owner's drawing), from the re-laid road's start to the exit leg and down the closed side
 * road: each entry is a paint width (m) then a line's world x, z points. The lines start on the old road's edge and
 * centre lines at the joint and ease out to the drawing's. On the approach three lanes: the left one into the corner
 * and on down the side road, a hatched strip, the lane up; the strip runs on as one band at one slant between the lane
 * into the corner and the closed side road's lane, up to the junction; the stage road's
 * inner edge line round the corner; an even outline round each kerbed triangle; down the side road, past the sand
 * piles, a solid line, then a hatched strip between its two lanes; out of the corner the lower lane's edge line and the
 * centre line (from the crescent's nose) run straight onto the exit leg's lines, met where they run alongside. Traced
 * from the drawing (the lines on the stage road moved in with it where the drawn road is wider), each line then fitted
 * with a smooth curve and its dashes cut evenly.
 */
// prettier-ignore
export const PAINT_LINES: number[][] = [
  [0.15, 2091.08, -154.46, 2091.27, -153.33, 2091.54, -152.21, 2091.81, -151.09, 2092.03, -150.00, 2092.46, -148.05, 2092.95, -146.11, 2093.70, -143.53],
  [0.15, 2093.69, -143.54, 2094.64, -140.70, 2095.53, -138.38, 2096.31, -136.54, 2097.17, -134.75, 2098.12, -132.99, 2099.41, -130.86, 2101.36, -127.96, 2104.36, -123.95, 2106.86, -120.84, 2108.50, -118.95, 2109.88, -117.51, 2111.69, -115.78, 2113.58, -114.15, 2115.54, -112.60, 2117.57, -111.14, 2119.66, -109.77, 2122.24, -108.23, 2123.05, -107.80, 2132.92, -101.02, 2133.37, -100.74, 2134.65, -99.87, 2136.56, -98.50, 2137.78, -97.55, 2139.59, -96.06, 2140.75, -95.04, 2142.47, -93.43, 2143.58, -92.35, 2145.21, -90.66, 2146.26, -89.53, 2147.87, -87.73, 2149.16, -86.20, 2150.41, -84.64, 2151.63, -83.06, 2152.81, -81.44, 2153.95, -79.80, 2155.05, -78.13, 2156.10, -76.43, 2157.11, -74.70, 2158.08, -72.95, 2158.99, -71.17, 2159.86, -69.37, 2160.68, -67.54, 2161.44, -65.70, 2162.16, -63.83, 2162.66, -62.45],
  [0.15, 2093.95, -143.64, 2094.69, -141.78, 2095.49, -139.95, 2096.36, -138.15, 2097.29, -136.38, 2098.28, -134.64, 2099.33, -132.93, 2100.43, -131.26, 2101.58, -129.63, 2102.77, -128.02, 2104.02, -126.46, 2105.31, -124.93, 2106.64, -123.44, 2108.02, -121.99, 2109.44, -120.58, 2110.90, -119.21, 2112.40, -117.89, 2113.94, -116.62, 2115.52, -115.40, 2117.15, -114.23, 2118.80, -113.11, 2121.34, -111.50, 2129.89, -106.33, 2133.27, -104.19, 2135.77, -102.53, 2138.23, -100.81, 2139.85, -99.63, 2141.43, -98.41, 2142.98, -97.15, 2144.50, -95.84, 2145.97, -94.49, 2147.39, -93.08, 2148.76, -91.63, 2150.09, -90.13, 2151.37, -88.60, 2152.61, -87.03, 2153.82, -85.43, 2154.99, -83.81, 2156.12, -82.16, 2157.22, -80.49, 2158.28, -78.79, 2159.30, -77.07, 2160.28, -75.33, 2161.21, -73.56, 2162.09, -71.76, 2162.93, -69.95, 2163.73, -68.11, 2164.48, -66.26, 2165.43, -63.74],
  [0.15, 2170.93, -35.72, 2171.01, -34.33],
  [0.15, 2171.12, -31.79, 2171.18, -30.40],
  [0.15, 2171.26, -27.85, 2171.30, -26.46],
  [0.15, 2171.37, -23.91, 2171.40, -22.52],
  [0.15, 2171.46, -19.97, 2171.49, -18.58],
  [0.15, 2171.55, -16.03, 2171.58, -14.64],
  [0.15, 2171.64, -12.10, 2171.67, -10.70],
  [0.15, 2171.75, -8.16, 2171.80, -6.76],
  [0.15, 2171.91, -4.22, 2171.99, -2.83],
  [0.3, 2096.39, -138.10, 2095.56, -138.31],
  [0.3, 2097.25, -136.45, 2096.23, -136.72],
  [0.3, 2098.17, -134.83, 2097.00, -135.10],
  [0.3, 2099.14, -133.24, 2097.85, -133.49],
  [0.3, 2100.15, -131.68, 2098.78, -131.90],
  [0.3, 2101.21, -130.15, 2099.76, -130.34],
  [0.3, 2102.30, -128.65, 2100.79, -128.81],
  [0.3, 2103.44, -127.18, 2101.87, -127.28],
  [0.3, 2104.62, -125.74, 2102.97, -125.81],
  [0.3, 2105.84, -124.34, 2104.05, -124.36],
  [0.3, 2107.09, -122.96, 2105.18, -122.93],
  [0.3, 2108.39, -121.63, 2106.31, -121.53],
  [0.3, 2109.71, -120.32, 2107.46, -120.15],
  [0.3, 2111.08, -119.05, 2108.65, -118.79],
  [0.3, 2112.47, -117.83, 2109.92, -117.47],
  [0.3, 2113.91, -116.65, 2111.18, -116.26],
  [0.3, 2115.38, -115.51, 2112.57, -115.02],
  [0.3, 2116.89, -114.42, 2114.00, -113.81],
  [0.3, 2118.42, -113.37, 2115.46, -112.66],
  [0.3, 2119.99, -112.36, 2117.00, -111.55],
  [0.3, 2121.56, -111.37, 2118.56, -110.49],
  [0.3, 2123.15, -110.40, 2120.10, -109.51],
  [0.3, 2124.74, -109.44, 2121.70, -108.55],
  [0.3, 2126.33, -108.48, 2123.34, -107.60],
  [0.3, 2127.93, -107.52, 2124.80, -106.60],
  [0.3, 2129.52, -106.56, 2126.25, -105.60],
  [0.3, 2131.09, -105.57, 2127.66, -104.64],
  [0.3, 2132.67, -104.57, 2129.14, -103.62],
  [0.3, 2134.22, -103.56, 2130.55, -102.65],
  [0.3, 2135.77, -102.53, 2132.02, -101.64],
  [0.3, 2137.28, -101.47, 2133.48, -100.66],
  [0.3, 2138.83, -100.37, 2135.07, -99.57],
  [0.3, 2140.34, -99.25, 2136.54, -98.51],
  [0.3, 2141.87, -98.05, 2137.95, -97.41],
  [0.3, 2143.35, -96.84, 2139.33, -96.28],
  [0.3, 2144.80, -95.56, 2140.67, -95.11],
  [0.3, 2146.23, -94.23, 2141.97, -93.90],
  [0.3, 2147.60, -92.86, 2143.23, -92.69],
  [0.3, 2148.92, -91.45, 2144.48, -91.42],
  [0.3, 2150.20, -90.00, 2145.71, -90.12],
  [0.3, 2151.41, -88.55, 2146.92, -88.79],
  [0.3, 2152.59, -87.06, 2148.13, -87.43],
  [0.3, 2153.73, -85.54, 2149.32, -86.00],
  [0.3, 2154.86, -83.99, 2150.49, -84.54],
  [0.3, 2155.93, -82.43, 2151.61, -83.09],
  [0.3, 2156.97, -80.87, 2152.70, -81.59],
  [0.3, 2157.95, -79.33, 2153.79, -80.03],
  [0.3, 2158.92, -77.71, 2154.79, -78.52],
  [0.3, 2159.86, -76.07, 2155.77, -76.97],
  [0.3, 2160.76, -74.41, 2156.70, -75.39],
  [0.3, 2161.62, -72.72, 2157.60, -73.82],
  [0.3, 2162.44, -71.00, 2158.45, -72.22],
  [0.3, 2163.22, -69.28, 2159.28, -70.57],
  [0.3, 2163.96, -67.55, 2160.06, -68.93],
  [0.3, 2164.67, -65.76, 2160.81, -67.23],
  [0.3, 2165.35, -63.95, 2161.50, -65.53],
  [0.15, 2168.12, -34.12, 2168.23, -31.13, 2168.34, -22.13, 2168.44, -19.13, 2168.74, -14.14, 2169.76, -0.17, 2170.04, 2.81, 2170.40, 5.79, 2170.68, 7.77, 2171.01, 9.74, 2171.38, 11.71, 2171.80, 13.66, 2172.27, 15.61, 2172.79, 17.54, 2173.35, 19.46, 2173.97, 21.36, 2174.63, 23.25, 2175.35, 25.11, 2176.11, 26.96, 2176.92, 28.79, 2177.78, 30.60, 2178.69, 32.38, 2179.64, 34.14, 2180.64, 35.87, 2181.68, 37.58, 2182.59, 39.00],
  [0.15, 2169.66, -1.50, 2170.71, 0.00, 2171.77, 6.00, 2172.74, 11.00, 2173.39, 14.00, 2174.12, 17.00, 2174.65, 19.00, 2175.24, 21.00, 2175.88, 23.00, 2176.58, 25.00, 2177.35, 27.00, 2178.19, 29.00, 2179.11, 31.00, 2180.11, 33.00, 2181.19, 35.00, 2182.37, 37.00, 2182.99, 38.00, 2183.63, 39.00],
  [0.3, 2170.83, 1.00, 2170.01, 2.01],
  [0.3, 2171.17, 3.00, 2170.24, 4.16],
  [0.3, 2171.53, 5.00, 2170.51, 6.29],
  [0.3, 2171.90, 7.00, 2170.83, 8.39],
  [0.3, 2172.29, 9.00, 2171.19, 10.46],
  [0.3, 2172.69, 11.00, 2171.60, 12.50],
  [0.3, 2173.12, 13.00, 2172.05, 14.52],
  [0.3, 2173.58, 15.00, 2172.55, 16.51],
  [0.3, 2174.07, 17.00, 2173.11, 18.48],
  [0.3, 2174.60, 19.00, 2173.71, 20.44],
  [0.3, 2175.19, 21.00, 2174.37, 22.39],
  [0.3, 2175.83, 23.00, 2175.09, 24.33],
  [0.3, 2176.53, 25.00, 2175.87, 26.28],
  [0.3, 2177.30, 27.00, 2176.72, 28.22],
  [0.3, 2178.14, 29.00, 2177.63, 30.17],
  [0.3, 2179.06, 31.00, 2178.61, 32.13],
  [0.3, 2180.06, 33.00, 2179.66, 34.09],
  [0.3, 2181.14, 35.00, 2180.80, 36.07],
  [0.3, 2182.32, 37.00, 2182.02, 38.05],
  [0.15, 2093.76, -154.76, 2093.94, -153.65, 2094.22, -152.58, 2094.56, -151.49, 2094.88, -150.75, 2095.34, -149.71, 2095.76, -148.65, 2096.07, -147.85, 2096.72, -145.96, 2097.44, -144.09, 2098.21, -142.24, 2099.04, -140.42, 2099.92, -138.63, 2100.86, -136.86, 2101.85, -135.13, 2102.89, -133.42, 2104.00, -131.75, 2105.16, -130.13, 2106.38, -128.54, 2107.02, -127.77, 2107.67, -127.02, 2108.34, -126.27, 2109.03, -125.54, 2109.73, -124.83, 2110.44, -124.13, 2111.92, -122.78, 2113.44, -121.49, 2115.01, -120.24, 2116.60, -119.04, 2119.04, -117.29, 2122.36, -115.06, 2134.13, -107.48, 2137.45, -105.24, 2139.89, -103.50, 2141.49, -102.30, 2143.07, -101.07, 2144.61, -99.80, 2146.12, -98.49, 2147.60, -97.14, 2149.05, -95.76, 2150.45, -94.33, 2151.81, -92.87, 2153.13, -91.37, 2154.40, -89.82, 2155.63, -88.24, 2156.82, -86.63, 2157.96, -85.00, 2159.07, -83.33, 2160.14, -81.64, 2161.69, -79.07, 2162.67, -77.33, 2163.62, -75.57, 2164.54, -73.79, 2165.41, -71.99, 2166.24, -70.17, 2167.02, -68.33, 2167.76, -66.47, 2168.45, -64.60, 2169.10, -62.70, 2169.71, -60.80, 2170.28, -58.88, 2170.80, -56.95, 2171.52, -54.04, 2172.15, -51.11, 2172.69, -48.16, 2173.16, -45.19, 2173.54, -42.22, 2173.85, -39.23, 2174.09, -36.24, 2174.30, -32.25, 2174.45, -27.25, 2174.50, -8.25, 2174.58, -4.25, 2174.70, -1.25, 2174.89, 1.74, 2175.15, 4.73, 2175.37, 6.72, 2175.63, 8.70, 2175.94, 10.68, 2176.29, 12.64, 2176.69, 14.60, 2177.14, 16.55, 2177.65, 18.49, 2178.20, 20.41, 2178.82, 22.31, 2179.49, 24.19, 2180.22, 26.06, 2181.02, 27.89, 2181.87, 29.70, 2182.79, 31.48, 2183.76, 33.23, 2184.78, 34.95, 2185.85, 36.63, 2186.97, 38.29, 2187.44, 38.95],
  [0.15, 2111.18, -74.55, 2121.12, -56.21, 2121.65, -55.37, 2122.23, -54.55, 2122.85, -53.76, 2123.50, -53.01, 2124.19, -52.28, 2124.91, -51.59, 2125.66, -50.93, 2126.44, -50.30, 2127.25, -49.71, 2128.07, -49.15, 2128.92, -48.62, 2129.79, -48.13, 2130.68, -47.67, 2131.59, -47.24, 2132.51, -46.85, 2133.44, -46.49, 2134.39, -46.17, 2135.34, -45.88, 2136.31, -45.63, 2137.29, -45.41, 2138.27, -45.22, 2139.26, -45.08, 2140.25, -44.97, 2141.25, -44.90, 2142.25, -44.85, 2147.25, -44.81, 2148.25, -44.78, 2149.25, -44.72, 2150.24, -44.62, 2151.23, -44.48, 2152.21, -44.28, 2153.18, -44.03, 2154.13, -43.73, 2155.07, -43.37, 2155.98, -42.97, 2156.87, -42.52, 2157.74, -42.01, 2158.57, -41.46, 2159.37, -40.85, 2160.12, -40.20, 2160.83, -39.49, 2161.48, -38.74, 2162.08, -37.93, 2162.61, -37.09, 2163.08, -36.21, 2163.49, -35.29, 2163.85, -34.36, 2164.16, -33.41, 2164.42, -32.45, 2164.65, -31.47, 2164.84, -30.49, 2164.99, -29.50, 2165.12, -28.51, 2165.23, -27.52, 2165.37, -25.52, 2165.46, -23.52, 2165.56, -15.52, 2165.72, -11.53, 2166.04, -6.54, 2166.55, -0.56, 2166.99, 3.42, 2167.39, 6.39, 2167.87, 9.35, 2168.43, 12.30, 2169.07, 15.23, 2169.55, 17.17, 2170.07, 19.10, 2170.64, 21.02, 2171.25, 22.93, 2171.90, 24.81, 2172.61, 26.69, 2173.37, 28.54, 2174.18, 30.36, 2175.05, 32.17, 2175.97, 33.94, 2176.95, 35.68, 2178.00, 37.39, 2179.03, 38.95],
  [0.15, 2088.39, -154.16, 2088.49, -153.28, 2088.60, -152.37, 2088.73, -151.49, 2088.88, -150.50, 2089.05, -149.51, 2089.25, -148.53, 2089.48, -147.56, 2089.99, -145.63, 2090.56, -143.71, 2091.17, -141.80, 2091.84, -139.92, 2092.57, -138.06, 2092.96, -137.14, 2093.36, -136.22, 2093.79, -135.32, 2094.24, -134.42, 2095.19, -132.67, 2096.20, -130.94, 2097.27, -129.25, 2098.38, -127.59, 2100.11, -125.13, 2101.30, -123.53, 2102.53, -121.95, 2103.79, -120.40, 2105.09, -118.87, 2106.42, -117.39, 2107.80, -115.93, 2109.20, -114.51, 2110.65, -113.13, 2112.13, -111.78, 2113.64, -110.47, 2115.18, -109.19, 2117.53, -107.33, 2119.93, -105.54, 2122.38, -103.80, 2124.86, -102.12, 2126.55, -101.05, 2129.12, -99.50, 2132.57, -97.48, 2134.26, -96.41, 2135.09, -95.85, 2135.90, -95.26, 2136.70, -94.66, 2137.47, -94.02, 2138.22, -93.36, 2138.96, -92.68, 2139.67, -91.99, 2140.37, -91.27, 2141.05, -90.54, 2141.72, -89.79, 2143.00, -88.26, 2144.23, -86.68, 2144.82, -85.88, 2145.40, -85.06, 2145.95, -84.23, 2146.49, -83.38, 2147.01, -82.53, 2147.50, -81.66, 2147.97, -80.77, 2148.41, -79.88, 2148.83, -78.97, 2149.23, -78.05, 2149.58, -77.12, 2149.90, -76.17, 2150.17, -75.21, 2150.40, -74.23, 2150.56, -73.24, 2150.66, -72.25, 2150.69, -71.25, 2150.63, -70.25, 2150.50, -69.26, 2150.28, -68.29, 2149.98, -67.33, 2149.61, -66.40, 2149.16, -65.51, 2148.64, -64.66, 2148.05, -63.85, 2147.39, -63.10, 2146.66, -62.42, 2145.86, -61.82, 2145.00, -61.31, 2144.09, -60.89, 2143.15, -60.55, 2142.19, -60.29, 2141.21, -60.10, 2140.21, -59.97, 2139.22, -59.90, 2138.22, -59.89, 2137.22, -59.91, 2136.22, -59.98, 2135.23, -60.10, 2134.24, -60.25, 2133.26, -60.45, 2132.29, -60.70, 2131.33, -60.99, 2130.40, -61.34, 2129.48, -61.73, 2128.58, -62.17, 2127.71, -62.66, 2126.97, -63.12, 2126.55, -63.48, 2125.88, -64.08, 2125.23, -64.71, 2124.59, -65.37, 2123.95, -66.06, 2123.31, -66.74, 2122.67, -67.44, 2122.05, -68.16, 2121.43, -68.88, 2120.83, -69.62, 2120.24, -70.37, 2119.67, -71.12, 2119.14, -71.86, 2118.63, -72.63, 2118.13, -73.43, 2117.63, -74.24, 2117.14, -75.08, 2116.65, -75.93, 2116.17, -76.79, 2115.92, -77.22],
  [0.15, 2125.50, -57.50, 2116.35, -71.15, 2115.81, -71.99, 2115.29, -72.85, 2114.79, -73.71, 2114.29, -74.58, 2113.80, -75.45, 2113.55, -75.89],
  [0.15, 2156.56, -60.50, 2153.55, -60.56, 2156.49, -68.36, 2159.56, -60.44, 2156.56, -60.50],
  [0.15, 2160.42, -49.59, 2162.74, -51.18, 2163.80, -44.03, 2158.11, -48.00, 2160.42, -49.59],
];

/**
 * The left-or-right arrow in the lane down to the junction, before the paver island's nose (the aerial, Street View): its
 * middle, half way between the lane's lines, and the way the lane drives there (world x, z).
 */
const LANE_ARROW = { x: 2116.6, z: -68, tx: 0.52, tz: 0.854 };
const ARROW_SIZE = { width: 1.8, length: 4, rows: 8 };

/** Kerb height of the islands over the asphalt (m) and the kerb's top band (m). */
const KERB = 0.15;
const KERB_W = 0.16;
const PAVERS = '#b8b4ab';
const KERB_COLOR = '#d9d6cf';
const PAINT = '#f2f2ec';
const SIGN_BLUE = '#1d4fa3';
const POLE = '#9ba1a5';

const ring = (pts: number[]): [number, number][] => {
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length; i += 2) out.push([pts[i], pts[i + 1]]);
  return out;
};
const ISLANDS = [ring(BRICK_ISLAND), ring(TRIANGLE), ring(SPLIT_ISLAND)];
const FILLS = ASPHALT_FILL.map(ring);

/** The bollard on the triangle's tip (its point nearest the outer lane's end, 0.7 m in) and the way it faces. */
const BOLLARD = (() => {
  const t = ISLANDS[1];
  const cx = t.reduce((s, p) => s + p[0], 0) / t.length;
  const cz = t.reduce((s, p) => s + p[1], 0) / t.length;
  // (the outer lane comes from the west: its tip is the westmost point)
  const tip = t.reduce((a, p) => (p[0] < a[0] ? p : a));
  const dx = cx - tip[0];
  const dz = cz - tip[1];
  const l = Math.hypot(dx, dz) || 1;
  return {
    x: tip[0] + (dx / l) * 0.7,
    z: tip[1] + (dz / l) * 0.7,
    yaw: Math.atan2(-dx, -dz),
  };
})();
/** The keep-right sign on the paver island's end (its easternmost point, 0.6 m in), facing the outer lane's traffic. */
const ISLAND_SIGN = (() => {
  const t = ISLANDS[0];
  const tip = t.reduce((a, p) => (p[0] > a[0] ? p : a));
  return { x: tip[0] - 0.9, z: tip[1] + 0.1, yaw: Math.atan2(-1, 0) };
})();
/** The give-way sign on the triangle island, facing traffic coming down the side road to the junction. */
const GIVE_WAY = { x: 2161.9, z: -47.4, yaw: Math.atan2(0.2, 1) };

export const HAIRPIN_ISLAND_AREAS: Area[] = [
  ...[...ISLANDS, ...FILLS].map((poly) => ({
    site: { x: 0, z: 0, yaw: 0 },
    poly,
  })),
];

const BOX = areasBox(HAIRPIN_ISLAND_AREAS);
const inBox = (x: number, z: number): boolean =>
  x > BOX[0] && x < BOX[1] && z > BOX[2] && z < BOX[3];

const inFill = (x: number, z: number): boolean =>
  inBox(x, z) && FILLS.some((p) => inPolygon(p, x, z));

const inIsland = (x: number, z: number): boolean =>
  inBox(x, z) && ISLANDS.some((p) => inPolygon(p, x, z));

/** The raised paving the car drives on (NaN off the islands). */
export function hairpinGround(
  ground: TerrainSampler,
): (x: number, z: number) => number {
  return (x, z) => (inIsland(x, z) ? ground.height(x, z) + KERB : NaN);
}

/**
 * The hairpin's lanes are one road with the stage road (the downhill lanes, the link into the side road): no closure
 * row across them where they part from it - the piles up the side road close it (trail-lot.ts).
 */
export const hairpinKeepsClear = (x: number, z: number): boolean =>
  (x > 2080 && x < 2180 && z > -185 && z < -42) ||
  (x > 2005 && x < 2035 && z > -135 && z < -110);

export const hairpinSurface = (x: number, z: number) =>
  inIsland(x, z)
    ? ('concrete' as const)
    : inFill(x, z)
      ? ('tarmac' as const)
      : undefined;

/** The asphalt in the gaps (`ASPHALT_FILL`), in the re-laid stage road's lineless tile (gap-asphalt.ts). */
export const hairpinAsphalt = (world: World) =>
  gapAsphalt('hairpin asphalt', world, 'road_tarmac_new_junction');

export function hairpinColliders(ground: TerrainSampler): StaticCollider[] {
  return [BOLLARD, ISLAND_SIGN, GIVE_WAY].map((p, i) =>
    cylinderCollider(
      { x: 0, z: 0, yaw: 0 },
      p.x,
      p.z,
      ground.height(p.x, p.z) - 0.3,
      i === 0 ? 0.16 : 0.05,
      i === 0 ? 1.5 : 2.6,
    ),
  );
}

/** The paved surface's height at (x, z): the network's paving where it lies, else the ground. */
function paveHeight(world: World, ground: (x: number, z: number) => number) {
  const f = world.gen.netField;
  return (x: number, z: number): number => {
    const top = f?.top(x, z)?.h;
    return Math.max(ground(x, z), top ?? -Infinity);
  };
}

export function buildHairpinIslands(
  at: (site: Site, tile: string) => Local,
  ground: (x: number, z: number) => number,
  world: World,
): void {
  const o: Site = { x: 2120, z: -80, yaw: 0 };
  const l = at(o, 'hairpin-islands');
  const py = paveHeight(world, ground);
  const y = (x: number, z: number) => py(x, z) - l.baseY;
  const L = (x: number, z: number, h: number): V3 => [
    x - o.x,
    y(x, z) + h,
    z - o.z,
  ];
  const up: V3 = [0, 1, 0];
  for (const poly of ISLANDS) island(l, poly, L, up);
  // (the paint lies as the stage road's markings do, over the stage road, the lanes and the asphalt in the gaps)
  paint(l, (x, z) => L(x, z, 0.016), up);
  laneArrow(l, (x, z) => L(x, z, 0.016), up);
  // the bollard: a yellow-black striped post with the keep-right disc on top
  {
    const b = BOLLARD;
    const m = placeAt(b.x - o.x, y(b.x, b.z) + KERB, b.z - o.z, b.yaw);
    for (let k = 0; k < 6; k++)
      l.box(
        'paint',
        [-0.13, k * 0.17, -0.13],
        [0.13, (k + 1) * 0.17, 0.13],
        k % 2 ? '#1c1c1c' : '#f2c21a',
        m,
      );
    l.box('paint', [-0.14, 1.02, -0.14], [0.14, 1.06, 0.14], '#1c1c1c', m);
    l.box('metal', [-0.03, 1.02, -0.03], [0.03, 1.75, 0.03], POLE, m);
    keepRight(l, m, 1.75, 0.14);
  }
  {
    const s = ISLAND_SIGN;
    const m = placeAt(s.x - o.x, y(s.x, s.z) + KERB, s.z - o.z, s.yaw);
    l.box('metal', [-0.03, -0.2, -0.03], [0.03, 2.1, 0.03], POLE, m);
    keepRight(l, m, 2.1, 0.03);
  }
  {
    const g = GIVE_WAY;
    const m = placeAt(g.x - o.x, y(g.x, g.z) + KERB, g.z - o.z, g.yaw);
    l.box('metal', [-0.03, -0.3, -0.03], [0.03, 2.3, 0.03], POLE, m);
    giveWay(l, m, 2.3, 0.03);
  }
}

/** A raised island: paver top KERB over the paving, a white kerb band round it and the kerb's face down to the road. */
function island(
  l: Local,
  poly: [number, number][],
  L: (x: number, z: number, h: number) => V3,
  up: V3,
): void {
  const ring = poly.map(([x, z]) => new Vector2(x, z));
  if (ShapeUtils.isClockWise(ring)) ring.reverse();
  // the pavers inside the kerb band
  const inner = inset(ring, KERB_W);
  const tri = (a: Vector2, b: Vector2, c: Vector2): void => {
    if (Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) > 1.5) {
      const ab = a.clone().add(b).multiplyScalar(0.5);
      const bc = b.clone().add(c).multiplyScalar(0.5);
      const ca = c.clone().add(a).multiplyScalar(0.5);
      tri(a, ab, ca);
      tri(ab, b, bc);
      tri(ca, bc, c);
      tri(ab, bc, ca);
      return;
    }
    l.tri(
      'pavers',
      L(a.x, a.y, KERB),
      L(b.x, b.y, KERB),
      L(c.x, c.y, KERB),
      PAVERS,
      [
        [a.x, a.y],
        [b.x, b.y],
        [c.x, c.y],
      ],
      up,
    );
  };
  for (const [i, j, k] of ShapeUtils.triangulateShape(inner, []))
    tri(inner[i], inner[j], inner[k]);
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const ai = inner[i];
    const bi = inner[(i + 1) % n];
    // the kerb's top band
    l.fan(
      'concrete',
      [
        L(a.x, a.y, KERB),
        L(b.x, b.y, KERB),
        L(bi.x, bi.y, KERB),
        L(ai.x, ai.y, KERB),
      ],
      KERB_COLOR,
      up,
      (p) => [p[0], p[2]],
    );
    // its face, outward, from under the paving up to the top
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const len = Math.hypot(dx, dz) || 1;
    const out: V3 = [dz / len, 0, -dx / len];
    l.fan(
      'concrete',
      [
        L(a.x, a.y, -0.1),
        L(b.x, b.y, -0.1),
        L(b.x, b.y, KERB),
        L(a.x, a.y, KERB),
      ],
      KERB_COLOR,
      out,
      (p) => [p[0] + p[2], p[1]],
    );
  }
}

/** The ring moved in by `d` (a counter-clockwise ring: in = to the left of each edge), corners mitred. */
function inset(ring: Vector2[], d: number): Vector2[] {
  const n = ring.length;
  return ring.map((p, i) => {
    const a = ring[(i + n - 1) % n];
    const b = ring[(i + 1) % n];
    const n0 = new Vector2(-(p.y - a.y), p.x - a.x).normalize();
    const n1 = new Vector2(-(b.y - p.y), b.x - p.x).normalize();
    const m = n0.clone().add(n1);
    const ml = m.length();
    if (ml < 1e-3) return p.clone().add(n0.multiplyScalar(d));
    m.divideScalar(ml);
    const k = Math.min(3, 1 / Math.max(0.3, m.dot(n0)));
    return p.clone().add(m.multiplyScalar(d * k));
  });
}

/** `LANE_ARROW`, laid on the asphalt in rows along it (v = the way the lane drives, u to its right). */
function laneArrow(l: Local, P: (x: number, z: number) => V3, up: V3): void {
  const { x, z, tx, tz } = LANE_ARROW;
  const { width, length, rows } = ARROW_SIZE;
  const at = (u: number, v: number): V3 => {
    const [a, b] = [v - length / 2, u - width / 2];
    return P(x + tx * a - tz * b, z + tz * a + tx * b);
  };
  for (let k = 0; k < rows; k++) {
    const [v0, v1] = [(k * length) / rows, ((k + 1) * length) / rows];
    const uv: [number, number][] = [
      [0, v0],
      [width, v0],
      [width, v1],
      [0, v1],
    ];
    const pts = uv.map(([u, v]) => at(u, v));
    l.fan('arrowLeftRight', pts, PAINT, up, (p) => uv[pts.indexOf(p)]);
  }
}

/** The junction's lines (`PAINT_LINES`): a band along each, its sides mitred at the bends, in pieces under 1 m. */
/** A painted line's edge heights are eased over this many of its ~1 m pieces either side (`paint`). */
const PAINT_EASE = 2;

function paint(l: Local, P: (x: number, z: number) => V3, up: V3): void {
  for (const line of PAINT_LINES) {
    const half = line[0] / 2;
    const pts: [number, number][] = [];
    for (let i = 1; i + 1 < line.length; i += 2) {
      const p: [number, number] = [line[i], line[i + 1]];
      const q = pts[pts.length - 1];
      if (q) {
        const k = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]));
        for (let j = 1; j < k; j++)
          pts.push([
            q[0] + ((p[0] - q[0]) * j) / k,
            q[1] + ((p[1] - q[1]) * j) / k,
          ]);
      }
      pts.push(p);
    }
    const n = pts.length;
    const dir = (i: number): [number, number] => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(n - 1, i + 1)];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    };
    const sides = pts.map(([x, z], i) => {
      const [tx, tz] = dir(i);
      return [
        [x + tz * half, z - tx * half],
        [x - tz * half, z + tx * half],
      ];
    });
    // (each edge's height eased along it: over the seam where two pavings meet a few cm apart the paint ramps over
    // PAINT_EASE m, never under either, not a fold within one piece)
    const edge = (e: 0 | 1): V3[] => {
      const raw = sides.map((sd) => P(sd[e][0], sd[e][1]));
      return raw.map((p, i) => {
        let sum = 0;
        let c = 0;
        for (let j = i - PAINT_EASE; j <= i + PAINT_EASE; j++) {
          if (j < 0 || j >= n) continue;
          sum += raw[j][1];
          c++;
        }
        return [p[0], Math.max(p[1], sum / c), p[2]];
      });
    };
    const e0 = edge(0);
    const e1 = edge(1);
    for (let i = 0; i + 1 < n; i++)
      l.fan('marking', [e0[i], e0[i + 1], e1[i + 1], e1[i]], PAINT, up, (p) => [
        p[0],
        p[2],
      ]);
  }
}

function polyFan(
  l: Local,
  key: 'paint' | 'metal',
  pts: V3[],
  color: string,
  m: import('three').Matrix4,
  want: V3,
): void {
  const e = m.elements;
  const T = (p: V3): V3 => [
    e[0] * p[0] + e[4] * p[1] + e[8] * p[2] + e[12],
    e[1] * p[0] + e[5] * p[1] + e[9] * p[2] + e[13],
    e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14],
  ];
  const w: V3 = [
    e[0] * want[0] + e[8] * want[2],
    0,
    e[2] * want[0] + e[10] * want[2],
  ];
  l.fan(key, pts.map(T), color, w, (p) => [p[0], p[1]]);
}

/** The blue keep-right disc (white arrow pointing down to the right) on a pole top at `y`, `z0` in front of it. */
function keepRight(
  l: Local,
  m: import('three').Matrix4,
  y: number,
  z0: number,
): void {
  const cy = y - 0.32;
  // (the back: grey metal)
  ring20(l, m, cy, z0 - 0.005, 0.32, POLE, [0, 0, -1]);
  ring20(l, m, cy, z0, 0.32, SIGN_BLUE, [0, 0, 1]);
  // the arrow: a shaft from the upper left down to the lower right and its head
  const a = Math.PI / 4;
  const ux = Math.cos(a);
  const uy = -Math.sin(a);
  const sh = (s: number, t: number): V3 => [
    ux * s - uy * t,
    cy + uy * s + ux * t,
    z0 + 0.004,
  ];
  polyFan(
    l,
    'paint',
    [sh(-0.2, -0.045), sh(0.06, -0.045), sh(0.06, 0.045), sh(-0.2, 0.045)],
    PAINT,
    m,
    [0, 0, 1],
  );
  polyFan(
    l,
    'paint',
    [sh(0.06, -0.12), sh(0.2, 0), sh(0.06, 0.12)],
    PAINT,
    m,
    [0, 0, 1],
  );
}

/** The give-way sign: a white triangle, point down, in a red border, its top edge at `y`. */
function giveWay(
  l: Local,
  m: import('three').Matrix4,
  y: number,
  z0: number,
): void {
  const tri = (s: number, z: number): V3[] => [
    [-s, y - 0.02, z],
    [s, y - 0.02, z],
    [0, y - 0.02 - s * Math.sqrt(3), z],
  ];
  polyFan(l, 'metal', tri(0.45, z0 - 0.005), POLE, m, [0, 0, -1]);
  polyFan(l, 'paint', tri(0.45, z0), '#c8202a', m, [0, 0, 1]);
  const t = tri(0.3, z0 + 0.004).map(([x, yy, z]): V3 => [x, yy - 0.1, z]);
  polyFan(l, 'paint', t, PAINT, m, [0, 0, 1]);
}

function ring20(
  l: Local,
  m: import('three').Matrix4,
  cy: number,
  z: number,
  r: number,
  color: string,
  want: V3,
): void {
  const pts: V3[] = [];
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * Math.PI * 2;
    pts.push([Math.cos(a) * r, cy + Math.sin(a) * r, z]);
  }
  polyFan(l, want[2] < 0 ? 'metal' : 'paint', pts, color, m, want);
}
