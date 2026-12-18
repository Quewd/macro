import type {
  QuewdDriveApi,
  QuewdSearchHit,
  QuewdSearchType,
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
    edit: () => Promise.reject(new Error('not on the test page')),
    createFolder: () => Promise.reject(new Error('not on the test page')),
  };
}
