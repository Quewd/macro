import { cleanup, fireEvent, render, waitFor } from '@solidjs/testing-library';
import { afterEach, expect, it, vi } from 'vitest';

type Picked = (files: File[]) => void | Promise<void>;
const upload = vi.hoisted(() => ({
  openFilePicker: vi.fn<(options: object, onSelect: Picked) => void>(),
  openFolderPicker: vi.fn<(options: object, onSelect: Picked) => void>(),
  handleFolderSelect: vi.fn(),
  handleFileFolderDrop: vi.fn(),
}));
vi.mock('@core/util/upload', () => upload);
vi.mock('@property/tags', () => ({
  useLocalDocTags: () => ({}),
  InlineTagsPill: () => <button type="button">Add tags</button>,
}));

import { CreateFolder } from './create-folder';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function open() {
  return render(() => (
    <CreateFolder
      commands={{
        create: vi.fn(async () => 'folder-id'),
        saveTags: vi.fn(async () => {}),
        upload: vi.fn(async () => {}),
      }}
      onClose={vi.fn()}
      onSubmit={vi.fn()}
    />
  ));
}

function pathed(path: string) {
  const file = new File(['x'], path.split('/').at(-1)!);
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
}

it('Add folder picks a whole folder and keeps its nested files; Add files picks files', async () => {
  // The zip step: one entry per picked folder, named for its top folder.
  upload.handleFolderSelect.mockImplementation(
    async (files: File[], ready: (entries: object[]) => void) => {
      const top = files[0].webkitRelativePath.split('/')[0];
      await ready([{ file: new File([], `${top}.zip`), isFolder: true }]);
    }
  );
  const view = open();

  fireEvent.click(view.getByRole('button', { name: 'Add folder' }));
  expect(upload.openFolderPicker).toHaveBeenCalledOnce();
  expect(upload.openFilePicker).not.toHaveBeenCalled();
  expect(upload.openFolderPicker.mock.calls[0][0]).toEqual({
    nativeUpload: true,
  });
  const nested = [
    pathed('Brand kit/brief.txt'),
    pathed('Brand kit/logos/mark.svg'),
    pathed('Brand kit/logos/dark/mark.png'),
  ];
  await upload.openFolderPicker.mock.calls[0][1](nested);
  expect(upload.handleFolderSelect.mock.calls[0][0]).toEqual(nested);
  await waitFor(() =>
    expect(
      view.getByRole('list', { name: 'Folder contents' }).textContent
    ).toContain('Brand kit')
  );

  fireEvent.click(view.getByRole('button', { name: 'Add files' }));
  expect(upload.openFilePicker).toHaveBeenCalledOnce();
  expect(upload.openFolderPicker).toHaveBeenCalledOnce();
});

it('offers only Cancel and Create folder, with tags: no Clear Draft, destination line, expand or close', () => {
  const view = open();

  expect(view.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  expect(view.getByRole('button', { name: 'Create folder' })).toBeTruthy();
  expect(view.getByRole('button', { name: 'Add tags' })).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Clear Draft' })).toBeNull();
  expect(view.queryByText(/^Inside /)).toBeNull();
  expect(
    view.queryByRole('button', { name: 'Continue editing in split' })
  ).toBeNull();
  expect(view.queryByRole('button', { name: 'Close' })).toBeNull();
});
