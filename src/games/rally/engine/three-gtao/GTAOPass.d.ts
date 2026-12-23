import type {
  Camera,
  DepthTexture,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';

/** The members `post-fx.ts` uses. */
export class GTAOPass {
  constructor(scene: Scene, camera: Camera, width: number, height: number);
  blendIntensity: number;
  readonly gtaoMaterial: ShaderMaterial;
  readonly pdMaterial: ShaderMaterial;
  setGBuffer(depthTexture: DepthTexture): void;
  setSize(width: number, height: number): void;
  updateGtaoMaterial(parameters: {
    radius?: number;
    distanceExponent?: number;
    thickness?: number;
    distanceFallOff?: number;
    scale?: number;
    samples?: number;
    screenSpaceRadius?: boolean;
  }): void;
  render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void;
  dispose(): void;
}
