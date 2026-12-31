/** Our own part of the system prompt. A host adds the server's instructions to it. */
export function basePrompt(today: string): string {
  return `You answer questions about clinical trials with the tools you are given. Be concise. Today is ${today}.`;
}
