import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RateLimiter } from '../../src/ctgov/rate-limiter.js';

const signal = new AbortController().signal;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('allows the burst at once, then spaces requests out', async () => {
  const limiter = new RateLimiter({ requestsPerMinute: 60, burst: 2 });
  const start = Date.now();
  const servedAt: number[] = [];
  const all = Promise.all(
    [1, 2, 3, 4].map(() => limiter.acquire(10_000, signal).then(() => servedAt.push(Date.now() - start))),
  );
  await vi.runAllTimersAsync();
  await all;
  expect(servedAt).toEqual([0, 0, 1000, 2000]);
});

it('fails at once when the wait would be too long, without using a slot', async () => {
  const limiter = new RateLimiter({ requestsPerMinute: 60, burst: 1 });
  await limiter.acquire(0, signal);
  await expect(limiter.acquire(500, signal)).rejects.toMatchObject({
    code: 'busy',
    message: expect.stringContaining('about 1 seconds') as string,
  });
  vi.advanceTimersByTime(1000);
  await expect(limiter.acquire(0, signal)).resolves.toBeUndefined();
});

it('does not save up more than the burst while idle', async () => {
  const limiter = new RateLimiter({ requestsPerMinute: 60, burst: 1 });
  vi.advanceTimersByTime(60_000);
  await limiter.acquire(0, signal);
  await expect(limiter.acquire(0, signal)).rejects.toMatchObject({ code: 'busy' });
});

it('stops waiting when cancelled', async () => {
  const limiter = new RateLimiter({ requestsPerMinute: 60, burst: 1 });
  await limiter.acquire(0, signal);
  const controller = new AbortController();
  const waiting = limiter.acquire(5000, controller.signal);
  controller.abort(new Error('cancelled'));
  await expect(waiting).rejects.toThrow('cancelled');
});
