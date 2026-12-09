import { describe, expect, it } from 'vitest';
import {
  type Attention,
  asksUser,
  isWaitingOnYou,
  type NudgeCandidate,
  nudgeCandidates,
  nudgeText,
  planNudges,
  popsUpAtOnce,
  type SessionNotice,
  sessionAttention,
} from './session-attention';

const MIN = 60_000;
const DELAY = 30 * MIN;

function settled(
  id: string,
  createdAt: number,
  text?: string,
  read = false
): SessionNotice {
  return { id, tag: 'agent_session_settled', createdAt, read, text };
}
function waiting(id: string, createdAt: number, read = false): SessionNotice {
  return {
    id,
    tag: 'agent_session_waiting_for_input',
    createdAt,
    read,
    text: 'Allow Bash?',
  };
}
function candidate(
  attention: Attention,
  muted = false,
  name = 'Fix login'
): NudgeCandidate {
  return { sessionId: `s-${attention.noticeId}`, name, attention, muted };
}

describe('asksUser', () => {
  it.each([
    'Done. Want me to open a PR?',
    'I fixed the build.\n\nShould I also update the docs',
    'Which option do you prefer: A or B?',
    'All tests pass. Let me know if you want the migration too.',
    'Here is the plan:\n```\nstep 1\n```\nDo you want me to proceed?',
    'Ready to deploy (staging or prod?)',
    "If you'd like, I can open a PR.",
    'Done. If you\u2019d like, I can open a PR.',
    '– Should I merge it',
  ])('asks: %s', (text) => {
    expect(asksUser(text)).toBe(true);
  });

  it.each([
    'Done. All 14 tests pass.',
    'I renamed the file and pushed the branch.',
    'What changed: the header now uses the new token.\nTests pass.',
    "Whichever works, it's merged.",
    "When you're ready, run the migration.",
    'Confirmed the fix on staging.',
    'Done.\n```\nwhat now?',
    '',
    null,
    undefined,
  ])('does not ask: %s', (text) => {
    expect(asksUser(text)).toBe(false);
  });
});

describe('sessionAttention', () => {
  it('a dropped runtime with nothing unread shows Stopped, not Done', () => {
    expect(
      sessionAttention({ turnState: 'disconnected', notices: [] }).state
    ).toBe('stopped');
  });

  it('a running turn is Working, whatever is unread', () => {
    const state = sessionAttention({
      turnState: 'running',
      notices: [settled('n1', 0, 'Done?')],
    });
    expect(state.state).toBe('working');
    expect(state.unread).toBe(1);
  });

  it('a blocked turn is Needs you', () => {
    const state = sessionAttention({
      turnState: 'blocked',
      notices: [waiting('w1', 5)],
    });
    expect(state).toMatchObject({
      state: 'needs_you',
      since: 5,
      noticeId: 'w1',
    });
  });

  it('a blocked turn with no notice yet is still Needs you', () => {
    expect(sessionAttention({ turnState: 'blocked', notices: [] }).state).toBe(
      'needs_you'
    );
  });

  it('a turn that ended on a question is Needs you', () => {
    const state = sessionAttention({
      turnState: 'idle',
      notices: [settled('n1', 10, 'Tests pass. Should I merge it?')],
    });
    expect(state.state).toBe('needs_you');
  });

  it('a turn that ended quietly and is unread is Stopped', () => {
    const state = sessionAttention({
      turnState: 'idle',
      notices: [settled('n1', 10, 'Pushed the fix.')],
    });
    expect(state).toMatchObject({
      state: 'stopped',
      since: 10,
      noticeId: 'n1',
    });
  });

  it('opening the session (notices read) makes it Done', () => {
    const state = sessionAttention({
      turnState: 'idle',
      notices: [settled('n1', 10, 'Pushed the fix.', true)],
    });
    expect(state).toMatchObject({ state: 'done', unread: 0 });
  });

  it('archived is Done', () => {
    expect(
      sessionAttention({
        turnState: 'blocked',
        archived: true,
        notices: [waiting('w1', 1)],
      }).state
    ).toBe('done');
  });

  it('the newest unread notice decides', () => {
    const state = sessionAttention({
      turnState: 'idle',
      notices: [
        settled('old', 1, 'Should I continue?'),
        settled('new', 2, 'Finished.'),
      ],
    });
    expect(state).toMatchObject({
      state: 'stopped',
      noticeId: 'new',
      unread: 2,
    });
  });

  it('a failed turn left unread is Stopped', () => {
    expect(
      sessionAttention({
        turnState: 'failed',
        notices: [settled('n1', 1, 'error')],
      }).state
    ).toBe('stopped');
  });

  it('notices of other kinds do not count', () => {
    const state = sessionAttention({
      turnState: 'idle',
      notices: [
        { id: 'x', tag: 'github_pr_comment', createdAt: 1, read: false },
      ],
    });
    expect(state).toMatchObject({ state: 'done', unread: 0 });
  });
});

