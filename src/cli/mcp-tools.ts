import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import type { Tools } from './loop.js';

export interface McpTools extends Tools {
  /** The server's own advice on using its tools, for the system prompt. */
  instructions: string;
  close(): Promise<void>;
}

/** The compiled server program of this project. */
export const OWN_SERVER = fileURLToPath(new URL('../main.js', import.meta.url));

/** Connects to a running MCP server at a URL, or starts a Node program (path and arguments) that serves over stdio. */
export async function connectTools(server: URL | string[]): Promise<McpTools> {
  const client = new Client({ name: 'clinicaltrials-cli', version: '0.0.0' }, { versionNegotiation: { mode: 'auto' } });
  // The SDK passes only basic variables such as PATH to the server, so it never sees the API key.
  const transport =
    server instanceof URL
      ? new StreamableHTTPClientTransport(server)
      : new StdioClientTransport({ command: process.execPath, args: server });
  await client.connect(transport);
  const { tools } = await client.listTools();

  return {
    instructions: client.getInstructions() ?? '',
    definitions: tools.map(({ name, description = '', inputSchema }) => ({ name, description, inputSchema })),
    async call({ name, input }, signal) {
      const result = await client.callTool({ name, arguments: input }, signal ? { signal } : {});
      const text = result.content.map((block) => (block.type === 'text' ? block.text : `[${block.type}]`)).join('\n');
      return { text, isError: result.isError ?? false };
    },
    close: () => client.close(),
  };
}
