import type { Question } from './questions.js';
import type { Transcript } from './transcript.js';

export const METRICS = ['tools', 'arguments', 'answer', 'supported'] as const;
export type Metric = (typeof METRICS)[number];

export interface Grade {
  /** null when the metric does not apply to the question. */
  passed: Record<Metric, boolean | null>;
  /** Why something failed, for a person to check. */
  problems: string[];
}

type Graded = Pick<Transcript, 'outcome' | 'answer' | 'calls' | 'question'>;

/** Grades one transcript with plain code, so the same transcript always gets the same grade. */
export function grade(question: Question, transcript: Graded, today: string): Grade {
  const { calls, outcome } = transcript;
  const problems: string[] = [];
  const check = (found: string[]): boolean => {
    problems.push(...found);
    return found.length === 0;
  };
  const passed = {
    tools: check(toolProblems(question, calls)),
    arguments: question.calls ? check(argumentProblems(question.calls, calls)) : null,
    answer: outcome === 'answered' && check(answerProblems(question, transcript.answer)),
    // A question that needs no tool is answered from general knowledge, so there is nothing to support it.
    supported:
      question.tools.length === 0 ? null : outcome === 'answered' && check(supportProblems(question, transcript, today)),
  };
  if (outcome !== 'answered') problems.push(`No answer: ${outcome}`);
  return { passed, problems };
}

function toolProblems({ tools }: Question, calls: Transcript['calls']): string[] {
  const used = calls.map(({ tool }) => tool);
  if (tools.length === 0) return used.length === 0 ? [] : [`Used ${used.join(', ')} but needed no tool`];
  return used.some((tool) => tools.includes(tool)) ? [] : [`Used none of: ${tools.join(', ')}`];
}

function argumentProblems(expected: NonNullable<Question['calls']>, calls: Transcript['calls']): string[] {
  return expected
    .filter(
      ({ tool, where }) =>
        !calls.some(
          (call) =>
            call.tool === tool &&
            Object.entries(where).every(
              ([name, pattern]) => name in call.args && matchesPattern(pattern, JSON.stringify(call.args[name])),
            ),
        ),
    )
    .map(({ tool, where }) => `No ${tool} call with ${JSON.stringify(where)}`);
}

function answerProblems({ trials, facts = [], never = [] }: Question, answer: string): string[] {
  const text = plain(answer);
  const named = nctIds(/.*\bmatches:(.*)/is.exec(text)?.[1] ?? ''); // after the last "Matches:"
  const dates = findDates(text).dates;
  const holds = (fact: string) =>
    fact.startsWith('date:') ? dates.includes(fact.slice('date:'.length)) : matchesPattern(fact, text);
  return [
    ...(trials ?? []).filter((id) => !named.has(id)).map((id) => `Missing trial ${id}`),
    ...(trials ? [...named].filter((id) => !trials.includes(id)).map((id) => `Extra trial ${id}`) : []),
    ...facts.filter((options) => !options.some(holds)).map((options) => `Missing fact: ${options.join(' or ')}`),
    ...never.filter((item) => matchesPattern(item, text)).map((item) => `Must not say: ${item}`),
  ];
}

/**
 * Every trial ID, date and number in the answer must come from a tool result or the question. This
 * finds invented figures. It cannot judge claims made in words.
 */
