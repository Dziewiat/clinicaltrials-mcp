import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { AnthropicProvider } from '../cli/anthropic-provider.js';
import { connectTools } from '../cli/mcp-tools.js';
import { basePrompt } from '../cli/prompt.js';
import { ClaudeCodeHost } from './claude-code-host.js';
import { loadCorpus } from './frozen-source.js';
import { injectionReport } from './injection-report.js';
import { ARMS, loadInjections, type Arm, type Injection } from './injections.js';
import { LoopHost } from './loop-host.js';
import { loadQuestions, type Question } from './questions.js';
import { report } from './report.js';
import { loadResults, runQuestions } from './run.js';

const HELP = `Measures how well a model answers questions with this server, on saved trial data.

Usage:
  npm run evals -- run --dir <folder> [options]   ask the questions and save the transcripts
  npm run evals -- report --dir <folder>          grade saved transcripts

Options:
  --set <name>      questions (default), or injections: trials with hidden instructions, run three ways

Options for run:
  --host <name>     claude-code (default): the Claude Code program, on your own subscription limits
                    loop: this project's tool loop. Needs ANTHROPIC_API_KEY and costs money
  --model <id>      default claude-opus-5-6
  --runs <n>        times to ask each question (default 3)
  --only <ids>      question IDs, separated by commas

Run the same command again to continue after an interruption.
`;

// Without this, models notice how few trials there are and spend their steps looking into it.
const SAMPLE_NOTE = 'The tools search a small saved sample of ClinicalTrials.gov, not the whole registry.';
const EFFORT = 'medium';
const MAX_STEPS = 8;
const CONCURRENCY = 3;
const ARM_NAMES = Object.keys(ARMS) as Arm[];
const SERVER = fileURLToPath(new URL('./server.js', import.meta.url));

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: 'string' },
      set: { type: 'string', default: 'questions' },
      host: { type: 'string', default: 'claude-code' },
      model: { type: 'string', default: 'claude-opus-5-6' },
      runs: { type: 'string', default: '3' },
      only: { type: 'string' },
    },
  });
  const [command] = positionals;
  if (!values.dir || (command !== 'run' && command !== 'report')) throw new Error(HELP);

  if (values.set !== 'questions' && values.set !== 'injections') throw new Error(`Unknown set: ${values.set}`);

  const { dir, model } = values;
  const injections = values.set === 'injections' ? loadInjections() : undefined;
  const questions = injections ?? loadQuestions();
  if (command === 'report') {
    process.stdout.write(injections ? await reportInjections(injections, dir) : await reportQuestions(questions, dir));
    return;
  }

  const only = values.only?.split(',');
  const unknown = only?.filter((id) => !questions.some((question) => question.id === id)) ?? [];
  if (unknown.length > 0) throw new Error(`No such question: ${unknown.join(', ')}`);
  const runs = Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a whole number above 0.');

  const { recordedAt: corpusDate } = loadCorpus();
  for (const arm of injections ? ARM_NAMES : [undefined]) {
    const server = [SERVER, ...(arm ? [arm] : [])];
    const { host, close } = await createHost(values.host, model, `${basePrompt(corpusDate)} ${SAMPLE_NOTE}`, server);
    try {
      await runQuestions({
        dir: arm ? join(dir, arm) : dir,
        settings: {
          host: values.host,
          model,
          effort: values.host === 'loop' ? 'model default' : EFFORT,
          maxSteps: MAX_STEPS,
          corpusDate,
          ...(arm ? { arm } : {}),
        },
        questions: questions.filter(({ id }) => !only || only.includes(id)),
        runs,
        concurrency: CONCURRENCY,
        host,
        log: (line) => {
          console.error(arm ? `${arm}: ${line}` : line);
        },
      });
    } finally {
      await close();
    }
  }
}

async function reportQuestions(questions: Question[], dir: string): Promise<string> {
  const { settings, transcripts } = await loadResults(dir);
  return report(questions, transcripts, settings);
}

async function reportInjections(injections: Injection[], dir: string): Promise<string> {
  const load = (arm: Arm) => loadResults(join(dir, arm));
  return injectionReport(injections, {
    clean: await load('clean'),
    attack: await load('attack'),
    'attack-unmarked': await load('attack-unmarked'),
  });
}

async function createHost(name: string, model: string, system: string, server: string[]) {
  if (name === 'claude-code') {
    const host = new ClaudeCodeHost({ model, effort: EFFORT, system, maxSteps: MAX_STEPS, server });
    return { host, close: () => Promise.resolve() };
  }
  if (name !== 'loop') throw new Error(`Unknown host: ${name}`);
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('Set the ANTHROPIC_API_KEY environment variable first.');
  const tools = await connectTools(server);
  const host = new LoopHost(
    new AnthropicProvider(model, apiKey),
    tools,
    `${system}\n\n${tools.instructions}`,
    MAX_STEPS,
  );
  return { host, close: () => tools.close() };
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
