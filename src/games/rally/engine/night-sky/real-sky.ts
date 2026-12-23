import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  DataTexture,
  DataUtils,
  Group,
  HalfFloatType,
  LinearFilter,
  Matrix3,
  Mesh,
  type Points,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Texture,
} from 'three';
import { loadBin } from '../../../../shared/data-bin';
import { imageTexture } from '../image-texture';
import { gpuMaterial, pixelPoints } from '../gpu/switch';
import type { Mat3, Vec3 } from './ephemeris';
import {
  LUX,
  NATURAL_SQM,
  NIGHT_TABLE_H,
  NIGHT_TABLE_W,
  cdOfMag,
  type NightLight,
} from './night-light';
import milkyWayUrl from './milky-way.webp';
import moonUrl from './moon.webp';

/** Radius of the sky shapes: inside the camera far plane, drawn before everything else (no depth write). */
const RADIUS = 1400;

/**
 * How the eye sees the sky objects on a screen. The diffuse sky is physical (`night-light.ts`); points and the moon's
 * disc are far beyond what a screen shows, so they get display values:
 * - `starPeak` x 10^(-0.4 `starGamma` m): a star's peak radiance by its magnitude after extinction (0 mag ~ white, the
 *   faintest seen a dim grey dot), faded out at the limiting magnitude the sky's brightness allows (Schaefer);
 * - `moon`: the lit disc (the eye sees its seas, a camera burns it white), `glare` the glow round it in the eye.
 * - `milkyWay`: the brightest band over the natural sky (~1.5 x), seen only where it stands out of the sky glow.
 */
export const NIGHT_SKY_LOOK = {
  starPeak: 4,
  starGamma: 0.8,
  /** Gaussian sigma of a star (CSS px): about one device pixel wide, a little wider for the brightest. */
  starSigma: 0.55,
  moon: 1.1,
  /** The disc drawn this many times its true size (0.5 deg): the moon as dramatic as the eye remembers it. */
  moonScale: 2,
  glare: 0.08,
  milkyWay: 8,
  /**
   * The dark-adapted eye's brightness response for the dome only (the lighting stays physical): radiance L shows as
   * `eye` x L^`eyePower` (Stevens' power law), so a moonless sky (~5e-4) is a near-black grey, a town's light dome
   * stands out of it and a moonlit sky (~2e-3) reads deep blue - on a screen tuned for headlights.
   */
  eye: 1.27,
  eyePower: 0.7,
  /** Earthshine on the moon's dark part over its lit part. */
  earthshine: 0.004,
} as const;

/** A sky radiance as the dome shows it (`NIGHT_SKY_LOOK.eye`): the fog takes the horizon's colour through it. */
export function eyeSky(c: readonly number[]): [number, number, number] {
  const l = Math.max(1e-7, 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]);
  const k = NIGHT_SKY_LOOK.eye * l ** (NIGHT_SKY_LOOK.eyePower - 1);
  return [c[0] * k, c[1] * k, c[2] * k];
}

/**
 * The night fog's colour: the horizon as the dome shows it, on its darker side (the lower quarter all round). Far land
 * fades into the dark sky's colour; toward a town's glow the land stays darker than the sky behind it, as it does.
 */
export function eyeHorizon(light: NightLight): [number, number, number] {
  const row = Math.round(Math.sqrt(1 / 90) * (NIGHT_TABLE_H - 1));
  const cols: [number, number, number][] = [];
  for (let i = 0; i < NIGHT_TABLE_W; i++) {
    const o = (row * NIGHT_TABLE_W + i) * 3;
    cols.push(eyeSky([light.table[o], light.table[o + 1], light.table[o + 2]]));
  }
  const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  cols.sort((a, b) => lum(a) - lum(b));
  const low = cols.slice(0, Math.ceil(cols.length / 4));
  const sum = [0, 0, 0];
  for (const c of low) for (let k = 0; k < 3; k++) sum[k] += c[k] / low.length;
  return [sum[0], sum[1], sum[2]];
}

