import { beforeEach, vi } from 'vitest';

// Tests must run offline. Any fetch to a host other than this machine fails loudly.
const realFetch = globalThis.fetch;
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

beforeEach(() => {
  vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!LOCAL_HOSTS.has(url.hostname)) {
      return Promise.reject(new Error(`Network access is blocked in tests: ${url.href}`));
    }
    return realFetch(input, init);
  });
});
