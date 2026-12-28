// Records real ClinicalTrials.gov responses for the offline tests.
// Run by hand with `npm run fixtures:record`; it needs network access.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import process from 'node:process';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { CtGovSource } from '../dist/ctgov/source.js';
import { createServer } from '../dist/server/create-server.js';

const OUT = new URL('../test/fixtures/ctgov/', import.meta.url);
const signal = AbortSignal.timeout(60_000);
const source = new CtGovSource();
const handler = createMcpHandler(() => createServer(source));
const client = new Client({ name: 'fixture-recorder', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
await client.connect(
  new StreamableHTTPClientTransport(new URL('http://recorder.local/mcp'), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  }),
);
const tool = async (name, args) => {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(`${name}: ${JSON.stringify(result.content)}`);
  return result.structuredContent;
};
const recruitingInPoland = { condition: 'asthma', country: 'Poland', statuses: ['RECRUITING'] };

const scenarios = {
  'search-page-1': () => source.search(recruitingInPoland, { size: 3 }, signal),
  'search-page-2': async (results) =>
    source.search(recruitingInPoland, { size: 3, token: (await results['search-page-1']).nextPageToken }, signal),
  'search-empty': () => source.search({ condition: 'zzzzqqqxx' }, { size: 3 }, signal),
  'study-full': () =>
    source.getStudy('NCT04280705', ['overview', 'arms', 'outcomes', 'eligibility', 'criteria', 'sites'], signal),
  'study-alias': () => source.getStudy('NCT00000109', ['overview'], signal),
  'study-not-found': () => source.getStudy('NCT99999999', ['overview'], signal).catch((error) => error),
  'studies-one-missing': () =>
    source.getStudies(['NCT04280705', 'NCT99999999', 'NCT04368728'], ['overview', 'eligibility', 'countries'], signal),
  'tool-get-trial': () => tool('get_trial', { nct_id: 'NCT04280705' }),
  'tool-get-trial-sites': () => tool('get_trial', { nct_id: 'NCT04280705', include: ['sites'] }),
  'tool-get-eligibility': () => tool('get_eligibility', { nct_id: 'NCT04280705' }),
  'tool-compare-trials': () =>
    tool('compare_trials', { nct_ids: ['NCT04280705', 'NCT00000109', 'NCT99999999', 'NCT04368728'] }),
};

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
const realFetch = globalThis.fetch;
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const results = {};
for (const [name, run] of Object.entries(scenarios)) {
  globalThis.fetch = async (url, init) => {
    const response = await realFetch(url, init);
    const body = await response.text();
    if (EMAIL.test(body)) throw new Error(`${name}: the response contains an email address; pick another study.`);
    const fixture = { url, recordedAt: new Date().toISOString(), status: response.status, body };
    await writeFile(new URL(`${name}.json`, OUT), `${JSON.stringify(fixture, null, 2)}\n`);
    return new Response(body, { status: response.status, headers: response.headers });
  };
  results[name] = await run(results);
  process.stdout.write(`${name}: ${JSON.stringify(results[name]).length} chars\n`);
}
await client.close();
await handler.close();
