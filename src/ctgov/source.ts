import type * as z from 'zod/v4';
import { TrialsError } from './errors.js';
import { getText, type HttpOptions } from './http.js';
import { buildSearchParams, type SearchQuery } from './query.js';
import { RateLimiter, type RateLimiterOptions } from './rate-limiter.js';
import { ResponseCache, type ResponseCacheOptions } from './response-cache.js';
import { fieldList, studyPageSchema, type Study, type StudyPart } from './study.js';

export interface SearchPage {
  /** Only known on the first page; the API leaves it out of later ones. */
  totalCount?: number | undefined;
  nextPageToken?: string | undefined;
  studies: Study[];
}

/** Where trial data comes from. The tools depend on this, so evals can swap in frozen data. */
export interface TrialsSource {
  search(
    query: SearchQuery,
    page: { size: number; token?: string | undefined },
    signal: AbortSignal,
  ): Promise<SearchPage>;
  /** Rejects with `not_found` for an unknown ID. An old ID returns the study under its current ID. */
  getStudy(nctId: string, parts: readonly StudyPart[], signal: AbortSignal): Promise<Study>;
  /** Unknown IDs are left out of the result, and the order is not guaranteed. */
  getStudies(nctIds: readonly string[], parts: readonly StudyPart[], signal: AbortSignal): Promise<Study[]>;
}

export interface CtGovOptions {
  baseUrl: string;
  http: HttpOptions;
  rateLimit: RateLimiterOptions;
  cache: ResponseCacheOptions;
}

export const DEFAULT_OPTIONS: CtGovOptions = {
  baseUrl: 'https://clinicaltrials.gov/api/v2',
  http: { attemptTimeoutMs: 8_000, totalTimeoutMs: 20_000, maxRetries: 2, baseBackoffMs: 500 },
  // No official limit is published; third parties report about 50 per minute.
  rateLimit: { requestsPerMinute: 40, burst: 5 },
  cache: { ttlMs: 60 * 60 * 1000, maxEntries: 500, maxChars: 20_000_000 },
};

export class CtGovSource implements TrialsSource {
  private readonly limiter: RateLimiter;
  private readonly cache: ResponseCache;

  constructor(private readonly options: CtGovOptions = DEFAULT_OPTIONS) {
    this.limiter = new RateLimiter(options.rateLimit);
    this.cache = new ResponseCache(options.cache);
  }

  search(
    query: SearchQuery,
    page: { size: number; token?: string | undefined },
    signal: AbortSignal,
  ): Promise<SearchPage> {
    return this.get(
      '/studies',
      {
        ...buildSearchParams(query),
        fields: fieldList(['summary', 'countries']),
        pageSize: String(page.size),
        ...(page.token === undefined ? { countTotal: 'true' } : { pageToken: page.token }),
      },
      studyPageSchema,
      signal,
    );
  }

  /**
   * Uses the list endpoint, not `/studies/{id}`: for an old ID that one redirects and drops the
   * field list, which would download the whole record.
   */
  async getStudy(nctId: string, parts: readonly StudyPart[], signal: AbortSignal): Promise<Study> {
    const [study] = await this.getStudies([nctId], parts, signal);
    if (!study) {
      throw new TrialsError(
        'not_found',
        `No trial ${nctId} on ClinicalTrials.gov. Check the ID, or use search_trials to find it. Do not retry the same ID.`,
      );
    }
    return study;
  }

  async getStudies(
    nctIds: readonly string[],
    parts: readonly StudyPart[],
    signal: AbortSignal,
  ): Promise<Study[]> {
    const page = await this.get(
      '/studies',
      {
        'filter.ids': nctIds.join(','),
        fields: fieldList(['summary', ...parts]),
        pageSize: String(nctIds.length),
      },
      studyPageSchema,
      signal,
    );
    return page.studies;
  }

  private async get<T>(
    path: string,
    params: Record<string, string>,
    schema: z.ZodType<T>,
    signal: AbortSignal,
  ): Promise<T> {
    const url = `${this.options.baseUrl}${path}?${new URLSearchParams(params).toString()}`;
    const body = await this.cache.get(url, signal, (sharedSignal) =>
      getText(url, this.limiter, this.options.http, sharedSignal),
    );
    try {
      return schema.parse(JSON.parse(body));
    } catch (cause) {
      throw new TrialsError(
        'bad_response',
        'ClinicalTrials.gov sent data in an unexpected format. Retrying will not help; tell the user.',
        { cause },
      );
    }
  }
}
