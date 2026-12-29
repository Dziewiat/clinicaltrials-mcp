#!/usr/bin/env node
import type { AddressInfo } from 'node:net';
import { parseArgs } from 'node:util';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { CtGovSource } from './ctgov/source.js';
import { createServer } from './server/create-server.js';
import { createHttpServer, MCP_PATH } from './server/http-server.js';

const HELP = `clinicaltrials-mcp: search and compare trials from ClinicalTrials.gov over MCP

Usage:
  clinicaltrials-mcp                       serve over stdio (an MCP client starts this for you)
  clinicaltrials-mcp --http [--port 3000]  serve over HTTP on 127.0.0.1
`;

// Only stdout belongs to the protocol, so messages for people go to stderr.
function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

function readOptions() {
  try {
    const { values } = parseArgs({
      options: {
        http: { type: 'boolean', default: false },
        port: { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
    return values;
  } catch (error) {
    return fail(`${(error as Error).message}\n\n${HELP}`);
  }
}

function parsePort(value: string): number {
  const port = Number(value);
  return /^\d+$/.test(value) && port <= 65_535 ? port : fail(`Invalid port: ${value}`);
}

const options = readOptions();
if (options.help) {
  process.stdout.write(HELP);
} else if (options.http) {
  serveHttp(parsePort(options.port ?? '3000'));
} else {
  if (options.port !== undefined) fail('--port only works together with --http.');
  // One source for the whole process, so all requests share its cache and rate limit.
  const source = new CtGovSource();
  serveStdio(() => createServer(source));
}

function serveHttp(port: number): void {
  const server = createHttpServer(new CtGovSource());
  server.on('error', (error: NodeJS.ErrnoException) => {
    fail(error.code === 'EADDRINUSE' ? `Port ${String(port)} is in use. Choose another with --port.` : error.message);
  });
  server.listen(port, '127.0.0.1', () => {
    const address = server.address() as AddressInfo;
    console.error(`Listening on http://127.0.0.1:${String(address.port)}${MCP_PATH}`);
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      server.close();
      server.closeAllConnections();
    });
  }
}
