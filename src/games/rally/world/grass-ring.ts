/**
 * Grass ring (trial, `?ring=1`, or `?ring=<radius m>`): a camera-centred carpet of grass tufts in ONE instanced draw. The
 * ring is a toroidal grid of cells (SPACING m): a slot is rewritten only when the camera has moved on so far that its
 * cell left the window, so driving costs one row and one column of slots per cell crossed (no chunk streaming, no
 * instances behind the car or far off the road). A cell grows a tuft where the ground is grass (the terrain's own splat
 * weight: roads, tracks, crops and gardens stay bare), off the scatter's bald spots, with the meadow colour drifts
 * (`meadowPatch`) as a per-instance tint. It adds to the scatter's grass: raise the carpet with `?ring=` and thin the
 * scatter with `?grassx=0.4` to compare the placement costs.
 */
import {
  type BufferGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  type Material,
  Quaternion,
  Vector3,
} from 'three';
import { hash3 } from '../../../shared/rng';
import { getMaterial, type MaterialId } from '../engine/materials';
import { urlParam } from '../engine/url-param';
import {
  dryGrass,
  grassTuft,
  springGrass,
} from '../assets/builders/vegetation';
import { meadowPatch } from './meadow-patches';
import { newRoadQuery } from './road';
import type { World } from './world';

const RING = Number(urlParam('ring') ?? 0) || 0;
/** Ring radius (m): `?ring=1` is the default 24 m. */
export const GRASS_RING_RADIUS = RING <= 0 ? 0 : RING === 1 ? 24 : RING;
const SPACING = 0.75;

type Kind = 'green' | 'dry' | 'spring';
const BUILD = { green: grassTuft, dry: dryGrass, spring: springGrass };
const MATERIAL: Record<Kind, MaterialId> = {
  green: 'foliage_card',
  dry: 'foliage_card_dry',
  spring: 'foliage_card_spring',
};

/**
 * The grass kind of the ring: the season's spring green in spring, else by the map's meadow colour (a yellow-brown tint
 * = dry grass), else the green tufts.
 */
function dominantKind(world: World, season: string): Kind {
  if (season === 'spring') return 'spring';
  const tint = world.map.environment.groundTint?.grass;
  if (!tint) return 'green';
  const c = new Color(tint);
  return c.r > c.g * 0.85 ? 'dry' : 'green';
}

export class GrassRing {
  readonly mesh: InstancedMesh;
  private n: number;
  private cellX: Int32Array;
  private cellZ: Int32Array;
  private lastCx = Number.NaN;
  private lastCz = Number.NaN;
  private q = newRoadQuery();
  private nor = new Vector3();
  private splat = new Float32Array(4);
  private patch = [1, 1, 1, 0.5];
  private m = new Matrix4();
  private pos = new Vector3();
  private quat = new Quaternion();
  private scl = new Vector3();
  private up = new Vector3(0, 1, 0);
  private col = new Color();
  /** Slots filled / emptied by the last update (stats). */
  filled = 0;

  constructor(
    private world: World,
    season: string,
  ) {
    this.n = Math.ceil((GRASS_RING_RADIUS * 2) / SPACING / 2) * 2;
    const slots = this.n * this.n;
    const kind = dominantKind(world, season);
    const part = BUILD[kind]({ seed: 4242, variant: 0, lod: 1 }).parts[0];
    this.mesh = new InstancedMesh(
      part.geometry as BufferGeometry,
      getMaterial(MATERIAL[kind]) as Material,
      slots,
    );
    this.mesh.name = 'grass ring';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.cellX = new Int32Array(slots).fill(0x7fffffff);
    this.cellZ = new Int32Array(slots).fill(0x7fffffff);
    this.scl.set(0, 0, 0);
    this.m.compose(this.pos, this.quat, this.scl);
    for (let i = 0; i < slots; i++) this.mesh.setMatrixAt(i, this.m);
    this.mesh.setColorAt(0, this.col.setRGB(1, 1, 1));
  }

  /** Rewrite the slots whose cell left the window around `focus`. */
  update(focus: Vector3): void {
    const cx = Math.floor(focus.x / SPACING);
    const cz = Math.floor(focus.z / SPACING);
    if (cx === this.lastCx && cz === this.lastCz) return;
    this.lastCx = cx;
    this.lastCz = cz;
    const n = this.n;
    const half = n / 2;
    const x0 = cx - half;
    const z0 = cz - half;
    let changed = false;
    for (let j = 0; j < n; j++) {
      const iz = z0 + ((((j - z0) % n) + n) % n);
      for (let i = 0; i < n; i++) {
        const ix = x0 + ((((i - x0) % n) + n) % n);
        const s = j * n + i;
        if (this.cellX[s] === ix && this.cellZ[s] === iz) continue;
        this.cellX[s] = ix;
        this.cellZ[s] = iz;
        this.fill(s, ix, iz);
        changed = true;
      }
    }
    if (changed) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  private fill(s: number, ix: number, iz: number): void {
    const w = this.world;
    const h1 = hash3(ix, iz, 1, 77) / 4294967296;
    const h2 = hash3(ix, iz, 2, 77) / 4294967296;
    const h3 = hash3(ix, iz, 3, 77) / 4294967296;
    const x = (ix + 0.1 + 0.8 * h1) * SPACING;
    const z = (iz + 0.1 + 0.8 * h2) * SPACING;
    const empty = () => {
      this.scl.set(0, 0, 0);
      this.m.compose(this.pos.set(x, 0, z), this.quat.identity(), this.scl);
      this.mesh.setMatrixAt(s, this.m);
    };
    if (w.scatter.baldAt(x, z)) return empty();
    const q = w.road.query(x, z, this.q);
    const dist = q.found ? q.distance : Infinity;
    const hw = q.found ? q.halfWidth : 0;
    if (dist - hw < 0.5) return empty();
    const y = w.heightfield.height(x, z);
    w.heightfield.normal(x, z, this.nor);
    if (this.nor.y < 0.88) return empty();
    w.gen.splat(x, z, 1 - this.nor.y, dist, hw, this.splat);
    if (this.splat[0] < 0.75) return empty();
    const scale = 0.75 + 0.6 * h3;
    this.scl.set(scale, scale, scale);
    this.quat.setFromAxisAngle(this.up, h3 * 6.2832 * 7.0);
    this.m.compose(this.pos.set(x, y - 0.03, z), this.quat, this.scl);
    this.mesh.setMatrixAt(s, this.m);
    meadowPatch(x, z, 1, this.patch);
    const j = 0.9 + 0.2 * h1;
    this.mesh.setColorAt(
      s,
      this.col.setRGB(this.patch[0] * j, this.patch[1] * j, this.patch[2] * j),
    );
    this.filled++;
  }
}
