import { t } from '@app/lib/i18n';
import { cn } from '@ui/utils/classname';
import { Show } from 'solid-js';
import { attentionLabelKey } from '../../core/session-attention';
import { useConversationRow } from './context';

/** "Needs you" or "Stopped" and the unread count, after the title. */
export function ConversationRowAttention() {
  const row = useConversationRow();
  const label = () => {
    const key = row.attention && attentionLabelKey(row.attention.state);
    return key ? t(key) : '';
  };
  const unread = () => row.attention?.unread ?? 0;
  return (
    <Show when={label() || unread() > 0}>
      <span
        class="pointer-events-none flex shrink-0 items-center gap-1 text-xs"
        data-attention={row.attention?.state}
      >
        <Show when={label()}>
          <span
            class={cn(
              'whitespace-nowrap',
              row.attention?.state === 'needs_you'
                ? 'rounded-full bg-accent px-1.5 font-medium text-on-accent'
                : 'text-ink-muted'
            )}
          >
            {label()}
          </span>
        </Show>
        <Show when={unread() > 0}>
          <span
            class="min-w-4 rounded-full bg-accent/15 px-1 text-center text-[10px] leading-4 font-medium text-accent tabular-nums"
            aria-label={`${unread()} unread`}
          >
            {unread()}
          </span>
        </Show>
      </span>
    </Show>
  );
}
