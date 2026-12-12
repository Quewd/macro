/** Where Sign up's "Sign in" goes: /login, keeping where the visitor was headed. */
export function signInHref(search: string): string {
  const from = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const key of ['next', 'redirect']) {
    const value = from.get(key);
    if (value) kept.set(key, value);
  }
  const query = kept.toString();
  return query ? `/login?${query}` : '/login';
}
