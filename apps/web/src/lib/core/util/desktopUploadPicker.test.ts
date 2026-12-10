import { beforeEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({
  tauri: true,
  desktop: true,
  invoke: vi.fn<(command: string, args?: unknown) => Promise<unknown>>(),
}));
const telemetryError = vi.hoisted(() => vi.fn());
const webviewFetch = vi.hoisted(() => vi.fn<typeof fetch>());
const toast = vi.hoisted(() => ({ failure: vi.fn(), alert: vi.fn() }));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: native.invoke,
  convertFileSrc: (path: string) => `asset://${path}`,
  Channel: class {},
}));
vi.mock('@core/util/platform', () => ({
  isTauri: () => native.tauri,
  isDesktopPlatform: () => native.desktop,
}));
vi.mock('@core/util/platformFetch', () => ({ webviewFetch }));
vi.mock('@core/util/hashFile', () => ({ hashFile: vi.fn() }));
vi.mock('@core/util/hash', () => ({ contentHash: vi.fn() }));
vi.mock('@core/component/Toast/Toast', () => ({ toast }));
vi.mock('@macro-inc/observability', () => ({
  Telemetry: { error: telemetryError, warn: vi.fn() },
}));

/** Loads the module afresh, so it asks the native build for support again. */
async function loadPicker(support: () => Promise<unknown>) {
  vi.resetModules();
  native.invoke.mockReset();
  native.invoke.mockImplementation((command) =>
    command === 'desktop_upload_support' ? support() : Promise.resolve([])
  );
  const picker = await import('./desktopUploadPicker');
  await picker.pickerSupportLoaded;
  return picker;
}

beforeEach(() => {
  native.tauri = true;
  native.desktop = true;
  telemetryError.mockClear();
  webviewFetch.mockReset();
  toast.failure.mockClear();
  toast.alert.mockClear();
  vi.restoreAllMocks();
});

it('opens the file input within the click without a native picker', async () => {
  const { pickUploadFilesOrOpenInput } = await loadPicker(() =>
    Promise.reject(new Error('Command desktop_upload_support not found'))
  );
  const openFileInput = vi.fn();

  const picking = pickUploadFilesOrOpenInput(openFileInput);

  expect(openFileInput).toHaveBeenCalledOnce();
  await expect(picking).resolves.toEqual([]);
  expect(native.invoke).not.toHaveBeenCalledWith(
    'pick_desktop_upload_files',
    expect.anything()
  );
});

it('opens the file input on the web', async () => {
  native.tauri = false;
  native.desktop = false;
  const { pickUploadFilesOrOpenInput } = await loadPicker(async () => ({
    picker: true,
  }));
  const openFileInput = vi.fn();

  await expect(pickUploadFilesOrOpenInput(openFileInput)).resolves.toEqual([]);
  expect(openFileInput).toHaveBeenCalledOnce();
  expect(native.invoke).not.toHaveBeenCalled();
});

it('returns native picks as staged placeholder files', async () => {
  const { pickUploadFilesOrOpenInput } = await loadPicker(async () => ({
    picker: true,
  }));
  native.invoke.mockImplementation(async (command) =>
    command === 'pick_desktop_upload_files'
      ? [
          {
            token: 'desktop-file-0123',
            name: 'clip.mp4',
            mimeType: 'video/mp4',
            size: 200_000_000,
            lastModified: 1_700_000_000,
            previewPath: '/Users/someone/clip.mp4',
          },
        ]
      : undefined
  );
  const openFileInput = vi.fn();

  const files = await pickUploadFilesOrOpenInput(openFileInput, {
    multiple: true,
    accept: ['video/*', '.mov'],
  });

  expect(openFileInput).not.toHaveBeenCalled();
  expect(native.invoke).toHaveBeenCalledWith('pick_desktop_upload_files', {
    multiple: true,
    accept: ['video/*', '.mov'],
  });
  expect(files).toHaveLength(1);
  expect(files[0]).toMatchObject({ name: 'clip.mp4', type: 'video/mp4' });
  // The module instance the picker tagged with, after `resetModules`.
  const { getNativeStagedUpload } = await import(
    '@core/mobile/nativeStagedUpload'
  );
  expect(getNativeStagedUpload(files[0])).toMatchObject({
    source: 'desktop-file',
    token: 'desktop-file-0123',
    size: 200_000_000,
    previewSrc: 'asset:///Users/someone/clip.mp4',
  });
});

it('falls back to the file input when the native picker fails', async () => {
  const { pickUploadFilesOrOpenInput } = await loadPicker(async () => ({
    picker: true,
  }));
  native.invoke.mockRejectedValue(new Error('dialog failed'));
  const openFileInput = vi.fn();

  await expect(pickUploadFilesOrOpenInput(openFileInput)).resolves.toEqual([]);
  expect(openFileInput).toHaveBeenCalledOnce();
  expect(telemetryError).toHaveBeenCalledOnce();
});

