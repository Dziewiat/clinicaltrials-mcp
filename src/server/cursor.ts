import { createHash } from 'node:crypto';
import * as z from 'zod/v4';
import { TrialsError } from '../ctgov/errors.js';

/** Short hash that ties a cursor to the request that produced it. */
function fingerprint(request: unknown): string {
  return createHash('sha256').update(JSON.stringify(request)).digest('base64url').slice(0, 12);
}

/**
 * Packs a page position into an opaque string. The registry accepts a page token from a different
 * search without complaint, so the cursor carries a fingerprint of the request it belongs to.
 */
export function encodeCursor(request: unknown, position: object): string {
  return Buffer.from(JSON.stringify({ request: fingerprint(request), position })).toString('base64url');
}

export function decodeCursor<T>(cursor: string, request: unknown, positionSchema: z.ZodType<T>): T {
  let decoded;
  try {
    decoded = z
      .object({ request: z.string(), position: positionSchema })
      .parse(JSON.parse(Buffer.from(cursor, 'base64url').toString()));
  } catch {
    throw new TrialsError(
      'invalid_request',
      'This cursor is not valid. Copy next_cursor exactly as it was returned, or leave cursor out to start from the first page.',
    );
  }
  if (decoded.request !== fingerprint(request)) {
    throw new TrialsError(
      'invalid_request',
      'This cursor belongs to a different request. Repeat the original arguments with it, or leave cursor out to start from the first page.',
    );
  }
  return decoded.position;
}
