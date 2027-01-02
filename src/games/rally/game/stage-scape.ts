/**
 * The picked stage round the car on the car select, as light as a picture: the land past a few metres is one strip taken
 * all round from a spot on the stage's own road (scripts/rally/scapes.mjs), on a mesh at the distance each thing stood at,
 * so it shifts as the camera goes round the car; the road and ground under the car are a picture from above on the
 * ground's own shape. Neither holds light: what is baked is how much of the sky's light, and of the sun's at each time of
 * day, every point sends back. The menu's own sun and sky (engine/environment.ts) light them as they light the car.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  Vector4,
  type Texture,
} from 'three';
import type { Environment } from '../engine/environment';
import { gpuMaterial } from '../engine/gpu/switch';
import { addWorldUniforms } from '../engine/world-shading';
import { mapFolder } from '../tools/stage-card';
import type { Season } from '../season';

/** What scripts/rally/scape-pack.py writes next to the pictures. */
interface ScapeData {
  /** The way the car faces (rad, as the stage's road runs there). */
  heading: number;
  /** The strip: taken this high over the ground, from `near` m on, between these angles (deg). */
  eye: number;
  near: number;
  low: number;
  high: number;
  /** The hours its four sun pictures are of. */
  hours: number[];
  /** How much of the sun reaches the car at each (1 = in the open). */
  lit: number[];
  strip: { nx: number; ny: number; far: number; depth: string };
  ground: { half: number; n: number; heights: string };
}

/** The sun pictures hold the root of the share, 1 = this much (scape-pack.py). */
const SUN_RANGE = 3;
/** The ground picture ends, and the strip begins, over this ring (x `near`). */
const RING = [1.02, 1.1];

const words = (s: string): DataView => {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i);
  return new DataView(u.buffer);
};