it('splits an accept attribute into its entries', async () => {
  const { acceptList } = await loadPicker(async () => ({ picker: false }));
  expect(acceptList(' image/*, video/*,,.mov ')).toEqual([
    'image/*',
    'video/*',
    '.mov',
  ]);
  expect(acceptList(undefined)).toEqual([]);
});

it('reads a small picked file into a real File', async () => {
  const { pickUploadFilesOrOpenInput } = await loadPicker(async () => ({
    picker: true,
  }));
  native.invoke.mockImplementation(async (command) =>
    command === 'pick_desktop_upload_files'
      ? [
          {
            token: 'desktop-file-0123',
            name: 'photo.heic',
            mimeType: 'image/heic',
            size: 5,
            lastModified: 1_700_000_000,
            previewPath: '/Users/someone/photo.heic',
          },
        ]
      : undefined
  );
  // jsdom's File can't read a Blob from Node's Response, so hand it its own.
  webviewFetch.mockResolvedValue({
    ok: true,
    blob: async () => new Blob(['bytes']),
  } as Response);

  const [file] = await pickUploadFilesOrOpenInput(vi.fn());

  expect(webviewFetch).toHaveBeenCalledWith(
    'asset:///Users/someone/photo.heic'
  );
  expect([file.name, file.type, file.size, file.lastModified]).toEqual([
    'photo.heic',
    'image/heic',
    5,
    1_700_000_000,
  ]);
  const { getNativeStagedUpload } = await import(
    '@core/mobile/nativeStagedUpload'
  );
  expect(getNativeStagedUpload(file)).toBeUndefined();
});

it('keeps the selection lost to a late native failure out of the file input', async () => {
  const { pickUploadFilesOrOpenInput } = await loadPicker(async () => ({
    picker: true,
  }));
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  native.invoke.mockImplementation(async () => {
    now = 30_000;
    throw new Error('dialog failed');
  });
  const openFileInput = vi.fn();

  await expect(pickUploadFilesOrOpenInput(openFileInput)).resolves.toEqual([]);
  expect(openFileInput).not.toHaveBeenCalled();
  expect(telemetryError).toHaveBeenCalledOnce();
});

const folderFile = (relativePath: string, size = 5) => ({
  relativePath,
  name: relativePath.split('/').at(-1),
  mimeType: 'text/plain',
  size,
  lastModified: 1_700_000_000,
  previewPath: `/Users/someone/${relativePath}`,
});

async function loadFolderPicker(folder: unknown) {
  const picker = await loadPicker(async () => ({
    picker: true,
    folderPicker: true,
  }));
  native.invoke.mockImplementation(async (command) =>
    command === 'pick_desktop_upload_folder' ? folder : undefined
  );
  return picker;
}

it('picks a folder with the folders-only picker and keeps its nested paths', async () => {
  const { pickUploadFolderOrOpenInput } = await loadFolderPicker({
    files: [
      folderFile('Brand kit/brief.txt'),
      folderFile('Brand kit/logos/mark.svg'),
    ],
    skipped: 0,
    truncated: false,
  });
  webviewFetch.mockImplementation(
    async () =>
      ({ ok: true, blob: async () => new Blob(['bytes']) }) as Response
  );
  const openFolderInput = vi.fn();

  const files = await pickUploadFolderOrOpenInput(openFolderInput);

  expect(openFolderInput).not.toHaveBeenCalled();
  expect(native.invoke).toHaveBeenCalledWith('pick_desktop_upload_folder');
  expect(native.invoke).not.toHaveBeenCalledWith(
    'pick_desktop_upload_files',
    expect.anything()
  );
  expect(files.map((file) => [file.name, file.webkitRelativePath])).toEqual([
    ['brief.txt', 'Brand kit/brief.txt'],
    ['mark.svg', 'Brand kit/logos/mark.svg'],
  ]);
  // Real bytes, so the folder can be zipped as on the web.
  expect(files[0].size).toBe(5);
  expect(toast.alert).not.toHaveBeenCalled();
});

it('reads a big folder a few files at a time', async () => {
  const items = Array.from({ length: 40 }, (_, index) =>
    folderFile(`Footage/clip-${index}.mov`)
  );
  const { pickUploadFolderOrOpenInput } = await loadFolderPicker({
    files: items,
    skipped: 0,
    truncated: false,
  });
  let reading = 0;
  let mostAtOnce = 0;
  webviewFetch.mockImplementation(async () => {
    reading += 1;
    mostAtOnce = Math.max(mostAtOnce, reading);
    await new Promise((resolve) => setTimeout(resolve, 1));
    reading -= 1;
    return { ok: true, blob: async () => new Blob(['bytes']) } as Response;
  });

  const files = await pickUploadFolderOrOpenInput(vi.fn());

  expect(files).toHaveLength(40);
  expect(files.map((file) => file.webkitRelativePath)).toEqual(
    items.map((item) => item.relativePath)
  );
  expect(mostAtOnce).toBeLessThanOrEqual(6);
});

