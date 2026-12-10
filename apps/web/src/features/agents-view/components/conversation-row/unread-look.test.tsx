import { render } from '@solidjs/testing-library';
import { describe, expect, it } from 'vitest';
import { withoutUnreadDot } from '../../core/conversation-waiting';
import { ConversationRowContext, type ConversationRowProps } from './context';
import { ConversationRowStatus } from './status';
import { ConversationRowTitle } from './title';

function renderRow(overrides: Partial<ConversationRowProps>) {
  const row: ConversationRowProps = {
    id: 's',
    title: 'Fix login',
    kind: 'agents' as ConversationRowProps['kind'],
    state: 'idle' as ConversationRowProps['state'],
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

describe('an unread Agents row', () => {
  it('reads blue with a wait clock and no unread dot, as on Home', () => {
    const view = renderRow({
      unread: true,
      waitingSince: Date.now() - 2 * 60_000,
    });
    const title = view.getByText('Fix login');
    expect(title.classList.contains('text-accent')).toBe(true);
    expect(
      view.container.querySelector('[data-waiting-clock]')?.textContent
    ).toBe('2m');
    expect(view.container.querySelector('[aria-label="Unread"]')).toBeNull();
  });

  it('stays plain when nothing is new', () => {
    const view = renderRow({});
    expect(view.getByText('Fix login').classList.contains('text-accent')).toBe(
      false
    );
    expect(view.container.querySelector('[data-waiting-clock]')).toBeNull();
  });
});

describe('withoutUnreadDot', () => {
  it('drops unread and needs-you dots only when the clock shows', () => {
    expect(withoutUnreadDot('unread', true)).toBe('idle');
    expect(withoutUnreadDot('waiting', true)).toBe('idle');
    expect(withoutUnreadDot('working', true)).toBe('working');
    expect(withoutUnreadDot('failed', true)).toBe('failed');
    expect(withoutUnreadDot('unread', false)).toBe('unread');
  });
});
