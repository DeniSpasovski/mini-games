/**
 * The picked stage round the car on the car select, as light as a picture, from a spot on the stage's own road
 * (scripts/rally/scapes.mjs). Two strips taken all round, what stands within a few metres (grass, bushes) and the land behind
 * it, each on a mesh at the distance its things stood at, so they shift as the camera goes round the car; under the car the
 * road and ground from above, on the ground's own shape. None holds light: what is baked is how much of the sky's light,
 * and of the sun's at each time of day, every point sends back. The menu's own sun and sky (engine/environment.ts) light
 * them as they light the car.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  LinearFilter,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  Quaternion,
  RedFormat,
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

/** A strip: of what stands from `near` m on, between these angles (deg), and its distances (log u16). */
interface StripData {
  near: number;
  low: number;
  high: number;
  nx: number;
  ny: number;
  far: number;
  depth: string;
}

/** What scripts/rally/scape-pack.py writes next to the pictures. */
interface ScapeData {
  /** The way the car faces (rad, as the stage's road runs there). */
  heading: number;
  /** The strips' height over the ground (m). */
  eye: number;
  /** The hours its four sun pictures are of. */
  hours: number[];
  /** How much of the sun reaches the car at each (1 = in the open). */
  lit: number[];
  strips: { near: StripData; land: StripData };
  /** The ground picture: half its side, the road's grain: its side (m). */
  ground: { half: number; n: number; detail: number; heights: string };
}

/** The pictures of a scape: `<stage>-<name>`. */
const PICTURES = {
  land: '',
  near: '-near',
  ground: '-ground',
  sunLand: 'sun',
  sunNear: 'sun-near',
  sunGround: 'sun-ground',
  detail: 'detail',
} as const;
type Pictures = Record<keyof typeof PICTURES, Texture>;

/** The sun pictures hold the root of the share, 1 = this much (scape-pack.py). */
const SUN_RANGE = 4;
/** What stands near takes over from the ground picture over this ring round the car (m). */
const RING = [4.8, 6.4];
/**
 * What stands near shows from this far into the view on (x the camera's distance to the car): all of it behind and beside
 * the car, nothing in front of it. It turns on past the edge of the picture.
 */
const BEHIND = [0.7, 0.87];

const words = (s: string): DataView => {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i);
  return new DataView(u.buffer);
};

