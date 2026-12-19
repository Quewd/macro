import {
  folderTaken,
  type QuewdDriveApi,
  type QuewdSearchHit,
  type QuewdSearchType,
} from '@app/features/quewd-data/drive-api';
import type { QuewdItem } from '@app/features/quewd-data/model';

const str = (value: unknown) => (typeof value === 'string' ? value : '');

function typeOf(item: QuewdItem): QuewdSearchType {
  if (item.kind === 'folder') return 'folder';
  const m = `${str(item.metadata.type)} ${str(item.metadata.mime)}`;
  if (m.includes('video')) return 'video';
  if (m.includes('image')) return 'image';
  if (m.includes('audio')) return 'audio';
  return 'document';
}

/**
 * The library server for the test page, over the page's own rows: search
 * as the server ranks it (folders, then files), and nothing else.
 */
export function quewdDriveFake(
  rows: () => {
    folders: QuewdItem[];
    files: QuewdItem[];
  }
): QuewdDriveApi {
  // Folders made on the page, as the server keeps them.
  const made: QuewdItem[] = [];
  const shown = (item: QuewdItem) => item.metadata.hidden !== true;
  return {
    async search(q, type) {
      const { folders, files } = rows();
      const pathOf = new Map(
        folders.map((f) => [f.quewdId, str(f.metadata.path)])
      );
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const hit = (item: QuewdItem): QuewdSearchHit => ({
        quewdId: item.quewdId,
        kind: item.kind === 'folder' ? 'folder' : 'file',
        metadata: item.metadata,
        path:
          item.kind === 'folder'
            ? str(item.metadata.path)
            : pathOf.get(str(item.metadata.folderId)),
      });
      const results = [...folders, ...files]
        .map(hit)
        .filter((h) => {
          const hay = `${str(h.metadata.name)} ${h.path ?? ''}`.toLowerCase();
          return words.every((w) => hay.includes(w));
        })
        .filter((h) => !type || typeOf(h as QuewdItem) === type)
        .slice(0, 50);
      await new Promise((settle) => setTimeout(settle, 30));
      return { results, nextCursor: null };
    },
    async edit(changes) {
      const { folders, files } = rows();
      const all = [...folders, ...files, ...made];
      const items = changes.map(({ quewdId, ...change }) => {
        const item = all.find((row) => row.quewdId === quewdId);
        if (!item) throw new Error('404');
        const { trashed, ...rest } = change;
        const metadata: Record<string, unknown> = {
          ...item.metadata,
          ...rest,
        };
        // Trash only hides; restore shows it again.
        if (trashed !== undefined) {
          metadata.trashed = trashed || undefined;
          metadata.hidden = trashed || undefined;
        }
        if (
          change.hidden !== undefined ||
          change.starred !== undefined ||
          trashed !== undefined
        )
          item.metadata = metadata;
        // A folder renamed by name takes its path along.
        if (item.kind === 'folder' && change.name && !change.path)
          metadata.path = str(item.metadata.path)
            .split('/')
            .slice(0, -1)
            .concat(change.name)
            .join('/');
        return { ...item, metadata };
      });
      await new Promise((settle) => setTimeout(settle, 30));
      return { items, descendants: 0 };
    },
    async starred() {
      const { folders, files } = rows();
      return {
        items: [...folders, ...files, ...made].filter(
          (item) => item.metadata.starred === true && shown(item)
        ),
      };
    },
    async trash() {
      const { folders, files } = rows();
      return {
        items: [...folders, ...files, ...made].filter(
          (item) => item.metadata.trashed === true
        ),
      };
    },
    async createFolder(name, parentFolderId) {
      const parent = rows().folders.find((f) => f.quewdId === parentFolderId);
      const path = parent ? `${str(parent.metadata.path)}/${name}` : name;
      // As the server: two folders never share a place.
      if (
        [...rows().folders, ...made.filter(shown)].some(
          (f) => str(f.metadata.path) === path
        )
      )
        throw folderTaken();
      const folder: QuewdItem = {
        quewdId: `app-${name}-${made.length}`,
        kind: 'folder',
        metadata: { name, path, parentId: parentFolderId },
      };
      made.push(folder);
      return folder;
    },
  };
}
