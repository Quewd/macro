import { useFeatureFlag } from '@app/lib/analytics/posthog';
import { enableTimeTracking } from '@core/constant/featureFlags';
import { type JSX, Show, Suspense } from 'solid-js';
import { TimeTrackingProvider } from './time-tracking-provider';
import {
  TaskTimerButton as TaskTimerButtonView,
  TaskTimerMenuItem as TaskTimerMenuItemView,
} from './views/task-timer-button';

/** Start timer in a desktop task's header, behind `enable-time-tracking`. */
export function TaskTimerButton(props: {
  taskId: string;
  onlyWhileTiming?: boolean;
}): JSX.Element {
  const flag = useFeatureFlag(enableTimeTracking);
  return (
    <Show when={flag().enabled}>
      <Suspense>
        <TimeTrackingProvider>
          <TaskTimerButtonView
            taskId={props.taskId}
            onlyWhileTiming={props.onlyWhileTiming}
          />
        </TimeTrackingProvider>
      </Suspense>
    </Show>
  );
}

/** Start or stop timer in a task's ⋯ menu, behind `enable-time-tracking`. */
export function TaskTimerMenuItem(props: {
  taskId: string;
  hint?: JSX.Element;
}): JSX.Element {
  const flag = useFeatureFlag(enableTimeTracking);
  return (
    <Show when={flag().enabled}>
      <Suspense>
        <TimeTrackingProvider>
          <TaskTimerMenuItemView taskId={props.taskId} hint={props.hint} />
        </TimeTrackingProvider>
      </Suspense>
    </Show>
  );
}
