/**
 * Shell turf (trial, `?shells=<layers>`, off by default): a dense low carpet of blades drawn as a few thin shells of the
 * near ground tiles, pushed up along the vertical, so the verge and the meadow read as a continuous turf under the
 * grass cards. One instanced draw per near LOD0 tile (`gl_InstanceID` = the shell); each shell keeps the pixels whose
 * blade is taller than the shell (a cone per blade cell: wide at the root, a point at the tip), only where the ground
 * is grass (the tile's `splat` grass weight), so roads, dirt and bald spots stay bare. It costs no scatter instances
 * and no texture slot; the price is the shell count times the tile's triangles and the near overdraw.
 */
import {
  type BufferGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  type Vector3,
} from 'three';
import { urlParam } from '../engine/url-param';
import { groundLitCard } from '../engine/world-shading';

/** Shells per tile (0 = off); `?shells=6`. */
export const TURF_SHELLS = Math.max(
  0,
  Math.min(16, Number(urlParam('shells') ?? 0) | 0),
);
/** Turf height (m) and the distance (m) it fades out by. */
const TURF_HEIGHT = Number(urlParam('turfh') ?? 0.16) || 0.16;
const TURF_FAR = 45;
/** Tiles further than this from the focus draw no shells (metres from the tile's centre; a tile is a chunk wide). */
const TILE_REACH = TURF_FAR + 50;

const uniforms = {
  uTurfLayers: { value: Math.max(1, TURF_SHELLS) },
  uTurfHeight: { value: TURF_HEIGHT },
  uTurfFar: { value: TURF_FAR },
  uTurfRoot: { value: new Color(0.03, 0.05, 0.015) },
  uTurfTip: { value: new Color(0.1, 0.14, 0.04) },
};

/** The turf's root and tip colours (linear), from the map's grass. */
export function setTurfColours(root: Color, tip: Color): void {
  uniforms.uTurfRoot.value.copy(root);
  uniforms.uTurfTip.value.copy(tip);
}

let material: MeshLambertMaterial | undefined;

function turfMaterial(): MeshLambertMaterial {
  if (material) return material;
  const m = new MeshLambertMaterial({ color: 0xffffff });
  groundLitCard(m, 'turf-shell', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 splat;
        uniform float uTurfLayers;
        uniform float uTurfHeight;
        uniform float uTurfFar;
        varying float vTurfLayer;
        varying float vTurfGrass;
        varying float vTurfDist;
        varying vec2 vTurfW;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 turfW = (modelMatrix * vec4(position, 1.0)).xyz;
        vTurfLayer = (float(gl_InstanceID) + 1.0) / uTurfLayers;
        vTurfGrass = splat.x;
        vTurfDist = distance(turfW, cameraPosition);
        vTurfW = turfW.xz;
        transformed.y += uTurfHeight * vTurfLayer * (1.0 - smoothstep(uTurfFar * 0.55, uTurfFar, vTurfDist));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uTurfRoot;
        uniform vec3 uTurfTip;
        uniform float uTurfFar;
        varying float vTurfLayer;
        varying float vTurfGrass;
        varying float vTurfDist;
        varying vec2 vTurfW;
        float turfHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (vTurfDist > uTurfFar) discard;
        // Blades: a 4 cm cell grid, each blade a cone of its own height (a coarse clump term makes the tops uneven).
        vec2 tc = vTurfW * 24.0;
        vec2 cellId = floor(tc);
        float tall = mix(turfHash(cellId), turfHash(floor(vTurfW * 2.5) + 7.0), 0.35);
        float hgt = (0.35 + 0.65 * tall) * smoothstep(0.15, 0.7, vTurfGrass);
        float t = vTurfLayer / max(hgt, 0.001);
        vec2 off = vec2(turfHash(cellId + 3.1), turfHash(cellId + 9.7)) * 0.4 + 0.3;
        if (t > 1.0 || length(fract(tc) - off) > 0.55 * (1.0 - t)) discard;
        diffuseColor.rgb = mix(uTurfRoot, uTurfTip, vTurfLayer) * (0.85 + 0.3 * turfHash(cellId + 1.3));`,
      );
  });
  m.name = 'turf shell';
  material = m;
  return m;
}

/** The shells of the near ground tiles. */
export class TurfShells {
  private shells = new Map<Mesh, InstancedMesh>();
  private ident = new Matrix4();

  /** Give a tile mesh its shells (LOD0) or take them off (coarser), after its geometry changed. */
  attach(tile: Mesh, lod0: boolean): void {
    if (!TURF_SHELLS) return;
    const had = this.shells.get(tile);
    if (!lod0) {
      if (had) {
        tile.remove(had);
        this.shells.delete(tile);
      }
      return;
    }
    if (had) {
      had.geometry = tile.geometry as BufferGeometry;
      return;
    }
    const shell = new InstancedMesh(tile.geometry, turfMaterial(), TURF_SHELLS);
    for (let i = 0; i < TURF_SHELLS; i++) shell.setMatrixAt(i, this.ident);
    shell.instanceMatrix.needsUpdate = true;
    shell.castShadow = false;
    shell.receiveShadow = true;
    shell.frustumCulled = true;
    shell.name = 'turf shells';
    tile.add(shell);
    this.shells.set(tile, shell);
  }

  /** Shells only on the tiles near the focus. */
  update(focus: Vector3): void {
    for (const [tile, shell] of this.shells) {
      const p = tile.position;
      const g = tile.geometry.boundingSphere;
      const cx = p.x + (g?.center.x ?? 0);
      const cz = p.z + (g?.center.z ?? 0);
      const r = g?.radius ?? 40;
      shell.visible =
        Math.hypot(cx - focus.x, cz - focus.z) < r + TILE_REACH - 50;
    }
  }

  forget(tile: Mesh): void {
    this.shells.delete(tile);
  }
}
