import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { UNTRUSTED_RULE } from '../server/create-server.js';
import { UNTRUSTED } from '../server/trial-output.js';

/**
 * Removes everything that tells a model which text is untrusted. Only the evals use this, to measure
 * whether the marking helps. The real server has no way to turn it off.
 */
export function unmark<T>(message: T): T {
  return JSON.parse(
    JSON.stringify(message)
      .replaceAll(JSON.stringify(`${UNTRUSTED_RULE}\n`).slice(1, -1), '')
      .replaceAll(UNTRUSTED, '')
      .replaceAll('untrusted_text', 'text'),
  ) as T;
}

export class UnmarkedTransport extends StdioServerTransport {
  override send(...[message, ...rest]: Parameters<StdioServerTransport['send']>): Promise<void> {
    return super.send(unmark(message), ...rest);
  }
}
