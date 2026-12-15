import { useViewControlHotkeys, ViewSidebar } from '@app/components/view-shell';
import { ListHeaderSearch } from '@app/components/view-shell/ListHeader';
import { t } from '@app/lib/i18n';
import { HeaderActionGroup } from '@components/app/HeaderActionGroup';
import { MobileWebTitle } from '@components/app/mobile/mobile-web-menu-parts';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import CalendarIcon from '@icon/system/regular/calendar-blank.svg';
import ListIcon from '@icon/system/regular/list-bullets.svg';
import { ButtonGroup } from '@ui';
import { createSignal, Show } from 'solid-js';
import { isProjectTab } from '../core/task-navigation';
import { useTasksView } from '../tasks-view-context';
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
  useViewControlHotkeys({
    scopeId: panel.splitHotkeyScope,
    enabled: panel.isPanelActive,
    search: {
      description: 'Search Quews',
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
      <ViewSidebar.Toggle action="expand" presentation="pill" />
      <Show when={!isProjectTab(state.tab)}>
        <div class="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
          <ListHeaderSearch
            wide
            label="Search Quews"
            value={state.search}
            onValueChange={(search) => setState('search', search)}
            onOpenChange={setSearchOpen}
            focusResults={props.focusSearchResults}
            registerFocus={(focus) => {
              focusSearch = focus;
            }}
          />
          <HeaderActionGroup label="Task layout" size="md">
            <ButtonGroup.Button
              aria-label={t('viewMenus.layoutList')}
              variant="ghost"
              size="icon-md"
              aria-pressed={state.layout === 'list'}
              onClick={() => setState('layout', 'list')}
            >
              <ListIcon class="size-4" />
            </ButtonGroup.Button>
            <ButtonGroup.Button
              aria-label={t('viewMenus.layoutCalendar')}
              variant="ghost"
              size="icon-md"
              aria-pressed={state.layout === 'calendar'}
              onClick={() => setState('layout', 'calendar')}
            >
              <CalendarIcon class="size-4" />
            </ButtonGroup.Button>
          </HeaderActionGroup>
          <TasksFilterDrawer />
        </div>
      </Show>
    </div>
  );
}
