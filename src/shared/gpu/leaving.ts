interface Device {
  destroy(): void;
  readonly lost: Promise<unknown>;
}

/** The devices of the page's renderers; one given back (a renderer disposed of) is forgotten. */
const live = new Set<Device>();
let watching = false;

/**
 * The browser may keep a page one can go Back to, with all its graphics memory (a rally stage: 2-3 GB, so the third one
 * fills the card). A page left that way gives its WebGPU devices back at once, and starts anew when it is shown again.
 */
export function freeWhenLeft(renderer: unknown): void {
  const device = (renderer as { backend?: { device?: Device | null } }).backend
    ?.device;
  if (!device) return;
  live.add(device);
  void device.lost.then(() => live.delete(device));
  if (watching) return;
  watching = true;
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) for (const d of live) d.destroy();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
}
