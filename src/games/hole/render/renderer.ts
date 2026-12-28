import {
  BackSide,
  Camera,
  Color,
  DirectionalLight,
  Fog,
  Float32BufferAttribute,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  NoToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  SphereGeometry,
  Vector3,
  type WebGLRenderer,
  type WebGLRendererParameters,
} from 'three';
import { newRenderer, prepareRenderer } from '../../../shared/gpu/start';
import { holeSky, setItemDetail, SKY } from './materials';

export type QualityName = 'low' | 'high';

export interface Quality {
  name: QualityName;
  maxPixelRatio: number;
  antialias: boolean;
  shadows: boolean;
  shadowMapSize: number;
}

export const QUALITY: Record<QualityName, Quality> = {
  low: {
    name: 'low',
    maxPixelRatio: 1.5,
    antialias: false,
    shadows: false,
    shadowMapSize: 1024,
  },
  high: {
    name: 'high',
    maxPixelRatio: 2,
    antialias: true,
    shadows: true,
    shadowMapSize: 2048,
  },
};

/** Pick the default quality: phones and small tablets start on `low`. */
export function defaultQuality(): QualityName {
  const coarse =
    typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return coarse && Math.min(screen.width, screen.height) < 700 ? 'low' : 'high';
}

const options = (quality: Quality): WebGLRendererParameters => ({
  antialias: quality.antialias,
  stencil: true,
  powerPreference: 'high-performance',
});

/** Awaited by every page before it makes its renderer: starts the WebGPU one when the URL asks for it. */
export const startRenderer = (quality: Quality): Promise<void> =>
  prepareRenderer(options(quality), () => import('./gpu/materials'));

/** Renderer shared by the game and every tool page. The stencil buffer is needed for the hole cut. */
export function createRenderer(
  container: HTMLElement,
  quality: Quality,
): WebGLRenderer {
  setItemDetail(quality.name !== 'low');
  const renderer = newRenderer(options(quality));
  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, quality.maxPixelRatio),
  );
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.enabled = quality.shadows;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = 'none';
  container.append(renderer.domElement);

  const resize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.dispatchEvent(new CustomEvent('resized'));
  };
  new ResizeObserver(resize).observe(container);
  resize();
  return renderer;
}

export function bindCameraAspect(
  renderer: WebGLRenderer,
  camera: PerspectiveCamera,
  onChange?: () => void,
): void {
  const update = () => {
    const c = renderer.domElement;
    camera.aspect = (c.width || 1) / (c.height || 1);
    camera.updateProjectionMatrix();
    onChange?.();
  };
  renderer.domElement.addEventListener('resized', update);
  update();
}

const UP = new Vector3(0, 1, 0);

/** The shadow map's footprint: centre and size in the light's own right / up axes. */
export class ShadowBox {
  right = new Vector3();
  up = new Vector3();
  u = 0;
  v = 0;
  w = 1;
  h = 1;
}

/** Sizes go up in sixths of an octave, so the box only changes size now and then. */
const step = (x: number): number =>
  Math.pow(2, Math.ceil(Math.log2(Math.max(8, x)) * 6) / 6);

const _ray = new Vector3();

/**
 * Fit `box` round what `view` can see of the ground and of the things standing on it (up to a quarter of the
 * camera distance high). Anything that casts into that area projects into the same box, whatever its height.
 */
export function fitShadow(
  box: ShadowBox,
  view: PerspectiveCamera,
  focus: Vector3,
  toSun: Vector3,
): void {
  box.right.crossVectors(UP, toSun).normalize();
  box.up.crossVectors(toSun, box.right);
  const eye = view.position;
  const reach = eye.distanceTo(focus);
  const top = Math.min(reach * 0.25, 30);
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  view.updateMatrixWorld();
  for (const x of [-1, 1])
    for (const y of [-1, 1]) {
      _ray.set(x, y, 0.5).unproject(view).sub(eye).normalize();
      for (const height of [0, top]) {
        // rays that miss the ground (a low viewer camera) stop at three times the reach
        const t =
          _ray.y < -1e-3
            ? Math.min((height - eye.y) / _ray.y, reach * 3)
            : reach * 3;
        const px = eye.x + _ray.x * Math.max(0, t);
        const py = eye.y + _ray.y * Math.max(0, t);
        const pz = eye.z + _ray.z * Math.max(0, t);
        const u = px * box.right.x + py * box.right.y + pz * box.right.z;
        const v = px * box.up.x + py * box.up.y + pz * box.up.z;
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        v0 = Math.min(v0, v);
        v1 = Math.max(v1, v);
      }
    }
  box.u = (u0 + u1) / 2;
  box.v = (v0 + v1) / 2;
  // a margin for the camera shake and the texel snapping
  box.w = (u1 - u0) * 1.04;
  box.h = (v1 - v0) * 1.04;
}

