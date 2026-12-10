/** Links, subagents and running commands, read off a folded transcript. */

import type { FoldedMessage } from '@service-agent-fold/generated/types';

const LINK = /https?:\/\/[^\s<>()[\]"'`]+/g;
const OWN =
  /^https?:\/\/(localhost|127\.0\.0\.1|([\w-]+\.)?quewd\.com)([:/?]|$)/;

export function summarize(messages: FoldedMessage[]) {
  const outputs = new Set<string>();
  const sources = new Set<string>();
  const subagents: { title: string; status: string }[] = [];
  const background: string[] = [];

  for (const message of messages) {
    // Links the agent wrote; what a person pasted is not something it made.
    const fromAgent = message.author.kind === 'agent';
    for (const part of message.parts) {
      if (part.kind === 'text' && fromAgent) {
        for (const found of part.text.match(LINK) ?? []) {
          const url = found.replace(/[.,;:!?*]+$/, '');
          (OWN.test(url) ? outputs : sources).add(url);
        }
      }
      if (part.kind !== 'tool_use') continue;
      if (part.detail.kind === 'subagent')
        subagents.push({ title: part.detail.title, status: part.status });
      if (
        part.detail.kind === 'terminal' &&
        part.detail.command &&
        part.status === 'running'
      )
        background.push(part.detail.command);
    }
  }
  return {
    outputs: [...outputs],
    sources: [...sources],
    subagents,
    background,
  };
}
