/** Checks the new-password form can make without asking the server. FusionAuth's own policy decides the rest and its words are shown as they come. */
export function passwordFormProblem(input: {
  password: string;
  confirm: string;
  /** The current password is asked for (a change, not a reset). */
  needsCurrent: boolean;
  current: string;
}): string | undefined {
  if (input.needsCurrent && !input.current)
    return 'Enter your current password.';
  if (!input.password) return 'Enter a new password.';
  if (input.password !== input.confirm)
    return 'The two passwords do not match.';
  if (input.needsCurrent && input.password === input.current)
    return 'Choose a password different from your current one.';
  return undefined;
}
