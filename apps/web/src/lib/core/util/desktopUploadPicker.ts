import {
  MAX_FOLDER_BYTE_SIZE,
  MAX_FOLDER_FILE_COUNT,
} from '@core/client/folderUploadPaths';
import { toast } from '@core/component/Toast/Toast';
import {
  createNativeStagedUploadFile,
  NATIVE_UPLOAD_MIN_BYTES,
  type NativeStagedUploadData,
} from '@core/mobile/nativeStagedUpload';
import { fireAndForget } from '@core/util/fireAndForget';
import { isDesktopPlatform, isTauri } from '@core/util/platform';
import { webviewFetch } from '@core/util/platformFetch';
import { Telemetry } from '@macro-inc/observability';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { ResultAsync } from 'neverthrow';

/**
 * The desktop app's own file picker for uploads.
 *
 * A file chosen in the page's file input can only be read into the page, and
 * uploading it from there copies every byte into the renderer and across IPC.
 * The native picker gives Rust the file's path instead: each pick comes back
 * as a placeholder `File` (`createNativeStagedUploadFile`, as iOS photo picks
 * do) that uploads from disk and previews through the asset protocol. A
 * small file is read into a real `File` instead, so it takes the browser
 * path as before (HEIC conversion, blob previews). Only pickers whose files
 * go through the upload pipeline use it; a picker whose caller reads the
 * file's bytes keeps the file input.
 */

/**
 * A native failure this soon after the click still leaves the click's user
 * activation, which the file input needs to open. A later one followed the
 * user working the dialog.
 */
const INPUT_FALLBACK_WINDOW_MS = 1000;

type DesktopUploadSupport = { picker: boolean; folderPicker?: boolean };

/** A file in a natively picked folder: its path from the folder's parent. */
type NativeFolderFile = {
  relativePath: string;
  name: string;
  mimeType: string;
  size: number;
  lastModified: number | null;
  /** Null when the app may not read it. */
  previewPath: string | null;
};

/** What `pick_desktop_upload_folder` found, and what it left out. */
type NativeFolder = {
  files: NativeFolderFile[];
  /** Hidden files and folders, shortcuts, and anything unreadable. */
  skipped: number;
  /** Past `MAX_FOLDER_FILE_COUNT` files; `files` stops there. */
  truncated: boolean;
};

/** How many picked files are read into the page at once. */
const FOLDER_READ_CONCURRENCY = 6;

type PickOptions = {
  multiple?: boolean;
  /** The page's accept list: MIME types, `type/*` or `.ext`. */
  accept?: string[];
};

/**
 * Whether this native build has the picker, known before any click: the
 * picker must open inside the click, so the answer can't wait for IPC. Until
 * it arrives, and on builds without the command, the file input opens.
 */
let pickerAvailable = false;
/** Whether this build has the folders-only picker (`pick_desktop_upload_folder`). */
let folderPickerAvailable = false;

async function loadPickerSupport() {
  if (!isTauri() || !isDesktopPlatform()) return;
  // Fails with `Command … not found` on native builds before the picker.
  const support = await ResultAsync.fromPromise(
    invoke<DesktopUploadSupport>('desktop_upload_support'),
    (error) => error
  );
  pickerAvailable = support.isOk() && support.value.picker;
  folderPickerAvailable = support.isOk() && support.value.folderPicker === true;
}
/** Settles once the startup probe has answered; it never rejects. */
export const pickerSupportLoaded = loadPickerSupport();
fireAndForget(pickerSupportLoaded, 'desktop-upload-picker');

