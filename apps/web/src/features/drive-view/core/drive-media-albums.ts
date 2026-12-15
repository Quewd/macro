import { isAudioFileType, isTextFile } from '../filters/drive-facets';
import { driveItemKind } from './drive-items';

export type DriveMediaAlbum = 'images' | 'videos' | 'audio' | 'text';

/** The Media album an entity belongs in, or none: Images and Videos by their
 * item kind, Audio and Text by the same rules as their Type facets. */
export function driveMediaAlbum(entity: {
  type: string;
  fileType?: string | null;
  subType?: { type: string } | null;
}): DriveMediaAlbum | undefined {
  if (entity.type !== 'document') return undefined;
  const kind = driveItemKind({
    type: entity.type,
    fileType: entity.fileType ?? undefined,
    subType: entity.subType,
  });
  if (kind === 'image') return 'images';
  if (kind === 'video') return 'videos';
  if (isAudioFileType(entity.fileType)) return 'audio';
  if (isTextFile(entity)) return 'text';
  return undefined;
}
