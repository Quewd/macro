import { EmailLinksContextProvider } from '@core/context/emailLinks';
import { UserContextProvider } from '@core/context/user';
import { queryClient } from '@queries/client';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@solidjs/testing-library';
import { QueryClientProvider } from '@tanstack/solid-query';
import { ImperativeDialogHost } from '@ui';
import type { JSX } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createBillingLab } from '../create-billing-lab';
import { fixtureSnapshot } from '../queries/fixture-snapshot';
import { TeamInvitePreview, TeamSettingsPreview } from './team-previews';

// Closing a dialog restores the page's scroll, which jsdom doesn't implement.
beforeEach(() => vi.spyOn(window, 'scrollTo').mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The providers the lab's entry mounts for the member avatars, and the
 * host the seat confirmation opens in. */
function LabProviders(props: { children: JSX.Element }) {
  return (
    <QueryClientProvider client={queryClient}>
      <UserContextProvider>
        <EmailLinksContextProvider>
          {props.children}
          <ImperativeDialogHost />
        </EmailLinksContextProvider>
      </UserContextProvider>
    </QueryClientProvider>
  );
}

const summaries = () =>
  [...document.querySelectorAll('[data-member-summary]')].map(
    (row) => row.textContent
  );

function choose(member: string, item: RegExp) {
  fireEvent.keyDown(
    screen.getByRole('button', { name: `Settings for ${member}` }),
    { key: 'Enter' }
  );
  const option =
    screen.queryByRole('menuitemradio', { name: item }) ??
    screen.getByRole('menuitem', { name: item });
  fireEvent.keyDown(option, { key: 'Enter' });
}

it('charges a raised seat now and keeps Billing on the roster', async () => {
  const lab = createBillingLab('team-owner-seats');
  render(() => (
    <LabProviders>
      <TeamSettingsPreview lab={lab} />
    </LabProviders>
  ));
  expect(summaries()).toEqual([
    'Owner · Max',
    'Admin · Business',
    'Member · Max · Premium at renewal',
    'Member · Premium',
  ]);

  choose('lee@example.com', /^Max/);
  expect(await screen.findByText('Move lee@example.com to Max?')).toBeTruthy();
  expect(
    screen.getByText(
      "lee@example.com moves from Premium to Max now. The team's card is charged today for the difference, prorated for the rest of this billing period."
    )
  ).toBeTruthy();
  expect(
    screen.getByText(
      'From the next renewal on Nov 1, 2026, the seat is $220 per seat / month.'
    )
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Move to Max' }));
  await waitFor(() => expect(summaries()[3]).toBe('Member · Max'));
  expect(lab.notice()).toBe(
    "lee@example.com: Premium → Max now. $98.71 prorated for the rest of this period, charged to the team's card"
  );
  expect(lab.billing.teamSeatDescription()).toBe(
    '4 users • 1 Business seat, 3 Max seats'
  );
  expect(fixtureSnapshot(lab.state()).seats).toBe(4);
});

it('leaves a seat as it was when the raise is canceled', async () => {
  const lab = createBillingLab('team-owner-seats');
  render(() => (
    <LabProviders>
      <TeamSettingsPreview lab={lab} />
    </LabProviders>
  ));

  choose('lee@example.com', /^Business/);
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await waitFor(() =>
    expect(screen.queryByText('Move lee@example.com to Business?')).toBeNull()
  );
  expect(summaries()[3]).toBe('Member · Premium');
  expect(lab.events()).toEqual([]);
});

it("warns that a trialing team's first seat above Premium ends the trial", async () => {
  const lab = createBillingLab('team-owner-trial');
  render(() => (
    <LabProviders>
      <TeamSettingsPreview lab={lab} />
    </LabProviders>
  ));

  choose('lee@example.com', /^Business/);
  expect(
    await screen.findByText("This ends the team's free trial")
  ).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'End trial and move to Business' })
  );
  await waitFor(() => expect(summaries()[3]).toBe('Member · Business'));
  expect(lab.notice()).toBe(
    'lee@example.com: Premium → Business now. The Premium trial ended: the billing period restarts today (Oct 15) and $210 is charged now for 4 seats at full price'
  );

  // The trial is over: the next raise only prorates.
  choose('ada@example.com', /^Max/);
  expect(await screen.findByText('Move ada@example.com to Max?')).toBeTruthy();
});

it('schedules a lowered seat for renewal and applies it then', async () => {
  const lab = createBillingLab('team-owner-seats');
  render(() => (
    <LabProviders>
      <TeamSettingsPreview lab={lab} />
    </LabProviders>
  ));

  choose('sam@example.com', /^Premium/);
  await waitFor(() =>
    expect(summaries()[1]).toBe('Admin · Business · Premium at renewal')
  );
  expect(lab.notice()).toBe(
    'sam@example.com moves to Premium at renewal (Nov 1); Business stays until then'
  );

  lab.renew();
  await waitFor(() => expect(summaries()[1]).toBe('Admin · Premium'));
  expect(summaries()[2]).toBe('Member · Premium');
});

it('removes a member after confirming and bills one seat fewer', async () => {
  const lab = createBillingLab('team-owner-seats');
  render(() => (
    <LabProviders>
      <TeamSettingsPreview lab={lab} />
    </LabProviders>
  ));

  choose('ada@example.com', /Remove from team/);
  fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(summaries()).toHaveLength(3));
  expect(lab.notice()).toBe(
    "Removed ada@example.com. $120.65 of unused Max time is credited to the team's balance for the next invoice"
  );
  expect(lab.billing.teamSeatDescription()).toBe(
    '3 users • 1 Premium seat, 1 Business seat, 1 Max seat'
  );
  expect(fixtureSnapshot(lab.state()).seats).toBe(3);
});

it('lists a free team without seat plans', () => {
  const lab = createBillingLab('free-team-owner');
  render(() => (
    <LabProviders>
      <TeamSettingsPreview lab={lab} />
    </LabProviders>
  ));
  expect(summaries()).toEqual(['Owner', 'Admin', 'Member', 'Member']);
});

it('warns before joining ends a Premium plan, then joins the paying team', async () => {
  const lab = createBillingLab('join-team-with-pro');
  render(() => (
    <>
      <TeamInvitePreview lab={lab} />
      <ImperativeDialogHost />
    </>
  ));

  fireEvent.click(screen.getByRole('button', { name: 'Join Team' }));
  expect(
    await screen.findByText('Joining ends your Premium plan')
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Join team' }));
  await waitFor(() => expect(lab.state().role).toBe('member'));
  expect(lab.state().tier).toBe('premium');
  expect(lab.billing.billedThroughTeam()).toBe(true);
  expect(lab.surface()).toBe('billing');
});

it('keeps the plan when the warning is canceled', async () => {
  const lab = createBillingLab('join-team-with-pro');
  render(() => (
    <>
      <TeamInvitePreview lab={lab} />
      <ImperativeDialogHost />
    </>
  ));

  fireEvent.click(screen.getByRole('button', { name: 'Join Team' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await waitFor(() =>
    expect(screen.queryByText('Joining ends your Premium plan')).toBeNull()
  );
  expect(lab.state().role).toBe('solo');
  expect(lab.state().tier).toBe('premium');
});
