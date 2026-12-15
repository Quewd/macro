import type { QuewdFile } from '@app/features/quewd-data/model';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';

const lookups = vi.hoisted(() => ({
  pending: new Map<string, (url: string | undefined) => void>(),
}));
vi.mock('@ui', () => ({
  cn: (...parts: unknown[]) => parts.filter(Boolean).join(' '),
}));
vi.mock('./thumbnail-url-cache', () => ({
  thumbnailKey: (s: { kind: string; id: string }) => `${s.kind}:${s.id}`,
  thumbnailUrls: {
    get: (key: string) =>
      new Promise<string | undefined>((resolve) =>
        lookups.pending.set(key, resolve)
      ),
    forget: () => undefined,
  },
}));

import { DriveThumbnail } from './drive-thumbnail';

const file = (id: string): QuewdFile => ({
  id,
  name: `${id}.png`,
  type: 'image',
  size: 100,
});

afterEach(() => {
  cleanup();
  lookups.pending.clear();
});

function mount() {
  const [current, setCurrent] = createSignal(file('a'));
  const view = render(() => (
    <DriveThumbnail
      quewdFile={current()}
      fallback={<span data-testid="icon">icon</span>}
    />
  ));
  return { view, setCurrent };
}

it('a file whose URL is refused keeps its icon, even when the tile was just reused and the previous file answers late', async () => {
  const { view, setCurrent } = mount();
  await waitFor(() => expect(lookups.pending.has('quewd:a')).toBe(true));
  // The tile is reused for file b before a's lookup has answered.
  setCurrent(file('b'));
  await waitFor(() => expect(lookups.pending.has('quewd:b')).toBe(true));
  lookups.pending.get('quewd:b')?.(undefined); // b is refused
  await waitFor(() =>
    expect(
      view.container
        .querySelector('[data-drive-thumbnail]')
        ?.getAttribute('data-drive-thumbnail')
    ).toBe('failed')
  );
  lookups.pending.get('quewd:a')?.('https://s3.test/a.png?Expires=9999999999'); // a answers late
  await new Promise((r) => setTimeout(r, 20));
  expect(view.container.querySelector('img')).toBeNull();
  expect(view.getByTestId('icon')).toBeTruthy();
});

it("a reused tile never keeps the previous file's picture while the next one loads", async () => {
  const { view, setCurrent } = mount();
  await waitFor(() => expect(lookups.pending.has('quewd:a')).toBe(true));
  lookups.pending.get('quewd:a')?.('https://s3.test/a.png?Expires=9999999999');
  await waitFor(() =>
    expect(view.container.querySelector('img')).not.toBeNull()
  );
  setCurrent(file('b'));
  await waitFor(() => expect(view.container.querySelector('img')).toBeNull());
  expect(view.getByTestId('icon')).toBeTruthy();
});

it('does not ask for an image over 8 MB', async () => {
  const [current] = createSignal({ ...file('big'), size: 9 * 1024 * 1024 });
  render(() => <DriveThumbnail quewdFile={current()} fallback={<i />} />);
  await new Promise((r) => setTimeout(r, 20));
  expect(lookups.pending.size).toBe(0);
});
