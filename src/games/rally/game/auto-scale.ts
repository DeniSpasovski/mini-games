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
/** A step down has this long to show that it helped; one that did not help is taken back, and the next waits this long (longer each time). */
const JUDGED = 3000;
/** Taken back, it is looked at once more after this long: did the frame get dearer again, the step did help. */
const CHECKED = 1000;
const USELESS = 120000;
/** No frame timed for this long (paused, photo mode): what was seen before says nothing now. */
const GAP = 500;
/** A step up undone within this time did not hold. */
const HELD = 20000;
/** Late for this long with no pixels left to give (or none that would help): the next step of relief (ms). */
const RELIEF_WAIT = 4000;
/**
 * What is drawn then, by step (Low only, `RallyGame.applyDistances`): the distances of objects and trees times this; the
 * last one is without the far shadow map too. A step is not taken back on the way: things would come and go.
 */
export const RELIEF = [1, 0.75, 0.55];

/**
 * A change shows, and may resize the canvas (a hitch): so it goes to the step that should fit at once, and waits twice as
 * long after a step up that did not hold. A frame whose cost is not in its pixels gets its sharpness back.
 */
export class AutoScale {
  private lateSince = Number.NaN;
  private roomSince = Number.NaN;
  private upWait = UP_WAIT;
  private wentUp = -Infinity;
  private last = -Infinity;
  /** The last step down: scale and GPU ms before it, when, and whether it is still to be judged. */
  private from = 1;
  private before = Infinity;
  private wentDown = -Infinity;
  private judged = true;
  /** What a frame took when the step was taken back, and when that is looked at. */
  private low = Infinity;
  private checkAt = Infinity;
  /** It saved next to nothing: no further one before this time. */
  private uselessUntil = -Infinity;
  private uselessFor = USELESS;

  private stuckSince = Number.NaN;
  /** What a frame took at the last step of relief. */
  private unrelieved = Infinity;
  /** The last change was for room to spare (false: a step down, or one taken back). */
  roomy = false;

  private readonly floor: number;

  /** `floor`: its last step is the lowest one not under this. `relief` (of `RELIEF`) goes up to `most`. */
  constructor(
    public scale = 1,
    floor = 0,
    public relief = 0,
    private most = 0,
  ) {
    this.relief = Math.min(relief, most);
    this.floor = Math.min(...SCALE_STEPS.filter((s) => s >= floor));
    this.scale = Math.max(scale, this.floor);
  }

  /**
   * The scale from now on, for frames that take the graphics card `ms`; called for each frame it timed. `byRate`: `ms` is
   * from the frame rate, which something else may hold down (a phone that saves power): relief that does not show is the last.
   */
  next(now: number, ms: number, byRate = false): number {
    if (now - this.last > GAP) {
      this.lateSince = this.roomSince = this.stuckSince = Number.NaN;
      if (!this.judged) this.wentDown = now;
      this.checkAt = Infinity;
    }
    this.last = now;
    const at = (s: number) =>
      ms * (FIXED + (1 - FIXED) * (s / this.scale) ** 2);
    const best = Math.max(
      this.floor,
      SCALE_STEPS.find((s) => at(s) <= AIM) ?? 0,
    );
    // (the road itself costs more or less from one second to the next: a step that helped shows it at some point)
    const since = now - this.wentDown;
    if (!this.judged && since > 500 && ms <= this.before * 0.97) {
      this.judged = true;
      this.uselessFor = USELESS;
    } else if (!this.judged && since >= JUDGED) {
      this.judged = true;
      this.uselessUntil = now + this.uselessFor;
      this.uselessFor *= 2;
      this.low = ms;
      this.checkAt = now + CHECKED;
      this.lateSince = this.roomSince = Number.NaN;
      this.roomy = false;
      return (this.scale = this.from);
    }
    if (now >= this.checkAt) {
      this.checkAt = Infinity;
      if (ms > this.low * 1.06) {
        this.uselessUntil = -Infinity;
        this.uselessFor = USELESS;
      }
    }
    const late =
      ms > LATE && best < this.scale && this.judged && now >= this.uselessUntil;
    const room = best > this.scale;
    const stuck = ms > LATE && this.judged && !late && this.relief < this.most;
    if (!stuck) this.stuckSince = Number.NaN;
    else if (Number.isNaN(this.stuckSince)) this.stuckSince = now;
    else if (now - this.stuckSince >= RELIEF_WAIT) {
      if (byRate && ms > this.unrelieved * 0.97) this.most = this.relief;
      else this.relief++;
      this.unrelieved = ms;
      this.stuckSince = Number.NaN;
    }
    if (!late) this.lateSince = Number.NaN;
    else if (Number.isNaN(this.lateSince)) this.lateSince = now;
    if (!room) this.roomSince = Number.NaN;
    else if (Number.isNaN(this.roomSince)) this.roomSince = now;
    if (now - this.lateSince >= DOWN_WAIT) {
      if (now - this.wentUp < HELD)
        this.upWait = Math.min(UP_WAIT_MAX, this.upWait * 2);
      this.before = ms;
      this.from = this.scale;
      this.wentDown = now;
      this.judged = false;
      this.roomy = false;
      this.checkAt = Infinity;
    } else if (now - this.roomSince >= this.upWait) {
      this.judged = true;
      this.roomy = true;
      this.wentUp = now;
    } else return this.scale;
    this.lateSince = this.roomSince = Number.NaN;
    return (this.scale = best);
  }
}

/**
 * For a browser that times no graphics (Safari): what `AutoScale.next` is told in place of it, from the smoothed ms between
 * frames, which are to be `wanted` apart. A steady rate says nothing of the room left, so it only ever goes down. A 50 Hz
 * screen (1.2 of a 60 fps frame) is not late.
 */
export function msFromGap(gap: number, wanted: number): number {
  const late = gap / wanted;
  return late > 1.25 ? (late * 1000) / 60 : HOLD;
}
/** Neither late nor room for more pixels. */
const HOLD = (LATE + AIM) / 2;

const KEY = 'rally.auto-scale';

/** The scale and relief Auto last held on a canvas about this large (pixels at full scale); 1 and 0 = none yet. */
export function lastAuto(pixels: number): { scale: number; relief: number } {
  try {
    const { scale, on, relief } = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (SCALE_STEPS.includes(scale) && Math.abs(on / pixels - 1) < 0.1)
      return { scale, relief: relief in RELIEF ? relief : 0 };
  } catch {
    // No storage, or not ours: it finds its scale again.
  }
  return { scale: 1, relief: 0 };
}
export function keepAuto(scale: number, relief: number, pixels: number): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ scale, on: pixels, relief }));
  } catch {
    // No storage.
  }
}
