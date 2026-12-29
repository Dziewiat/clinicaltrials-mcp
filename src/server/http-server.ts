import { createServer as createNodeServer, type Server } from 'node:http';
import { localhostHostValidation, localhostOriginValidation, toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { TrialsSource } from '../ctgov/source.js';
import { createServer } from './create-server.js';

export const MCP_PATH = '/mcp';
const MAX_BODY_BYTES = 64 * 1024; // Real calls are far below 1 KB of arguments.

/**
 * Serves MCP over Streamable HTTP. There is no authentication, so listen on 127.0.0.1 only. The
 * Host and Origin checks stop a website open in the user's browser from calling the server.
 */
export function createHttpServer(source: TrialsSource): Server {
  const handler = createMcpHandler(() => createServer(source), { maxRequestBodySize: MAX_BODY_BYTES });
  const handle = toNodeHandler(handler);
  const hostAllowed = localhostHostValidation();
  const originAllowed = localhostOriginValidation();

  const server = createNodeServer((req, res) => {
    if (!hostAllowed(req, res) || !originAllowed(req, res)) return;
    if (req.url?.split('?')[0] !== MCP_PATH) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end(`Not found. The MCP endpoint is ${MCP_PATH}.\n`);
      return;
    }
    // The cast only bridges the SDK's typings, which do not allow for exactOptionalPropertyTypes.
    void handle(req as Parameters<typeof handle>[0], res);
  });
  server.on('close', () => void handler.close());
  return server;
}
