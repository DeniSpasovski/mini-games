/**
 * How much crowd the camera hears (DOM-free): the spectators of the loaded scatter chunks round it, weighed by
 * distance and split between the ears. `game/scene-audio.ts` plays it.
 */
import type { ScatterChunk, ScatterField, ScatterInstance } from './scatter';

/** The people who make noise (marshals and photographers work quietly). */
const CHEERING = new Set(['spectator', 'visitor', 'fan_flag']);
/** Nobody past this is heard (m). */
const REACH = 60;
/** A person this far (m) counts half. */
const HALF = 10;
/** Weighed people on one side that make ~63% of the full level. */
const FULL = 3;

export class CrowdSound {
  private readonly people = new WeakMap<ScatterChunk, ScatterInstance[]>();

  constructor(private readonly scatter: ScatterField) {}

  /** `rx, rz`: the camera's right direction on the ground (unit length). */
  at(
    x: number,
    z: number,
    rx: number,
    rz: number,
  ): { left: number; right: number } {
    const cs = this.scatter.chunkSize;
    let left = 0;
    let right = 0;
    for (
      let cz = Math.floor((z - REACH) / cs);
      cz <= Math.floor((z + REACH) / cs);
      cz++
    )
      for (
        let cx = Math.floor((x - REACH) / cs);
        cx <= Math.floor((x + REACH) / cs);
        cx++
      ) {
        const chunk = this.scatter.cachedChunk(cx, cz);
        if (!chunk) continue;
        let list = this.people.get(chunk);
        if (!list) {
          list = chunk.instances.filter((i) => CHEERING.has(i.asset));
          this.people.set(chunk, list);
        }
        for (const p of list) {
          const dx = p.x - x;
          const dz = p.z - z;
          const d = Math.hypot(dx, dz);
          if (d >= REACH) continue;
          const w = (1 - d / REACH) / (1 + (d / HALF) ** 2);
          const side = d > 0.01 ? (dx * rx + dz * rz) / d : 0;
          left += w * (1 - side);
          right += w * (1 + side);
        }
      }
    return {
      left: 1 - Math.exp(-left / FULL),
      right: 1 - Math.exp(-right / FULL),
    };
  }
}
