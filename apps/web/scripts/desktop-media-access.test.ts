import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';

const SCRIPT = readFileSync(
  new URL('../tauri/desktop-cef/src/media_access.js', import.meta.url),
  'utf8'
);

/** Runs the desktop app's page script against a stand-in page. */
function page(answer: () => Promise<unknown>) {
  const calls: string[] = [];
  const stream = {};
  const navigator = {
    mediaDevices: {
      getUserMedia: async () => {
        calls.push('capture');
        return stream;
      },
    },
  };
  const invoke = vi.fn(async (command: string, args: unknown) => {
    calls.push(`ask ${command} ${JSON.stringify(args)}`);
    const result = await answer();
    calls.push('answered');
    return result;
  });
  new Function('window', 'navigator', SCRIPT)(
    { __TAURI_INTERNALS__: { invoke } },
    navigator
  );
  const capture = (constraints: unknown): Promise<unknown> =>
    (navigator.mediaDevices.getUserMedia as (c: unknown) => Promise<unknown>)(
      constraints
    );
  return { calls, capture, stream };
}

// If this breaks, the first call or voice memo after installing fails.
test('the first capture waits for the answer to the macOS prompt', async () => {
  let allow = () => {};
  const { calls, capture, stream } = page(
    () => new Promise<void>((resolve) => (allow = resolve))
  );
  const capturing = capture({ audio: true });
  await Promise.resolve();
  expect(calls).toEqual(['ask quewd_media_access {"audio":true,"video":false}']);
  allow();
  expect(await capturing).toBe(stream);
  expect(calls.slice(1)).toEqual(['answered', 'capture']);
});

test('asks for the devices the page wants', async () => {
  const { calls, capture } = page(async () => {});
  await capture({ audio: { echoCancellation: true }, video: { width: 1280 } });
  expect(calls[0]).toBe('ask quewd_media_access {"audio":true,"video":true}');
});

test('screen sharing does not ask for the microphone or camera', async () => {
  const { calls, capture } = page(async () => {});
  const desktop = { mandatory: { chromeMediaSource: 'desktop' } };
  await capture({ audio: desktop, video: desktop });
  expect(calls).toEqual(['capture']);
});

test('a failed question still lets the page try', async () => {
  const { capture, stream } = page(async () => {
    throw new Error('no');
  });
  expect(await capture({ audio: true })).toBe(stream);
});