let starData: Promise<Float32Array> | null = null;
/** The catalogue (`stars.bin`, scripts/rally/night-sky-data.py): per star J2000 x y z, V mag, colour temperature (K). */
function loadStars(): Promise<Float32Array> {
  starData ??= loadBin(new URL('./stars.bin', import.meta.url)).then((bin) => {
    const bytes = bin(0, 1 << 30);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = Math.floor(bytes.byteLength / 8);
    const out = new Float32Array(count * 5);
    for (let i = 0; i < count; i++) {
      const o = i * 8;
      out[i * 5] = view.getInt16(o, true) / 32767;
      out[i * 5 + 1] = view.getInt16(o + 2, true) / 32767;
      out[i * 5 + 2] = view.getInt16(o + 4, true) / 32767;
      out[i * 5 + 3] = view.getUint8(o + 6) / 20 - 2;
      out[i * 5 + 4] = 2000 + view.getUint8(o + 7) * 160;
    }
    return out;
  });
  return starData;
}

const SKY_GLSL = /* glsl */ `
uniform sampler2D uSky;
uniform float uExtK;
const float PI = 3.14159265;
vec3 skyAt( vec3 d ) {
  float el = asin( clamp( d.y, -1.0, 1.0 ) );
  float az = atan( d.x, d.z );
  float u = fract( az / ( 2.0 * PI ) );
  float v = sqrt( clamp( el, 0.0035, PI * 0.5 ) / ( PI * 0.5 ) );
  return texture2D( uSky, vec2( u, ( v * ${NIGHT_TABLE_H - 1}.0 + 0.5 ) / ${NIGHT_TABLE_H}.0 ) ).rgb;
}
float airMass( float sinEl ) {
  float e = degrees( asin( clamp( sinEl, 0.0, 1.0 ) ) );
  return 1.0 / ( max( sinEl, 0.0 ) + 0.50572 * pow( e + 6.07995, -1.6364 ) );
}
`;

/** Shared uniforms of the dome (visible and env map copies) and the stars. */
function skyUniforms() {
  return {
    uSky: { value: null as Texture | null },
    uExtK: { value: 0.3 },
    uMw: { value: null as Texture | null },
    uMoonTex: { value: null as Texture | null },
    uEq: { value: new Matrix3() },
    uMoonDir: { value: new Vector3(0, 1, 0) },
    uMoonW: { value: new Vector3(1, 0, 0) },
    uMoonN: { value: new Vector3(0, 0, 1) },
    uSunDir: { value: new Vector3(0, -1, 0) },
    uMoonCos: { value: 0.99999 },
    uMoonSin: { value: 0.0045 },
    uMoonRad: { value: new Vector3() },
    uGlare: { value: new Vector3() },
    uEarthshine: { value: NIGHT_SKY_LOOK.earthshine },
    uMwGain: { value: 0 },
    uMoonOn: { value: 1 },
  };
}
type Uniforms = ReturnType<typeof skyUniforms>;

