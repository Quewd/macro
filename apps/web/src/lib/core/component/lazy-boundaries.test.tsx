/** @vitest-environment jsdom */

import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Each heavy view loads with the first thing that shows it, not with the app.
// A heavy module counts as loaded when its mock factory runs.
const loaded = vi.hoisted(() => ({
  pierre: 0,
  email: 0,
  calendar: 0,
  question: 0,
  activity: 0,
}));

vi.mock('@app/features/block-agent/ui/PierreDiff', () => {
  loaded.pierre += 1;
  return {
    PierreDiff: (p: { tag: string }) => <div data-testid="pierre">{p.tag}</div>,
  };
});
vi.mock('./AI/component/tool/email/DraftComposer', () => {
  loaded.email += 1;
  return {
    EmailDraftComposer: (p: { tag: string }) => (
      <div data-testid="email">{p.tag}</div>
    ),
  };
});
vi.mock('./AI/component/tool/calendar/DraftComposer', () => {
  loaded.calendar += 1;
  return {
    CalendarDraftComposer: (p: { tag: string }) => (
      <div data-testid="calendar">{p.tag}</div>
    ),
  };
});
vi.mock('@app/features/agent-interactions/components/LiveElicitation', () => {
  loaded.question += 1;
  return {
    LiveQuestionCard: (p: { tag: string }) => (
      <div data-testid="question">{p.tag}</div>
    ),
  };
});
vi.mock('@app/features/agent-activity/agent-activity', () => {
  loaded.activity += 1;
  return {
    AgentActivity: (p: { agentSessionId: string }) => (
      <div data-testid="activity">{p.agentSessionId}</div>
    ),
  };
});

afterEach(cleanup);

describe('lazy view boundaries', () => {
  it('load nothing until shown, then render the real view', async () => {
    const { PierreDiff } = await import(
      '@app/features/block-agent/ui/PierreDiffLazy'
    );
    const { EmailDraftComposer } = await import(
      './AI/component/tool/email/DraftComposerLazy'
    );
    const { CalendarDraftComposer } = await import(
      './AI/component/tool/calendar/DraftComposerLazy'
    );
    const { LiveQuestionCard } = await import(
      '@app/features/agent-updates/components/LiveQuestionCardLazy'
    );
    const { AgentActivity } = await import(
      './LexicalMarkdown/component/decorator/AgentActivity'
    );
    expect(loaded).toEqual({
      pierre: 0,
      email: 0,
      calendar: 0,
      question: 0,
      activity: 0,
    });

    render(() => (
      <>
        <PierreDiff {...({ tag: 'PierreDiff' } as any)} />
        <EmailDraftComposer {...({ tag: 'EmailDraftComposer' } as any)} />
        <CalendarDraftComposer {...({ tag: 'CalendarDraftComposer' } as any)} />
        <LiveQuestionCard {...({ tag: 'LiveQuestionCard' } as any)} />
        <AgentActivity {...({ agentSessionId: 'AgentActivity' } as any)} />
      </>
    ));
    for (const id of ['pierre', 'email', 'calendar', 'question', 'activity']) {
      // The props reach the real view through the lazy wrapper.
      const view = await screen.findByTestId(id);
      expect(view.textContent).toBeTruthy();
    }
    expect(loaded.pierre).toBe(1);
    expect(loaded.email).toBe(1);
    expect(loaded.calendar).toBe(1);
    expect(loaded.question).toBe(1);
    expect(loaded.activity).toBe(1);
  });
});
