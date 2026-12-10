import { expect, it, vi } from 'vitest';
import { openFilePicker, openFolderPicker } from './filePicker';

const pick = vi.hoisted(() => vi.fn<() => Promise<File[]>>());
const pickFolder = vi.hoisted(() =>
  vi.fn<(openInput: () => void) => Promise<File[]>>()
);

vi.mock('@core/util/desktopUploadPicker', () => ({
  acceptList: () => [],
  pickUploadFilesOrOpenInput: pick,
  pickUploadFolderOrOpenInput: pickFolder,
}));

const PICKED = [new File(['x'], '.env'), new File(['x'], 'report.pdf')];

it('leaves dotfiles out of native picks', async () => {
  pick.mockResolvedValue(PICKED);
  const onSelect = vi.fn();

  openFilePicker({ nativeUpload: true }, onSelect);

  await vi.waitFor(() => expect(onSelect).toHaveBeenCalledOnce());
  expect(onSelect.mock.calls[0][0].map((file: File) => file.name)).toEqual([
    'report.pdf',
  ]);
});

it('keeps dotfiles in native picks when asked to', async () => {
  pick.mockResolvedValue(PICKED);
  const onSelect = vi.fn();

  openFilePicker({ nativeUpload: true, filterDotfiles: false }, onSelect);

  await vi.waitFor(() => expect(onSelect).toHaveBeenCalledOnce());
  expect(onSelect.mock.calls[0][0]).toHaveLength(2);
});

/** The hidden input a picker opened, caught as it is clicked. */
function catchInput() {
  const clicked: HTMLInputElement[] = [];
  const click = vi
    .spyOn(HTMLInputElement.prototype, 'click')
    .mockImplementation(function (this: HTMLInputElement) {
      clicked.push(this);
    });
  return { clicked, restore: () => click.mockRestore() };
}

it('Add files and Add folder open different pickers: files, then a folder', () => {
  const input = catchInput();
  openFilePicker({ multiple: true }, vi.fn());
  openFolderPicker({}, vi.fn());
  input.restore();

  const [files, folder] = input.clicked;
  expect(files.hasAttribute('webkitdirectory')).toBe(false);
  expect(files.multiple).toBe(true);
  expect(folder.hasAttribute('webkitdirectory')).toBe(true);
  expect(folder.hasAttribute('directory')).toBe(true);
});

it('a folder pick keeps every nested file with its path', async () => {
  const input = catchInput();
  const onSelect = vi.fn();
  openFolderPicker({}, onSelect);
  input.restore();
  const picked = [
    pathed('Brand kit/brief.txt'),
    pathed('Brand kit/logos/dark/mark.png'),
    pathed('Brand kit/.DS_Store'),
  ];
  Object.defineProperty(input.clicked[0], 'files', { value: picked });
  input.clicked[0].dispatchEvent(new Event('change'));

  await vi.waitFor(() => expect(onSelect).toHaveBeenCalledOnce());
  expect(
    onSelect.mock.calls[0][0].map((file: File) => file.webkitRelativePath)
  ).toEqual(['Brand kit/brief.txt', 'Brand kit/logos/dark/mark.png']);
});

it('the desktop app picks a folder with its folders-only picker, never the file picker', async () => {
  pick.mockClear();
  pickFolder.mockResolvedValue([pathed('Brand kit/logos/mark.svg')]);
  const onSelect = vi.fn();

  openFolderPicker({ nativeUpload: true }, onSelect);

  await vi.waitFor(() => expect(onSelect).toHaveBeenCalledOnce());
  expect(pickFolder).toHaveBeenCalledOnce();
  expect(pick).not.toHaveBeenCalled();
  expect(onSelect.mock.calls[0][0][0].webkitRelativePath).toBe(
    'Brand kit/logos/mark.svg'
  );
});

function pathed(path: string) {
  const file = new File(['x'], path.split('/').at(-1)!);
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
}
