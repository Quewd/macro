import { render } from '@solidjs/testing-library';
import { describe, expect, it } from 'vitest';
import type { Attention } from '../../core/session-attention';
import { ConversationRowAttention } from './attention';
import { ConversationRowContext, type ConversationRowProps } from './context';

function renderLabel(attention: Attention) {
  const row: ConversationRowProps = {
    id: 's',
    title: 'Fix login',
    kind: 'agents' as ConversationRowProps['kind'],
    state: 'idle' as ConversationRowProps['state'],
    attention,
    children: null,
  };
  return render(() => (
    <ConversationRowContext.Provider value={{ row, setTitleElement: () => {} }}>
      <ConversationRowAttention />
    </ConversationRowContext.Provider>
  ));
}

describe('the Needs you label', () => {
  it('is Quewd blue (the accent token), not amber', () => {
    const view = renderLabel({ state: 'needs_you', unread: 1, since: 0 });
    const label = view.container.querySelector('[data-attention] > span');
    expect(label?.classList.contains('text-accent')).toBe(true);
    expect(label?.classList.contains('text-warning')).toBe(false);
  });

  it('Stopped stays muted', () => {
    const view = renderLabel({ state: 'stopped', unread: 1, since: 0 });
    const label = view.container.querySelector('[data-attention] > span');
    expect(label?.classList.contains('text-ink-muted')).toBe(true);
  });
});