describe('isWaitingOnYou', () => {
  const stopped: Attention = { state: 'stopped', unread: 1, since: 0 };
  it('Needs you is listed at once', () => {
    expect(
      isWaitingOnYou({ state: 'needs_you', unread: 1, since: 0 }, 0, DELAY)
    ).toBe(true);
  });
  it('Stopped is listed only after the delay', () => {
    expect(isWaitingOnYou(stopped, DELAY - 1, DELAY)).toBe(false);
    expect(isWaitingOnYou(stopped, DELAY, DELAY)).toBe(true);
  });
  it('Working and Done are never listed', () => {
    expect(
      isWaitingOnYou({ state: 'working', unread: 3, since: 0 }, 1e12, DELAY)
    ).toBe(false);
    expect(
      isWaitingOnYou({ state: 'done', unread: 0, since: 0 }, 1e12, DELAY)
    ).toBe(false);
  });
});

describe('planNudges', () => {
  const stoppedAt = (since: number, noticeId = 'n1'): Attention => ({
    state: 'stopped',
    unread: 1,
    since,
    noticeId,
  });

  it('nothing is due before the delay; the wake time is the turn end plus the delay', () => {
    const plan = planNudges(
      [candidate(stoppedAt(0))],
      29 * MIN,
      DELAY,
      new Set()
    );
    expect(plan.due).toEqual([]);
    expect(plan.nextAt).toBe(DELAY);
  });

  it('one nudge once the delay passes', () => {
    const plan = planNudges([candidate(stoppedAt(0))], DELAY, DELAY, new Set());
    expect(plan.due).toHaveLength(1);
  });

  it('never twice for the same turn', () => {
    const plan = planNudges(
      [candidate(stoppedAt(0))],
      2 * DELAY,
      DELAY,
      new Set(['n1'])
    );
    expect(plan.due).toEqual([]);
    expect(plan.nextAt).toBeUndefined();
  });

  it('a muted session is never nudged', () => {
    expect(
      planNudges([candidate(stoppedAt(0), true)], DELAY, DELAY, new Set()).due
    ).toEqual([]);
  });

  it('Needs you, Working and Done are never nudged (Needs you already notified)', () => {
    const plan = planNudges(
      [
        candidate({ state: 'needs_you', unread: 1, since: 0, noticeId: 'a' }),
        candidate({ state: 'working', unread: 1, since: 0, noticeId: 'b' }),
        candidate({ state: 'done', unread: 0, since: 0, noticeId: 'c' }),
      ],
      DELAY * 4,
      DELAY,
      new Set()
    );
    expect(plan.due).toEqual([]);
  });

  it('the global delay setting moves the nudge', () => {
    const tenMin = 10 * MIN;
    expect(
      planNudges([candidate(stoppedAt(0))], tenMin, tenMin, new Set()).due
    ).toHaveLength(1);
  });

  it('back after days away: a turn end from 3 days ago still nudges once', () => {
    expect(
      planNudges([candidate(stoppedAt(0))], 3 * 24 * 60 * MIN, DELAY, new Set())
        .due
    ).toHaveLength(1);
  });

  it('turn ends older than a week are listed, not nudged', () => {
    expect(
      planNudges([candidate(stoppedAt(0))], 8 * 24 * 60 * MIN, DELAY, new Set())
        .due
    ).toEqual([]);
  });

  it('several due sessions make one notification', () => {
    const due = planNudges(
      [
        candidate(stoppedAt(0, 'a'), false, 'One'),
        candidate(stoppedAt(0, 'b'), false, 'Two'),
      ],
      DELAY,
      DELAY,
      new Set()
    ).due;
    expect(nudgeText(due)).toEqual({
      title: '2 sessions are waiting on you',
      body: 'One, Two',
    });
  });
});

describe('a busy session stays quiet', () => {
  it('100 messages, tool calls and progress updates while Working produce zero notifications', () => {
    // Each update bumps activity and may add notices of other kinds; the turn stays open.
    const notices: SessionNotice[] = [];
    const nudged = new Set<string>();
    let notifications = 0;
    for (let i = 0; i < 100; i++) {
      const now = i * MIN;
      if (i % 10 === 0)
        notices.push({
          id: `progress-${i}`,
          tag: 'agent_session_progress',
          createdAt: now,
          read: false,
        });
      const attention = sessionAttention({ turnState: 'running', notices });
      expect(attention.state).toBe('working');
      expect(isWaitingOnYou(attention, now, DELAY)).toBe(false);
      const plan = planNudges([candidate(attention)], now, DELAY, nudged);
      notifications += plan.due.length;
    }
    expect(notifications).toBe(0);
  });
});

