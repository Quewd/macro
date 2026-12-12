import { describe, expect, it } from 'vitest';
import { signInHref } from './sign-in-href';

describe('Sign up to Sign in', () => {
  it('keeps where the visitor was headed', () => {
    expect(signInHref('?next=%2Fexplore')).toBe('/login?next=%2Fexplore');
    expect(signInHref('?redirect=%2Fmeet%2Fabc&utm_source=x')).toBe(
      '/login?redirect=%2Fmeet%2Fabc'
    );
  });

  it('is plain /login with nowhere to return to', () => {
    expect(signInHref('')).toBe('/login');
    expect(signInHref('?utm_source=x')).toBe('/login');
  });
});
