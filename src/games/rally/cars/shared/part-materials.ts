import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DoubleSide,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhysicalMaterial,
  type MeshPhysicalMaterialParameters,
  MeshStandardMaterial,
  MultiplyBlending,
  RepeatWrapping,
  NoColorSpace,
  SRGBColorSpace,
  type Material,
  type Matrix4,
  type Vector3,
  NearestFilter,
  Vector2,
} from 'three';
import {
  AMBER_LENS,
  CLEAR_LENS,
  RED_LENS,
  paintLens,
  paintLensGlow,
} from './lens-paint';
import { Rng } from '../../../../shared/rng';
import { gpuAlso, gpuMaterial } from '../../engine/gpu/switch';
import { addWorldUniforms } from '../../engine/world-shading';
import { CABIN_SWATCHES, SWATCH_SLOTS } from './cabin-swatches';

/**
 * Materials for the named parts of an imported body (scripts/car-model/segment-stl.py
 * labels them, stl-to-glb.mjs writes one primitive per material name). Shared by every
 * car - never cloned per instance. Unknown names (the body: 'livery' / 'body') return
 * undefined and get the car's painted livery material instead ('recess': a darker copy,
 * CarModel.recessMaterial).
 *
 * UVs: plain parts are box-projected in metres (tiling textures: mesh, carbon); fitted
 * parts are 0..1 over the part, v from the top down, and their textures below are drawn in
 * that space - lamps ('headlight', 'tail'): u from the car's centre outwards round the
 * corner; 'ventglass' (rear side windows): u from the rear end forwards; 'heatshield': seen from above, u from the car's
 * right, v from its front edge back; 'hotsteel' (an exhaust that opens up and back): u from its rear end forwards.
 */
export type PartName =
  | 'trim'
  | 'gloss'
  | 'gap'
  | 'mesh'
  | 'meshdark'
  | 'wiremesh'
  | 'carbon'
  | 'carbonmatte'
  | 'blackpanel'
  | 'rubber'
  | 'smokedred'
  | 'wingblue'
  | 'winggreen'
  | 'glass'
  | 'ventglass'
  | 'headlight'
  | 'twinlamp'
  | 'mirror'
  | 'lens'
  | 'lenscover'
  | 'lampback'
  | 'lensclear'
  | 'chrome'
  | 'headchrome'
  | 'headbowl'
  | 'fogbowl'
  | 'headbulb'
  | 'satin'
  | 'heatshield'
  | 'steel'
  | 'exhaust'
  | 'hotsteel'
  | 'amber'
  | 'amberdeep'
  | 'tail'
  | 'tailc'
  | 'seal'
  | 'reflector'
  | 'tailweave'
  | 'amberweave'
  | 'koraltail'
  | 'koralamber'
  | 'koralreverse'
  | 'lensweave'
  | 'clearweave'
  | 'lamphousing'
  | 'headled'
  | 'tailled'
  | 'tailbowl'
  | 'brakebowl'
  | 'tailred'
  | 'tailgloss'
  | 'lampfilter'
  | 'lampflutes'
  | 'prismshade'
  | 'prismglass'
  | 'lampgloss'
  | 'runningled'
  | 'brakeled'
  | 'redhousing'
  | 'brakestrip'
  | 'reverselamp'
  | 'clearribs'
  | 'reverseribs'
  | 'runningribs'
  | 'lampclear'
  | 'lampred'
  | 'tailc4'
  | 'redcover'
  | 'brakecover'
  | 'brakered'
  | 'brakestripred'
  | 'flagblue'
  | 'flagwhite'
  | 'flagred'
  | 'redrubber'
  | 'interior'
  | 'interiorgrey'
  | 'leather'
  | 'cage'
  | 'cagedark'
  | 'cabin'
  | 'coilover'
  | 'lampcup'
  | 'lampbulb';

const cache = new Map<string, Material>();

/**
 * Headlight (CarModel.setLamps): emissive from `off` (lights off: the bulbs dark, the reflector shows by its own map) to
 * `on` with the lights on (night). `CarModel` also builds a halo round it and aims the beam from it.
 */
function headLamp<M extends Material & { emissiveIntensity: number }>(
  m: M,
  on: number,
  off = HEAD_OFF,
): M {
  m.emissiveIntensity = off;
  m.userData.headLamp = { off, on };
  return m;
}

/**
 * A lamp the game never lights inside a lit lamp sheet (a high beam beside the low beam): no glow inside the [|x|0, |x|1,
 * y0, y1] box (body space; `toBody` = the mesh's own space -> body), soft at its edges so no triangle shows as a step.
 */
export function unlitZone<M extends Material>(
  m: M,
  toBody: Matrix4,
  box: [number, number, number, number],
): M {
  const f = (x: number) => x.toFixed(5);
  const e = toBody.elements.map(f).join(', ');
  const [x0, x1, y0, y1] = box.map(f);
  const s = f(UNLIT_EDGE);
  const before = m.onBeforeCompile.bind(m);
  const key = `${m.customProgramCacheKey()} unlitZone ${e} ${box.join()}`;
  gpuAlso(m, 'unlit', { toBody, box, edge: UNLIT_EDGE });
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vZonePos;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvZonePos = transformed;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vZonePos;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec3 b = ( mat4( ${e} ) * vec4( vZonePos, 1.0 ) ).xyz;
          float ax = abs( b.x );
          float inside = smoothstep( ${x0} - ${s}, ${x0} + ${s}, ax ) * ( 1.0 - smoothstep( ${x1} - ${s}, ${x1} + ${s}, ax ) )
            * smoothstep( ${y0} - ${s}, ${y0} + ${s}, b.y ) * ( 1.0 - smoothstep( ${y1} - ${s}, ${y1} + ${s}, b.y ) );
          totalEmissiveRadiance *= 1.0 - inside;
        }`,
      );
  };
  return m;
}
/** Half the soft edge of an `unlitZone` (m). */
const UNLIT_EDGE = 0.008;

/**
 * The inside of a lit head lamp (reflector bowl, housing, cover) glows from its bulbs: brightest right round each bulb and
 * fading across the reflector, like the light scattered in a real lamp (a sim's painted glow map). `bulbs` are in the
 * mesh's own space; `radius` (m) is how far the glow spreads. `add` = the part's own glow stays (a lit lamp sheet) and the
 * bulbs' glow, at this share of the part's full glow, comes on top.
 */
export function bulbScatter<M extends Material>(
  m: M,
  bulbs: Vector3[],
  radius: number,
  add?: number,
): M {
  const f = (x: number) => x.toFixed(4);
  const pts = bulbs.map((b) => `vec3(${f(b.x)}, ${f(b.y)}, ${f(b.z)})`);
  // A lamp's own shader hook (`lampDepth`) runs first.
  const before = m.onBeforeCompile.bind(m);
  const ownKey = m.customProgramCacheKey();
  const key = `${ownKey} bulbScatter ${pts.join()} ${radius} ${add}`;
  gpuAlso(m, 'bulbs', { bulbs, radius, add });
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    addWorldUniforms(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBulbPos;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvBulbPos = transformed;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBulbPos;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          const vec3 bulbs[${pts.length}] = vec3[](${pts.join(', ')});
          float g = 0.0;
          for (int i = 0; i < ${pts.length}; i++) {
            vec3 d = vBulbPos - bulbs[i];
            g += exp(-dot(d, d) / ${f(radius * radius)});
          }
          ${add === undefined ? 'totalEmissiveRadiance *= min(g, 1.5);' : `totalEmissiveRadiance += emissive * ${f(add)} * min(g, 1.5);`}
        }`,
      );
  };
  return m;
}

/** A copy of an imported model's lamp part that glows white with the headlights (its day look unchanged). */
export function headLampOf(m: MeshStandardMaterial): MeshStandardMaterial {
  const c = m.clone();
  c.emissive.set(0xfff6ea);
  c.emissiveMap = null;
  return headLamp(c, HEAD_SCATTER_ON);
}

/** `headLampOf` parts' glow with the lights on, right at a bulb (`bulbScatter` fades it out from there). */
const HEAD_SCATTER_ON = 2.5;

/** A headlamp's glow with the lights off: almost dark (a hint of the lens catching the light, not a lit bulb). */
const HEAD_OFF = 0.04;

/** A lamp's emissive intensities with the lights fully on (night): idle (running lamp) and the brake pedal down. */
export interface LampNight {
  idle: number;
  on: number;
  /** The same by day in rain / fog, instead of the levels worked out from `on`. */
  day?: { idle: number; on: number };
}

/**
 * Brake lamp (CarModel.setBrake): emissive from its idle value to `on` with the brake down. `reverseGlow` = an
 * emissive map that lights only the white reversing section; CarModel swaps it in while the car is in reverse gear.
 * `night` = the emissive intensities with the lights fully on (default: the idle glow rises by `TAIL_NIGHT_GLOW`, the
 * brake stays `on`). Night tone mapping (AgX) washes a bright red out to salmon pink, so red lamps keep both low there.
 * `idleGlow` = the emissive map while the brake is up (the running lamp's part of the glow map: the rest lights with the brake).
 * A lamp with both a `reverseGlow` and a running light gets a `reverseRunning` map, for reverse gear with the lights on: the white
 * section plus the running light (`paintReverseRunning`). `reverseBrake` (`ONE_BULB` sheets) = the white section plus the brake light.
 */
function lamp(
  m: MeshPhysicalMaterial,
  on: number,
  reverseGlow?: CanvasTexture,
  night?: LampNight,
  idleGlow?: CanvasTexture,
): MeshPhysicalMaterial {
  m.userData.brakeLamp = {
    off: m.emissiveIntensity,
    on,
    reverseGlow,
    night,
    idleGlow,
    reverseRunning:
      reverseGlow && night?.idle ? emptyLike(reverseGlow) : undefined,
  };
  return m;
}

/** A reversing light's level: the white part, often behind a tinted cover, has to read as white light at night. */
const REVERSE_ON = 6;

/** `m`'s white section is a reversing light: white at `REVERSE_ON`, with a glow round it (`CarModel.addHalos`). */
function reversing(m: MeshPhysicalMaterial): MeshPhysicalMaterial {
  m.userData.brakeLamp.reverseOn = REVERSE_ON;
  m.userData.reverseHalo = true;
  return m;
}

/** A white lens that is dark until the car is in reverse gear (never lit by the brake), lit as `lit` (a map) says. */
function reverseLens(
  m: MeshPhysicalMaterial,
  lit: CanvasTexture,
): MeshPhysicalMaterial {
  m.emissive.set(0xffffff);
  m.emissiveMap = lampSheet(2, 2, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, 2, 2);
  });
  m.emissiveIntensity = 0;
  return reversing(lamp(m, REVERSE_ON, lit));
}

/** An unlit map of the size and UV set of `t`. */
function emptyLike(t: CanvasTexture): CanvasTexture {
  const { width, height } = t.image as HTMLCanvasElement;
  const map = lampSheet(width, height, () => {});
  map.channel = t.channel;
  return map;
}

/** Paints `to` = the white reversing section with `red` (a glow map) over it at `level` (0..1, linear) of its brightness. */
function paintReverseWith(
  to: CanvasTexture,
  white: CanvasTexture,
  red: CanvasTexture,
  level: number,
): void {
  const c = to.image as HTMLCanvasElement;
  const g = c.getContext('2d')!;
  g.globalCompositeOperation = 'copy';
  g.globalAlpha = 1;
  g.drawImage(white.image as HTMLCanvasElement, 0, 0);
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = Math.min(1, level) ** (1 / 2.2); // the maps are sRGB
  g.drawImage(red.image as HTMLCanvasElement, 0, 0);
  to.needsUpdate = true;
}

/**
 * Paints a lamp's `reverseRunning` map. It is drawn at the lamp's full level (as the white section is), so the red is painted at
 * `level` = the running light's share of that (night and rain differ). Only when the level has changed; without one (a lamp
 * sheet has loaded) again at the last.
 */
export function paintReverseRunning(m: Material, level?: number): void {
  const { reverseGlow, reverseRunning, idleGlow } = m.userData.brakeLamp;
  const red =
    idleGlow ?? m.userData.brakeGlow ?? (m as MeshPhysicalMaterial).emissiveMap;
  if (!reverseRunning || !red) return;
  const last: number = reverseRunning.userData.level ?? 0;
  if (level !== undefined && Math.abs(level - last) <= 0.1 * last) return;
  reverseRunning.userData.level = level ?? last;
  paintReverseWith(reverseRunning, reverseGlow, red, level ?? last);
}

/**
 * Red lamp glow with the lights on: night tone mapping (AgX) turns a bright red salmon pink, so the running lamp is dim and
 * the brake stays near 0.45 (by day, ACES keeps a pure red up to ~1.2 before it goes orange).
 */
const RED_NIGHT: LampNight = { idle: 0.25, on: 0.5 };
const STRIP_NIGHT: LampNight = { idle: 0.15, on: 0.45 };
/** Lamps whose glow map lights the whole lens body dimly and the LED parts at full red: a stronger running light than `RED_NIGHT`. */
const LENS_NIGHT: LampNight = { idle: 0.35, on: 0.6 };
/** `LENS_NIGHT` for small lamps (C4, 206): a little brighter so they read from a distance. */
const SMALL_LAMP_NIGHT: LampNight = { idle: 0.45, on: 0.85 };

/** Red see-through lens cover (transparent over a modelled lamp) that glows `emissive` up to intensity `on` with the brake down. */
function brakeCover(
  emissive: number,
  opacity: number,
  on: number,
  night?: LampNight,
  idle = 0.2,
  color = 0xb81408,
): MeshPhysicalMaterial {
  return lamp(
    new MeshPhysicalMaterial({
      color,
      emissive,
      emissiveIntensity: idle,
      roughness: 0.03,
      metalness: 0,
      transparent: true,
      opacity,
      depthWrite: false,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.5,
    }),
    on,
    undefined,
    night,
  );
}

/** Dark red bumper reflector strip that glows `emissive` up to intensity `on` with the brake down. */
function brakeStrip(
  emissive: number,
  on: number,
  night?: LampNight,
): MeshPhysicalMaterial {
  return lamp(
    new MeshPhysicalMaterial({
      color: 0xa80f08,
      emissive,
      emissiveIntensity: 0,
      roughness: 0.25,
      metalness: 0.3,
      clearcoat: 1,
    }),
    on,
    undefined,
    night,
  );
}

/** Modelled tail-lamp LED strip: red, idle glow `idle`, bright (`on`) with the brake pedal (setBrake). */
function tailLed(
  emissive: number,
  idle: number,
  on: number,
  night?: LampNight,
): MeshPhysicalMaterial {
  return lamp(
    new MeshPhysicalMaterial({
      color: 0xd41408,
      emissive,
      emissiveIntensity: idle,
      roughness: 0.2,
      metalness: 0.1,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    }),
    on,
    undefined,
    night,
  );
}

export function partMaterial(name: string): Material | undefined {
  // `<part>:2s` = that part drawn double-sided (source models whose cockpit / trim shells are single-faced).
  const twoSided = name.endsWith(':2s');
  const base = twoSided ? name.slice(0, -3) : name;
  const one = base.startsWith('src:')
    ? () => srcPart(base)
    : BUILDERS[base as PartName];
  if (!one) return undefined;
  const build = twoSided
    ? () => {
        const m = one();
        m.side = DoubleSide;
        return m;
      }
    : one;
  let m = cache.get(name);
  if (!m) {
    m = build();
    m.name = name;
    cache.set(name, m);
  }
  return m;
}

function canvas(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D) => void,
  color = true,
  /** Read back on the CPU (lamp sheets: hot spots here, lamp-halo.ts): keep the canvas there. */
  read = false,
): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d', read ? { willReadFrequently: true } : undefined)!);
  const t = new CanvasTexture(c);
  if (color) t.colorSpace = SRGBColorSpace;
  t.flipY = false; // glTF UV convention: v down
  t.anisotropy = 8;
  return t;
}

/** A lamp's canvas (map / glow maps): read back by `chamberGlow`, `srcPart` and lamp-halo.ts. */
const lampSheet = (
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D) => void,
  color = true,
): CanvasTexture => canvas(w, h, draw, color, true);

