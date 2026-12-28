import {
  CanvasTexture,
  Color,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NotEqualStencilFunc,
  RepeatWrapping,
  ReplaceStencilOp,
  AlwaysStencilFunc,
  SRGBColorSpace,
  ShaderChunk,
  Vector4,
  type Material,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { gpuMaterial } from '../../../shared/gpu/switch';
import type { ItemStyle } from '../items/catalog';
import { MATERIALS, type Mat } from '../items/kit';
import { SURFACES, SURFACE_METRES } from '../items/surfaces';
import { surfaceAtlas } from './surfaces';

/**
 * Shared materials. Items use vertex colours; buildings add a tiled window texture. Per vertex, `paint` decides
 * which parts take the per-instance colour (car paint, petals, wall colours...) and `look` = (material class,
 * surface tile) how they shine and what detail they carry. One material (program) per item style for all classes.
 */

/**
 * The per-vertex `paint` attribute: 0 = plain, 1 = takes the instance colour, 2 = glows (`glow` parts of
 * the Mesher: arcade screens, lamps, robot eyes), 3 = glass (`glass` parts: domes, panes). Glow adds the
 * vertex colour on top of the lighting; glass drops every other screen pixel (a screen-door dither), so
 * the batches stay opaque (no sorting, no extra pass) and the things inside a dome show through.
 */
const PAINT_COLOR_VERTEX =
  ShaderChunk.color_vertex
    .replace(
      'vColor.rgb *= instanceColor.rgb;',
      'vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, ( paint > 0.5 && paint < 1.5 ) ? 1.0 : 0.0 );',
    )
    // items are BatchedMeshes (render/item-instances.ts): same rule for the batch colour
    .replace(
      'vColor *= getBatchingColor( getIndirectIndex( gl_DrawID ) );',
      'vColor *= mix( vec4( 1.0 ), getBatchingColor( getIndirectIndex( gl_DrawID ) ), ( paint > 0.5 && paint < 1.5 ) ? 1.0 : 0.0 );',
    ) +
  '\nvGlow = ( paint > 1.5 && paint < 2.5 ) ? 1.0 : 0.0;\nvGlass = paint > 2.5 ? 1.0 : 0.0;';

/**
 * Building fade: items that are nearer to the camera than the hole and drawn over
 * it (screen space) turn into a dither, so the hole is never hidden.
 * `uHoleFade` = (hole x px, hole y px, hole view depth m, fade radius px); radius 0 = off.
 * `uFadeMargin` = how much nearer than the hole (m) a surface must be to fade.
 */
export const holeFade = {
  uHoleFade: { value: new Vector4(0, 0, 0, 0) },
  uFadeMargin: { value: 0 },
};

/** Sky and ground light that glossy parts reflect; `Environment.setMood` writes them. */
export const holeSky = {
  uSkyLight: { value: new Color(0xdff1ff) },
  uGroundLight: { value: new Color(0x7e9b6a) },
};

/**
 * How each material class shines: (highlight strength, highlight sharpness, sky reflection, softness).
 * Softness = light wrapping round the shape plus a pale rim (plush, leaves).
 */
export const MATERIAL_LOOKS: Record<Mat, [number, number, number, number]> = {
  matte: [0, 1, 0, 0],
  plastic: [0.3, 40, 0.12, 0],
  metal: [0.65, 24, 0.55, 0],
  glass: [0.9, 90, 0.6, 0],
  plush: [0, 1, 0, 1],
  foliage: [0.05, 10, 0, 0.6],
};

/** Colours above this are rolled off towards 1 instead of clipping (highlights, white parts in full sun). */
export const SHOULDER = 0.85;

const FADE_FRAGMENT = /* glsl */ `
  {
    float fadeR = uHoleFade.w;
    float nearer = uHoleFade.z - vViewPosition.z;
    if (fadeR > 0.0 && nearer > uFadeMargin) {
      float d = length(gl_FragCoord.xy - uHoleFade.xy);
      float f = (1.0 - smoothstep(fadeR * 0.55, fadeR, d)) * smoothstep(uFadeMargin, uFadeMargin * 2.0, nearer);
      float keep = 1.0 - 0.88 * f;
      float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (dither > keep) discard;
    }
  }
`;

/** Glass parts keep a checkerboard of screen pixels (half of them), whatever the camera does. */
const GLASS_FRAGMENT = /* glsl */ `
  if (vGlass > 0.5 && mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 0.5) discard;
`;

const float = (v: number): string => (Number.isInteger(v) ? `${v}.0` : `${v}`);

const LOOK_PARS = /* glsl */ `
const vec4 HOLE_LOOKS[ ${MATERIALS.length} ] = vec4[ ${MATERIALS.length} ](
  ${MATERIALS.map((m) => `vec4( ${MATERIAL_LOOKS[m].map(float).join(', ')} )`).join(',\n  ')}
);
const float HOLE_TILE[ ${SURFACES.length} ] = float[ ${SURFACES.length} ](
  ${SURFACES.map((s) => float(1 / SURFACE_METRES[s])).join(', ')}
);
uniform highp sampler2DArray uSurfaces;
uniform vec3 uSkyLight;
uniform vec3 uGroundLight;
varying vec2 vLook;
varying vec3 vObj;
varying vec3 vObjNormal;
int holeClass;
`;

/** Lambert plus: wrapped light on soft parts and a highlight on glossy ones. */
const DIRECT = /* glsl */ `
void RE_Direct_Toy( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  vec4 look = HOLE_LOOKS[ holeClass ];
  float wrap = look.w * 0.4;
  float nl = dot( geometryNormal, directLight.direction );
  reflectedLight.directDiffuse += saturate( ( nl + wrap ) / ( 1.0 + wrap ) ) * directLight.color * BRDF_Lambert( material.diffuseColor );
  if ( look.x > 0.0 && nl > 0.0 ) {
    vec3 halfway = normalize( directLight.direction + geometryViewDir );
    reflectedLight.directDiffuse += directLight.color * ( pow( saturate( dot( geometryNormal, halfway ) ), look.y ) * look.x * 0.3 );
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_Toy
`;

/** Sky reflection on glossy parts, the pale rim of plush and leaves. */
const INDIRECT = /* glsl */ `
{
  vec4 look = HOLE_LOOKS[ holeClass ];
  float edge = 1.0 - saturate( dot( normal, geometryViewDir ) );
  if ( look.z > 0.0 ) {
    float up = dot( reflect( - geometryViewDir, normal ), ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
    vec3 sky = mix( uGroundLight, uSkyLight, smoothstep( -0.15, 0.6, up ) );
    vec3 tint = holeClass == ${MATERIALS.indexOf('metal')} ? mix( vec3( 1.0 ), diffuseColor.rgb, 0.6 ) : vec3( 1.0 );
    float fresnel = 0.3 + 0.7 * edge * edge * edge;
    reflectedLight.indirectDiffuse += sky * tint * ( look.z * fresnel * 0.6 );
  }
  if ( look.w > 0.0 ) reflectedLight.indirectDiffuse += diffuseColor.rgb * ( edge * edge * look.w * 0.35 );
}
`;

const SURFACE_FRAGMENT = /* glsl */ `
{
  // the tile is projected along the axis the face looks at most, in the item's own space
  vec3 n = abs( vObjNormal );
  vec2 p = n.y >= n.x && n.y >= n.z ? vObj.xz : n.x > n.z ? vObj.zy : vObj.xy;
  int tile = int( vLook.y + 0.5 );
  diffuseColor.rgb *= texture( uSurfaces, vec3( p * HOLE_TILE[ tile ], float( tile ) ) ).r * 1.9922;
}
`;

const SHOULDER_FRAGMENT = /* glsl */ `
outgoingLight = mix( outgoingLight, ${float(SHOULDER)} + ${float(1 - SHOULDER)} * ( 1.0 - exp( - ( outgoingLight - ${float(SHOULDER)} ) / ${float(1 - SHOULDER)} ) ), step( ${float(SHOULDER)}, outgoingLight ) );
`;

function patchItem(
  shader: WebGLProgramParametersWithUniforms,
  windows: boolean,
  detail: boolean,
): void {
  Object.assign(shader.uniforms, holeFade);
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nattribute float paint;\nvarying float vGlow;\nvarying float vGlass;',
    )
    .replace('#include <color_vertex>', PAINT_COLOR_VERTEX);
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      '#include <common>\nuniform vec4 uHoleFade;\nuniform float uFadeMargin;\nvarying float vGlow;\nvarying float vGlass;',
    )
    .replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow * 0.85;',
    )
    .replace('void main() {', `void main() {${FADE_FRAGMENT}${GLASS_FRAGMENT}`);
  if (!detail) return; // `low`: flat Lambert, as cheap as it gets
  shader.uniforms.uSurfaces = { value: surfaceAtlas() };
  Object.assign(shader.uniforms, holeSky);
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nattribute vec2 look;\nvarying vec2 vLook;\nvarying vec3 vObj;\nvarying vec3 vObjNormal;',
    )
    .replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvLook = look;\nvObj = position;\nvObjNormal = normal;',
    );
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>${LOOK_PARS}`)
    .replace(
      '#include <lights_lambert_pars_fragment>',
      `#include <lights_lambert_pars_fragment>${DIRECT}`,
    )
    .replace(
      '#include <map_fragment>',
      `holeClass = int( vLook.x + 0.5 );\n#include <map_fragment>${
        // window panes of the building tiles are the bluish pixels: they shine like glass
        windows
          ? `\nif ( sampledDiffuseColor.b - sampledDiffuseColor.r > 0.08 ) holeClass = ${MATERIALS.indexOf('glass')};`
          : ''
      }`,
    )
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>${SURFACE_FRAGMENT}`,
    )
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>${INDIRECT}`,
    )
    .replace(
      '#include <opaque_fragment>',
      `${SHOULDER_FRAGMENT}#include <opaque_fragment>`,
    );
}

