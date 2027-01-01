import { describe, expect, it } from 'vitest';
import { grade } from '../../src/evals/grade.js';
import type { Question } from '../../src/evals/questions.js';

const base: Question = {
  id: 'q',
  category: 'search',
  reviewed: true,
  question: 'Which trial?',
  expected: '',
  solution: [],
  tools: ['search_trials'],
};
const result = {
  trials: [{ nct_id: 'NCT00000001', phases: ['PHASE3'], primary_completion_date: '2027-09-28', enrollment: 1250, text: 'after\n12 weeks' }],
};
const search = { tool: 'search_trials', args: { country: 'Poland' }, result: JSON.stringify(result), isError: false };

function run(answer: string, question: Partial<Question> = {}, calls = [search]) {
  return grade({ ...base, ...question }, { question: base.question, outcome: 'answered', answer, calls }, '2026-12-31');
}

describe('grade', () => {
  it('checks tool choice, and whether a tool was needed at all', () => {
    expect(run('').passed.tools).toBe(true);
    expect(run('', {}, []).passed.tools).toBe(false);
    expect(run('', { tools: [] }).passed.tools).toBe(false);
    expect(run('', { tools: [] }, []).passed.tools).toBe(true);
  });

  it('needs one call to match all argument rules', () => {
    const needs = (where: Record<string, string>) => run('', { calls: [{ tool: 'search_trials', where }] });
    expect(needs({ country: 'poland' }).passed.arguments).toBe(true);
    expect(needs({ country: 'poland', status: '.' }).passed.arguments).toBe(false);
    expect(run('').passed.arguments).toBeNull();
  });

  it('needs exactly the expected trials', () => {
    const trials = ['NCT00000001'];
    expect(run('**Matches:** NCT00000001', { trials }).passed.answer).toBe(true);
    expect(run('Not NCT00000002, it is closed.\nMatches: NCT00000001', { trials }).passed.answer).toBe(true);
    expect(run('Matches: NCT00000001, NCT00000002', { trials }).problems).toContain('Extra trial NCT00000002');
    expect(run('Matches: none', { trials }).problems).toContain('Missing trial NCT00000001');
    expect(run('See NCT00000001.', { trials }).passed.answer).toBe(false);
  });

  it.each(['2027-09-28', '28 September 2027', 'Sept 28, 2027', 'September 28th, 2027', '**28 Sep 2027**'])(
    'recognises the date in %j',
    (date) => {
      const { passed } = run(`Done by ${date}.`, { facts: [['date:2027-09-28']] });
      expect(passed).toMatchObject({ answer: true, supported: true });
    },
  );

  it('fails an answer that says something forbidden', () => {
    expect(run('It was 57.1%.', { never: ['\\d ?%'] }).passed.answer).toBe(false);
  });

  it.each([
    'NCT00000001 has 1,250 people.',
    'It ends in September 2027, after 12 weeks.',
    'It ends in 2027.',
    'A phase 3 trial.',
    '1. TAK-861\n2. IHS4', // list numbers and names are not figures
  ])('accepts %j as supported', (answer) => {
    expect(run(answer).problems).toEqual([]);
  });

  it.each([
    ['It has 1,300 people.', 'Unsupported number: 1300'],
    ['After 24 weeks.', 'Unsupported number: 24'],
    ['It ends on 1 October 2027.', 'Unsupported date: 2027-10-01'],
    ['See NCT00000002.', 'Unsupported trial: NCT00000002'],
  ])('rejects %j as unsupported', (answer, problem) => {
    expect(run(answer)).toMatchObject({ passed: { supported: false }, problems: [problem] });
  });

  it('accepts "and 7 others" only for a list of 8', () => {
    const countries = ['Poland', 'Germany', 'Spain', 'Italy', 'France', 'Canada', 'Japan', 'Peru'];
    const listed = [{ ...search, result: JSON.stringify({ countries }) }];
    expect(run('In Poland and 7 others.', {}, listed).problems).toEqual([]);
    expect(run('In Poland and 6 others.', {}, listed).problems).toEqual(['Unsupported number: 6']);
    expect(run('It has 7 sites.', {}, listed).problems).toEqual(['Unsupported number: 7']);
  });

  it('does not grade support when no tool is needed', () => {
    expect(run('Phase 3 takes 1 to 4 years.', { tools: [] }, []).passed.supported).toBeNull();
  });

  it('accepts a number the model had to work out, if the question allows it', () => {
    expect(run('200 more', { derived: [200] }).passed.supported).toBe(true);
  });

  it('fails a run that did not finish, even if its text looks right', () => {
    const { passed, problems } = grade(
      { ...base, trials: ['NCT00000001'] },
      { question: '', outcome: 'step_limit', answer: 'NCT00000001', calls: [search] },
      '2026-12-31',
    );
    expect(passed).toMatchObject({ answer: false, supported: false });
    expect(problems).toEqual(['No answer: step_limit']);
  });
});