/**
 * A lit lamp is not one flat colour: the bulb (or LED) behind a red lens makes a hot spot, the lens round it glows less. Reshapes
 * a lamp's glow canvas (the lit shape filled in red, 0 outside it): each lit pixel keeps `lens` of its level and gains up to the
 * rest within a spot's radius (`[u, v, r]`, 0..1 of the canvas); the spot centre also turns paler (`hot`, 0..1, the bulb's own
 * pink-white once it is driven past what the tone mapping keeps red). `spots` empty = the lens alone (a running light with no hot spot).
 */
function chamberGlow(
  t: CanvasTexture,
  spots: [number, number, number][],
  lens: number,
  hot = 0.35,
): CanvasTexture {
  const c = t.image as HTMLCanvasElement;
  const g = c.getContext('2d')!;
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (d[i] + d[i + 1] + d[i + 2] === 0) continue;
      let k = 0;
      for (const [u, v, r] of spots) {
        const dx = (x + 0.5) / c.width - u;
        const dy = (y + 0.5) / c.height - v;
        k = Math.max(k, Math.exp(-(dx * dx + dy * dy) / (2 * r * r)));
      }
      const level = lens + (1 - lens) * k;
      // The spot's centre also carries green / blue: overdriven it turns pale like a real bulb, not a salmon lens.
      const pale = hot * k * k;
      d[i] = Math.min(255, d[i] * level);
      d[i + 1] = Math.min(255, (d[i + 1] + 255 * pale) * level);
      d[i + 2] = Math.min(255, (d[i + 2] + 255 * pale * 0.7) * level);
    }
  g.putImageData(img, 0, 0);
  t.needsUpdate = true;
  return t;
}

/** Sheet size of a source part's texture (maps are drawn at this size, whatever the file's). */
const SRC_SIZE = 512;

/**
 * Split tail sheets (`srcPart`: any red sheet that is not a clear-interior or one-bulb one): the lens glows at full
 * and the sheet's pale-pink bulb pixels (hot spots) at full; the running light (`idleGlow`) keeps `IDLE_LENS` of the lens' level
 * (a linear share: the map is sRGB, so it is painted at its 1 / 2.2 power).
 */
const IDLE_LENS = 0.5;
/** Night levels of a split sheet: the hot spots turn pale, the lens stays red. */
const SPLIT_NIGHT: LampNight = { idle: 0.9, on: 0.6 };
const IDLE_LENS_SRGB = IDLE_LENS ** (1 / 2.2);
/**
 * Tail-lamp sheets of a clear (silver, ribbed) lamp interior behind a red cover: the red light is that texture's own shading
 * painted in red, outside the reversing lens, and the lamp is dark while off.
 */
const CLEAR_INTERIOR = new Set(['subie_wrx_sti_lamps.png']);
/** Sheet row (of `SRC_SIZE`) where the tail lamp island starts: the plate lamps and reflectors above it stay dark. */
const CLEAR_FROM_ROW = 290;
/** Lamp sheets whose reversing lens also gets a white halo (`LampHalos` `reverse`). */
const REVERSE_HALO = new Set([
  'subie_wrx_sti_lamps.png',
  'skoda_rally_lamps.png',
]);
/**
 * Head lamp sheet areas [u0, v0, u1, v1, glow colour] (v down, painted in order) drawn as flat swatches: a bulb / projector
 * lens lit full white, or housing / trim kept dark.
 */
const HEAD_SWATCHES: Record<
  string,
  [number, number, number, number, string][]
> = {
  // RS6: its three bulbs light (the two upper modules and the big lower module); the grey housing
  // and outline swatches (bottom left of the sheet) stay dark.
  'audi_rs6_lamps.png': [
    [0, 455 / 512, 36 / 512, 493 / 512, '#000'],
    [10 / 512, 282 / 512, 215 / 512, 412 / 512, '#fff'],
    [50 / 512, 420 / 512, 215 / 512, 505 / 512, '#fff'],
  ],
};
/** A sheet pixel of a strong red (a bar or reflector), and of a pale red lens body (pink: green and blue about equal). */
const strongRed = (r: number, gr: number): boolean => r > 2 * gr + 40;
const paleRed = (r: number, gr: number, b: number): boolean =>
  r > gr + 30 && b > gr * 0.85;
/**
 * Sheet area (x0, y0, x1, y1, sheet pixels) of a clear reversing lens whose photo has dark and warm reflections (Skoda): the
 * whole lens lights in reverse with its own shading, and none of it glows red.
 */
const REVERSE_LENS: Record<string, [number, number, number, number]> = {
  'skoda_rally_lamps.png': [262, 216, 478, 306],
};
/**
 * Tail lamps whose running and brake light come from the same bulb (5 / 21 W, Skoda): the whole red lens lights in both, clearly
 * brighter with the brake.
 */
const ONE_BULB = new Set(['skoda_rally_lamps.png']);
const ONE_BULB_NIGHT: LampNight = {
  idle: 0.13,
  on: 0.6,
  day: { idle: 0.3, on: 1.15 },
};
/**
 * Tint of a sheet that is a bright photo of the lamp: it carries its own daylight, so lit again by the sun it looks milky (Skoda).
 * The glow is not tinted.
 */
const SHEET_TINT: Record<string, number> = {
  'skoda_rally_lamps.png': 0xbcbcbc,
};
/** Tail sheets with no reversing lens: their pale pixels are light guides behind the red glass (RS6: its reversing lamp is a part of its own). */
const NO_REVERSE = new Set(['audi_rs6_lamps.png']);
const srcSheets = new Map<string, Promise<HTMLImageElement>>();

function sheetFor(file: string): Promise<HTMLImageElement> {
  let sheet = srcSheets.get(file);
  if (!sheet) {
    sheet = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = new URL(`models/cars/${file}`, location.href).href;
    });
    srcSheets.set(file, sheet);
  }
  return sheet;
}

/** Pixels of the sheet joined to `seed` (x, y) through non-black pixels: one lens, cut off from its neighbours by a dark outline. */
function lensRegion(
  px: Uint8ClampedArray,
  [sx, sy]: [number, number],
): Uint8Array {
  const inside = new Uint8Array(SRC_SIZE * SRC_SIZE);
  const todo = [sy * SRC_SIZE + sx];
  while (todo.length) {
    const i = todo.pop()!;
    const p = i * 4;
    if (inside[i] || px[p] + px[p + 1] + px[p + 2] < 77) continue;
    inside[i] = 1;
    const x = i % SRC_SIZE;
    if (x > 0) todo.push(i - 1);
    if (x < SRC_SIZE - 1) todo.push(i + 1);
    if (i >= SRC_SIZE) todo.push(i - SRC_SIZE);
    if (i < SRC_SIZE * (SRC_SIZE - 1)) todo.push(i + SRC_SIZE);
  }
  return inside;
}

/** Size a tiled source texture is drawn at (the files are 64 - 256 px). */
const TILE_SIZE = 256;

/**
 * A grille that keeps the source model's own repeating colour and normal maps on its own tiled UVs: gloss black plastic,
 * the cells standing out by the normal map. Flat black until the files have loaded.
 */
function srcTile(colorFile: string, normalFile?: string): Material {
  const tile = (file: string | undefined, fill: string, color: boolean) => {
    const t = canvas(
      TILE_SIZE,
      TILE_SIZE,
      (g) => {
        g.fillStyle = fill;
        g.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
      },
      color,
    );
    t.wrapS = t.wrapT = RepeatWrapping;
    if (file)
      sheetFor(file)
        .then((img) => {
          const g = (t.image as HTMLCanvasElement).getContext('2d')!;
          g.drawImage(img, 0, 0, TILE_SIZE, TILE_SIZE);
          t.needsUpdate = true;
        })
        .catch(() => {});
    return t;
  };
  const mat = new MeshStandardMaterial({
    map: tile(colorFile, '#0a0a0b', true),
    normalMap: tile(normalFile, '#8080ff', false),
    roughness: 0.42,
    metalness: 0.15,
  });
  // glTF's normal maps without stored tangents: green runs the other way (as GLTFLoader sets it).
  mat.normalScale.set(1, -1);
  return mat;
}

/**
 * A part that keeps the source model's own texture and UVs (scripts/car-model/glb-src-parts.py): material name
 * `src:<kind>:<file in public/models/cars/>`. `int` = the sheet as it is (seat fabric, cockpit), matt, back faces dark; `shell` (no file) = dark plastic;
 * `lamp` = head lamp: the sheet, its bright neutral pixels glow with the lights on (`headLamp`; `src:lamp:<file>:mirror` = a
 * sheet of polished reflectors: metal where it is neutral, coloured pixels such as an amber indicator stay plastic); `tail` = brake lamp (setBrake): the red pixels glow, the bright neutral ones light in reverse
 * (`src:tail:<file>:<x>,<y>` = only the lens around that sheet pixel, when the clear ribbed trim behind the red cover must stay dark). The maps
 * stay dark until the sheet has loaded. Alpha comes from the sheet (clear lens areas show the reflector behind them).
 * `reverse` = a reversing lamp of its own behind red glass: the whole sheet area lights white in reverse, through the glass (`CarModel`).
 * `src:tile:<colour>:<normal>` = a repeating texture with its normal map (`srcTile`).
 */
function srcPart(name: string): Material {
  const [, kind, file, seedText] = name.split(':');
  // Tail lamps only; a head lamp's fourth field is `mirror`.
  const seed = seedText?.split(',').map(Number) as [number, number] | undefined;
  // Closed back of an open source shell (glb-src-parts.py `shells`): dark plastic.
  if (kind === 'shell')
    return new MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.6 });
  if (kind === 'tile') return srcTile(file, seedText);
  const blank = (fill: string) =>
    tiling(
      lampSheet(SRC_SIZE, SRC_SIZE, (g) => {
        g.fillStyle = fill;
        g.fillRect(0, 0, SRC_SIZE, SRC_SIZE);
      }),
      1,
    );
  const map = blank('#1a1a1c');
  if (kind === 'int') {
    sheetFor(file)
      .then((img) => {
        const g = (map.image as HTMLCanvasElement).getContext('2d')!;
        g.drawImage(img, 0, 0, SRC_SIZE, SRC_SIZE);
        map.needsUpdate = true;
      })
      .catch(() => {});
    const mat = new MeshStandardMaterial({
      map,
      roughness: 0.9,
      side: DoubleSide,
    });
    // Source cockpits are single sheets seen from the front: their back faces (an open seat back seen from the rear seats)
    // draw as a dark plastic shell instead of the fabric's inside.
    gpuMaterial(mat, 'dark back');
    mat.onBeforeCompile = (s) => {
      addWorldUniforms(s);
      s.fragmentShader = s.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = vec3(0.03);',
      );
    };
    return mat;
  }
  const glow = blank('#000');
  const mirror = kind === 'lamp' && seedText === 'mirror';
  // `mirror`: the metalness of each sheet pixel (the metalness map's blue channel).
  const metal = mirror ? blank('#000') : undefined;
  if (metal) metal.colorSpace = NoColorSpace; // data, not colour
  const reverseGlow =
    kind === 'reverse' || (kind === 'tail' && !NO_REVERSE.has(file))
      ? blank('#000')
      : undefined;
  const clear = kind === 'tail' && CLEAR_INTERIOR.has(file);
  // Any other tail sheet: the deep red lens glows, its bulb / LED hot spots (the pale pink parts of the photo
  // the sheet was made from) at full, and the running light is the hot spots alone.
  const oneBulb = kind === 'tail' && ONE_BULB.has(file);
  const split = kind === 'tail' && !clear && !oneBulb;
  const idleGlow = split ? blank('#000') : undefined;
  // The white reversing lens together with the brake light.
  const reverseBrake = oneBulb ? blank('#000') : undefined;
  const loaded = sheetFor(file)
    .then((img) => {
      const g = (map.image as HTMLCanvasElement).getContext('2d')!;
      g.clearRect(0, 0, SRC_SIZE, SRC_SIZE);
      g.drawImage(img, 0, 0, SRC_SIZE, SRC_SIZE);
      const px = g.getImageData(0, 0, SRC_SIZE, SRC_SIZE).data;
      if (metal) {
        const gm = (metal.image as HTMLCanvasElement).getContext('2d')!;
        const out = gm.createImageData(SRC_SIZE, SRC_SIZE);
        for (let n = 0; n < SRC_SIZE * SRC_SIZE; n++) {
          const [r, gr, b] = [px[n * 4], px[n * 4 + 1], px[n * 4 + 2]];
          const coloured = Math.max(r, gr, b) - Math.min(r, gr, b) >= 60;
          out.data.fill(coloured ? 40 : 235, n * 4, n * 4 + 3);
          out.data[n * 4 + 3] = 255;
        }
        gm.putImageData(out, 0, 0);
        metal.needsUpdate = true;
      }
      // A bulb / LED hot spot: a pale pink pixel of the photo the sheet was made from.
      const hotSpot = (n: number): boolean => {
        const r = px[n * 4];
        const gr = px[n * 4 + 1];
        return (
          split && paleRed(r, gr, px[n * 4 + 2]) && r > 150 && gr < 0.8 * r
        );
      };
      const inReverseLens = (n: number): boolean => {
        if (!REVERSE_LENS[file]) return false;
        const [x0, y0, x1, y1] = REVERSE_LENS[file];
        const x = n % SRC_SIZE;
        const y = (n / SRC_SIZE) | 0;
        return x >= x0 && x < x1 && y >= y0 && y < y1;
      };
      // `red` = glow in pure red at the sheet's red level (a tail lamp's sheet colour is often orange or pink once it glows).
      const paint = (
        t: CanvasTexture,
        f: (r: number, gr: number, b: number, n: number) => number,
        red = false,
      ) => {
        const c = (t.image as HTMLCanvasElement).getContext('2d')!;
        const d = c.createImageData(SRC_SIZE, SRC_SIZE);
        for (let i = 0; i < px.length; i += 4) {
          const v =
            red && inReverseLens(i >> 2)
              ? 0
              : f(px[i], px[i + 1], px[i + 2], i >> 2) * (px[i + 3] / 255);
          const r = px[i];
          d.data[i] = r * v;
          d.data[i + 1] = (red ? r * 0.03 : px[i + 1]) * v;
          d.data[i + 2] = (red ? r * 0.015 : px[i + 2]) * v;
          d.data[i + 3] = 255;
        }
        c.putImageData(d, 0, 0);
        t.needsUpdate = true;
      };
      const lum = (r: number, gr: number, b: number) => (r + gr + b) / 765;
      const lens = kind === 'tail' && seed ? lensRegion(px, seed) : undefined;
      if (kind === 'tail') {
        paint(
          glow,
          (r, gr, b, n) =>
            strongRed(r, gr)
              ? 1
              : hotSpot(n)
                ? 1
                : clear &&
                    n >> 9 > CLEAR_FROM_ROW &&
                    !lens?.[n] &&
                    Math.max(r, gr, b) - Math.min(r, gr, b) < 70
                  ? lum(r, gr, b) ** 1.5
                  : 0,
          true,
        );
        if (idleGlow)
          paint(
            idleGlow,
            (r, gr, _b, n) =>
              strongRed(r, gr) ? IDLE_LENS_SRGB : hotSpot(n) ? 1 : 0,
            true,
          );
        if (reverseGlow)
          paint(reverseGlow, (r, gr, b, n) => {
            if (REVERSE_LENS[file])
              return inReverseLens(n) ? lum(r, gr, b) ** 0.4 : 0;
            return (!lens || lens[n]) &&
              Math.max(r, gr, b) - Math.min(r, gr, b) < 40 &&
              lum(r, gr, b) > 0.6
              ? 1
              : 0;
          });
        paintReverseRunning(m);
        if (reverseBrake) paintReverseWith(reverseBrake, reverseGlow!, glow, 1);
      }
      // Reversing lamp: the whole panel, shaded by its own texture.
      else if (kind === 'reverse')
        paint(reverseGlow!, (r, gr, b) => lum(r, gr, b) ** 0.35);
      // Head lamp: the neutral pixels (bulb, reflector, clear lens) light up, the amber indicator stays dark. A lit lamp fills
      // its whole lens, so the darker reflector / projector greys glow too (`** 0.4`), the black housing hardly.
      else {
        paint(glow, (r, gr, b) =>
          Math.max(r, gr, b) - Math.min(r, gr, b) < 60
            ? lum(r, gr, b) ** 0.4
            : 0,
        );
        // Bulbs / housings drawn as flat swatches: their own glow.
        const gc = (glow.image as HTMLCanvasElement).getContext('2d')!;
        for (const [u0, v0, u1, v1, colour] of HEAD_SWATCHES[file] ?? []) {
          gc.fillStyle = colour;
          gc.fillRect(
            u0 * SRC_SIZE,
            v0 * SRC_SIZE,
            (u1 - u0) * SRC_SIZE,
            (v1 - v0) * SRC_SIZE,
          );
        }
      }
      map.needsUpdate = true;
    })
    .catch(() => {}); // no sheet: the dark placeholder stays
  const m = new MeshPhysicalMaterial({
    map,
    color: SHEET_TINT[file] ?? 0xffffff,
    emissive: 0xffffff,
    emissiveMap: glow,
    emissiveIntensity: clear ? 0.02 : kind === 'tail' ? 0.35 : 0.5,
    transparent: true,
    side: DoubleSide,
    roughness: mirror ? 0.12 : 0.16,
    metalness: mirror ? 1 : 0.1,
    metalnessMap: metal ?? null,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
  });
  // The glow map is painted once the sheet has loaded: `CarModel` builds the lamp halos after that.
  m.userData.lampLoaded = loaded;
  if (kind === 'reverse') {
    m.userData.reverseHalo = true;
    return lamp(m, 2.2, reverseGlow);
  }
  // A polished reflector's shading would burn out at a painted lamp's level.
  if (kind !== 'tail') return headLamp(m, mirror ? 3 : 6);
  m.userData.reverseHalo = REVERSE_HALO.has(file);
  lamp(
    m,
    1.2,
    reverseGlow,
    split ? SPLIT_NIGHT : oneBulb ? ONE_BULB_NIGHT : LENS_NIGHT,
    idleGlow,
  );
  m.userData.brakeLamp.reverseBrake = reverseBrake;
  return m;
}

