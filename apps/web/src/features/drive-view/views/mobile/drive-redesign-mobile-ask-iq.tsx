import { t } from '@app/lib/i18n';
import { IQOutlineIcon } from '@components/app/sidebar-next/quewd-icons';
import { Button } from '@ui';
import { createMemo } from 'solid-js';
import { useDriveView } from '../../context/drive-context';
import { useDriveRedesign } from '../../context/drive-redesign-context';
import { useDriveFilters } from '../../filters/use-drive-filters';
import { createDriveAskAi } from '../../primitives/drive-ask-ai';
import { folderToProjectEntity } from '../shared/use-drive-display-items';

/**
 * The centered iQ mark in the mobile Assets header: the Ask iQ entry point.
 * Tapping it opens an agent session scoped to the current folder / view (the
 * action the old filter strip exposed as an "Ask AI" pill).
 */
export function DriveMobileAskIq() {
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
    <Button
      variant="ghost"
      size="icon-md"
      finish="island"
      data-testid="drive-mobile-ask-iq"
      aria-label={t('drive.askAiTooltip')}
      class="shrink-0 text-accent"
      disabled={askAi.pending()}
      onClick={handleAskAi}
    >
      <IQOutlineIcon class="size-6 shrink-0" />
    </Button>
  );
}