/** The strip's mesh: a point of the land for every corner of its grid. */
function landGeometry(d: ScapeData): BufferGeometry {
  const { nx, ny, far, depth } = d.strip;
  const z = words(depth);
  const pos = new Float32Array((nx + 1) * (ny + 1) * 3);
  const uv = new Float32Array((nx + 1) * (ny + 1) * 2);
  const index: number[] = [];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const k = j * (nx + 1) + i;
      const r = far ** (z.getUint16((j * nx + (i % nx)) * 2, true) / 65535);
      const az = (i / nx) * Math.PI * 2;
      const el = d.high - (j / ny) * (d.high - d.low);
      pos[k * 3] = Math.sin(az) * r;
      pos[k * 3 + 1] = d.eye + Math.tan((el * Math.PI) / 180) * r;
      pos[k * 3 + 2] = Math.cos(az) * r;
      uv[k * 2] = i / nx;
      uv[k * 2 + 1] = 1 - j / ny;
      if (i < nx && j < ny) {
        const b = k + nx + 1;
        index.push(k, k + 1, b, k + 1, b + 1, b);
      }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** The ground's shape under the car, and the plane its wheels stand on. */
function groundGeometry(d: ScapeData): {
  geometry: BufferGeometry;
  stand: Quaternion;
} {
  const { half, n, heights } = d.ground;
  const h = words(heights);
  const at = (i: number, j: number) => h.getInt16((j * n + i) * 2, true) / 1000;
  const pos = new Float32Array(n * n * 3);
  const uv = new Float32Array(n * n * 2);
  const edge = new Float32Array(n * n);
  const index: number[] = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = ((2 * i) / (n - 1) - 1) * half;
      const z = ((2 * j) / (n - 1) - 1) * half;
      pos.set([x, at(i, j), z], k * 3);
      uv.set([i / (n - 1), 1 - j / (n - 1)], k * 2);
      const r = Math.hypot(x, z) / d.near;
      edge[k] = Math.min(1, Math.max(0, (RING[1] - r) / (RING[1] - RING[0])));
      if (i < n - 1 && j < n - 1)
        index.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setAttribute('scapeEdge', new BufferAttribute(edge, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // (the plane through the ground a wheel base round the spot, then turned to the road)
  const c = (n - 1) / 2;
  const s = Math.max(1, Math.round(1.4 / ((2 * half) / (n - 1))));
  const run = (4 * half * s) / (n - 1);
  const up = new Vector3(
    (at(c - s, c) - at(c + s, c)) / run,
    1,
    (at(c, c - s) - at(c, c + s)) / run,
  ).normalize();
  const fwd = new Vector3(Math.sin(d.heading), 0, Math.cos(d.heading));
  const right = up.clone().cross(fwd).normalize();
  const stand = new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(right, up, right.clone().cross(up)),
  );
  return { geometry, stand };
}

export class StageScape {
  readonly group = new Group();
  /** How the car stands on the road there. */
  readonly stand: Quaternion;
  readonly heading: number;
  private readonly uniforms = {
    uSun: { value: new Vector3() },
    uSky: { value: new Vector3() },
    /** The hour's quarter of the sun pictures: its corner; the sun's light on the land over that on the car. */
    uTile: { value: new Vector4(0, 0.5, 1, 0) },
  };
  private readonly meshes: Mesh[] = [];

  constructor(
    private data: ScapeData,
    private pictures: {
      land: Texture;
      ground: Texture;
      sun: Texture;
      sunGround: Texture;
    },
  ) {
    const { uTile, uSun, uSky } = this.uniforms;
    const land = new MeshBasicMaterial({
      map: pictures.land,
      transparent: true,
      alphaTest: 0.02,
    });
    const landSun = { value: pictures.sun };
    land.onBeforeCompile = (s) => {
      addWorldUniforms(s);
      Object.assign(s.uniforms, { uTile, uSun, uSky, uSunMap: landSun });
      s.fragmentShader = `uniform vec4 uTile;\nuniform vec3 uSun, uSky;\nuniform sampler2D uSunMap;\n${s.fragmentShader.replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
	float scapeSun = texture2D( uSunMap, vMapUv * 0.5 + uTile.xy ).r;
	diffuseColor.rgb *= uSky + uSun * ( scapeSun * scapeSun * ${SUN_RANGE.toFixed(2)} );`,
      )}`;
    };
    gpuMaterial(land, 'scape land', {
      uniforms: { uTile, uSun, uSky, uSunMap: landSun },
      range: SUN_RANGE,
    });
    const ground = new MeshStandardMaterial({
      map: pictures.ground,
      roughness: 0.95,
      metalness: 0,
      transparent: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const groundSun = { value: pictures.sunGround };
    ground.onBeforeCompile = (s) => {
      addWorldUniforms(s);
      Object.assign(s.uniforms, { uTile, uSunMap: groundSun });
      s.vertexShader = `attribute float scapeEdge;\nvarying float vScapeEdge;\n${s.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\n\tvScapeEdge = scapeEdge;',
      )}`;
      s.fragmentShader = `uniform vec4 uTile;\nuniform sampler2D uSunMap;\nvarying float vScapeEdge;\n${s.fragmentShader
        .replace(
          '#include <map_fragment>',
          '#include <map_fragment>\n\tdiffuseColor.a = vScapeEdge;',
        )
        .replace(
          '#include <lights_fragment_end>',
          /* glsl */ `#include <lights_fragment_end>
	float scapeSun = texture2D( uSunMap, vMapUv * 0.5 + uTile.xy ).r;
	scapeSun *= scapeSun * uTile.z * ${SUN_RANGE.toFixed(2)};
	reflectedLight.directDiffuse *= scapeSun;
	reflectedLight.directSpecular *= scapeSun;`,
        )}`;
    };
    gpuMaterial(ground, 'scape ground', {
      uniforms: { uTile, uSunMap: groundSun },
      range: SUN_RANGE,
    });
    const shape = groundGeometry(data);
    this.stand = shape.stand;
    this.heading = data.heading;
    const far = new Mesh(landGeometry(data), land);
    far.name = 'scape land';
    // (see-through at its edges, so after the sky; the car's glass and its shadow patch come after both)
    far.renderOrder = -2;
    far.frustumCulled = false;
    const near = new Mesh(shape.geometry, ground);
    near.name = 'scape ground';
    near.renderOrder = -1;
    near.receiveShadow = true;
    this.meshes.push(far, near);
    this.group.add(far, near);
  }

  get textures(): Texture[] {
    return Object.values(this.pictures);
  }

  /** The light of `env` on it: every frame (its sky light arrives a little later than the rest). */
  light(env: Environment): void {
    const { uSun, uSky, uTile } = this.uniforms;
    const { sun, probe, hemi } = env;
    uSun.value
      .set(sun.color.r, sun.color.g, sun.color.b)
      .multiplyScalar(sun.intensity / Math.PI / this.lit(env));
    if (probe.intensity > 0) {
      // (the probe's light on a level floor: three's shGetIrradianceAt at (0, 1, 0))
      const c = probe.sh.coefficients;
      uSky.value
        .copy(c[0])
        .multiplyScalar(0.886227)
        .addScaledVector(c[1], 2 * 0.511664)
        .addScaledVector(c[6], -0.247708)
        .addScaledVector(c[8], -0.429043)
        .multiplyScalar(probe.intensity / Math.PI);
    } else
      uSky.value
        .set(hemi.color.r, hemi.color.g, hemi.color.b)
        .multiplyScalar(hemi.intensity / Math.PI);
    const k = this.slot(env);
    uTile.value.set((k % 2) / 2, k < 2 ? 0.5 : 0, 1 / this.lit(env), 0);
  }

  /** The sun picture nearest to the hour of `env`. */
  private slot(env: Environment): number {
    const gaps = this.data.hours.map((h) => Math.abs(h - (env.hour ?? 12)));
    return gaps.indexOf(Math.min(...gaps));
  }

  /** The share of the sun the car gets there (trees, walls): the caller dims the scene's sun to it, the land does not. */
  lit(env: Environment): number {
    return this.data.lit[this.slot(env)];
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.meshes) {
      m.geometry.dispose();
      (m.material as MeshBasicMaterial).dispose();
    }
    for (const t of Object.values(this.pictures)) t.dispose();
  }
}

/** The scape of a stage in a season, whole; null when it has none (not baked). */
export async function loadStageScape(
  mapId: string,
  stageId: string,
  season: Season,
  anisotropy: number,
): Promise<StageScape | null> {
  const dir = mapFolder(mapId);
  const picture = async (name: string, srgb: boolean): Promise<Texture> => {
    const url = await import(`../maps/${dir}/scape/${name}.webp`);
    const t = await new TextureLoader().loadAsync(
      (url.default ?? url) as string,
    );
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    return t;
  };
  try {
    const [json, land, ground, sun, sunGround] = await Promise.all([
      import(`../maps/${dir}/scape/${stageId}.json`),
      picture(`${stageId}-${season}`, true),
      picture(`${stageId}-${season}-ground`, true),
      picture(`${stageId}-sun`, false),
      picture(`${stageId}-sun-ground`, false),
    ]);
    land.wrapS = RepeatWrapping;
    for (const t of [land, sun, sunGround]) {
      t.generateMipmaps = false;
      t.minFilter = LinearFilter;
    }
    ground.anisotropy = anisotropy;
    return new StageScape((json.default ?? json) as ScapeData, {
      land,
      ground,
      sun,
      sunGround,
    });
  } catch (e) {
    if (import.meta.env.DEV)
      console.warn(`[stage scape] ${stageId} ${season}: none`, e);
    return null;
  }
}
