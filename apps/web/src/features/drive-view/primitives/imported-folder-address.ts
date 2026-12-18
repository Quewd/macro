import {
  openQuewdFolder,
  quewdFolderId,
  quewdFolderOpen,
  setAssetsSideView,
  shownQuewdFolder,
} from '@app/features/quewd-data/sounds-open';
import { createEffect, on, untrack } from 'solid-js';

/**
 * Gives the imported folder on screen its own address. Opening one adds a
 * step to the history, so Back and Forward step through folders, and a
 * reload or a pasted link opens the same folder. `read` is the folder id in
 * the address ('' for none); `write` adds a history step holding `id`.
 */
export function linkImportedFolderToAddress(address: {
  read: () => string;
  write: (id: string) => void;
}) {
  // The address moved (Back, Forward, a link): show what it names.
  createEffect(
    on(address.read, (id) => {
      if (id) {
        if (!quewdFolderOpen() || quewdFolderId() !== id) openQuewdFolder(id);
      } else if (quewdFolderOpen()) setAssetsSideView(undefined);
    })
  );
  // A folder was opened or left on the page: one new step.
  createEffect(
    on(
      shownQuewdFolder,
      (id) => {
        if (id !== untrack(address.read)) address.write(id);
      },
      { defer: true }
    )
  );
}
