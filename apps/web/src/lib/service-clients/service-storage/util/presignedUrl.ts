import {
  localStorageUrlForPage,
  pageStorageContext,
} from '@core/util/localStorageUrl';
import { storageServiceClient } from '../client';
import { isPresignedUrlExpired } from './presignedUrlExpiry';

export const getPresignedUrl = async ({
  documentId,
  versionId,
  invalidateCache,
}: {
  documentId: string;
  versionId: number;
  invalidateCache?: boolean;
}): Promise<string> => {
  if (invalidateCache) {
    storageServiceClient.getDocumentLocation.invalidate({
      documentId,
      versionId,
    });
  }

  const maybeLocation = await storageServiceClient.getDocumentLocation({
    documentId,
    versionId,
  });
  if (maybeLocation.isErr()) {
    throw new Error('unable to retrieve location data');
  }

  const { data } = maybeLocation.value;
  if (data.type !== 'presignedUrl') {
    throw new Error('presignedUrl not found in location data');
  }

  const url = data.presignedUrl;
  // A link just made that looks expired means this device's clock is ahead:
  // use it, the server decides.
  if (isPresignedUrlExpired(url) && !invalidateCache) {
    return getPresignedUrl({ documentId, versionId, invalidateCache: true });
  }

  // Media elements load it outside platformFetch; see localStorageUrlForPage.
  return localStorageUrlForPage(url, pageStorageContext());
};
