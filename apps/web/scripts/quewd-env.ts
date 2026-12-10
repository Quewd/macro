/**
 * Reads a `QUEWD_*` variable. While environments still set the previous
 * `MACRO_*` name, that name is read when the new one is unset.
 */
export function quewdEnv(
  env: Record<string, string | undefined>,
  name: `QUEWD_${string}`
): string | undefined {
  return env[name] ?? env[`MACRO_${name.slice('QUEWD_'.length)}`];
}
