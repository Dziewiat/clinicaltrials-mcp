import { parseArgs } from 'node:util';
import Anthropic from '@anthropic-ai/sdk';
import { AnthropicProvider } from './anthropic-provider.js';
import { runToolLoop, type LoopEvent, type LoopResult } from './loop.js';
import { connectTools } from './mcp-tools.js';

const DEFAULT_MODEL = 'claude-haiku-5-5';
const DEFAULT_MAX_STEPS = 8;

const HELP = `Ask a question about clinical trials. Needs ANTHROPIC_API_KEY; every question costs money.

Usage:
  npm run chat -- "Which phase 3 asthma trials are recruiting in Poland?"

Options:
  --model <id>      Claude model to use (default ${DEFAULT_MODEL})
  --max-steps <n>   most model calls per question, 1 to 50 (default ${String(DEFAULT_MAX_STEPS)})
  --url <url>       use a running MCP server instead of starting one
`;

class UsageError extends Error {}

function readOptions() {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        model: { type: 'string', default: DEFAULT_MODEL },
        'max-steps': { type: 'string', default: String(DEFAULT_MAX_STEPS) },
        url: { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  const { values, positionals } = parsed;
  if (values.help) return null;

  const question = positionals.join(' ').trim();
  if (!question) throw new UsageError('Ask a question, in quotes.');
  const maxSteps = Number(values['max-steps']);
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 50) {
    throw new UsageError('--max-steps must be a whole number from 1 to 50.');
  }
  const url = values.url === undefined ? undefined : URL.parse(values.url);
  if (url === null) throw new UsageError(`Invalid --url: ${String(values.url)}`);
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new UsageError('Set the ANTHROPIC_API_KEY environment variable first.');
  return { question, maxSteps, url, apiKey, model: values.model };
}

function systemPrompt(serverInstructions: string): string {
  const today = new Date().toISOString().slice(0, 10);
  return `You answer questions about clinical trials with the tools you are given. Be concise. Today is ${today}.\n\n${serverInstructions}`;
}

/** The answer goes to stdout. Progress goes to stderr, so the answer can be piped to a file. */
function show(event: LoopEvent): void {
  if (event.type === 'text') process.stdout.write(event.text);
  else if (event.type === 'tool_call') console.error(`\n> ${event.call.name} ${JSON.stringify(event.call.input)}`);
  else if (event.result.isError) console.error(`\n> ${event.call.name} failed: ${event.result.text}`);
}

const PROBLEMS: Record<Exclude<LoopResult['outcome'], 'answered'>, string> = {
  step_limit: 'Stopped at the step limit before the model finished. There is no complete answer. Try --max-steps.',
  truncated: 'The model ran out of space, so the answer above is incomplete.',
  refused: 'The model declined to answer.',
};

async function main(): Promise<number> {
  const options = readOptions();
  if (!options) {
    process.stdout.write(HELP);
    return 0;
  }
  const stop = new AbortController();
  process.once('SIGINT', () => {
    stop.abort(new Error('Stopped.'));
  });

  const tools = await connectTools(options.url);
  try {
    const result = await runToolLoop({
      provider: new AnthropicProvider(options.model, options.apiKey),
      tools,
      system: systemPrompt(tools.instructions),
      question: options.question,
      maxSteps: options.maxSteps,
      onEvent: show,
      signal: stop.signal,
    });
    const { inputTokens, outputTokens } = result.usage;
    process.stdout.write('\n');
    console.error(
      `\n[${options.model}, ${String(result.steps)} model calls, ${String(inputTokens)} tokens in, ${String(outputTokens)} out]`,
    );
    if (result.outcome !== 'answered') {
      console.error(PROBLEMS[result.outcome]);
      return 1;
    }
    console.error('Not medical advice. Check the linked records.');
    return 0;
  } finally {
    await tools.close();
  }
}

function explain(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return 'The API rejected ANTHROPIC_API_KEY. Check the key.';
  return error instanceof Error ? error.message : String(error);
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(explain(error));
  if (error instanceof UsageError) console.error(`\n${HELP}`);
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
