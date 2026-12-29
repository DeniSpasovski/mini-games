/** Types for `glb-meshopt.mjs` (the build's GLB compression), so tests that import it type-check. */
export const MAX_ERROR: {
  POSITION: number;
  NORMAL: number;
  TEXCOORD_0: number;
};
/** Body parts that ship without UVs. */
export const NO_UV: string[];
export function meshoptGlb(input: Uint8Array): Promise<Buffer>;
