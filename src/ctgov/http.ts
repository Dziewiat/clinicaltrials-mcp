import { TrialsError } from './errors.js';
import type { RateLimiter } from './rate-limiter.js';
import { sleep } from './sleep.js';

export interface HttpOptions {
  attemptTimeoutMs: number;
  totalTimeoutMs: number;
  maxRetries: number;
  baseBackoffMs: number;
}

const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);

type Attempt = { ok: true; body: string } | { ok: false; reason: string; retryAfterMs: number };

/** GETs a URL as text, with a time limit per attempt and overall, and a few retries. */
export async function getText(
  url: string,
  limiter: RateLimiter,
  options: HttpOptions,
  signal: AbortSignal,
): Promise<string> {
  const deadline = Date.now() + options.totalTimeoutMs;

  for (let attempt = 0; ; attempt += 1) {
    await limiter.acquire(deadline - Date.now(), signal);
    const timeoutMs = Math.min(options.attemptTimeoutMs, deadline - Date.now());
    const result = await tryOnce(url, timeoutMs, signal);
    if (result.ok) return result.body;

    // Full jitter: spreads out clients that failed at the same moment.
    const backoffMs = Math.random() * options.baseBackoffMs * 2 ** attempt;
    const waitMs = Math.max(backoffMs, result.retryAfterMs);
    if (attempt >= options.maxRetries || Date.now() + waitMs >= deadline) {
      throw new TrialsError(
        'unavailable',
        `ClinicalTrials.gov could not be reached (${result.reason}, attempts: ${String(attempt + 1)}). ` +
          'Tell the user the registry is unavailable right now; do not answer from memory.',
      );
    }
    await sleep(waitMs, signal);
  }
}

async function tryOnce(url: string, timeoutMs: number, signal: AbortSignal): Promise<Attempt> {
  const timeout = new AbortController();
  const timer = setTimeout(() => {
    timeout.abort();
  }, timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      redirect: 'error', // Never follow a response to another address.
      signal: AbortSignal.any([signal, timeout.signal]),
    });
    const body = await response.text();
    if (response.ok) return { ok: true, body };
    if (RETRYABLE_STATUS.has(response.status)) {
      return {
        ok: false,
        reason: `HTTP ${String(response.status)}`,
        retryAfterMs: parseRetryAfter(response.headers.get('retry-after')),
      };
    }
    throw errorForStatus(response.status, body);
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof TrialsError) throw error;
    return { ok: false, reason: timeout.signal.aborted ? 'timed out' : 'network error', retryAfterMs: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/** The API sends errors as short plain-text messages, not JSON. */
function errorForStatus(status: number, body: string): TrialsError {
  if (status === 400) {
    return new TrialsError(
      'invalid_request',
      `ClinicalTrials.gov rejected the request: ${body.slice(0, 200).trim()}. Change the arguments before retrying.`,
    );
  }
  return new TrialsError(
    'unavailable',
    `ClinicalTrials.gov answered with HTTP ${String(status)}. Retrying now is unlikely to help; tell the user.`,
  );
}

/** `Retry-After` is either a number of seconds or an HTTP date. */
function parseRetryAfter(value: string | null): number {
  if (value === null) return 0;
  const seconds = Number(value);
  const ms = Number.isNaN(seconds) ? Date.parse(value) - Date.now() : seconds * 1000;
  return Number.isNaN(ms) ? 0 : Math.max(0, ms);
}
