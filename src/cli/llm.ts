/** What the tool loop needs from a language model. Nothing here is specific to one provider. */

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: { type: 'object'; [key: string]: unknown };
}

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface ToolResult {
  callId: string;
  text: string;
  isError: boolean;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export interface LlmReply {
  text: string;
  toolCalls: ToolCall[];
  /** Why the model stopped. Only `tool_calls` means that the calls are complete and may be run. */
  stop: 'done' | 'tool_calls' | 'truncated' | 'refused';
  usage: Usage;
  /**
   * The reply in the provider's own format, which the provider gets back unchanged on the next
   * step. It can hold parts the loop does not know about, such as the model's reasoning.
   */
  raw: unknown;
}

export type LlmMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant'; reply: LlmReply }
  | { role: 'tools'; results: ToolResult[] };

export interface LlmRequest {
  system: string;
  tools: ToolDefinition[];
  messages: LlmMessage[];
  signal?: AbortSignal | undefined;
}

export interface LlmProvider {
  /** Makes one model call. Passes text to `onText` as it arrives, then returns the whole reply. */
  stream(request: LlmRequest, onText: (text: string) => void): Promise<LlmReply>;
}
