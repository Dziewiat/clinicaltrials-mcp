import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResponseCache } from '../../src/ctgov/response-cache.js';

const signal = new AbortController().signal;
const options = { ttlMs: 1000, maxEntries: 2, maxChars: 100 };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('reuses a response until it expires', async () => {
  const cache = new ResponseCache(options);
  const load = vi.fn(() => Promise.resolve('body'));
  await cache.get('a', signal, load);
  vi.advanceTimersByTime(999);
  await cache.get('a', signal, load);
  expect(load).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  await cache.get('a', signal, load);
  expect(load).toHaveBeenCalledTimes(2);
});

it('drops the least recently used entry first', async () => {
  const cache = new ResponseCache(options);
  const load = vi.fn((key: string) => Promise.resolve(key));
  const get = (key: string) => cache.get(key, signal, () => load(key));
  for (const key of ['a', 'b', 'a', 'c', 'a', 'b']) await get(key);
  expect(load.mock.calls.flat()).toEqual(['a', 'b', 'c', 'b']);
});

it('stays within its size limit and skips bodies that can never fit', async () => {
  const cache = new ResponseCache(options);
  const load = vi.fn((size: number) => Promise.resolve('x'.repeat(size)));
  const get = (key: string, size: number) => cache.get(key, signal, () => load(size));
  await get('a', 60);
  await get('b', 60);
  await get('a', 60);
  expect(load).toHaveBeenCalledTimes(3);
  await get('huge', 101);
  await get('huge', 101);
  expect(load).toHaveBeenCalledTimes(5);
});

it('shares one request between identical concurrent calls', async () => {
  const cache = new ResponseCache(options);
  const load = vi.fn(() => Promise.resolve('body'));
  await expect(Promise.all([cache.get('a', signal, load), cache.get('a', signal, load)])).resolves.toEqual([
    'body',
    'body',
  ]);
  expect(load).toHaveBeenCalledTimes(1);
});

it('does not remember failures', async () => {
  const cache = new ResponseCache(options);
  await expect(cache.get('a', signal, () => Promise.reject(new Error('down')))).rejects.toThrow('down');
  await expect(cache.get('a', signal, () => Promise.resolve('up'))).resolves.toBe('up');
});

it('cancels a shared request only when every caller has left', async () => {
  const cache = new ResponseCache(options);
  const [first, second] = [new AbortController(), new AbortController()];
  let shared: AbortSignal | undefined;
  const load = (loadSignal: AbortSignal) => {
    shared = loadSignal;
    return new Promise<string>(() => undefined);
  };
  const calls = [cache.get('a', first.signal, load), cache.get('a', second.signal, load)];
  first.abort(new Error('first left'));
  await expect(calls[0]).rejects.toThrow('first left');
  expect(shared?.aborted).toBe(false);
  second.abort(new Error('second left'));
  await expect(calls[1]).rejects.toThrow('second left');
  expect(shared?.aborted).toBe(true);
});
