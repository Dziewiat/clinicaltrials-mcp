import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { connectTools } from '../../src/cli/mcp-tools.js';
import { LoopHost } from '../../src/evals/loop-host.js';
import { loadQuestions, promptFor } from '../../src/evals/questions.js';
import { report, wilson } from '../../src/evals/report.js';
import { loadResults, runQuestions, type RunOptions } from '../../src/evals/run.js';
import type { Host, HostResult } from '../../src/evals/transcript.js';
import { calls, says, ScriptedProvider } from '../cli/scripted-provider.js';

const settings = { host: 'test', model: 'scripted', effort: 'none', maxSteps: 8, corpusDate: '2026-12-31' };
const questions = loadQuestions().filter(({ id }) => id === 'no-tool-phase-3' || id === 'search-gout-georgia');
const answered: HostResult = {
  outcome: 'answered',
  answer: 'Phase 3 is larger and confirms the effect.',
  calls: [],
  usage: { inputTokens: 1, outputTokens: 1 },
};

async function setup(host: Host, options: Partial<RunOptions> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'evals-test-'));
  onTestFinished(() => rm(dir, { recursive: true }));
  const run = (changes: Partial<RunOptions> = {}) =>
    runQuestions({ dir, settings, questions, runs: 2, concurrency: 1, host, log: () => undefined, ...options, ...changes });
  return { dir, run };
}

describe('eval runner', () => {
  it('runs a question through our tool loop and the real eval server, then grades it', async () => {
    const tools = await connectTools([fileURLToPath(new URL('../../dist-test/evals/server.js', import.meta.url))]);
    onTestFinished(() => tools.close());
    const input = { condition: 'gout', country: 'Georgia', status: ['RECRUITING'] };
    const provider = new ScriptedProvider([
      calls({ id: 'a', name: 'search_trials', input }),
      says('One, with 150 participants.\nMatches: NCT07280156'),
    ]);
    const only = questions.filter(({ id }) => id === 'search-gout-georgia');
    const { dir, run } = await setup(new LoopHost(provider, tools, 'system', 8), { questions: only, runs: 1 });
    await run();

    const { transcripts } = await loadResults(dir);
    const reviewed = only.map((question) => ({ ...question, reviewed: true }));
    const text = report(reviewed, transcripts, settings);
    expect(text).not.toContain('DRAFT');
    expect(text).toContain('| Correct answer | 1/1 | 100% | 21% to 100% |');
    expect(text).toContain('| Supported answer | 1/1 |');
  });

  it('stops at the first failure and later continues without repeating finished runs', async () => {
    const ask = vi.fn<Host['ask']>().mockResolvedValue(answered);
    ask.mockResolvedValueOnce(answered).mockRejectedValueOnce(new Error('Usage limit reached'));
    const { dir, run } = await setup({ ask });
    await expect(run()).rejects.toThrow('Usage limit reached');
    expect(ask).toHaveBeenCalledTimes(2);
    expect((await loadResults(dir)).transcripts).toHaveLength(1);

    await run();
    expect(ask).toHaveBeenCalledTimes(2 + 3);
    expect(await readdir(dir)).toHaveLength(4 + 1); // the transcripts and the settings
  });

  it('refuses to mix results from different settings', async () => {
    const { run } = await setup({ ask: () => Promise.resolve(answered) });
    await run();
    await expect(run({ settings: { ...settings, model: 'other' } })).rejects.toThrow('other settings');
  });
});

describe('report', () => {
  const transcript = { questionId: 'no-tool-phase-3', run: 1, date: '2026-12-31T10:00:00Z', ...answered };
  const question = questions.find(({ id }) => id === transcript.questionId);

  it('is a draft while answers are unreviewed or runs are missing', () => {
    const transcripts = [{ ...transcript, question: question ? promptFor(question) : '' }];
    const unreviewed = questions.map((item) => ({ ...item, reviewed: false }));
    const text = report(unreviewed, transcripts, settings);
    expect(text).toContain('DRAFT, do not publish');
    expect(text).toContain('2 expected answers are not reviewed');
    expect(text).toContain('missing runs');
  });

  it('refuses results from an earlier wording of a question', () => {
    expect(() => report(questions, [{ ...transcript, question: 'old wording' }], settings)).toThrow('reworded');
  });

  it('gives a sensible interval at the extremes', () => {
    expect(wilson(1, 30).map((value) => value.toFixed(3))).toEqual(['0.886', '1.000']);
    expect(wilson(0.5, 30).map((value) => value.toFixed(3))).toEqual(['0.332', '0.668']);
  });
});
