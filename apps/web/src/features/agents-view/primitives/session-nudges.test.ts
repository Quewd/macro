import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentNotificationLike } from '../core/session-attention';
import {
  type SessionNudge,
  saveNudgeDelayMinutes,
  useAgentSessionNudges,
} from './session-nudges';

const MIN = 60_000;
const START = Date.UTC(2026, 11, 9, 12, 0);

function turnEnd(
  id: string,
  sessionId: string,
  minute: number,
  excerpt = 'Pushed the fix.'
): AgentNotificationLike {
  return {
    id,
    created_at: new Date(START + minute * MIN).toISOString(),
    notification_metadata: {
      tag: 'agent_session_settled',
      content: { sessionId, sessionName: `Session ${sessionId}`, excerpt },
    },
  };
}

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => vi.useRealTimers());

function mount(options: {
  notifications: AgentNotificationLike[];
  read?: ReadonlySet<string>;
  muted?: ReadonlySet<string>;
  busy?: (sessionIds: string[]) => Promise<ReadonlySet<string>>;
}) {
  const shown: SessionNudge[] = [];
  const [notifications, setNotifications] = createSignal(options.notifications);
  const [read, setRead] = createSignal(options.read ?? new Set<string>());
  const [quiet, setQuiet] = createSignal(false);
  const dispose = createRoot((dispose) => {
    useAgentSessionNudges({
      userId: () => 'me',
      notifications,
      isRead: (notification) => read().has(notification.id),
      mutedIds: () => options.muted ?? new Set(),
      canShow: () => !quiet(),
      show: (nudge) => shown.push(nudge),
      busy: options.busy,
    });
    return dispose;
  });
  return { shown, setNotifications, setRead, setQuiet, dispose };
}

describe('useAgentSessionNudges', () => {
  it('nudges once, 30 minutes after a quiet turn end that is still unopened', () => {
    const view = mount({ notifications: [turnEnd('n1', 'a', 0)] });
    vi.advanceTimersByTime(29 * MIN);
    expect(view.shown).toEqual([]);
    vi.advanceTimersByTime(1 * MIN);
    expect(view.shown).toEqual([
      {
        title: 'Session a',
        body: 'Stopped and waiting on you. Open it to push it along.',
        sessionId: 'a',
      },
    ]);
    vi.advanceTimersByTime(5 * 60 * MIN);
    expect(view.shown).toHaveLength(1);
    view.dispose();
  });

  it('never twice for the same turn, even after the app restarts', () => {
    const first = mount({ notifications: [turnEnd('n1', 'a', 0)] });
    vi.advanceTimersByTime(31 * MIN);
    expect(first.shown).toHaveLength(1);
    first.dispose();
    const again = mount({ notifications: [turnEnd('n1', 'a', 0)] });
    vi.advanceTimersByTime(10 * MIN);
    expect(again.shown).toEqual([]);
    again.dispose();
  });

  it('a session opened before the delay is never nudged', () => {
    const view = mount({ notifications: [turnEnd('n1', 'a', 0)] });
    vi.advanceTimersByTime(10 * MIN);
    view.setRead(new Set(['n1']));
    vi.advanceTimersByTime(60 * MIN);
    expect(view.shown).toEqual([]);
    view.dispose();
  });

  it('a muted session is never nudged', () => {
    const view = mount({
      notifications: [turnEnd('n1', 'a', 0)],
      muted: new Set(['a']),
    });
    vi.advanceTimersByTime(60 * MIN);
    expect(view.shown).toEqual([]);
    view.dispose();
  });

  it('a turn ending on a question is not nudged later: it was Needs you at once', () => {
    const view = mount({
      notifications: [turnEnd('n1', 'a', 0, 'Should I merge it?')],
    });
    vi.advanceTimersByTime(60 * MIN);
    expect(view.shown).toEqual([]);
    view.dispose();
  });

  it('follows the delay setting, and Never turns nudges off', () => {
    saveNudgeDelayMinutes('me', 10);
    const ten = mount({ notifications: [turnEnd('n1', 'a', 0)] });
    vi.advanceTimersByTime(10 * MIN);
    expect(ten.shown).toHaveLength(1);
    ten.dispose();

    window.localStorage.clear();
    saveNudgeDelayMinutes('me', 0);
    const off = mount({ notifications: [turnEnd('n2', 'b', 0)] });
    vi.advanceTimersByTime(5 * 60 * MIN);
    expect(off.shown).toEqual([]);
    off.dispose();
  });

  it('sessions already due when the app opens become one notification', () => {
    vi.setSystemTime(START + 45 * MIN);
    const view = mount({
      notifications: [turnEnd('n1', 'a', 0), turnEnd('n2', 'b', 1)],
    });
    expect(view.shown).toEqual([
      {
        title: '2 sessions are waiting on you',
        body: 'Session a, Session b',
        sessionId: 'b',
      },
    ]);
    vi.advanceTimersByTime(60 * MIN);
    expect(view.shown).toHaveLength(1);
    view.dispose();
  });

  it('quiet hours hold the nudge until they end, then it shows once', () => {
    const view = mount({ notifications: [turnEnd('n1', 'a', 0)] });
    view.setQuiet(true);
    vi.advanceTimersByTime(90 * MIN);
    expect(view.shown).toEqual([]);
    view.setQuiet(false);
    vi.advanceTimersByTime(1 * MIN);
    expect(view.shown).toHaveLength(1);
    vi.advanceTimersByTime(60 * MIN);
    expect(view.shown).toHaveLength(1);
    view.dispose();
  });

  it('a session someone resumed is not called Stopped; it waits for the turn to end', async () => {
    let working = new Set(['a']);
    const view = mount({
      notifications: [turnEnd('n1', 'a', 0)],
      busy: async (ids) => new Set(ids.filter((id) => working.has(id))),
    });
    await vi.advanceTimersByTimeAsync(31 * MIN);
    expect(view.shown).toEqual([]);
    working = new Set();
    await vi.advanceTimersByTimeAsync(1 * MIN);
    expect(view.shown.map((nudge) => nudge.sessionId)).toEqual(['a']);
    view.dispose();
  });
});
