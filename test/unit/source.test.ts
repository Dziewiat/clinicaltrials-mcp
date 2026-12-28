import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SearchQuery } from '../../src/ctgov/query.js';
import { CtGovSource } from '../../src/ctgov/source.js';
import { fieldList } from '../../src/ctgov/study.js';
import { stubFetchWithFixtures } from '../fixtures.js';

const signal = new AbortController().signal;
const recruitingInPoland: SearchQuery = { condition: 'asthma', country: 'Poland', statuses: ['RECRUITING'] };
let fetchMock: ReturnType<typeof stubFetchWithFixtures>;

beforeEach(() => {
  fetchMock = stubFetchWithFixtures();
});

describe('search', () => {
  it('reads two pages with no trial repeated', async () => {
    const source = new CtGovSource();
    const first = await source.search(recruitingInPoland, { size: 3 }, signal);
    const second = await source.search(recruitingInPoland, { size: 3, token: first.nextPageToken }, signal);
    const ids = [...first.studies, ...second.studies].map((s) => s.protocolSection.identificationModule.nctId);
    expect(first.totalCount).toBeGreaterThan(6);
    expect(new Set(ids).size).toBe(6);
    for (const study of first.studies) {
      expect(study.protocolSection.statusModule?.overallStatus).toBe('RECRUITING');
      expect(study.protocolSection.contactsLocationsModule?.locations?.map((l) => l.country)).toContain('Poland');
    }
  });

  it('treats no matches as a normal result', async () => {
    const page = await new CtGovSource().search({ condition: 'zzzzqqqxx' }, { size: 3 }, signal);
    expect(page).toEqual({ totalCount: 0, studies: [] });
  });

  it('answers a repeated search from the cache', async () => {
    const source = new CtGovSource();
    await source.search(recruitingInPoland, { size: 3 }, signal);
    await source.search(recruitingInPoland, { size: 3 }, signal);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('getStudy', () => {
  it('reads every part of a study', async () => {
    const { protocolSection: study, hasResults } = await new CtGovSource().getStudy(
      'NCT04280705',
      ['overview', 'arms', 'outcomes', 'eligibility', 'criteria', 'sites'],
      signal,
    );
    expect(hasResults).toBe(true);
    expect(study.identificationModule.nctId).toBe('NCT04280705');
    expect(study.designModule?.enrollmentInfo).toEqual({ count: 1062, type: 'ACTUAL' });
    expect(study.designModule?.designInfo?.maskingInfo?.masking).toBe('DOUBLE');
    expect(study.sponsorCollaboratorsModule?.leadSponsor?.class).toBe('NIH');
    expect(study.armsInterventionsModule?.armGroups?.length).toBeGreaterThan(0);
    expect(study.outcomesModule?.primaryOutcomes?.length).toBeGreaterThan(0);
    expect(study.eligibilityModule?.minimumAge).toBe('18 Years');
    expect(study.eligibilityModule?.eligibilityCriteria).toContain('Inclusion Criteria');
    expect(study.contactsLocationsModule?.locations).toHaveLength(60);
  });

  it('finds a study by an old ID and returns its current one', async () => {
    const study = await new CtGovSource().getStudy('NCT00000109', ['overview'], signal);
    expect(study.protocolSection.identificationModule).toMatchObject({
      nctId: 'NCT00005112',
      nctIdAliases: ['NCT00000109'],
    });
  });

  it('explains an unknown ID', async () => {
    await expect(new CtGovSource().getStudy('NCT99999999', ['overview'], signal)).rejects.toMatchObject({
      code: 'not_found',
      message: expect.stringContaining('No trial NCT99999999') as string,
    });
  });
});

it('getStudies leaves out unknown IDs', async () => {
  const studies = await new CtGovSource().getStudies(
    ['NCT04280705', 'NCT99999999', 'NCT04368728'],
    ['overview', 'eligibility', 'countries'],
    signal,
  );
  expect(studies.map((s) => s.protocolSection.identificationModule.nctId).sort()).toEqual([
    'NCT04280705',
    'NCT04368728',
  ]);
});

it.each(['not json', '{"unexpected":true}'])('reports a malformed response: %s', async (body) => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(body)));
  await expect(new CtGovSource().search({ condition: 'asthma' }, { size: 3 }, signal)).rejects.toMatchObject({
    code: 'bad_response',
  });
});

it('never asks for contact details', () => {
  const all = fieldList(['summary', 'overview', 'arms', 'outcomes', 'eligibility', 'criteria', 'countries', 'sites']);
  expect(all).not.toMatch(/contact|official(?!title)|phone|email/i);
});
