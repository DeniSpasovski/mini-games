import { Color, Vector3 } from 'three';

/** What `emitSandBurst` throws into: the dust puffs and the gravel stones (same `emit` arguments). */
interface Emitter {
  emit(
    p: Vector3,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    grow: number,
    life: number,
    color: Color,
    alpha: number,
  ): void;
}

/** Dry sand: the puffs' colour, and the stones' (the rock scan shifts towards it, `GravelStones.emit`). */
const SAND = new Color('#d9aa55');
const GRAIN = new Color(0.45, 0.3, 0.05);

/** Puffs and grains per drum at full quality. */
const PUFFS = 12;
const GRAINS = 22;

/**
 * A sand drum bursting under a car: a tan cloud thrown forward with the car and out to the sides, and sand falling
 * back in clumps. Reuses the car's dust and gravel pools (the same sprites as a wheel's spray), nothing of its own.
 * `p` = the drum's centre, `v` = the car's velocity, `quality` = the particle budget over its default (1 = high).
 */
export function emitSandBurst(
  dust: Emitter,
  gravel: Emitter,
  p: Vector3,
  v: Vector3,
  quality: number,
): void {
  const speed = Math.hypot(v.x, v.z);
  // a slow nudge still spills a little; a fast hit throws it
  const power = Math.min(1.6, 0.5 + speed / 25);
  const r = () => (Math.random() - 0.5) * 2;
  const q = Math.max(0.35, Math.min(1, quality));
  const at = new Vector3();
  for (let i = 0, n = Math.round(PUFFS * q); i < n; i++) {
    at.set(p.x + r() * 0.3, p.y + 0.1 + Math.random() * 0.6, p.z + r() * 0.3);
    dust.emit(
      at,
      v.x * 0.6 + r() * 2.8 * power,
      1.2 + Math.random() * 3.2 * power,
      v.z * 0.6 + r() * 2.8 * power,
      0.6 + Math.random() * 0.7,
      2.2 + Math.random() * 2,
      1.1 + Math.random() * 1.4,
      SAND,
      0.8 + Math.random() * 0.15,
    );
  }
  for (let i = 0, n = Math.round(GRAINS * q); i < n; i++) {
    at.set(p.x + r() * 0.25, p.y + Math.random() * 0.7, p.z + r() * 0.25);
    gravel.emit(
      at,
      v.x * 0.7 + r() * 3.2 * power,
      1.5 + Math.random() * 4 * power,
      v.z * 0.7 + r() * 3.2 * power,
      0.03 + Math.random() * 0.05,
      0,
      0.9 + Math.random() * 0.6,
      GRAIN,
      0.95,
    );
  }
}

/** A tyre ploughing through spilled sand: a short spray kicked back and up from the wheel (`p`), more the faster it goes. */
export function emitSandKick(
  dust: Emitter,
  gravel: Emitter,
  p: Vector3,
  v: Vector3,
  quality: number,
): void {
  const speed = Math.hypot(v.x, v.z);
  const power = Math.min(1.4, 0.4 + speed / 25);
  const r = () => (Math.random() - 0.5) * 2;
  const q = Math.max(0.35, Math.min(1, quality));
  const at = new Vector3();
  for (let i = 0, n = Math.max(1, Math.round(4 * q)); i < n; i++) {
    at.set(p.x + r() * 0.2, p.y + 0.15, p.z + r() * 0.2);
    dust.emit(
      at,
      v.x * 0.5 + r() * 1.6 * power,
      0.8 + Math.random() * 2 * power,
      v.z * 0.5 + r() * 1.6 * power,
      0.45 + Math.random() * 0.4,
      1.8 + Math.random() * 1.5,
      0.9 + Math.random() * 0.9,
      SAND,
      0.7,
    );
  }
  for (let i = 0, n = Math.max(2, Math.round(8 * q)); i < n; i++) {
    at.set(p.x + r() * 0.2, p.y + 0.1, p.z + r() * 0.2);
    gravel.emit(
      at,
      v.x * 0.5 + r() * 2 * power,
      1 + Math.random() * 3 * power,
      v.z * 0.5 + r() * 2 * power,
      0.03 + Math.random() * 0.04,
      0,
      0.8 + Math.random() * 0.5,
      GRAIN,
      0.95,
    );
  }
}
