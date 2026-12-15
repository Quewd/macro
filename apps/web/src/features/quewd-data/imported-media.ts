import {
  type DriveMediaAlbum,
  driveMediaAlbum,
} from '../drive-view/core/drive-media-albums';
import { type QuewdFile, quewdFileExtension } from './model';

/** Imported images larger than this keep their icon: no full original is loaded for a tile. */
export const MAX_IMAGE_THUMBNAIL_BYTES = 8 * 1024 * 1024;

/** A document-shaped stand-in for an imported file, so the Drive's icon, kind
 * and badge rules apply to it unchanged. Never stored or opened. */
export function quewdFileAsEntity(file: QuewdFile) {
  return {
    type: 'document' as const,
    id: `quewd:${file.id}`,
    name: file.name,
    ownerId: '',
    fileType: quewdFileExtension(file),
  };
}

/** The Media album an imported file belongs in, or none. */
export function quewdFileAlbum(file: QuewdFile): DriveMediaAlbum | undefined {
  return driveMediaAlbum(quewdFileAsEntity(file));
}

/** Imported files split into albums once, in name order. */
export function groupQuewdMedia(files: readonly QuewdFile[]) {
  const albums: Record<DriveMediaAlbum, QuewdFile[]> = {
    images: [],
    videos: [],
    audio: [],
    text: [],
  };
  for (const file of files) {
    const album = quewdFileAlbum(file);
    if (album) albums[album].push(file);
  }
  for (const list of Object.values(albums))
    list.sort((a, b) => a.name.localeCompare(b.name));
  return albums;
}

/** Whether a tile may load this file's own bytes as its picture. */
export function quewdFileThumbnailKind(
  file: QuewdFile
): 'image' | 'video' | undefined {
  const album = quewdFileAlbum(file);
  if (album === 'videos') return 'video';
  if (album === 'images' && file.size <= MAX_IMAGE_THUMBNAIL_BYTES)
    return 'image';
  return undefined;
}
