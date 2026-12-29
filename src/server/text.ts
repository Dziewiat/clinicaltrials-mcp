// Characters that are invisible or reorder text, and so can hide content from a human reader:
// control characters (except tab and newline), soft hyphen, zero-width and bidirectional marks,
// and the Unicode "tag" block.
const HIDDEN =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u{E0000}-\u{E007F}]/gu;

/**
 * Cleans third-party text. This removes hidden content; it does not, and cannot, remove
 * instructions written in plain sight.
 */
export function cleanUntrusted(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(HIDDEN, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!<>~|])/g, '$1') // the API returns escaped Markdown
    .replace(/<!--[\s\S]*?(-->|$)/g, '')
    .trim();
}

/** Cleans text and shortens it to `max` characters, saying so when it does. */
export function capUntrusted(value: string, max: number): string {
  const text = cleanUntrusted(value);
  if (text.length <= max) return text;
  return `${text.slice(0, max).trimEnd()} [shortened: ${String(text.length - max)} more characters on the source page]`;
}