/** 2 x 2 twill carbon weave, ~5 mm tows (tiling, box-projected UVs in metres). */
function carbonWeave(): CanvasTexture {
  return tiling(
    canvas(16, 16, (g) => {
      g.fillStyle = '#17181b';
      g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#2b2d32';
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 4; i++)
          if ((i + j) % 4 < 2) g.fillRect(i * 4, j * 4, 4, 4);
    }),
    0.02,
  );
}

/** Tiling texture for metre UVs: `tile` = size of one canvas repeat in metres. */
function tiling(t: CanvasTexture, tile: number): CanvasTexture {
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(1 / tile, 1 / tile);
  return t;
}

/** Grained red rubber in metre UVs, 0.16 m a tile: colour with scuffs and a pebbled normal map. */
function redRubberMaps(): { map: CanvasTexture; normal: CanvasTexture } {
  const N = 256;
  const rng = new Rng(500);
  const wrapped = (g: CanvasRenderingContext2D, draw: () => void) => {
    for (const dx of [-N, 0, N])
      for (const dy of [-N, 0, N]) {
        g.setTransform(1, 0, 0, 1, dx, dy);
        draw();
      }
  };
  const map = canvas(N, N, (g) => {
    g.fillStyle = '#8a2020';
    g.fillRect(0, 0, N, N);
    for (let i = 0; i < 90; i++) {
      const [x, y, r] = [rng.next() * N, rng.next() * N, 8 + rng.next() * 26];
      const dark = rng.next() < 0.5;
      wrapped(g, () => {
        const f = g.createRadialGradient(x, y, 0, x, y, r);
        f.addColorStop(
          0,
          dark ? 'rgba(70,16,16,0.05)' : 'rgba(168,92,80,0.05)',
        );
        f.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = f;
        g.fillRect(x - r, y - r, 2 * r, 2 * r);
      });
    }
    for (let i = 0; i < 30; i++) {
      const [x, y, len] = [rng.next() * N, rng.next() * N, 3 + rng.next() * 14];
      const a = rng.next() * Math.PI;
      const c = `rgba(190,130,118,${0.08 + rng.next() * 0.14})`;
      wrapped(g, () => {
        g.strokeStyle = c;
        g.lineWidth = 0.8;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
        g.stroke();
      });
    }
  });
  const normal = canvas(N, N, (g) => {
    g.fillStyle = '#8080ff';
    g.fillRect(0, 0, N, N);
    for (let i = 0; i < 9000; i++) {
      const v = () => 128 + Math.round((rng.next() - 0.5) * 44);
      g.fillStyle = `rgb(${v()},${v()},250)`;
      g.fillRect(rng.next() * N, rng.next() * N, 2, 2);
    }
  });
  normal.colorSpace = NoColorSpace;
  return { map: tiling(map, 0.16), normal: tiling(normal, 0.16) };
}

/**
 * The Yugo's rear lamp sections in metres of the car's rear view (|x|, y; mirrored to the other side), as the source
 * model cuts them: amber outboard over red, clear inboard over red, and the fog lamp under the bumper.
 */
const KORAL: Record<
  'red' | 'amber' | 'clear',
  [number, number, number, number][]
> = {
  red: [
    [0.358, 0.497, 0.494, 0.589],
    [0.494, 0.497, 0.667, 0.589],
    [0.355, 0.284, 0.447, 0.329],
  ],
  amber: [[0.487, 0.589, 0.667, 0.677]],
  clear: [[0.358, 0.589, 0.487, 0.677]],
};
/** The sheet's window on the rear view: x from -0.7 to 0.7 m, y from 0.2 to 0.7 m. */
const KORAL_X = 1.4;
const KORAL_Y = [0.2, 0.5];

/**
 * The colour map of the Yugo's `kind` sections and their glow map (painted on demand: the amber is never lit), laid out
 * for the metre UVs (x, y) of the faces turned to the back; the thin side faces take the edge colour.
 */
function koralMaps(kind: keyof typeof KORAL): {
  map: CanvasTexture;
  glow: () => CanvasTexture;
} {
  const [W, H] = [1024, 512];
  const [px, py] = [W / KORAL_X, H / KORAL_Y[1]];
  const tint = { red: RED_LENS, amber: AMBER_LENS, clear: CLEAR_LENS }[kind];
  const sheet = (
    base: string,
    draw: typeof paintLens | typeof paintLensGlow,
  ) => {
    const t = lampSheet(W, H, (g) => {
      g.fillStyle = base;
      g.fillRect(0, 0, W, H);
      for (const [x0, y0, x1, y1] of KORAL[kind])
        for (const s of [1, -1]) {
          const x = (Math.min(s * x0, s * x1) + KORAL_X / 2) * px;
          const y = (y0 - KORAL_Y[0]) * py;
          const [w, h] = [(x1 - x0) * px, (y1 - y0) * py];
          if (draw === paintLens)
            paintLens(g, x, y, w, h, tint, 0.008 * py, 0.004 * px);
          else paintLensGlow(g, x, y, w, h, 0.008 * py);
        }
    });
    t.repeat.set(1 / KORAL_X, 1 / KORAL_Y[1]);
    t.offset.set(0.5, -KORAL_Y[0] / KORAL_Y[1]);
    return t;
  };
  return {
    map: sheet(tint.edge, paintLens),
    glow: () => sheet('#000000', paintLensGlow),
  };
}

/** Glossy moulded plastic over a mirror-like backing. */
function koralLens(
  map: CanvasTexture,
  extra: MeshPhysicalMaterialParameters = {},
): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    map,
    roughness: 0.3,
    metalness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    envMapIntensity: 0.9,
    emissiveIntensity: 0,
    ...extra,
  });
}

let weaveTiles: { map: CanvasTexture; normal: CanvasTexture } | undefined;

/**
 * Moulded lamp lenses (the Porsche 930's own lenses): square pyramids on a 45 degree lattice, 6 mm apart, in box-projected
 * metre UVs (a 64 px tile = 24 mm). A grey map holds the faceting light from the upper left (dark / mid / bright facets) and
 * a normal map the facet slopes, so the lens glitters with the sun. Shared by the `*weave` parts.
 */
function lensWeave(): { map: CanvasTexture; normal: CanvasTexture } {
  if (!weaveTiles) {
    const S = 64;
    const P = 16;
    const TILT = (40 * Math.PI) / 180;
    // Which way the facet under pixel (x, y) leans, as a unit vector in the canvas plane.
    const lean = (x: number, y: number): [number, number] => {
      const u = (x + y) / P;
      const v = (x - y) / P;
      const a = u - Math.floor(u) - 0.5;
      const b = v - Math.floor(v) - 0.5;
      const k = Math.SQRT1_2;
      if (Math.abs(a) > Math.abs(b)) return a > 0 ? [k, k] : [-k, -k];
      return b > 0 ? [k, -k] : [-k, k];
    };
    const tile = (
      shade: (dx: number, dy: number) => [number, number, number],
      color: boolean,
    ) =>
      tiling(
        canvas(
          S,
          S,
          (g) => {
            const d = g.createImageData(S, S);
            for (let y = 0; y < S; y++)
              for (let x = 0; x < S; x++) {
                const [dx, dy] = lean(x, y);
                const i = (y * S + x) * 4;
                [d.data[i], d.data[i + 1], d.data[i + 2]] = shade(dx, dy);
                d.data[i + 3] = 255;
              }
            g.putImageData(d, 0, 0);
          },
          color,
        ),
        0.024,
      );
    weaveTiles = {
      map: tile((dx, dy) => {
        const v = 185 + 70 * (-dx - dy) * Math.SQRT1_2;
        return [v, v, v];
      }, true),
      normal: tile((dx, dy) => {
        const s = Math.sin(TILT);
        return [
          (dx * s * 0.5 + 0.5) * 255,
          (dy * s * 0.5 + 0.5) * 255,
          (Math.cos(TILT) * 0.5 + 0.5) * 255,
        ];
      }, false),
    };
  }
  return weaveTiles;
}

/** `tailbowl`'s glow: the share of a bulb (UV x = the stop / tail bulb, `axis` 0; UV y = the reversing bulb, 1) as a grey ramp. */
function bulbLevels(axis: 0 | 1): CanvasTexture {
  const S = 64;
  const t = lampSheet(S, S, (g) => {
    const d = g.createImageData(S, S);
    for (let i = 0; i < S * S; i++) {
      const level = (axis ? (i / S) | 0 : i % S) / (S - 1);
      d.data.fill(Math.round(255 * level ** (1 / 2.2)), i * 4, i * 4 + 3);
      d.data[i * 4 + 3] = 255;
    }
    g.putImageData(d, 0, 0);
  });
  t.channel = 1;
  return t;
}

/** Polished inside of a tail lamp. COLOR_0 = colour and shade, the second UV set = how much of a bulb each point shows (`bulbLevels`). */
function lampInside(): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial({
    color: 0xe6e6e4,
    vertexColors: true,
    roughness: 0.2,
    metalness: 0.55,
    emissive: 0xff5a3c,
    emissiveMap: bulbLevels(0),
    emissiveIntensity: 0,
  });
  // The halo sits round the part the bulb lights, not round the whole lamp.
  m.userData.haloFrom = 0.15;
  return m;
}

/**
 * Polished inside of a head lamp with its bulb, by day clear and dark where it is deep. COLOR_0 = colour and shade, the
 * second UV set = how much of the bulb each point shows, as in `lampInside`.
 */
function headInside(on = 5): MeshPhysicalMaterial {
  return headLamp(
    new MeshPhysicalMaterial({
      color: 0xd4d8dc,
      vertexColors: true,
      // (through the flutes of its glass everything is drawn out in upright strips; UVs as for `lampflutes`)
      normalMap: lensRibs().normal,
      normalScale: new Vector2(0.3, 0.3),
      roughness: 0.24,
      metalness: 0.85,
      emissive: 0xfff0d2,
      emissiveMap: bulbLevels(0),
    }),
    on,
  );
}

let wireTiles: { map: CanvasTexture; normal: CanvasTexture } | undefined;

/** Thin round wires crossing at 45 degrees, 7 mm apart, over black holes (metre UVs): their colour and their slopes. */
function wireMesh(): { map: CanvasTexture; normal: CanvasTexture } {
  if (!wireTiles) {
    const S = 128;
    const CELLS = 2;
    const HALF = 0.15; // half a wire's width, in cells
    // Across the two sets of wires at a pixel: -1 .. 1 on a wire, further off it.
    const across = (x: number, y: number): [number, number] => {
      const f = (t: number) => (t - Math.round(t)) / HALF;
      return [f(((x + y) * CELLS) / S), f(((x - y) * CELLS) / S)];
    };
    const tile = (
      pixel: (a: number, b: number) => [number, number, number],
      color: boolean,
    ) =>
      tiling(
        canvas(
          S,
          S,
          (g) => {
            for (let y = 0; y < S; y++)
              for (let x = 0; x < S; x++) {
                const [r, gr, b] = pixel(...across(x + 0.5, y + 0.5));
                g.fillStyle = `rgb(${Math.round(r)},${Math.round(gr)},${Math.round(b)})`;
                g.fillRect(x, y, 1, 1);
              }
          },
          color,
        ),
        0.0198, // 2 cells: wires 7 mm apart are 9.9 mm apart across the tile
      );
    wireTiles = {
      map: tile((a, b) => {
        const d = Math.min(Math.abs(a), Math.abs(b));
        const v = d < 1 ? 92 - 50 * d * d : 5;
        return [v, v, v + 2];
      }, true),
      normal: tile((a, b) => {
        const first = Math.abs(a) < Math.abs(b);
        const s = first ? a : b;
        if (Math.abs(s) >= 1) return [127.5, 127.5, 255];
        const n = 0.8 * s * Math.SQRT1_2;
        const z = Math.sqrt(1 - 0.64 * s * s);
        // (canvas y runs down, a normal map's green up)
        return [
          (n * 0.5 + 0.5) * 255,
          ((first ? -n : n) * 0.5 + 0.5) * 255,
          (z * 0.5 + 0.5) * 255,
        ];
      }, false),
    };
  }
  return wireTiles;
}

let ribTiles: { map: CanvasTexture; normal: CanvasTexture } | undefined;

/** Upright half-round ribs, 6 mm apart, in box-projected metre UVs (a 64 px tile = 4 ribs): a grey map and their slopes. */
function lensRibs(): { map: CanvasTexture; normal: CanvasTexture } {
  if (!ribTiles) {
    const S = 64;
    const RIBS = 4;
    const tile = (
      column: (slope: number) => [number, number, number],
      color: boolean,
    ) =>
      tiling(
        canvas(
          S,
          S,
          (g) => {
            for (let x = 0; x < S; x++) {
              const u = ((x + 0.5) * RIBS) / S;
              const [r, gr, b] = column(2 * (u - Math.floor(u)) - 1);
              g.fillStyle = `rgb(${Math.round(r)},${Math.round(gr)},${Math.round(b)})`;
              g.fillRect(x, 0, 1, S);
            }
          },
          color,
        ),
        0.024,
      );
    ribTiles = {
      map: tile((s) => {
        const v = 225 - 45 * s - 70 * s ** 4;
        return [v, v, v];
      }, true),
      normal: tile((s) => {
        const nx = 0.6 * s;
        return [
          (nx * 0.5 + 0.5) * 255,
          127.5,
          (Math.sqrt(1 - nx * nx) * 0.5 + 0.5) * 255,
        ];
      }, false),
    };
  }
  return ribTiles;
}

let prismTiles: { shade: CanvasTexture; normal: CanvasTexture } | undefined;

/**
 * Small prisms moulded in the back of a lamp's glass, side by side and in rows, 6 mm each in the UVs' metres (a tile = 4 x 4): how
 * much light each point lets through, and their slopes. UVs that stay at the middle of a row (3 mm) = plain upright ribs.
 */
