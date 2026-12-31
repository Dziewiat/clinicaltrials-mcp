import { execFileSync } from 'node:child_process';

/** Compiles the server once, so that integration tests run the real program, never a stale build. */
export default function setup(): void {
  const options = ['-p', 'tsconfig.build.json', '--outDir', 'dist-test', '--incremental'];
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', ...options], { stdio: 'inherit' });
}
