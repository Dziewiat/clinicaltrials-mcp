import * as z from 'zod/v4';

/** What happened when a model was asked one question. Saved whole, so it can be graded again later. */
export const transcriptSchema = z.object({
  questionId: z.string(),
  question: z.string(),
  run: z.number().int(),
  date: z.string(),
  outcome: z.enum(['answered', 'step_limit', 'truncated', 'refused']),
  answer: z.string(),
  calls: z.array(
    z.object({ tool: z.string(), args: z.record(z.string(), z.unknown()), result: z.string(), isError: z.boolean() }),
  ),
  usage: z.object({ inputTokens: z.number(), outputTokens: z.number() }),
});
export type Transcript = z.infer<typeof transcriptSchema>;

/** The part a host is responsible for. */
export type HostResult = Pick<Transcript, 'outcome' | 'answer' | 'calls' | 'usage'>;

/** Something that connects a model to our server and asks it a question. */
export interface Host {
  /** Rejects if the question could not be asked, for example at a usage limit. That is not a result. */
  ask(question: string): Promise<HostResult>;
}
