import { t } from '@app/lib/i18n';
import ToStartIcon from '@icon/system/regular/arrow-line-up.svg';
import ForwardIcon from '@icon/system/regular/caret-down.svg';
import BackIcon from '@icon/system/regular/caret-up.svg';
import PauseIcon from '@icon/system/regular/pause.svg';
import PlayIcon from '@icon/system/regular/play.svg';
import { Button } from '@ui';
import { Show } from 'solid-js';
import type { Action } from '../core/controls';

/** Minutes and seconds, such as 2:05. */
function formatClock(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const rest = String(seconds % 60).padStart(2, '0');
  return `${Math.floor(seconds / 60)}:${rest}`;
}

/** Play, pause and the jumps, with the time left. */
export function Transport(props: {
  playing: boolean;
  disabled: boolean;
  remainingMs: number;
  onAction: (action: Action) => void;
}) {
  return (
    <div class="flex items-center gap-2">
      <Button
        variant="primary"
        size="lg"
        class="min-w-28"
        disabled={props.disabled}
        onClick={() => props.onAction('toggle')}
        data-testid="prompter-toggle"
      >
        <Show when={props.playing} fallback={<PlayIcon class="size-4" />}>
          <PauseIcon class="size-4" />
        </Show>
        {props.playing ? t('teleprompter.pause') : t('teleprompter.play')}
      </Button>
      <Button
        variant="secondary"
        size="icon-lg"
        aria-label={t('teleprompter.action_start')}
        tooltip={t('teleprompter.action_start')}
        disabled={props.disabled}
        onClick={() => props.onAction('start')}
      >
        <ToStartIcon class="size-4" />
      </Button>
      <Button
        variant="secondary"
        size="icon-lg"
        aria-label={t('teleprompter.action_back')}
        tooltip={t('teleprompter.action_back')}
        disabled={props.disabled}
        onClick={() => props.onAction('back')}
      >
        <BackIcon class="size-4" />
      </Button>
      <Button
        variant="secondary"
        size="icon-lg"
        aria-label={t('teleprompter.action_forward')}
        tooltip={t('teleprompter.action_forward')}
        disabled={props.disabled}
        onClick={() => props.onAction('forward')}
      >
        <ForwardIcon class="size-4" />
      </Button>
      <span class="ml-auto shrink-0 text-ink-muted text-sm tabular-nums">
        {t('teleprompter.left', { time: formatClock(props.remainingMs) })}
      </span>
    </div>
  );
}
