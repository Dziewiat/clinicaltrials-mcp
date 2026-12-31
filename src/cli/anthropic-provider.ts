import Anthropic from '@anthropic-ai/sdk';
import type { LlmMessage, LlmProvider, LlmReply, LlmRequest } from './llm.js';

const MAX_OUTPUT_TOKENS = 16_000; // per step, and shared with the model's reasoning

export class AnthropicProvider implements LlmProvider {
  private readonly client: Anthropic;

  constructor(
    private readonly model: string,
    apiKey: string,
  ) {
    this.client = new Anthropic({ apiKey }); // retries rate limits and server errors twice by itself
  }

  async stream(request: LlmRequest, onText: (text: string) => void): Promise<LlmReply> {
    const stream = this.client.messages.stream(
      {
        model: this.model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: request.system,
        tools: request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          input_schema: tool.inputSchema,
        })),
        messages: request.messages.map(toAnthropic),
        // Each step repeats the whole conversation so far. Caching makes the repeated part cheaper.
        cache_control: { type: 'ephemeral' },
      },
      { signal: request.signal },
    );
    stream.on('text', onText);
    return fromAnthropic(await stream.finalMessage());
  }
}

function toAnthropic(message: LlmMessage): Anthropic.MessageParam {
  switch (message.role) {
    case 'user':
      return { role: 'user', content: message.text };
    case 'assistant':
      return { role: 'assistant', content: message.reply.raw as Anthropic.ContentBlockParam[] };
    case 'tools':
      return {
        role: 'user',
        content: message.results.map((result) => ({
          type: 'tool_result',
          tool_use_id: result.callId,
          content: result.text,
          is_error: result.isError,
        })),
      };
  }
}

function fromAnthropic(message: Anthropic.Message): LlmReply {
  const { usage } = message;
  return {
    text: message.content.map((block) => (block.type === 'text' ? block.text : '')).join(''),
    toolCalls: message.content
      .filter((block) => block.type === 'tool_use')
      .map(({ id, name, input }) => ({ id, name, input: input as Record<string, unknown> })),
    stop: stopReason(message.stop_reason),
    usage: {
      // The API counts cached tokens separately from `input_tokens`.
      inputTokens:
        usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
      outputTokens: usage.output_tokens,
    },
    raw: message.content,
  };
}

function stopReason(reason: Anthropic.StopReason | null): LlmReply['stop'] {
  switch (reason) {
    case 'end_turn':
      return 'done';
    case 'tool_use':
      return 'tool_calls';
    case 'refusal':
      return 'refused';
    case 'max_tokens':
    case 'model_context_window_exceeded':
      return 'truncated';
    default:
      // The rest belong to features we do not use. Failing beats calling half an answer complete.
      throw new Error(`Unexpected stop reason from the model: ${String(reason)}`);
  }
}