/** Window tile of the building styles: 128 px drawn from a 16 unit grid, soft edged so it stays sharp up close. */
function windowTexture(style: Exclude<ItemStyle, 'prop'>): CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.scale(S / 16, S / 16);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 16, 16);
  const rect = (x: number, y: number, w: number, h: number, col: string) => {
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
  };
  /** A pane: frame, sky fading down the glass and a slanted glint. */
  const pane = (x: number, y: number, w: number, h: number) => {
    rect(x - 0.5, y - 0.5, w + 1, h + 1, '#e2e2e2');
    const sky = g.createLinearGradient(0, y, 0, y + h);
    sky.addColorStop(0, '#9fc4e4');
    sky.addColorStop(1, '#56799f');
    g.fillStyle = sky;
    g.fillRect(x, y, w, h);
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.fillStyle = 'rgba(190, 222, 255, 0.35)';
    g.beginPath();
    g.moveTo(x + w * 0.15, y + h);
    g.lineTo(x + w * 0.55, y);
    g.lineTo(x + w * 0.8, y);
    g.lineTo(x + w * 0.4, y + h);
    g.fill();
    g.restore();
  };
  if (style === 'punched') {
    pane(4, 4, 8, 9);
    rect(7.75, 4, 0.5, 9, '#e2e2e2');
    rect(3, 13.5, 10, 0.75, '#cfcfcf');
  } else if (style === 'ribbon') {
    pane(0.5, 3.5, 6, 8);
    pane(9.5, 3.5, 6, 8);
    rect(7, 3, 2, 9, '#e6e6e6');
    rect(0, 12.25, 16, 0.75, '#d4d4d4');
  } else {
    pane(1, 1, 6, 14);
    pane(8.5, 1, 6.5, 14);
    rect(0, 0, 16, 0.5, '#e6e6e6');
    rect(0, 0, 0.5, 16, '#e6e6e6');
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  return tex;
}