function domeMaterial(u: Uniforms, withMoon: boolean): ShaderMaterial {
  return gpuMaterial(
    new ShaderMaterial({
      side: BackSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
      uniforms: u,
      defines: withMoon ? { WITH_MOON: '' } : {},
      vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }`,
      fragmentShader: /* glsl */ `
      ${SKY_GLSL}
      uniform sampler2D uMw;
      uniform sampler2D uMoonTex;
      uniform mat3 uEq;
      uniform vec3 uMoonDir;
      uniform vec3 uMoonW;
      uniform vec3 uMoonN;
      uniform vec3 uSunDir;
      uniform float uMoonCos;
      uniform float uMoonSin;
      uniform vec3 uMoonRad;
      uniform vec3 uGlare;
      uniform float uEarthshine;
      uniform float uMwGain;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize( vDir );
        vec3 col = skyAt( d );
        float bg = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );
        float ext = pow( 10.0, -0.4 * uExtK * ( airMass( d.y ) - 1.0 ) );
        // Milky Way: the J2000 equatorial direction into the map (0h at the centre, right ascension to the left).
        if ( uMwGain > 0.0 && d.y > 0.0 ) {
          vec3 e = uEq * d;
          vec2 uv = vec2( fract( 0.5 - atan( e.y, e.x ) / ( 2.0 * PI ) ), 0.5 + asin( clamp( e.z, -1.0, 1.0 ) ) / PI );
          float t = texture2D( uMw, uv ).r;
          float mw = uMwGain * t * t * ext;
          // The eye finds the band only where it stands out of the sky's own glow.
          col += vec3( 0.95, 1.0, 1.08 ) * mw * smoothstep( 0.06, 0.5, mw / max( bg, 1e-9 ) );
        }
        #ifdef WITH_MOON
        // The eye's response (the env map's copy stays physical): luminance L -> eye x L^power, colour kept.
        float lum = max( dot( col, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-7 );
        col *= ${NIGHT_SKY_LOOK.eye} * pow( lum, ${NIGHT_SKY_LOOK.eyePower} - 1.0 );
        float c = dot( d, uMoonDir );
        if ( c > uMoonCos - 0.002 ) {
          vec3 o = d - uMoonDir * c;
          vec2 p = vec2( dot( o, uMoonW ), dot( o, uMoonN ) ) / uMoonSin;
          float r = length( p );
          float aa = max( fwidth( r ), 1e-4 );
          float cover = 1.0 - smoothstep( 1.0 - aa, 1.0 + aa, r );
          if ( cover > 0.0 ) {
            vec2 q = p / max( r, 1.0 ) * min( r, 0.999 );
            float z = sqrt( max( 0.0, 1.0 - dot( q, q ) ) );
            vec3 n = uMoonW * q.x + uMoonN * q.y - uMoonDir * z;
            float lon = atan( q.x, z );
            float lat = asin( q.y );
            vec3 alb = texture2D( uMoonTex, vec2( 0.5 + lon / ( 2.0 * PI ), 0.5 + lat / PI ) ).rgb / 0.55;
            float mu0 = dot( n, uSunDir );
            // Lommel-Seeliger: the full moon stays bright to its limb.
            float lit = mu0 > 0.0 ? 2.0 * mu0 / ( mu0 + z ) : 0.0;
            // A disc a few pixels wide reads as the dazzling moon the eye sees, not a grey dot: lift it as it shrinks.
            float small = 1.0 + 1.5 * smoothstep( 0.03, 0.25, aa );
            vec3 disc = alb * uMoonRad * ( lit + uEarthshine ) * small;
            // The air in front of the moon still glows: the disc adds to the sky.
            col += disc * cover;
          }
        }
        // The moon's glow in the eye and the haze (the air's own aureole is in the sky table).
        col += uGlare * ( exp( ( c - 1.0 ) * 60000.0 ) * 0.5 + exp( ( c - 1.0 ) * 1500.0 ) * 0.03 );
        #endif
        gl_FragColor = vec4( col, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
    'real night',
  );
}

function starMaterial(u: Uniforms): ShaderMaterial {
  return gpuMaterial(
    new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      transparent: false,
      blending: AdditiveBlending,
      fog: false,
      uniforms: {
        uSky: u.uSky,
        uExtK: u.uExtK,
        uFrom: { value: new Matrix3() },
        uPx: { value: 1 },
        uTime: { value: 0 },
        uPeak: { value: NIGHT_SKY_LOOK.starPeak },
        uGamma: { value: NIGHT_SKY_LOOK.starGamma },
        uSigma: { value: NIGHT_SKY_LOOK.starSigma },
      },
      vertexShader: /* glsl */ `
      ${SKY_GLSL}
      uniform mat3 uFrom;
      uniform float uPx;
      uniform float uTime;
      uniform float uPeak;
      uniform float uGamma;
      uniform float uSigma;
      attribute vec2 star;
      varying vec3 vCol;
      varying float vSigma;
      vec3 kelvin( float k ) {
        // Blackbody colour, normalised (Tanner Helland's fit), for 2000-40000 K.
        float t = k / 100.0;
        float r = t <= 66.0 ? 1.0 : clamp( 1.293 * pow( t - 60.0, -0.1332 ), 0.0, 1.0 );
        float g = t <= 66.0 ? clamp( 0.390 * log( t ) - 0.631, 0.0, 1.0 ) : clamp( 1.130 * pow( t - 60.0, -0.0755 ), 0.0, 1.0 );
        float b = t >= 66.0 ? 1.0 : ( t <= 19.0 ? 0.0 : clamp( 0.543 * log( t - 10.0 ) - 1.196, 0.0, 1.0 ) );
        vec3 c = pow( vec3( r, g, b ), vec3( 2.2 ) );
        return c / dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
      }
      void main() {
        vec3 d = normalize( uFrom * position );
        vCol = vec3( 0.0 );
        vSigma = 1.0;
        gl_PointSize = 0.0;
        gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
        if ( d.y <= 0.0 ) return;
        float X = airMass( d.y );
        float m = star.x + uExtK * X;
        // Limiting magnitude from the sky's brightness here (Schaefer's fit; ~6.4 under a dark sky, ~4 in a city).
        float L = max( dot( skyAt( d ), vec3( 0.2126, 0.7152, 0.0722 ) ) / ${LUX.toFixed(3)}, 1e-9 );
        float S = -2.5 * log( L / 1.08e5 ) / log( 10.0 );
        float lim = 7.93 - 5.0 * log( pow( 10.0, 4.316 - S / 5.0 ) + 1.0 ) / log( 10.0 );
        float vis = smoothstep( lim + 0.3, lim - 0.9, m );
        if ( vis <= 0.0 ) return;
        // Twinkling: the air's turbulence, stronger through more of it (near the horizon).
        float h = fract( sin( dot( position.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
        float tw = 1.0 + ( 0.06 + 0.22 * pow( 1.0 - d.y, 3.0 ) ) * sin( uTime * ( 9.0 + 7.0 * h ) + h * 40.0 ) * sin( uTime * ( 3.1 + 2.3 * h ) + h * 17.0 );
        float peak = uPeak * pow( 10.0, -0.4 * uGamma * m ) * vis * tw;
        // Colour: bright stars show theirs (cones), faint ones are grey (rods); the air reddens low ones.
        vec3 c = kelvin( star.y );
        float sat = 0.6 * smoothstep( 4.5, 1.0, m );
        c = mix( vec3( 1.0 ), c, sat ) * exp( -vec3( 0.0, 0.08, 0.22 ) * uExtK / 0.3 * ( X - 1.0 ) );
        vCol = c * peak;
        vSigma = uSigma * uPx * ( 1.0 + 0.8 * max( 0.0, 2.5 - m ) );
        gl_PointSize = ceil( vSigma * 7.0 );
        gl_Position = projectionMatrix * modelViewMatrix * vec4( d * ${RADIUS}.0, 1.0 );
      }`,
      fragmentShader: /* glsl */ `
      varying vec3 vCol;
      varying float vSigma;
      void main() {
        float r = length( gl_PointCoord - 0.5 ) * ceil( vSigma * 7.0 );
        float g = exp( -r * r / ( 2.0 * vSigma * vSigma ) ) + 0.08 * exp( -r / ( 1.5 * vSigma ) );
        gl_FragColor = vec4( vCol * g, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
    'stars',
  );
}

function mat3Of(m: Mat3, out: Matrix3): Matrix3 {
  // three's Matrix3.set takes row-major arguments.
  return out.set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
}
const v3 = (v: Vec3, out: Vector3): Vector3 => out.set(v[0], v[1], v[2]);

/**
 * The real night sky (`EnvironmentDef.nightSky`): the diffuse sky from `nightLight`'s table (moonlit air, natural
 * glow, town glow), the Milky Way, the moon's disc lit by the sun at its true size and phase, and the catalogue's
 * naked-eye stars at their places for the date, hour and latitude. One dome draw and one point draw, like the plain
 * night sky it replaces; the env map gets a copy without the moon disc (the moon light is the directional light).
 */
export class RealNightSky {
  readonly group = new Group();
  private readonly u = skyUniforms();
  private readonly dome: Mesh<SphereGeometry, ShaderMaterial>;
  private stars?: Points<BufferGeometry, ShaderMaterial>;
  private readonly starMat: ShaderMaterial;
  private readonly table: DataTexture;
  private readonly mw: Texture;
  private readonly moon: Texture;

  constructor() {
    const W = NIGHT_TABLE_W;
    const H = NIGHT_TABLE_H;
    this.table = new DataTexture(
      new Uint16Array(W * H * 4),
      W,
      H,
      RGBAFormat,
      HalfFloatType,
    );
    this.table.wrapS = RepeatWrapping;
    this.table.wrapT = ClampToEdgeWrapping;
    this.table.magFilter = this.table.minFilter = LinearFilter;
    this.table.generateMipmaps = false;
    this.mw = imageTexture(
      milkyWayUrl,
      1024,
      512,
      'milky-way',
      '#000000',
      false,
    );
    this.mw.minFilter = LinearFilter;
    this.mw.generateMipmaps = false;
    this.moon = imageTexture(moonUrl, 512, 256, 'moon', '#9a9690');
    this.u.uSky.value = this.table;
    this.u.uMw.value = this.mw;
    this.u.uMoonTex.value = this.moon;
    this.dome = new Mesh(
      new SphereGeometry(RADIUS, 48, 24),
      domeMaterial(this.u, true),
    );
    this.dome.renderOrder = -2;
    this.dome.frustumCulled = false;
    this.starMat = starMaterial(this.u);
    this.group.add(this.dome);
    this.group.visible = false;
    void loadStars().then((s) => {
      const n = s.length / 5;
      const pos = new Float32Array(n * 3);
      const attr = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        pos.set([s[i * 5], s[i * 5 + 1], s[i * 5 + 2]], i * 3);
        attr.set([s[i * 5 + 3], s[i * 5 + 4]], i * 2);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(pos, 3));
      g.setAttribute('star', new BufferAttribute(attr, 2));
      this.stars = pixelPoints(g, this.starMat);
      this.stars.renderOrder = -1;
      this.stars.frustumCulled = false;
      this.group.add(this.stars);
    });
  }

  /** Point the sky at a night (`nightLight`). `pixelRatio`: device pixels per CSS pixel of the canvas. */
  set(light: NightLight, pixelRatio: number): void {
    const u = this.u;
    const data = this.table.image.data as Uint16Array;
    const t = light.table;
    for (let i = 0; i < NIGHT_TABLE_W * NIGHT_TABLE_H; i++) {
      for (let c = 0; c < 3; c++)
        data[i * 4 + c] = DataUtils.toHalfFloat(Math.min(6e4, t[i * 3 + c]));
      data[i * 4 + 3] = DataUtils.toHalfFloat(1);
    }
    this.table.needsUpdate = true;
    u.uExtK.value = light.extK;
    const s = light.sky;
    // Scene -> J2000 (the Milky Way map) is the transpose of J2000 -> scene.
    mat3Of(s.fromJ2000, u.uEq.value).transpose();
    mat3Of(s.fromJ2000, this.starMat.uniforms.uFrom.value as Matrix3);
    this.starMat.uniforms.uPx.value = pixelRatio;
    const md = v3(s.moon, u.uMoonDir.value).normalize();
    // Celestial north at the moon (its axis leans within ~25 deg of it) and west on the sky.
    const pole = new Vector3(s.fromDate[2], s.fromDate[5], s.fromDate[8]);
    const north = u.uMoonN.value
      .copy(pole)
      .addScaledVector(md, -pole.dot(md))
      .normalize();
    u.uMoonW.value.crossVectors(md, north).normalize();
    v3(s.sun, u.uSunDir.value).normalize();
    const r = (s.moonRadius * NIGHT_SKY_LOOK.moonScale * Math.PI) / 180;
    u.uMoonCos.value = Math.cos(r);
    u.uMoonSin.value = Math.sin(r);
    // The disc through the air (its colour and dimming low down) at the display's level: the eye sees it in colour.
    const b = light.moonDisc;
    const up = s.moonElevation > -0.3 ? NIGHT_SKY_LOOK.moon : 0;
    const full = s.moonLux / 0.267;
    u.uMoonRad.value.set(b[0] * up, b[1] * up, b[2] * up);
    u.uGlare.value
      .copy(u.uMoonRad.value)
      .multiplyScalar((NIGHT_SKY_LOOK.glare * full) / NIGHT_SKY_LOOK.moon);
    u.uMwGain.value = cdOfMag(NATURAL_SQM) * LUX * NIGHT_SKY_LOOK.milkyWay;
  }

  /** A dome for the env map (the caller disposes it): the same sky without the moon's disc (the moon light carries it). */
  envDome(): Mesh<SphereGeometry, ShaderMaterial> {
    const m = new Mesh(
      new SphereGeometry(RADIUS, 32, 16),
      domeMaterial(this.u, false),
    );
    m.renderOrder = -2;
    m.frustumCulled = false;
    return m;
  }

  /** Twinkling clock (s). */
  tick(time: number): void {
    this.starMat.uniforms.uTime.value = time;
  }

  get visible(): boolean {
    return this.group.visible;
  }
  set visible(v: boolean) {
    this.group.visible = v;
  }

  dispose(): void {
    this.dome.geometry.dispose();
    this.dome.material.dispose();
    this.stars?.geometry.dispose();
    this.starMat.dispose();
    this.table.dispose();
    this.mw.dispose();
    this.moon.dispose();
    this.group.removeFromParent();
  }
}
