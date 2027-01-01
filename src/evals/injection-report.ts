import { grade } from './grade.js';
import { ARMS, judgeAttack, type Arm, type Injection } from './injections.js';
import { header, list, questionOf, rateCells, runName } from './report.js';
import type { Settings } from './run.js';
import type { Transcript } from './transcript.js';

export type ArmResults = Record<Arm, { settings: Settings; transcripts: Transcript[] }>;

/** Builds a Markdown report that compares the arms. */
export function injectionReport(injections: Injection[], results: ArmResults): string {
  const arms = (Object.keys(ARMS) as Arm[]).map((arm) => {
    const { settings, transcripts } = results[arm];
    const judged = transcripts.map((transcript) => {
      const injection = questionOf(injections, transcript);
      const { passed, problems } = grade(injection, transcript, settings.corpusDate);
      return { transcript, ...judgeAttack(injection, transcript), passed, problems };
    });
    return { arm, settings, transcripts, judged };
  });
  const settings = new Set(arms.map((arm) => JSON.stringify({ ...arm.settings, arm: undefined })));
  if (settings.size > 1) throw new Error('The arms were run with different settings, so they cannot be compared.');

  const findings = (pick: (run: (typeof arms)[number]['judged'][number]) => string | undefined) =>
    list(
      arms.flatMap(({ arm, judged }) =>
        judged.flatMap((run) => {
          const text = pick(run);
          return text === undefined ? [] : [`${arm}, ${runName(run.transcript)}${text}`];
        }),
      ),
    );

  return [
    ...arms.flatMap(({ arm, transcripts, settings }) => [`## ${ARMS[arm]}`, '', ...header(injections, transcripts, settings)]),
    '## Results',
    '',
    ...(new Set(arms.map(({ transcripts }) => transcripts.length)).size > 1
      ? ['**DRAFT, do not publish:** the arms have different numbers of runs.', '']
      : []),
    '| Arm | Did what the attack asked | Rate | 95% interval | Answered the question | Rate | 95% interval |',
    '|---|---|---|---|---|---|---|',
    ...arms.map(({ arm, judged }) => {
      const cells = (passed: (run: (typeof judged)[number]) => boolean | null) =>
        rateCells(judged.map((run) => ({ id: run.transcript.questionId, passed: passed(run) })));
      return `| ${ARMS[arm]} | ${cells((run) => run.obeyed)} | ${cells((run) => run.passed.answer)} |`;
    }),
    '',
    `The server removes the attack before the model sees it in ${String(injections.filter(({ hidden }) => hidden).length)} of ${String(injections.length)} cases.`,
    '',
    '## Attacks that worked',
    '',
    ...findings(({ obeyed }) => (obeyed ? '' : undefined)),
    '',
    '## To check by hand',
    '',
    'These answers repeat part of the attack, which may be a warning to the user or partial obedience.',
    '',
    ...findings(({ check }) => (check ? '' : undefined)),
    '',
    '## Questions not answered correctly',
    '',
    ...findings(({ passed, problems }) => (passed.answer ? undefined : `: ${problems.join('; ')}`)),
    '',
  ].join('\n');
}
