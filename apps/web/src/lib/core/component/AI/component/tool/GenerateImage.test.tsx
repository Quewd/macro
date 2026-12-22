import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { err, ok } from 'neverthrow';
import type { Component, JSX, ParentProps } from 'solid-js';
import { createSignal } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const studio = vi.hoisted(() => ({ saveToAssets: vi.fn(), record: vi.fn() }));
vi.mock('@app/features/studio/queries/client', () => ({
  studioClient: { saveToAssets: studio.saveToAssets, record: studio.record },
}));
vi.mock('@ui', () => ({
  Layer: (props: ParentProps) => props.children,
  Button: (props: JSX.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" onClick={props.onClick}>
      {props.children}
    </button>
  ),
}));

const { generateImageHandler } = await import('./GenerateImage');

type Data = {
  url?: string;
  width?: number;
  height?: number;
  studioGenerationId?: string;
  savedToAssets?: boolean;
  historyRetry?: Record<string, unknown>;
};

const IMAGE = {
  url: 'https://static.example.test/fox.png',
  width: 8,
  height: 8,
};

let client: QueryClient;
let refreshes: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient();
  refreshes = vi.spyOn(client, 'invalidateQueries');
});
afterEach(cleanup);

/** Render the card; the returned setter patches its response like the stream. */
function renderCard(initial?: Data) {
  const [data, setData] = createSignal<Data | undefined>(initial);
  render(() => (
    <QueryClientProvider client={client}>
      <Dynamic
        component={
          generateImageHandler.render as Component<Record<string, unknown>>
        }
        tool={{ name: 'GenerateImage', data: { prompt: 'a fox' } }}
        response={data() ? { data: data() } : undefined}
        renderContext={{
          isStreaming: false,
          grouped: false,
          followedBy: () => false,
        }}
      />
    </QueryClientProvider>
  ));
  return setData;
}

it('never copies an image itself: the server files it', async () => {
  const respond = renderCard();
  respond({ ...IMAGE, studioGenerationId: 'gen-1', savedToAssets: true });
  await Promise.resolve();
  expect(studio.saveToAssets).not.toHaveBeenCalled();
  expect(screen.queryByText(/Not saved to Assets/)).toBeNull();
});

it('refreshes Studio History once when the id arrives in a later patch', async () => {
  const respond = renderCard();
  respond({ ...IMAGE });
  await Promise.resolve();
  expect(refreshes).not.toHaveBeenCalled();
  respond({ ...IMAGE, studioGenerationId: 'gen-1', savedToAssets: true });
  await Promise.resolve();
  expect(refreshes).toHaveBeenCalledTimes(1);
});

it('a reopened thread reads nothing', async () => {
  renderCard({ ...IMAGE, studioGenerationId: 'gen-1', savedToAssets: true });
  await Promise.resolve();
  expect(refreshes).not.toHaveBeenCalled();
  expect(studio.saveToAssets).not.toHaveBeenCalled();
});

it('shows a failed Assets copy and saves it again on request', async () => {
  studio.saveToAssets
    .mockResolvedValueOnce(err([{ code: 'HTTP_503', message: 'down' }]))
    .mockResolvedValueOnce(
      ok({ id: 'gen-1', tool: 'image', documentId: 'doc-1' })
    );
  renderCard({ ...IMAGE, studioGenerationId: 'gen-1', savedToAssets: false });
  expect(screen.getByText(/Not saved to Assets/)).toBeTruthy();

  fireEvent.click(screen.getByText('Try again'));
  await vi.waitFor(() => expect(studio.saveToAssets).toHaveBeenCalledTimes(1));
  expect(studio.saveToAssets).toHaveBeenCalledWith('gen-1');
  await vi.waitFor(() => expect(screen.getByText('Try again')).toBeTruthy());

  fireEvent.click(screen.getByText('Try again'));
  await vi.waitFor(() =>
    expect(screen.queryByText(/Not saved to Assets/)).toBeNull()
  );
  expect(studio.saveToAssets).toHaveBeenCalledTimes(2);
});

it('an image not written to Studio History says so and records it on Try again', async () => {
  const pending = {
    generationId: 'gen-2',
    staticFileId: 'sf-2',
    url: IMAGE.url,
    prompt: 'a fox',
    documentId: 'doc-2',
  };
  studio.record.mockResolvedValueOnce(
    ok({ id: 'gen-2', tool: 'image', documentId: 'doc-2' })
  );
  renderCard({ ...IMAGE, savedToAssets: true, historyRetry: pending });
  expect(screen.getByRole('img')).toBeTruthy();
  expect(screen.getByText('Not saved to Studio History.')).toBeTruthy();

  fireEvent.click(screen.getByText('Try again'));
  await vi.waitFor(() =>
    expect(screen.queryByText(/Not saved to Studio History/)).toBeNull()
  );
  expect(studio.record).toHaveBeenCalledExactlyOnceWith(pending);
  expect(studio.saveToAssets).not.toHaveBeenCalled();
});
