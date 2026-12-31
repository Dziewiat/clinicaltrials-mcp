import { fileURLToPath } from 'node:url';
import { fakeAnthropic, type FakeReply } from '../cli/fake-anthropic.js';
import { startNode } from './program.js';

export const CLI = fileURLToPath(new URL('../../dist-test/cli/main.js', import.meta.url));

/** Runs the real CLI program against a stand-in for the Anthropic API. */
export async function chat(replies: Parameters<typeof fakeAnthropic>[0], ...args: string[]) {
  const api = await fakeAnthropic(replies);
  const env = { PATH: process.env.PATH, ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: api.url };
  const { exit, stdout, stderr } = startNode([CLI, ...args], env);
  return { code: await exit, stdout: stdout.text, stderr: stderr.text, requests: api.requests };
}

export function toolUse(name: string, input: unknown): FakeReply {
  return {
    content: [
      { type: 'thinking', thinking: '', signature: 'signed' },
      { type: 'tool_use', id: 'toolu_1', name, input },
    ],
    stop_reason: 'tool_use',
  };
}

export const answer: FakeReply = { content: [{ type: 'text', text: 'It is complete.' }], stop_reason: 'end_turn' };
