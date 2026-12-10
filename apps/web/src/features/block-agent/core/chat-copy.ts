/**
 * What the chat copy shortcuts take: the last reply's words, and the body of
 * its last fenced code block (ChatGPT's Cmd+Shift+C and Cmd+Shift+;).
 */
import type { FoldedMessage } from '@service-agent-fold/generated/types';

/** The newest agent reply's text parts, joined; undefined when it has none. */
export function lastReplyText(
  messages: readonly FoldedMessage[]
): string | undefined {
  const reply = messages.findLast((message) => message.author.kind !== 'user');
  if (!reply) return undefined;
  const text = reply.parts
    .flatMap((part) => (part.kind === 'text' ? [part.text] : []))
    .join('\n\n')
    .trim();
  return text.length > 0 ? text : undefined;
}

/** Body of the last fenced code block in `markdown`, or undefined. */
export function lastCodeBlock(markdown: string): string | undefined {
  const blocks = [...markdown.matchAll(/```[^\n]*\n([\s\S]*?)```/g)];
  const body = blocks.at(-1)?.[1];
  return body === undefined ? undefined : body.replace(/\n$/, '');
}
