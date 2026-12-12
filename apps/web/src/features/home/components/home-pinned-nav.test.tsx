import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, expect, it } from 'vitest';
import { HomePinnedNav } from './HomePinnedNav';

afterEach(cleanup);

// Eric 12-11: "above QUEWD ... it just says Q right now. change it to iQ and
// put that no fill icon in fornt of it."
it('names the assistant iQ, with its no-fill icon in front, above quewd.', () => {
  const view = render(() => (
    <HomePinnedNav
      onOpenAgent={() => {}}
      agentActive={false}
      onOpenTasks={() => {}}
    />
  ));
  const rows = view.container.querySelectorAll('[data-home-pinned-item]');
  expect(rows[0]?.getAttribute('data-home-pinned-item')).toBe('agent');
  expect(rows[1]?.getAttribute('data-home-pinned-item')).toBe('tasks');
  const agent = rows[0]!;
  expect(screen.getByRole('img', { name: 'iQ' }).textContent).toBe('iQ');
  expect(agent.textContent).not.toContain('Q.');
  const icon = agent.querySelector('svg[data-iq-icon="outline"]');
  expect(icon).not.toBeNull();
  // No fill: the helmet is a stroke, as Eric drew it.
  expect(icon?.querySelector('rect')?.getAttribute('fill')).toBe('none');
  // In front of the word.
  const word = agent.querySelector('[data-quewd-wordmark]')!;
  expect(
    icon!.compareDocumentPosition(word) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(rows[1]!.textContent).toContain('quewd.');
});
