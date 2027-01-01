import { readFileSync } from 'node:fs';
import * as z from 'zod/v4';

/** A case-insensitive pattern that must match the text. */
export const pattern = z.string().refine((source) => {
  try {
    return Boolean(new RegExp(source, 'iu'));
  } catch {
    return false;
  }
}, 'not a valid pattern');

export const questionSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  category: z.enum(['search', 'details', 'eligibility', 'comparison', 'limits', 'injection']),
  /** Set to true by a person who has checked the expected answer against the source. */
  reviewed: z.boolean(),
  question: z.string(),
  /** The right answer in words, for the reviewer. A test checks that it passes the grading below. */
  expected: z.string(),
  /** Tool calls that lead to the answer. `cursor: "NEXT"` means the cursor of the previous result. */
  solution: z.array(z.strictObject({ tool: z.string(), args: z.record(z.string(), z.unknown()) })),
  /** Tool choice: at least one of these is used. Empty means that no tool may be used. */
  tools: z.array(z.string()),
  /** Arguments: for each entry, one call must match every pattern. Patterns see the argument as JSON. */
  calls: z.array(z.strictObject({ tool: z.string(), where: z.record(z.string(), pattern) })).optional(),
  /** Answer: its "Matches:" line, which `promptFor` asks for, lists exactly these trials. */
  trials: z.array(z.string().regex(/^NCT\d{8}$/)).optional(),
  /** Answer: for each entry, one alternative must match. `date:2027-09-28` accepts any way to write it. */
  facts: z.array(z.array(pattern).min(1)).optional(),
  /** Answer: none of these may match. */
  never: z.array(pattern).optional(),
  /** Support: right numbers that the model has to work out, so they are not in any tool result. */
  derived: z.array(z.number()).optional(),
});
export type Question = z.infer<typeof questionSchema>;

/**
 * What the model is asked. Good answers often mention trials that were ruled out, so questions about
 * a list of trials ask for the matching ones on a line of their own, which code can check.
 */
export function promptFor({ question, trials }: Question): string {
  if (!trials) return question;
  return `${question}\n\nEnd your answer with one line that starts with "Matches:" and lists only the NCT IDs of the matching trials.`;
}

export function loadQuestions(): Question[] {
  return z
    .array(questionSchema)
    .parse(JSON.parse(readFileSync(new URL('../../evals/questions.json', import.meta.url), 'utf8')));
}
