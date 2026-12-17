import { cleanup, render, waitFor } from '@solidjs/testing-library';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { createSignal, Suspense } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { QuewdFilePlace } from './api';

const api = vi.hoisted(() => ({
  listQuewdItems: vi.fn(),
  listQuewdFilesIn: vi.fn(),
}));
vi.mock('./api', () => api);
vi.mock('./sounds-api', () => ({ listPacks: vi.fn(), listSounds: vi.fn() }));
vi.mock('@core/util/result', () => ({
  throwOnErr: (f: () => Promise<unknown>) => f(),
}));

import { useQuewdFiles } from './queries';

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

function mount(place: () => QuewdFilePlace | undefined) {
  let files!: ReturnType<typeof useQuewdFiles>;
  const Probe = () => {
    files = useQuewdFiles(place);
    return (
      <p>
        {files.ready() ? 'ready' : 'waiting'}:
        {files
          .items()
          .map((f) => f.quewdId)
          .join()}
      </p>
    );
  };
  const view = render(() => (
    <QueryClientProvider client={new QueryClient()}>
      <Suspense fallback={<p>blank page</p>}>
        <Probe />
      </Suspense>
    </QueryClientProvider>
  ));
  return { text: () => view.container.textContent, files: () => files };
}

it('asks only for the open folder, never for the whole list', async () => {
  const answers = new Map<string, (v: unknown) => void>();
  api.listQuewdFilesIn.mockImplementation(
    (at: QuewdFilePlace) =>
      new Promise((done) =>
        answers.set(at === 'loose' ? 'loose' : at.folderId, done)
      )
  );
  const [place, setPlace] = createSignal<QuewdFilePlace | undefined>();
  const { text } = mount(place);
  expect(text()).toBe('waiting:');
  expect(api.listQuewdFilesIn).not.toHaveBeenCalled();

  setPlace({ folderId: 'a' });
  await waitFor(() => expect(answers.has('a')).toBe(true));
  // Still the page, not the fallback around it, while a folder loads.
  expect(text()).toBe('waiting:');
  answers.get('a')?.({ scoped: true, items: [{ quewdId: 'in-a' }] });
  await waitFor(() => expect(text()).toBe('ready:in-a'));

  // Another folder never shows the last one's files as its own.
  setPlace({ folderId: 'b' });
  await waitFor(() => expect(text()).toBe('waiting:'));
  answers.get('b')?.({ scoped: true, items: [{ quewdId: 'in-b' }] });
  await waitFor(() => expect(text()).toBe('ready:in-b'));

  setPlace('loose');
  await waitFor(() => expect(answers.has('loose')).toBe(true));
  expect(api.listQuewdItems).not.toHaveBeenCalled();
});

it('says a list failed instead of showing an empty folder', async () => {
  api.listQuewdFilesIn.mockRejectedValue(new Error('down'));
  const { files } = mount(() => ({ folderId: 'a' }));
  await waitFor(() => expect(files().error()).toBe(true), { timeout: 12_000 });
  expect(files().ready()).toBe(false);
}, 15_000);

it('downloads the whole list once, not once per folder, from an older server', async () => {
  const file = (quewdId: string, folderId: string) => ({
    quewdId,
    metadata: { folderId },
  });
  // No `scoped`: it ignored the place and sent everything.
  api.listQuewdFilesIn.mockResolvedValue({
    items: [file('in-a', 'a'), file('in-b', 'b'), file('also-b', 'b')],
  });
  const [place, setPlace] = createSignal<QuewdFilePlace>({ folderId: 'a' });
  const { text } = mount(place);
  await waitFor(() => expect(text()).toBe('ready:in-a'));
  setPlace({ folderId: 'b' });
  await waitFor(() => expect(text()).toBe('ready:in-b,also-b'));
  expect(api.listQuewdFilesIn).toHaveBeenCalledTimes(1);
});