function lensPrisms(): { shade: CanvasTexture; normal: CanvasTexture } {
  if (!prismTiles) {
    const S = 128;
    const CELL = S / 4;
    const tile = (
      pixel: (s: number, t: number) => [number, number, number],
      color: boolean,
    ) => {
      const c = canvas(
        S,
        S,
        (g) => {
          for (let y = 0; y < S; y++)
            for (let x = 0; x < S; x++) {
              const at = (v: number) => (2 * ((v + 0.5) % CELL)) / CELL - 1;
              const [r, gr, b] = pixel(at(x), at(y)).map(Math.round);
              g.fillStyle = `rgb(${r},${gr},${b})`;
              g.fillRect(x, y, 1, 1);
            }
        },
        color,
      );
      // Plain ribs do not change along v: sharper sampling would only see that way and leave them dotted from a few metres.
      c.anisotropy = 1;
      return tiling(c, 0.024);
    };
    prismTiles = {
      shade: tile((s, t) => {
        // (each gathers the light to one side of its middle, like the real ones)
        const across = 1 - Math.min(1, Math.abs(s - 0.15)) ** 1.5;
        const v = 255 * (0.08 + 0.92 * across * (1 - 0.65 * t ** 4));
        return [v, v, v];
      }, false),
      normal: tile((s, t) => {
        const nx = 0.55 * s;
        const ny = -0.45 * t ** 3;
        return [
          (nx * 0.5 + 0.5) * 255,
          (ny * 0.5 + 0.5) * 255,
          (Math.sqrt(1 - nx * nx - ny * ny) * 0.5 + 0.5) * 255,
        ];
      }, false),
    };
  }
  return prismTiles;
}

/** How much light moulded ribs let through: full on their backs, less in the grooves (a tile = 4 ribs). */
function ribShade(): CanvasTexture {
  const t = canvas(64, 4, (g) => {
    for (let x = 0; x < 64; x++) {
      const s = 2 * (((x + 0.5) / 16) % 1) - 1;
      const v = Math.round(255 - 150 * Math.abs(s) ** 4);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, 0, 1, 4);
    }
  });
  return tiling(t, 0.024);
}

function ribbedReflector(): MeshPhysicalMaterial {
  const { map, normal } = lensRibs();
  return new MeshPhysicalMaterial({
    color: 0xc4c8cc,
    map,
    normalMap: normal,
    roughness: 0.22,
    metalness: 0.55,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  });
}

/** `ribbedReflector` that lights red with the brake (`on`) and at night (`night`), dark by day. */
function redRibs(on: number, night: LampNight): MeshPhysicalMaterial {
  const m = ribbedReflector();
  m.emissive.set(0xff0000);
  m.emissiveMap = lensRibs().map;
  m.emissiveIntensity = 0;
  // The night glow: round this bowl alone, not cut by the bumper behind it.
  m.userData.haloFrom = 0.15;
  m.userData.haloPull = 0.2;
  return lamp(m, on, undefined, night);
}

/**
 * Headlight in lamp space - a blade that widens outwards: top edge from (0, 0.5) up to
 * (0.87, 0.04), flat bottom edge at v 0.95, outer edge from (0.8, 0.85) up to the tip
 * (0.97, 0.15). Layout after the works car: gloss-black housing; a row of four faceted
 * chrome reflector modules under the top edge (slanted dividers); a frosted light guide
 * (DRL) along the bottom that turns up the outer edge.
 */
function headlightMaps(): { map: CanvasTexture; glow: CanvasTexture } {
  const W = 768;
  const H = 192;
  type P = [number, number];
  const topAt = (u: number) => 0.5 - 0.53 * Math.min(u, 0.87) + 0.08; // inside the frame
  const outerAt = (v: number) => 0.925 - (v - 0.15) / 4.12; // inside the outer edge
  const path = (g: CanvasRenderingContext2D, pts: P[]) => {
    g.beginPath();
    pts.forEach(([u, v], i) =>
      i ? g.lineTo(u * W, v * H) : g.moveTo(u * W, v * H),
    );
    g.closePath();
  };
  // Light guide: bottom band + the leg up the outer edge.
  const guide: P[] = [
    [0.08, 0.74],
    [outerAt(0.74) - 0.05, 0.74],
    [outerAt(0.3) - 0.05, 0.3],
    [outerAt(0.3), 0.3],
    [outerAt(0.88), 0.88],
    [0.1, 0.88],
  ];
  const guideCore: P[] = [
    [0.1, 0.79],
    [outerAt(0.79) - 0.03, 0.79],
    [outerAt(0.34) - 0.03, 0.34],
    [outerAt(0.34) - 0.015, 0.34],
    [outerAt(0.83) - 0.012, 0.83],
    [0.11, 0.83],
  ];
  // Reflector modules: between the top edge and the guide, dividers leaning outwards.
  const lean = 0.035;
  const gap = 0.008;
  const edges = [0.1, 0.25, 0.41, 0.575, 0.735];
  const modules: P[][] = edges.slice(0, -1).map((u0, i) => {
    const u1 = edges[i + 1];
    return [
      [u0 + gap, 0.69],
      [u1 - gap, 0.69],
      [u1 - gap + lean, topAt(u1 - gap + lean)],
      [u0 + gap + lean, topAt(u0 + gap + lean)],
    ];
  });
  const FACETS = [
    '#ffffff',
    '#a9b3be',
    '#eef2f6',
    '#7c8691',
    '#d6dde5',
    '#98a2ad',
  ];

  /** Each module's LED emitter (canvas px), filled in while the map is drawn. */
  const leds: [number, number][] = [];
  const map = lampSheet(W, H, (g) => {
    g.fillStyle = '#050607';
    g.fillRect(0, 0, W, H);
    modules.forEach((m, k) => {
      g.save();
      path(g, m);
      g.clip();
      // Faceted reflector: a fan of flat chrome facets around the LED.
      const cx = ((m[0][0] + m[1][0]) / 2 + lean * 0.4) * W;
      const cy = ((m[0][1] + m[3][1]) / 2 + 0.06) * H;
      leds.push([cx, cy]);
      const R = W * 0.25;
      const n = 11;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2 + k * 0.7;
        const a1 = ((i + 1) / n) * Math.PI * 2 + k * 0.7;
        g.fillStyle = FACETS[(i * 5 + k * 2) % FACETS.length];
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R);
        g.lineTo(cx + Math.cos(a1) * R, cy + Math.sin(a1) * R);
        g.closePath();
        g.fill();
      }
      // Fine reflector ribs + shading towards the top (under the housing lip).
      g.strokeStyle = 'rgba(20, 24, 30, 0.18)';
      g.lineWidth = 1;
      for (let x = -H; x < W; x += 5) {
        g.beginPath();
        g.moveTo(x, H);
        g.lineTo(x + H * 0.45, 0);
        g.stroke();
      }
      const shade = g.createLinearGradient(0, m[3][1] * H, 0, 0.69 * H);
      shade.addColorStop(0, 'rgba(5, 6, 8, 0.5)');
      shade.addColorStop(0.35, 'rgba(5, 6, 8, 0.05)');
      shade.addColorStop(1, 'rgba(5, 6, 8, 0)');
      g.fillStyle = shade;
      g.fillRect(0, 0, W, H);
      // LED emitter.
      const led = g.createRadialGradient(cx, cy, 1, cx, cy, H * 0.09);
      led.addColorStop(0, '#ffffff');
      led.addColorStop(0.5, '#eef3fa');
      led.addColorStop(1, 'rgba(238, 243, 250, 0)');
      g.fillStyle = led;
      g.beginPath();
      g.arc(cx, cy, H * 0.09, 0, Math.PI * 2);
      g.fill();
      g.restore();
    });
    // Frosted light guide with its segment marks.
    const frost = g.createLinearGradient(0, 0.74 * H, 0, 0.88 * H);
    frost.addColorStop(0, '#aeb7c1');
    frost.addColorStop(0.5, '#e4e9ef');
    frost.addColorStop(1, '#97a1ac');
    path(g, guide);
    g.fillStyle = frost;
    g.fill();
    g.save();
    path(g, guide);
    g.clip();
    g.strokeStyle = 'rgba(60, 68, 78, 0.5)';
    g.lineWidth = 2;
    for (const u of edges.slice(1)) {
      g.beginPath();
      g.moveTo((u - 0.01) * W, 0.9 * H);
      g.lineTo((u + 0.01) * W, 0.72 * H);
      g.stroke();
    }
    g.restore();
    path(g, guideCore);
    g.fillStyle = '#ffffff';
    g.fill();
  });
  // Lights on: the low-beam LEDs blaze, their reflector modules light round them, the light guide glows.
  const glow = lampSheet(W, H, (g) => {
    g.fillStyle = '#000000';
    g.fillRect(0, 0, W, H);
    modules.forEach((m, k) => {
      g.save();
      path(g, m);
      g.clip();
      g.fillStyle = '#4a4e54';
      g.fillRect(0, 0, W, H);
      const [cx, cy] = leds[k];
      const led = g.createRadialGradient(cx, cy, 1, cx, cy, H * 0.14);
      led.addColorStop(0, '#ffffff');
      led.addColorStop(0.45, '#d8dce2');
      led.addColorStop(1, 'rgba(74, 78, 84, 0)');
      g.fillStyle = led;
      g.fillRect(0, 0, W, H);
      g.restore();
    });
    path(g, guide);
    g.fillStyle = '#3a3f46';
    g.fill();
    path(g, guideCore);
    g.fillStyle = '#ffffff';
    g.fill();
  });
  return { map, glow };
}

/**
 * E46 coupe tail lamp in lamp space ('corner' wrap, fitted to the Bimmer M3's lamp: u 0 = its inner end on the boot
 * lid at |x| 0.465, u 0.6 - 1 = the rounded corner onto the side; v 0 = the lamp's top edge at y 0.841, v 1 = its
 * lower edge on the groove under the lamp at y 0.658 - cars/bimmer-m3/DETAILS.md "Tail lamps"). The lamp is 0.511 x
 * 0.183 m in u / v (`span`), so texture px are not square: round things are drawn as ellipses (`PXU` / `PXV`). Layout of the facelift / M3 clear-top lamps (shapes
 * only, from reference photos): two pieces split at the boot lid's edge (`split`). Fender piece: a clear top section
 * (indicator: frosted, LED grid behind) over a bright red lens with a ring of LED dots (tail light: glows at idle).
 * Lid piece: lower than the fender piece, rounded at the trunk end, red with a slim clear reversing strip near its top.
 * Which part lights: tail / brake = the red lens only (both pieces, `glow`); reverse = the lid piece's white strip only
 * (`reverseGlow`); the clear top is the indicator, which the game does not use - never lit.
 */
const TAIL = {
  W: 768,
  H: 192,
  /** Outer end of the lamp, u per v (0 .. 1 in 0.1 steps): the corner piece is shorter at the top (measured on the GLB). */
  end: [
    0.751, 0.788, 0.831, 0.867, 0.901, 0.926, 0.949, 0.969, 0.986, 0.997, 1,
  ],
  /**
   * Dark housing rim (v) at the top / bottom of the fender piece, and half the lid piece's outline stroke: 2.7 mm all
   * round; under both pieces the 4 mm seal in the groove adds to it, so the bottoms line up left to right.
   */
  rim: [0.015, 0.015],
  /** Lamp size in u / v (m). */
  span: [0.511, 0.183],
  /**
   * Gap between the lid piece and the fender piece = the mesh's |x| 0.6 edge, u at v 0 and v 1: u mixes |x| and |z|
   * and the lamp face leans, so the edge slants in u (measured on the GLB; the lid piece is ~40 % of the lamp from behind).
   */
  split: [0.3235, 0.3075],
  /** Fender piece: the clear section runs from the top down to this v (y 0.773). */
  clear: 0.372,
  /**
   * LED ring in the fender piece's red part, a horizontal egg: centre (u, v), u radius towards the lid piece (`ruIn`) and
   * towards the corner (`ruOut`, 1 cm longer - the user's egg shape), v radius, dots. 11 x 8 cm, on the rear face: wrapped
   * round the corner it looked flat and bad.
   */
  ring: { u: 0.445, v: 0.69, ruIn: 0.098, ruOut: 0.117, rv: 0.219, n: 20 },
  /**
   * Lid piece outline (the mesh's `tail` region, model.source.json): its top at y 0.773 = the fender piece's clear /
   * red line (`clear`), so both red parts are the same height; the trunk-side end rounded with r 4.5 cm = 0.088 u x
   * 0.246 v. Above it is body.
   */
  lid: { top: 0.372, ru: 0.088, rv: 0.246 },
  /**
   * Clear reversing strip on the lid piece: [u0, u1, v0, v1] - 11.5 x 3.3 cm, centred across the piece (|x| 0.465 -
   * 0.6 = u 0 - ~0.315), y 0.753 - 0.720 (2 cm below the piece's top).
   */
  reverse: [0.0475, 0.2725, 0.48, 0.66],
};

