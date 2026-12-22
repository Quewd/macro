import { useViewControlHotkeys, ViewSidebar } from '@app/components/view-shell';
import { ListHeaderSearch } from '@app/components/view-shell/ListHeader';
import { t } from '@app/lib/i18n';
import { MobileWebTitle } from '@components/app/mobile/mobile-web-menu-parts';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import ListIcon from '@icon/system/regular/list-bullets.svg';
import { Button } from '@ui';
import { CalendarIcon } from '@ui/icons';
import { createSignal, Show } from 'solid-js';
import { isProjectTab } from '../core/task-navigation';
import { useTasksView } from '../tasks-view-context';
import { useShowsQuewScope } from './QuewScopeBar';
import { TasksFilterDrawer } from './TasksFilterDrawer';

/**
 * Touch list controls; task views, projects, and saved views live in the
 * sidebar sheet.
 */
export function TasksMobileControls(props: {
  focusSearchResults?: () => void;
}) {
  const { state, setState } = useTasksView();
  const panel = useSplitPanelOrThrow();
  let focusSearch: (() => void) | undefined;
  // The open search field takes the row, so the title steps aside.
  const [searchOpen, setSearchOpen] = createSignal(false);
  // Legacy Quew's row keeps no search button: the filter sheet opens it.
  const quewScope = useShowsQuewScope();
  useViewControlHotkeys({
    scopeId: panel.splitHotkeyScope,
    enabled: panel.isPanelActive,
    search: {
      description: 'Search tasks',
      run: () => {
        focusSearch?.();
        return true;
      },
    },
  });

  return (
    <div class="relative flex min-h-10 min-w-0 flex-1 items-center justify-between gap-2">
      <MobileWebTitle hidden={searchOpen() || Boolean(state.search)}>
        {t('nav.tasks')}
      </MobileWebTitle>
      <div class="flex shrink-0 items-center gap-2">
        <ViewSidebar.Toggle action="expand" presentation="pill" />
        <Show when={!isProjectTab(state.tab) && !searchOpen()}>
          {/* One button beside the sidebar toggle, so the centred title keeps its room: it switches to the other layout. */}
          <Button
            aria-label={
              state.layout === 'calendar'
                ? t('viewMenus.layoutList')
                : t('viewMenus.layoutCalendar')
            }
            variant="ghost"
            finish="island"
            size="icon-md"
            class="pointer-events-auto relative z-10 shrink-0"
            onClick={() =>
              setState(
                'layout',
                state.layout === 'calendar' ? 'list' : 'calendar'
              )
            }
          >
            <Show
              when={state.layout === 'calendar'}
              fallback={<CalendarIcon class="size-6 shrink-0" />}
            >
              <ListIcon class="size-6 shrink-0" />
            </Show>
          </Button>
        </Show>
      </div>
      <Show when={!isProjectTab(state.tab)}>
        <div class="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
          <ListHeaderSearch
            wide
            label="Search tasks"
            value={state.search}
            onValueChange={(search) => setState('search', search)}
            hideTrigger={quewScope()}
            onOpenChange={setSearchOpen}
            focusResults={props.focusSearchResults}
            registerFocus={(focus) => {
              focusSearch = focus;
            }}
          />
          <TasksFilterDrawer
            onSearch={quewScope() ? () => focusSearch?.() : undefined}
          />
        </div>
      </Show>
    </div>
  );
}
