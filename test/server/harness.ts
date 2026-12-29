import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { onTestFinished } from 'vitest';
import type { SearchPage, TrialsSource } from '../../src/ctgov/source.js';
import { studySchema, type Study } from '../../src/ctgov/study.js';
import { createServer } from '../../src/server/create-server.js';

/** Connects a real MCP client to the server, in process. */
export async function connect(source: TrialsSource): Promise<Client> {
  const handler = createMcpHandler(() => createServer(source));
  const client = new Client({ name: 'test', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://test.local/mcp'), {
      fetch: (url, init) => handler.fetch(new Request(url, init)),
    }),
  );
  onTestFinished(async () => {
    await client.close();
    await handler.close();
  });
  return client;
}

/** Calls a tool that should succeed, and returns its structured output. */
export async function call<T>(client: Client, name: string, args: Record<string, unknown>): Promise<T> {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(`${name} failed: ${JSON.stringify(result.content)}`);
  return result.structuredContent as T;
}

/** Calls a tool that should fail, and returns the message the model would read. */
export async function callError(client: Client, name: string, args: Record<string, unknown>): Promise<string> {
  const result = await client.callTool({ name, arguments: args });
  if (!result.isError) throw new Error(`${name} unexpectedly succeeded`);
  return result.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
}

/** A source with fixed answers, for data that would be hard to find in the real registry. */
export function stubSource(studies: Study[], page: Partial<SearchPage> = {}): TrialsSource {
  const [first] = studies;
  return {
    search: () => Promise.resolve({ totalCount: studies.length, studies, ...page }),
    getStudy: () => (first ? Promise.resolve(first) : Promise.reject(new Error('no study'))),
    getStudies: () => Promise.resolve(studies),
  };
}

export function makeStudy(sections: Record<string, unknown> = {}): Study {
  return studySchema.parse({
    protocolSection: { identificationModule: { nctId: 'NCT99999001' }, ...sections },
  });
}
