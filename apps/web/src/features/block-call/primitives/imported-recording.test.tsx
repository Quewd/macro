/**
 * @vitest-environment jsdom
 */

import type { CallRecord } from '@service-call/client';
import { render, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, Show, Suspense } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { createImportedRecording } from './imported-recording';

const rec = (fileId: string) =>
  ({
    recordingUrl: null,
    recordingParts: [],
    source: { provider: 'macro', fileId },
  }) as unknown as CallRecord;
const ok = (url: string) => ({ isOk: () => true, value: { url } });

function Harness(props: {
  record: () => CallRecord;
  fetchUrl: Parameters<typeof createImportedRecording>[1];
  expose?: (r: ReturnType<typeof createImportedRecording>) => void;
}) {
  const imported = createImportedRecording(props.record, props.fetchUrl);
  props.expose?.(imported);
  const s = () => imported.state();
  return (
    <div>
      <div data-testid="transcript">transcript</div>
      <Show when={s() === 'loading'}>
        <p data-testid="loading">loading</p>
      </Show>
      <Show when={typeof s() === 'object'}>
        <p data-testid="state">{JSON.stringify(s())}</p>
      </Show>
    </div>
  );
}

describe('createImportedRecording', () => {
  it('never suspends the page while the link loads or is renewed', async () => {
    let resolve!: (v: unknown) => void;
    const fetchUrl = vi
      .fn()
      .mockImplementationOnce(() => new Promise((r) => (resolve = r)))
      .mockImplementation(() => new Promise(() => {}));
    let api!: ReturnType<typeof createImportedRecording>;
    render(() => (
      <Suspense fallback={<p data-testid="fallback">page loading</p>}>
        <Harness
          record={() => rec('f1')}
          fetchUrl={fetchUrl}
          expose={(r) => (api = r)}
        />
      </Suspense>
    ));
    expect(screen.queryByTestId('fallback')).toBeNull();
    expect(screen.getByTestId('transcript')).toBeTruthy();
    expect(screen.getByTestId('loading')).toBeTruthy();
    resolve(ok('https://signed/1'));
    await waitFor(() =>
      expect(screen.getByTestId('state').textContent).toContain('signed/1')
    );
    api.renewOnce({ seconds: 12, playing: true });
    expect(screen.queryByTestId('fallback')).toBeNull();
    expect(screen.getByTestId('transcript')).toBeTruthy();
  });

  it('renews on every expiry, resumes at the same time, and restarts for another call', async () => {
    const fetchUrl = vi.fn().mockResolvedValue(ok('https://signed/x'));
    const [id, setId] = createSignal('f1');
    let api!: ReturnType<typeof createImportedRecording>;
    render(() => (
      <Harness
        record={() => rec(id())}
        fetchUrl={fetchUrl}
        expose={(r) => (api = r)}
      />
    ));
    await waitFor(() => expect(fetchUrl).toHaveBeenCalledTimes(1));
    api.renewOnce({ seconds: 42, playing: true });
    api.renewOnce({ seconds: 1, playing: false }); // second error before load: ignored
    expect(fetchUrl).toHaveBeenCalledTimes(2);
    expect(api.loaded()).toEqual({ seconds: 42, playing: true });
    expect(api.loaded()).toBeUndefined();
    // a later expiry on the same open page renews again
    api.renewOnce({ seconds: 90, playing: false });
    expect(fetchUrl).toHaveBeenCalledTimes(3);
    expect(api.loaded()).toEqual({ seconds: 90, playing: false });
    // another call in the same view starts clean
    api.renewOnce({ seconds: 5, playing: true });
    setId('f2');
    await waitFor(() => expect(fetchUrl).toHaveBeenCalledTimes(5));
    expect(api.loaded()).toBeUndefined();
    api.renewOnce({ seconds: 7, playing: true });
    expect(fetchUrl).toHaveBeenCalledTimes(6);
  });
});
