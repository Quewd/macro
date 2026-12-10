import { t } from '@app/lib/i18n';
import { cn } from '@ui';
import type { JSX } from 'solid-js';
import { formatWaiting, waitingClockHands } from '../core/waiting';
import { useWaitingNow } from '../primitives/waiting-clock';

/**
 * How long an unread row has waited: a small analog clock whose hands move
 * with the wait, and a count-up beside it. Reduced motion holds the hands.
 */
export function WaitingClock(props: { since: number; class?: string }) {
  const now = useWaitingNow();
  const elapsed = () => Math.max(0, now() - props.since);
  const hands = () => waitingClockHands(elapsed());
  const label = () => formatWaiting(elapsed());
  return (
    <span
      data-waiting-clock=""
      role="timer"
      aria-label={t('nav.waitingFor', { time: label() })}
      class={cn(
        'pointer-events-none flex shrink-0 items-center gap-1 text-xs text-accent tabular-nums',
        props.class
      )}
      style={
        {
          '--waiting-long': `${hands().long}deg`,
          '--waiting-short': `${hands().short}deg`,
        } as JSX.CSSProperties
      }
    >
      <svg viewBox="0 0 12 12" class="size-3 shrink-0" aria-hidden="true">
        <circle
          cx="6"
          cy="6"
          r="5.25"
          fill="none"
          stroke="currentColor"
          stroke-width="1.2"
        />
        <line
          x1="6"
          y1="6"
          x2="6"
          y2="3.75"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
          class="origin-center [transform-box:view-box] [transform:rotate(var(--waiting-short))] motion-reduce:[transform:rotate(300deg)]"
        />
        <line
          x1="6"
          y1="6"
          x2="6"
          y2="2"
          stroke="currentColor"
          stroke-width="1.1"
          stroke-linecap="round"
          class="origin-center [transform-box:view-box] [transform:rotate(var(--waiting-long))] motion-reduce:[transform:rotate(0deg)]"
        />
      </svg>
      <span aria-hidden="true">{label()}</span>
    </span>
  );
}
