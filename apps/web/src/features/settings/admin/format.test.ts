import { describe, expect, it } from 'vitest';
import {
  ago,
  formatCount,
  formatUsd,
  listFlags,
  quotaLabel,
  quotaReached,
  signInStatus,
} from './format';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const quota = (documents: number, ai: number) => ({
  quota: {
    documents,
    ai_chat_messages: ai,
    max_documents: 10,
    max_ai_chat_messages: 10,
  },
});

describe('admin format', () => {
  it('formats dollars and counts', () => {
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(0.004)).toBe('<$0.01');
    expect(formatUsd(12.345)).toBe('$12.35');
    expect(formatCount(950)).toBe('950');
    expect(formatCount(1200)).toBe('1.2k');
    expect(formatCount(3_000_000)).toBe('3M');
  });

  it('labels the quota and spots when it is used up', () => {
    expect(quotaLabel(quota(3, 7))).toBe('3/10 docs · 7/10 AI');
    expect(quotaLabel({ quota: null })).toBe('Unlimited');
    expect(quotaReached(quota(3, 7))).toBe(false);
    expect(quotaReached(quota(10, 0))).toBe(true);
    expect(quotaReached({ quota: null })).toBe(false);
  });

  it('derives sign-in status', () => {
    expect(
      signInStatus(
        { lastSeenAt: null, deactivatedAt: '2026-01-01T00:00:00Z' },
        NOW
      )
    ).toEqual({ label: 'Deactivated', tone: 'off' });
    expect(
      signInStatus({ lastSeenAt: null, deactivatedAt: null }, NOW).label
    ).toBe('Never seen');
    expect(
      signInStatus(
        { lastSeenAt: '2026-12-11T11:00:00Z', deactivatedAt: null },
        NOW
      )
    ).toEqual({ label: 'Active', tone: 'active' });
    expect(
      signInStatus(
        { lastSeenAt: '2026-12-08T12:00:00Z', deactivatedAt: null },
        NOW
      )
    ).toEqual({ label: 'Seen 3d ago', tone: 'idle' });
    expect(ago('2026-12-11T11:55:00Z', NOW)).toBe('5m ago');
  });

  it('lists only flag exports, sorted, with their values', () => {
    const answers: Record<string, boolean> = { 'z-flag': true };
    const rows = listFlags(
      {
        zFlag: { key: 'z-flag', override: undefined },
        yPending: { key: 'y-pending', override: undefined },
        mForced: { key: 'm-forced', override: false },
        aEnv: { enabled: true },
        LOCAL_ONLY: true,
        helper: () => true,
        notAFlag: { enabled: true, other: 1 },
      },
      (key) => answers[key]
    );
    expect(rows).toEqual([
      { name: 'aEnv', key: null, source: 'Env', enabled: true },
      { name: 'mForced', key: 'm-forced', source: 'Override', enabled: false },
      {
        name: 'yPending',
        key: 'y-pending',
        source: 'PostHog',
        enabled: undefined,
      },
      { name: 'zFlag', key: 'z-flag', source: 'PostHog', enabled: true },
    ]);
  });
});