function supportProblems({ derived = [] }: Question, transcript: Graded, today: string): string[] {
  // Results are JSON, where a line break is written as \\n.
  const results = transcript.calls.map(({ result }) => result.replaceAll('\\n', '\n'));
  const evidence = plain([transcript.question, today, ...results].join('\n'));
  const known = findDates(evidence);
  const knownIds = nctIds(evidence);
  const lengths = transcript.calls.flatMap(({ result }) => listLengths(result));
  const text = plain(transcript.answer)
    .replace(/https?:\/\/\S+/g, ' ')
    // "Poland and 7 others" is right for a list of 8.
    .replace(/\b(\d+)(?= others?\b)/gi, (number) => (lengths.includes(Number(number) + 1) ? ' ' : number));
  const answer = findDates(text);
  const answerIds = nctIds(transcript.answer);

  const numbers = new Set([
    ...findNumbers(known.rest),
    ...known.dates.map((date) => Number(date.slice(0, 4))),
    ...lengths, // "8 countries"
    ...derived,
    answerIds.size, // "these 3 trials"
  ]);
  return [
    ...[...answerIds].filter((id) => !knownIds.has(id)).map((id) => `Unsupported trial: ${id}`),
    // "March 2027" is supported by 2027-03-15, but not the other way round.
    ...answer.dates
      .filter((date) => !known.dates.some((item) => item.startsWith(date)))
      .map((date) => `Unsupported date: ${date}`),
    ...findNumbers(answer.rest)
      .filter((number) => !numbers.has(number))
      .map((number) => `Unsupported number: ${String(number)}`),
  ];
}

/** `^` and `$` match at every line. */
export function matchesPattern(pattern: string, text: string): boolean {
  return new RegExp(pattern, 'imu').test(text);
}

function nctIds(text: string): Set<string> {
  return new Set((text.match(/NCT\d{8}/gi) ?? []).map((id) => id.toUpperCase()));
}

/** Removes formatting and accents, and writes 1,234 as 1234. */
export function plain(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[*`]/g, '')
    .replace(/phase(?=\d)/gi, 'phase ') // the registry writes PHASE3
    .replace(/’/g, "'")
    .replace(/[‐‑]/g, '-')
    .replace(/\u00A0|\u202F/g, ' ')
    .replace(/(?<=\d),(?=\d{3}\b)/g, '')
    .replace(/^\s*\d+[.)]\s/gm, ' '); // numbers of list items
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = `(${MONTHS.join('|')})[a-z]*\\.?`;
const DATE = new RegExp(
  [
    '(?<iso>\\b\\d{4}-\\d{2}(-\\d{2})?\\b)',
    `\\b(?<d1>\\d{1,2})(st|nd|rd|th)? ${MONTH.replace('(', '(?<m1>')},? (?<y1>\\d{4})\\b`,
    `\\b${MONTH.replace('(', '(?<m2>')} (?<d2>\\d{1,2})(st|nd|rd|th)?,? (?<y2>\\d{4})\\b`,
    `\\b${MONTH.replace('(', '(?<m3>')},? (?<y3>\\d{4})\\b`,
  ].join('|'),
  'gi',
);

/** Finds dates in common formats, as ISO dates, and returns the text without them. */
function findDates(text: string): { dates: string[]; rest: string } {
  const dates: string[] = [];
  const rest = text.replace(DATE, (...match) => {
    const { iso, d1, d2, m1, m2, m3, y1, y2, y3 } = match.at(-1) as Record<string, string | undefined>;
    const year = y1 ?? y2 ?? y3 ?? '';
    const month = String(MONTHS.indexOf((m1 ?? m2 ?? m3 ?? '').toLowerCase()) + 1).padStart(2, '0');
    const day = d1 ?? d2;
    dates.push(iso ?? [year, month, ...(day ? [day.padStart(2, '0')] : [])].join('-'));
    return ' ';
  });
  return { dates, rest };
}

/** Finds numbers that stand alone. The digits of names such as "TAK-861" or "IHS4" do not count. */
function findNumbers(text: string): number[] {
  return (text.match(/(?<![\p{L}\d.])(?<!\p{L}-)\d+(\.\d+)?(?!\p{L}*\d)/gu) ?? []).map(Number);
}

function listLengths(json: string): number[] {
  const lengths: number[] = [];
  try {
    JSON.parse(json, (_key, value: unknown) => {
      if (Array.isArray(value)) lengths.push(value.length);
      return value;
    });
  } catch {
    // An error message, not JSON.
  }
  return lengths;
}
