import { render, screen, waitFor } from '@solidjs/testing-library';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { createSignal, Suspense } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  answer: (): Promise<unknown> => Promise.resolve({ isErr: () => true }),
  asked: [] as unknown[],
}));

vi.mock('@service-search/client', () => ({
  searchClient: {
    searchMedia: (request: unknown) => {
      state.asked.push(request);
      return state.answer();
    },
  },
}));
vi.mock('@app/features/drive-view/thumbnails/drive-thumbnail', () => ({
  DriveThumbnail: () => null,
}));
vi.mock('@entity', () => ({ EntityRowIcon: () => null }));
vi.mock('@app/features/quewd-data/imported-media', () => ({
  quewdFileAsEntity: () => ({}),
}));
vi.mock('@app/features/quewd-data/api', () => ({
  quewdFileUrl: vi.fn(),
}));
const openQuewdFile = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@app/features/quewd-data/open-file', () => ({ openQuewdFile }));

import { MediaSearchStrip } from './media-search-strip';
import { useMediaSearchFiles } from './use-media-search-files';

const ok = (quewdFiles: unknown[]) => ({
  isErr: () => false,
  isOk: () => true,
  value: { quewdFiles },
  match: (okFn: (v: unknown) => unknown) => okFn({ quewdFiles }),
});

function Harness(props: { text: () => string; active?: boolean }) {
  const files = useMediaSearchFiles(props.text, () => props.active ?? true);
  return <MediaSearchStrip files={files} />;
}

const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });
const mount = (text: () => string, active = true) =>
  render(() => (
    <QueryClientProvider client={client()}>
      <Harness text={text} active={active} />
    </QueryClientProvider>
  ));

beforeEach(() => {
  state.asked = [];
});
afterEach(() => vi.useRealTimers());

describe('the media strip', () => {
  it('never holds back what sits beside it while the request is out', async () => {
    state.answer = () => new Promise(() => {});
    render(() => (
      <QueryClientProvider client={client()}>
        <Suspense fallback={<p>loading</p>}>
          <p>text result</p>
          <Harness text={() => 'a dog'} />
        </Suspense>
      </QueryClientProvider>
    ));
    await waitFor(() => expect(state.asked.length).toBe(1));
    expect(screen.queryByText('loading')).toBeNull();
    expect(screen.getByText('text result')).toBeTruthy();
  });

  it('lists a matching video with its time', async () => {
    state.answer = () =>
      Promise.resolve(
        ok([
          {
            fileId: 'cm1',
            name: 'dog-walk.mp4',
            mime: 'video/mp4',
            size: 9,
            score: 0.3,
            segments: [{ startMs: 12000, endMs: 16000, similarity: 0.3 }],
          },
        ])
      );
    mount(() => 'a dog');
    expect(await screen.findByText('dog-walk.mp4')).toBeTruthy();
    expect(screen.getByText('0:12')).toBeTruthy();
    expect(state.asked).toEqual([{ query: 'a dog', limit: 8 }]);
  });

  it('opens a match in the app viewer at its time, not in a new tab', async () => {
    const opened = vi.spyOn(window, 'open');
    state.answer = () =>
      Promise.resolve(
        ok([
          {
            fileId: 'cm1',
            name: 'dog-walk.mp4',
            mime: 'video/mp4',
            size: 9,
            score: 0.3,
            segments: [{ startMs: 12000, endMs: 16000, similarity: 0.3 }],
          },
          {
            fileId: 'cm2',
            name: 'dog.jpg',
            mime: 'image/jpeg',
            size: 3,
            score: 0.2,
            segments: [],
          },
        ])
      );
    mount(() => 'a dog');
    (await screen.findByText('dog-walk.mp4')).click();
    expect(openQuewdFile).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'cm1', name: 'dog-walk.mp4' }),
      [
        expect.objectContaining({ id: 'cm1' }),
        expect.objectContaining({ id: 'cm2' }),
      ],
      { startAt: 12 }
    );
    expect(opened).not.toHaveBeenCalled();
  });

  it('shows nothing, and no error, when the feature is off or failing', async () => {
    for (const failure of [
      () => Promise.reject(new Error('503')),
      () => Promise.resolve({ isErr: () => true, isOk: () => false }),
    ]) {
      state.answer = failure;
      state.asked = [];
      const view = mount(() => 'a dog');
      await waitFor(() => expect(state.asked.length).toBe(1));
      await new Promise((r) => setTimeout(r, 50));
      expect(
        view.container.querySelector('[data-media-search-strip]')
      ).toBeNull();
      expect(view.container.textContent).toBe('');
      view.unmount();
    }
  });

  it('asks nothing outside the Search view or for operator text', async () => {
    state.answer = () => Promise.resolve(ok([]));
    mount(() => 'a dog', false);
    mount(() => 'type:pdf dog');
    await new Promise((r) => setTimeout(r, 450));
    expect(state.asked).toEqual([]);
  });

  it('waits for typing to pause before asking', async () => {
    state.answer = () => Promise.resolve(ok([]));
    const [text, setText] = createSignal('d');
    mount(text);
    for (const next of ['do', 'dog']) setText(next);
    await new Promise((r) => setTimeout(r, 450));
    expect(state.asked).toEqual([{ query: 'dog', limit: 8 }]);
  });
});
