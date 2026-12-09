import { CommandState } from '@app/features/command';
import { requestSearchFocus } from '@app/features/next-soup/soup-view/search-controllers';
import { useAnalytics } from '@app/lib/analytics/analytics-context';
import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import { navigateToSidebarView } from '@components/app/app-sidebar/sidebar';
import { TOKENS } from '@core/hotkey/tokens';
import MagnifyingGlassIcon from '@icon/system/regular/magnifying-glass.svg';
import { Button } from '@ui';
import { useSplitLayout } from '../split-layout/layout';

/**
 * Opens the search palette over the current page from the compact rail;
 * Shift+click opens the Search view in a new split.
 */
export const SearchRailButton = () => {
  const analytics = useAnalytics();
  const { openWithSplit } = useSplitLayout();

  const openSearch = (newSplit: boolean) => {
    analytics.track('sidebar_click', { view: 'search' });
    if (!newSplit) {
      CommandState.open();
      return;
    }

    const split = navigateToSidebarView({
      viewId: 'search',
      shiftKey: true,
      openWithSplit,
      referredFrom: 'sidebar',
    });
    if (split) requestSearchFocus(split.id);
    globalSplitManager()?.returnFocus();
  };

  return (
    <Button
      aria-label={t('nav.search')}
      size="icon-md"
      variant="ghost"
      tooltip={{
        content: t('nav.search'),
        placement: 'right',
        hotkey: TOKENS.sidebar.goTo.search,
      }}
      data-sidebar-next-search=""
      class="size-10 shrink-0 rounded-xl"
      onClick={(event: MouseEvent) => openSearch(event.shiftKey)}
    >
      <MagnifyingGlassIcon class="size-5" />
    </Button>
  );
};
