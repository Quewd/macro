/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@solidjs/testing-library';
import { ErrorBoundary } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FatalError, fatalErrorDetails } from './FatalError';

vi.mock('@macro-inc/observability', () => ({
  Telemetry: { error: vi.fn() },
}));

afterEach(cleanup);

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
});
