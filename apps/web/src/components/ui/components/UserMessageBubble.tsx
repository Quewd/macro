import { cn } from '@ui/utils/classname';
import type { JSX } from 'solid-js';

/** Who sent a prompt, which decides the bubble's color. */
export type BubbleSender = 'me' | 'claude' | 'chatgpt' | 'other';

const tones: Record<BubbleSender, string> = {
  // Quewd azure, the brand's bright blue (Send's face), not the deep navy end.
  me: 'bg-(--quewd-brand-azure) text-on-accent',
  claude: 'bg-brand-claude-strong text-on-accent',
  // White in the dark theme, black in the light one.
  chatgpt:
    'bg-on-accent text-scrim [[data-theme-light=true]_&]:bg-scrim [[data-theme-light=true]_&]:text-on-accent',
  other: 'bg-ink/10 text-ink',
};

/** Shared user prompt bubble for the production chat and agent transcripts. */
export function UserMessageBubble(props: {
  sender?: BubbleSender;
  children: JSX.Element;
}) {
  return (
    <div
      data-user-message-bubble
      data-sender={props.sender ?? 'me'}
      class={cn(
        'relative ml-auto w-fit min-w-0 max-w-[85%] rounded-3xl px-4 py-2.5 whitespace-pre-wrap wrap-break-word [&_.md>:first-child]:mt-0! [&_.md>:last-child]:mb-0!',
        // Text, links and mentions all take the bubble's own ink.
        '[&_.md_*]:text-inherit! [&_a]:underline',
        tones[props.sender ?? 'me']
      )}
    >
      {props.children}
    </div>
  );
}
