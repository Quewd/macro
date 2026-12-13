import { children, type JSX, Show } from 'solid-js';

/** The row's end: its code link, then when the chat started, always last. */
export function ConversationRowStartTime(props: {
  time?: string;
  children?: JSX.Element;
}) {
  const code = children(() => props.children);
  return (
    <span class="pointer-events-none relative ml-auto flex shrink-0 items-center gap-1.5">
      <Show when={code.toArray().length}>
        <span class="pointer-events-auto flex size-4 items-center justify-center">
          {code()}
        </span>
      </Show>
      <Show when={props.time}>
        <span
          data-conversation-start-time=""
          class="whitespace-nowrap text-xs text-ink-extra-muted tabular-nums"
        >
          {props.time}
        </span>
      </Show>
    </span>
  );
}
