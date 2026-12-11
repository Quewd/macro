import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  readPendingConnectors,
  savePendingConnectors,
} from '../primitives/flow-storage';
import { renderWithFakeOnboarding } from '../tests/render';
import { CONNECT_REOPEN_MS, CONNECT_SPINNER_MS, ToolsStep } from './tools-step';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe('onboarding tools', () => {
  it('keeps Drive and Sheets available, hides excluded Google apps, and re-enables held connections', async () => {
    const { fake } = renderWithFakeOnboarding(
      () => <ToolsStep onContinue={vi.fn()} />,
      {
        catalog: [
          ['gmail', 'Gmail'],
          ['google_sheets', 'Google Sheets'],
          ['google_drive', 'Google Drive'],
          ['google_calendar', 'Google Calendar'],
          ['linear', 'Linear'],
          ['notion', 'Notion'],
        ].map(([slug, name]) => ({ slug, name, iconUrl: null })),
        connectors: [{ slug: 'linear', status: 'disabled' }],
      }
    );
    for (const name of ['Gmail', 'Google Calendar']) {
      expect(
        screen.queryByRole('button', { name: `Connect ${name}` })
      ).toBeNull();
    }
    const linear = screen.getByRole('button', {
      name: 'Enable Linear',
    }) as HTMLButtonElement;
    expect(linear.disabled).toBe(false);
    fireEvent.click(linear);
    expect(fake.calls()).not.toContain('connectTool:linear');
    expect(
      screen.getByRole('button', { name: 'Connected to Linear' })
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Connect Notion',
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false)
    );
    fireEvent.input(screen.getByRole('searchbox'), {
      target: { value: 'Google' },
    });
    expect(
      screen.getAllByRole('button', { name: /Connect Google/ })
    ).toHaveLength(2);
    for (const name of ['Google Drive', 'Google Sheets']) {
      expect(
        (
          screen.getByRole('button', {
            name: `Connect ${name}`,
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false);
    }
  });
});

it('holds connecting while connection status is unknown and offers retry', () => {
  const { fake } = renderWithFakeOnboarding(
    () => <ToolsStep onContinue={vi.fn()} />,
    {
      connectorsFail: true,
      catalog: [
        { slug: 'github', name: 'GitHub', iconUrl: null },
        { slug: 'stripe', name: 'Stripe', iconUrl: null },
      ],
    }
  );
  for (const name of ['GitHub', 'Stripe'])
    expect(
      (
        screen.getByRole('button', {
          name: `Connect ${name}`,
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  fireEvent.click(
    screen.getByRole('button', { name: 'Retry connection status' })
  );
  expect(fake.calls()).toContain('retryConnections');
});
it('offers repository setup once GitHub is connected', () => {
  const { fake } = renderWithFakeOnboarding(
    () => <ToolsStep onContinue={vi.fn()} />,
    { connectors: [{ slug: 'github', status: 'connected' }] }
  );
  expect(
    screen.getByRole('button', { name: 'Connected to GitHub' })
  ).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Configure GitHub repositories' })
  );
  expect(fake.calls()).toContain('configureGithubRepositories');
});
it('tracks a connector once its connection lands, not ones already connected', async () => {
  const { fake } = renderWithFakeOnboarding(
    () => <ToolsStep onContinue={vi.fn()} />,
    {
      catalog: [
        { slug: 'linear', name: 'Linear', iconUrl: null },
        { slug: 'notion', name: 'Notion', iconUrl: null },
      ],
      connectors: [{ slug: 'linear', status: 'connected' }],
    }
  );
  fireEvent.click(screen.getByRole('button', { name: 'Connect Notion' }));
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Connected to Notion' })
    ).toBeTruthy()
  );
  expect(
    fake
      .events()
      .filter((item) => item.event === 'onboarding_v4_connector_connected')
  ).toEqual([
    {
      event: 'onboarding_v4_connector_connected',
      data: { connector: 'notion' },
    },
  ]);
});
it('reports a GitHub connect that lands after the OAuth reload', async () => {
  // Web GitHub OAuth reloads the page, so the step remounts with the link.
  savePendingConnectors(new Set(['github']));
  const { fake } = renderWithFakeOnboarding(
    () => <ToolsStep onContinue={vi.fn()} />,
    { connectors: [{ slug: 'github', status: 'connected' }] }
  );
  await waitFor(() =>
    expect(
      fake
        .events()
        .filter((item) => item.event === 'onboarding_v4_connector_connected')
    ).toEqual([
      {
        event: 'onboarding_v4_connector_connected',
        data: { connector: 'github' },
      },
    ])
  );
  expect(readPendingConnectors().size).toBe(0);
});

it('shows tools this deployment cannot connect as coming soon, and lets the person continue', () => {
  const onContinue = vi.fn();
  const { fake } = renderWithFakeOnboarding(
    () => <ToolsStep onContinue={onContinue} />,
    {
      toolAvailability: { apps: false, github: false },
      catalog: ['Linear', 'Notion', 'Slack', 'GitHub'].map((name) => ({
        slug: name.toLowerCase(),
        name,
        iconUrl: null,
      })),
    }
  );
  for (const name of ['Linear', 'Notion', 'Slack', 'GitHub']) {
    const tile = screen.getByRole('button', {
      name: `${name}, coming soon`,
    }) as HTMLButtonElement;
    expect(tile.disabled).toBe(true);
    fireEvent.click(tile);
  }
  expect(fake.calls().filter((c) => c.startsWith('connect'))).toEqual([]);
  expect(screen.queryByRole('searchbox')).toBeNull();
  const next = screen.getByRole('button', { name: 'Continue' });
  expect((next as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(next);
  expect(onContinue).toHaveBeenCalledOnce();
});

it('offers GitHub on its own when only the account link is set up', () => {
  renderWithFakeOnboarding(() => <ToolsStep onContinue={vi.fn()} />, {
    toolAvailability: { apps: false, github: true },
    catalog: ['Linear', 'Notion', 'Slack', 'GitHub'].map((name) => ({
      slug: name.toLowerCase(),
      name,
      iconUrl: null,
    })),
  });
  expect(
    (
      screen.getByRole('button', {
        name: 'Connect GitHub',
      }) as HTMLButtonElement
    ).disabled
  ).toBe(false);
  expect(
    screen.getByRole('button', { name: 'Linear, coming soon' })
  ).toBeTruthy();
});

it('never leaves Continue or a tile waiting on a sign-in that does not report back', async () => {
  vi.useFakeTimers();
  try {
    const onContinue = vi.fn();
    renderWithFakeOnboarding(() => <ToolsStep onContinue={onContinue} />, {
      connectNeverReturns: true,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));
    expect(
      screen.getByRole('button', { name: 'Connecting GitHub' })
    ).toBeTruthy();
    const next = screen.getByRole('button', {
      name: 'Continue',
    }) as HTMLButtonElement;
    expect(next.disabled).toBe(false);
    await vi.advanceTimersByTimeAsync(CONNECT_SPINNER_MS);
    expect(
      (
        screen.getByRole('button', {
          name: 'Connect GitHub',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false);
    fireEvent.click(next);
    expect(onContinue).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it('still switches a held, turned-off tool back on when apps are not set up', () => {
  renderWithFakeOnboarding(() => <ToolsStep onContinue={vi.fn()} />, {
    toolAvailability: { apps: false, github: false },
    catalog: [{ slug: 'linear', name: 'Linear', iconUrl: null }],
    connectors: [{ slug: 'linear', status: 'disabled' }],
  });
  const linear = screen.getByRole('button', {
    name: 'Enable Linear',
  }) as HTMLButtonElement;
  expect(linear.disabled).toBe(false);
  fireEvent.click(linear);
  expect(
    screen.getByRole('button', { name: 'Connected to Linear' })
  ).toBeTruthy();
});

it('offers Skip for now, which leaves the step without connecting anything', () => {
  const onSkip = vi.fn();
  renderWithFakeOnboarding(
    () => <ToolsStep onContinue={vi.fn()} onSkip={onSkip} />,
    { toolAvailability: { apps: false, github: false } }
  );
  fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
  expect(onSkip).toHaveBeenCalledTimes(1);
});

it('does not open a second sign-in while the first is still open', async () => {
  vi.useFakeTimers();
  try {
    const { fake } = renderWithFakeOnboarding(
      () => <ToolsStep onContinue={vi.fn()} />,
      { connectNeverReturns: true }
    );
    const opened = () =>
      fake.calls().filter((call) => call === 'connectTool:github').length;
    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));
    await vi.advanceTimersByTimeAsync(CONNECT_SPINNER_MS);
    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));
    expect(opened()).toBe(1);
    await vi.advanceTimersByTimeAsync(CONNECT_REOPEN_MS);
    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));
    expect(opened()).toBe(2);
  } finally {
    vi.useRealTimers();
  }
});
