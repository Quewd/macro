import { cn } from '@ui';
import { type ParentProps, Show } from 'solid-js';
import { match } from 'ts-pattern';
import type { ChatUsage } from '../core/chat-usage';

/** How much of the ring is filled: all of it once AI is out. */
const filled = (usage: ChatUsage) =>
  usage.level === 'out'
    ? 100
    : Math.min(100, Math.max(0, Math.round(usage.percent)));

/**
 * The month's AI usage as a blue ring around the person's photo. It turns to
 * the warning and then the failure color as it runs out. Without usage (still
 * loading, or an unmetered plan) the photo stands alone in the same space.
 */
export function UsageRing(
  props: ParentProps<{ usage: ChatUsage | undefined; class?: string }>
) {
  return (
    <span
      class={cn(
        'relative flex shrink-0 items-center justify-center p-[3.5px]',
        props.class
      )}
    >
      {props.children}
      <Show when={props.usage}>
        {(usage) => (
          <svg
            viewBox="0 0 36 36"
            class={cn(
              'pointer-events-none absolute inset-0 size-full -rotate-90',
              match(usage().level)
                .with('ok', () => 'text-accent')
                .with('low', () => 'text-warning')
                .with('out', () => 'text-failure')
                .exhaustive()
            )}
            data-usage-level={usage().level}
            data-usage-percent={filled(usage())}
            aria-hidden="true"
          >
            <circle
              cx="18"
              cy="18"
              r="16.75"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              class="opacity-30"
            />
            <Show when={filled(usage()) > 0}>
              <circle
                cx="18"
                cy="18"
                r="16.75"
                fill="none"
                stroke="currentColor"
                stroke-width="2.5"
                stroke-linecap="round"
                pathLength="100"
                stroke-dasharray={`${filled(usage())} 100`}
                class="transition-[stroke-dasharray] duration-300 motion-reduce:transition-none"
              />
            </Show>
          </svg>
        )}
      </Show>
    </span>
  );
}