it('counts skipped and unreadable files in a toast instead of dropping them silently', async () => {
  const { pickUploadFolderOrOpenInput } = await loadFolderPicker({
    files: [
      folderFile('Brand kit/brief.txt'),
      folderFile('Brand kit/locked.txt'),
      { ...folderFile('Brand kit/outside.txt'), previewPath: null },
    ],
    skipped: 2,
    truncated: false,
  });
  webviewFetch.mockImplementation(async (url) =>
    String(url).includes('locked')
      ? ({ ok: false } as Response)
      : ({ ok: true, blob: async () => new Blob(['bytes']) } as Response)
  );

  const files = await pickUploadFolderOrOpenInput(vi.fn());

  expect(files.map((file) => file.name)).toEqual(['brief.txt']);
  expect(toast.alert).toHaveBeenCalledWith(
    '4 items were left out',
    expect.anything()
  );
});

it('refuses a folder past the file limit before reading anything', async () => {
  const { pickUploadFolderOrOpenInput } = await loadFolderPicker({
    files: [folderFile('Footage/a.mov')],
    skipped: 0,
    truncated: true,
  });

  await expect(pickUploadFolderOrOpenInput(vi.fn())).resolves.toEqual([]);
  expect(webviewFetch).not.toHaveBeenCalled();
  expect(toast.failure).toHaveBeenCalledWith(
    'That folder is too big to upload',
    { subtext: expect.stringContaining('10,000 files') }
  );
});

it('refuses a folder past the size limit before reading anything', async () => {
  const { pickUploadFolderOrOpenInput } = await loadFolderPicker({
    files: [
      folderFile('Footage/a.mov', 2_000_000_000),
      folderFile('Footage/b.mov', 2_000_000_000),
    ],
    skipped: 0,
    truncated: false,
  });

  await expect(pickUploadFolderOrOpenInput(vi.fn())).resolves.toEqual([]);
  expect(webviewFetch).not.toHaveBeenCalled();
  expect(toast.failure).toHaveBeenCalledWith(
    'That folder is too big to upload',
    { subtext: expect.stringContaining('3 GB') }
  );
});

it('opens the folder input on a build without the folders-only picker', async () => {
  const { pickUploadFolderOrOpenInput } = await loadPicker(async () => ({
    picker: true,
  }));
  const openFolderInput = vi.fn();

  await expect(pickUploadFolderOrOpenInput(openFolderInput)).resolves.toEqual(
    []
  );
  expect(openFolderInput).toHaveBeenCalledOnce();
  expect(native.invoke).not.toHaveBeenCalledWith('pick_desktop_upload_folder');
});

it('opens the folder input on an older build that cannot answer the probe', async () => {
  const { pickUploadFolderOrOpenInput } = await loadPicker(() =>
    Promise.reject(new Error('Command desktop_upload_support not found'))
  );
  const openFolderInput = vi.fn();

  const picking = pickUploadFolderOrOpenInput(openFolderInput);

  // Synchronously, inside the click's user activation.
  expect(openFolderInput).toHaveBeenCalledOnce();
  await expect(picking).resolves.toEqual([]);
  expect(native.invoke).not.toHaveBeenCalledWith('pick_desktop_upload_folder');
});

it('falls back to the folder input when the native picker fails at once', async () => {
  const { pickUploadFolderOrOpenInput } = await loadPicker(async () => ({
    picker: true,
    folderPicker: true,
  }));
  native.invoke.mockImplementation(async (command) => {
    if (command === 'pick_desktop_upload_folder')
      throw 'Command pick_desktop_upload_folder not found';
    return undefined;
  });
  const openFolderInput = vi.fn();

  await expect(pickUploadFolderOrOpenInput(openFolderInput)).resolves.toEqual(
    []
  );
  expect(openFolderInput).toHaveBeenCalledOnce();
  expect(toast.failure).not.toHaveBeenCalled();
});

it('says so on a late failure, and the next click uses the folder input', async () => {
  const { pickUploadFolderOrOpenInput } = await loadPicker(async () => ({
    picker: true,
    folderPicker: true,
  }));
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  native.invoke.mockImplementation(async (command) => {
    if (command === 'pick_desktop_upload_folder') {
      now.mockReturnValue(5_000);
      throw 'Pick a folder, not a whole drive.';
    }
    return undefined;
  });
  const openFolderInput = vi.fn();

  await expect(pickUploadFolderOrOpenInput(openFolderInput)).resolves.toEqual(
    []
  );
  expect(openFolderInput).not.toHaveBeenCalled();
  expect(toast.failure).toHaveBeenCalledWith("Couldn't open that folder", {
    subtext: 'Pick a folder, not a whole drive.',
  });

  const nextClick = pickUploadFolderOrOpenInput(openFolderInput);
  expect(openFolderInput).toHaveBeenCalledOnce();
  await nextClick;
});
