import { t } from '@app/lib/i18n';
import { navigateToSidebarView } from '@components/app/app-sidebar/sidebar';
import { useSplitLayout } from '@components/app/split-layout/layout';
import SearchIcon from '@icon/system/regular/magnifying-glass.svg';
import { Button } from '@ui';
/**
 * The phone website's top bar action: Search, as an island. Apart from the
 * top bar so the shell's headers don't load the sidebar's views.
 */
export function MobileWebSearchButton() {
  const layout = useSplitLayout();
  return (
    <Button
      aria-label={t('nav.search')}
      data-mobile-web-search-button=""
      variant="ghost"
      size="icon-md"
      finish="island"
      class="shrink-0"
      onClick={() =>
        navigateToSidebarView({
          viewId: 'search',
          shiftKey: false,
          openWithSplit: layout.openWithSplit,
          referredFrom: 'sidebar',
        })
      }
    >
      <SearchIcon class="size-6 shrink-0" />
    </Button>
  );
}
