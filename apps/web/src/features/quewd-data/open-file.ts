import { getNativeMobilePlatform, isTauri } from '@core/util/platform';
import { openExternalUrl } from '@core/util/url';
import { createSignal } from 'solid-js';
import { quewdFileUrl } from './api';
import { quewdFileAlbum } from './imported-media';
import type { QuewdFile } from './model';

/** How the viewer shows a file: as a picture, in the player, or not at all. */
export type QuewdFileView = 'image' | 'video' | 'other';

/** One file in the viewer. Its address is fresh for this opening and never stored. */
export type ViewedQuewdFile = {
  file: QuewdFile;
  view: QuewdFileView;
  url?: string;
  /** When the address was signed; it works for an hour. */
  signedAt?: number;
  /** No address could be had, or the browser could not draw what it got. */
  problem?: 'address' | 'format';
  /** Where a video continues once its address was renewed. */
  startAt?: number;
  /** Renewed after a failure and not played since: a second failure is final. */
  renewed?: boolean;
};

export type QuewdViewer = { files: ViewedQuewdFile[]; index: number };

/** A link this old is renewed before it fails (it works for an hour). */
export const RENEW_AFTER_MS = 50 * 60_000;

const [viewer, setViewer] = createSignal<QuewdViewer | undefined>();

export { viewer as quewdViewer };

export function quewdFileView(file: QuewdFile): QuewdFileView {
  const album = quewdFileAlbum(file);
  if (album === 'images') return 'image';
  // Sound plays in the same player.
  return album === 'videos' || album === 'audio' ? 'video' : 'other';
}

async function freshUrl(id: string): Promise<string | undefined> {
  try {
    const result = await quewdFileUrl(id);
    return result.isOk() ? result.value.url : undefined;
  } catch {
    return undefined;
  }
}

const update = (id: string, change: Partial<ViewedQuewdFile>) =>
  setViewer(
    (current) =>
      current && {
        ...current,
        files: current.files.map((entry) =>
          entry.file.id === id ? { ...entry, ...change } : entry
        ),
      }
  );

// Only the newest answer for a file counts: an older one that arrives late
// (stepping away and back) must not overwrite it.
const latest = new Map<string, number>();

/** Asks for the shown file's address when it has none, or an old one. */
async function sign(id: string, change: Partial<ViewedQuewdFile> = {}) {
  const asked = (latest.get(id) ?? 0) + 1;
  latest.set(id, asked);
  update(id, { url: undefined, problem: undefined, ...change });
  const url = await freshUrl(id);
  if (latest.get(id) !== asked) return;
  // Closed while the address was on its way: update finds nothing to fill in.
  update(
    id,
    url
      ? { url, signedAt: Date.now(), problem: undefined }
      : { problem: 'address' }
  );
}

/** Steps held down or clicked fast sign only the file they stop on. */
export const SIGN_AFTER_STEP_MS = 150;
let pendingSign: ReturnType<typeof setTimeout> | undefined;

/** Shows file `index` of the viewer, signing its address if needed. */
export function showQuewdFile(index: number) {
  const current = viewer();
  const entry = current?.files[index];
  if (!current || !entry) return;
  setViewer({ ...current, index });
  // A position kept from an earlier renewal does not apply to a new visit.
  if (entry.startAt) update(entry.file.id, { startAt: undefined });
  clearTimeout(pendingSign);
  const stale = !entry.signedAt || Date.now() - entry.signedAt > RENEW_AFTER_MS;
  if (!entry.problem && (!stale || entry.view === 'other')) return;
  pendingSign = setTimeout(() => {
    const now = viewer();
    if (now?.files[now.index]?.file.id === entry.file.id)
      void sign(entry.file.id);
  }, SIGN_AFTER_STEP_MS);
}

/** Retries the shown file at once (the Try again button). */
export function retryQuewdFile(id: string) {
  const current = viewer();
  const index = current?.files.findIndex((entry) => entry.file.id === id) ?? -1;
  if (!current || index < 0) return;
  setViewer({ ...current, index });
  void sign(id, { renewed: false });
}

