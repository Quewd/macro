import { afterEach, expect, test } from 'bun:test';
import { Macro, Quewd } from '../src/macro';

const originalQuewdEnv = process.env.MACRO_ENV;

afterEach(() => {
  if (originalQuewdEnv === undefined) {
    delete process.env.MACRO_ENV;
  } else {
    process.env.MACRO_ENV = originalQuewdEnv;
  }
});

test('uses production services when no environment is configured', () => {
  delete process.env.MACRO_ENV;

  const macro = new Quewd({ token: 'test-token' });

  expect(macro._client.hosts.storage).toBe('https://gateway.quewd.com/dss');
  expect(macro.webAppUrl).toBe('https://quewd.com');
});

test('keeps the previous Macro name working as an alias of Quewd', () => {
  const client: Macro = new Macro({ token: 'test-token' });

  expect(Macro).toBe(Quewd);
  expect(client).toBeInstanceOf(Quewd);
});
