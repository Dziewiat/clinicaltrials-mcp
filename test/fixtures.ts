import { readdirSync, readFileSync } from 'node:fs';
import { vi } from 'vitest';

interface Fixture {
  url: string;
  status: number;
  body: string;
}

const DIR = new URL('./fixtures/ctgov/', import.meta.url);

/** Answers `fetch` from the recorded responses and fails on any other URL. */
export function stubFetchWithFixtures() {
  const byUrl = new Map(
    readdirSync(DIR)
      .map((file) => JSON.parse(readFileSync(new URL(file, DIR), 'utf8')) as Fixture)
      .map((fixture) => [fixture.url, fixture]),
  );
  const fetchMock = vi.fn((url: string) => {
    const fixture = byUrl.get(url);
    if (!fixture) return Promise.reject(new Error(`No fixture for ${url}. Run \`npm run fixtures:record\`.`));
    return Promise.resolve(new Response(fixture.body, { status: fixture.status }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
