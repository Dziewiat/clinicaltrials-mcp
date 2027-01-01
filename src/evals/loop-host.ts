import type { LlmProvider } from '../cli/llm.js';
import { runToolLoop, type Tools } from '../cli/loop.js';
import type { Host, HostResult } from './transcript.js';

/** Asks questions through this project's own tool loop. */
export class LoopHost implements Host {
  constructor(
    private readonly provider: LlmProvider,
    private readonly tools: Tools,
    private readonly system: string,
    private readonly maxSteps: number,
  ) {}

  async ask(question: string): Promise<HostResult> {
    const calls: HostResult['calls'] = [];
    const { outcome, answer, usage } = await runToolLoop({
      provider: this.provider,
      tools: this.tools,
      system: this.system,
      question,
      maxSteps: this.maxSteps,
      onEvent: (event) => {
        if (event.type !== 'tool_result') return;
        const { call, result } = event;
        calls.push({ tool: call.name, args: call.input, result: result.text, isError: result.isError });
      },
    });
    return { outcome, answer, usage, calls };
  }
}
