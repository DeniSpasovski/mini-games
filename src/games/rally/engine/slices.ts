/**
 * One-off work that falls in the middle of a stage (a livery painted, a model unpacked when its place comes near), a few
 * ms a frame: done at once it is one long frame. All callers share the one budget, first come first served.
 */
export const sliceBudget = {
  /** This work's share of a frame (ms). The game lowers it once the stage runs. */
  ms: 12,
};

let last: Promise<unknown> = Promise.resolve();

/** The next frame (or a moment later in a hidden tab, which draws none). */
const nextFrame = (): Promise<void> =>
  new Promise((done) => {
    if (typeof requestAnimationFrame !== 'function') return void done();
    const late = setTimeout(done, 250);
    requestAnimationFrame(() => {
      clearTimeout(late);
      done();
    });
  });

/** Runs `steps` to its end and gives its result; each `yield` is a place to stop until the next frame. */
export function inSlices<T>(steps: Generator<void, T>): Promise<T> {
  const run = async (): Promise<T> => {
    for (;;) {
      await nextFrame();
      const until = performance.now() + sliceBudget.ms;
      do {
        const step = steps.next();
        if (step.done) return step.value;
      } while (performance.now() < until);
    }
  };
  const mine = last.then(run);
  last = mine.catch(() => undefined);
  return mine;
}

/** Runs `steps` to its end now. */
export function atOnce<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
