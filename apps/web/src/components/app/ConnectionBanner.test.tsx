import { render, screen } from '@solidjs/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BACK_ONLINE_MS, ConnectionBanner } from './ConnectionBanner';

const OFFLINE = "You're offline. Messages will send when you reconnect.";

let online = true;

function goOffline() {
  online = false;
  window.dispatchEvent(new Event('offline'));
}

function goOnline() {
  online = true;
  window.dispatchEvent(new Event('online'));
}

beforeEach(() => {
  online = true;
  vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ConnectionBanner', () => {
  it('shows nothing while online', () => {
    render(() => <ConnectionBanner />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows the offline copy when the network drops', () => {
    render(() => <ConnectionBanner />);
    goOffline();
    expect(screen.getByRole('status').textContent).toContain(OFFLINE);
  });

  it('starts offline when navigator.onLine is false at mount', () => {
    online = false;
    render(() => <ConnectionBanner />);
    expect(screen.getByRole('status').textContent).toContain(OFFLINE);
  });

  it('says Back online for 2 s, then goes away', () => {
    render(() => <ConnectionBanner />);
    goOffline();
    goOnline();
    expect(screen.getByRole('status').textContent).toContain('Back online');
    vi.advanceTimersByTime(BACK_ONLINE_MS - 1);
    expect(screen.queryByRole('status')).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('ignores an online event without a prior offline', () => {
    render(() => <ConnectionBanner />);
    goOnline();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
