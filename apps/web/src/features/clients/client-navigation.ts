import {
  openQuewdFolder,
  setAssetsFoldersOpen,
} from '@app/features/quewd-data/sounds-open';
import type { SplitLocation } from '@app/lib/split-router';
import { paneRoute } from '@app/routes/app-route';
import type { SplitContent } from '@components/app/split-layout/layoutManager';

/** The Clients list in a pane, at `/app/clients`. */
export function clientsContent(): SplitContent {
  const location: SplitLocation = {
    route: paneRoute({ id: 'view-clients', params: {} }),
  };
  return { type: 'component', id: 'clients', entryMetadata: location };
}

/** One client in a pane, with its durable `/app/clients/:brandId` route. */
export function clientContent(brandId: string): SplitContent {
  const location: SplitLocation = {
    route: paneRoute({ id: 'view-client', params: { brandId } }),
  };
  return {
    type: 'component',
    id: 'client',
    params: { brandId },
    entryMetadata: location,
  };
}

/** Assets with one imported folder on screen and the folder tree open to it. */
export function assetsFolderContent(folderId: string): SplitContent {
  openQuewdFolder(folderId);
  setAssetsFoldersOpen(true);
  return {
    type: 'component',
    id: 'documents',
    entryMetadata: { route: paneRoute({ id: 'drive', params: {} }) },
  };
}
