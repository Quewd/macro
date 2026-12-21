import { describe, expect, it } from 'vitest';
import { signUpSearch } from './auth';

describe('signUpSearch', () => {
  it('keeps where sign-in was headed but drops tokens and errors', () => {
    expect(signUpSearch('?redirect=%2Fapp%2Fdrive&token=abc&sso_error=x')).toBe(
      '?redirect=%2Fapp%2Fdrive'
    );
    expect(signUpSearch('?token=abc')).toBe('');
    expect(signUpSearch('')).toBe('');
  });
});
