import { afterEach, expect, test, vi } from 'vitest';
import { updateApp } from './appUpdate';

function stubSW(reg: object | undefined) {
  const listeners: Record<string, () => void> = {};
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => reg, addEventListener: (ev: string, fn: () => void) => { listeners[ev] = fn; } },
  });
  return listeners;
}
afterEach(() => { delete (navigator as any).serviceWorker; });

test('no newer version: says latest and does not reload', async () => {
  const update = vi.fn(async () => {});
  stubSW({ update, installing: null, waiting: null });
  const reload = vi.fn();
  expect(await updateApp(reload)).toBe('latest');
  expect(update).toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
});

test('newer version found: waits for it to take over, then reloads', async () => {
  const listeners = stubSW({ update: async () => {}, installing: {}, waiting: null });
  const reload = vi.fn();
  const p = updateApp(reload);
  await vi.waitFor(() => expect(listeners.controllerchange).toBeTypeOf('function'));
  expect(reload).not.toHaveBeenCalled();
  listeners.controllerchange();
  expect(await p).toBe('updated');
  expect(reload).toHaveBeenCalledOnce();
});

test('no service worker: a reload is the update', async () => {
  stubSW(undefined);
  const reload = vi.fn();
  expect(await updateApp(reload)).toBe('updated');
  expect(reload).toHaveBeenCalledOnce();
});
