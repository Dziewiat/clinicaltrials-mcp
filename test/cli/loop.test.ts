import { describe, expect, it, vi } from 'vitest';
import type { LlmReply, ToolCall } from '../../src/cli/llm.js';
import { runToolLoop, type LoopEvent, type Tools } from '../../src/cli/loop.js';
import { calls, says, ScriptedProvider } from './scripted-provider.js';

const search: ToolCall = { id: 'a', name: 'search_trials', input: { condition: 'asthma' } };
const details: ToolCall = { id: 'b', name: 'get_trial', input: { nct_id: 'NCT04280705' } };

function setup(replies: LlmReply[], call: Tools['call'] = ({ name }) => Promise.resolve({ text: `${name} result`, isError: false })) {
  const provider = new ScriptedProvider(replies);
  const tools = { definitions: [], call: vi.fn(call) };
  const events: LoopEvent[] = [];
  const run = (maxSteps = 8, signal?: AbortSignal) =>
    runToolLoop({
      provider,
      tools,
      system: 'system',
      question: 'question',
      maxSteps,
      onEvent: (event) => events.push(event),
      ...(signal && { signal }),
    });
  return { provider, tools, events, run };
}

describe('runToolLoop', () => {
  it('answers without tools when the model needs none', async () => {
    const { tools, run } = setup([says('Hello')]);
    expect(await run()).toMatchObject({ outcome: 'answered', answer: 'Hello', steps: 1 });
    expect(tools.call).not.toHaveBeenCalled();
  });

  it('runs the requested tools and gives the model the results', async () => {
    const first = calls(search);
    const { provider, events, run } = setup([first, says('Found it')]);
    const result = await run();
    expect(result).toMatchObject({ outcome: 'answered', answer: 'Found it', steps: 2 });
    expect(result.usage).toEqual({ inputTokens: 200, outputTokens: 20 });
    expect(provider.requests[1]?.messages).toEqual([
      { role: 'user', text: 'question' },
      { role: 'assistant', reply: first },
      { role: 'tools', results: [{ callId: 'a', text: 'search_trials result', isError: false }] },
    ]);
    expect(events.map((event) => event.type)).toEqual(['tool_call', 'tool_result', 'text']);
  });

  it('runs calls from one step at the same time and keeps their order', async () => {
    let releaseFirst = () => {};
    const { provider, run } = setup([calls(search, details), says('Done')], async ({ id }) => {
      // The first call can finish only once the second has started.
      if (id === 'a') await new Promise<void>((resolve) => (releaseFirst = resolve));
      else releaseFirst();
      return { text: id, isError: false };
    });
    await run();
    expect(provider.requests[1]?.messages.at(-1)).toMatchObject({ results: [{ callId: 'a' }, { callId: 'b' }] });
  });

  it('reports a failed call to the model and still returns the other results', async () => {
    const { provider, run } = setup([calls(search, details), says('Sorry')], ({ id }) =>
      id === 'a' ? Promise.reject(new Error('Unknown tool')) : Promise.resolve({ text: 'ok', isError: false }),
    );
    expect((await run()).outcome).toBe('answered');
    expect(provider.requests[1]?.messages.at(-1)).toEqual({
      role: 'tools',
      results: [
        { callId: 'a', text: 'Unknown tool', isError: true },
        { callId: 'b', text: 'ok', isError: false },
      ],
    });
  });

  it('stops at the step limit without running tools whose results nobody would read', async () => {
    const { provider, tools, run } = setup([calls(search), calls(search), calls(search)]);
    expect(await run(2)).toMatchObject({ outcome: 'step_limit', steps: 2 });
    expect(provider.requests).toHaveLength(2);
    expect(tools.call).toHaveBeenCalledTimes(1);
  });

  it.each(['truncated', 'refused'] as const)('does not present a %s reply as an answer', async (stop) => {
    // A cut-off reply can contain half a tool call, which must not run.
    const { tools, run } = setup([{ ...calls(search), text: 'Part', stop }]);
    expect(await run()).toMatchObject({ outcome: stop, answer: 'Part' });
    expect(tools.call).not.toHaveBeenCalled();
  });

  it('ends when the user stops it, instead of telling the model about it', async () => {
    const controller = new AbortController();
    const { provider, run } = setup([calls(search), says('never')], () => {
      controller.abort(new Error('Stopped.'));
      return Promise.reject(new Error('call cancelled'));
    });
    await expect(run(8, controller.signal)).rejects.toThrow('Stopped.');
    expect(provider.requests).toHaveLength(1);
  });

  it('passes on a failure of the model call', async () => {
    await expect(setup([]).run()).rejects.toThrow('no more replies');
  });
});
