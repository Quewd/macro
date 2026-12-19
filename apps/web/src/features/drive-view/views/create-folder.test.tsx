import { cleanup, fireEvent, render } from '@solidjs/testing-library';
import { afterEach, expect, it, vi } from 'vitest';

const upload = vi.hoisted(() => ({
  openFilePicker: vi.fn(),
  openFolderPicker: vi.fn(),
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

it('the drop zone is drag and drop only: "Upload Files Here", its subtitle, no pick buttons', () => {
  const view = open();

  expect(view.getByText('Upload Files Here')).toBeTruthy();
  expect(
    view.getByText('Add everything you want inside this folder.')
  ).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Add files' })).toBeNull();
  expect(view.queryByRole('button', { name: 'Add folder' })).toBeNull();
  expect(upload.openFilePicker).not.toHaveBeenCalled();
  expect(upload.openFolderPicker).not.toHaveBeenCalled();
  // The folder name is still typed straight into the title.
  const name = view.getByRole('textbox', { name: 'Folder name' });
  fireEvent.input(name, { target: { value: 'Brand kit' } });
  expect((name as HTMLInputElement).value).toBe('Brand kit');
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

it('keeps the name field focused when a closing menu hands focus back to its trigger', async () => {
  vi.useFakeTimers();
  try {
    const view = open();
    const name = view.getByRole('textbox', { name: 'Folder name' });
    // The New menu closes after mount and returns focus to its trigger.
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    await vi.advanceTimersByTimeAsync(400);
    expect(document.activeElement).toBe(name);
    trigger.remove();
  } finally {
    vi.useRealTimers();
  }
});
