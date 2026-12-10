import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { afterEach, expect, it, vi } from 'vitest';
import { QHero } from './QHero';

afterEach(cleanup);

const setup = (canPause = false) => {
  const handlers = {
    onToggleActivity: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenInNewWindow: vi.fn(),
    onPause: vi.fn(),
  };
  const view = render(() => (
    <QHero activityOpen={false} canPause={canPause} {...handlers} />
  ));
  return { ...handlers, view };
};

it('shows the swirl with a looping spin that stops under reduced motion, over the quewd wordmark', () => {
  const { view } = setup();
  const spin = view.container.querySelector('[data-q-swirl-spin]');
  const classes = spin?.getAttribute('class') ?? '';
  expect(classes).toContain('animate-[spin_14s_linear_infinite]');
  expect(classes).toContain('motion-reduce:animate-none');
  expect(screen.getByRole('img', { name: 'quewd' }).textContent).toBe('quewd.');
});

it('wires Activity and Settings to their handlers', () => {
  const { onToggleActivity, onOpenSettings } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Activity' }));
  fireEvent.click(screen.getByRole('button', { name: 'quewd settings' }));
  expect(onToggleActivity).toHaveBeenCalledOnce();
  expect(onOpenSettings).toHaveBeenCalledOnce();
});

it('puts every action on the raised plate, not a glow', () => {
  const { view } = setup();
  const actions = view.container.querySelectorAll('[data-q-action]');
  expect(actions.length).toBe(3);
  for (const action of actions)
    expect(action.getAttribute('class')).toContain('row-plate');
});
