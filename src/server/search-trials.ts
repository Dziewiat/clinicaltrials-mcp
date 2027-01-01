import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { TrialsError } from '../ctgov/errors.js';
import { PHASES, SEARCH_SORTS, STUDY_STATUSES, STUDY_TYPES } from '../ctgov/query.js';
import type { TrialsSource } from '../ctgov/source.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import { cursorInput, READ_ONLY, respond } from './tool-support.js';
import { dataDateOf, dataDateShape, siteCountries, summaryOf, summaryShape, summaryTextOf, summaryTextShape, UNTRUSTED } from './trial-output.js';

const term = (description: string) => z.string().min(1).max(200).optional().describe(description);

const inputSchema = z.strictObject({
  condition: term('Disease or condition. One concept, for example "type 2 diabetes".'),
  intervention: term('Drug, device or other treatment, for example "semaglutide".'),
  keywords: term('Other words to find anywhere in the record. Use only if no other field fits.'),
  sponsor: term('Sponsor or collaborator, for example "Novartis".'),
  status: z
    .array(z.enum(STUDY_STATUSES))
    .min(1)
    .optional()
    .describe('Recruitment status. Use ["RECRUITING"] for trials a patient could join now. Omit for all.'),
  phase: z.array(z.enum(PHASES)).min(1).optional().describe('Trial phases; matches any. NA means no phase applies.'),
  study_type: z.enum(STUDY_TYPES).optional(),
  country: term('Country of a trial site, in English, for example "Poland".'),
  city: term('City of a trial site, in English, for example "Warsaw". Set country as well.'),
  patient_age_years: z
    .number()
    .int()
    .min(0)
    .max(120)
    .optional()
    .describe('Keeps trials whose age limits allow this age, including trials with no stated limit.'),
  patient_sex: z.enum(['FEMALE', 'MALE']).optional().describe('Keeps trials open to this sex, including those open to all.'),
  started_after: z.iso.date().optional().describe('Earliest start date, YYYY-MM-DD.'),
  sort: z.enum(SEARCH_SORTS).default('relevance'),
  limit: z.number().int().min(1).max(20).default(10).describe('Trials per page.'),
  cursor: cursorInput,
});

const outputSchema = z.strictObject({
  total_count: z.number().int().describe('Trials matching the search, over all pages.'),
  next_cursor: z.string().nullable().describe('Pass as cursor for the next page. null on the last page.'),
  hint: z.string().nullable(),
  ...dataDateShape,
  trials: z.array(
    z.strictObject({
      ...summaryShape,
      countries: z.array(z.string()).describe('All site countries, most sites first.'),
      untrusted_text: z.strictObject(summaryTextShape).describe(UNTRUSTED),
    }),
  ),
});

const position = z.object({ token: z.string(), total: z.number().int() });

export function registerSearchTrials(server: McpServer, source: TrialsSource): void {
  server.registerTool(
    'search_trials',
    {
      title: 'Search clinical trials',
      description:
        'Find clinical trials by condition, treatment, place, status, phase, or patient age and sex. ' +
        'Returns short summaries and the total count. Give at least one search term or filter. ' +
        'All filters must match, so start with few. When country or city is combined with status ["RECRUITING"], ' +
        'the matching site itself is recruiting. If you already have an NCT ID, use get_trial instead.',
      inputSchema,
      outputSchema,
      annotations: READ_ONLY,
    },
    ({ cursor, limit, ...args }, ctx) =>
      respond(ctx.mcpReq.signal, async () => {
        const { sort, status, phase, ...filters } = args;
        const used = Object.entries({ status, phase, ...filters })
          .filter(([, value]) => value !== undefined)
          .map(([key]) => key);
        if (used.length === 0) {
          throw new TrialsError('invalid_request', 'Give at least one search term or filter, for example condition.');
        }

        const from = cursor === undefined ? undefined : decodeCursor(cursor, args, position);
        const page = await source.search(
          {
            condition: filters.condition,
            intervention: filters.intervention,
            keywords: filters.keywords,
            sponsor: filters.sponsor,
            statuses: status,
            phases: phase,
            studyType: filters.study_type,
            country: filters.country,
            city: filters.city,
            patientAgeYears: filters.patient_age_years,
            patientSex: filters.patient_sex,
            startedAfter: filters.started_after,
            sort,
          },
          { size: limit, token: from?.token },
          ctx.mcpReq.signal,
        );

        const total = from?.total ?? page.totalCount ?? page.studies.length;
        return {
          total_count: total,
          next_cursor:
            page.nextPageToken === undefined ? null : encodeCursor(args, { token: page.nextPageToken, total }),
          hint:
            total > 0
              ? null
              : `No trials match. Try again with fewer or broader values; this search used: ${used.join(', ')}.`,
          ...dataDateOf(page.studies),
          trials: page.studies.map((study) => ({
            ...summaryOf(study),
            // Never shortened: a trial found by country must show that country.
            countries: siteCountries(study).map(({ country }) => country),
            untrusted_text: summaryTextOf(study),
          })),
        };
      }),
  );
}
