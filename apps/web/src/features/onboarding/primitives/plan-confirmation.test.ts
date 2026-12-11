/** @vitest-environment jsdom */
import { createRoot } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPlanConfirmation } from './plan-confirmation';

const RETURN =
  '/app/onboarding?subscriptionSuccess=true&type=premium&trial=true&subscription_id=I-TRIAL123';

beforeEach(() => {
  window.history.replaceState(null, '', RETURN);
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

const TRIAL_STARTED = {
  tone: 'success',
  text: "You're on Premium. Your 30-day free trial has started.",
};

const signedIn = { t: 'signed-in', viewer: { licensed: true } } as never;

/**
 * The license often confirms before PayPal's sync answers, and confirming
 * moves onboarding to its next step, which disposes the plan step. The trial
 * confirmation must still be shown.
 */
it('confirms a started PayPal trial even after onboarding moved on', async () => {
  const notify = vi.fn();
  let answerSync: (value: { active: boolean }) => void = () => {};
  const sync = vi.fn(
    () =>
      new Promise<{ active: boolean }>((resolve) => {
        answerSync = resolve;
      })
  );
  const confirmed = new Promise<void>((resolve) => {
    createRoot((dispose) => {
      createPlanConfirmation(
        {
          viewer: () => signedIn,
          refreshViewer: async () => signedIn,
          track: () => {},
          syncPayPalSubscription: sync,
        },
        {
          checkoutReturn: { t: 'success', tier: 'premium' },
          onConfirmed: async () => {
            dispose();
            resolve();
          },
          notify,
        }
      );
    });
  });
  await confirmed;
  answerSync({ active: true });
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(TRIAL_STARTED));
  expect(sync).toHaveBeenCalledWith({ subscriptionId: 'I-TRIAL123' });
});

/**
 * The desktop app's return carries no `subscription_id`: the server applies
 * the caller's checkout awaiting approval, and the trial is still confirmed.
 */
it('confirms the trial on a return without a subscription id', async () => {
  const notify = vi.fn();
  window.history.replaceState(
    null,
    '',
    '/app/onboarding?subscriptionSuccess=true&type=premium&trial=true'
  );
  const sync = vi.fn(async () => ({ active: true }));
  createRoot(() => {
    createPlanConfirmation(
      {
        viewer: () => signedIn,
        refreshViewer: async () => signedIn,
        track: () => {},
        syncPayPalSubscription: sync,
      },
      {
        checkoutReturn: { t: 'success', tier: 'premium' },
        onConfirmed: async () => {},
        notify,
      }
    );
  });
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(TRIAL_STARTED));
  expect(sync).toHaveBeenCalledWith({ subscriptionId: undefined });
});
