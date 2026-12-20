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
    // A filled blue pill with white type: told apart by shape, not colour.
    expect(label?.classList.contains('bg-accent')).toBe(true);
    expect(label?.classList.contains('text-on-accent')).toBe(true);
    expect(label?.classList.contains('rounded-full')).toBe(true);
    expect(label?.className).not.toMatch(/warning/);
  });

  it('Stopped stays muted', () => {
    const view = renderLabel({ state: 'stopped', unread: 1, since: 0 });
    const label = view.container.querySelector('[data-attention] > span');
    expect(label?.classList.contains('text-ink-muted')).toBe(true);
  });
});

describe('no amber anywhere in the Agents list', () => {
  it('none of the status marks use the warning colour', async () => {
    const files = import.meta.glob(
      [
        '../AgentSessionRow.tsx',
        '../ConversationListControls.tsx',
        '../session-status-glyph/session-status-glyph.tsx',
        '../../views/agents-sidebar/teammate-agents-section.tsx',
        './attention.tsx',
      ],
      { query: '?raw', import: 'default', eager: true }
    ) as Record<string, string>;
    expect(Object.keys(files)).toHaveLength(5);
    for (const [path, source] of Object.entries(files))
      expect(source, path).not.toMatch(/(text|bg|border|ring)-warning/);
  });

  it('Working spins, Unread is a small dot', async () => {
    const files = import.meta.glob(['../AgentSessionRow.tsx'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;
    const row = Object.values(files)[0] ?? '';
    expect(row).toMatch(/animate-spin/);
    expect(row).toMatch(/size-1\.5/);
  });
});
