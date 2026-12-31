/**
 * Node has no canvas: the sign and plate textures some assets paint draw on a context that does nothing (only their
 * geometry is read here). Imported first by cli.ts.
 */
const ctx: unknown = new Proxy(
  {},
  {
    get: (_, p) =>
      p === 'measureText'
        ? (t: string) => ({ width: t.length * 10 })
        : p === 'createImageData'
          ? (w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4),
            })
          : p === 'getImageData'
            ? (_x: number, _y: number, w: number, h: number) => ({
                data: new Uint8ClampedArray(w * h * 4),
              })
            : () => ctx,
    set: () => true,
  },
);
const element = () => ({
  width: 0,
  height: 0,
  style: {},
  getContext: () => ctx,
  addEventListener: () => {},
  removeEventListener: () => {},
});
const g = globalThis as {
  document?: unknown;
  createImageBitmap?: unknown;
  location?: unknown;
};
// (the quality preset and the test switches are read from the page's address)
g.location ??= new URL('http://localhost/');
g.document ??= {
  createElement: element,
  createElementNS: element,
  fonts: { load: () => Promise.resolve([]) },
};
// (no pictures are decoded here: the promise never settles, and does not keep node running)
g.createImageBitmap ??= () => new Promise(() => {});
export {};
