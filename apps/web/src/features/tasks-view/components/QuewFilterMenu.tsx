import { useProjectSavedViews } from '@app/features/projects/context/project-saved-views-context';
import { useFeatureFlag } from '@app/lib/analytics/posthog';
import { t } from '@app/lib/i18n';
import { useNavigate } from '@app/lib/split-router';
import { tasksTimeRoute } from '@app/routes/routes';
import { enableTimeTracking } from '@core/constant/featureFlags';
import { fireAndForget } from '@core/util/fireAndForget';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import CheckIcon from '@icon/system/regular/check.svg';
import { Dropdown } from '@ui';
import { For, Show } from 'solid-js';
import { BUILT_IN_TASK_TABS, PROJECT_TABS } from '../constants';
import { isProjectTab, projectScopeForTab } from '../core/task-navigation';
import { useTasksView } from '../tasks-view-context';
import { useTasksTimeView } from '../time-view';
import type { TasksTab } from '../types';

type TimeView = 'week' | 'team';

/**
 * Quew's filters: whose tasks, projects, and time. Macro's task, project and
 * time views, kept as filters on the one task list.
 */
export function QuewFilterMenu() {
  const { state, setTab } = useTasksView();
  const projectViews = useProjectSavedViews();
  const timeView = useTasksTimeView();
  const navigate = useNavigate();
  const timeFlag = useFeatureFlag(enableTimeTracking);

  const value = () => {
    const time = timeView();
    if (time) return `time:${time}`;
    if (state.savedViewActive) return undefined;
    if (isProjectTab(state.tab) && projectViews?.selectedId()) return undefined;
    return `tab:${state.tab}`;
  };

  const choose = (choice: string) => {
    const [kind, id] = choice.split(':');
    if (kind === 'time') {
      fireAndForget(
        navigate({
          route: tasksTimeRoute,
          params: { timeView: id as TimeView },
        }),
        'quew-filter'
      );
      return;
    }
    const tab = id as TasksTab;
    if (isProjectTab(tab) && projectViews)
      projectViews.selectScope(projectScopeForTab(tab));
    else setTab(tab);
  };

  const Option = (props: { value: string; label: string }) => (
    <Dropdown.RadioItem value={props.value} closeOnSelect>
      <span class="flex-1 truncate">{props.label}</span>
      <Dropdown.ItemIndicator>
        <CheckIcon class="size-3.5 text-accent" />
      </Dropdown.ItemIndicator>
    </Dropdown.RadioItem>
  );

  return (
    <Dropdown placement="bottom-start">
      <Dropdown.Trigger
        size="icon-md"
        variant="ghost"
        aria-label={t('viewMenus.quewFilter')}
        tooltip={t('viewMenus.quewFilter')}
        data-quew-filter=""
      >
        <CaretDownIcon class="size-4" />
      </Dropdown.Trigger>
      <Dropdown.Content class="min-w-52 max-w-72">
        <Dropdown.RadioGroup value={value()} onChange={choose}>
          <Dropdown.Group>
            <Dropdown.GroupLabel>
              {t('viewMenus.quewTasks')}
            </Dropdown.GroupLabel>
            <For each={BUILT_IN_TASK_TABS}>
              {(tab) => <Option value={`tab:${tab.id}`} label={tab.label} />}
            </For>
          </Dropdown.Group>
          <Dropdown.Separator />
          <Dropdown.Group>
            <Dropdown.GroupLabel>{t('viewMenus.projects')}</Dropdown.GroupLabel>
            <For each={PROJECT_TABS}>
              {(tab) => <Option value={`tab:${tab.id}`} label={tab.label} />}
            </For>
          </Dropdown.Group>
          <Show when={timeFlag().enabled}>
            <Dropdown.Separator />
            <Dropdown.Group>
              <Dropdown.GroupLabel>
                {t('timeTracking.timeSection')}
              </Dropdown.GroupLabel>
              <Option value="time:week" label={t('timeTracking.myWeek')} />
              <Option value="time:team" label={t('timeTracking.team')} />
            </Dropdown.Group>
          </Show>
        </Dropdown.RadioGroup>
      </Dropdown.Content>
    </Dropdown>
  );
}
