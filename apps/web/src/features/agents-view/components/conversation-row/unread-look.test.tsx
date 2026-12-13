import { render } from '@solidjs/testing-library';
import { describe, expect, it } from 'vitest';
import { ConversationRowContext, type ConversationRowProps } from './context';
import { ConversationRowStatus } from './status';
import { ConversationRowTitle } from './title';

function renderRow(overrides: Partial<ConversationRowProps>) {
  const row: ConversationRowProps = {
    id: 's',
    title: '12.12.26 Fix login',
    kind: 'code',
    state: 'dormant',
    children: null,
    ...overrides,
  };
  return render(() => (
    <ConversationRowContext.Provider value={{ row, setTitleElement: () => {} }}>
      <ConversationRowStatus />
      <ConversationRowTitle />
    </ConversationRowContext.Provider>
  ));
}

const glyph = (container: HTMLElement) =>
  container.querySelector('.session-status-glyph')?.getAttribute('data-state');

describe('an Agents row', () => {
  it('reads blue with no dot and no wait clock while it waits for a reply', () => {
    const view = renderRow({ unread: true, awaitingReply: true });
    const title = view.getByText('12.12.26 Fix login');
    expect(title.classList.contains('text-accent')).toBe(true);
    expect(view.container.querySelector('[data-waiting-clock]')).toBeNull();
    expect(glyph(view.container)).toBe('idle');
  });

  it('keeps the needs-you mark and a plain title while blocked', () => {
    const view = renderRow({
      state: 'waiting',
      attention: { state: 'needs_you', unread: 1, since: 0 },
    });
    expect(
      view.getByText('12.12.26 Fix login').classList.contains('text-accent')
    ).toBe(false);
    expect(glyph(view.container)).toBe('waiting');
  });
});
