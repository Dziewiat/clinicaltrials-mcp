// Loaded into the server process with `node --import`. Answers its requests from the recorded
// fixtures, so the real program runs with no network.
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../fixtures/ctgov/', import.meta.url);
const fixtures = new Map(
  readdirSync(dir)
    .map((file) => JSON.parse(readFileSync(new URL(file, dir), 'utf8')))
    .map((fixture) => [fixture.url, fixture]),
);

globalThis.fetch = (url, init) => {
  if (url.includes('query.cond=hang')) {
    console.error('upstream request started');
    return new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => {
        console.error('upstream request cancelled');
        reject(init.signal.reason);
      });
    });
  }
  const fixture = fixtures.get(url);
  if (!fixture) return Promise.reject(new Error(`No fixture for ${url}`));
  return Promise.resolve(new Response(fixture.body, { status: fixture.status }));
};
