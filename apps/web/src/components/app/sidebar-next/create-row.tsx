import { ViewSidebar } from '@app/components/view-shell';
import {
  createMenuOpen,
  setCreateMenuOpen,
} from '@app/features/command/Launcher';
import { APP_TOUR } from '@app/features/command/sidebar/tour';
import { useAnalytics } from '@app/lib/analytics/analytics-context';
import { t } from '@app/lib/i18n';
import NotePencilIcon from '@icon/system/regular/note-pencil.svg';
import { tourTarget } from '@ui/components/Tour';

/** The panel's New: opens the create palette, as its shortcut does. */
export function CreateRow() {
  const analytics = useAnalytics();
  return (
    <ViewSidebar.Item
      ref={tourTarget(APP_TOUR.createMenu)}
      aria-haspopup="dialog"
      aria-expanded={createMenuOpen()}
      data-sidebar-next-item="new"
      onClick={() => {
        if (!createMenuOpen())
          analytics.track('create_menu_open', { from: 'sidebar' });
        setCreateMenuOpen((open) => !open);
      }}
    >
      <NotePencilIcon class="size-[18px] shrink-0" aria-hidden="true" />
      <span class="truncate">{t('nav.newItem')}</span>
    </ViewSidebar.Item>
  );
}
