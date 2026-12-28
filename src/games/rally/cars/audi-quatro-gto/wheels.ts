import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  Shape,
  Vector2,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Audi Quattro GTO wheels: very wide centre-lock rims behind white turbofan covers - one smooth, deep bowl from the rolled
 * lip down to a flange with six screws and an open eye, the dark gold hub far inside - that draw cooling air over the
 * brakes. The colours are in the mesh (`COLOR_0`). Drawn for the 18 in size and scaled to the fitted rim.
 * Wheel space: axis X, outer face towards +X (same as `buildWheelGeometries`).
 */

const RIM_R = 0.2286; // 18" rim, the size the profile below is drawn for
const WHITE = 0xe2e1dc;
const DARK = 0x16171a;
const GOLD = 0x6d5226;
const STEEL = 0x8b8e93;
const FINS = 12;
/** The bowl of the cover: radius at the lip and at the flange, and how far the flange lies behind the lip. */
const BOWL = { outer: 0.212, inner: 0.092, depth: 0.082 };
const EYE = 0.058;
const DISC = 0.026;

/** Where the flange round the eye lies on a rim `width` wide. */
const flangeAt = (width: number): number =>
  (width / 2) * 0.9 - 0.004 - BOWL.depth;

/** The brake disc's outer face: behind the hub, which sits further in on a narrow rim. */
const discAt = (width: number): number =>
  Math.min(-0.004, flangeAt(width) - 0.056);

function coloured(g: BufferGeometry, hex: number): BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  const c = new Color(hex);
  const n = out.getAttribute('position').count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(data, i * 3);
  out.setAttribute('color', new Float32BufferAttribute(data, 3));
  return out;
}

/** A turned skin from [radius, x] points, wound so its outside faces out when x rises along the list. */
function lathe(points: [number, number][], hex: number): BufferGeometry[] {
  // One lathe per straight run: the steps of the disc stay crisp.
  return points.slice(1).map((b, i) => {
    const a = points[i];
    const g = new LatheGeometry(
      [new Vector2(a[0], a[1]), new Vector2(b[0], b[1])],
      48,
    );
    g.rotateZ(-Math.PI / 2);
    return coloured(g, hex);
  });
}

/** A turned skin with one smooth shading along the whole curve (points as in `lathe`). */
function smoothLathe(points: [number, number][], hex: number): BufferGeometry {
  const g = new LatheGeometry(
    points.map(([r, x]) => new Vector2(r, x)),
    72,
  );
  g.rotateZ(-Math.PI / 2);
  return coloured(g, hex);
}

/** The bowl's section from the lip in to the flange: steep under the lip, flattening toward the eye. */
function bowlSection(x0: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const r = BOWL.outer + (BOWL.inner - BOWL.outer) * t;
    out.push([r, x0 - BOWL.depth * (1 - (1 - t) ** 1.75)]);
  }
  return out;
}

/** A turned part on the axle: from x0 to x1, radius r0 at x0 and r1 at x1. */
function turned(
  x0: number,
  x1: number,
  r0: number,
  r1: number,
  sides: number,
  hex: number,
): BufferGeometry {
  const g = new CylinderGeometry(r1, r0, x1 - x0, sides);
  g.rotateZ(-Math.PI / 2);
  g.translate((x0 + x1) / 2, 0, 0);
  return coloured(g, hex);
}

