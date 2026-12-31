import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { onTestFinished } from 'vitest';

export const PROGRAM = [
  '--import',
  new URL('./offline.mjs', import.meta.url).href,
  fileURLToPath(new URL('../../dist-test/main.js', import.meta.url)),
];

/** Collects a stream and lets a test wait for text to appear in it. */
export class Output {
  text = '';
  private readonly listeners = new Set<() => void>();

  constructor(stream: NodeJS.ReadableStream) {
    stream.on('data', (chunk: Buffer) => {
      this.text += chunk.toString();
      for (const listener of this.listeners) listener();
    });
  }

  waitFor(pattern: RegExp): Promise<RegExpExecArray> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for ${String(pattern)} in: ${this.text}`));
      }, 5000);
      const check = () => {
        const match = pattern.exec(this.text);
        if (!match) return;
        clearTimeout(timer);
        this.listeners.delete(check);
        resolve(match);
      };
      this.listeners.add(check);
      check();
    });
  }
}

/** Starts the program, and stops it when the test ends. */
export function start(...args: string[]) {
  const child = spawn(process.execPath, [...PROGRAM, ...args], { stdio: 'pipe' });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  return { child, stdout: new Output(child.stdout), stderr: new Output(child.stderr), exit: exitCode(child) };
}

function exitCode(child: ChildProcess): Promise<number | null> {
  return new Promise((resolve) => child.once('exit', resolve));
}

/** Starts the HTTP server on a free port and returns its endpoint. */
export async function startHttp() {
  const program = start('--http', '--port', '0');
  const [, url = ''] = await program.stderr.waitFor(/Listening on (\S+)/);
  return { ...program, url };
}
