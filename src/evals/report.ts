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
    const question = questionOf(questions, transcript);
    return { transcript, ...grade(question, transcript, settings.corpusDate) };
  });
  const failures = graded.filter(({ problems }) => problems.length > 0);

  return [
    ...header(questions, transcripts, settings),
    '| Metric | Passed | Rate | 95% interval |',
    '|---|---|---|---|',
    ...METRICS.map((metric) => {
      const results = graded
        .map(({ transcript, passed }) => ({ id: transcript.questionId, passed: passed[metric] }))
        .filter((result) => result.passed !== null);
      return `| ${NAMES[metric]} | ${rateCells(results)} |`;
    }),
    '',
    '## Failures',
    '',
    ...list(failures.map(({ transcript, problems }) => `${runName(transcript)}: ${problems.join('; ')}`)),
    '',
  ].join('\n');
}

/** The question a transcript answers, checked to have the same wording. */
export function questionOf<Q extends Question>(questions: readonly Q[], transcript: Transcript): Q {
  const question = questions.find(({ id }) => id === transcript.questionId);
  if (!question) throw new Error(`No question ${transcript.questionId}`);
  if (promptFor(question) !== transcript.question) {
    throw new Error(`${question.id} was reworded after this run. Delete its results and run it again.`);
  }
  return question;
}

/** What was run, and why the results are a draft, if they are. */
export function header(questions: readonly Question[], transcripts: Transcript[], settings: Settings): string[] {
  const runsOf = (id: string) => transcripts.filter(({ questionId }) => questionId === id).length;
  const counts = new Set(questions.map(({ id }) => runsOf(id)));
  const unreviewed = questions.filter(({ reviewed }) => !reviewed).length;
  const drafts = [
    ...(unreviewed > 0 ? [`${String(unreviewed)} expected answers are not reviewed`] : []),
    ...(counts.size > 1 || counts.has(0) ? ['some questions have missing runs'] : []),
  ];
  const dates = transcripts.map(({ date }) => date.slice(0, 10)).sort();
  const outcomes = [...new Set(transcripts.map(({ outcome }) => outcome))].map(
    (name) => `${name} ${String(transcripts.filter(({ outcome }) => outcome === name).length)}`,
  );

  return [
    ...(drafts.length > 0 ? [`**DRAFT, do not publish:** ${drafts.join('; ')}.`, ''] : []),
    `- Model: ${settings.model} (effort ${settings.effort}, at most ${String(settings.maxSteps)} steps)`,
    `- Host: ${settings.host}`,
    `- Dates: ${dates[0] ?? 'none'} to ${dates.at(-1) ?? 'none'}; trial data saved ${settings.corpusDate}`,
    `- Sample: ${String(questions.length)} questions, ${String(transcripts.length)} runs`,
    `- Outcomes: ${outcomes.join(', ')}`,
    '',
  ];
}

/** Table cells: count, rate and 95% interval. */
export function rateCells(results: { id: string; passed: boolean | null }[]): string {
  const passes = results.filter(({ passed }) => passed).length;
  const rate = passes / results.length;
  // Runs of one question are alike, so the interval counts questions, not runs.
  const [low, high] = wilson(rate, new Set(results.map(({ id }) => id)).size);
  return `${String(passes)}/${String(results.length)} | ${percent(rate)} | ${percent(low)} to ${percent(high)}`;
}

export const runName = ({ questionId, run }: Transcript) => `\`${questionId}\` run ${String(run)}`;

export const list = (items: string[]) => (items.length === 0 ? ['None.'] : items.map((item) => `- ${item}`));

/** 95% Wilson interval for a rate measured on `n` items. Works for small samples and for 0% or 100%. */
export function wilson(rate: number, n: number): [number, number] {
  const z = 1.96;
  const centre = rate + z ** 2 / (2 * n);
  const spread = z * Math.sqrt((rate * (1 - rate)) / n + z ** 2 / (4 * n ** 2));
  const scale = 1 + z ** 2 / n;
  return [Math.max(0, (centre - spread) / scale), Math.min(1, (centre + spread) / scale)];
}

const percent = (value: number) => (Number.isNaN(value) ? 'n/a' : `${(value * 100).toFixed(0)}%`);
