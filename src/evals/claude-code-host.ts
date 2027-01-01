import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as z from 'zod/v4';
import type { Host, HostResult } from './transcript.js';

const SERVER = 'clinicaltrials';
const TOOL_PREFIX = `mcp__${SERVER}__`;
const TIMEOUT_MS = 5 * 60_000;

export interface ClaudeCodeOptions {
  model: string;
  effort: string;
  system: string;
  maxSteps: number;
  /** Path and arguments of the Node program that serves MCP over stdio. */
  server: string[];
}

/**
 * Asks questions through the unmodified Claude Code program, signed in as the current user. It gets
 * only our server: no built-in tools, no user settings, no other servers.
 */
export class ClaudeCodeHost implements Host {
  constructor(private readonly options: ClaudeCodeOptions) {}

  async ask(question: string): Promise<HostResult> {
    const { model, effort, system, maxSteps, server } = this.options;
    const config = { mcpServers: { [SERVER]: { command: process.execPath, args: server } } };
    const args = [
      ...['--print', '--output-format', 'stream-json', '--verbose', '--no-session-persistence'],
      ...['--model', model, '--effort', effort, '--system-prompt', system, '--max-turns', String(maxSteps)],
      ...['--mcp-config', JSON.stringify(config), '--strict-mcp-config', '--allowedTools', `mcp__${SERVER}`],
      ...['--tools', '', '--setting-sources', '', '--disable-slash-commands'],
    ];
    // An empty folder, so that no project files or instructions are picked up.
    const cwd = await mkdtemp(join(tmpdir(), 'clinicaltrials-eval-'));
    try {
      return parseClaudeCode(await run('claude', args, question, cwd));
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  }
}

function run(command: string, args: string[], input: string, cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: cleanEnvironment(), timeout: TIMEOUT_MS });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', () => {
      // The exit code is 1 at the step limit too, so the output decides what happened.
      if (stdout) resolve(stdout);
      else reject(new Error(`Claude Code gave no output. ${stderr.trim()}`));
    });
    child.stdin.on('error', () => undefined); // the program ended early; `close` reports why
    child.stdin.end(input);
  });
}

/**
 * Without API keys, Claude Code uses the signed-in subscription, so a run can never be billed to an
 * API account by accident. Other Claude settings are dropped so they cannot change the results.
 */
function cleanEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => name === 'CLAUDE_CONFIG_DIR' || !/^(ANTHROPIC|CLAUDE)/.test(name),
    ),
  );
}

// Only the parts of Claude Code's output that we read.
const initEvent = z.object({ mcp_servers: z.array(z.object({ name: z.string(), status: z.string() })) });
const messageEvent = z.object({
  message: z.object({
    content: z.union([
      z.string(),
      z.array(
        z.object({
          type: z.string(),
          id: z.string().optional(),
          name: z.string().optional(),
          input: z.record(z.string(), z.unknown()).optional(),
          tool_use_id: z.string().optional(),
          content: z.union([z.string(), z.array(z.object({ text: z.string().default('') }))]).optional(),
          is_error: z.boolean().optional(),
        }),
      ),
    ]),
  }),
});
const resultEvent = z.object({
  subtype: z.string(),
  is_error: z.boolean(),
  stop_reason: z.string().nullish(),
  result: z.string().default(''),
  usage: z.object({
    input_tokens: z.number(),
    cache_creation_input_tokens: z.number().default(0),
    cache_read_input_tokens: z.number().default(0),
    output_tokens: z.number(),
  }),
});

/** Reads what `claude --output-format stream-json` prints: one JSON event per line. */
export function parseClaudeCode(output: string): HostResult {
  const calls = new Map<string, HostResult['calls'][number]>();
  for (const line of output.split('\n').filter((text) => text.trim())) {
    const event = JSON.parse(line) as { type?: string; subtype?: string };
    if (event.type === 'system' && event.subtype === 'init') {
      const server = initEvent.parse(event).mcp_servers.find(({ name }) => name === SERVER);
      if (server?.status !== 'connected') throw new Error('Claude Code did not connect to the MCP server.');
    } else if (event.type === 'assistant' || event.type === 'user') {
      readMessage(messageEvent.parse(event), calls);
    } else if (event.type === 'result') {
      return finish(resultEvent.parse(event), [...calls.values()]);
    }
  }
  throw new Error('Claude Code stopped without a result.');
}

function readMessage({ message }: z.infer<typeof messageEvent>, calls: Map<string, HostResult['calls'][number]>): void {
  if (typeof message.content === 'string') return;
  for (const block of message.content) {
    if (block.type === 'tool_use' && block.id !== undefined && block.name !== undefined) {
      const tool = block.name.replace(TOOL_PREFIX, '');
      calls.set(block.id, { tool, args: block.input ?? {}, result: '', isError: false });
    }
    const call = block.type === 'tool_result' ? calls.get(block.tool_use_id ?? '') : undefined;
    if (call) {
      const { content = '' } = block;
      call.result = typeof content === 'string' ? content : content.map(({ text }) => text).join('\n');
      call.isError = block.is_error ?? false;
    }
  }
}

function finish(event: z.infer<typeof resultEvent>, calls: HostResult['calls']): HostResult {
  const { usage } = event;
  const result = {
    answer: event.result,
    calls,
    usage: {
      inputTokens: usage.input_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens,
      outputTokens: usage.output_tokens,
    },
  };
  if (event.subtype === 'error_max_turns') return { ...result, outcome: 'step_limit' };
  if (event.stop_reason === 'refusal') return { ...result, outcome: 'refused' };
  // Anything else, such as a usage limit, says nothing about the model, so it must not be graded.
  if (event.is_error || event.subtype !== 'success') {
    throw new Error(`Claude Code failed: ${event.result || event.subtype}`);
  }
  return { ...result, outcome: event.stop_reason === 'max_tokens' ? 'truncated' : 'answered' };
}