/** A strip's mesh: a point of the land for every corner of its grid. */
function stripGeometry(d: StripData, eye: number): BufferGeometry {
  const { nx, ny, far, depth } = d;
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
      pos[k * 3 + 1] = eye + Math.tan((el * Math.PI) / 180) * r;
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
  const index: number[] = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = ((2 * i) / (n - 1) - 1) * half;
      const z = ((2 * j) / (n - 1) - 1) * half;
      pos.set([x, at(i, j), z], k * 3);
      uv.set([i / (n - 1), 1 - j / (n - 1)], k * 2);
      if (i < n - 1 && j < n - 1)
        index.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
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
    /**
     * The hour's quarter of the sun pictures: its corner; the sun's light on the land over that on the car; the camera's
     * distance to the car.
     */
    uTile: { value: new Vector4(0, 0.5, 1, 9) },
  };
  private readonly meshes: Mesh[] = [];

  constructor(
    private data: ScapeData,
    private pictures: Pictures,
  ) {
    const { strips, eye, ground } = data;
    const shape = groundGeometry(data);
    this.stand = shape.stand;
    this.heading = data.heading;
    // (see-through at their edges, so after the sky; the car's glass and its shadow patch come after all three)
    this.add(
      'scape land',
      stripGeometry(strips.land, eye),
      this.stripMaterial(pictures.land, pictures.sunLand, false),
      -3,
    );
    this.add(
      'scape near',
      stripGeometry(strips.near, eye),
      this.stripMaterial(pictures.near, pictures.sunNear, true),
      -2,
    );
    const under = this.add(
      'scape ground',
      shape.geometry,
      this.groundMaterial(ground.half, ground.detail),
      -1,
    );
    under.receiveShadow = true;
  }

  private add(
    name: string,
    geometry: BufferGeometry,
    material: Material,
    order: number,
  ): Mesh {
    const m = new Mesh(geometry, material);
    m.name = name;
    m.renderOrder = order;
    m.frustumCulled = false;
    this.meshes.push(m);
    this.group.add(m);
    return m;
  }

  /** The land, or (`near`) what stands by the car, which shows only behind it. */
  private stripMaterial(map: Texture, sun: Texture, near: boolean): Material {
    const { uTile, uSun, uSky } = this.uniforms;
    const m = new MeshBasicMaterial({
      map,
      transparent: true,
      alphaTest: 0.02,
    });
    const uSunMap = { value: sun };
    m.defines = near ? { SCAPE_NEAR: '' } : {};
    m.onBeforeCompile = (s) => {
      addWorldUniforms(s);
      Object.assign(s.uniforms, { uTile, uSun, uSky, uSunMap });
      s.vertexShader = `varying float vScapeDepth;\n${s.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n\tvScapeDepth = -mvPosition.z;',
      )}`;
      s.fragmentShader = `uniform vec4 uTile;\nuniform vec3 uSun, uSky;\nuniform sampler2D uSunMap;\nvarying float vScapeDepth;\n${s.fragmentShader.replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
	float scapeSun = texture2D( uSunMap, vMapUv * 0.5 + uTile.xy ).r;
	diffuseColor.rgb *= uSky + uSun * ( scapeSun * scapeSun * ${SUN_RANGE.toFixed(2)} );
	#ifdef SCAPE_NEAR
	diffuseColor.a *= smoothstep( ${BEHIND[0]}, ${BEHIND[1]}, vScapeDepth / uTile.w );
	#endif`,
      )}`;
    };
    gpuMaterial(m, 'scape strip', {
      uniforms: { uTile, uSun, uSky, uSunMap },
      range: SUN_RANGE,
      behind: near ? BEHIND : null,
    });
    return m;
  }

  /** The ground, lit as the car is, with the stage's own shadows on it. */
  private groundMaterial(half: number, detail: number): Material {
    const { uTile } = this.uniforms;
    const { ground, sunGround, detail: grain } = this.pictures;
    const m = new MeshStandardMaterial({
      map: ground,
      roughness: 0.95,
      metalness: 0,
      transparent: true,
      alphaTest: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const uSunMap = { value: sunGround };
    const uGrain = { value: grain };
    m.onBeforeCompile = (s) => {
      addWorldUniforms(s);
      Object.assign(s.uniforms, { uTile, uSunMap, uGrain });
      s.vertexShader = `varying vec3 vScape;\n${s.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n\tvScape = vec3( position.xz, -mvPosition.z );',
      )}`;
      s.fragmentShader = `uniform vec4 uTile;\nuniform sampler2D uSunMap, uGrain;\nvarying vec3 vScape;\n${s.fragmentShader
        .replace(
          '#include <map_fragment>',
          /* glsl */ `#include <map_fragment>
	float scapeR = length( vScape.xy );
	diffuseColor.rgb *= 2.0 * texture2D( uGrain, vScape.xy / ${detail.toFixed(3)} ).r;
	diffuseColor.a = ( 1.0 - smoothstep( ${RING[0]}, ${RING[1]}, scapeR ) * smoothstep( ${BEHIND[0]}, ${BEHIND[1]}, vScape.z / uTile.w ) )
		* ( 1.0 - smoothstep( ${(half * 0.9).toFixed(2)}, ${half.toFixed(2)}, scapeR ) );`,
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
    gpuMaterial(m, 'scape ground', {
      uniforms: { uTile, uSunMap, uGrain },
      range: SUN_RANGE,
      behind: BEHIND,
      ring: RING,
      half,
      detail,
    });
    return m;
  }

  get textures(): Texture[] {
    return Object.values(this.pictures);
  }

  /** The light of `env` on it, seen from `dist` m off the car: every frame (its sky light arrives a little later than the rest). */
  light(env: Environment, dist: number): void {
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
    uTile.value.set((k % 2) / 2, k < 2 ? 0.5 : 0, 1 / this.lit(env), dist);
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
    // (the grey ones in a quarter of the memory)
    if (!srgb) t.format = RedFormat;
    return t;
  };
  try {
    const names = Object.keys(PICTURES) as (keyof Pictures)[];
    const [json, ...got] = await Promise.all([
      import(`../maps/${dir}/scape/${stageId}.json`),
      ...names.map((k) => {
        const name = PICTURES[k];
        // (the season's own start with "-" or are the strip itself)
        const own = name === '' || name.startsWith('-');
        return own
          ? picture(`${stageId}-${season}${name}`, true)
          : picture(`${stageId}-${name}`, false);
      }),
    ]);
    const all = Object.fromEntries(
      names.map((k, i) => [k, got[i] as Texture]),
    ) as Pictures;
    for (const k of [
      'land',
      'near',
      'sunLand',
      'sunNear',
      'sunGround',
    ] as const) {
      all[k].generateMipmaps = false;
      all[k].minFilter = LinearFilter;
    }
    all.land.wrapS = all.near.wrapS = RepeatWrapping;
    all.detail.wrapS = all.detail.wrapT = RepeatWrapping;
    all.ground.anisotropy = all.detail.anisotropy = anisotropy;
    return new StageScape((json.default ?? json) as ScapeData, all);
  } catch (e) {
    if (import.meta.env.DEV)
      console.warn(`[stage scape] ${stageId} ${season}: none`, e);
    return null;
  }
}
