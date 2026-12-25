/** Render scale Auto: the sharpest picture the graphics card draws 60 times a second. */

/** Its steps, down to the 50 % option. */
export const SCALE_STEPS = [
  1, 0.96, 0.92, 0.88, 0.84, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5,
];
/** GPU ms of a frame at 60 fps: over `late` it misses some, a new scale aims for `aim` (the road ahead may cost more). */
const LATE = 16.2;
const AIM = 15;
/** Share of a frame that does not shrink with the pixels (shadow maps, geometry). */
const FIXED = 0.15;
/** Late for this long before a step down, room for this long before one up (ms). */
const DOWN_WAIT = 2000;
const UP_WAIT = 12000;
const UP_WAIT_MAX = 240000;
/** A step down is judged after this long; one that did not help stops the next for this long. */
const JUDGED = 1000;
const USELESS = 120000;
/** A step up undone within this time did not hold. */
const HELD = 20000;

/**
 * Every change resizes the canvas, a hitch of its own: so it goes to the step that should fit at once, and waits twice as
 * long after a step up that did not hold. A frame that waits for the CPU keeps its sharpness: fewer pixels would not help.
 */
export class AutoScale {
  private lateSince = Number.NaN;
  private roomSince = Number.NaN;
  private upWait = UP_WAIT;
  private wentUp = -Infinity;
  /** The last step down: GPU ms before it, when, and whether it is still to be judged. */
  private before = Infinity;
  private wentDown = -Infinity;
  private judged = true;
  /** It saved next to nothing: no further one before this time. */
  private uselessUntil = -Infinity;

  constructor(public scale = 1) {}

  /** The scale from now on, for frames that take the graphics card `ms`. */
  next(now: number, ms: number): number {
    const at = (s: number) =>
      ms * (FIXED + (1 - FIXED) * (s / this.scale) ** 2);
    const best =
      SCALE_STEPS.find((s) => at(s) <= AIM) ??
      SCALE_STEPS[SCALE_STEPS.length - 1];
    // (soon after the step: later on the road itself costs more or less)
    if (!this.judged && now - this.wentDown >= JUDGED) {
      this.judged = true;
      if (ms > this.before * 0.97) this.uselessUntil = now + USELESS;
    }
    const late = ms > LATE && best < this.scale && now >= this.uselessUntil;
    const room = best > this.scale;
    if (!late) this.lateSince = Number.NaN;
    else if (Number.isNaN(this.lateSince)) this.lateSince = now;
    if (!room) this.roomSince = Number.NaN;
    else if (Number.isNaN(this.roomSince)) this.roomSince = now;
    if (now - this.lateSince >= DOWN_WAIT) {
      if (now - this.wentUp < HELD)
        this.upWait = Math.min(UP_WAIT_MAX, this.upWait * 2);
      this.before = ms;
      this.wentDown = now;
      this.judged = false;
    } else if (now - this.roomSince >= this.upWait) {
      this.uselessUntil = -Infinity;
      this.judged = true;
      this.wentUp = now;
    } else return this.scale;
    this.lateSince = this.roomSince = Number.NaN;
    return (this.scale = best);
  }
}

const KEY = 'rally.auto-scale';

/** The scale Auto last held on a canvas about this large (pixels at full scale); 1 = none yet. */
export function lastAutoScale(pixels: number): number {
  try {
    const { scale, on } = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (SCALE_STEPS.includes(scale) && Math.abs(on / pixels - 1) < 0.1)
      return scale;
  } catch {
    // No storage, or not ours: it finds its scale again.
  }
  return 1;
}
export function keepAutoScale(scale: number, pixels: number): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ scale, on: pixels }));
  } catch {
    // No storage.
  }
}