/** Sun, sky light, fog. The shadow box follows the focus point and grows with the camera distance. */
export class Environment {
  readonly sun = new DirectionalLight(0xfff1d6, 2.6);
  readonly hemi = new HemisphereLight(0xdff1ff, 0x7e9b6a, 1.45);
  /** Gradient sky (horizon colour = fog colour, up to `skyTop`); hidden for maps without a sky colour (indoors). */
  readonly dome: Mesh;
  private domeGeo = new SphereGeometry(1, 24, 12);
  private offset = new Vector3(0.45, 0.8, 0.35).normalize();
  private shadowBox = new ShadowBox();

  constructor(
    scene: Scene,
    quality: Quality,
    readonly sky: Color = SKY,
  ) {
    scene.background = sky;
    scene.fog = new Fog(sky, 60, 400);
    this.sun.castShadow = quality.shadows;
    this.sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
    this.sun.shadow.bias = -0.0004;
    this.domeGeo.setAttribute(
      'color',
      new Float32BufferAttribute(this.domeGeo.attributes.position.count * 3, 3),
    );
    this.dome = new Mesh(
      this.domeGeo,
      new MeshBasicMaterial({
        vertexColors: true,
        side: BackSide,
        fog: false,
        depthWrite: false,
        depthTest: false,
      }),
    );
    this.dome.renderOrder = -1000;
    this.dome.frustumCulled = false;
    this.dome.visible = false;
    scene.add(this.sun, this.sun.target, this.hemi, this.dome);
  }

  /** Centre the sky dome on the camera and keep it inside the far plane. */
  updateDome(camera: Camera & { far: number }): void {
    if (!this.dome.visible) return;
    this.dome.position.copy(camera.position);
    this.dome.scale.setScalar(camera.far * 0.9);
  }

  /** Paint the dome: `sky` at and below the horizon, fading to `top` overhead. */
  private paintDome(sky: Color, top: Color): void {
    const pos = this.domeGeo.attributes.position;
    const col = this.domeGeo.attributes.color as Float32BufferAttribute;
    const c = new Color();
    for (let i = 0; i < pos.count; i++) {
      const k = Math.pow(Math.max(0, pos.getY(i)), 0.7);
      c.copy(sky).lerp(top, k);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }

  /**
   * Aim the shadow box. With the game camera it is fitted to what that camera sees (a sharper map and far fewer
   * casters drawn); without one it is a square of half size `extent` around `focus`.
   */
  follow(focus: Vector3, extent: number, view?: PerspectiveCamera): void {
    const box = this.shadowBox;
    if (view) fitShadow(box, view, focus, this.offset);
    else {
      const e = Math.max(12, extent);
      box.u = focus.dot(box.right.crossVectors(UP, this.offset).normalize());
      box.v = focus.dot(box.up.crossVectors(this.offset, box.right));
      box.w = box.h = 2 * e;
    }
    // sizes in coarse steps and the centre on the texel grid, so shadows don't shimmer while moving
    const size = this.sun.shadow.mapSize.x;
    const w = step(box.w);
    const h = step(box.h);
    const tx = w / size;
    const ty = h / size;
    const s = this.sun.shadow.camera;
    const far = Math.max(12, extent) * 8 + 400;
    if (s.right !== w / 2 || s.top !== h / 2 || s.far !== far) {
      s.left = -w / 2;
      s.right = w / 2;
      s.top = h / 2;
      s.bottom = -h / 2;
      s.near = 1;
      s.far = far;
      s.updateProjectionMatrix();
    }
    // items receive shadows too: look them up a texel and a half out, or they shade themselves in stripes
    this.sun.shadow.normalBias = Math.max(0.03, Math.max(tx, ty) * 1.5);
    const target = this.sun.target.position;
    target
      .copy(box.right)
      .multiplyScalar(Math.round(box.u / tx) * tx)
      .addScaledVector(box.up, Math.round(box.v / ty) * ty)
      .addScaledVector(this.offset, focus.dot(this.offset));
    this.sun.position
      .copy(target)
      .addScaledVector(this.offset, Math.max(12, extent) * 4 + 150);
    this.sun.target.updateMatrixWorld();
  }

  /** Per-map colours: sky + fog, the hemisphere light and the sun tint. */
  setMood(m: {
    sky: number;
    /** Colour overhead: set it for an outdoor map to get the sky gradient. */
    skyTop?: number;
    hemiSky: number;
    hemiGround: number;
    sun: number;
  }): void {
    this.sky.setHex(m.sky);
    this.dome.visible = m.skyTop !== undefined;
    if (m.skyTop !== undefined) this.paintDome(this.sky, new Color(m.skyTop));
    this.hemi.color.setHex(m.hemiSky);
    this.hemi.groundColor.setHex(m.hemiGround);
    this.sun.color.setHex(m.sun);
    holeSky.uSkyLight.value.setHex(m.hemiSky);
    holeSky.uGroundLight.value.setHex(m.hemiGround);
  }

  setFog(near: number, far: number, scene: Scene): void {
    const fog = scene.fog as Fog;
    fog.near = near;
    fog.far = far;
  }
}
