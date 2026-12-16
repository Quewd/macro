import { getNativeMobilePlatform, isTauri } from '@core/util/platform';
import { openExternalUrl } from '@core/util/url';
import { createSignal } from 'solid-js';
import { quewdFileUrl } from './api';
import { quewdFileAlbum } from './imported-media';
import type { QuewdFile } from './model';

/** What the viewer shows of a file: a picture or a player, or nothing it can draw. */
export type QuewdFileView = 'image' | 'video' | 'audio' | 'other';

/** The imported file on screen. `url` is fresh for this opening and never stored. */
export type OpenedQuewdFile = {
  file: QuewdFile;
  view: QuewdFileView;
  url?: string;
  /** No address could be had, or the browser could not draw what it got. */
  problem?: 'address' | 'format';
};

const [openedFile, setOpenedFile] = createSignal<OpenedQuewdFile | undefined>();

export { openedFile };

function fileView(file: QuewdFile): QuewdFileView {
  const album = quewdFileAlbum(file);
  if (album === 'images') return 'image';
  if (album === 'videos') return 'video';
  return album === 'audio' ? 'audio' : 'other';
}

async function freshUrl(id: string): Promise<string | undefined> {
  try {
    const result = await quewdFileUrl(id);
    return result.isOk() ? result.value.url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Opens an imported file. Pictures, videos and sound show in the app; any
 * other file opens in the browser, and in the viewer when that is not possible.
 */
export async function openQuewdFile(file: QuewdFile) {
  const opened: OpenedQuewdFile = { file, view: fileView(file) };
  // A browser allows a new tab only during the click, so before the address is known.
  const inBrowser = !isTauri() && !getNativeMobilePlatform();
  const tab =
    opened.view === 'other' && inBrowser ? window.open('', '_blank') : null;
  if (tab) tab.opener = null;
  setOpenedFile(tab ? undefined : opened);

  const url = await freshUrl(file.id);
  if (tab && url) {
    tab.location.replace(url);
    return;
  }
  tab?.close();
  // Closed, or another file opened, while the address was on its way.
  if (!tab && openedFile() !== opened) return;
  setOpenedFile({ ...opened, url, problem: url ? undefined : 'address' });
}

export const closeQuewdFile = () => setOpenedFile(undefined);

/** The browser could not draw the file on screen. */
export function quewdFileFailed(url: string) {
  setOpenedFile((current) =>
    current?.url === url ? { ...current, problem: 'format' } : current
  );
}

/** Opens the file on screen outside the app. */
export function openQuewdFileInBrowser() {
  const url = openedFile()?.url;
  if (url) openExternalUrl(url);
}
