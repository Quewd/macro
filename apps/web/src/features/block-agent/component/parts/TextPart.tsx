/** Prose from the user or the agent, rendered as static markdown. */

import { StaticMarkdown } from '@core/component/LexicalMarkdown/component/core/StaticMarkdown';
import { agentChatTheme } from '@core/component/LexicalMarkdown/theme';
import { createMemo, onCleanup, onMount } from 'solid-js';
import { hideIncompleteMacroXml } from './hideIncompleteQuewdXml';

export function TextPart(props: {
  text: string;
  inFlight?: boolean;
  /** Agent prose stays truncated after a stop, interruption, or reload. */
  hideIncompleteXml?: boolean;
  /**
   * Set what the prose mentions (documents, sessions, pull requests,
   * contacts) in the accent color, as people mentions already are, so an
   * agent's references stand out from its text.
   */
  accentMentions?: boolean;
  observeRender?: (element: HTMLElement) => (() => void) | undefined;
  /** An agent reply: reads at 16px/28px, as ChatGPT and Claude set theirs. */
  reply?: boolean;
}) {
  // Memoized so an `inFlight` flip that leaves the text unchanged does not
  // rebuild the markdown DOM and reload its images.
  const markdown = createMemo(() =>
    props.inFlight || props.hideIncompleteXml
      ? hideIncompleteMacroXml(props.text)
      : props.text
  );
  let content!: HTMLDivElement;
  onMount(() => {
    const stop = props.observeRender?.(content);
    if (stop) onCleanup(stop);
  });

  return (
    // `chat-markdown-container` is the overflow host for KaTeX display math
    // (see index.css).
    <div
      ref={content}
      class="chat-markdown-container whitespace-pre-wrap wrap-break-word max-w-full"
      classList={{
        '[&_[data-mention]]:text-accent': props.accentMentions,
        'text-[16px] leading-7': props.reply,
        // On a phone iQ answers in bubbles, as ChatGPT's Atlas does (Eric
        // 2026-12-21); other chats keep plain full-width replies.
        'touch:in-data-fades-at-top:w-fit touch:in-data-fades-at-top:max-w-[86%] touch:in-data-fades-at-top:rounded-[22px] touch:in-data-fades-at-top:bg-ink/8 touch:in-data-fades-at-top:px-4 touch:in-data-fades-at-top:py-2.5 touch:in-data-fades-at-top:leading-[23px]':
          props.reply,
        'text-base': !props.reply,
      }}
    >
      <StaticMarkdown
        // A streamed reply re-renders only its growing end.
        sections
        markdown={markdown()}
        theme={agentChatTheme}
        target="internal"
        // Keep resolved mentions visible across stream reparses and completion.
        lazy={false}
      />
    </div>
  );
}
