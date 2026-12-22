import { t } from '@app/lib/i18n';
import { MobileDrawer } from '@components/app/mobile/MobileDrawer';
import { IQOutlineIcon } from '@components/app/sidebar-next/quewd-icons';
import { createMemo } from 'solid-js';
import { useDriveView } from '../../context/drive-context';
import { useDriveRedesign } from '../../context/drive-redesign-context';
import { useDriveFilters } from '../../filters/use-drive-filters';
import { createDriveAskAi } from '../../primitives/drive-ask-ai';
import { folderToProjectEntity } from '../shared/use-drive-display-items';

/**
 * Ask iQ in the mobile Assets ⋯ menu: opens an agent session scoped to the current folder / view (the
 * action the old filter strip exposed as an "Ask AI" pill).
 */
export function DriveMobileAskIq(props: { onPick: () => void }) {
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
    <MobileDrawer.Item
      data-testid="drive-mobile-ask-iq"
      disabled={askAi.pending()}
      onClick={() => {
        props.onPick();
        handleAskAi();
      }}
    >
      <IQOutlineIcon class="size-5 shrink-0 text-ink-muted" />
      <span>{t('drive.askAiTooltip')}</span>
    </MobileDrawer.Item>
  );
}
