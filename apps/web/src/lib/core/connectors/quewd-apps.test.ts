import { describe, expect, it } from 'vitest';
import {
  canConnectApp,
  importsReachable,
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

const NOTHING = { apps: false, github: false, directApps: [] };
const APPS = { apps: true, github: false, directApps: [] };
const GITHUB = { apps: false, github: true, directApps: [] };
const DIRECT = { apps: false, github: false, directApps: ['linear', 'stripe'] };

describe('isIntegrationReady', () => {
  it('offers Gmail on a build with no switch set: the Google app exists', () => {
    expect(isIntegrationReady('gmail', undefined)).toBe(true);
    expect(isIntegrationReady('gmail', '', NOTHING)).toBe(true);
    expect(isIntegrationReady('outlook', undefined)).toBe(false);
  });

  it('holds back every row that needs a Quewd app until it is set up', () => {
    for (const id of Object.keys(NEEDS_QUEWD_APP))
      expect(isIntegrationReady(id, undefined, NOTHING)).toBe(false);
  });

  it('takes Pipedream apps and GitHub from what the server can connect', () => {
    // A build switch cannot turn on what the server has no credentials for.
    expect(isIntegrationReady('slack', 'all', NOTHING)).toBe(false);
    expect(isIntegrationReady('catalog', 'all', undefined)).toBe(false);
    expect(isIntegrationReady('slack', undefined, APPS)).toBe(true);
    expect(isIntegrationReady('catalog', undefined, APPS)).toBe(true);
    expect(isIntegrationReady('github', undefined, APPS)).toBe(false);
    expect(isIntegrationReady('github', undefined, GITHUB)).toBe(true);
  });

  it('offers apps that connect directly to their vendor without Pipedream', () => {
    expect(isIntegrationReady('linear', undefined, DIRECT)).toBe(true);
    expect(isIntegrationReady('notion', undefined, DIRECT)).toBe(false);
    expect(isIntegrationReady('slack', undefined, DIRECT)).toBe(false);
    // The catalog lists the direct apps.
    expect(isIntegrationReady('catalog', undefined, DIRECT)).toBe(true);
    expect(canConnectApp('stripe', undefined, DIRECT)).toBe(true);
    expect(canConnectApp('airtable_oauth', undefined, DIRECT)).toBe(false);
  });

  it('keeps the build switch for the inboxes', () => {
    expect(isIntegrationReady('gmail', 'gmail', NOTHING)).toBe(true);
    expect(isIntegrationReady('outlook', 'gmail', APPS)).toBe(false);
  });

  it('never holds back rows that need no Quewd app', () => {
    expect(isIntegrationReady('local-agents', undefined, NOTHING)).toBe(true);
    expect(isIntegrationReady('macro-mcp', undefined, undefined)).toBe(true);
  });
});

describe('canConnectApp', () => {
  it('connects catalog apps only when the server has Pipedream', () => {
    expect(canConnectApp('slack', undefined, APPS)).toBe(true);
    expect(canConnectApp('airtable_oauth', undefined, APPS)).toBe(true);
    expect(canConnectApp('airtable_oauth', 'all', NOTHING)).toBe(false);
    expect(canConnectApp('github', undefined, GITHUB)).toBe(true);
  });
});

describe('importsReachable', () => {
  it('reads imports as reachable only through Pipedream', () => {
    const base = { github: false, directApps: ['linear'] };
    expect(importsReachable({ ...base, apps: true })).toBe(true);
    // A direct connection gives the app's tools, not the API imports read.
    expect(importsReachable({ ...base, apps: false })).toBe(false);
    // Not known yet: keep offering, as before.
    expect(importsReachable(undefined)).toBe(true);
  });
});
