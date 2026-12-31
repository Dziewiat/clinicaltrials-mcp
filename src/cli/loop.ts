import type { LlmMessage, LlmProvider, ToolCall, ToolDefinition, ToolResult, Usage } from './llm.js';

export interface Tools {
  definitions: ToolDefinition[];
  /** Runs one call. May throw, for example when the tool does not exist. */
  call(call: ToolCall, signal?: AbortSignal): Promise<Omit<ToolResult, 'callId'>>;
}

export type LoopEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; call: ToolCall }
  | { type: 'tool_result'; call: ToolCall; result: ToolResult };

export interface LoopOptions {
  provider: LlmProvider;
  tools: Tools;
  system: string;
  question: string;
  /** The most model calls to make. This bounds both time and cost. */
  maxSteps: number;
  onEvent?: (event: LoopEvent) => void;
  signal?: AbortSignal;
}

export interface LoopResult {
  /** Only `answered` means that the model finished. */
  outcome: 'answered' | 'step_limit' | 'truncated' | 'refused';
  /** Text from the last step. */
  answer: string;
  steps: number;
  usage: Usage;
  /** The whole conversation, including every tool call and result. */
  messages: LlmMessage[];
}

/** Lets a model answer a question with tools: call the model, run the tools it asks for, repeat. */
export async function runToolLoop(options: LoopOptions): Promise<LoopResult> {
  const { provider, tools, system, maxSteps, signal, onEvent = () => undefined } = options;
  const messages: LlmMessage[] = [{ role: 'user', text: options.question }];
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };

  for (let step = 1; ; step++) {
    signal?.throwIfAborted();
    const reply = await provider.stream({ system, tools: tools.definitions, messages, signal }, (text) => {
      onEvent({ type: 'text', text });
    });
    messages.push({ role: 'assistant', reply });
    usage.inputTokens += reply.usage.inputTokens;
    usage.outputTokens += reply.usage.outputTokens;

    const finish = (outcome: LoopResult['outcome']): LoopResult => {
      return { outcome, answer: reply.text, steps: step, usage, messages };
    };
    if (reply.stop === 'done') return finish('answered');
    if (reply.stop !== 'tool_calls') return finish(reply.stop);
    // Results of further calls could never be read, so do not run them.
    if (step >= maxSteps) return finish('step_limit');

    // The model asked for these together, so they do not depend on each other.
    const results = await Promise.all(reply.toolCalls.map((call) => runTool(tools, call, onEvent, signal)));
    messages.push({ role: 'tools', results });
  }
}

/** Runs one call. A failure becomes a result the model can read and react to, not a crash. */
async function runTool(
  tools: Tools,
  call: ToolCall,
  onEvent: (event: LoopEvent) => void,
  signal?: AbortSignal,
): Promise<ToolResult> {
  onEvent({ type: 'tool_call', call });
  let result: ToolResult;
  try {
    result = { callId: call.id, ...(await tools.call(call, signal)) };
  } catch (error) {
    signal?.throwIfAborted(); // the user stopped the program, which the model need not hear about
    result = { callId: call.id, text: error instanceof Error ? error.message : String(error), isError: true };
  }
  onEvent({ type: 'tool_result', call, result });
  return result;
}