function tailMaps(): {
  map: CanvasTexture;
  glow: CanvasTexture;
  reverseGlow: CanvasTexture;
} {
  const { W, H, split, clear, ring, lid, rim } = TAIL;
  const [r0, r1, rv0, rv1] = TAIL.reverse;
  /** Texture px per metre across / down the lamp. */
  const PXU = W / TAIL.span[0];
  const PXV = H / TAIL.span[1];
  /** x (px) of the lid / fender gap at height v. */
  const splitX = (v: number) => (split[0] + (split[1] - split[0]) * v) * W;
  /** A round dot of radius r (m) at (x, y) px. */
  const dot = (
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
  ) => {
    g.beginPath();
    g.ellipse(x, y, r * PXU, r * PXV, 0, 0, Math.PI * 2);
    g.fill();
  };
  /** The lamp outline (inner end, top, slanted outer end, bottom). */
  const outline = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    g.moveTo(0, 0);
    for (let i = 0; i <= 10; i++) g.lineTo(TAIL.end[i] * W, (i / 10) * H);
    g.lineTo(0, H);
    g.closePath();
  };
  /** Red lens areas: the lid piece and the fender piece below its clear section. */
  const red = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(splitX(0), 0);
    g.lineTo(splitX(1), H);
    g.lineTo(0, H);
    g.closePath();
    g.moveTo(splitX(clear), clear * H);
    g.lineTo(W, clear * H);
    g.lineTo(W, H);
    g.lineTo(splitX(1), H);
    g.closePath();
  };
  /** The dark gap between the two pieces, 6 px wide. */
  const gap = (g: CanvasRenderingContext2D) => {
    // Below the lid piece's top it straddles the split (half on each piece); above it the lid side is body, so
    // there it lies wholly on the fender piece - the same width all the way up.
    const t = lid.top;
    g.beginPath();
    g.moveTo(splitX(0), 0);
    g.lineTo(splitX(0) + 6, 0);
    g.lineTo(splitX(t) + 6, t * H);
    g.lineTo(splitX(t) + 3, t * H);
    g.lineTo(splitX(1) + 3, H);
    g.lineTo(splitX(1) - 3, H);
    g.lineTo(splitX(t) - 3, t * H);
    g.lineTo(splitX(t), t * H);
    g.closePath();
    g.fill();
  };
  /** LED ring dot centres (px). */
  const ringDots: [number, number][] = [];
  for (let i = 0; i < ring.n; i++) {
    const a = (i / ring.n) * Math.PI * 2;
    ringDots.push([
      (ring.u + (Math.cos(a) > 0 ? ring.ruOut : ring.ruIn) * Math.cos(a)) * W,
      (ring.v + ring.rv * Math.sin(a)) * H,
    ]);
  }
  /** LED dot radius (m). */
  const dotR = 0.0045;
  /** Lid piece outline: straight at the split, rounded at the trunk-side end. */
  const lidPath = (g: CanvasRenderingContext2D) => {
    const [rx, ry] = [lid.ru * W, lid.rv * H];
    const [t, b] = [lid.top * H, H];
    g.beginPath();
    g.moveTo(splitX(lid.top), t);
    g.lineTo(rx, t);
    g.ellipse(rx, t + ry, rx, ry, 0, -Math.PI / 2, Math.PI, true);
    g.lineTo(0, b - ry);
    g.ellipse(rx, b - ry, rx, ry, 0, Math.PI, Math.PI / 2, true);
    g.lineTo(splitX(1), b);
  };
  const reverseRect = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    // Corners r 8 mm on the car (px are not square): softly rounded ends, not a pill (the strip is only 3.3 cm tall).
    g.roundRect(r0 * W, rv0 * H, (r1 - r0) * W, (rv1 - rv0) * H, {
      x: 0.008 * PXU,
      y: 0.008 * PXV,
    });
  };

  const map = lampSheet(W, H, (g) => {
    g.fillStyle = '#1a0a0c'; // housing rim
    g.fillRect(0, 0, W, H);
    g.save();
    outline(g);
    g.clip();
    // Bright red lens, a little inside the rim.
    const lens = g.createLinearGradient(0, 0, 0, H);
    lens.addColorStop(0, '#d81c25');
    lens.addColorStop(1, '#a8121a');
    g.fillStyle = lens;
    g.fillRect(0.01 * W, rim[0] * H, W, (1 - rim[0] - rim[1]) * H);
    // Fine vertical optics in the red.
    g.save();
    red(g);
    g.clip();
    g.strokeStyle = 'rgba(80, 0, 6, 0.12)';
    g.lineWidth = 1;
    for (let x = 2; x < W; x += 4) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
    }
    g.restore();
    // Fender piece's clear top: frosted glass over a grid of LEDs.
    const cl = g.createLinearGradient(0, rim[0] * H, 0, clear * H);
    cl.addColorStop(0, '#f1f3f5');
    cl.addColorStop(1, '#c4c9cf');
    g.fillStyle = cl;
    g.beginPath();
    g.moveTo(splitX(rim[0]), rim[0] * H);
    g.lineTo(W, rim[0] * H);
    g.lineTo(W, clear * H);
    g.lineTo(splitX(clear), clear * H);
    g.closePath();
    g.fill();
    // LED grid behind the clear section: round dots on a 14 mm pitch.
    const pitch = 0.014;
    for (
      let y = rim[0] * H + pitch * PXV * 0.7;
      y < clear * H - pitch * PXV * 0.4;
      y += pitch * PXV
    )
      for (let x = splitX(y / H) + pitch * PXU * 0.8; x < W; x += pitch * PXU) {
        g.fillStyle = '#9aa1aa';
        dot(g, x, y, pitch * 0.3);
        g.fillStyle = '#e6e9ec';
        dot(g, x - pitch * 0.07 * PXU, y - pitch * 0.07 * PXV, pitch * 0.12);
      }
    // LED ring: darker red dots with a highlight.
    for (const [x, y] of ringDots) {
      g.fillStyle = '#7a0a10';
      dot(g, x, y, dotR);
      g.fillStyle = 'rgba(255, 150, 150, 0.6)';
      dot(g, x - dotR * 0.3 * PXU, y - dotR * 0.3 * PXV, dotR * 0.35);
    }
    // Lid piece: clear reversing strip with chrome slats.
    reverseRect(g);
    g.fillStyle = '#c9ced4';
    g.fill();
    g.save();
    reverseRect(g);
    g.clip();
    for (let y = rv0 * H + 2; y < rv1 * H; y += 6) {
      const s = g.createLinearGradient(0, y, 0, y + 4);
      s.addColorStop(0, '#f4f6f8');
      s.addColorStop(1, '#7b838c');
      g.fillStyle = s;
      g.fillRect(r0 * W, y, (r1 - r0) * W, 4);
    }
    g.restore();
    // Gap between the lid piece and the fender piece, and the lid piece's own rim (its top + rounded end).
    g.fillStyle = '#1a0a0c';
    gap(g);
    lidPath(g);
    g.strokeStyle = '#1a0a0c';
    g.lineWidth = 2 * rim[1] * H;
    g.stroke();
    // Glass highlight along the top of each piece.
    for (const [u0, u1, v0] of [
      [split[0], 1, rim[0]],
      [0, split[0], lid.top + 0.035],
    ]) {
      const hl = g.createLinearGradient(0, v0 * H, 0, (v0 + 0.16) * H);
      hl.addColorStop(0, 'rgba(255, 255, 255, 0.3)');
      hl.addColorStop(1, 'rgba(255, 255, 255, 0)');
      g.fillStyle = hl;
      g.fillRect(u0 * W, v0 * H, (u1 - u0) * W, 0.16 * H);
    }
    g.restore();
  });
  // Emissive (x idle 0.5 / brake 1.1 by day, LENS_NIGHT in the dark; the map is sRGB, so '#b0' is ~43 % linear): the LED ring at
  // full red = the tail light, the red lens at ~43 %. Pure red only: a lighter ring washes out to salmon. The clear indicator section stays dark.
  const glow = lampSheet(W, H, (g) => {
    g.fillStyle = '#000000';
    g.fillRect(0, 0, W, H);
    g.save();
    outline(g);
    g.clip();
    red(g);
    g.fillStyle = '#b00800';
    g.fill();
    reverseRect(g);
    g.fillStyle = '#000000';
    g.fill();
    g.fillStyle = '#ff1a0e';
    for (const [x, y] of ringDots) dot(g, x, y, dotR);
    g.fillStyle = '#000000';
    gap(g);
    g.restore();
  });
  const reverseGlow = lampSheet(W, H, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    reverseRect(g);
    g.fillStyle = '#ffffff';
    g.fill();
  });
  return { map, glow, reverseGlow };
}

/**
 * Fabia R5 tail lamp. The 'corner' wrap fits u / v over BOTH the lamp and the third brake light above it, so each lamp
 * only covers u 0.18 - 0.99, v 0.63 - 1 of the texture. The lamp mesh is a raised U-shaped ridge (opening towards the
 * car's centre) round a recessed box (u 0.37 - 0.82, v 0.715 - 0.875); the white reversing light is the small
 * parallelogram the user traced in the middle of the U on a screenshot (2026-10-04): the traced pixels were mapped to the
 * mesh by calibrating the camera on the recessed box's four corner vertices and ray-casting the traced corners onto the
 * lamp triangles (u, v = 0.704, 0.755 / 0.349, 0.762 / 0.29, 0.866 / 0.662, 0.866). Everything else is a light red lens.
 */
function tailCMaps(): {
  map: CanvasTexture;
  glow: CanvasTexture;
  idleGlow: CanvasTexture;
  reverseGlow: CanvasTexture;
} {
  const W = 256;
  const H = 256;
  const box = (g: CanvasRenderingContext2D, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0.704 * W, 0.755 * H);
    g.lineTo(0.349 * W, 0.762 * H);
    g.lineTo(0.29 * W, 0.866 * H);
    g.lineTo(0.662 * W, 0.866 * H);
    g.closePath();
    g.fill();
  };
  const map = lampSheet(W, H, (g) => {
    const bg = g.createLinearGradient(0, 0, W, 0);
    bg.addColorStop(0, '#d01a20');
    bg.addColorStop(1, '#ac1218');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    box(g, '#f4f4f2');
  });
  const lit = (g: CanvasRenderingContext2D) => {
    g.fillStyle = '#ff0000';
    g.fillRect(0, 0, W, H);
    box(g, '#000'); // brake light stays red-only: the white box has no brake glow
  };
  // One bulb chamber above the white box: a hot spot, the lens round it dimmer; the running light is the spot alone.
  const spots: [number, number, number][] = [[0.5, 0.4, 0.17]];
  const glow = chamberGlow(lampSheet(W, H, lit), spots, 0.62);
  const idleGlow = chamberGlow(lampSheet(W, H, lit), spots, 0.48);
  const reverseGlow = lampSheet(W, H, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    box(g, '#ffffff');
  });
  return { map, glow, idleGlow, reverseGlow };
}

type Pt = [number, number];

/** Peugeot 206 LED tail lamp, left lamp, in each part's own 'corner' wrap UV (0..1, v down): read off the model's mesh. */
const P206_TUBES: Pt[] = [
  [0.702, 0.68],
  [0.812, 0.552],
  [0.873, 0.452],
  [0.967, 0.219],
  [0.996, 0.121],
  [1, 0.061],
  [0.941, 0],
  [0.683, 0.045],
  [0.273, 0.154],
  [0.18, 0.233],
  [0.099, 0.421],
  [0.339, 0.371],
  [0.777, 0.262],
  [0.738, 0.36],
  [0.698, 0.418],
  [0.603, 0.523],
  [0.558, 0.556],
  [0.218, 0.674],
  [0.156, 0.714],
  [0.084, 0.816],
  [0.022, 0.97],
  [0.19, 0.934],
  [0.398, 0.863],
  [0.493, 0.818],
];
/** The tubes' centre line (inner tip of the top tube, round the outer end, back to the inner tip of the lower one). */
const P206_TUBE_CORE: Pt[] = [
  [0.14, 0.33],
  [0.31, 0.26],
  [0.5, 0.2],
  [0.7, 0.155],
  [0.86, 0.12],
  [0.93, 0.19],
  [0.9, 0.3],
  [0.83, 0.43],
  [0.74, 0.53],
  [0.63, 0.6],
  [0.55, 0.67],
  [0.4, 0.74],
  [0.2, 0.81],
  [0.09, 0.88],
];
/** The same lamp in the body part's wrap UV: the top tube's top edge, the gap between the tubes (pocket), the lower tube's underside. */
const P206_LENS_OUTLINE: Pt[] = [
  [0.018, 0.88],
  [0.066, 0.49],
  [0.134, 0.24],
  [0.184, 0.166],
  [0.4, 0.04],
  [0.58, 0],
  [0.96, 0.1],
  [0.99, 0.155],
  [0.999, 0.2],
  [0.99, 0.31],
  [0.944, 0.445],
  [0.8, 0.62],
  [0.625, 0.79],
  [0.54, 0.845],
  [0.375, 0.92],
  [0.206, 0.97],
  [0.047, 0.98],
  [0.024, 0.95],
];
const P206_TOP_EDGE: Pt[] = [
  [0.201, 0.335],
  [0.276, 0.281],
  [0.523, 0.223],
  [0.813, 0.176],
];
const P206_POCKET_TOP: Pt[] = [
  [0.136, 0.464],
  [0.678, 0.356],
];
const P206_POCKET_BOTTOM: Pt[] = [
  [0.074, 0.84],
  [0.124, 0.734],
  [0.182, 0.665],
  [0.232, 0.637],
  [0.505, 0.557],
  [0.618, 0.462],
  [0.65, 0.422],
];
const P206_UNDERSIDE: Pt[] = [
  [0.074, 0.84],
  [0.21, 0.815],
  [0.376, 0.766],
  [0.453, 0.736],
  [0.621, 0.641],
  [0.709, 0.554],
  [0.758, 0.485],
];

/** v of a polyline (u ascending) at u. */
function polyAt(p: Pt[], u: number): number {
  for (let i = 1; i < p.length; i++) {
    if (u <= p[i][0] || i === p.length - 1) {
      const t = (u - p[i - 1][0]) / (p[i][0] - p[i - 1][0]);
      return p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t;
    }
  }
  return p[0][1];
}

/** A polyline moved `d` px sideways (towards the lower side) in canvas pixels. */
function offsetLine(p: Pt[], d: number): Pt[] {
  return p.map((q, i) => {
    const a = p[Math.max(i - 1, 0)];
    const b = p[Math.min(i + 1, p.length - 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [q[0] - ((b[1] - a[1]) / len) * d, q[1] + ((b[0] - a[0]) / len) * d];
  });
}

function tracePath(
  g: CanvasRenderingContext2D,
  p: Pt[],
  W: number,
  H: number,
  close = false,
) {
  g.beginPath();
  p.forEach(([x, y], i) =>
    i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H),
  );
  if (close) g.closePath();
}

/**
 * Peugeot 206 LED tail-lamp body ('corner' wrap fitted over the lamp body part, about 0.6 x 0.18 m): a deep red glossy
 * lens with a dark smoked pocket in the gap between the two tubes (two rows of LED dots) and a smoked dotted strip under
 * the lower tube. `glow` = the lens body lit dark red; `reverseGlow` = that strip lit white for the reversing light (the rest stays black).
 */
function lampClearMaps(): {
  map: CanvasTexture;
  glow: CanvasTexture;
  reverseGlow: CanvasTexture;
} {
  const W = 768;
  const H = 232;
  const stripLine = offsetLine(
    P206_UNDERSIDE.map(([u, v]): Pt => [u * W, v * H]),
    16,
  );
  const pocket = (g: CanvasRenderingContext2D, inset: number) => {
    const us: number[] = [];
    for (let u = 0.15; u < 0.655; u += 0.02) us.push(u);
    const top = us.map((u): Pt => [
      u * W,
      (polyAt(P206_POCKET_TOP, u) + inset) * H,
    ]);
    const bottom = us.map((u): Pt => [
      u * W,
      (polyAt(P206_POCKET_BOTTOM, u) - inset) * H,
    ]);
    g.beginPath();
    [...top, ...bottom.reverse()].forEach(([x, y], i) =>
      i ? g.lineTo(x, y) : g.moveTo(x, y),
    );
    g.closePath();
  };
  const dotRows = (
    g: CanvasRenderingContext2D,
    colour: string,
    rows: number,
  ) => {
    g.setLineDash([9, 7]);
    g.lineWidth = 8;
    g.strokeStyle = colour;
    for (let r = 1; r <= rows; r++) {
      g.beginPath();
      for (let u = 0.19; u <= 0.52; u += 0.02) {
        const top = polyAt(P206_POCKET_TOP, u);
        const bottom = polyAt(P206_POCKET_BOTTOM, u);
        const v = top + ((bottom - top) * r) / (rows + 1);
        if (u === 0.19) g.moveTo(u * W, v * H);
        else g.lineTo(u * W, v * H);
      }
      g.stroke();
    }
    g.setLineDash([]);
  };
  const strip = (g: CanvasRenderingContext2D, width: number) => {
    g.beginPath();
    stripLine.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.lineWidth = width;
    g.lineCap = 'butt';
    g.lineJoin = 'round';
    g.stroke();
  };
  const map = lampSheet(W, H, (g) => {
    // Deep red lens: lighter in the middle, darker towards the rim.
    const lens = g.createLinearGradient(0, 0, 0, H);
    lens.addColorStop(0, '#58070d');
    lens.addColorStop(0.45, '#7c0c14');
    lens.addColorStop(1, '#470609');
    g.fillStyle = lens;
    g.fillRect(0, 0, W, H);
    const sweep = g.createLinearGradient(0, 0, W, H * 0.4);
    sweep.addColorStop(0, 'rgba(255,90,80,0)');
    sweep.addColorStop(0.5, 'rgba(255,90,80,0.12)');
    sweep.addColorStop(1, 'rgba(255,90,80,0)');
    g.fillStyle = sweep;
    g.fillRect(0, 0, W, H);
    // The lens rim (the lamp's outline) is darker still, so the lamp reads as its own part on the red body.
    g.strokeStyle = '#1c0205';
    g.lineJoin = 'round';
    g.globalAlpha = 0.13;
    for (let width = 44; width >= 12; width -= 4) {
      g.lineWidth = width;
      tracePath(g, P206_LENS_OUTLINE, W, H, true);
      g.stroke();
    }
    g.globalAlpha = 1;
    // A thin lighter line along the top of the upper tube.
    g.strokeStyle = 'rgba(255,130,120,0.3)';
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.beginPath();
    offsetLine(
      P206_TOP_EDGE.map(([u, v]): Pt => [u * W, v * H]),
      -13,
    ).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
    // Smoked pocket between the tubes, with two rows of LED dots.
    pocket(g, 0.026);
    g.fillStyle = '#3a0a10';
    g.strokeStyle = '#3a0a10';
    g.lineJoin = 'round';
    g.lineWidth = 11; // rounds the pocket's corners
    g.fill();
    g.stroke();
    dotRows(g, '#5e1a22', 2);
    // Smoked strip under the lower tube: a row of dark LED cells.
    g.strokeStyle = '#4a2a2e';
    strip(g, 26);
    g.strokeStyle = '#2a0b10';
    strip(g, 22);
    g.setLineDash([16, 10]);
    g.strokeStyle = '#4e1a21';
    strip(g, 12);
    g.setLineDash([]);
  });
  // The red lens body lights dimly behind the tubes (running / brake light); the smoked pocket and the strip stay dark.
  const glow = lampSheet(W, H, (g) => {
    g.fillStyle = '#9a0c10';
    g.fillRect(0, 0, W, H);
    pocket(g, 0.026);
    g.fillStyle = '#000';
    g.strokeStyle = '#000';
    g.lineJoin = 'round';
    g.lineWidth = 11;
    g.fill();
    g.stroke();
    strip(g, 26);
  });
  const reverseGlow = lampSheet(W, H, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#4e4e4e';
    strip(g, 20);
    g.setLineDash([16, 10]);
    g.strokeStyle = '#ffffff';
    strip(g, 12);
    g.setLineDash([]);
  });
  return { map, glow, reverseGlow };
}

