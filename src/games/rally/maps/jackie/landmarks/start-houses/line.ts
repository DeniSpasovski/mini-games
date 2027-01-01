import data from '../../network.json';

/** The service road east of the start (OSM way 886527299, its first two edges), south to north. */
export const EDGES = ['886527299.0', '886527299.1'].map((id) => {
  const pts = data.edges.find((e) => e.id === id)!.pts;
  let length = 0;
  for (let i = 2; i < pts.length; i += 2)
    length += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return { id, pts, length };
});

const POINTS: [number, number][] = EDGES.flatMap((e, k) =>
  Array.from({ length: e.pts.length / 2 }, (_, i): [number, number] => [
    e.pts[2 * i],
    e.pts[2 * i + 1],
  ]).slice(k ? 1 : 0),
);

/** The point at `s` m along the line and its direction (north). */
export function lineAt(s: number): {
  x: number;
  z: number;
  tx: number;
  tz: number;
  length: number;
} {
  let left = s;
  for (let i = 0; ; i++) {
    const [ax, az] = POINTS[i];
    const [bx, bz] = POINTS[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (left <= len || i === POINTS.length - 2) {
      const tx = (bx - ax) / len;
      const tz = (bz - az) / len;
      return { x: ax + tx * left, z: az + tz * left, tx, tz, length: s };
    }
    left -= len;
  }
}

/** Where (x, z) lies by the line: m along it, and m east of it. */
export function nearLine(x: number, z: number): { s: number; off: number } {
  let best = { d: Infinity, s: 0, off: 0 };
  let along = 0;
  for (let i = 0; i + 1 < POINTS.length; i++) {
    const [ax, az] = POINTS[i];
    const [bx, bz] = POINTS[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const tx = (bx - ax) / len;
    const tz = (bz - az) / len;
    const t = Math.max(0, Math.min(len, (x - ax) * tx + (z - az) * tz));
    const d = Math.hypot(x - ax - tx * t, z - az - tz * t);
    if (d < best.d)
      best = { d, s: along + t, off: (x - ax) * -tz + (z - az) * tx };
    along += len;
  }
  return { s: best.s, off: best.off };
}

/** The road's wall faces drawn here: the east side of its first two edges. */
export const START_OWN_WALLS = data.edges
  .filter((e) => ['886527299.0', '886527299.1'].includes(e.id))
  .map((e) => ({ edge: e.id, side: 1 as const }));

/**
 * The street-level driveway at #86: the land behind the sidewalk there is level with it back to the house
 * (`MapDef.terrain.pads`), the survey's terrace running through it otherwise.
 */
export function startDrivePad(level: number): {
  name: string;
  polygon: number[];
  level: number;
  blend: number;
} {
  const corner = (s: number, off: number): number[] => {
    const q = lineAt(s);
    return [q.x - q.tz * off, q.z + q.tx * off];
  };
  return {
    name: 'start driveway',
    polygon: [
      ...corner(225.4, 9),
      ...corner(236.4, 9),
      ...corner(236.4, 20.5),
      ...corner(225.4, 20.5),
    ],
    level,
    blend: 1.5,
  };
}
