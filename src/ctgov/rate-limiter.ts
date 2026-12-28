import { TrialsError } from './errors.js';
import { sleep } from './sleep.js';

export interface RateLimiterOptions {
  requestsPerMinute: number;
  burst: number;
}

/**
 * Token bucket. Callers reserve a token up front, so the balance can go negative and waiting
 * callers are served in order.
 */
export class RateLimiter {
  private tokens: number;
  private updatedAt = Date.now();

  constructor(private readonly options: RateLimiterOptions) {
    this.tokens = options.burst;
  }

  /** Waits for a slot. Fails at once if the wait would be longer than `maxWaitMs`. */
  async acquire(maxWaitMs: number, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    const perMs = this.options.requestsPerMinute / 60_000;
    const now = Date.now();
    this.tokens = Math.min(this.options.burst, this.tokens + (now - this.updatedAt) * perMs);
    this.updatedAt = now;

    const waitMs = Math.ceil(Math.max(0, 1 - this.tokens) / perMs);
    if (waitMs > maxWaitMs) {
      throw new TrialsError(
        'busy',
        `Too many requests to ClinicalTrials.gov right now. Wait about ${String(Math.ceil(waitMs / 1000))} seconds before calling again.`,
      );
    }
    this.tokens -= 1;
    if (waitMs > 0) await sleep(waitMs, signal);
  }
}
