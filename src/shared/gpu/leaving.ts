/**
 * The browser may keep a page one can go Back to, with all its graphics memory (a rally stage: 2-3 GB, so the third one
 * fills the card). A page left that way gives its WebGPU device back at once, and starts anew when it is shown again.
 */
export function freeWhenLeft(renderer: unknown): void {
  const { backend } = renderer as {
    backend?: { device?: { destroy(): void } | null };
  };
  if (!backend?.device) return;
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) backend.device?.destroy();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
}
