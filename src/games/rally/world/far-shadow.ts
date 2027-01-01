import {
  BufferGeometry,
  DepthFormat,
  DepthTexture,
  DirectionalLight,
  Float32BufferAttribute,
  type Frustum,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  NearestFilter,
  PerspectiveCamera,
  RedFormat,
  Scene,
  UnsignedIntType,
  Vector3,
  WebGLRenderTarget,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import { FAR_SHADOW_LAYER, farShadowCaster } from '../engine/layers';
import { gpuBackend } from '../engine/gpu/switch';
import { setFarShadow, setFarShadowDisc } from '../engine/world-shading';
import { canopyOf, isVegetation } from './aerial-trees';
import type { World } from './world';

export { FAR_SHADOW_LAYER, farShadowCaster };

/** Share of the sun a crown proxy stops (hashed holes, as the near map's leafy crown proxies). */
const CROWN_DENSITY = 0.82;
/** Crowns smaller than this (m) cast nothing here: lost in the texels. */
const MIN_RADIUS = 1;
/**
 * The proxy window around the box centre: radius (x the box half-size) and how far the box moves (x half-size)
 * before a rebuild. The far map covers only this disc (`setFarShadowDisc`): past it there are no crowns, and the
 * baked canopy shadows must not be switched off there.
 */
const WINDOW = 1.5;
const REBUILD_MOVE = 0.3;
/** A rebuild also picks up scatter chunks generated since (ms). */
const REFRESH = 4000;
/** Rebuild time slice per frame (ms). */
const BUDGET = 1.5;
/** The box snaps to this share of its half-size; the map is re-rendered only when the snapped box moves. */
const SNAP = 0.1;
/**
 * Crown proxy meshes come in two sets written in turn: an upload never goes into the buffer the last far pass drew from
 * (ANGLE / D3D11 waits for the GPU: a ~200 ms freeze on the test map), and only the used range goes up.
 */
const COPIES = 2;
/** Crowns in one mesh (80 triangles each): what one frame of a redraw uploads and draws. */
const CROWNS = 4096;
/** Static casters one frame of a redraw draws: this many, or this many triangles. */
const CASTERS = 16;
const TRIANGLES = CROWNS * 80;
/** A redraw begun this often anew is drawn at once. */
const RESTARTS = 3;

/**
 * The far shadow map: a second sun depth map over a large box ahead of the camera (`farShadowExtent`, 3-5x the sun's
 * shadow map), drawn only when its snapped box moves (every 20-30 m of travel), not every frame. Casters: terrain and
 * static world meshes (`farShadowCaster`) plus one hashed ellipsoid per tree crown (the same crowns as the canopy
 * shadows), placed in 3D so their shadows land on the real slope. engine/world-shading.ts samples it past the sun's
 * shadow map (`wsFarSun`), and the baked canopy shadows only take over past it.
 *
 * A redraw is spread over frames on WebGPU: the casters go a few at a time into a second map, copied over the one the
 * shaders read once it is whole (so no shader sees another texture, and every draw keeps its bindings). The box reaches
 * far past what those frames drive. The first one, a jump and a sun that moves are drawn at once.
 *
 * Drawn from inside the main render (`trigger.onBeforeRender`, the first opaque draw): three's shadow pass needs the
 * render state of a running `render()`.
 */
export class FarShadow {
  /** Add to the scene: draws nothing, renders the far map when due. */
  readonly trigger: Mesh;
  private light = new DirectionalLight();
  /** The map the shaders read, and the one a redraw fills. */
  private target: WebGLRenderTarget;
  private next: WebGLRenderTarget | null = null;
  /** Camera handed to the shadow pass: only its layers matter (the pass culls with the light's camera). */
  private view = new PerspectiveCamera();
  /** The crowns, `CROWNS` to a mesh, in `COPIES` sets; the set drawn now. */
  private proxies: InstancedMesh[][] = [];
  private drawn = 0;
  private crownGeometry = new IcosahedronGeometry(1, 1);
  private crownMaterial = new MeshBasicMaterial({ colorWrite: false });
  private crownDepth = new MeshDepthMaterial({
    alphaHash: true,
    opacity: CROWN_DENSITY,
  });
  /** The redraw under way: what each of its frames draws, and the frame it is at. */
  private steps: Object3D[][] = [];
  private step = 0;
  private restarts = 0;
  /** Holds what one frame draws. */
  private part = new Scene();
  /** Crowns written since the last redraw began, not on the graphics card yet. */
  private fresh = false;
  private mats = new Float32Array(16 * 1024);
  private count = 0;
  private job: Generator<void> | null = null;
  private windowAt = { x: Infinity, z: Infinity };
  /** The window of the crowns on the GPU. */
  private uploaded = { x: Infinity, z: Infinity };
  /** The window `mats` holds. */
  private written = { x: Infinity, z: Infinity };
  private lastBuild = -Infinity;
  private centre = new Vector3();
  private rendered = new Vector3(Infinity, 0, 0);
  private renderedSun = new Vector3();
  /** The box and sun of the redraw under way. */
  private begun = new Vector3();
  private begunSun = new Vector3();
  private pending = false;
  private right = new Vector3();
  private up = new Vector3();
  enabled = true;
  /** Far passes drawn so far (perf checks). */
  renders = 0;

  constructor(
    private renderer: WebGLRenderer,
    private scene: Scene,
    private world: World,
    private sunDir: Vector3,
    private size: number,
    private extent: number,
  ) {
    const l = this.light;
    l.castShadow = true;
    l.shadow.mapSize.set(size, size);
    const cam = l.shadow.camera;
    cam.left = cam.bottom = -extent;
    cam.right = cam.top = extent;
    cam.near = 1;
    cam.far = 1200;
    cam.updateProjectionMatrix();
    this.view.layers.set(FAR_SHADOW_LAYER);
    // Our own depth target, read as a plain sampler2D (no compare mode; the shader compares): a sampler2DShadow in
    // every lit program breaks the draws of programs that never get the world uniforms (unit 0 holds a colour
    // texture: "mismatch between texture format and sampler type").
    this.target = depthTarget(size, 'far shadow map');
    if (gpuBackend()) this.next = depthTarget(size, 'far shadow map, next');
    l.shadow.map = this.target;
    this.part.name = 'far shadow part';
    for (let k = 0; k < COPIES; k++) this.proxies.push([]);

    // One degenerate triangle with an empty draw range: drawn (so onBeforeRender runs), never rasterised.
    const none = new BufferGeometry().setAttribute(
      'position',
      new Float32BufferAttribute(new Float32Array(9), 3),
    );
    none.setDrawRange(0, 0);
    this.trigger = new Mesh(
      none,
      new MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
    );
    this.trigger.name = 'far shadow trigger';
    this.trigger.frustumCulled = false;
    this.trigger.renderOrder = -10;
    if (!gpuBackend()) this.trigger.onBeforeRender = () => this.render();
    scene.add(this.trigger);
  }

  /** Every frame: place the box ahead of `focus` along `forward`, rebuild the crowns as the camera moves. */
  update(focus: Vector3, forward: Vector3, castShadow: boolean): void {
    if (!this.enabled || !castShadow) {
      setFarShadow(null);
      this.rendered.x = Infinity;
      this.steps.length = 0;
      return;
    }
    const c = this.centre.copy(focus);
    const fl = Math.hypot(forward.x, forward.z);
    if (fl > 1e-3) {
      c.x += (forward.x / fl) * this.extent * 0.45;
      c.z += (forward.z / fl) * this.extent * 0.45;
    }
    this.updateWindow(c);
    // Snap along the light's right / up axes to a coarse grid (whole texels) and along the light itself (depth: the
    // map's 1200 m range has room): the map only changes when the snapped box moves.
    const s = this.sunDir;
    this.right.set(0, 1, 0).cross(s).normalize();
    this.up.copy(s).cross(this.right).normalize();
    // A whole number of texels: a fractional step shifts the texel grid at every redraw (the shadows crawl).
    const texel = (this.extent * 2) / this.size;
    const step = Math.round((this.extent * SNAP) / texel) * texel;
    for (const axis of [this.right, this.up, s]) {
      const a = c.dot(axis);
      c.addScaledVector(axis, Math.round(a / step) * step - a);
    }
    if (
      c.distanceToSquared(this.rendered) > 1e-4 ||
      !s.equals(this.renderedSun)
    )
      this.pending = true;
    // (WebGPU has no render inside a render: its own pass, before the frame's)
    if (gpuBackend()) this.render();
  }

  /** The far pass (from the trigger's onBeforeRender, inside the main render), or the next part of one under way. */
  private render(): void {
    // (a box that jumped, or another sun: what is under way is no use)
    const away = this.centre.distanceTo(this.rendered) > this.extent * 0.5;
    // A caster yet to draw that is gone (a tile of the ground in another detail): from the start, and not for ever.
    const gone = this.steps
      .slice(this.step)
      .some((part) => part.some((o) => !o.parent || !o.visible));
    if (gone) {
      this.steps.length = 0;
      this.pending = true;
      this.restarts++;
    }
    const whole =
      !this.next ||
      away ||
      this.restarts > RESTARTS ||
      !this.sunDir.equals(this.renderedSun);
    if (whole && this.pending) this.steps.length = 0;
    if (!this.steps.length) {
      if (!this.pending) return;
      this.begin();
    }
    const l = this.light;
    const into = whole ? this.target : this.next!;
    l.shadow.map = into;
    const gpu = gpuBackend();
    if (!gpu) {
      this.renderer.shadowMap.render([l], this.scene, this.view);
      // three replaces the map when the shadow type changes (its own, compare mode on): keep ours, draw again.
      if (l.shadow.map !== this.target) {
        l.shadow.map.dispose();
        l.shadow.map = this.target;
        this.steps.length = 0;
        this.pending = true;
        return;
      }
    } else {
      do {
        const objects = this.steps[this.step];
        // (only held for the draw: they stay children of the world)
        this.part.children = objects;
        gpu.renderShadow(
          this.renderer,
          l,
          into,
          this.part,
          FAR_SHADOW_LAYER,
          this.step === 0,
        );
        this.part.children = [];
        this.step++;
      } while (whole && this.step < this.steps.length);
      if (this.step < this.steps.length) return;
      if (!whole)
        this.renderer.copyTextureToTexture(
          into.depthTexture!,
          this.target.depthTexture!,
        );
    }
    this.steps.length = 0;
    this.show();
  }

  /** Starts a redraw at the box of now: where the light stands, and who casts. */
  private begin(): void {
    this.pending = false;
    const l = this.light;
    const c = this.centre;
    l.target.position.copy(c);
    l.position.copy(c).addScaledVector(this.sunDir, 600);
    l.updateMatrixWorld();
    l.target.updateMatrixWorld();
    l.shadow.updateMatrices(l);
    const box = l.shadow.getFrustum();
    this.begun.copy(c);
    this.begunSun.copy(this.sunDir);
    // (not while the next crowns are being written over them: those ask for a redraw of their own)
    if (this.fresh && !this.job) {
      this.fresh = false;
      this.write();
    }
    this.step = 0;
    this.steps.length = 0;
    let part: Object3D[] = [];
    let triangles = 0;
    const look = (o: Object3D): void => {
      if (!o.visible) return;
      const m = o as Mesh;
      if (
        m.isMesh &&
        m.castShadow &&
        m.layers.test(this.view.layers) &&
        inBox(m, box)
      ) {
        const g = m.geometry;
        const own = (g.index ?? g.attributes.position).count / 3;
        if (
          part.length &&
          (part.length >= CASTERS || triangles + own > TRIANGLES)
        ) {
          this.steps.push(part);
          part = [];
          triangles = 0;
        }
        part.push(m);
        triangles += own;
      }
      for (const child of o.children) look(child);
    };
    const crowns = this.crowns();
    for (const p of crowns) p.visible = false;
    look(this.scene);
    for (const p of crowns) p.visible = true;
    if (part.length || !crowns.length) this.steps.push(part);
    for (const p of crowns) this.steps.push([p]);
  }

  /** The map is whole: the shaders read it from now on. */
  private show(): void {
    this.renders++;
    this.restarts = 0;
    this.rendered.copy(this.begun);
    // (the box moved on meanwhile, or crowns came in: the next one)
    this.pending =
      (this.fresh && !this.job) ||
      this.centre.distanceToSquared(this.begun) > 1e-4;
    this.renderedSun.copy(this.begunSun);
    const texel = 1 / this.size;
    const metres = (this.extent * 2) / this.size;
    setFarShadow(this.target.depthTexture, this.light.shadow.matrix, {
      strength: 1,
      texel,
      normalOffset: metres * 1.5,
      bias: 0.0004,
    });
    // Crowns just inside the edge still shade the ground past it: fade out over the last 15% (minus a shadow).
    const end = this.extent * WINDOW - 15;
    setFarShadowDisc(
      this.uploaded.x,
      this.uploaded.z,
      end - this.extent * 0.15,
      end,
    );
  }

  /** Start / continue the crown proxy rebuild around the box centre (one time slice per call). */
  private updateWindow(focus: Vector3): void {
    if (!this.job) {
      const dx = focus.x - this.windowAt.x;
      const dz = focus.z - this.windowAt.z;
      const move = this.extent * REBUILD_MOVE;
      const now = performance.now();
      if (dx * dx + dz * dz < move * move && now - this.lastBuild < REFRESH)
        return;
      this.lastBuild = now;
      this.windowAt.x = focus.x;
      this.windowAt.z = focus.z;
      this.job = this.build(focus.x, focus.z);
    }
    const t0 = performance.now();
    while (performance.now() - t0 < BUDGET)
      if (this.job.next().done) {
        this.job = null;
        break;
      }
  }

  private *build(fx: number, fz: number): Generator<void> {
    const r = this.extent * WINDOW;
    const scatter = this.world.scatter;
    const cs = scatter.chunkSize;
    let n = 0;
    for (let cz = Math.floor((fz - r) / cs); cz * cs <= fz + r; cz++) {
      for (let cx = Math.floor((fx - r) / cs); cx * cs <= fx + r; cx++) {
        const chunk = scatter.cachedChunk(cx, cz);
        if (!chunk) continue;
        for (const inst of chunk.instances) {
          if (!isVegetation(inst.asset)) continue;
          const c = canopyOf(inst.asset);
          const rx = c.radius * inst.scale;
          if (rx < MIN_RADIUS) continue;
          if ((n + 1) * 16 > this.mats.length) {
            const grown = new Float32Array(this.mats.length * 2);
            grown.set(this.mats);
            this.mats = grown;
          }
          // Column-major: scale (r, ry, r), translate to the crown centre (written in place: no garbage per tree).
          const m = this.mats;
          const o = n * 16;
          m.fill(0, o, o + 16);
          m[o] = rx;
          m[o + 5] = c.ry * inst.scale;
          m[o + 10] = rx;
          m[o + 12] = inst.x;
          m[o + 13] = inst.y + c.height * inst.scale;
          m[o + 14] = inst.z;
          m[o + 15] = 1;
          n++;
        }
        yield;
      }
    }
    // A refresh that found nothing new (same window, same crowns) leaves the map as it is.
    if (n === this.count && fx === this.written.x && fz === this.written.z)
      return;
    this.count = n;
    this.written.x = fx;
    this.written.z = fz;
    this.fresh = true;
    this.pending = true;
  }

  /** The crown meshes of the set drawn now that have crowns. */
  private crowns(): InstancedMesh[] {
    return this.proxies[this.drawn].filter((p) => p.count > 0);
  }

  /** The crowns just built go to the other set, `CROWNS` to a mesh (each goes up in the frame that draws it). */
  private write(): void {
    for (const p of this.proxies[this.drawn]) p.visible = false;
    this.drawn = (this.drawn + 1) % COPIES;
    const set = this.proxies[this.drawn];
    while (set.length * CROWNS < this.count) set.push(this.crownMesh());
    for (const [i, p] of set.entries()) {
      const from = i * CROWNS;
      p.count = Math.max(0, Math.min(CROWNS, this.count - from));
      p.visible = p.count > 0;
      if (!p.count) continue;
      const im = p.instanceMatrix;
      im.array.set(this.mats.subarray(from * 16, (from + p.count) * 16));
      im.clearUpdateRanges();
      im.addUpdateRange(0, p.count * 16);
      im.needsUpdate = true;
    }
    this.uploaded.x = this.written.x;
    this.uploaded.z = this.written.z;
  }

  private crownMesh(): InstancedMesh {
    const p = new InstancedMesh(this.crownGeometry, this.crownMaterial, CROWNS);
    p.castShadow = true;
    p.frustumCulled = false;
    p.layers.set(FAR_SHADOW_LAYER);
    p.customDepthMaterial = this.crownDepth;
    p.name = 'far shadow crowns';
    this.scene.add(p);
    return p;
  }

  dispose(): void {
    setFarShadow(null);
    for (const p of this.proxies.flat()) {
      this.scene.remove(p);
      p.dispose();
    }
    this.scene.remove(this.trigger);
    this.crownGeometry.dispose();
    this.crownMaterial.dispose();
    this.crownDepth.dispose();
    this.trigger.geometry.dispose();
    (this.trigger.material as MeshBasicMaterial).dispose();
    this.next?.depthTexture?.dispose();
    this.next?.dispose();
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.light.shadow.dispose();
  }
}

function inBox(m: Mesh, box: Frustum): boolean {
  if (!m.frustumCulled) return true;
  // (new in this frame: no render has placed it yet)
  if (m.matrixWorldNeedsUpdate) m.updateWorldMatrix(true, false);
  return box.intersectsObject(m);
}

/** A depth map to draw casters into (nothing reads its colour: one byte a texel, the least a pass can have). */
function depthTarget(size: number, name: string): WebGLRenderTarget {
  const target = new WebGLRenderTarget(size, size, { format: RedFormat });
  const depth = new DepthTexture(size, size, UnsignedIntType);
  depth.format = DepthFormat;
  depth.minFilter = depth.magFilter = NearestFilter;
  depth.name = name;
  target.depthTexture = depth;
  return target;
}
