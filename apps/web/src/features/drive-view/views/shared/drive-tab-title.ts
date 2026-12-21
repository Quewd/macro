import type { AssetsSideView } from '@app/features/quewd-data/sounds-open';
import { t } from '@app/lib/i18n';
import { match } from 'ts-pattern';
import type { DriveLocation, DriveRootView, DriveTab } from '../../core/types';

/** The header title of a Drive tab, shared by the desktop and touch views. */
export function driveTabTitle(tab: DriveTab): string {
  return match(tab)
    .with('owned', () => t('drive.myDrive'))
    .with('recent', () => t('drive.recent'))
    .with('shared', () => t('drive.sidebarShared'))
    .with('starred', () => t('drive.starred'))
    .with('trash', () => t('drive.trash'))
    .exhaustive();
}

/** The title of an Assets page shown in place of the folder view. */
export function assetsSideViewTitle(
  view: Exclude<AssetsSideView, 'quewd-folder'>
): string {
  return match(view)
    .with('recordings', () => t('drive.sidebarRecordings'))
    .with('media', () => t('drive.sidebarMedia'))
    .with('sounds', () => t('drive.sounds'))
    .with('luts', () => t('drive.sidebarLuts'))
    .with('overlays', () => t('drive.sidebarOverlays'))
    .with('transitions', () => t('drive.sidebarTransitions'))
    .exhaustive();
}

/**
 * The desktop header title for where Assets is: the side page (Recordings,
 * Media…), else the Projects or Clients list, else the folder's name, else
 * the tab. Every place in Assets names itself; "My Assets" is only the
 * stand-in while a folder's name is still loading.
 */
export function driveHeaderTitle(args: {
  sideView: AssetsSideView | undefined;
  location: DriveLocation;
  rootView: DriveRootView;
  /** The open folder's name, once it is known. */
  folderName?: string;
}): string {
  const { sideView, location, rootView, folderName } = args;
  if (sideView && sideView !== 'quewd-folder')
    return assetsSideViewTitle(sideView);
  const atRoot =
    (location.kind === 'tab' && location.tab === 'owned') ||
    (location.kind === 'folder' && location.id === null);
  if (atRoot && rootView === 'projects') return t('drive.sidebarProjects');
  if (atRoot && rootView === 'clients') return t('drive.sidebarClients');
  if (location.kind === 'folder') return folderName || t('drive.myDrive');
  return driveTabTitle(location.tab);
}
