import { describe, expect, it, vi } from 'vitest';

vi.mock('@app/constants/routerBase', () => ({ ROUTER_BASE_CONCAT: '/app/' }));

const { signInPathForCurrentPage } = await import('./app-route-shell');

describe('signInPathForCurrentPage', () => {
  it('keeps the page as a base-relative next', () => {
    expect(
      signInPathForCurrentPage({
        pathname: '/app/tasks',
        search: '?view=1',
        hash: '',
      })
    ).toBe(`/welcome?next=${encodeURIComponent('/tasks?view=1')}`);
  });
  it('keeps the route a native app holds in the hash', () => {
    expect(
      signInPathForCurrentPage({
        pathname: '/app/',
        search: '',
        hash: '#/tasks?view=1',
      })
    ).toBe(`/welcome?next=${encodeURIComponent('/tasks?view=1')}`);
    expect(
      signInPathForCurrentPage({ pathname: '/app/', search: '', hash: '#/' })
    ).toBe('/welcome');
  });
  it('drops next at the app root', () => {
    expect(
      signInPathForCurrentPage({ pathname: '/app/', search: '', hash: '' })
    ).toBe('/welcome');
  });
});
