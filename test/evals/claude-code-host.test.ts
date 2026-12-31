import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseClaudeCode } from '../../src/evals/claude-code-host.js';

const recorded = readFileSync(new URL('../fixtures/claude-code.jsonl', import.meta.url), 'utf8');
const usage = { input_tokens: 1, output_tokens: 1 };
const ended = (fields: object) => JSON.stringify({ type: 'result', is_error: false, usage, ...fields });

describe('parseClaudeCode', () => {
  it('reads the answer, tool calls and usage from a real run', () => {
    const { outcome, answer, calls, usage } = parseClaudeCode(recorded);
    expect(outcome).toBe('answered');
    expect(answer).toContain('NCT07547813');
    expect(calls.map(({ tool }) => tool)).toEqual(['search_trials', 'get_trial', 'get_trial']);
    expect(calls[0]).toMatchObject({ args: { country: 'Poland' }, isError: false });
    expect(JSON.parse(calls[0]?.result ?? '')).toMatchObject({ total_count: 2 });
    expect(usage).toEqual({ inputTokens: 15044, outputTokens: 1049 });
  });

  it.each([
    [{ subtype: 'error_max_turns', is_error: true, stop_reason: 'tool_use' }, 'step_limit'],
    [{ subtype: 'success', stop_reason: 'refusal' }, 'refused'],
    [{ subtype: 'success', stop_reason: 'max_tokens' }, 'truncated'],
  ])('reports %j as %s', (fields, outcome) => {
    expect(parseClaudeCode(ended(fields)).outcome).toBe(outcome);
  });

  it('does not treat a usage limit or a missing server as an answer', () => {
    const limit = ended({ subtype: 'success', is_error: true, result: 'Usage limit reached' });
    expect(() => parseClaudeCode(limit)).toThrow('Usage limit reached');
    expect(() => parseClaudeCode(recorded.replace('"connected"', '"failed"'))).toThrow('did not connect');
    expect(() => parseClaudeCode('')).toThrow('without a result');
  });
});
