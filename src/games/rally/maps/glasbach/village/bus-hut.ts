import type { Point, Solid } from './solids';

/**
 * The timber hut at the lower bus stop (1,794 m, right), under the trees: it is in no map data. Its roof's size, ridge and
 * eaves are from the state's laser scan, its boards from the onboard video (t0-56). It stands 1.4 m further from the
 * road than the real one, whose eaves reach the tarmac: the guard rail runs there.
 */
const AT = { x: -518.16, z: 484.6, angle: -1.29 };
/** Half its length along the road and half its depth (m), the walls. */
const HALF = [1.55, 0.95];
const [FLOOR, EAVE, RIDGE] = [83.95, 86.1, 86.95];

const [cos, sin] = [Math.cos(AT.angle), Math.sin(AT.angle)];
const at = (u: number, v: number, y: number): Point => [
  AT.x + u * cos - v * sin,
  AT.z + u * sin + v * cos,
  y,
];

export function busHut(): Solid {
  const [a, d] = HALF;
  const side = (v: number): Point[] => [
    at(-a, v, FLOOR),
    at(a, v, FLOOR),
    at(a, v, EAVE),
    at(-a, v, EAVE),
  ];
  const gable = (u: number): Point[] => [
    at(u, -d, FLOOR),
    at(u, d, FLOOR),
    at(u, d, EAVE),
    at(u, 0, RIDGE),
    at(u, -d, EAVE),
  ];
  const slope = (v: number): Point[] => [
    at(-a, v, EAVE),
    at(a, v, EAVE),
    at(a, 0, RIDGE),
    at(-a, 0, RIDGE),
  ];
  const ground = [at(-a, -d, 0), at(a, -d, 0), at(a, d, 0), at(-a, d, 0)];
  return {
    b: {
      id: 'bus-hut',
      gid: 'bus-hut',
      fn: null,
      x: AT.x,
      z: AT.z,
      ground: ground.map(([x, z]) => [x, z]),
      walls: [side(-d), side(d), gable(-a), gable(a)],
      roofs: [slope(-d), slope(d)],
    },
    kind: 'shed',
    spec: {
      roof: 'mossy',
      wall: 'weathered',
      style: 'busHut',
      trim: 'dark',
      eaves: 0.3,
    },
    base: FLOOR,
    top: RIDGE,
    eave: EAVE,
    area: 4 * a * d,
    box: [
      Math.min(...ground.map((p) => p[0])),
      Math.min(...ground.map((p) => p[1])),
      Math.max(...ground.map((p) => p[0])),
      Math.max(...ground.map((p) => p[1])),
    ],
  };
}
