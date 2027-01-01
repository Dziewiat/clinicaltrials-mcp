import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { TrialsError } from '../ctgov/errors.js';
import type { TrialsSource } from '../ctgov/source.js';
import { canonicalId, nctIdInput, READ_ONLY, replacedId, respond } from './tool-support.js';
import {
  capped,
  dataDateOf,
  dataDateShape,
  designOf,
  designSchema,
  eligibilityOf,
  eligibilityShape,
  outcomeOf,
  outcomeSchema,
  siteCountries,
  summaryOf,
  summaryShape,
  summaryTextOf,
  summaryTextShape,
  UNTRUSTED,
} from './trial-output.js';

const MAX_OUTCOMES = 5;

const outputSchema = z.strictObject({
  ...dataDateShape,
  trials: z.array(
    z.strictObject({
      ...summaryShape,
      replaced_id: z
        .string()
        .nullable()
        .describe('The old ID you asked for, if the registry has replaced it with nct_id.'),
      design: designSchema,
      ...eligibilityShape,
      site_count: z.number().int(),
      country_count: z.number().int(),
      has_results: z.boolean(),
      primary_outcome_count: z.number().int(),
      untrusted_text: z
        .strictObject({
          ...summaryTextShape,
          primary_outcomes: z.array(outcomeSchema).describe(`At most ${String(MAX_OUTCOMES)}.`),
        })
        .describe(UNTRUSTED),
    }),
  ),
  not_found: z.array(z.string()).describe('Requested IDs that are not in the registry. Tell the user about these.'),
});

export function registerCompareTrials(server: McpServer, source: TrialsSource): void {
  server.registerTool(
    'compare_trials',
    {
      title: 'Compare trials',
      description:
        'Get the same facts for 2 to 5 trials side by side: status, phase, size, dates, design, eligibility limits, ' +
        'sites and primary outcomes. Prefer this over several get_trial calls. It does not rank trials or say which is better.',
      inputSchema: z.strictObject({ nct_ids: z.array(nctIdInput).min(2).max(5) }),
      outputSchema,
      annotations: READ_ONLY,
    },
    ({ nct_ids }, ctx) =>
      respond(ctx.mcpReq.signal, async () => {
        const requested = [...new Set(nct_ids.map(canonicalId))];
        if (requested.length < 2) {
          throw new TrialsError('invalid_request', 'Give at least two different NCT IDs, or use get_trial for one.');
        }
        const studies = await source.getStudies(
          requested,
          ['overview', 'eligibility', 'primary_outcomes', 'countries'],
          ctx.mcpReq.signal,
        );

        const trials = [];
        const notFound: string[] = [];
        for (const id of requested) {
          const study = studies.find(({ protocolSection: { identificationModule: ids } }) =>
            [ids.nctId, ...(ids.nctIdAliases ?? [])].includes(id),
          );
          if (!study) {
            notFound.push(id);
            continue;
          }
          const summary = summaryOf(study);
          const countries = siteCountries(study);
          const outcomes = study.protocolSection.outcomesModule?.primaryOutcomes;
          trials.push({
            ...summary,
            replaced_id: replacedId(id, summary.nct_id),
            design: designOf(study),
            ...eligibilityOf(study),
            site_count: countries.reduce((sum, { sites }) => sum + sites, 0),
            country_count: countries.length,
            has_results: study.hasResults ?? false,
            primary_outcome_count: outcomes?.length ?? 0,
            untrusted_text: {
              ...summaryTextOf(study),
              primary_outcomes: capped(outcomes, outcomeOf, MAX_OUTCOMES),
            },
          });
        }
        if (trials.length === 0) {
          throw new TrialsError(
            'not_found',
            `None of these trials exist: ${notFound.join(', ')}. Check the IDs, or use search_trials to find them.`,
          );
        }
        return { ...dataDateOf(studies), trials, not_found: notFound };
      }),
  );
}
