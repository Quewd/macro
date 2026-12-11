import { render } from '@solidjs/testing-library';
import { expect, it } from 'vitest';
import { LoadingSpinner } from './LoadingSpinner';

it('adds no text to the region it loads in, so a status label reads alone', () => {
  const view = render(() => (
    <div role="status">
      Loading conversation
      <LoadingSpinner />
    </div>
  ));
  expect(view.getByRole('status').textContent).toBe('Loading conversation');
});

it('turns the swirl and hides it from assistive tech', () => {
  const view = render(() => <LoadingSpinner />);
  const svg = view.container.querySelector('svg');
  expect(svg?.getAttribute('aria-hidden')).toBe('true');
  expect(svg?.getAttribute('class')).toContain(
    'animate-[spin_1.6s_linear_infinite]'
  );
});
