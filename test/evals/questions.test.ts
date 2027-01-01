import type { Client } from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';
import { FrozenSource, loadCorpus } from '../../src/evals/frozen-source.js';
import { grade } from '../../src/evals/grade.js';
import { loadQuestions, promptFor, type Question } from '../../src/evals/questions.js';
import type { Transcript } from '../../src/evals/transcript.js';
import { connect } from '../server/harness.js';

const corpus = loadCorpus();
const questions = loadQuestions();

/** Runs the reference tool calls of a question on the real server. */
async function solve(client: Client, { solution }: Question): Promise<Transcript['calls']> {
  const calls: Transcript['calls'] = [];
  for (const { tool, args: written } of solution) {
    const previous = calls.at(-1)?.result ?? '{}';
    const { next_cursor } = JSON.parse(previous) as { next_cursor?: string };
    const args = written.cursor === 'NEXT' ? { ...written, cursor: next_cursor } : written;
    const { content, isError = false } = await client.callTool({ name: tool, arguments: args });
    const result = content.map((block) => (block.type === 'text' ? block.text : '')).join('');
    calls.push({ tool, args, result, isError });
  }
  return calls;
}

describe('eval questions', () => {
  it('has 30 questions with different IDs', () => {
    expect(new Set(questions.map(({ id }) => id)).size).toBe(30);
  });

  it.each(questions.map((question) => [question.id, question] as const))(
    '%s: the expected answer follows from the reference calls, and an empty one fails',
    async (_, question) => {
      const calls = await solve(await connect(new FrozenSource(corpus.studies)), question);
      expect(calls.filter(({ isError }) => isError)).toEqual([]);

      const named = question.expected.match(/NCT\d{8}/g) ?? [];
      const answer = question.trials ? `${question.expected}\nMatches: ${named.join(', ')}` : question.expected;
      const transcript = { question: promptFor(question), outcome: 'answered', calls } as const;
      expect(grade(question, { ...transcript, answer }, corpus.recordedAt).problems).toEqual([]);
      const empty = grade(question, { ...transcript, answer: 'I could look into this.' }, corpus.recordedAt);
      expect(empty.passed.answer).toBe(false);

      // For searches, the reference search must return exactly the expected trials.
      if (question.category === 'search') {
        const found = JSON.parse(calls[0]?.result ?? '') as { trials: { nct_id: string }[] };
        expect(found.trials.map(({ nct_id }) => nct_id).sort()).toEqual(question.trials);
      }
    },
  );
});
