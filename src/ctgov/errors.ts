export type TrialsErrorCode = 'invalid_request' | 'not_found' | 'busy' | 'unavailable' | 'bad_response';

/** A failure whose message is written for the model: what happened, and what to do next. */
export class TrialsError extends Error {
  override readonly name = 'TrialsError';

  constructor(
    readonly code: TrialsErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
