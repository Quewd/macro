/** @vitest-environment jsdom */

import {
  noteFreshLoad,
  type ReloadPage,
  recoverFromFailedLoad,
  resetReloadForNewerBuildForTests,
} from '@core/util/reloadForNewerBuild';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { ErrorBoundary } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FatalError, fatalErrorDetails, RELOAD_STALL_MS } from './FatalError';

vi.mock('@quewd/observability', () => ({
  Telemetry: { error: vi.fn() },
}));

afterEach(() => {
  cleanup();
  resetReloadForNewerBuildForTests();
  sessionStorage.clear();
  vi.useRealTimers();
});

const webkitPage = (): ReloadPage => ({
  isHidden: () => false,
  isOffline: () => false,
  isEditingText: () => false,
  reload: vi.fn(),
  onHiddenOrOnline: () => {},
  promptReload: () => {},
  newerBuild: async () => undefined,
  repairFiles: async () => 0,
  keepsBrokenFiles: () => true,
});

function Throws(): never {
  throw new Error('secret internal failure');
}

describe('FatalError', () => {
  it('replaces a crashed render with the branded screen, hiding the error', () => {
    render(() => (
      <ErrorBoundary
        fallback={(error, reset) => <FatalError error={error} reset={reset} />}
      >
        <Throws />
      </ErrorBoundary>
    ));

    expect(
      screen.getByRole('heading', { name: 'Something went wrong' })
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Quewd hit a problem loading this screen. Reload to try again.'
      )
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Go home' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy details' })).toBeTruthy();
    expect(screen.queryByText(/secret internal failure/)).toBeNull();
  });

  it('puts the message and stack in the copied details', () => {
    const error = new Error('secret internal failure');
    const details = fatalErrorDetails(error);
    expect(details).toContain('Error: secret internal failure');
    expect(details).toContain('URL: ');
  });

  it('says the app is loading again while its own recovery runs, and what to do if it stalls', async () => {
    vi.useFakeTimers();
    await recoverFromFailedLoad(webkitPage(), undefined, 'build-s');
    render(() => <FatalError error={new TypeError('Load failed')} />);
    expect(
      screen.getByRole('heading', { name: 'Loading Quewd again…' })
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();

    await vi.advanceTimersByTimeAsync(RELOAD_STALL_MS);
    expect(
      screen.getByRole('heading', { name: "Quewd couldn't finish loading" })
    ).toBeTruthy();
    expect(screen.getByText(/close Quewd and open it again/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });

  it('after a fresh load of this build failed, blames the connection', () => {
    noteFreshLoad();
    render(() => <FatalError error={new TypeError('Load failed')} />);
    expect(
      screen.getByRole('heading', { name: "Quewd couldn't finish loading" })
    ).toBeTruthy();
  });
});
