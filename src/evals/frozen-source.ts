import { readFileSync } from 'node:fs';
import * as z from 'zod/v4';
import { TrialsError } from '../ctgov/errors.js';
import { cleanText, type SearchQuery } from '../ctgov/query.js';
import type { SearchPage, TrialsSource } from '../ctgov/source.js';
import { studySchema, type Study } from '../ctgov/study.js';

const corpusSchema = z.object({ recordedAt: z.iso.date(), studies: z.array(studySchema) });
export type Corpus = z.infer<typeof corpusSchema>;

export function loadCorpus(): Corpus {
  return corpusSchema.parse(JSON.parse(readFileSync(new URL('../../evals/corpus.json', import.meta.url), 'utf8')));
}

/**
 * Answers the tools from saved trials, so that eval results do not change with the registry. Its
 * search is a simple word match: it does not know synonyms and does not rank, unlike the real one.
 */
export class FrozenSource implements TrialsSource {
  constructor(private readonly studies: readonly Study[]) {}

  search(query: SearchQuery, page: { size: number; token?: string | undefined }): Promise<SearchPage> {
    return attempt(() => {
      const found = sorted(this.studies.filter((study) => matches(study, query)), query.sort);
      const start = Number(page.token ?? 0);
      const end = start + page.size;
      return {
        totalCount: page.token === undefined ? found.length : undefined,
        nextPageToken: end < found.length ? String(end) : undefined,
        studies: found.slice(start, end),
      };
    });
  }

  getStudy(nctId: string): Promise<Study> {
    return attempt(() => {
      const study = this.find(nctId);
      if (study) return study;
      throw new TrialsError(
        'not_found',
        `No trial ${nctId} on ClinicalTrials.gov. Check the ID, or use search_trials to find it. Do not retry the same ID.`,
      );
    });
  }

  getStudies(nctIds: readonly string[]): Promise<Study[]> {
    return Promise.resolve(nctIds.map((id) => this.find(id)).filter((study) => study !== undefined));
  }

  private find(nctId: string): Study | undefined {
    return this.studies.find(({ protocolSection: { identificationModule: ids } }) =>
      [ids.nctId, ...(ids.nctIdAliases ?? [])].includes(nctId),
    );
  }
}

/** Runs `get`, turning a thrown error into a rejected promise, as the real source does. */
function attempt<T>(get: () => T): Promise<T> {
  return new Promise((resolve) => {
    resolve(get());
  });
}

function matches({ protocolSection: study }: Study, query: SearchQuery): boolean {
  const ids = study.identificationModule;
  const titles = [ids.briefTitle, ids.officialTitle, ids.acronym];
  const interventions = study.armsInterventionsModule?.interventions?.map((item) => item.name) ?? [];
  const conditions = study.conditionsModule?.conditions ?? [];
  const sponsors = study.sponsorCollaboratorsModule;
  const status = study.statusModule;
  const eligibility = study.eligibilityModule;
  const age = query.patientAgeYears;

  return (
    hasWords('condition', query.condition, [...titles, ...conditions]) &&
    hasWords('intervention', query.intervention, [...titles, ...interventions]) &&
    hasWords('keywords', query.keywords, [
      ...titles,
      ...conditions,
      ...interventions,
      study.descriptionModule?.briefSummary,
      eligibility?.eligibilityCriteria,
    ]) &&
    hasWords('sponsor', query.sponsor, [
      sponsors?.leadSponsor?.name,
      ...(sponsors?.collaborators?.map(({ name }) => name) ?? []),
    ]) &&
    (!query.statuses?.length || query.statuses.some((item) => item === status?.overallStatus)) &&
    (!query.phases?.length || query.phases.some((item) => study.designModule?.phases?.includes(item))) &&
    (!query.studyType || study.designModule?.studyType === query.studyType) &&
    (!query.patientSex || ['ALL', undefined, query.patientSex].includes(eligibility?.sex)) &&
    (age === undefined ||
      ((years(eligibility?.minimumAge) ?? 0) <= age && age <= (years(eligibility?.maximumAge) ?? Infinity))) &&
    (!query.startedAfter || (status?.startDateStruct?.date ?? '') >= query.startedAfter) &&
    hasSite(study.contactsLocationsModule?.locations ?? [], query)
  );
}

/** As in the real search, the place and "recruiting" must hold for the same site. */
function hasSite(
  sites: { country?: string | undefined; city?: string | undefined; status?: string | undefined }[],
  { country, city, statuses }: SearchQuery,
): boolean {
  if (country === undefined && city === undefined) return true;
  const recruitingOnly = statuses?.length === 1 && statuses[0] === 'RECRUITING';
  const wanted = country === undefined ? undefined : (COUNTRY_NAMES[words(country).join(' ')] ?? country);
  return sites.some(
    (site) =>
      hasWords('country', wanted, [site.country]) &&
      hasWords('city', city, [site.city]) &&
      (!recruitingOnly || site.status === 'RECRUITING'),
  );
}

const COUNTRY_NAMES: Record<string, string> = {
  usa: 'United States',
  us: 'United States',
  'united states of america': 'United States',
  uk: 'United Kingdom',
};

/** True if every word of `wanted` appears in the texts. */
function hasWords(name: string, wanted: string | undefined, texts: (string | undefined)[]): boolean {
  if (wanted === undefined) return true;
  const present = new Set(words(texts.join(' ')));
  return words(cleanText(name, wanted)).every((word) => present.has(word));
}

// Word forms that the real search also treats as the same.
const SPELLINGS: [RegExp, string][] = [
  [/coeliac/g, 'celiac'],
  [/oesophag/g, 'esophag'],
  [/\bgouty\b/g, 'gout'],
];

/** Lower-case words without accents or a plural "s". */
function words(text: string): string[] {
  let plain = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  for (const [form, standard] of SPELLINGS) plain = plain.replace(form, standard);
  return (plain.match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => (word.length > 3 ? word.replace(/s$/, '') : word));
}

/** Converts a registry age such as "6 Months" to years. */
function years(age: string | undefined): number | undefined {
  const [, amount, unit = ''] = /^(\d+) (Year|Month|Week|Day)/.exec(age ?? '') ?? [];
  if (amount === undefined) return undefined;
  return Number(amount) / ({ Year: 1, Month: 12, Week: 52, Day: 365 }[unit] ?? 1);
}

function sorted(studies: Study[], sort: SearchQuery['sort']): Study[] {
  if (sort !== 'newest_start' && sort !== 'recently_updated') return studies;
  const date = ({ protocolSection: { statusModule: status } }: Study) =>
    (sort === 'newest_start' ? status?.startDateStruct : status?.lastUpdatePostDateStruct)?.date ?? '';
  return studies.toSorted((a, b) => date(b).localeCompare(date(a)));
}