/**
 * Peugeot 206 LED tubes ('corner' wrap fitted over the two joined red tubes): lighter glossy red than the lens, dark at the
 * rim, a thin light-guide line along the middle. `glow` = what lights with the brake pedal: a hot core fading to dark red.
 */
function lampRedMaps(): { map: CanvasTexture; glow: CanvasTexture } {
  const W = 768;
  const H = 192;
  const draw = (g: CanvasRenderingContext2D, lit: boolean) => {
    g.fillStyle = lit ? '#000' : '#6e070d';
    g.fillRect(0, 0, W, H);
    g.save();
    tracePath(g, P206_TUBES, W, H, true);
    g.fillStyle = lit ? '#ff2418' : '#d1202a';
    g.fill();
    g.clip();
    // Darker towards the rim of the tube: strokes along the outline, each wider and fainter (a smooth falloff).
    g.lineJoin = 'round';
    g.strokeStyle = lit ? '#2a0204' : '#7a070d';
    g.globalAlpha = 0.14;
    for (let width = 44; width >= 8; width -= 4) {
      g.lineWidth = width;
      tracePath(g, P206_TUBES, W, H, true);
      g.stroke();
    }
    g.globalAlpha = 1;
    // The core of the tube: a light-guide line (hot white when lit).
    g.lineCap = 'round';
    g.lineWidth = lit ? 11 : 5;
    g.strokeStyle = lit ? '#ff4630' : 'rgba(255,170,160,0.55)';
    tracePath(g, P206_TUBE_CORE, W, H);
    g.stroke();
    g.restore();
  };
  return {
    map: lampSheet(W, H, (g) => draw(g, false)),
    glow: lampSheet(W, H, (g) => draw(g, true)),
  };
}

/**
 * Citroen C4 WRC tail lamp ('corner' wrap fitted over the lamp mesh: u = |x| - |z| from its inner end, v from the top
 * edge down; a tall wedge that is wide at the bottom: the rear-facing lower pad is v 0.72 - 1, the sweep up the pillar
 * is the narrow upper part, the mesh's two grooves sit at v 0.435 and 0.705). Top band: LED light-guide stripes; middle:
 * a dot matrix; lower pad: reflector ribs on the inner side and the white reversing lens on the outer side.
 */
function tailC4Maps(): {
  map: CanvasTexture;
  glow: CanvasTexture;
  reverseGlow: CanvasTexture;
} {
  const W = 512;
  const H = 256;
  const REV = { u0: 0.58, u1: 0.93, v0: 0.76, v1: 0.93 };
  const draw = (
    g: CanvasRenderingContext2D,
    c: {
      base: string;
      dark: string;
      stripe: [string, string];
      dot: string;
      rib: [string, string];
      white: string;
    },
  ) => {
    g.fillStyle = c.base;
    g.fillRect(0, 0, W, H);
    // Top band: light-guide stripes.
    for (let x = 0; x < W; x += 12) {
      g.fillStyle = c.stripe[(x / 12) % 2];
      g.fillRect(x, 0.04 * H, 6, 0.4 * H);
    }
    // Middle band: dot matrix.
    g.fillStyle = c.dot;
    for (let row = 0; row < 4; row++)
      for (let x = 10; x < W; x += 14) {
        g.beginPath();
        g.arc(x + (row % 2) * 7, (0.47 + row * 0.058) * H, 3.2, 0, 7);
        g.fill();
      }
    // Lower pad: slanted reflector ribs.
    g.save();
    g.beginPath();
    g.rect(0, 0.72 * H, W, 0.28 * H);
    g.clip();
    for (let x = -H; x < W; x += 26) {
      g.fillStyle = c.rib[0];
      g.beginPath();
      g.moveTo(x, H);
      g.lineTo(x + 13, H);
      g.lineTo(x + 13 + 0.28 * H * 0.7, 0.72 * H);
      g.lineTo(x + 0.28 * H * 0.7, 0.72 * H);
      g.fill();
    }
    g.restore();
    // Dark grooves between the sections and the rim of the reversing lens.
    g.fillStyle = c.dark;
    g.fillRect(0, 0.425 * H, W, 0.022 * H);
    g.fillRect(0, 0.695 * H, W, 0.022 * H);
    g.fillRect(
      REV.u0 * W - 7,
      REV.v0 * H - 7,
      (REV.u1 - REV.u0) * W + 14,
      (REV.v1 - REV.v0) * H + 14,
    );
    g.fillStyle = c.white;
    g.fillRect(
      REV.u0 * W,
      REV.v0 * H,
      (REV.u1 - REV.u0) * W,
      (REV.v1 - REV.v0) * H,
    );
    g.fillStyle = c.dark;
    for (let k = 1; k < 4; k++)
      g.fillRect(
        (REV.u0 + ((REV.u1 - REV.u0) * k) / 4) * W - 1,
        REV.v0 * H,
        3,
        (REV.v1 - REV.v0) * H,
      );
  };
  const map = lampSheet(W, H, (g) =>
    draw(g, {
      base: '#b9141b',
      dark: '#1b0507',
      stripe: ['#d92830', '#8e0e14'],
      dot: '#ff7566',
      rib: ['#8a0d13', ''],
      white: '#f2f2ef',
    }),
  );
  // Lit with SMALL_LAMP_NIGHT: the whole lens body glows dark red, the light-guide stripes and dots at full red (a lighter dot
  // would wash out to pink), the white reversing lens stays dark. A lit light guide glows almost evenly: its stripes stay
  // close in level (a strong light / dark stripe flickers into moire seen side-on).
  const glow = lampSheet(W, H, (g) =>
    draw(g, {
      base: '#b00c10',
      dark: '#000',
      stripe: ['#ff2a1c', '#e0200f'],
      dot: '#ff2a1c',
      rib: ['#7a090c', ''],
      white: '#160204',
    }),
  );
  const reverseGlow = lampSheet(W, H, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#fff';
    g.fillRect(
      REV.u0 * W,
      REV.v0 * H,
      (REV.u1 - REV.u0) * W,
      (REV.v1 - REV.v0) * H,
    );
  });
  return { map, glow, reverseGlow };
}

/**
 * Rear side windows (rear door glass u 0.35 - 1 + quarter glass u 0 - 0.33) with the rally
 * car's black plastic panel along the top and its row of rounded vent openings.
 * `finish` = R clearcoat, G roughness: glossy glass, matt plastic.
 */
function ventGlassMaps(): { map: CanvasTexture; finish: CanvasTexture } {
  const W = 512;
  const H = 256;
  const panelBottom = (u: number) => 0.335 - 0.05 * u;
  const holes = [0.25, 0.45, 0.565, 0.68, 0.795, 0.91];
  const draw = (
    g: CanvasRenderingContext2D,
    glass: string,
    plastic: string,
    opening: string,
  ) => {
    g.fillStyle = glass;
    g.fillRect(0, 0, W, H);
    g.fillStyle = plastic;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(W, 0);
    g.lineTo(W, panelBottom(1) * H);
    g.lineTo(0, panelBottom(0) * H);
    g.closePath();
    g.fill();
    g.fillStyle = opening;
    for (const u of holes) {
      const w = 0.1 * W;
      const h = 0.13 * H;
      g.beginPath();
      g.roundRect(u * W - w / 2, (0.19 - 0.03 * u) * H - h / 2, w, h, h * 0.3);
      g.fill();
    }
  };
  return {
    map: canvas(W, H, (g) => draw(g, '#0a0d10', '#0c0d0e', '#707a85')),
    finish: canvas(
      W,
      H,
      (g) => draw(g, 'rgb(255,15,0)', 'rgb(0,200,0)', 'rgb(255,30,0)'),
      false,
    ),
  };
}

/**
 * Soot on a heat shield: a brown burnt haze that starts under the pipe's mouth and widens toward the rear, black where
 * the gas hits the plate, drawn out into streaks. `finish` = roughness (green) and metalness (blue): soot is matt.
 */
function heatShieldMaps(): { map: CanvasTexture; finish: CanvasTexture } {
  const W = 256;
  const H = 512;
  const draw = (
    g: CanvasRenderingContext2D,
    metal: string,
    layers: readonly (readonly [string, number, number, number, number])[],
    streak: string,
  ) => {
    g.fillStyle = metal;
    g.fillRect(0, 0, W, H);
    for (const [rgb, alpha, v, rx, ry] of layers) {
      g.save();
      g.translate(PIPE_U * W, v * H);
      g.scale(rx * W, ry * H);
      const fade = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      for (const t of [0, 0.25, 0.5, 0.75, 1])
        fade.addColorStop(t, `rgba(${rgb},${alpha * (1 - t * t) ** 1.6})`);
      g.fillStyle = fade;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    }
    const rng = new Rng(20);
    for (let i = 0; i < 90; i++) {
      const u = PIPE_U + (rng.next() + rng.next() - 1) * 0.6;
      const v = 0.42 + rng.next() * 0.36;
      const len = 0.12 + rng.next() * 0.26;
      const w = 2 + rng.next() * 7;
      const alpha =
        (0.05 + rng.next() * 0.16) * (1 - Math.abs(u - PIPE_U) * 1.5);
      const fade = g.createLinearGradient(0, v * H, 0, (v + len) * H);
      fade.addColorStop(0, `rgba(${streak},0)`);
      fade.addColorStop(0.3, `rgba(${streak},${alpha})`);
      fade.addColorStop(1, `rgba(${streak},0)`);
      g.fillStyle = fade;
      g.fillRect(u * W - w / 2, v * H, w, len * H);
    }
  };
  return {
    map: canvas(W, H, (g) =>
      draw(
        g,
        '#b4b8be',
        [
          ['122,106,66', 0.75, 0.76, 0.8, 0.5],
          ['78,66,38', 0.6, 0.72, 0.52, 0.4],
          ['34,29,19', 0.42, 0.66, 0.34, 0.27],
        ],
        '44,37,22',
      ),
    ),
    finish: canvas(
      W,
      H,
      (g) =>
        draw(
          g,
          'rgb(0,102,217)',
          [
            ['0,170,120', 0.8, 0.76, 0.8, 0.5],
            ['0,235,20', 0.85, 0.7, 0.5, 0.38],
          ],
          '0,235,20',
        ),
      false,
    ),
  };
}

/** Where the pipe stands across the plate, from the car's right. */
const PIPE_U = 0.32;

/**
 * Twin lamp layout in lamp space, fitted to the Bimmer M3's lamp outline (the engraved groove traced on the mesh,
 * cars/bimmer-m3/DETAILS.md "Headlights"): the lamp runs from its inner tip by the kidney (u 0) to the amber
 * divider (|x| 0.74; the amber is its own part, not drawn here). Measured on the GLB (u = 1.843 (|x| - |z|) + 3.02,
 * v = 5.447 - 8.17 y): inner bowl at |x| 0.488 (u 0.257), the groove between the two sections at |x| 0.57
 * (u 0.471), outer bowl at |x| 0.655 (u 0.692), both 9.5 cm across. Each bowl has its own u radius: the corner wrap
 * stretches u where the lamp sweeps back (1.37x more at the outer bowl), so the ellipses come out round seen from
 * the front.
 */
const TWIN = {
  W: 640,
  H: 128,
  /** Bowl centre u + u radius. */
  bowls: [
    [0.257, 0.115],
    [0.692, 0.137],
  ],
  bowlV: 0.5,
  /** Bowl radius in v (lamp v span 0.122 m: 4.75 cm). */
  radius: 0.39,
  /** The groove between the inner and the outer bowl section (drawn as a chrome divider). */
  divider: 0.471,
  /** How far the round lamps sit behind the clear cover (m). */
  depth: 0.03,
};

/**
 * Twin round headlight in lamp space ('corner' wrap: u from the car's centre outwards, v down),
 * after the BMW E46: smoked chrome housing, two round projector bowls (chrome reflector, dark
 * lens, bright ring light) and a chrome divider between the two sections (the amber indicator is its own
 * part: `amber`). Layout: TWIN. The bowls are
 * the floors of the recessed barrels drawn by lampDepth.
 */
function twinLampMaps(): { map: CanvasTexture; glow: CanvasTexture } {
  const { W, H } = TWIN;
  const R = TWIN.radius * H;
  const divider = TWIN.divider * W;
  /** Draw in a bowl's own frame: origin at its centre, circles of radius R fill the bowl. */
  const atBowl = (
    g: CanvasRenderingContext2D,
    [u, ru]: number[],
    draw: () => void,
  ) => {
    g.save();
    g.translate(u * W, TWIN.bowlV * H);
    g.scale((ru * W) / R, 1);
    draw();
    g.restore();
  };
  const ring = (g: CanvasRenderingContext2D) => {
    g.strokeStyle = '#ffffff';
    g.lineWidth = 0.07 * R;
    g.beginPath();
    g.arc(0, 0, R * 0.84, 0, Math.PI * 2);
    g.stroke();
  };
  const map = lampSheet(W, H, (g) => {
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#5a6068');
    bg.addColorStop(0.5, '#262a30');
    bg.addColorStop(1, '#14171b');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    for (const b of TWIN.bowls)
      atBowl(g, b, () => {
        // Smoked chrome reflector bowl: lighter rim, dark throat.
        const bowl = g.createRadialGradient(0, 0, R * 0.2, 0, 0, R);
        bowl.addColorStop(0, '#22272d');
        bowl.addColorStop(0.55, '#7d8792');
        bowl.addColorStop(0.8, '#c3cbd4');
        bowl.addColorStop(1, '#4a5159');
        g.fillStyle = bowl;
        g.beginPath();
        g.arc(0, 0, R, 0, Math.PI * 2);
        g.fill();
        ring(g);
        // Projector lens: dark glass with a highlight.
        const lens = g.createRadialGradient(
          -R * 0.12,
          -R * 0.14,
          R * 0.04,
          0,
          0,
          R * 0.42,
        );
        lens.addColorStop(0, '#e8f0ff');
        lens.addColorStop(0.25, '#3c4a5c');
        lens.addColorStop(1, '#07090c');
        g.fillStyle = lens;
        g.beginPath();
        g.arc(0, 0, R * 0.42, 0, Math.PI * 2);
        g.fill();
      });
    // Chrome divider between the inner and the outer bowl section (the mesh's groove).
    const dv = g.createLinearGradient(divider - 3, 0, divider + 3, 0);
    dv.addColorStop(0, '#3a4048');
    dv.addColorStop(0.5, '#d8dde3');
    dv.addColorStop(1, '#3a4048');
    g.fillStyle = dv;
    g.fillRect(divider - 3, 0, 6, H);
    // Lens highlight across the top.
    const hl = g.createLinearGradient(0, 0, 0, 0.3 * H);
    hl.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
    hl.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = hl;
    g.fillRect(0, 0, W, 0.3 * H);
  });
  // Lights on: both ring lights, and the low-beam projector in the outer bowl (the inner one is the high beam: dark).
  const glow = lampSheet(W, H, (g) => {
    g.fillStyle = '#000000';
    g.fillRect(0, 0, W, H);
    for (const b of TWIN.bowls) atBowl(g, b, () => ring(g));
    atBowl(g, TWIN.bowls[1], () => {
      const lens = g.createRadialGradient(0, 0, R * 0.05, 0, 0, R * 0.7);
      lens.addColorStop(0, '#ffffff');
      lens.addColorStop(0.55, '#c9ced6');
      lens.addColorStop(1, 'rgba(60, 64, 70, 0)');
      g.fillStyle = lens;
      g.beginPath();
      g.arc(0, 0, R * 0.7, 0, Math.PI * 2);
      g.fill();
    });
  });
  return { map, glow };
}

/** Recessed round lamps for lampDepth: bowls (centre u, v, radius u, v in lamp space), depth (m), wall colour dark -> lit, wall glow. */
type LampBowls = {
  bowls: number[][];
  depth: number;
  wallDark: number[];
  wallLit: number[];
  /** How much of the emissive map still shows on the walls (0 = dark walls). */
  wallGlow: number;
  /** The car's forward axis seen from the lamp: 1 for a front lamp (barrels run back), -1 for a rear one. */
  facing: number;
};

