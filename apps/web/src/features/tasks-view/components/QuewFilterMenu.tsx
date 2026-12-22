import { useQuickAccessCrmCompaniesQuery } from '@app/features/crm/crm-search';
import { useProjectSavedViews } from '@app/features/projects/context/project-saved-views-context';
import { clientsFromBrands } from '@app/features/quewd-data/model';
import { useQuewdItems } from '@app/features/quewd-data/queries';
import { useFeatureFlag } from '@app/lib/analytics/posthog';
import { t } from '@app/lib/i18n';
import { useNavigate } from '@app/lib/split-router';
import { tasksTimeRoute } from '@app/routes/routes';
import { enableTimeTracking } from '@core/constant/featureFlags';
import { fireAndForget } from '@core/util/fireAndForget';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import { Button, Dropdown } from '@ui';
import { CheckIcon, CloseIcon as XIcon } from '@ui/icons';
import { For, Show } from 'solid-js';
import { BUILT_IN_TASK_TABS, PROJECT_TABS } from '../constants';
import { isProjectTab, projectScopeForTab } from '../core/task-navigation';
import { useQuewClientFilter } from '../quew-client-filter';
import { useTasksView } from '../tasks-view-context';
import { useTasksTimeView } from '../time-view';
import type { TasksTab } from '../types';
import { useShowsQuewScope } from './QuewScopeBar';

type TimeView = 'week' | 'team';

/** Clients listed in the menu, recently opened first. */
const CLIENT_LIMIT = 8;

/**
 * Quew's filters: whose tasks (me or team), projects, due, client and time.
 * Quewd's task, project and time views, kept as filters on the one task list.
 */
export function QuewFilterMenu(props: {
  /** Off when the menu sits in the ⋯ menu; the chip stays in the row. */
  chip?: boolean;
}) {
  const { state, setState, setTab } = useTasksView();
  const showsQuewScope = useShowsQuewScope();
  const clientFilter = useQuewClientFilter();
  const { companies } = useQuickAccessCrmCompaniesQuery();
  const clients = () => companies().slice(0, CLIENT_LIMIT);
  const quewdBrands = useQuewdItems('brand');
  const quewdClients = () => clientsFromBrands(quewdBrands.items());
  const hasClients = () => clients().length > 0 || quewdClients().length > 0;

  const due = () =>
    state.dueDate?.type === 'overdue'
      ? 'overdue'
      : state.dueDate?.type === 'next_7_days'
        ? 'next_7_days'
        : 'any';
  const chooseDue = (choice: string) =>
    setState(
      'dueDate',
      choice === 'any'
        ? undefined
        : { type: choice as 'overdue' | 'next_7_days' }
    );
  const chooseClient = (value: string) => {
    if (!clientFilter) return;
    const quewd = quewdClients().find((item) => `quewd:${item.id}` === value);
    if (quewd) {
      clientFilter.setClient({ ...quewd, source: 'quewd' });
      return;
    }
    const company = companies().find((item) => item.id === value);
    clientFilter.setClient(
      company
        ? { id: company.id, name: company.name, source: 'crm' }
        : undefined
    );
  };
  const pickedValue = () => {
    const picked = clientFilter?.client();
    if (!picked) return 'all';
    return picked.source === 'quewd' ? `quewd:${picked.id}` : picked.id;
  };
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
    <>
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
              <Dropdown.GroupLabel>
                {t('viewMenus.projects')}
              </Dropdown.GroupLabel>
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
          {/* On legacy Quew's tabs, Late and Incomplete are the status
              filter's own: one control sets them, so they never disagree. */}
          <Show when={!showsQuewScope()}>
            <Dropdown.Separator />
            <Dropdown.RadioGroup value={due()} onChange={chooseDue}>
              <Dropdown.Group>
                <Dropdown.GroupLabel>
                  {t('viewMenus.quewDue')}
                </Dropdown.GroupLabel>
                <Option value="any" label={t('viewMenus.quewAnyTime')} />
                <Option value="overdue" label={t('viewMenus.quewLate')} />
                <Option
                  value="next_7_days"
                  label={t('viewMenus.quewThisWeek')}
                />
              </Dropdown.Group>
            </Dropdown.RadioGroup>
          </Show>
          <Show when={clientFilter && hasClients()}>
            <Dropdown.Separator />
            <Dropdown.RadioGroup value={pickedValue()} onChange={chooseClient}>
              <Dropdown.Group>
                <Dropdown.GroupLabel>
                  {t('viewMenus.quewClient')}
                </Dropdown.GroupLabel>
                <Option value="all" label={t('viewMenus.quewAllClients')} />
                <For each={clients()}>
                  {(company) => (
                    <Option value={company.id} label={company.name} />
                  )}
                </For>
              </Dropdown.Group>
              <Show when={quewdClients().length > 0}>
                <Dropdown.Group>
                  <Dropdown.GroupLabel>
                    {t('viewMenus.quewFromQuewd')}
                  </Dropdown.GroupLabel>
                  <For each={quewdClients()}>
                    {(client) => (
                      <Option
                        value={`quewd:${client.id}`}
                        label={client.name}
                      />
                    )}
                  </For>
                </Dropdown.Group>
              </Show>
            </Dropdown.RadioGroup>
          </Show>
        </Dropdown.Content>
      </Dropdown>
      <Show when={props.chip !== false}>
        <QuewClientChip />
      </Show>
    </>
  );
}

/** The picked client, as a chip that clears it. */
export function QuewClientChip() {
  const clientFilter = useQuewClientFilter();
  return (
    <Show when={clientFilter?.client()}>
      {(client) => (
        <Button
          size="sm"
          variant="ghost"
          class="max-w-48 gap-1"
          aria-label={t('viewMenus.quewAllClients')}
          tooltip={t('viewMenus.quewAllClients')}
          data-quew-client-chip=""
          onClick={() => clientFilter?.setClient(undefined)}
        >
          <span class="truncate">{client().name}</span>
          <XIcon class="size-3 shrink-0 text-ink-muted" />
        </Button>
      )}
    </Show>
  );
}
