import { roundedPoly, type P2, type V3 } from '../shared/mesh-kit';
import type { Seam } from '../shared/panel-gaps';
import * as B from './blueprint';

/** The Zastava's shut lines (cars/shared/panel-gaps.ts): doors, bonnet, hatch and filler flap. */

/** The scuttle's rear edge at x: the bonnet ends just ahead of it. */
export const scuttle = (x: number) =>
  B.A_PILLAR[0][0] + 0.085 * (1 - (x / 0.71) ** 2);

/** Top of the door frames. */
const FRAME_Y = 1.29;
/** The door gaps are wider than the bonnet's and hatch's: half the extra (m). */
const DOOR_WIDE = 0.0016;
/** How far the rear door's lines run into the front door's gap. */
const T_LAP = 0.01;
/** The hatch's lower corners: half width, height. */
const HATCH_X = 0.605;
const HATCH_Y = 0.714;

/** Does the line turn enough at `b` to be worth rounding (over 20 degrees)? */
const turns = (a: P2, b: P2, c: P2) => {
  const t =
    Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
  return Math.cos(t) < Math.cos(Math.PI / 9);
};

/** An open line with its sharp inner corners rounded by `r`; gentle bends stay single points. */
function rounded(pts: P2[], r: number): P2[] {
  const out: P2[] = [pts[0]];
  for (let i = 1; i + 1 < pts.length; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    if (turns(a, b, c)) out.push(...roundedPoly([a, b, c], r, 4).slice(5, 10));
    else out.push(b);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** z of a line `off` metres behind the A pillar, at height y. */
const aLine = (y: number, off: number) => {
  const [a0, a1] = B.A_PILLAR;
  return a0[0] + ((a1[0] - a0[0]) * (y - a0[1])) / (a1[1] - a0[1]) - off;
};

/**
 * Front door with its rear edge at `rear` (z, y); the frame runs up beside the A pillar and along the roof rail.
 * Listed from the foot of its rear edge to the head, so the rounding leaves both square: the gaps meet the rear
 * door's in a T.
 */
const frontDoor = (rear: number, bottom = B.DOOR_BOTTOM): P2[] => [
  [rear, bottom],
  [B.SEAM_FRONT, bottom],
  [B.SEAM_FRONT, 0.86],
  [aLine(0.9, 0.105), 0.9],
  [aLine(FRAME_Y, 0.11), FRAME_Y],
  [rear, FRAME_Y],
];
/** Body side: (z, y). */
const DOORS: P2[][] = [
  frontDoor(B.SEAM_MID),
  // Rear door: its rear edge follows the C pillar, then the wheel arch.
  // Its top and bottom start and end a little past that gap, to close the T.
  [
    [B.SEAM_MID + T_LAP, FRAME_Y],
    [B.SEAM_MID, FRAME_Y],
    [-1.1, FRAME_Y + 0.004],
    [-1.135, FRAME_Y - 0.03],
    ...B.SEAM_REAR,
    [B.SEAM_MID, B.DOOR_BOTTOM],
    [B.SEAM_MID + T_LAP, B.DOOR_BOTTOM],
  ],
];
const FILLER: P2[] = [
  [-1.81, 0.585],
  [-1.81, 0.695],
  [-1.955, 0.695],
  [-1.955, 0.585],
];

/** Top surfaces: (z, x). The bonnet's sides run along the wing tops and flare out at the scuttle. */
const bonnetSide = (s: number): P2[] => [
  [B.Z_TIP + 0.01, 0.6 * s],
  [0.78, 0.605 * s],
  [scuttle(0.63) + 0.066, 0.63 * s],
];
const bonnetRear: P2[] = Array.from({ length: 13 }, (_, i): P2 => {
  const x = -0.63 + i * 0.105;
  return [scuttle(x) + 0.07, x];
});
/** The hatch's right side from the lip up (z, x): these widths look straight from behind past the rear window. */
const hatchSide: P2[] = [
  // Straight down to the lip: the sides run on into the tail face without a step.
  [B.Z_TAIL - 0.03, HATCH_X],
  [-2.085, HATCH_X],
  [-1.9, 0.61],
  [-1.8, 0.614],
  [-1.72, 0.619],
  [-1.66, 0.615],
  [-1.6, 0.61],
  [-1.5, 0.605],
  [-1.4, 0.601],
  [-1.26, 0.58],
  [-1.215, 0.535],
];
const hatchTop: P2[] = [
  ...hatchSide,
  [-1.2, 0],
  ...hatchSide.map(([z, x]): P2 => [z, -x]).reverse(),
];

/** The hatch's lower edge: across the tail at the height of the lamp tops, up to the lip at both ends. (x, y). */
const hatchBottom: P2[] = [
  [-HATCH_X, 0.78],
  [-HATCH_X, HATCH_Y],
  [HATCH_X, HATCH_Y],
  [HATCH_X, 0.78],
];

/** The bonnet's front edge on the Rally Edition: across the nose face, a strip above the grille. (x, y). */
const BONNET_Y = 0.741;
const bonnetFront: P2[] = [
  [-0.6, 0.8],
  [-0.6, BONNET_Y],
  [0.6, BONNET_Y],
  [0.6, 0.8],
];

/** `rally`: two doors, a bonnet that ends above the grille; the wide rear arches cover the filler flap. */
export function zastavaSeams(rally = false): Seam[] {
  const side = (s: number, path: P2[], closed = false): Seam => ({
    path,
    closed,
    plane: ([, y, z]) => [z, y],
    // The whole flank, whatever it faces: the lines cross the shoulder's rounding onto the door frames.
    on: ([x]) => x * s > 0.45,
  });
  const top = (path: P2[]): Seam => ({
    path,
    plane: ([x, , z]) => [z, x],
    // The strips of the nose and tail faces under the lips too: the bonnet's and hatch's sides carry on down them.
    on: ([, y, z], [, ny]) =>
      (y > (rally && z > B.Z_TIP - 0.03 ? BONNET_Y + 0.012 : 0.6) &&
        (ny > 0.3 || z > B.Z_TIP - 0.03)) ||
      (y > 0.73 && z < B.Z_TAIL + 0.03),
  });
  const tail: Seam = {
    path: rounded(hatchBottom, 0.015),
    plane: ([x, y]) => [x, y],
    // The tail face only: the hatch's sloped skin would have the line run up it.
    on: ([, y, z], [, , nz]) => y > 0.66 && z < B.Z_TAIL + 0.06 && nz < -0.7,
  };
  return [
    ...[1, -1].flatMap((s) => [
      {
        ...side(
          s,
          rally
            ? roundedPoly(
                frontDoor(B.TWO_DOOR.seam, B.TWO_DOOR.bottom),
                0.035,
                4,
              )
            : rounded(DOORS[0], 0.035),
          true,
        ),
        wide: DOOR_WIDE,
      },
      ...(rally
        ? []
        : [{ ...side(s, rounded(DOORS[1], 0.02)), wide: DOOR_WIDE }]),
      top(bonnetSide(s)),
    ]),
    // Filler flap on the left rear wing.
    ...(rally
      ? [
          {
            path: rounded(bonnetFront, 0.012),
            plane: ([x, y]: V3): P2 => [x, y],
            on: ([, y, z]: V3, [, , nz]: V3) =>
              y > 0.7 && z > B.Z_TIP - 0.05 && nz > 0.7,
          },
        ]
      : [side(1, roundedPoly(FILLER, 0.02, 3), true)]),
    top(bonnetRear),
    top(rounded(hatchTop, 0.04)),
    tail,
  ];
}
