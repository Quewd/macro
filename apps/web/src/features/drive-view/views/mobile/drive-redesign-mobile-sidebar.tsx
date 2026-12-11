import { ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import {
  DriveRedesignSidebarContent,
  DriveSidebarTrash,
} from '../redesign/drive-redesign-sidebar';

/** The phone Assets navigation: the same rows as desktop, Trash at the bottom. */
export function DriveRedesignMobileSidebar(props: { onNavigate?: () => void }) {
  return (
    <ViewSidebar.Root aria-label="Assets navigation">
      <ViewSidebar.Header>
        <ViewSidebar.Title>{t('drive.driveRoot')}</ViewSidebar.Title>
      </ViewSidebar.Header>
      <ViewSidebar.Content class="gap-3">
        <DriveRedesignSidebarContent onNavigate={props.onNavigate} />
        <DriveSidebarTrash onNavigate={props.onNavigate} />
      </ViewSidebar.Content>
    </ViewSidebar.Root>
  );
}
