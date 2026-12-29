/** A screen's frame this close to its time (ms) is on time: a 60 Hz screen that runs a hair fast skips none. */
const ON_TIME = 2;

/**
 * The Frame rate limit option: which of the screen's frames to draw. Where the screen's rate is no multiple of the limit
 * (60 on 90 Hz) frames are one or two of the screen's apart, `fps` a second on average.
 */
export class FrameLimit {
  /** Frames a second; 0 = every one the screen shows. */
  fps = 0;
  private next = -Infinity;

  /** Whether to draw the screen's frame at `now` (ms). */
  due(now: number): boolean {
    if (!this.fps) return true;
    if (now < this.next - ON_TIME) return false;
    const step = 1000 / this.fps;
    const onTime = Math.abs(now - this.next) <= ON_TIME;
    this.next = (onTime ? now : Math.max(this.next, now - step)) + step;
    return true;
  }
}
