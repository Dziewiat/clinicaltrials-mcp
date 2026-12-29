import { TrialsError } from './errors.js';

export const STUDY_STATUSES = [
  'RECRUITING',
  'NOT_YET_RECRUITING',
  'ENROLLING_BY_INVITATION',
  'ACTIVE_NOT_RECRUITING',
  'COMPLETED',
  'SUSPENDED',
  'TERMINATED',
  'WITHDRAWN',
  'UNKNOWN',
] as const;
export const PHASES = ['NA', 'EARLY_PHASE1', 'PHASE1', 'PHASE2', 'PHASE3', 'PHASE4'] as const;
export const STUDY_TYPES = ['INTERVENTIONAL', 'OBSERVATIONAL', 'EXPANDED_ACCESS'] as const;
export const SEARCH_SORTS = ['relevance', 'newest_start', 'recently_updated'] as const;

export type StudyStatus = (typeof STUDY_STATUSES)[number];
export type Phase = (typeof PHASES)[number];
export type StudyType = (typeof STUDY_TYPES)[number];
export type SearchSort = (typeof SEARCH_SORTS)[number];

export interface SearchQuery {
  condition?: string | undefined;
  intervention?: string | undefined;
  keywords?: string | undefined;
  sponsor?: string | undefined;
  statuses?: readonly StudyStatus[] | undefined;
  phases?: readonly Phase[] | undefined;
  studyType?: StudyType | undefined;
  country?: string | undefined;
  city?: string | undefined;
  patientAgeYears?: number | undefined;
  patientSex?: 'FEMALE' | 'MALE' | undefined;
  /** ISO date, `YYYY-MM-DD`. */
  startedAfter?: string | undefined;
  sort?: SearchSort | undefined;
}

const SORT: Record<SearchSort, string> = {
  relevance: '@relevance',
  newest_start: 'StartDate:desc',
  recently_updated: 'LastUpdatePostDate:desc',
};

const OPERATORS = /\b(AND|OR|NOT|AREA|SEARCH|RANGE|MISSING|EXPANSION|COVERAGE|TILT|MIN|MAX)\b/g;

/**
 * Makes free text safe to send. The API reads search text as a query language, so a value like
 * `cancer OR AREA[Phase]PHASE3` would change the query, and a stray bracket is an error.
 */
export function cleanText(name: string, value: string): string {
  const cleaned = value
    .replace(/[()[\]"\\]/g, ' ')
    .replace(OPERATORS, (word) => word.toLowerCase())
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[\p{L}\p{N}]/u.test(cleaned)) {
    throw new TrialsError('invalid_request', `"${name}" needs at least one letter or number.`);
  }
  return cleaned;
}

/** Turns a search into API parameters. Everything except cleaned text comes from fixed values. */
export function buildSearchParams(query: SearchQuery): Record<string, string> {
  const params: Record<string, string> = { sort: SORT[query.sort ?? 'relevance'] };

  if (query.condition !== undefined) params['query.cond'] = cleanText('condition', query.condition);
  if (query.intervention !== undefined) params['query.intr'] = cleanText('intervention', query.intervention);
  if (query.keywords !== undefined) params['query.term'] = cleanText('keywords', query.keywords);
  if (query.sponsor !== undefined) params['query.spons'] = cleanText('sponsor', query.sponsor);
  if (query.statuses?.length) params['filter.overallStatus'] = query.statuses.join(',');

  const filters = [
    ...(query.phases?.length ? [`AREA[Phase](${query.phases.join(' OR ')})`] : []),
    ...(query.studyType ? [`AREA[StudyType]${query.studyType}`] : []),
    ...(query.patientSex
      ? [`(AREA[Sex]${query.patientSex} OR AREA[Sex]ALL OR AREA[Sex]MISSING)`]
      : []),
    ...ageFilters(query.patientAgeYears),
    ...(query.startedAfter ? [`AREA[StartDate]RANGE[${query.startedAfter}, MAX]`] : []),
    ...locationFilter(query),
  ];
  if (filters.length > 0) params['filter.advanced'] = filters.join(' AND ');
  return params;
}

/** A trial with no stated limit accepts any age, but a plain range filter would drop it. */
function ageFilters(age: number | undefined): string[] {
  if (age === undefined) return [];
  const years = `${String(age)} years`;
  return [
    `(AREA[MinimumAge]RANGE[MIN, ${years}] OR AREA[MinimumAge]MISSING)`,
    `(AREA[MaximumAge]RANGE[${years}, MAX] OR AREA[MaximumAge]MISSING)`,
  ];
}

/** `SEARCH[Location]` makes all parts apply to the same site, not to different sites of one trial. */
function locationFilter({ country, city, statuses }: SearchQuery): string[] {
  const parts = [
    ...(country !== undefined ? [`AREA[LocationCountry]"${cleanText('country', country)}"`] : []),
    ...(city !== undefined ? [`AREA[LocationCity]"${cleanText('city', city)}"`] : []),
  ];
  if (parts.length === 0) return [];
  if (statuses?.length === 1 && statuses[0] === 'RECRUITING') parts.push('AREA[LocationStatus]RECRUITING');
  return [`SEARCH[Location](${parts.join(' AND ')})`];
}
