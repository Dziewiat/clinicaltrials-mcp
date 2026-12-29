import type { Readable } from 'node:stream';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { describe, expect, it, onTestFinished } from 'vitest';
import { Output, PROGRAM, startHttp } from './program.js';

type Era = 'legacy' | 'modern';

/** Connects a real client to the real program. `legacy` clients speak the 2025 protocol. */
async function connect(transportName: 'stdio' | 'http', era: Era) {
  const client = new Client(
    { name: 'test', version: '1.0.0' },
    { versionNegotiation: { mode: era === 'legacy' ? 'legacy' : { pin: '2026-07-28' } } },
  );
  let stderr: Output;
  if (transportName === 'stdio') {
    const transport = new StdioClientTransport({ command: process.execPath, args: PROGRAM, stderr: 'pipe' });
    stderr = new Output(transport.stderr as Readable);
    await client.connect(transport);
  } else {
    const server = await startHttp();
    stderr = server.stderr;
    await client.connect(new StreamableHTTPClientTransport(new URL(server.url)));
  }
  onTestFinished(() => client.close());
  expect(client.getProtocolEra()).toBe(era);
  return { client, stderr };
}

describe.each([
  ['stdio', 'legacy'],
  ['stdio', 'modern'],
  ['http', 'legacy'],
  ['http', 'modern'],
] as const)('%s, %s protocol', (transportName, era) => {
  it('lists the tools, calls one, and reports bad arguments', async () => {
    const { client } = await connect(transportName, era);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(4);

    const good = await client.callTool({ name: 'get_trial', arguments: { nct_id: 'NCT04280705' } });
    expect(good.isError).toBeFalsy();
    expect(good.structuredContent).toMatchObject({ nct_id: 'NCT04280705', status: 'COMPLETED' });
    // Clients that ignore structured content must get the same data as text.
    expect(good.content).toEqual([{ type: 'text', text: JSON.stringify(good.structuredContent) }]);

    const bad = await client.callTool({ name: 'get_trial', arguments: { nct_id: 'banana' } });
    expect(bad).toMatchObject({ isError: true });
  });

  // Older HTTP clients cancel with a separate message. Without sessions, the server cannot link it
  // to the running request, which then ends at the 20-second limit instead.
  it.skipIf(transportName === 'http' && era === 'legacy')('cancels the registry request with the call', async () => {
    const { client, stderr } = await connect(transportName, era);
    const controller = new AbortController();
    const call = client.callTool(
      { name: 'search_trials', arguments: { condition: 'hang' } },
      { signal: controller.signal },
    );
    const rejected = expect(call).rejects.toThrow();
    await stderr.waitFor(/upstream request started/);
    controller.abort();
    await rejected;
    await stderr.waitFor(/upstream request cancelled/);
  });
});