function buildRim(W: number, scale: number): BufferGeometry {
  const half = W / 2;
  const out = half * 0.9;
  const lip = RIM_R + 0.012;
  const flange = flangeAt(W);
  const disc = discAt(W);
  const parts: BufferGeometry[] = [
    // Barrel, with the tyre's seats.
    ...lathe(
      [
        [RIM_R - 0.03, -out],
        [lip, -out],
        [lip, -out + 0.008],
        [RIM_R - 0.004, -half * 0.76],
        [RIM_R - 0.018, -half * 0.5],
        [RIM_R - 0.018, half * 0.5],
        [RIM_R - 0.004, half * 0.76],
        [lip, out - 0.008],
        [lip, out],
      ],
      STEEL,
    ),
    // The barrel seen from inside the car.
    ...lathe(
      [
        [RIM_R - 0.03, half * 0.2],
        [RIM_R - 0.03, -out],
      ],
      DARK,
    ),
    // Turbofan cover: the rolled lip, the bowl, the flange round the eye and the throat behind it.
    smoothLathe(
      [
        [lip, out - 0.004],
        [lip + 0.0005, out],
        [lip - 0.002, out + 0.0035],
        [lip - 0.007, out + 0.0045],
        [BOWL.outer + 0.007, out + 0.0035],
        [BOWL.outer + 0.003, out + 0.001],
        [BOWL.outer, out - 0.004],
      ],
      WHITE,
    ),
    smoothLathe(bowlSection(out - 0.004), WHITE),
    ...lathe(
      [
        [BOWL.inner, flange],
        [BOWL.inner - 0.001, flange + 0.0025],
        [EYE + 0.003, flange + 0.0025],
        [EYE, flange],
        [EYE - 0.001, flange - 0.012],
      ],
      WHITE,
    ),
    ...lathe(
      [
        [EYE - 0.001, flange - 0.012],
        [EYE - 0.004, flange - 0.05],
      ],
      GOLD,
    ),
    // Deep in the eye: dark well, gold centre, one big nut.
    turned(flange - 0.052, flange - 0.05, 0.12, 0.12, 32, DARK),
    turned(flange - 0.05, flange - 0.042, 0.047, 0.044, 28, GOLD),
    turned(flange - 0.042, flange - 0.022, 0.028, 0.026, 6, STEEL),
    turned(flange - 0.022, flange - 0.014, 0.015, 0.013, 16, DARK),
    // Brake disc, seen from the inside.
    turned(disc - DISC, disc, 0.178, 0.178, 32, STEEL),
  ];
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI * 2;
    for (const [x0, x1, r0, r1] of [
      [0.002, 0.004, 0.0058, 0.0058],
      [0.004, 0.0085, 0.0042, 0.0036],
    ]) {
      const g = turned(flange + x0, flange + x1, r0, r1, 10, STEEL);
      g.translate(0, Math.sin(a) * 0.076, Math.cos(a) * 0.076);
      parts.push(g);
    }
  }
  // The fan's blades, just visible in the eye.
  for (let i = 0; i < FINS; i++) {
    const s = new Shape();
    s.moveTo(0.03, -0.0022);
    s.lineTo(0.054, -0.0022);
    s.lineTo(0.054, 0.0022);
    s.lineTo(0.03, 0.0022);
    s.closePath();
    const g = new ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: false });
    g.rotateZ((i / FINS) * Math.PI * 2);
    g.rotateY(Math.PI / 2);
    g.translate(flange - 0.05, 0, 0);
    parts.push(coloured(g, GOLD));
  }
  const rim = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return rim.scale(1, scale, scale);
}

export function buildTurbofanWheel(
  _radius: number,
  width: number,
  barrel = RIM_R,
): { tire: BufferGeometry; rim: BufferGeometry; caliper: BufferGeometry } {
  const scale = barrel / RIM_R;
  // Four-piston caliper over the disc's edge, inside the barrel.
  const arc = (26 * Math.PI) / 180;
  const block = new Shape();
  block.absarc(0, 0, 0.196, -arc, arc, false);
  block.absarc(0, 0, 0.12, arc, -arc, true);
  block.closePath();
  const caliper = new ExtrudeGeometry(block, {
    depth: 0.08,
    bevelEnabled: false,
    curveSegments: 8,
  });
  caliper.rotateY(Math.PI / 2);
  caliper.translate(discAt(width) - DISC / 2 - 0.038, 0, 0);
  caliper.scale(1, scale, scale);
  return {
    // The tyre is built by cars/shared/tyre-mesh.ts: only the rim + caliper live here.
    tire: new BufferGeometry(),
    rim: buildRim(width, scale),
    caliper,
  };
}
