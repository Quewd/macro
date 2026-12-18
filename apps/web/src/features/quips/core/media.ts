import { staticFileIdEndpoint } from '@core/constant/servers';
import type { QuipAuthor } from '@queries/quips/types';

export const quipFileUrl = (fileId: string): string =>
  staticFileIdEndpoint(fileId);

/** The picture to show for someone: their own choice first, then the account's. */
export const authorPicture = (
  author: Pick<QuipAuthor, 'avatarFileId' | 'avatarUrl'>
): string | null =>
  author.avatarFileId
    ? quipFileUrl(author.avatarFileId)
    : (author.avatarUrl ?? null);
