import { describe, expect, it } from 'vitest';
import type { SearchQuery } from '../../src/ctgov/query.js';
import { FrozenSource, loadCorpus } from '../../src/evals/frozen-source.js';

const { studies } = loadCorpus();
const source = new FrozenSource(studies);
const idOf = (study: (typeof studies)[number]) => study.protocolSection.identificationModule.nctId;
const search = async (query: SearchQuery) => (await source.search(query, { size: 50 })).studies.map(idOf);

describe('FrozenSource', () => {
  it('finds trials whatever the case, accents, plurals or spelling variant', async () => {
    const expected = await search({ condition: 'celiac disease' });
    expect(expected).toHaveLength(7);
    expect(await search({ condition: 'Coeliac Diseases' })).toEqual(expected);
    expect(await search({ country: 'Türkiye' })).toEqual(['NCT07889284']);
    expect(await search({ country: 'Turkey', city: 'Eskisehir' })).toEqual(['NCT07889284']);
    expect(await search({ country: 'USA' })).toEqual(await search({ country: 'United States' }));
  });

  it('needs the same site to be in the place and recruiting', async () => {
    // One Istanbul site and one in Eskişehir recruit; the Ankara site has not started.
    const recruiting = { statuses: ['RECRUITING'], country: 'Turkey' } as const;
    expect(await search({ ...recruiting, city: 'Istanbul' })).toEqual(['NCT07889284']);
    expect(await search({ ...recruiting, city: 'Ankara' })).toEqual([]);
  });

  it('treats a missing age limit as no limit, and reads ages in months', async () => {
    expect(await search({ condition: 'myasthenia', patientAgeYears: 90 })).toEqual(['NCT07072988', 'NCT07215949']);
    expect(await search({ patientAgeYears: 1 })).toEqual(['NCT07112378']);
    expect(await search({ patientAgeYears: 0 })).toEqual([]);
  });

  it('sorts and pages without losing or repeating trials', async () => {
    const all = await search({ sort: 'newest_start' });
    expect(all).toHaveLength(studies.length);
    expect(all[0]).toBe('NCT07944625'); // planned for 2027-02
    const paged: string[] = [];
    let token: string | undefined;
    do {
      const page = await source.search({ sort: 'newest_start' }, { size: 20, token });
      paged.push(...page.studies.map(idOf));
      token = page.nextPageToken;
    } while (token !== undefined);
    expect(paged).toEqual(all);
  });

  it('resolves replaced IDs, and leaves out or rejects unknown ones', async () => {
    expect(idOf(await source.getStudy('NCT00000109'))).toBe('NCT00005112');
    expect((await source.getStudies(['NCT00000109', 'NCT99999999'])).map(idOf)).toEqual(['NCT00005112']);
    await expect(source.getStudy('NCT99999999')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('refuses text without letters, like the real source', async () => {
    await expect(search({ condition: '()' })).rejects.toMatchObject({ code: 'invalid_request' });
  });
});
