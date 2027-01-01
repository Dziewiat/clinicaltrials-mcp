import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { TrialsSource } from '../ctgov/source.js';
import type { Study } from '../ctgov/study.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import { canonicalId, cursorInput, nctIdInput, READ_ONLY, replacedId, respond } from './tool-support.js';
import {
  capped,
  cappedNames,
  countryCountSchema,
  dataDateOf,
  dataDateShape,
  designOf,
  designSchema,
  outcomeOf,
  outcomeSchema,
  siteCountries,
  summaryOf,
  summaryShape,
  summaryTextOf,
  summaryTextShape,
  textOrNull,
  UNTRUSTED,
} from './trial-output.js';

const SITES_PER_PAGE = 25;
const MAX_ARMS = 15;

const inputSchema = z.strictObject({
  nct_id: nctIdInput,
  include: z
    .array(z.enum(['arms', 'outcomes', 'sites']))
    .default(['arms', 'outcomes'])
    .describe('Extra sections. Ask for sites only when the question is about locations.'),
  site_country: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe('List only sites in this country, spelled as in sites.countries. Includes the sites section.'),
  cursor: cursorInput.describe('sites.next_cursor from the previous page. Repeat the other arguments unchanged.'),
});

const text = z.string().nullable();
const outcomeList = z.strictObject({ total: z.number().int(), items: z.array(outcomeSchema) });

const outputSchema = z.strictObject({
  ...summaryShape,
  ...dataDateShape,
  replaced_id: text.describe('The old ID you asked for, if the registry has replaced it with nct_id.'),
  completion_date: text,
  design: designSchema,
  sponsor_class: text,
  has_results: z.boolean(),
  results_note: text,
  untrusted_text: z
    .strictObject({
      ...summaryTextShape,
      official_title: text,
      acronym: text,
      summary: text,
      why_stopped: text,
      collaborators: z.array(z.string()),
      arms: z
        .strictObject({
          total: z.number().int(),
          items: z.array(
            z.strictObject({ label: text, type: text, description: text, interventions: z.array(z.string()) }),
          ),
        })
        .nullable(),
      primary_outcomes: outcomeList.nullable(),
      secondary_outcomes: outcomeList.nullable(),
    })
    .describe(`${UNTRUSTED} A null section was not requested.`),
  sites: z
    .strictObject({
      total: z.number().int().describe('Sites matching site_country, or all sites.'),
      countries: z.array(countryCountSchema).describe('All site countries of this trial.'),
      items: z.array(
        z.strictObject({
          country: text,
          status: text.describe('Status of this site. null when the registry does not state it.'),
          untrusted_text: z.strictObject({ facility: text, city: text, state: text }),
        }),
      ),
      next_cursor: text,
    })
    .nullable()
    .describe('null when not requested.'),
});

export function registerGetTrial(server: McpServer, source: TrialsSource): void {
  server.registerTool(
    'get_trial',
    {
      title: 'Get trial details',
      description:
        'Get one trial by NCT ID: purpose, status, dates, design, sponsor, arms, outcome measures and, on request, sites. ' +
        'Does not include eligibility rules (use get_eligibility) or result data (follow url when has_results is true). ' +
        'To compare several trials, use compare_trials.',
      inputSchema,
      outputSchema,
      annotations: READ_ONLY,
    },
    ({ nct_id, include, site_country, cursor }, ctx) =>
      respond(ctx.mcpReq.signal, async () => {
        const requested = canonicalId(nct_id);
        const wantsSites = include.includes('sites') || site_country !== undefined || cursor !== undefined;
        const wantsArms = include.includes('arms');
        const wantsOutcomes = include.includes('outcomes');

        const study = await source.getStudy(
          requested,
          [
            'overview',
            ...(wantsArms ? (['arms'] as const) : []),
            ...(wantsOutcomes ? (['outcomes'] as const) : []),
            ...(wantsSites ? (['sites'] as const) : []),
          ],
          ctx.mcpReq.signal,
        );
        const { protocolSection: record } = study;
        const summary = summaryOf(study);
        const arms = record.armsInterventionsModule?.armGroups;
        const hasResults = study.hasResults ?? false;
        const outcomes = (list: NonNullable<typeof record.outcomesModule>['primaryOutcomes']) => ({
          total: list?.length ?? 0,
          items: capped(list, outcomeOf),
        });

        return {
          ...summary,
          ...dataDateOf([study]),
          replaced_id: replacedId(requested, summary.nct_id),
          completion_date: record.statusModule?.completionDateStruct?.date ?? null,
          design: designOf(study),
          sponsor_class: record.sponsorCollaboratorsModule?.leadSponsor?.class ?? null,
          has_results: hasResults,
          results_note: hasResults
            ? 'Results are posted on the source page. This tool does not read them, so do not state any.'
            : null,
          untrusted_text: {
            ...summaryTextOf(study),
            official_title: textOrNull(record.identificationModule.officialTitle, 600),
            acronym: textOrNull(record.identificationModule.acronym),
            summary: textOrNull(record.descriptionModule?.briefSummary, 3000),
            why_stopped: textOrNull(record.statusModule?.whyStopped),
            collaborators: cappedNames(
              record.sponsorCollaboratorsModule?.collaborators?.map((c) => c.name ?? ''),
            ),
            arms: wantsArms
              ? {
                  total: arms?.length ?? 0,
                  items: capped(
                    arms,
                    (arm) => ({
                      label: textOrNull(arm.label),
                      type: arm.type ?? null,
                      description: textOrNull(arm.description, 500),
                      interventions: cappedNames(arm.interventionNames),
                    }),
                    MAX_ARMS,
                  ),
                }
              : null,
            primary_outcomes: wantsOutcomes ? outcomes(record.outcomesModule?.primaryOutcomes) : null,
            secondary_outcomes: wantsOutcomes ? outcomes(record.outcomesModule?.secondaryOutcomes) : null,
          },
          sites: wantsSites ? sitesPage(study, site_country, cursor) : null,
        };
      }),
  );
}

function sitesPage(study: Study, country: string | undefined, cursor: string | undefined) {
  const wanted = country?.trim().toLowerCase();
  const matching = (study.protocolSection.contactsLocationsModule?.locations ?? []).filter(
    (site) => wanted === undefined || site.country?.toLowerCase() === wanted,
  );
  // The count is part of the fingerprint, so a cursor fails if the record changed between pages.
  const request = ['sites', study.protocolSection.identificationModule.nctId, wanted ?? null, matching.length];
  const start =
    cursor === undefined ? 0 : decodeCursor(cursor, request, z.object({ offset: z.number().int().min(0) })).offset;
  const end = start + SITES_PER_PAGE;
  return {
    total: matching.length,
    countries: siteCountries(study),
    items: matching.slice(start, end).map((site) => ({
      country: site.country ?? null,
      status: site.status ?? null,
      untrusted_text: {
        facility: textOrNull(site.facility),
        city: textOrNull(site.city),
        state: textOrNull(site.state),
      },
    })),
    next_cursor: end < matching.length ? encodeCursor(request, { offset: end }) : null,
  };
}
