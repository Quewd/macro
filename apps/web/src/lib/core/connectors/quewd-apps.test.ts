import { describe, expect, it } from 'vitest';
import {
  canConnectApp,
  isIntegrationReady,
  NEEDS_QUEWD_APP,
  readyIntegrations,
} from './quewd-apps';

describe('readyIntegrations', () => {
  it('reads nothing as ready when unset', () => {
    expect(readyIntegrations(undefined).size).toBe(0);
    expect(readyIntegrations('').size).toBe(0);
  });

  it('reads a comma list, ignoring case and spaces', () => {
    expect([...readyIntegrations(' Slack, linear ,')]).toEqual([
      'slack',
      'linear',
    ]);
  });

  it('reads all as every gated integration', () => {
    expect([...readyIntegrations('all')].sort()).toEqual(
      Object.keys(NEEDS_QUEWD_APP).sort()
    );
  });
});

describe('isIntegrationReady', () => {
  it('holds back every row that needs a Quewd app until switched on', () => {
    for (const id of Object.keys(NEEDS_QUEWD_APP))
      expect(isIntegrationReady(id, undefined)).toBe(false);
    expect(isIntegrationReady('slack', 'slack')).toBe(true);
    expect(isIntegrationReady('linear', 'slack')).toBe(false);
  });

  it('never holds back rows that need no Quewd app', () => {
    expect(isIntegrationReady('local-agents', undefined)).toBe(true);
    expect(isIntegrationReady('macro-mcp', undefined)).toBe(true);
  });
});

describe('canConnectApp', () => {
  it('gates a gated app by its own switch and any other app by Pipedream', () => {
    expect(canConnectApp('slack', 'slack')).toBe(true);
    expect(canConnectApp('airtable_oauth', 'slack')).toBe(false);
    expect(canConnectApp('airtable_oauth', 'catalog')).toBe(true);
    expect(canConnectApp('slack', 'catalog')).toBe(false);
  });
});
