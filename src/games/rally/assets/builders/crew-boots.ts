import { BONE, BONES, RIGS, type BodyModel } from './people-body';
import { cellUV, SHOE, SOLE } from './people-parts';
import { normals, solid, type Surf } from './people-surf';

/**
 * Racing boots: slim, a thin sole that turns up at the heel, the upper falling from the ankle to a low toe, a shaft
 * that goes up into the trouser leg. Stacked from level outlines of the foot, so each is one closed skin.
 */

/** Level outlines from the floor up: height, heel and toe (from the ankle, + = forward), width as a share, colour. */
type Level = [number, number, number, number, 'sole' | 'upper' | 'band'];
const LEVELS: Level[] = [
  [0, -0.062, 0.196, 0.9, 'sole'],
  [0.004, -0.068, 0.206, 1, 'sole'],
  [0.014, -0.071, 0.209, 1.02, 'sole'],
  [0.014, -0.068, 0.205, 0.98, 'upper'],
  [0.028, -0.069, 0.205, 0.99, 'upper'],
  [0.041, -0.067, 0.195, 0.94, 'upper'],
  [0.051, -0.064, 0.172, 0.88, 'upper'],
  [0.062, -0.061, 0.14, 0.83, 'upper'],
  [0.075, -0.058, 0.105, 0.79, 'upper'],
  [0.086, -0.057, 0.08, 0.77, 'upper'],
  [0.086, -0.06, 0.082, 0.8, 'band'],
  [0.102, -0.061, 0.058, 0.82, 'band'],
  [0.102, -0.058, 0.055, 0.79, 'upper'],
  [0.12, -0.058, 0.044, 0.78, 'upper'],
  [0.15, -0.056, 0.032, 0.76, 'upper'],
];
/** What the mid-range boot leaves out. */
const FINE = new Set([0, 4, 6, 8, 13]);
/** Half the foot's width along it (heel 0 .. toe 1): heel, waist, ball, toe. */
const WIDTH: [number, number][] = [
  [0, 0.033],
  [0.2, 0.034],
  [0.42, 0.035],
  [0.7, 0.047],
  [0.86, 0.043],
  [1, 0.036],
];
/** Feet turned out (rad). */
const SPLAY = 0.1;

function lerp(table: [number, number][], x: number): number {
  const i = Math.max(
    1,
    table.findIndex(([at]) => at >= x),
  );
  const [[a, p], [b, q]] = [table[i - 1], table[i]];
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return p + (q - p) * t * t * (3 - 2 * t);
}

/** The pair, in the rest frame (pelvis origin) of a model, on the feet and, up the shaft, on the shins. */
export function racingBoots(
  m: BodyModel,
  colors: { upper: string; sole: string; band: string },
  hi: boolean,
): Surf[] {
  const rig = RIGS[m];
  const round = hi ? 22 : 10;
  const levels = LEVELS.filter((_, i) => hi || !FINE.has(i));
  /** The longest outline: every level takes its width from where it is on that. */
  const heel = -0.071;
  const length = 0.28;
  return [1, -1].flatMap((sd) => {
    const foot = sd > 0 ? BONE.footL : BONE.footR;
    const shin = sd > 0 ? BONE.shinL : BONE.shinR;
    const out: Surf[] = [];
    let from = 0;
    while (from < levels.length) {
      const kind = levels[from][4];
      let to = from;
      while (to + 1 < levels.length && levels[to + 1][4] === kind) to++;
      const rows = levels.slice(from, to + 1);
      from = to + 1;
      // The sole is closed under the foot.
      const closed = kind === 'sole';
      const n = rows.length * round + (closed ? 1 : 0);
      const pos = new Float32Array(n * 3);
      const w = new Float32Array(n * BONES);
      const uv = new Float32Array(n * 2);
      const idx: number[] = [];
      const put = (i: number, x: number, y: number, z: number): void => {
        const [s, c] = [Math.sin(SPLAY * sd), Math.cos(SPLAY)];
        pos.set(
          [
            rig.ankleJ[0] * sd + x * c + z * s,
            y - rig.hip,
            rig.ankleJ[2] + z * c - x * s,
          ],
          i * 3,
        );
        const up = Math.min(1, Math.max(0, (y - 0.085) / 0.04));
        w[i * BONES + foot] = 1 - up;
        w[i * BONES + shin] = up;
      };
      rows.forEach(([y, back, front, wide], r) => {
        for (let k = 0; k < round; k++) {
          const a = (k / round) * Math.PI * 2;
          const s = (1 - Math.cos(a)) / 2;
          const z = back + (front - back) * s;
          const on = Math.min(1, Math.max(0, (z - heel) / length));
          // Rounded off at both ends; the big toe's side is the straighter one.
          const end = Math.pow(Math.abs(Math.sin(a)), 0.72);
          const half = lerp(WIDTH, on) * wide * end;
          const inner = -0.007 * sd * on * on;
          const i = r * round + k;
          put(i, Math.sign(Math.sin(a)) * half + inner, y, z);
          const [u, v] = cellUV(
            closed ? SOLE : SHOE,
            s,
            closed ? 0.5 : 0.15 + 0.7 * (y / 0.15),
          );
          uv.set([u, v], i * 2);
          if (r + 1 < rows.length) {
            const j = r * round + ((k + 1) % round);
            idx.push(i, j, i + round, j, j + round, i + round);
          }
        }
      });
      if (closed) {
        const c = n - 1;
        put(c, 0, rows[0][0], 0.06);
        uv.set(cellUV(SOLE, 0.5, 0.5), c * 2);
        for (let k = 0; k < round; k++) idx.push(c, (k + 1) % round, k);
      }
      const surf: Surf = {
        n,
        idx,
        a: {
          pos,
          nor: new Float32Array(n * 3),
          w,
          arm: new Float32Array(n),
          leg: new Float32Array(n).fill(1),
          uv,
          color: solid(n, colors[kind]),
        },
      };
      surf.a.nor = normals(surf);
      // Whichever way round the outline runs: faces outwards.
      let sum = 0;
      for (let i = 0; i < round; i++)
        sum += (pos[i * 3] - rig.ankleJ[0] * sd) * surf.a.nor[i * 3];
      if (sum < 0) {
        for (let q = 0; q < idx.length; q += 3)
          [idx[q + 1], idx[q + 2]] = [idx[q + 2], idx[q + 1]];
        surf.a.nor = normals(surf);
      }
      out.push(surf);
    }
    return out;
  });
}
