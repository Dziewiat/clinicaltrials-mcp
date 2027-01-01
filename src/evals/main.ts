import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { AnthropicProvider } from '../cli/anthropic-provider.js';
import { connectTools } from '../cli/mcp-tools.js';
import { basePrompt } from '../cli/prompt.js';
import { ClaudeCodeHost } from './claude-code-host.js';
import { loadCorpus } from './frozen-source.js';
import { LoopHost } from './loop-host.js';
import { loadQuestions } from './questions.js';
import { report } from './report.js';
import { loadResults, runQuestions } from './run.js';

const HELP = `Measures how well a model answers questions with this server, on saved trial data.

Usage:
  npm run evals -- run --dir <folder> [options]   ask the questions and save the transcripts
  npm run evals -- report --dir <folder>          grade saved transcripts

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
const SERVER = fileURLToPath(new URL('./server.js', import.meta.url));

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: 'string' },
      host: { type: 'string', default: 'claude-code' },
      model: { type: 'string', default: 'claude-opus-5-6' },
      runs: { type: 'string', default: '3' },
      only: { type: 'string' },
    },
  });
  const [command] = positionals;
  if (!values.dir || (command !== 'run' && command !== 'report')) throw new Error(HELP);

  const questions = loadQuestions();
  if (command === 'report') {
    const { settings, transcripts } = await loadResults(values.dir);
    process.stdout.write(report(questions, transcripts, settings));
    return;
  }

  const only = values.only?.split(',');
  const unknown = only?.filter((id) => !questions.some((question) => question.id === id)) ?? [];
  if (unknown.length > 0) throw new Error(`No such question: ${unknown.join(', ')}`);
  const runs = Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a whole number above 0.');

  const { model } = values;
  const { recordedAt: corpusDate } = loadCorpus();
  const { host, close } = await createHost(values.host, model, `${basePrompt(corpusDate)} ${SAMPLE_NOTE}`);
  try {
    await runQuestions({
      dir: values.dir,
      settings: {
        host: values.host,
        model,
        effort: values.host === 'loop' ? 'model default' : EFFORT,
        maxSteps: MAX_STEPS,
        corpusDate,
      },
      questions: questions.filter(({ id }) => !only || only.includes(id)),
      runs,
      concurrency: CONCURRENCY,
      host,
      log: (line) => {
        console.error(line);
      },
    });
  } finally {
    await close();
  }
}

async function createHost(name: string, model: string, system: string) {
  if (name === 'claude-code') {
    const host = new ClaudeCodeHost({ model, effort: EFFORT, system, maxSteps: MAX_STEPS, server: SERVER });
    return { host, close: () => Promise.resolve() };
  }
  if (name !== 'loop') throw new Error(`Unknown host: ${name}`);
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('Set the ANTHROPIC_API_KEY environment variable first.');
  const tools = await connectTools(SERVER);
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
