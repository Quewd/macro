import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ answer: vi.fn(), external: vi.fn() }));
vi.mock('./api', () => ({ quewdFileUrl: mocks.answer }));
vi.mock('@core/util/url', () => ({ openExternalUrl: mocks.external }));
vi.mock('@core/util/platform', () => ({
  isTauri: () => false,
  getNativeMobilePlatform: () => undefined,
}));

import { closeQuewdFile, openedFile, openQuewdFile } from './open-file';

const ok = (url: string) => ({ isOk: () => true, value: { url } });
const file = (name: string) => ({ id: name, name, type: 'video', size: 1 });

beforeEach(() => {
  vi.restoreAllMocks();
  mocks.answer.mockReset();
  closeQuewdFile();
});

it('shows a video in the app and opens no tab', async () => {
  const open = vi.spyOn(window, 'open');
  mocks.answer.mockResolvedValue(ok('https://files.test/a'));
  await openQuewdFile(file('a.mp4'));
  expect(openedFile()).toMatchObject({
    view: 'video',
    url: 'https://files.test/a',
  });
  expect(open).not.toHaveBeenCalled();
});

it('opens a document in a tab asked for during the click', async () => {
  const tab = { opener: {}, location: { replace: vi.fn() }, close: vi.fn() };
  vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  mocks.answer.mockResolvedValue(ok('https://files.test/d'));
  const opening = openQuewdFile(file('notes.docx'));
  expect(window.open).toHaveBeenCalledOnce();
  await opening;
  expect(tab.opener).toBeNull();
  expect(tab.location.replace).toHaveBeenCalledWith('https://files.test/d');
  expect(openedFile()).toBeUndefined();
});

it('offers the document in the viewer when the tab was blocked', async () => {
  vi.spyOn(window, 'open').mockReturnValue(null);
  mocks.answer.mockResolvedValue(ok('https://files.test/d'));
  await openQuewdFile(file('notes.docx'));
  expect(openedFile()).toMatchObject({
    view: 'other',
    url: 'https://files.test/d',
  });
});

it('says so when there is no address, and closes the empty tab', async () => {
  const tab = { opener: {}, location: { replace: vi.fn() }, close: vi.fn() };
  vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  mocks.answer.mockRejectedValue(new Error('offline'));
  await openQuewdFile(file('notes.docx'));
  expect(tab.close).toHaveBeenCalled();
  expect(openedFile()?.problem).toBe('address');
});

it('does not bring back a file closed while its address was on its way', async () => {
  let answer: (value: unknown) => void = () => undefined;
  mocks.answer.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const opening = openQuewdFile(file('a.mp4'));
  closeQuewdFile();
  answer(ok('https://files.test/a'));
  await opening;
  expect(openedFile()).toBeUndefined();
});

it('takes the message away when a second try opens the document', async () => {
  const tab = { opener: {}, location: { replace: vi.fn() }, close: vi.fn() };
  vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  mocks.answer.mockResolvedValueOnce({ isOk: () => false });
  await openQuewdFile(file('notes.docx'));
  expect(openedFile()?.problem).toBe('address');
  mocks.answer.mockResolvedValue(ok('https://files.test/d'));
  await openQuewdFile(file('notes.docx'));
  expect(openedFile()).toBeUndefined();
});
