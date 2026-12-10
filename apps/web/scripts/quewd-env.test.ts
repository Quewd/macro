import { describe, expect, it } from 'vitest';
import { localDevServer } from './local-dev-server';
import { quewdEnv } from './quewd-env';

describe('quewdEnv', () => {
  it('reads the QUEWD_ name', () => {
    expect(quewdEnv({ QUEWD_DEV_HTTPS: 'false' }, 'QUEWD_DEV_HTTPS')).toBe(
      'false'
    );
  });

  it('reads the previous MACRO_ name when the QUEWD_ name is unset', () => {
    expect(quewdEnv({ MACRO_DEV_HTTPS: 'false' }, 'QUEWD_DEV_HTTPS')).toBe(
      'false'
    );
  });

  it('prefers the QUEWD_ name when both are set', () => {
    expect(
      quewdEnv(
        { QUEWD_DEV_HTTPS: 'true', MACRO_DEV_HTTPS: 'false' },
        'QUEWD_DEV_HTTPS'
      )
    ).toBe('true');
  });

  it('keeps a local stack configured under the old names working', () => {
    const server = localDevServer({
      MACRO_LOCAL_BACKEND_PROXY: 'https://localhost:8090',
      MACRO_LOCAL_BACKEND_ROUTES: '/auth',
      MACRO_LOCAL_HOSTNAME: 'Old-Name',
    });
    expect(server.allowedHosts).toContain('old-name');
    expect(Object.keys(server.proxy ?? {})).toHaveLength(1);
  });
});
