import { describe, expect, it } from 'vitest';
import { passwordFormProblem } from './password-change';

const form = {
  password: 'a-long-password',
  confirm: 'a-long-password',
  needsCurrent: false,
  current: '',
};

describe('passwordFormProblem', () => {
  it('lets a matching new password through', () => {
    expect(passwordFormProblem(form)).toBeUndefined();
  });

  it('asks for the new password, and for it twice the same', () => {
    expect(passwordFormProblem({ ...form, password: '', confirm: '' })).toBe(
      'Enter a new password.'
    );
    expect(passwordFormProblem({ ...form, confirm: 'different' })).toBe(
      'The two passwords do not match.'
    );
  });

  it('asks for the current password only on a change', () => {
    expect(passwordFormProblem({ ...form, needsCurrent: true })).toBe(
      'Enter your current password.'
    );
    expect(
      passwordFormProblem({ ...form, needsCurrent: true, current: 'old-one-1' })
    ).toBeUndefined();
  });

  it('refuses the same password again on a change', () => {
    expect(
      passwordFormProblem({
        ...form,
        needsCurrent: true,
        current: 'a-long-password',
      })
    ).toBe('Choose a password different from your current one.');
  });
});
