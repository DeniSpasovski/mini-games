import { afterEach, expect, rs, test } from '@rstest/core';
import { freeWhenLeft } from '../src/shared/gpu/leaving';

/** A page's events and reload, without a DOM. */
function page() {
  const target = new EventTarget();
  const reload = rs.fn();
  rs.stubGlobal('window', target);
  rs.stubGlobal('location', { reload });
  const send = (type: string, persisted: boolean) =>
    target.dispatchEvent(Object.assign(new Event(type), { persisted }));
  return { reload, send };
}

afterEach(() => {
  rs.unstubAllGlobals();
});

test('a page kept for Back gives its device back and starts anew', () => {
  const { reload, send } = page();
  const device = { destroy: rs.fn() };
  freeWhenLeft({ backend: { device } });
  send('pageshow', false);
  expect(reload).not.toHaveBeenCalled();
  send('pagehide', true);
  expect(device.destroy).toHaveBeenCalledTimes(1);
  send('pageshow', true);
  expect(reload).toHaveBeenCalledTimes(1);
});

test('a page that goes for good, or draws with WebGL, is left alone', () => {
  const { reload, send } = page();
  const device = { destroy: rs.fn() };
  freeWhenLeft({ backend: { device } });
  send('pagehide', false);
  expect(device.destroy).not.toHaveBeenCalled();
  freeWhenLeft({});
  freeWhenLeft({ backend: {} });
  expect(reload).not.toHaveBeenCalled();
});
