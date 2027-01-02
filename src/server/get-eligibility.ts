import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { TrialsSource } from '../ctgov/source.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import { cleanUntrusted } from './text.js';
import { canonicalId, cursorInput, nctIdInput, READ_ONLY, replacedId, respond } from './tool-support.js';
import { dataDateOf, dataDateShape, eligibilityOf, eligibilityShape, summaryOf, textOrNull, UNTRUSTED } from './trial-output.js';

const PAGE_CHARS = 6000;
const text = z.string().nullable();

const outputSchema = z.strictObject({
  nct_id: z.string(),
  url: z.string().describe('Source page. Cite this.'),
  replaced_id: text.describe('The old ID you asked for, if the registry has replaced it with nct_id.'),
  status: text,
  ...dataDateShape,
  ...eligibilityShape,
  note: z.string(),
  next_cursor: text.describe('Not null when the criteria continue. Read every page before drawing conclusions.'),
  untrusted_text: z
    .strictObject({ title: text, sex_details: text, criteria: text })
    .describe(`${UNTRUSTED} criteria is the original wording of the inclusion and exclusion rules.`),
});

export function registerGetEligibility(server: McpServer, source: TrialsSource): void {
  server.registerTool(
    'get_eligibility',
    {
      title: 'Get eligibility criteria',
      description:
        'Get who can join one trial: age limits, sex, healthy volunteers, and the full inclusion and exclusion criteria. ' +
        'Use it for any question about whether a kind of patient may take part. It does not decide whether a person qualifies.',
      inputSchema: z.strictObject({ nct_id: nctIdInput, cursor: cursorInput }),
      outputSchema,
      annotations: READ_ONLY,
    },
    ({ nct_id, cursor }, ctx) =>
      respond(ctx.mcpReq.signal, async () => {
        const requested = canonicalId(nct_id);
        const study = await source.getStudy(requested, ['eligibility', 'criteria'], ctx.mcpReq.signal);
        const { nct_id: current, url, status } = summaryOf(study);
        const eligibility = study.protocolSection.eligibilityModule;
        const criteria = cleanUntrusted(eligibility?.eligibilityCriteria ?? '');

        // The text is part of the fingerprint, so a cursor fails if the criteria changed between pages.
        const request = ['eligibility', current, criteria];
        const start =
          cursor === undefined
            ? 0
            : decodeCursor(cursor, request, z.object({ offset: z.number().int().min(0) })).offset;
        const end = pageEnd(criteria, start);

        return {
          nct_id: current,
          url,
          replaced_id: replacedId(requested, current),
          status,
          ...dataDateOf([study]),
          ...eligibilityOf(study),
          note: 'Only the study team can confirm whether a person qualifies.',
          next_cursor: end < criteria.length ? encodeCursor(request, { offset: end }) : null,
          untrusted_text: {
            title: textOrNull(study.protocolSection.identificationModule.briefTitle),
            sex_details: textOrNull(eligibility?.genderDescription, 1000),
            criteria: criteria === '' ? null : criteria.slice(start, end),
          },
        };
      }),
  );
}

/** Ends a page at a line break where possible, so that a rule is not split in two. */
function pageEnd(criteria: string, start: number): number {
  const limit = start + PAGE_CHARS;
  if (limit >= criteria.length) return criteria.length;
  const lineBreak = criteria.lastIndexOf('\n', limit);
  return lineBreak > start ? lineBreak + 1 : limit;
}
