import { request } from 'node:http';
import { describe, expect, it } from 'vitest';
import { start, startHttp } from './program.js';

/** Sends a raw request, because `fetch` does not allow setting the Host header. */
function send(url: string, headers: Record<string, string>, body = '{}', method = 'POST'): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method,
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

describe('HTTP server', () => {
  const initialize = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
  });

  it('listens on this computer only', async () => {
    expect((await startHttp()).url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  });

  it('refuses requests from websites and from other host names', async () => {
    const { url } = await startHttp();
    expect(await send(url, {}, initialize)).toBe(200);
    expect(await send(url, { origin: 'http://localhost:5173' }, initialize)).toBe(200);
    expect(await send(url, { origin: 'https://evil.example' }, initialize)).toBe(403);
    expect(await send(url, { host: 'evil.example' }, initialize)).toBe(403);
  });

  it('refuses other paths and oversized bodies', async () => {
    const { url } = await startHttp();
    expect(await send(url.replace('/mcp', '/'), {}, initialize)).toBe(404);
    expect(await send(url, {}, 'x'.repeat(70 * 1024))).toBe(413);
  });

  it('exits cleanly when asked to stop', async () => {
    const { child, exit } = await startHttp();
    child.kill('SIGTERM');
    expect(await exit).toBe(0);
  });

  it('explains when the port is taken', async () => {
    const { url } = await startHttp();
    const second = start('--http', '--port', new URL(url).port);
    expect(await second.exit).toBe(2);
    expect(second.stderr.text).toContain('is in use');
  });
});

describe('command line', () => {
  it('exits when the client closes stdin, having written nothing to stdout', async () => {
    const { child, stdout, exit } = start();
    child.stdin.end();
    expect(await exit).toBe(0);
    expect(stdout.text).toBe('');
  });

  it('prints help', async () => {
    const { stdout, exit } = start('--help');
    expect(await exit).toBe(0);
    expect(stdout.text).toContain('Usage:');
  });

  it.each([
    [['--htpp'], "Unknown option '--htpp'"],
    [['--http', '--port', '99999'], 'Invalid port'],
    [['--port', '3000'], 'only works together with --http'],
  ])('rejects %j', async (args, message) => {
    const { stderr, exit } = start(...args);
    expect(await exit).toBe(2);
    expect(stderr.text).toContain(message);
  });
});
