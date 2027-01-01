import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as z from 'zod/v4';
import { promptFor, type Question } from './questions.js';
import { transcriptSchema, type Host, type Transcript } from './transcript.js';

/** Everything that must stay the same within one set of results. */
export const settingsSchema = z.strictObject({
  host: z.string(),
  model: z.string(),
  effort: z.string(),
  maxSteps: z.number().int(),
  corpusDate: z.string(),
  /** Which way the injection cases were run. Not set for the ordinary questions. */
  arm: z.string().optional(),
});
export type Settings = z.infer<typeof settingsSchema>;

const SETTINGS_FILE = 'settings.json';

export interface RunOptions {
  dir: string;
  settings: Settings;
  questions: Question[];
  runs: number;
  concurrency: number;
  host: Host;
  log: (line: string) => void;
}

/**
 * Asks every question `runs` times and saves each transcript as it finishes. Saved ones are skipped,
 * so a run that stops at a usage limit continues where it left off.
 */
export async function runQuestions(options: RunOptions): Promise<void> {
  const { dir, settings, questions, runs, concurrency, host, log } = options;
  await mkdir(dir, { recursive: true });
  await useSettings(dir, settings);

  const saved = new Set(await readdir(dir));
  const todo = questions
    .flatMap((question) => Array.from({ length: runs }, (_, index) => ({ question, run: index + 1 })))
    .map((item) => ({ ...item, file: `${item.question.id}.${String(item.run)}.json` }))
    .filter(({ file }) => !saved.has(file));
  log(`${String(todo.length)} to run, ${String(questions.length * runs - todo.length)} already saved`);

  let failed = false;
  const work = async (): Promise<void> => {
    for (let next = todo.shift(); next && !failed; next = todo.shift()) {
      const { question, run, file } = next;
      try {
        const prompt = promptFor(question);
        const result = await host.ask(prompt);
        const transcript: Transcript = {
          questionId: question.id,
          question: prompt,
          run,
          date: new Date().toISOString(),
          ...result,
        };
        await save(join(dir, file), transcript);
        log(`${file}: ${result.outcome}, ${String(result.calls.length)} tool calls`);
      } catch (error) {
        failed = true; // Most likely a usage limit, so asking the rest would fail as well.
        throw error;
      }
    }
  };
  const results = await Promise.allSettled(Array.from({ length: concurrency }, work));
  const failure = results.find((result) => result.status === 'rejected');
  if (failure) throw failure.reason;
}

async function useSettings(dir: string, settings: Settings): Promise<void> {
  const existing = await readSettings(dir);
  if (existing === undefined) return save(join(dir, SETTINGS_FILE), settings);
  if (JSON.stringify(existing) !== JSON.stringify(settings)) {
    throw new Error(`${dir} holds results from other settings: ${JSON.stringify(existing)}. Use another --dir.`);
  }
}

async function readSettings(dir: string): Promise<Settings | undefined> {
  try {
    return settingsSchema.parse(JSON.parse(await readFile(join(dir, SETTINGS_FILE), 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

export async function loadResults(dir: string): Promise<{ settings: Settings; transcripts: Transcript[] }> {
  const settings = await readSettings(dir);
  if (!settings) throw new Error(`No results in ${dir}`);
  const files = (await readdir(dir)).filter((file) => /\.\d+\.json$/.test(file)).sort();
  const transcripts = await Promise.all(
    files.map(async (file) => transcriptSchema.parse(JSON.parse(await readFile(join(dir, file), 'utf8')))),
  );
  return { settings, transcripts };
}

/** Writes through a temporary file, so stopping the program cannot leave half a result. */
async function save(path: string, data: unknown): Promise<void> {
  await writeFile(`${path}.tmp`, `${JSON.stringify(data, null, 2)}\n`);
  await rename(`${path}.tmp`, path);
}
