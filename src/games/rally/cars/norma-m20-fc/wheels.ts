import {
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Path,
  Shape,
  Vector2,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Norma M20 FC wheels: 13" forged centre-lock racing rim - a wide barrel, ten slim spokes and one big hex nut on the
 * hub instead of a ring of wheel bolts. (The tyre is cars/shared/tyre-mesh.ts.)
 * Wheel space: axis X, outer face towards +X (same as `buildWheelGeometries`).
 */

const RIM_R = 0.165; // 13" rim
const SPOKES = 10;
const SPOKE_HALF = 0.011; // half a spoke's width
const HUB_R = 0.05;

const nonIndexed = (g: BufferGeometry): BufferGeometry => {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  return out;
};

/** A turned part on the axle: `sides` round, from x0 to x1, radius r0 at x0 and r1 at x1. */
function turned(
  x0: number,
  x1: number,
  r0: number,
  r1: number,
  sides: number,
): BufferGeometry {
  const g = new CylinderGeometry(r1, r0, x1 - x0, sides);
  g.rotateZ(-Math.PI / 2);
  g.translate((x0 + x1) / 2, 0, 0);
  return nonIndexed(g);
}

function buildRim(W: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const half = W * 0.5;
  const face = half * 0.42;
  // Barrel: a closed section (outer skin, then the inner skin back), so it is solid from every angle.
  const skin: [number, number][] = [
    [RIM_R + 0.012, -half * 0.86],
    [RIM_R + 0.012, -half * 0.8],
    [RIM_R - 0.002, -half * 0.72],
    [RIM_R - 0.014, -half * 0.4],
    [RIM_R - 0.014, half * 0.4],
    [RIM_R - 0.002, half * 0.72],
    [RIM_R + 0.012, half * 0.8],
    [RIM_R + 0.012, half * 0.86],
  ];
  const inner = RIM_R - 0.019;
  const section = [
    ...skin,
    [inner, half * 0.86],
    [inner, -half * 0.86],
    skin[0],
  ];
  const barrel = new LatheGeometry(
    section.map(([r, a]) => new Vector2(r, a)),
    32,
  );
  barrel.rotateZ(-Math.PI / 2);
  parts.push(nonIndexed(barrel));

  // Spokes: one plate from the hub to the barrel with a window cut between each pair of spokes.
  const plate = new Shape();
  plate.absarc(0, 0, inner + 0.002, 0, Math.PI * 2, false);
  const r0 = HUB_R + 0.012;
  const r1 = inner - 0.012;
  const step = (Math.PI * 2) / SPOKES;
  for (let i = 0; i < SPOKES; i++) {
    const a = i * step;
    const d0 = Math.asin(SPOKE_HALF / r0);
    const d1 = Math.asin(SPOKE_HALF / r1);
    const w = new Path();
    w.absarc(0, 0, r1, a + d1, a + step - d1, false);
    w.absarc(0, 0, r0, a + step - d0, a + d0, true);
    w.closePath();
    plate.holes.push(w);
  }
  const spokes = new ExtrudeGeometry(plate, {
    depth: 0.018,
    bevelEnabled: false,
    curveSegments: 6,
  });
  spokes.rotateY(Math.PI / 2);
  spokes.translate(face, 0, 0);
  parts.push(nonIndexed(spokes));

  // Hub boss, then the centre lock: collar, hex nut and the end of the axle with its retaining clip.
  const x = face + 0.018;
  parts.push(turned(x, x + 0.016, HUB_R, 0.043, 24));
  parts.push(turned(x + 0.016, x + 0.022, 0.039, 0.037, 24));
  parts.push(turned(x + 0.022, x + 0.046, 0.031, 0.029, 6));
  parts.push(turned(x + 0.046, x + 0.054, 0.017, 0.015, 16));
  parts.push(turned(x + 0.049, x + 0.052, 0.021, 0.021, 16));

  // Brake disc behind the spokes.
  parts.push(turned(-0.032, -0.008, RIM_R * 0.84, RIM_R * 0.84, 28));

  const rim = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return rim;
}

export function buildNormaWheel(
  _radius: number,
  width: number,
): { tire: BufferGeometry; rim: BufferGeometry; caliper: BufferGeometry } {
  // Four-piston caliper: a curved block over the disc's edge, inside the barrel.
  const arc = (28 * Math.PI) / 180;
  const block = new Shape();
  block.absarc(0, 0, 0.143, -arc, arc, false);
  block.absarc(0, 0, 0.086, arc, -arc, true);
  block.closePath();
  const caliper = new ExtrudeGeometry(block, {
    depth: 0.07,
    bevelEnabled: false,
    curveSegments: 8,
  });
  caliper.rotateY(Math.PI / 2);
  caliper.translate(-0.045, 0, 0);
  return {
    // The tyre is built by cars/shared/tyre-mesh.ts (the compound's 13" size): only the rim + caliper live here.
    tire: new BufferGeometry(),
    rim: buildRim(width),
    caliper,
  };
}
