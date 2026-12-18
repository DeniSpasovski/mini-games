import type { Noise2D } from '../../../shared/noise';

/**
 * The grass verge's own relief (m), shared by the v2 surveyed roads (v2/relief.ts `vergeAt`) and the v1 stage road
 * (terrain-gen.ts `carveRoad`, `RoadDef.verge`): a low grassy bank in stretches (each side its own), hummocks
 * 1.5 - 3 m across, and a shallow worn scoop on the inside of tight bends. Sized for the 1 m land grid that both the
 * drawn land and the physics read; finer tussocks stay in the ground shader and the grass cards.
 */
export interface VergeShape {
  /** The bank's highest (m), where it stands at all (in stretches tens of metres long). */
  bank: number;
  /** Where along the road it stands: its noise (-1..1) from nothing to full height (lower = longer stretches). */
  bankFrom: [number, number];
  /** Its crest (m past the verge's start) and how far that wanders (m). */
  crest: number;
  crestWander: number;
  /** Its half width (m). */
  bankHalf: number;
  /** Hummocks' amplitude (m). */
  hummocks: number;
  /** The worn scoop inside tight bends: depth (m) and its middle (m out). */
  scoop: number;
  scoopAt: number;
}

/** A forest gravel road's verge (Rattler): the grader's spoil bank grown over just past the edge. */
export const FOREST_VERGE: VergeShape = {
  bank: 0.18,
  bankFrom: [-0.2, 0.4],
  crest: 0.75,
  crestWander: 0.15,
  bankHalf: 0.55,
  hummocks: 0.07,
  scoop: 0.06,
  scoopAt: 0.5,
};

/**
 * A farm road's verge (Ajvatovci): the bank is the ditch's spoil and the plough's headland ridge on the field side of
 * the road ditch, wider and further out; the inside of a tight bend worn down where the ditch was filled in.
 */
export const FIELD_VERGE: VergeShape = {
  bank: 0.25,
  bankFrom: [-0.6, 0.1],
  crest: 2.1,
  crestWander: 0.3,
  bankHalf: 0.8,
  hummocks: 0.11,
  scoop: 0.08,
  scoopAt: 0.3,
};

export const bell = (u: number) => {
  const a = 1 - u * u;
  return a > 0 ? a * a : 0;
};
export const sstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** How tight a bend reads as "tight" for the worn scoop (0 at 90 m radius, 1 at 35 m). */
export const tightBend = (k: number) => sstep(1 / 90, 1 / 35, Math.abs(k));

/**
 * The verge's relief (m) at station `st`, `u` m past the verge's start on `side` (+1 left), the road's curvature `k`
 * (1/m, + = turning left) there. `bankK` scales the bank (0 = none, e.g. village frontages).
 */
export function vergeShape(
  nz: Noise2D,
  st: number,
  u: number,
  side: number,
  k: number,
  s: VergeShape,
  bankK = 1,
): number {
  // the bank: 0 - `bank` m, its crest wandering, in stretches tens of metres long (each side its own)
  const bankH =
    s.bank *
    sstep(s.bankFrom[0], s.bankFrom[1], nz.noise2(st / 26, side * 5.3));
  const crest = s.crest + s.crestWander * nz.noise2(st / 9, side * 2.1);
  let v = bankK > 0 ? bankK * bankH * bell((u - crest) / s.bankHalf) : 0;
  // hummocks: 1.5 - 3 m across
  v += s.hummocks * nz.fbm(st / 2.2, u / 1.6 + side * 11.7, 2);
  // the inside of a tight bend: worn into a shallow scoop where wheels run over the edge
  if (k * side > 0) v -= s.scoop * tightBend(k) * bell((u - s.scoopAt) / 0.6);
  return v;
}
