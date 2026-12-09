import { t } from '@app/lib/i18n';
import PlayIcon from '@icon/system/fill/play-fill.svg';
import StopIcon from '@icon/system/fill/stop-fill.svg';
import { Button } from '@ui/components/Button';
import { Dropdown } from '@ui/components/Dropdown';
import { type JSX, Show } from 'solid-js';
import { TimerCount } from '../components/timer-count';
import { useTimeTracking } from '../context/time-tracking-context';
import { formatClock } from '../core/timer-clock';
import { createTimerActions } from './shared/timer-actions';

/**
 * Start timer in a desktop task's header. While this task is timed it shows
 * the live count and stops the timer.
 */
export function TaskTimerButton(props: {
  taskId: string;
  /** Show nothing until this task is timed (its Start lives in a menu). */
  onlyWhileTiming?: boolean;
}): JSX.Element {
  const capabilities = useTimeTracking();
  const timer = capabilities.runningTimer;
  const actions = createTimerActions(capabilities);
  const timingThis = () => timer.timer()?.taskId === props.taskId;
  const disabled = () => timer.busy() || timer.offline();
  // Until the running timer is known, Start would stop and save it.
  const startDisabled = () => disabled() || timer.pending();
  const offlineTooltip = () =>
    timer.offline() ? { content: t('timeTracking.timerOffline') } : undefined;

  return (
    <Show
      when={timingThis()}
      fallback={
        <Show when={!props.onlyWhileTiming}>
          <Button
            variant="secondary"
            size="sm"
            class="@max-[48rem]/split-header:gap-0"
            disabled={startDisabled()}
            aria-label={t('timeTracking.startTimer')}
            tooltip={
              offlineTooltip() ?? { content: t('timeTracking.startTimer') }
            }
            onClick={() => actions.start(props.taskId)}
          >
            <PlayIcon class="size-3 shrink-0" />
            {/* A narrow split keeps room for the task's name in the header. */}
            <span class="@max-[48rem]/split-header:hidden">
              {t('timeTracking.startTimer')}
            </span>
          </Button>
        </Show>
      }
    >
      <Button
        variant="secondary"
        size="sm"
        disabled={disabled()}
        tooltip={offlineTooltip()}
        aria-label={t('timeTracking.stopTimerCount', {
          count: formatClock(timer.seconds()),
        })}
        onClick={actions.stop}
      >
        <StopIcon class="size-3 shrink-0" />
        <TimerCount compact seconds={timer.seconds()} />
      </Button>
    </Show>
  );
}

/**
 * Start or stop timer as a row of a task's ⋯ menu, with the same rules as the
 * header button: disabled while busy or offline, Start waits for the running
 * timer to be known.
 */
export function TaskTimerMenuItem(props: {
  taskId: string;
  hint?: JSX.Element;
}): JSX.Element {
  const capabilities = useTimeTracking();
  const timer = capabilities.runningTimer;
  const actions = createTimerActions(capabilities);
  const timingThis = () => timer.timer()?.taskId === props.taskId;
  const disabled = () =>
    timer.busy() || timer.offline() || (!timingThis() && timer.pending());

  return (
    <Dropdown.Item
      disabled={disabled()}
      onSelect={() =>
        timingThis() ? actions.stop() : actions.start(props.taskId)
      }
    >
      <Show
        when={timingThis()}
        fallback={<PlayIcon class="size-3.5 shrink-0" />}
      >
        <StopIcon class="size-3.5 shrink-0" />
      </Show>
      <span class="flex-1 truncate">
        {timingThis()
          ? t('timeTracking.stopTimerCount', {
              count: formatClock(timer.seconds()),
            })
          : t('timeTracking.startTimer')}
      </span>
      {props.hint}
    </Dropdown.Item>
  );
}
