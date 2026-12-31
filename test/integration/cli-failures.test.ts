import { describe, expect, it } from 'vitest';
import { answer, chat, toolUse } from './chat.js';

describe('CLI', () => {
  it.each([
    ['the step limit', toolUse('get_trial', { nct_id: 'banana' }), 'no complete answer'],
    ['a cut-off reply', { ...answer, stop_reason: 'max_tokens' }, 'incomplete'],
    ['a refusal', { content: [], stop_reason: 'refusal' }, 'declined'],
    ['an unknown stop reason', { ...answer, stop_reason: 'something_new' }, 'something_new'],
    ['a rejected key', { status: 401 }, 'rejected ANTHROPIC_API_KEY'],
  ])('fails clearly on %s', async (_, reply, message) => {
    const { code, stderr } = await chat([reply], 'Is it done?', '--max-steps', '1');
    expect(stderr).toContain(message);
    expect(stderr).not.toContain('test-key');
    expect(code).toBe(1);
  });
});