/**
 * Opens an imported file. Pictures, videos and sound show in the app, with
 * the others of `siblings` a step away; any other file opens in the browser,
 * and in the viewer when the browser does not allow that. A video or sound
 * starts at `startAt` seconds when given.
 */
export async function openQuewdFile(
  file: QuewdFile,
  siblings: readonly QuewdFile[] = [file],
  options: { startAt?: number } = {}
) {
  const view = quewdFileView(file);
  // A browser allows a new tab only during the click, so before the address is known.
  const inBrowser = !isTauri() && !getNativeMobilePlatform();
  const tab = view === 'other' && inBrowser ? window.open('', '_blank') : null;
  // The desktop and phone apps open documents outside, once the address is known.
  if (view === 'other' && !inBrowser) {
    setViewer(undefined);
    const url = await freshUrl(file.id);
    if (url) return openExternalUrl(url);
    setViewer({ files: [{ file, view, problem: 'address' }], index: 0 });
    return;
  }
  if (tab) {
    tab.opener = null;
    setViewer(undefined);
    const url = await freshUrl(file.id);
    if (url) return tab.location.replace(url);
    tab.close();
    setViewer({ files: [{ file, view, problem: 'address' }], index: 0 });
    return;
  }
  const files =
    view === 'other'
      ? [file]
      : siblings.filter(
          (other) => other.id === file.id || quewdFileView(other) !== 'other'
        );
  const index = Math.max(
    0,
    files.findIndex((other) => other.id === file.id)
  );
  setViewer({
    files: (files.length ? files : [file]).map((entry) => ({
      file: entry,
      view: quewdFileView(entry),
      startAt:
        entry.id === file.id && view === 'video' ? options.startAt : undefined,
    })),
    index: files.length ? index : 0,
  });
  clearTimeout(pendingSign);
  await sign(file.id);
}

/**
 * Downloads an imported file: a fresh signed address, handed to the browser as
 * a download link (the apps open it outside). Returns whether an address came.
 */
export async function downloadQuewdFile(file: QuewdFile): Promise<boolean> {
  const url = await freshUrl(file.id);
  if (!url) return false;
  if (isTauri() || getNativeMobilePlatform()) {
    openExternalUrl(url);
    return true;
  }
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  return true;
}

export const closeQuewdFile = () => {
  clearTimeout(pendingSign);
  setViewer(undefined);
};

/**
 * The picture or player could not load the file. A link that is old, or a
 * network failure, gets one new link and the video goes on where it was;
 * any other failure, or a second one before it played again, means the
 * browser cannot show this file.
 */
export function quewdFileFailed(id: string, at = 0, network = false) {
  const entry = viewer()?.files.find((other) => other.file.id === id);
  if (!entry?.url) return;
  const old = !entry.signedAt || Date.now() - entry.signedAt > RENEW_AFTER_MS;
  if ((old || network) && !entry.renewed) {
    void sign(id, { startAt: at, renewed: true });
    return;
  }
  update(id, { problem: 'format' });
}

/** The file played: a later failure may renew its link again. */
export function quewdFilePlayed(id: string) {
  const entry = viewer()?.files.find((other) => other.file.id === id);
  if (entry?.renewed) update(id, { renewed: false });
}

/**
 * The player read the file's details. A video with no picture (Chromium
 * plays some HEVC as sound over black) cannot be shown here.
 */
export function quewdFileLoaded(id: string, width: number) {
  const entry = viewer()?.files.find((other) => other.file.id === id);
  if (entry && width === 0 && quewdFileAlbum(entry.file) === 'videos')
    update(id, { problem: 'format' });
}

/** Opens a file outside the app: the browser plays, shows or downloads it. */
export function openQuewdFileInBrowser(id: string) {
  const url = viewer()?.files.find((entry) => entry.file.id === id)?.url;
  if (url) openExternalUrl(url);
}
