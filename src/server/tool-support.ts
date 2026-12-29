import type { CallToolResult } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { TrialsError } from '../ctgov/errors.js';
import { normalizeNctId } from '../ctgov/nct-id.js';

export const READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: true };

export const nctIdInput = z
  .string()
  .regex(/^[Nn][Cc][Tt]\d{8}$/, 'must be "NCT" followed by 8 digits, for example NCT04280705')
  .describe('ClinicalTrials.gov ID: "NCT" plus 8 digits.');

export const cursorInput = z
  .string()
  .max(2000)
  .optional()
  .describe('next_cursor from the previous page. Repeat the other arguments unchanged.');

export function canonicalId(input: string): string {
  const id = normalizeNctId(input);
  if (id === undefined) throw new TrialsError('invalid_request', `"${input}" is not an NCT ID.`);
  return id;
}

/** The ID the caller used, when the registry has since replaced it; otherwise null. */
export function replacedId(requested: string, current: string): string | null {
  return requested === current ? null : requested;
}

/**
 * Runs a tool. Expected failures become results the model can read and act on. Anything else is a
 * bug: it is logged, and the model gets no internal details.
 */
export async function respond<T extends Record<string, unknown>>(
  signal: AbortSignal,
  run: () => Promise<T>,
): Promise<{ structuredContent: T; content: CallToolResult['content'] } | (CallToolResult & { isError: true })> {
  try {
    const output = await run();
    return { structuredContent: output, content: [{ type: 'text', text: JSON.stringify(output) }] };
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof TrialsError) return failure(error.message);
    console.error('Unexpected error in a tool:', error);
    return failure('Internal error in clinicaltrials-mcp. Retrying will not help; tell the user.');
  }
}

function failure(text: string): CallToolResult & { isError: true } {
  return { content: [{ type: 'text', text }], isError: true };
}
