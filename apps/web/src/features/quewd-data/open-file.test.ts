import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ answer: vi.fn(), external: vi.fn() }));
vi.mock('./api', () => ({ quewdFileUrl: mocks.answer }));
vi.mock('@core/util/url', () => ({ openExternalUrl: mocks.external }));
vi.mock('@core/util/platform', () => ({
  isTauri: () => false,
  getNativeMobilePlatform: () => undefined,
}));

import {
  closeQuewdFile,
  openQuewdFile,
  quewdFileFailed,
  quewdFilePlayed,
  quewdFileView,
  quewdViewer,
  RENEW_AFTER_MS,
  SIGN_AFTER_STEP_MS,
  showQuewdFile,
} from './open-file';

const ok = (url: string) => ({ isOk: () => true, value: { url } });
const file = (name: string, size = 1) => ({
  id: name,
  name,
  type: 'video',
  size,
});
const shown = () => {
  const v = quewdViewer();
  return v?.files[v.index];
};
const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const afterStep = () => settle(SIGN_AFTER_STEP_MS + 20);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  mocks.answer.mockReset();
  closeQuewdFile();
});

it('shows a video in the app at once, then plays it, with no tab', async () => {
  const open = vi.spyOn(window, 'open');
  mocks.answer.mockResolvedValue(ok('https://files.test/a'));
  const opening = openQuewdFile(file('a.mp4'));
  expect(shown()).toMatchObject({ view: 'video', url: undefined });
  await opening;
  expect(shown()).toMatchObject({ url: 'https://files.test/a' });
  expect(open).not.toHaveBeenCalled();
});

it('steps to the next picture or video of the folder, not to documents', async () => {
  mocks.answer.mockImplementation(async (id: string) => ok(`https://f/${id}`));
  const list = [file('a.mp4'), file('notes.docx'), file('b.png')];
  await openQuewdFile(list[0], list);
  expect(quewdViewer()?.files.map((f) => f.file.name)).toEqual([
    'a.mp4',
    'b.png',
  ]);
  showQuewdFile(1);
  await afterStep();
  expect(shown()).toMatchObject({ view: 'image', url: 'https://f/b.png' });
});

it('code ending in .ts is not a video', () => {
  expect(quewdFileView(file('index.ts'))).toBe('other');
  expect(quewdFileView(file('types.d.ts'))).toBe('other');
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
  expect(quewdViewer()).toBeUndefined();
});

it('offers the document in the viewer when the tab was blocked', async () => {
  vi.spyOn(window, 'open').mockReturnValue(null);
  mocks.answer.mockResolvedValue(ok('https://files.test/d'));
  await openQuewdFile(file('notes.docx'));
  expect(shown()).toMatchObject({ view: 'other', url: 'https://files.test/d' });
});

it('says so when there is no address, and closes the empty tab', async () => {
  const tab = { opener: {}, location: { replace: vi.fn() }, close: vi.fn() };
  vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  mocks.answer.mockRejectedValue(new Error('offline'));
  await openQuewdFile(file('notes.docx'));
  expect(tab.close).toHaveBeenCalled();
  expect(shown()?.problem).toBe('address');
});

it('a format the browser cannot play says so', async () => {
  mocks.answer.mockResolvedValue(ok('https://files.test/a'));
  await openQuewdFile(file('a.mov'));
  quewdFileFailed('a.mov', 2, false);
  expect(shown()?.problem).toBe('format');
  expect(mocks.answer).toHaveBeenCalledOnce();
});

it('a network failure renews once and resumes; failing again before playing is final', async () => {
  mocks.answer.mockResolvedValue(ok('https://files.test/b'));
  await openQuewdFile(file('b.mp4'));
  mocks.answer.mockResolvedValue(ok('https://files.test/b2'));
  quewdFileFailed('b.mp4', 3725.5, true);
  await settle();
  expect(shown()).toMatchObject({
    url: 'https://files.test/b2',
    startAt: 3725.5,
    problem: undefined,
  });
  quewdFileFailed('b.mp4', 3725.5, true);
  expect(shown()?.problem).toBe('format');
  expect(mocks.answer).toHaveBeenCalledTimes(2);
});

it('after playing again, a later failure may renew again', async () => {
  mocks.answer.mockResolvedValue(ok('https://files.test/c'));
  await openQuewdFile(file('c.mp4'));
  quewdFileFailed('c.mp4', 3, true);
  await settle();
  quewdFilePlayed('c.mp4');
  quewdFileFailed('c.mp4', 9, true);
  await settle();
  expect(shown()).toMatchObject({ startAt: 9, problem: undefined });
  expect(mocks.answer).toHaveBeenCalledTimes(3);
});

it('a late answer for a file does not overwrite a newer one', async () => {
  const answers: Array<(value: unknown) => void> = [];
  mocks.answer.mockImplementation(
    () => new Promise((resolve) => answers.push(resolve))
  );
  const opening = openQuewdFile(file('d.mp4'));
  quewdFileFailed('d.mp4', 0, true); // no url yet: ignored
  answers[0](ok('https://f/d1'));
  await opening;
  quewdFileFailed('d.mp4', 1, true); // asks again
  quewdFilePlayed('d.mp4');
  quewdFileFailed('d.mp4', 1, true); // url cleared meanwhile: ignored
  answers[1]?.(ok('https://f/d2'));
  await settle();
  expect(shown()).toMatchObject({ url: 'https://f/d2', problem: undefined });
});

it('steps held down sign only the file they stop on', async () => {
  mocks.answer.mockImplementation(async (id: string) => ok(`https://f/${id}`));
  const list = ['1', '2', '3', '4'].map((n) => file(`${n}.mp4`));
  await openQuewdFile(list[0], list);
  for (const index of [1, 2, 3]) showQuewdFile(index);
  await afterStep();
  expect(mocks.answer.mock.calls.map(([id]) => id)).toEqual(['1.mp4', '4.mp4']);
});

it('a link older than the renew time is replaced before showing', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  mocks.answer.mockImplementation(async () => ok(`https://f/${Date.now()}`));
  const list = [file('a.mp4'), file('b.mp4')];
  await openQuewdFile(list[0], list);
  const first = shown()?.url;
  vi.setSystemTime(Date.now() + RENEW_AFTER_MS + 1);
  showQuewdFile(1);
  showQuewdFile(0);
  await afterStep();
  expect(shown()?.url).not.toBe(first);
});

it('does not bring back a file closed while its address was on its way', async () => {
  let answer: (value: unknown) => void = () => undefined;
  mocks.answer.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const opening = openQuewdFile(file('a.mp4'));
  closeQuewdFile();
  answer(ok('https://files.test/a'));
  await opening;
  expect(quewdViewer()).toBeUndefined();
});

it('starts a video at the given second once, not again after it played', async () => {
  mocks.answer.mockResolvedValue(ok('https://files.test/a'));
  await openQuewdFile(file('a.mp4'), [file('a.mp4'), file('b.mp4')], {
    startAt: 12,
  });
  expect(shown()).toMatchObject({ startAt: 12 });
  expect(quewdViewer()?.files[1]?.startAt).toBeUndefined();
  quewdFilePlayed('a.mp4');
  expect(shown()?.startAt).toBeUndefined();
});
