import { t } from '@app/lib/i18n';
import SparkleIcon from '@icon/system/regular/sparkle.svg';
import { createMemo } from 'solid-js';
import { useDriveView } from '../../context/drive-context';
import { useDriveRedesign } from '../../context/drive-redesign-context';
import { useDriveFilters } from '../../filters/use-drive-filters';
import { createDriveAskAi } from '../../primitives/drive-ask-ai';
import { folderToProjectEntity } from '../shared/use-drive-display-items';

/**
 * The single Ask AI action beneath the mobile Assets header. Type, People,
 * Modified and Source now live in the header's one Sort & Filter drawer
 * (`DriveRedesignMobileFilterDrawer`), so this strip is just the AI entry
 * point — one button, no sprawling pill row.
 */
export function DriveMobileFilterStrip() {
  const { state, sidebar } = useDriveView();
  const { host } = useDriveRedesign();
  const filters = useDriveFilters();
  const askAi = createDriveAskAi(host.askAi, 'drive-mobile-ask-ai');

  const activeFolder = createMemo(() => {
    const id = state.projectId();
    if (!id) return undefined;
    const found = sidebar.folders().find((folder) => folder.id === id);
    return found ? folderToProjectEntity(found) : undefined;
  });

  const handleAskAi = () =>
    askAi.ask({
      folder: activeFolder(),
      location: state.value().location,
      shareScope: filters.shareScope(),
      searchQuery: state.value().search,
    });

  return (
    <div class="flex items-center">
      <button
        type="button"
        data-testid="drive-mobile-ask-ai"
        disabled={askAi.pending()}
        class="island inline-flex h-8 shrink-0 items-center gap-1.5 rounded-control border border-accent/35 bg-accent/14 px-3 text-xs font-semibold text-accent disabled:opacity-50"
        onClick={handleAskAi}
      >
        <SparkleIcon class="size-3.5 shrink-0" aria-hidden="true" />
        <span>{t('drive.askAi')}</span>
      </button>
    </div>
  );
}
