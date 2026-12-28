import { CustomBlending, type Material, type Object3D } from 'three';

/**
 * Draws recorded once and played again (WebGPU render bundles). A draw is about ten calls into the browser (pipeline,
 * bindings, a buffer for each attribute, the draw); one that is the same as last frame is recorded on its own, and all
 * that follow each other are played by one call. The picture's order of drawing stays as it was: what is not recorded
 * plays those before it first.
 */

/** The parts of three's WebGPU backend used here. */
export interface Backend {
  isWebGPUBackend?: boolean;
  get(o: unknown): Record<string, unknown>;
  draw(o: Drawn, info: Info): void;
  finishRender(context: unknown): void;
  getOcclusionData(context: unknown): {
    lastOcclusionObject?: { occlusionTest?: boolean } | null;
  };
  copyFramebufferToTexture(
    texture: unknown,
    context: unknown,
    r: unknown,
  ): void;
  _draw(
    o: Drawn,
    info: Info,
    context: unknown,
    pipeline: unknown,
    bindings: unknown[],
    buffers: unknown[],
    params: Params,
    pass: unknown,
    sets: Sets,
  ): void;
  pipelineUtils: {
    createBundleEncoder(context: unknown): GPURenderBundleEncoder;
  };
}
interface Info {
  update(o: unknown, count: number, instances: number): void;
}
interface Params {
  vertexCount: number;
  firstVertex: number;
  instanceCount: number;
}
interface Sets {
  attributes: object;
  bindingGroups: unknown[];
  pipeline: unknown;
  index: unknown;
}
export interface Drawn {
  object: Object3D;
  material: Material;
  context: unknown;
  pipeline: unknown;
  getIndirect(): unknown;
  getIndirectOffset(): unknown;
  getIndex(): unknown;
  getBindings(): unknown[];
  getVertexBuffers(): unknown[];
  getDrawParameters(): Params | null;
}
interface Pass {
  currentPass: GPURenderPassEncoder | null;
  currentSets: Sets;
  /** Recorded draws not played yet. */
  waiting?: GPURenderBundle[];
}

/** One draw as it was recorded, and what it was made of. */
export interface Recording {
  bundle: GPURenderBundle | null;
  /** Its pipeline, bind groups and buffers on the graphics card. */
  parts: unknown[];
  count: number;
  first: number;
  copies: number;
}

const silent: Info = { update: () => {} };
const fresh = (): Sets => ({
  attributes: {},
  bindingGroups: [],
  pipeline: null,
  index: null,
});

export class Recorded {
  /** Off: every draw is issued call by call (A/B). */
  on: boolean;
  private readonly plain: Backend['draw'];

  constructor(private readonly backend: Backend) {
    const { draw, finishRender, copyFramebufferToTexture } = backend;
    this.on = !!backend.isWebGPUBackend;
    this.plain = draw.bind(backend);
    backend.draw = (o, info) => {
      this.play(o.context);
      this.plain(o, info);
    };
    backend.finishRender = (context) => {
      this.play(context);
      finishRender.call(backend, context);
    };
    backend.copyFramebufferToTexture = (t, context, r) => {
      this.play(context);
      copyFramebufferToTexture.call(backend, t, context, r);
    };
  }

  /** Draws `o`; the second time it is the same draw it is recorded, from then on played. Returns what to pass next time. */
  draw(o: Drawn, info: Info, was: Recording | null): Recording | null {
    const { backend } = this;
    const params = this.on ? o.getDrawParameters() : null;
    const { material } = o;
    if (
      !params ||
      material.stencilWrite ||
      material.blending === CustomBlending ||
      this.probing(o)
    ) {
      backend.draw(o, info);
      return null;
    }
    const pass = backend.get(o.context) as unknown as Pass;
    const same =
      was !== null &&
      was.count === params.vertexCount &&
      was.first === params.firstVertex &&
      was.copies === params.instanceCount &&
      this.unchanged(o, was.parts);
    if (!same) {
      backend.draw(o, info);
      return {
        bundle: null,
        parts: this.partsOf(o),
        count: params.vertexCount,
        first: params.firstVertex,
        copies: params.instanceCount,
      };
    }
    was.bundle ??= this.record(o, params, pass);
    (pass.waiting ??= []).push(was.bundle);
    // (how much an indirect draw draws is known to the graphics card only)
    if (o.getIndirect() === null)
      info.update(o.object, params.vertexCount, params.instanceCount);
    return was;
  }

  /** Whether the draw before asks how much of it is seen (the sun's glare): the next plain draw ends that count. */
  private probing(o: Drawn): boolean {
    const { occlusionQueryCount } = o.context as {
      occlusionQueryCount?: number;
    };
    return (
      !!occlusionQueryCount &&
      !!this.backend.getOcclusionData(o.context).lastOcclusionObject
        ?.occlusionTest
    );
  }

  private record(o: Drawn, params: Params, pass: Pass): GPURenderBundle {
    const { backend } = this;
    const encoder = backend.pipelineUtils.createBundleEncoder(o.context);
    backend._draw(
      o,
      silent,
      pass,
      backend.get(o.pipeline).pipeline,
      o.getBindings(),
      o.getVertexBuffers(),
      params,
      encoder,
      fresh(),
    );
    return encoder.finish();
  }

  private partsOf(o: Drawn): unknown[] {
    const { backend } = this;
    const index = o.getIndex();
    const indirect = o.getIndirect();
    return [
      backend.get(o.pipeline).pipeline,
      index && backend.get(index).buffer,
      indirect && backend.get(indirect).buffer,
      indirect && o.getIndirectOffset(),
      ...o.getBindings().map((b) => backend.get(b).group),
      ...o.getVertexBuffers().map((b) => backend.get(b).buffer),
    ];
  }

  /** `partsOf`, compared without making a list: a bind group may be another one since (a shared texture was replaced). */
  private unchanged(o: Drawn, parts: unknown[]): boolean {
    const { backend } = this;
    const index = o.getIndex();
    const indirect = o.getIndirect();
    if (
      parts[0] !== backend.get(o.pipeline).pipeline ||
      parts[1] !== (index && backend.get(index).buffer) ||
      parts[2] !== (indirect && backend.get(indirect).buffer) ||
      parts[3] !== (indirect && o.getIndirectOffset())
    )
      return false;
    let i = 4;
    for (const b of o.getBindings())
      if (parts[i++] !== backend.get(b).group) return false;
    for (const b of o.getVertexBuffers())
      if (parts[i++] !== backend.get(b).buffer) return false;
    return i === parts.length;
  }

  /** Plays the recorded draws waiting in a render. */
  private play(context: unknown): void {
    const pass = this.backend.get(context) as unknown as Pass;
    const { waiting } = pass;
    if (!waiting?.length) return;
    pass.currentPass!.executeBundles(waiting);
    waiting.length = 0;
    // (a pass forgets what was bound once it has played a bundle)
    pass.currentSets = fresh();
  }
}
