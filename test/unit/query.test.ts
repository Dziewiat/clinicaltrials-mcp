import { describe, expect, it } from 'vitest';
import { buildSearchParams, cleanText } from '../../src/ctgov/query.js';

describe('cleanText', () => {
  it.each([
    ['breast cancer OR AREA[Phase]PHASE3', 'breast cancer or area Phase PHASE3'],
    ['asthma (severe', 'asthma severe'],
    ['"heart', 'heart'],
    ['asthma \\ severe\\', 'asthma severe'],
    ['ORAL MINOXIDIL', 'ORAL MINOXIDIL'],
    ["  Alzheimer's\n disease ", "Alzheimer's disease"],
    ['łódź', 'łódź'],
  ])('turns %j into %j', (input, expected) => {
    expect(cleanText('condition', input)).toBe(expected);
  });

  it.each(['', '  ', '()', '- . *'])('rejects %j, naming the argument', (input) => {
    expect(() => cleanText('condition', input)).toThrow('"condition" needs at least one letter or number');
  });
});

describe('buildSearchParams', () => {
  it('sends each text field to its own search area', () => {
    expect(
      buildSearchParams({ condition: 'asthma', intervention: 'budesonide', keywords: 'children', sponsor: 'NIH' }),
    ).toEqual({
      sort: '@relevance',
      'query.cond': 'asthma',
      'query.intr': 'budesonide',
      'query.term': 'children',
      'query.spons': 'NIH',
    });
  });

  it('keeps trials that state no age limit', () => {
    expect(buildSearchParams({ patientAgeYears: 70 })['filter.advanced']).toBe(
      '(AREA[MinimumAge]RANGE[MIN, 70 years] OR AREA[MinimumAge]MISSING) AND ' +
        '(AREA[MaximumAge]RANGE[70 years, MAX] OR AREA[MaximumAge]MISSING)',
    );
  });

  it('handles age 0', () => {
    expect(buildSearchParams({ patientAgeYears: 0 })['filter.advanced']).toContain('0 years');
  });

  it('includes trials open to all sexes', () => {
    expect(buildSearchParams({ patientSex: 'FEMALE' })['filter.advanced']).toBe(
      '(AREA[Sex]FEMALE OR AREA[Sex]ALL OR AREA[Sex]MISSING)',
    );
  });

  it('requires the matching site itself to be recruiting', () => {
    const params = buildSearchParams({ country: 'Poland', city: 'Warsaw', statuses: ['RECRUITING'] });
    expect(params['filter.overallStatus']).toBe('RECRUITING');
    expect(params['filter.advanced']).toBe(
      'SEARCH[Location](AREA[LocationCountry]"Poland" AND AREA[LocationCity]"Warsaw" AND AREA[LocationStatus]RECRUITING)',
    );
  });

  it('does not filter site status when other statuses are accepted', () => {
    const params = buildSearchParams({ country: 'Poland', statuses: ['RECRUITING', 'COMPLETED'] });
    expect(params['filter.advanced']).toBe('SEARCH[Location](AREA[LocationCountry]"Poland")');
  });

  it('cannot be escaped through a quoted place name', () => {
    const params = buildSearchParams({ city: 'Warsaw") OR AREA[Phase](PHASE3' });
    expect(params['filter.advanced']).toBe('SEARCH[Location](AREA[LocationCity]"Warsaw or area Phase PHASE3")');
  });

  it('joins all filters with AND', () => {
    expect(
      buildSearchParams({
        phases: ['PHASE2', 'PHASE3'],
        studyType: 'INTERVENTIONAL',
        startedAfter: '2026-01-01',
        sort: 'newest_start',
      }),
    ).toEqual({
      sort: 'StartDate:desc',
      'filter.advanced':
        'AREA[Phase](PHASE2 OR PHASE3) AND AREA[StudyType]INTERVENTIONAL AND AREA[StartDate]RANGE[2026-01-01, MAX]',
    });
  });
});