/** The accept list of a file input's `accept` attribute. */
export function acceptList(accept: string | undefined): string[] {
  return (accept ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * Opens the native picker. Resolves to the picked files (empty when the user
 * cancels), or null when there is no native picker or it failed, so the
 * caller opens its file input instead.
 */
async function pickDesktopUploadFiles(
  options: PickOptions
): Promise<File[] | null> {
  const picked = await ResultAsync.fromPromise(
    invoke<NativeStagedUploadData[]>('pick_desktop_upload_files', {
      multiple: options.multiple ?? false,
      accept: options.accept ?? [],
    }),
    (error) => error
  );
  if (picked.isErr()) {
    Telemetry.error(picked.error, { surface: 'desktop-upload-picker' });
    return null;
  }
  const files = await Promise.all(picked.value.map(pickedFile));
  return files.filter((file): file is File => file !== null);
}

/** A picked file as the upload pipeline takes it; see the module comment. */
async function pickedFile(item: NativeStagedUploadData): Promise<File | null> {
  const path = item.previewPath;
  if (path && item.size !== null && item.size < NATIVE_UPLOAD_MIN_BYTES) {
    const read = await readLocalFile(path, item);
    if (read) return read;
  }
  return createNativeStagedUploadFile('desktop-file', item);
}

/** Reads a picked file through the asset protocol, which streams it. */
async function readLocalFile(
  path: string,
  item: Pick<NativeStagedUploadData, 'name' | 'mimeType' | 'lastModified'>
): Promise<File | null> {
  const response = await ResultAsync.fromPromise(
    webviewFetch(convertFileSrc(path)),
    (error) => error
  );
  if (response.isErr() || !response.value.ok) return null;
  const blob = await ResultAsync.fromPromise(
    response.value.blob(),
    (error) => error
  );
  if (blob.isErr()) return null;
  return new File([blob.value], item.name ?? '', {
    type: item.mimeType ?? blob.value.type,
    lastModified: item.lastModified ?? undefined,
  });
}

/**
 * Picks files for an upload: in the desktop app with the native picker, and
 * otherwise through `openFileInput`, which must deliver its own files (an
 * input's `change`). Resolves to what the native picker returned, or empty
 * when the file input opened.
 *
 * Call it inside the click that asks: a browser opens a file input only then.
 */
export async function pickUploadFilesOrOpenInput(
  openFileInput: () => void,
  options: PickOptions = {}
): Promise<File[]> {
  if (!pickerAvailable) {
    openFileInput();
    return [];
  }
  const startedAt = performance.now();
  const files = await pickDesktopUploadFiles(options);
  if (files !== null) return files;
  if (performance.now() - startedAt < INPUT_FALLBACK_WINDOW_MS) openFileInput();
  return [];
}

/**
 * Picks a folder for an upload: in the desktop app with the native folders-only
 * picker, and otherwise through `openFolderInput` (a `webkitdirectory` input,
 * which delivers its own files). The desktop webview's folder input opens a
 * panel that also takes files and looks like Add files, so the app uses its
 * own. Each file comes back read into a real `File` whose `webkitRelativePath`
 * keeps the folder's structure (`Brand kit/logos/mark.svg`), as a browser's
 * folder input gives it, so the folder can be zipped as on the web.
 *
 * A folder past the folder upload limits is refused before anything is read,
 * and whatever the pick leaves out is counted in a toast, never dropped
 * silently.
 *
 * Call it inside the click that asks: a browser opens a file input only then.
 */
export async function pickUploadFolderOrOpenInput(
  openFolderInput: () => void
): Promise<File[]> {
  // Builds without the command (or before the startup probe answers) open
  // the folder input inside the click, as before.
  if (!folderPickerAvailable) {
    openFolderInput();
    return [];
  }
  const startedAt = performance.now();
  const picked = await ResultAsync.fromPromise(
    invoke<NativeFolder>('pick_desktop_upload_folder'),
    (error) => error
  );
  if (picked.isErr()) {
    Telemetry.error(picked.error, { surface: 'desktop-upload-folder-picker' });
    return folderPickFailed(picked.error, startedAt, openFolderInput);
  }
  const folder = picked.value;
  if (folder.truncated) {
    toast.failure('That folder is too big to upload', {
      subtext: `It has more than ${MAX_FOLDER_FILE_COUNT.toLocaleString()} files. Pick a smaller folder.`,
    });
    return [];
  }
  const bytes = folder.files.reduce((total, file) => total + file.size, 0);
  if (bytes > MAX_FOLDER_BYTE_SIZE) {
    toast.failure('That folder is too big to upload', {
      subtext: 'It is over 3 GB. Pick a smaller folder.',
    });
    return [];
  }
  const read = await readFolderFiles(folder.files);
  const files = read.filter((file): file is File => file !== null);
  reportLeftOut(folder.skipped + read.length - files.length);
  return files;
}

/**
 * The native picker failed. Inside the click's user activation the folder
 * input opens instead; later, the next click goes straight to the input,
 * since this build's picker can't be trusted.
 */
function folderPickFailed(
  error: unknown,
  startedAt: number,
  openFolderInput: () => void
): File[] {
  folderPickerAvailable = false;
  if (performance.now() - startedAt < INPUT_FALLBACK_WINDOW_MS) {
    openFolderInput();
    return [];
  }
  toast.failure("Couldn't open that folder", {
    subtext:
      typeof error === 'string' && error ? error : 'Try Add folder again.',
  });
  return [];
}

function reportLeftOut(count: number) {
  if (count <= 0) return;
  toast.alert(
    count === 1 ? '1 item was left out' : `${count} items were left out`,
    {
      subtext:
        "Hidden files, shortcuts and files that couldn't be read aren't uploaded.",
    }
  );
}

/** Reads the picked files a few at a time, in the folder's order. */
async function readFolderFiles(
  items: NativeFolderFile[]
): Promise<(File | null)[]> {
  const out: (File | null)[] = new Array(items.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await folderFile(items[index]);
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(FOLDER_READ_CONCURRENCY, items.length) },
      worker
    )
  );
  return out;
}

/** A picked folder's file, read in full and placed at its folder path. */
async function folderFile(item: NativeFolderFile): Promise<File | null> {
  if (!item.previewPath) return null;
  const file = await readLocalFile(item.previewPath, item);
  if (!file) return null;
  Object.defineProperty(file, 'webkitRelativePath', {
    value: item.relativePath,
    configurable: true,
  });
  return file;
}
