import type { LlmProvider, LlmReply, LlmRequest, ToolCall } from '../../src/cli/llm.js';

/** A stand-in for a model: gives prepared replies in order and records what it was sent. */
export class ScriptedProvider implements LlmProvider {
  readonly requests: LlmRequest[] = [];

  constructor(private readonly replies: LlmReply[]) {}

  stream(request: LlmRequest, onText: (text: string) => void): Promise<LlmReply> {
    const reply = this.replies[this.requests.length];
    this.requests.push({ ...request, messages: [...request.messages] });
    if (!reply) return Promise.reject(new Error('The script has no more replies'));
    if (reply.text) onText(reply.text);
    return Promise.resolve(reply);
  }
}

export function says(text: string, stop: LlmReply['stop'] = 'done'): LlmReply {
  return { text, toolCalls: [], stop, usage: { inputTokens: 100, outputTokens: 10 }, raw: text };
}

export function calls(...toolCalls: ToolCall[]): LlmReply {
  return { ...says('', 'tool_calls'), toolCalls };
}
