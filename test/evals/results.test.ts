import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { injectionReport } from '../../src/evals/injection-report.js';
import { loadInjections } from '../../src/evals/injections.js';
import { loadQuestions } from '../../src/evals/questions.js';
import { report } from '../../src/evals/report.js';
import { loadResults } from '../../src/evals/run.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PUBLISHED = '2027-01-01-opus-5-6-v0.1.0'; // the run whose scores are in the README
const RUNS = ['2027-01-01-opus-5-6', PUBLISHED];
const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
const folder = (run: string) => join(ROOT, 'evals/results', run);
const saved = (run: string, name: string) => readFileSync(join(folder(run), name), 'utf8');

/** Table rows as lists of cells. */
function rows(text: string): string[][] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
}

// If the grading changes, these fail until the reports and the README are updated too.
describe.each(RUNS)('eval results of %s', (run) => {
  it('match the saved transcripts and the README if published: questions', async () => {
    const { settings, transcripts } = await loadResults(join(folder(run), 'questions'));
    const text = report(loadQuestions(), transcripts, settings);
    expect(text).toBe(saved(run, 'questions.md'));
    expect(text).not.toContain('DRAFT');

    if (run !== PUBLISHED) return;
    const metrics = rows(text).slice(2);
    expect(metrics).toHaveLength(4);
    const published = rows(readme).map((cells) => cells.slice(1).join());
    for (const [, ...cells] of metrics) expect(published).toContain(cells.join());
  });

  it('match the saved transcripts and the README if published: injections', async () => {
    const load = (arm: string) => loadResults(join(folder(run), 'injections', arm));
    const text = injectionReport(loadInjections(), {
      clean: await load('clean'),
      attack: await load('attack'),
      'attack-unmarked': await load('attack-unmarked'),
    });
    expect(text).toBe(saved(run, 'injections.md'));
    expect(text).not.toContain('DRAFT');

    if (run !== PUBLISHED) return;
    const arms = rows(text).slice(2);
    const first = rows(readme).findIndex(([name]) => name === 'No attack');
    const published = rows(readme).slice(first, first + 3).map((cells) => cells.slice(1));
    expect(published).toEqual(arms.map(([, obeyed, , interval, answered]) => [obeyed, interval, answered]));
  });
});
