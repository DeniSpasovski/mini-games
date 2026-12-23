/**
 * The clock of all that moves by itself: wind, clouds, flags, water, cable cars, the trees' fades. It runs with real
 * time, but a video export, which draws its frames slower or faster than they play, turns it a frame at a time: by real
 * time a 4K video showed the wind several times too fast.
 */
let behind = 0;
let turned: number | null = null;

/** The world's time (ms). */
export const worldNow = (): number => turned ?? performance.now() - behind;

/** From here the clock stands still but for `stepWorldClock`, until `runWorldClock`. */
export function holdWorldClock(): void {
  turned = worldNow();
}

/** Turns a held clock on by `s` seconds. */
export function stepWorldClock(s: number): void {
  if (turned !== null) turned += s * 1000;
}

/** With real time again, from where it stands (nothing jumps). */
export function runWorldClock(): void {
  if (turned === null) return;
  behind = performance.now() - turned;
  turned = null;
}