function feed(
  id: string,
  tag: string,
  sessionId: string,
  minute: number,
  content: Record<string, string> = {}
) {
  return {
    id,
    created_at: new Date(minute * MIN).toISOString(),
    notification_metadata: {
      tag,
      content: { sessionId, sessionName: `Session ${sessionId}`, ...content },
    },
  };
}

describe('popsUpAtOnce', () => {
  it('a quiet turn end waits for the nudge', () => {
    expect(
      popsUpAtOnce(
        feed('n', 'agent_session_settled', 's', 0, { excerpt: 'Pushed.' })
      )
    ).toBe(false);
  });
  it('a turn end asking something pops up now', () => {
    expect(
      popsUpAtOnce(
        feed('n', 'agent_session_settled', 's', 0, {
          excerpt: 'Should I merge it?',
        })
      )
    ).toBe(true);
  });
  it('waiting for input and every other kind pop up as before', () => {
    expect(
      popsUpAtOnce(feed('n', 'agent_session_waiting_for_input', 's', 0))
    ).toBe(true);
    expect(popsUpAtOnce(feed('n', 'channel_mention', 's', 0))).toBe(true);
  });
});

describe('nudgeCandidates from the notification feed', () => {
  it('one candidate per session, stopped from its newest unread turn end, muted from the mute list', () => {
    const candidates = nudgeCandidates(
      [
        feed('a1', 'agent_session_settled', 'a', 0, { excerpt: 'Done.' }),
        feed('a2', 'agent_session_settled', 'a', 5, { excerpt: 'Pushed.' }),
        feed('b1', 'agent_session_waiting_for_input', 'b', 1, {
          question: 'Allow?',
        }),
        feed('c1', 'agent_session_settled', 'c', 2, { excerpt: 'Done.' }),
        feed('x', 'channel_mention', 'x', 3),
      ],
      (notification) => notification.id === 'c1',
      (sessionId) => sessionId === 'a'
    );
    expect(
      candidates.map((item) => [
        item.sessionId,
        item.name,
        item.attention.state,
        item.attention.noticeId,
        item.muted,
      ])
    ).toEqual([
      ['a', 'Session a', 'stopped', 'a2', true],
      ['b', 'Session b', 'needs_you', 'b1', false],
      ['c', 'Session c', 'done', undefined, false],
    ]);
  });
});

describe('server reminders (nudge and stalled)', () => {
  const reminder = (
    id: string,
    createdAt: number,
    stopReason: 'nudge' | 'stalled'
  ): SessionNotice => ({
    ...settled(id, createdAt, 'Done.'),
    stopReason,
  });

  it('a phone nudge does not restart the wait or add to the unread count', () => {
    const attention = sessionAttention({
      turnState: 'idle',
      notices: [
        settled('turn', 0, 'Pushed.'),
        reminder('nudge', 30 * MIN, 'nudge'),
      ],
    });
    expect(attention).toEqual({
      state: 'stopped',
      unread: 1,
      since: 0,
      noticeId: 'turn',
    });
  });

  it('a turn the server found stalled is Stopped even though it still says running', () => {
    const attention = sessionAttention({
      turnState: 'running',
      notices: [reminder('stall', 40 * MIN, 'stalled')],
    });
    expect(attention.state).toBe('stopped');
    expect(attention.noticeId).toBe('stall');
    expect(attention.since).toBe(40 * MIN);
  });

  it('a stalled turn that moves again is Working, not Stopped', () => {
    const notices = [reminder('stall', 40 * MIN, 'stalled')];
    expect(
      sessionAttention({ turnState: 'running', notices, activityAt: 45 * MIN })
        .state
    ).toBe('working');
    expect(
      sessionAttention({ turnState: 'running', notices, liveActivity: true })
        .state
    ).toBe('working');
    expect(
      sessionAttention({ turnState: 'running', notices, activityAt: 39 * MIN })
        .state
    ).toBe('stopped');
  });

  it('a stalled alert pops up at once; a phone nudge does not pop up on the desktop again', () => {
    expect(
      popsUpAtOnce(
        feed('n', 'agent_session_settled', 's', 0, { stopReason: 'stalled' })
      )
    ).toBe(true);
    expect(
      popsUpAtOnce(
        feed('n', 'agent_session_settled', 's', 0, {
          stopReason: 'nudge',
          excerpt: 'Should I merge it?',
        })
      )
    ).toBe(false);
  });

  it('the feed reads the stop reason', () => {
    const [candidate] = nudgeCandidates(
      [
        feed('a', 'agent_session_settled', 's', 0, { excerpt: 'Pushed.' }),
        feed('b', 'agent_session_settled', 's', 30, { stopReason: 'nudge' }),
      ],
      () => false,
      () => false
    );
    expect(candidate.attention.noticeId).toBe('a');
    expect(candidate.attention.unread).toBe(1);
  });
});
