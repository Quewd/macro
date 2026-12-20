import type { SplitRouteMatch } from '@app/lib/split-router';
import { paneRoute } from '@app/routes/app-route';
import { navSectionOf } from '@components/app/sidebar-next/nav-map';
import type { SplitContent } from '@components/app/split-layout/layoutManager';
import type { DriveLocation } from './core/types';
import {
  type DriveDocumentRoute,
  driveDocumentFromContent,
} from './primitives/drive-route';

function driveDocumentContent(
  location: DriveLocation,
  document: DriveDocumentRoute
): SplitContent {
  const matches: [SplitRouteMatch, ...SplitRouteMatch[]] = [
    { id: 'drive', params: {} },
  ];
  if (location.kind === 'folder') {
    matches.push({
      id: 'drive-folder',
      params: { view: 'folder', folderId: location.id ?? undefined },
    });
  } else if (location.tab !== 'owned') {
    matches.push({ id: 'drive-tab', params: { tab: location.tab } });
  }
  matches.push({
    id:
      location.kind === 'folder'
        ? 'drive-folder-document'
        : location.tab === 'owned'
          ? 'drive-document'
          : 'drive-tab-document',
    params: { documentId: document.id, documentType: document.type },
  });
  return {
    type: 'component',
    id: 'documents',
    entryMetadata: { route: paneRoute(...matches) },
  };
}

/** A split showing a folder on Drive's own route. */
export function driveFolderContent(folderId: string): SplitContent {
  return {
    type: 'component',
    id: 'documents',
    entryMetadata: {
      route: paneRoute(
        { id: 'drive', params: {} },
        { id: 'drive-folder', params: { view: 'folder', folderId } }
      ),
    },
  };
}

/**
 * A task opened from a Quew list stays a task page, so the sidebar keeps Quew
 * lit; only Assets hosts it inside Drive.
 */
export function opensInQuew(
  content: { type: string },
  referredFrom: string | undefined
): boolean {
  return (
    content.type === 'task' &&
    referredFrom !== undefined &&
    navSectionOf(referredFrom) === 'quew'
  );
}

/** Construct Drive-owned split content before the layout mounts a block. */
export function driveHostedContent(
  content: { type: string; id: string },
  options: {
    allowDocuments: boolean;
    /** The list view the open came from, when it came from one. */
    referredFrom?: string;
  }
): SplitContent | undefined {
  const document =
    options.allowDocuments && !opensInQuew(content, options.referredFrom)
      ? driveDocumentFromContent(content)
      : undefined;
  if (document)
    return driveDocumentContent({ kind: 'tab', tab: 'owned' }, document);
}
