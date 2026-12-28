import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getText } from '../../src/ctgov/http.js';
import { RateLimiter } from '../../src/ctgov/rate-limiter.js';

const URL_UNDER_TEST = 'https://clinicaltrials.gov/api/v2/studies';
const options = { attemptTimeoutMs: 8_000, totalTimeoutMs: 20_000, maxRetries: 2, baseBackoffMs: 500 };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Replies in order; the last reply repeats. `hang` never answers, but obeys the abort signal. */
function stubReplies(...replies: (Response | Error | 'hang')[]) {
  const mock = vi.fn((_url: string, init: RequestInit) => {
    const reply = replies.length > 1 ? replies.shift() : replies[0];
    if (reply === 'hang') {
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason as Error);
        });
      });
    }
    return reply instanceof Response ? Promise.resolve(reply.clone()) : Promise.reject(reply as Error);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** Runs the call to the end with fake time, and reports how long it took. */
async function run(signal = new AbortController().signal) {
  const start = Date.now();
  const limiter = new RateLimiter({ requestsPerMinute: 6000, burst: 100 });
  const settled = getText(URL_UNDER_TEST, limiter, options, signal).then(
    (body) => ({ body, error: undefined, ms: Date.now() - start }),
    (error: unknown) => ({ body: undefined, error, ms: Date.now() - start }),
  );
  await vi.runAllTimersAsync();
  return settled;
}

describe('getText', () => {
  it('returns the body and refuses redirects', async () => {
    const mock = stubReplies(new Response('ok'));
    expect((await run()).body).toBe('ok');
    expect(mock.mock.calls[0]?.[1]).toMatchObject({ redirect: 'error' });
  });

  it.each([429, 502, 503, 504])('retries HTTP %i', async (status) => {
    const mock = stubReplies(new Response('', { status }), new Response('ok'));
    expect((await run()).body).toBe('ok');
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('retries network errors, then gives up with advice for the model', async () => {
    const mock = stubReplies(new TypeError('fetch failed'));
    expect((await run()).error).toMatchObject({
      code: 'unavailable',
      message: expect.stringMatching(/network error, attempts: 3.*do not answer from memory/) as string,
    });
    expect(mock).toHaveBeenCalledTimes(3);
  });

  it('does not retry a rejected request, and passes on the reason', async () => {
    const mock = stubReplies(new Response('Incorrect pageToken format', { status: 400 }));
    expect((await run()).error).toMatchObject({
      code: 'invalid_request',
      message: expect.stringContaining('Incorrect pageToken format') as string,
    });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it.each([403, 404, 500])('does not retry HTTP %i', async (status) => {
    const mock = stubReplies(new Response('', { status }));
    expect((await run()).error).toMatchObject({ code: 'unavailable' });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('waits as long as Retry-After asks', async () => {
    stubReplies(new Response('', { status: 429, headers: { 'retry-after': '5' } }), new Response('ok'));
    const result = await run();
    expect(result.body).toBe('ok');
    expect(result.ms).toBeGreaterThanOrEqual(5000);
  });

  it('gives up at once when Retry-After is past the time limit', async () => {
    const mock = stubReplies(new Response('', { status: 429, headers: { 'retry-after': '60' } }));
    const result = await run();
    expect(result.error).toMatchObject({ code: 'unavailable' });
    expect(result.ms).toBe(0);
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('never runs longer than the total time limit', async () => {
    stubReplies('hang');
    const result = await run();
    expect(result.error).toMatchObject({
      code: 'unavailable',
      message: expect.stringContaining('timed out') as string,
    });
    expect(result.ms).toBeLessThanOrEqual(20_000);
  });

  it('stops without retrying when the caller cancels', async () => {
    const mock = stubReplies('hang');
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort(new Error('cancelled'));
    }, 100);
    expect((await run(controller.signal)).error).toMatchObject({ message: 'cancelled' });
    expect(mock).toHaveBeenCalledTimes(1);
  });
});
