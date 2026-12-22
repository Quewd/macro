import { linkImportedFolderToAddress } from './imported-folder-address';
import { batchAddressWrites, linkSideViewToAddress } from './side-view-address';

type AssetsAddress = { imported: string; view: string };

/**
 * Keeps the imported folder and the Assets page (Recordings, Media…) on screen
 * in step with the address. Both fields are written as one history step, so
 * going from an imported folder to Media is one step and Back reopens the
 * folder (two writes left a blank step between, and the second carried a
 * stale field that undid the first).
 */
export function linkAssetsPagesToAddress(address: {
  read: () => AssetsAddress;
  write: (patch: Partial<AssetsAddress>) => void;
}) {
  const write = batchAddressWrites<AssetsAddress>(address.write);
  linkImportedFolderToAddress({
    read: () => address.read().imported,
    write: (imported) => write({ imported }),
  });
  linkSideViewToAddress({
    read: () => address.read().view,
    write: (view) => write({ view }),
  });
}