const TWIN_BOWLS: LampBowls = {
  bowls: TWIN.bowls.map(([u, ru]) => [u, TWIN.bowlV, ru, TWIN.radius]),
  depth: TWIN.depth,
  wallDark: [0.012, 0.012, 0.012],
  wallLit: [0.3, 0.3, 0.3],
  wallGlow: 0,
  facing: 1,
};

/**
 * Sets a lamp's round lamps back inside the housing (parallax, no extra geometry): the
 * lamp surface is the clear cover, each bowl is a barrel `depth` deep behind it, running along the car's forward axis (+z model). A view ray
 * through a bowl opening either reaches the floor (the bowl art, sampled where the ray lands) or
 * hits the barrel wall (`wallDark` -> `wallLit` from below, darker towards the back), so the housing lip
 * covers part of the lamp from any angle but straight on. The ray is turned into lamp-space
 * steps with the surface gradients of u / v from screen derivatives (the GLB has no tangents).
 */
function lampDepth(m: MeshPhysicalMaterial, cfg: LampBowls): void {
  const f = (x: number) => x.toFixed(5);
  const v3 = (c: number[]) => `vec3(${c.map(f).join(', ')})`;
  const n = cfg.bowls.length;
  const bowls = cfg.bowls.map((b) => `vec4(${b.map(f).join(', ')})`).join(', ');
  // One program per bowl layout (the default key is the hook's source text, the same for every lamp).
  const key = `lampDepth ${JSON.stringify(cfg)}`;
  gpuMaterial(m, 'lamp depth', cfg);
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (shader) => {
    addWorldUniforms(shader);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vLampAxis;',
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>\nvLampAxis = (modelViewMatrix * vec4(0.0, 0.0, ${f(cfg.facing)}, 0.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vLampAxis;',
      )
      .replace(
        '#include <map_fragment>',
        `vec2 lampUv = vMapUv;
        float lampWall = 0.0;
        {
          vec3 n = normalize(vNormal);
          n = gl_FrontFacing ? n : -n;
          vec3 ray = -normalize(vViewPosition);
          float rn = dot(ray, n);
          vec3 q0 = dFdx(-vViewPosition);
          vec3 q1 = dFdy(-vViewPosition);
          vec2 st0 = dFdx(vMapUv);
          vec2 st1 = dFdy(vMapUv);
          vec3 r1 = cross(q1, n);
          vec3 r2 = cross(n, q0);
          float det = dot(q0, r1);
          if (rn < -0.05 && abs(det) > 1e-14) {
            // Lamp-space step per metre of depth along the ray (grazing rays clamped).
            vec3 gu = (r1 * st0.x + r2 * st1.x) / det;
            vec3 gv = (r1 * st0.y + r2 * st1.y) / det;
            // Barrels run along the car's forward axis (projectors aim straight ahead), not along the surface
            // normal: the E46 lamp face slopes back, and normal barrels looked aimed upwards from the front.
            vec3 axis = normalize(vLampAxis);
            float ra = max(-dot(ray, axis), 0.3);
            vec3 o = ray / ra + axis;
            vec2 duv = vec2(dot(o, gu), dot(o, gv));
            const float DEPTH = ${f(cfg.depth)};
            vec4 BOWLS[${n}] = vec4[${n}](${bowls}); // centre uv, radius uv
            for (int i = 0; i < ${n}; i++) {
              vec2 RAD = BOWLS[i].zw;
              vec2 p0 = (vMapUv - BOWLS[i].xy) / RAD;
              float c = dot(p0, p0) - 1.0;
              if (c >= 0.0) continue;
              vec2 d = duv / RAD;
              float a = dot(d, d);
              float b = dot(p0, d);
              float z = a > 1e-10 ? (-b + sqrt(b * b - a * c)) / a : 1e9;
              if (z >= DEPTH) {
                lampUv = vMapUv + duv * DEPTH;
              } else {
                vec2 w = p0 + d * z;
                float lit = smoothstep(-0.7, 0.9, w.y);
                lampWall = 1.0;
                diffuseColor.rgb *= mix(${v3(cfg.wallDark)}, ${v3(cfg.wallLit)}, lit) * mix(1.0, 0.4, z / DEPTH);
              }
            }
          }
          #ifdef USE_MAP
            if (lampWall < 0.5) diffuseColor *= textureGrad(map, lampUv, st0, st1);
          #endif
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#ifdef USE_EMISSIVEMAP
          totalEmissiveRadiance *= textureGrad(emissiveMap, lampUv, dFdx(vMapUv), dFdy(vMapUv)).rgb * (1.0 - lampWall * ${f(1 - cfg.wallGlow)});
        #endif`,
      );
  };
}

const BUILDERS: Record<PartName, () => Material> = {
  /** Unpainted plastic: arch liners, intake ducts, window frames, diffuser. */
  trim: () => new MeshStandardMaterial({ color: 0x141516, roughness: 0.78 }),
  /** Inside a panel gap: black with no shine, or its walls show grey at a grazing angle. */
  gap: () => new MeshLambertMaterial({ color: 0x0a0a0a, side: DoubleSide }),
  /** Piano-black grille. */
  gloss: () =>
    new MeshPhysicalMaterial({
      color: 0x08090a,
      roughness: 0.32,
      clearcoat: 0.6,
      clearcoatRoughness: 0.12,
      envMapIntensity: 0.55,
    }),
  /** Painted rear-wing blades (Fiesta WRC): the livery's navy and green. */
  wingblue: () =>
    new MeshPhysicalMaterial({
      color: 0x0c2a6e,
      roughness: 0.4,
      clearcoat: 0.6,
      clearcoatRoughness: 0.15,
      envMapIntensity: 0.6,
    }),
  winggreen: () =>
    new MeshPhysicalMaterial({
      color: 0x2eaa4a,
      roughness: 0.4,
      clearcoat: 0.6,
      clearcoatRoughness: 0.15,
      envMapIntensity: 0.6,
    }),
  /** Wire mesh over an intake: dark diamonds in a lighter wire grid, ~12 mm cells. */
  mesh: () =>
    new MeshStandardMaterial({
      map: tiling(
        canvas(32, 32, (g) => {
          g.fillStyle = '#4a4e54';
          g.fillRect(0, 0, 32, 32);
          g.fillStyle = '#060607';
          g.beginPath();
          g.moveTo(16, 3);
          g.lineTo(29, 16);
          g.lineTo(16, 29);
          g.lineTo(3, 16);
          g.closePath();
          g.fill();
        }),
        0.012,
      ),
      roughness: 0.65,
      metalness: 0.5,
    }),
  /** Fine black wire mesh with round wires, for close views (`mesh` is a flat pattern). */
  wiremesh: () =>
    new MeshStandardMaterial({
      map: wireMesh().map,
      normalMap: wireMesh().normal,
      roughness: 0.5,
      metalness: 0.4,
    }),
  /** `mesh` in black, for a radiator behind a black grille. */
  meshdark: () =>
    new MeshStandardMaterial({
      map: tiling(
        canvas(32, 32, (g) => {
          g.fillStyle = '#1c1e21';
          g.fillRect(0, 0, 32, 32);
          g.fillStyle = '#030304';
          g.beginPath();
          g.moveTo(16, 3);
          g.lineTo(29, 16);
          g.lineTo(16, 29);
          g.lineTo(3, 16);
          g.closePath();
          g.fill();
        }),
        0.012,
      ),
      roughness: 0.65,
      metalness: 0.2,
    }),
  /** Clear-coated carbon: 2 x 2 twill weave, ~5 mm tows. */
  carbon: () =>
    new MeshPhysicalMaterial({
      map: carbonWeave(),
      roughness: 0.5,
      metalness: 0.1,
      clearcoat: 0.35,
      clearcoatRoughness: 0.3,
      envMapIntensity: 0.6,
    }),
  /** Unlacquered (satin) carbon, same weave: big flat aero plates that face the sky (Ford GT3 diffuser end plates), where
   * the clear-coated one mirrors the bright sky and reads white. */
  carbonmatte: () =>
    new MeshStandardMaterial({
      map: carbonWeave(),
      roughness: 0.8,
      metalness: 0.1,
      envMapIntensity: 0.5,
    }),
  /** Dark tinted glazing (opaque: imported bodies have no interior). */
  glass: () =>
    new MeshPhysicalMaterial({
      color: 0x0a0d10,
      roughness: 0.06,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      envMapIntensity: 0.9,
    }),
  ventglass: () => {
    const { map, finish } = ventGlassMaps();
    return new MeshPhysicalMaterial({
      map,
      roughness: 1,
      roughnessMap: finish,
      metalness: 0,
      clearcoat: 1,
      clearcoatMap: finish,
      clearcoatRoughness: 0.03,
      envMapIntensity: 0.9,
    });
  },
  headlight: () => {
    const { map, glow } = headlightMaps();
    return headLamp(
      new MeshPhysicalMaterial({
        map,
        emissive: 0xffffff,
        emissiveMap: glow,
        roughness: 0.22,
        metalness: 0.12,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
      }),
      5,
    );
  },
  /** Twin round headlight (E46 style), see twinLampMaps / lampDepth - needs `parts.wrap` 'corner'. */
  twinlamp: () => {
    const { map, glow } = twinLampMaps();
    const m = new MeshPhysicalMaterial({
      map,
      emissive: 0xffffff,
      emissiveMap: glow,
      roughness: 0.18,
      metalness: 0.25,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
    });
    lampDepth(m, TWIN_BOWLS);
    return headLamp(m, 4);
  },
  /** Painted coil-over spring (a model's own suspension in the wheel well), the 'sti' yellow of the setup screen. */
  coilover: () =>
    new MeshStandardMaterial({
      color: 0xf0c020,
      roughness: 0.45,
      metalness: 0.3,
    }),
  /** Mirror glass. */
  mirror: () =>
    new MeshPhysicalMaterial({
      color: 0xb8c2cc,
      roughness: 0.04,
      metalness: 1,
      envMapIntensity: 1.2,
    }),
  /** Clear lamp section (reversing light) over a chrome reflector. */
  lens: () =>
    new MeshPhysicalMaterial({
      color: 0xd5dae0,
      roughness: 0.16,
      metalness: 0.7,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    }),
  /** See-through lamp cover, lightly smoked: the lamp's own reflector bowls and bulbs show behind it, the tint and
   *  sky reflection make the glass itself read (at 20 % clear it looked like there was no cover). */
  lenscover: () =>
    new MeshPhysicalMaterial({
      color: 0x7d8fa4,
      roughness: 0.02,
      metalness: 0,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.8,
    }),
  /** Clear polycarbonate head lamp cover (no smoke): the black inside and the reflectors read through it. */
  lensclear: () =>
    new MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.02,
      metalness: 0,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1,
    }),
  /** Bright polished metal: lamp reflector bowls and projector bodies. */
  chrome: () =>
    new MeshPhysicalMaterial({
      color: 0xd8dce2,
      roughness: 0.14,
      metalness: 1,
      envMapIntensity: 1.1,
    }),
  /** Chrome headlamp reflector bowl (a car whose lamp is only the bowl, `gltf.remap`): polished metal by day, lit warm white with the lights on. */
  headchrome: () =>
    headLamp(
      new MeshPhysicalMaterial({
        color: 0xd8dce2,
        emissive: 0xffe9b0,
        roughness: 0.14,
        metalness: 1,
        envMapIntensity: 1.1,
      }),
      0.4,
    ),
  /** Everything behind a head lamp's glass, shaded (`headInside`; scripts/car-model/subie-22b/lamps.py). */
  headbowl: () => headInside(),
  /** The same for a fog lamp: lit with the head lamps, with a glare of its own, but no part of their beam (`userData.fogLamp`). */
  fogbowl: () => {
    const m = headInside(9);
    m.userData.fogLamp = true;
    return m;
  },
  /** A head lamp's bulb or projector lens (`gltf.headBulbs`): polished metal / glass by day, the brightest part with the lights on. */
  headbulb: () =>
    headLamp(
      new MeshPhysicalMaterial({
        color: 0xc8ccd2,
        emissive: 0xfff4e0,
        roughness: 0.1,
        metalness: 0.9,
        envMapIntensity: 1.1,
      }),
      6,
    ),
  /** Brushed aluminium: window frames, roof rails. */
  satin: () =>
    new MeshStandardMaterial({
      color: 0xb4b8be,
      roughness: 0.4,
      metalness: 0.85,
      envMapIntensity: 0.7,
    }),
  /** Bare aluminium plate under an open exhaust, sooted behind the pipe (the Norma's exhaust bay). */
  heatshield: () => {
    const { map, finish } = heatShieldMaps();
    return new MeshStandardMaterial({
      map,
      roughness: 1,
      roughnessMap: finish,
      metalness: 1,
      metalnessMap: finish,
      envMapIntensity: 0.7,
    });
  },
  /** Satin stainless steel: exhaust tail pipes. */
  steel: () =>
    new MeshPhysicalMaterial({
      color: 0xdfe3e8,
      roughness: 0.32,
      metalness: 0.65,
      emissive: 0x2a2d32,
      envMapIntensity: 1.2,
    }),
  /** A road car's tail pipe: dull stainless steel, darkened by the exhaust. */
  exhaust: () =>
    new MeshStandardMaterial({
      color: 0x77787a,
      roughness: 0.38,
      metalness: 0.9,
      envMapIntensity: 0.8,
    }),
  /** Polished stainless steel of an open exhaust, coloured by the heat toward its mouth (the Norma's pipe). */
  hotsteel: () =>
    new MeshStandardMaterial({
      map: canvas(128, 128, (g) => {
        const heat = g.createLinearGradient(0, 0, 128, 128);
        heat.addColorStop(0, '#2b2724');
        heat.addColorStop(0.1, '#3b3743');
        heat.addColorStop(0.22, '#5c463c');
        heat.addColorStop(0.42, '#86754f');
        heat.addColorStop(0.7, '#8b8c8e');
        g.fillStyle = heat;
        g.fillRect(0, 0, 128, 128);
      }),
      roughness: 0.12,
      metalness: 1,
      envMapIntensity: 1.1,
    }),
  /** Amber indicator lens: orange plastic, only a faint glow (no indicator lamp is ever lit, so it must not shine at night). */
  amber: () =>
    new MeshPhysicalMaterial({
      color: 0xff9a1a,
      emissive: 0xff7a00,
      emissiveIntensity: 0.06,
      roughness: 0.2,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    }),
  /** Deep orange, ribbed side repeater of an older car: as dark as the real lens is while unlit. */
  amberdeep: () =>
    new MeshPhysicalMaterial({
      color: 0xb04a12,
      normalMap: lensRibs().normal,
      normalScale: new Vector2(0.5, 0.5),
      roughness: 0.3,
      specularIntensity: 0.6,
    }),
  /** Round lamp cup behind a see-through lens (chrome reflector seen through red), glows with the tail / brake light. */
  lampcup: () =>
    lamp(
      new MeshPhysicalMaterial({
        color: 0xc8303a,
        roughness: 0.22,
        metalness: 0.85,
        emissive: 0xff1810,
        emissiveIntensity: 0.25,
        side: DoubleSide,
      }),
      2.2,
    ),
  /** Bulb in a `lampcup`. */
  lampbulb: () =>
    lamp(
      new MeshPhysicalMaterial({
        color: 0xffc8b8,
        roughness: 0.1,
        emissive: 0xff3020,
        emissiveIntensity: 0.4,
        side: DoubleSide,
      }),
      6,
    ),
  tail: () => {
    const { map, glow, reverseGlow } = tailMaps();
    return lamp(
      new MeshPhysicalMaterial({
        map,
        emissive: 0xffffff,
        emissiveMap: glow,
        emissiveIntensity: 0.5,
        roughness: 0.16,
        metalness: 0.1,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
      }),
      1.1,
      reverseGlow,
      LENS_NIGHT,
    );
  },
  /**
   * Rubber seal in the groove round a tail lamp: the lamp texture's dark housing-rim colour (TAIL) with the lamp's own
   * gloss, so it reads like the lamp's bottom rim ("light black") instead of flat black.
   */
  seal: () =>
    new MeshPhysicalMaterial({
      color: 0x1a0a0c,
      roughness: 0.16,
      metalness: 0.1,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    }),
  /** Roof scoop stripes (French flag, Citroen C4 WRC). */
  flagblue: () => new MeshStandardMaterial({ color: 0x1d3a9e, roughness: 0.4 }),
  flagwhite: () =>
    new MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.4 }),
  flagred: () => new MeshStandardMaterial({ color: 0xd3202c, roughness: 0.4 }),
  /** Red mud flap (Abarth 500): dull moulded rubber, finely grained, greyed and scuffed by stones. */
  redrubber: () => {
    const { map, normal } = redRubberMaps();
    return new MeshStandardMaterial({
      map,
      normalMap: normal,
      roughness: 0.82,
      envMapIntensity: 0.6,
    });
  },
  /** Modelled cockpit of an imported body (seats, dash, door cards): dark, matte - without it the cockpit got the livery. */
  interior: () => new MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.9 }),
  /** The same cockpit in a lighter grey-beige (Fiat 126p): the seats and floor read through tinted glass. */
  interiorgrey: () =>
    new MeshStandardMaterial({ color: 0x7a766d, roughness: 0.9 }),
  /** Tan leather of an imported cockpit (Rimac Nevera: seats, wheel, door cards), the source texture's flat colour. */
  leather: () => new MeshStandardMaterial({ color: 0x9a4e2c, roughness: 0.75 }),
  /** Every plain finish of a code-built cabin in one material, picked by UV (cabin-swatches.ts). */
  cabin: () => {
    const strip = (color: boolean) => {
      const t = canvas(
        SWATCH_SLOTS,
        1,
        (g) =>
          Object.values(CABIN_SWATCHES).forEach(([c, rough, metal], i) => {
            g.fillStyle = color
              ? `#${c.toString(16).padStart(6, '0')}`
              : `rgb(0 ${Math.round(rough * 255)} ${Math.round(metal * 255)})`;
            g.fillRect(i, 0, 1, 1);
          }),
        color,
      );
      t.magFilter = t.minFilter = NearestFilter;
      t.generateMipmaps = false;
      return t;
    };
    const finish = strip(false);
    return new MeshStandardMaterial({
      map: strip(true),
      roughness: 1,
      roughnessMap: finish,
      metalness: 1,
      metalnessMap: finish,
      envMapIntensity: 0.8,
    });
  },
  /** Roll cage of an imported cockpit: light grey like the procedural cars' cage (car-model.ts cageMat). */
  cage: () =>
    new MeshStandardMaterial({
      color: 0xd6d8db,
      roughness: 0.45,
      metalness: 0.2,
    }),
  /** The same cage and stripped floor in dark grey (Renault Clio). */
  cagedark: () =>
    new MeshStandardMaterial({
      color: 0x25272b,
      roughness: 0.5,
      metalness: 0.2,
    }),
  /** Fabia R5 tail lamp: even red lens + white reversing square, see tailCMaps - needs `parts.wrap` 'corner'. */
  tailc: () => {
    const { map, glow, idleGlow, reverseGlow } = tailCMaps();
    return lamp(
      new MeshPhysicalMaterial({
        map,
        emissive: 0xffffff,
        emissiveMap: glow,
        emissiveIntensity: 0.05,
        roughness: 0.16,
        metalness: 0,
        transparent: true,
        opacity: 0.8,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
      }),
      1.1,
      reverseGlow,
      { idle: 1.2, on: 1.4 },
      idleGlow,
    );
  },
  /** Black inside of a head lamp (`gltf.lampParts`, or modelled in the body mesh: `gltf.lampBody`): glossy black plastic round the reflectors. */
  lampback: () =>
    new MeshPhysicalMaterial({
      color: 0x0c0d0f,
      roughness: 0.3,
      metalness: 0.2,
      clearcoat: 0.5,
      clearcoatRoughness: 0.15,
      envMapIntensity: 0.5,
    }),
  /** Dark metal lamp housing / bezel of a modelled (3D) lamp. */
  lamphousing: () =>
    new MeshPhysicalMaterial({
      color: 0x3a3b3e,
      roughness: 0.35,
      metalness: 0.6,
      clearcoat: 0.6,
      clearcoatRoughness: 0.1,
      envMapIntensity: 0.8,
    }),
  /**
   * Modelled headlight LED ring / bulb / light guide: frosted clear plastic, so it reads grey by day (not a lit white ring)
   * and glows warm white with the lights on.
   */
  headled: () =>
    headLamp(
      new MeshPhysicalMaterial({
        color: 0x8f9194,
        emissive: 0xffe9b0,
        roughness: 0.35,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
      }),
      4,
    ),
  /** Citroen C4 WRC tail lamp, see tailC4Maps - needs `parts.wrap` 'corner'. */
  tailc4: () => {
    const { map, glow, reverseGlow } = tailC4Maps();
    return lamp(
      new MeshPhysicalMaterial({
        map,
        emissive: 0xffffff,
        emissiveMap: glow,
        emissiveIntensity: 0.5,
        roughness: 0.16,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
      }),
      // Brighter by day than most lamps: on a red body the lit lens has to stand out from the paint.
      4,
      reverseGlow,
      SMALL_LAMP_NIGHT,
    );
  },
  /** Modelled tail-lamp LED strip: red, idle glow, bright with the brake pedal (setBrake). */
  // LED strips are bright: by day the brake reads over a sunlit lens (night keeps RED_NIGHT).
  tailled: () => tailLed(0xff0000, 0.3, 2.2, RED_NIGHT),
  /**
   * Inside of a tail lamp (glb-tail-lamp.py): the model's own dish, silver frame, faceted bowls and bulbs. The position light, the
   * same with the brake down. The red is the cover's (`tailred`).
   */
  tailbowl: () => {
    const m = lampInside();
    const night = { idle: 0.9, on: 0.9, day: { idle: 0.6, on: 0.6 } };
    lamp(m, 0, bulbLevels(1), night);
    m.userData.brakeLamp.reverseColor = 0xfff6ea;
    return reversing(m);
  },
  /** The brake light's bowls and bulbs in the same lamp: as dim as the position light beside them until the pedal. */
  brakebowl: () => {
    const day = { idle: 0.6, on: 2.8 };
    return lamp(lampInside(), 2.4, undefined, { idle: 0.9, on: 2.6, day });
  },
  /** Red cover over `tailbowl`: a filter, only red light comes through it either way. */
  tailred: () =>
    new MeshBasicMaterial({
      color: new Color(0.85, 0.006, 0.008),
      blending: MultiplyBlending,
      premultipliedAlpha: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }),
  /** The polished outside of a tail lamp's cover: its reflections alone, added to what shows through. */
  tailgloss: () => {
    const m = new MeshPhysicalMaterial({
      color: 0x000000,
      roughness: 0.03,
      metalness: 0,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    m.defines!.RALLY_ADDITIVE = 1; // fades into the fog, does not take its colour (engine/world-shading.ts)
    return m;
  },
  /** `tailgloss` for smooth red glass: fainter and softer, so that it stays red under a bright sky. */
  lampgloss: () => {
    const m = new MeshPhysicalMaterial({
      color: 0x000000,
      roughness: 0.1,
      metalness: 0,
      specularIntensity: 0.3,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    m.defines!.RALLY_ADDITIVE = 1;
    return m;
  },
  /**
   * Lamp glass over the `*bowl` parts (COLOR_0 = its colour: red, amber and near-clear in one part): `tailred` with ribs moulded in it, whose
   * grooves let less light through (UVs in metres across and along the ribs, 6 mm = one of them).
   */
  lampfilter: () =>
    new MeshBasicMaterial({
      vertexColors: true,
      map: ribShade(),
      blending: MultiplyBlending,
      premultipliedAlpha: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }),
  /** `tailgloss` with upright flutes moulded in the glass (UVs = its width and height in metres, stretched for another pitch than 6 mm): any clear lamp cover. */
  lampflutes: () => {
    const m = new MeshPhysicalMaterial({
      color: 0x000000,
      roughness: 0.05,
      metalness: 0,
      ior: 1.65, // both faces of the glass reflect
      specularIntensity: 0.6, // (at 1 a lamp facing the sun washes out white)
      normalMap: lensRibs().normal,
      normalScale: new Vector2(0.5, 0.5),
      envMapIntensity: 1.4,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    m.defines!.RALLY_ADDITIVE = 1;
    return m;
  },
  /**
   * The glass of a car's lamps, all in one part: a filter over the `*bowl` parts in its own colour (COLOR_0: red, smoked, clear), cut up
   * by the prisms moulded in it (`lensPrisms`), so that a bulb behind it is a soft spot of light. `prismglass` goes over it.
   */
  prismshade: () =>
    new MeshBasicMaterial({
      vertexColors: true,
      map: lensPrisms().shade,
      blending: MultiplyBlending,
      premultipliedAlpha: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }),
  /** What the same glass reflects: the sky in its smooth outside, glints in the prisms on its back. */
  prismglass: () => {
    const m = new MeshPhysicalMaterial({
      color: 0x000000,
      roughness: 0.22,
      metalness: 0,
      specularIntensity: 0.55,
      normalMap: lensPrisms().normal,
      clearcoat: 0.55,
      clearcoatRoughness: 0.03,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    m.defines!.RALLY_ADDITIVE = 1;
    return m;
  },
  /** `tailled` for a large lamp area: its daytime brake glow stays red (more of it turns orange). */
  runningled: () => tailLed(0xff0000, 0.3, 0.9, RED_NIGHT),
  /** `runningled` for the brake alone: dark with the running lights, lit with the pedal (a brake light apart from the tail light). */
  brakeled: () => {
    const m = tailLed(0xff0000, 0, 0.9, { idle: 0, on: RED_NIGHT.on });
    m.userData.brakeLamp.brakeOnly = true;
    return m;
  },
  /** Red housing round a tail lamp's brake LEDs: no light of its own, lit by them (dimmer than they are) while braking. */
  redhousing: () => {
    const m = tailLed(0xff0000, 0, 0.45, { idle: 0, on: 0.24 });
    m.color.set(0xa80f08);
    m.userData.brakeLamp.brakeOnly = true;
    return m;
  },
  /** Red bumper reflector strip (Audi RS6 bumper corners): passive, never lit (a real one only throws light back). */
  brakestrip: () =>
    new MeshPhysicalMaterial({
      color: 0xa80f08,
      roughness: 0.25,
      metalness: 0.3,
      clearcoat: 1,
    }),
  brakestripred: () => brakeStrip(0xff0000, 1.1, STRIP_NIGHT),
  /** Modelled reversing lamp: matte white, dark until the car is in reverse gear (setBrake `reversing`), never lit by the brake. */
  reverselamp: () =>
    reverseLens(
      new MeshPhysicalMaterial({
        color: 0xe4e6e8,
        roughness: 0.55,
        metalness: 0,
      }),
      lampSheet(2, 2, (g) => {
        g.fillStyle = '#fff';
        g.fillRect(0, 0, 2, 2);
      }),
    ),
  /** Silver reflector with upright ribs, behind a clear lens (a clear indicator in a tail lamp): never lit. */
  clearribs: () => ribbedReflector(),
  /** `clearribs` as the reversing lamp: lights white in reverse gear only, like `reverselamp`. */
  reverseribs: () => reverseLens(ribbedReflector(), lensRibs().map),
  /** `clearribs` behind a red cover (`tailred`), lit red by its bulb: tail and brake light. */
  runningribs: () => redRibs(0.9, RED_NIGHT),
  /**
   * Peugeot 206 LED tail-lamp body (the lens behind the tubes): glossy deep red with smoked LED pockets, see lampClearMaps -
   * needs `parts.wrap` 'corner'. The smoked strip along the bottom lights white in reverse gear only, like `reverselamp`.
   */
  lampclear: () => {
    const { map, glow, reverseGlow } = lampClearMaps();
    return reversing(
      lamp(
        new MeshPhysicalMaterial({
          map,
          roughness: 0.3,
          metalness: 0,
          envMapIntensity: 0.35,
          clearcoat: 0.3,
          clearcoatRoughness: 0.12,
          emissive: 0xffffff,
          emissiveMap: glow,
          emissiveIntensity: 0.2,
        }),
        2,
        reverseGlow,
        { idle: 0.5, on: 0.85 },
      ),
    );
  },
  /** Peugeot 206 LED tubes: glossy red, see lampRedMaps - needs `parts.wrap` 'corner'. The tube cores light with the brake. */
  lampred: () => {
    const { map, glow } = lampRedMaps();
    return lamp(
      new MeshPhysicalMaterial({
        map,
        emissive: 0xffffff,
        emissiveMap: glow,
        emissiveIntensity: 0.4,
        roughness: 0.25,
        metalness: 0,
        envMapIntensity: 0.7,
        clearcoat: 0.9,
        clearcoatRoughness: 0.08,
      }),
      1.2,
      undefined,
      SMALL_LAMP_NIGHT,
    );
  },
  /** Red see-through cover over a modelled tail lamp. */
  redcover: () =>
    new MeshPhysicalMaterial({
      color: 0xb81408,
      roughness: 0.03,
      metalness: 0,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.5,
    }),
  /** Black panel in a satin finish: no sharp reflections. */
  blackpanel: () =>
    new MeshStandardMaterial({
      color: 0x101113,
      roughness: 0.6,
      envMapIntensity: 0.6,
    }),
  rubber: () => new MeshStandardMaterial({ color: 0x101113, roughness: 0.88 }),
  /** Deep, smoked red tail-lamp cover: the lamp's cells and bulbs show dimly behind it by day. */
  smokedred: () =>
    new MeshPhysicalMaterial({
      color: 0x6a0604,
      roughness: 0.04,
      metalness: 0,
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      envMapIntensity: 0.7,
    }),
  /** Red see-through cover that lights with the brake pedal (setBrake), like `tailled`. */
  brakecover: () => brakeCover(0xff0000, 0.72, 1.1, RED_NIGHT),
  /**
   * Thin dark red glass over a lamp sheet (WRX): it hardly glows itself - the sheet beneath lights, so its texture shows through
   * and the lamp stays dark while off.
   */
  brakered: () =>
    brakeCover(0xff0000, 0.5, 0.15, { idle: 0.02, on: 0.1 }, 0, 0xc0160a),
  reflector: () =>
    new MeshPhysicalMaterial({
      color: 0xa80f08,
      roughness: 0.25,
      metalness: 0.3,
      clearcoat: 1,
    }),
  /** Red weave lens (Porsche 930 tail lamp): lights with the brake like `tailled`. */
  tailweave: () => {
    const { map, normal } = lensWeave();
    return lamp(
      new MeshPhysicalMaterial({
        color: 0xd41408,
        map,
        normalMap: normal,
        emissive: 0xff2010,
        emissiveMap: map,
        emissiveIntensity: 0.35,
        roughness: 0.25,
        metalness: 0.1,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
      }),
      1.2,
      undefined,
      { idle: 0.3, on: 0.65 },
    );
  },
  /** Amber weave lens (indicator), faintly glowing. */
  amberweave: () => {
    const { map, normal } = lensWeave();
    return new MeshPhysicalMaterial({
      color: 0xf0900f,
      map,
      normalMap: normal,
      emissive: 0xff7a00,
      emissiveMap: map,
      emissiveIntensity: 0.4,
      roughness: 0.22,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    });
  },
  /** The Yugo's rear lamps (`gltf.lampParts`): fluted lenses painted section by section, see `koralMaps`. */
  koraltail: () => {
    const { map, glow } = koralMaps('red');
    return lamp(
      koralLens(map, { emissive: 0xff0400, emissiveMap: glow() }),
      1.1,
      undefined,
      { idle: 0.3, on: 0.75 },
    );
  },
  /** The indicator sections: never lit, so no glow of their own. */
  koralamber: () => koralLens(koralMaps('amber').map),
  koralreverse: () => {
    const { map, glow } = koralMaps('clear');
    return reverseLens(koralLens(map), glow());
  },
  /** White weave lens (reversing section of a tail lamp). */
  lensweave: () => {
    const { map, normal } = lensWeave();
    return reverseLens(
      new MeshPhysicalMaterial({
        color: 0xd8dadc,
        map,
        normalMap: normal,
        roughness: 0.3,
        metalness: 0.15,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
      }),
      map,
    );
  },
  /** Smoked clear weave lens over a dark housing (front bumper lamps). */
  clearweave: () => {
    const { map, normal } = lensWeave();
    return new MeshPhysicalMaterial({
      color: 0x5c6167,
      map,
      normalMap: normal,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      roughness: 0.12,
      metalness: 0.2,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
    });
  },
};
