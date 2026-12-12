import { PanelNewRow } from '@app/components/view-shell/ViewCreateButton';
import {
  createMenuOpen,
  setCreateMenuOpen,
} from '@app/features/command/Launcher';
import { useAnalytics } from '@app/lib/analytics/analytics-context';

/**
 * The panel's New on a page with none of its own: opens the create palette,
 * as its shortcut does.
 */
export function CreateRow() {
  const analytics = useAnalytics();
  return (
    <PanelNewRow
      aria-haspopup="dialog"
      aria-expanded={createMenuOpen()}
      onClick={() => {
        if (!createMenuOpen())
          analytics.track('create_menu_open', { from: 'sidebar' });
        setCreateMenuOpen((open) => !open);
      }}
    />
  );
}