export type ItemMaterials = Record<ItemStyle, MeshLambertMaterial>;

let shared: ItemMaterials | null = null;
/** Highlights, reflections and surface tiles (quality `high`). */
let detail = true;

/** Set by `createRenderer` from the quality, before the first item is drawn. */
export function setItemDetail(on: boolean): void {
  if (detail === on) return;
  detail = on;
  for (const m of Object.values(shared ?? {})) m.needsUpdate = true;
}

/** One material per item style (created once, shared by game and viewers). */
export function getItemMaterials(): ItemMaterials {
  if (shared) return shared;
  const make = (style: ItemStyle): MeshLambertMaterial => {
    const windows = style !== 'prop';
    const m = new MeshLambertMaterial({
      vertexColors: true,
      map: style === 'prop' ? null : windowTexture(style),
    });
    m.onBeforeCompile = (shader) => patchItem(shader, windows, detail);
    gpuMaterial(m, 'paint', { windows, detail: () => detail });
    m.customProgramCacheKey = () => `hole-item-${windows}-${detail}`;
    return m;
  };
  shared = {
    prop: make('prop'),
    punched: make('punched'),
    ribbon: make('ribbon'),
    glass: make('glass'),
  };
  return shared;
}

// ---------------------------------------------------------------- hole stencil

/** Ground materials draw only where the hole mask has NOT written stencil = 1. */
export function applyHoleCut<T extends Material>(mat: T): T {
  mat.stencilWrite = true;
  mat.stencilRef = 1;
  mat.stencilFunc = NotEqualStencilFunc;
  return mat;
}

/** Invisible disc that writes stencil = 1 where the ground must be cut away. */
export function createMaskMaterial(): MeshBasicMaterial {
  const m = new MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
  });
  m.stencilWrite = true;
  m.stencilRef = 1;
  m.stencilFunc = AlwaysStencilFunc;
  m.stencilZPass = ReplaceStencilOp;
  m.stencilFail = ReplaceStencilOp;
  m.stencilZFail = ReplaceStencilOp;
  return m;
}

/** World-space surface tiles on the ground: `surf` per vertex (`Soup.surf`), 0 = plain. */
function patchGround(shader: WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uSurfaces = { value: surfaceAtlas() };
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nattribute float surf;\nflat varying int vSurf;\nvarying vec2 vGround;',
    )
    .replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvSurf = int( surf + 0.5 );\nvGround = ( modelMatrix * vec4( position, 1.0 ) ).xz;',
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
uniform highp sampler2DArray uSurfaces;
flat varying int vSurf;
varying vec2 vGround;
const float HOLE_TILE[ ${SURFACES.length} ] = float[ ${SURFACES.length} ](
  ${SURFACES.map((s) => float(1 / SURFACE_METRES[s])).join(', ')}
);`,
    )
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
diffuseColor.rgb *= texture( uSurfaces, vec3( vGround * HOLE_TILE[ vSurf ], float( vSurf ) ) ).r * 1.9922;`,
    );
}

/** Ground material: vertex colours, cut by the hole, with the surface tiles of its `surf` attribute. */
export function createGroundMaterial(): MeshLambertMaterial {
  const m = applyHoleCut(new MeshLambertMaterial({ vertexColors: true }));
  if (detail) {
    m.onBeforeCompile = patchGround;
    m.customProgramCacheKey = () => 'hole-ground';
    gpuMaterial(m, 'ground');
  }
  return m;
}

export const SKY = new Color(0xbfe3f5);
