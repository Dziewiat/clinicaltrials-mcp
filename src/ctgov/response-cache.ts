export interface ResponseCacheOptions {
  ttlMs: number;
  maxEntries: number;
  maxChars: number;
}

interface Pending {
  promise: Promise<string>;
  controller: AbortController;
  waiters: number;
}

/**
 * Least-recently-used cache of response bodies. Identical concurrent loads share one request,
 * which is cancelled only when every caller has given up. Failures are never stored.
 */
export class ResponseCache {
  private readonly entries = new Map<string, { body: string; expiresAt: number }>();
  private readonly pending = new Map<string, Pending>();
  private chars = 0;

  constructor(private readonly options: ResponseCacheOptions) {}

  async get(key: string, signal: AbortSignal, load: (signal: AbortSignal) => Promise<string>): Promise<string> {
    signal.throwIfAborted();
    const hit = this.entries.get(key);
    if (hit) {
      this.delete(key);
      if (hit.expiresAt > Date.now()) {
        this.store(key, hit.body, hit.expiresAt);
        return hit.body;
      }
    }

    const pending = this.pending.get(key) ?? this.start(key, load);
    pending.waiters += 1;
    let onAbort: (() => void) | undefined;
    try {
      return await Promise.race([
        pending.promise,
        new Promise<never>((_, reject) => {
          onAbort = () => {
            reject(signal.reason as Error);
          };
          signal.addEventListener('abort', onAbort, { once: true });
        }),
      ]);
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort);
      pending.waiters -= 1;
      if (pending.waiters === 0) {
        if (this.pending.get(key) === pending) this.pending.delete(key);
        pending.controller.abort();
      }
    }
  }

  private start(key: string, load: (signal: AbortSignal) => Promise<string>): Pending {
    const controller = new AbortController();
    const promise = load(controller.signal).then((body) => {
      this.delete(key);
      this.store(key, body, Date.now() + this.options.ttlMs);
      return body;
    });
    // Every caller may have left by the time this fails; that must not crash the process.
    promise.catch(() => undefined);
    const pending = { promise, controller, waiters: 0 };
    this.pending.set(key, pending);
    return pending;
  }

  private store(key: string, body: string, expiresAt: number): void {
    if (body.length > this.options.maxChars) return;
    this.entries.set(key, { body, expiresAt });
    this.chars += body.length;
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.options.maxEntries && this.chars <= this.options.maxChars) break;
      this.delete(oldest);
    }
  }

  private delete(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    this.chars -= entry.body.length;
  }
}
