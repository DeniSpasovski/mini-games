import { afterEach, beforeEach, expect, rs, test } from '@rstest/core';

/** A page's events and reload, without a DOM. */
async function page() {
  const target = new EventTarget();
  const reload = rs.fn();
  rs.stubGlobal('window', target);
  rs.stubGlobal('location', { reload });
  const send = (type: string, persisted: boolean) =>
    target.dispatchEvent(Object.assign(new Event(type), { persisted }));
  const { freeWhenLeft } = await import('../src/shared/gpu/leaving');
  return { reload, send, freeWhenLeft };
}

/** A WebGPU device: `lost` settles once it is given back. */
function gpu() {
  let gone = () => {};
  const lost = new Promise<void>((r) => (gone = r));
  return { lost, destroy: rs.fn(() => gone()) };
}

beforeEach(() => {
  rs.resetModules();
});
afterEach(() => {
  rs.unstubAllGlobals();
});

test('a page kept for Back gives its devices back and starts anew', async () => {
  const { reload, send, freeWhenLeft } = await page();
  const [a, b] = [gpu(), gpu()];
  freeWhenLeft({ backend: { device: a } });
  freeWhenLeft({ backend: { device: b } });
  send('pageshow', false);
  expect(reload).not.toHaveBeenCalled();
  send('pagehide', true);
  expect(a.destroy).toHaveBeenCalledTimes(1);
  expect(b.destroy).toHaveBeenCalledTimes(1);
  await b.lost;
  send('pageshow', true);
  expect(reload).toHaveBeenCalledTimes(1);
});

test('a device given back before (the menu behind a stage) is let go of', async () => {
  const { send, freeWhenLeft } = await page();
  const menu = gpu();
  const stage = gpu();
  freeWhenLeft({ backend: { device: menu } });
  menu.destroy();
  await menu.lost;
  freeWhenLeft({ backend: { device: stage } });
  send('pagehide', true);
  expect(menu.destroy).toHaveBeenCalledTimes(1);
  expect(stage.destroy).toHaveBeenCalledTimes(1);
});

test('a page that goes for good, or draws with WebGL, is left alone', async () => {
  const { reload, send, freeWhenLeft } = await page();
  freeWhenLeft({});
  freeWhenLeft({ backend: {} });
  send('pageshow', true);
  expect(reload).not.toHaveBeenCalled();
  const device = gpu();
  freeWhenLeft({ backend: { device } });
  send('pagehide', false);
  expect(device.destroy).not.toHaveBeenCalled();
});
