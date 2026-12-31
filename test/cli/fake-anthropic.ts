import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type Anthropic from '@anthropic-ai/sdk';
import { onTestFinished } from 'vitest';

type Block =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string; signature: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown };

export interface FakeReply {
  content: Block[];
  stop_reason: string;
}

/**
 * A local stand-in for the Anthropic API that streams prepared replies. Its events follow the
 * API's documentation; they are not a recording.
 */
export async function fakeAnthropic(replies: (FakeReply | { status: number })[]) {
  const requests: Anthropic.MessageCreateParams[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      const reply = replies[requests.length];
      requests.push(JSON.parse(body) as Anthropic.MessageCreateParams);
      if (!reply || 'status' in reply) {
        res.writeHead(reply?.status ?? 400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ type: 'error', error: { type: 'fake_error', message: 'fake error' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const event of events(reply)) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  return { url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, requests };
}

function* events({ content, stop_reason }: FakeReply): Generator<{ type: string; [key: string]: unknown }> {
  const usage = { input_tokens: 5, cache_creation_input_tokens: 20, cache_read_input_tokens: 100, output_tokens: 1 };
  const message = { id: 'msg_fake', type: 'message', role: 'assistant', model: 'fake', stop_reason: null };
  yield { type: 'message_start', message: { ...message, stop_sequence: null, content: [], usage } };
  for (const [index, block] of content.entries()) {
    const [start, ...deltas] = parts(block);
    yield { type: 'content_block_start', index, content_block: start };
    for (const delta of deltas) yield { type: 'content_block_delta', index, delta };
    yield { type: 'content_block_stop', index };
  }
  yield { type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 10 } };
  yield { type: 'message_stop' };
}

/** Splits a block into its empty start and the pieces that fill it. */
function parts(block: Block): object[] {
  switch (block.type) {
    case 'text': {
      const middle = Math.ceil(block.text.length / 2);
      const pieces = [block.text.slice(0, middle), block.text.slice(middle)];
      return [{ ...block, text: '' }, ...pieces.map((text) => ({ type: 'text_delta', text }))];
    }
    case 'thinking':
      return [
        { ...block, thinking: '', signature: '' },
        { type: 'thinking_delta', thinking: block.thinking },
        { type: 'signature_delta', signature: block.signature },
      ];
    case 'tool_use': {
      const json = JSON.stringify(block.input);
      const pieces = [json.slice(0, 5), json.slice(5)];
      return [{ ...block, input: {} }, ...pieces.map((partial_json) => ({ type: 'input_json_delta', partial_json }))];
    }
  }
}
