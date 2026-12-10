import { describe, expect, it, vi } from 'vitest';

vi.mock('@app/constants/routerBase', () => ({ ROUTER_BASE_CONCAT: '/app/' }));

const { signInPathForCurrentPage } = await import('./app-route-shell');

describe('signInPathForCurrentPage', () => {
  it('keeps the page as a base-relative next', () => {
    expect(
      signInPathForCurrentPage({ pathname: '/app/tasks', search: '?view=1' })
    ).toBe(`/welcome?next=${encodeURIComponent('/tasks?view=1')}`);
  });
  it('drops next at the app root', () => {
    expect(signInPathForCurrentPage({ pathname: '/app/', search: '' })).toBe(
      '/welcome'
    );
  });
});
