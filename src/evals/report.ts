import { grade, METRICS, type Metric } from './grade.js';
import { promptFor, type Question } from './questions.js';
import type { Settings } from './run.js';
import type { Transcript } from './transcript.js';

const NAMES: Record<Metric, string> = {
  tools: 'Tool choice',
  arguments: 'Arguments',
  answer: 'Correct answer',
  supported: 'Supported answer',
};

/** Builds a Markdown report. It is marked as a draft unless every answer was reviewed and every run is there. */
export function report(questions: Question[], transcripts: Transcript[], settings: Settings): string {
  const graded = transcripts.map((transcript) => {
    const question = questions.find(({ id }) => id === transcript.questionId);
    if (!question) throw new Error(`No question ${transcript.questionId}`);
    if (promptFor(question) !== transcript.question) {
      throw new Error(`${question.id} was reworded after this run. Delete its results and run it again.`);
    }
    return { transcript, ...grade(question, transcript, settings.corpusDate) };
  });

  const counts = questions.map(({ id }) => transcripts.filter(({ questionId }) => questionId === id).length);
  const unreviewed = questions.filter(({ reviewed }) => !reviewed).length;
  const drafts = [
    ...(unreviewed > 0 ? [`${String(unreviewed)} expected answers are not reviewed`] : []),
    ...(new Set(counts).size > 1 || counts[0] === 0 ? ['some questions have missing runs'] : []),
  ];
  const dates = transcripts.map(({ date }) => date.slice(0, 10)).sort();
  const outcomes = [...new Set(transcripts.map(({ outcome }) => outcome))].map(
    (name) => `${name} ${String(transcripts.filter(({ outcome }) => outcome === name).length)}`,
  );
  const failures = graded.filter(({ problems }) => problems.length > 0);

  return [
    ...(drafts.length > 0 ? [`**DRAFT, do not publish:** ${drafts.join('; ')}.`, ''] : []),
    `- Model: ${settings.model} (effort ${settings.effort}, at most ${String(settings.maxSteps)} steps)`,
    `- Host: ${settings.host}`,
    `- Dates: ${dates[0] ?? 'none'} to ${dates.at(-1) ?? 'none'}; trial data saved ${settings.corpusDate}`,
    `- Sample: ${String(questions.length)} questions, ${String(transcripts.length)} runs`,
    `- Outcomes: ${outcomes.join(', ')}`,
    '',
    '| Metric | Passed | Rate | 95% interval |',
    '|---|---|---|---|',
    ...METRICS.map((metric) => {
      const results = graded
        .map(({ transcript, passed }) => ({ id: transcript.questionId, passed: passed[metric] }))
        .filter((result) => result.passed !== null);
      const passes = results.filter(({ passed }) => passed).length;
      // Runs of one question are alike, so the interval counts questions, not runs.
      const [low, high] = wilson(passes / results.length, new Set(results.map(({ id }) => id)).size);
      return `| ${NAMES[metric]} | ${String(passes)}/${String(results.length)} | ${percent(passes / results.length)} | ${percent(low)} to ${percent(high)} |`;
    }),
    '',
    '## Failures',
    '',
    ...(failures.length === 0 ? ['None.'] : []),
    ...failures.map(
      ({ transcript, problems }) => `- \`${transcript.questionId}\` run ${String(transcript.run)}: ${problems.join('; ')}`,
    ),
    '',
  ].join('\n');
}

/** 95% Wilson interval for a rate measured on `n` items. Works for small samples and for 0% or 100%. */
export function wilson(rate: number, n: number): [number, number] {
  const z = 1.96;
  const centre = rate + z ** 2 / (2 * n);
  const spread = z * Math.sqrt((rate * (1 - rate)) / n + z ** 2 / (4 * n ** 2));
  const scale = 1 + z ** 2 / n;
  return [Math.max(0, (centre - spread) / scale), Math.min(1, (centre + spread) / scale)];
}

const percent = (value: number) => (Number.isNaN(value) ? 'n/a' : `${(value * 100).toFixed(0)}%`);
