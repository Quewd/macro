import type { Harness } from '@service-storage/client';
import { describe, expect, it } from 'vitest';
import {
  isIntegrationReady,
  localAgentsState,
  NEEDS_QUEWD_APP,
  readyIntegrations,
} from './readiness';

function harness(overrides: Partial<Harness> = {}): Harness {
  return {
    allow_permission_bypass: false,
    id: 'h1',
    kind: 'macrod',
    name: "Eric's Mac (Claude Code)",
    owner: { type: 'user', user_id: 'me' },
    access: 'owner',
    shared_team_ids: [],
    created_by: 'me',
    created_at: '',
    updated_at: '',
    connected: false,
    last_connected_at: null,
    ...overrides,
  };
}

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

describe('localAgentsState', () => {
  it('is Connected when one of my paired computers is online, and names them', () => {
    const state = localAgentsState(
      [
        harness({ id: 'a', connected: true }),
        harness({ id: 'b', name: "Eric's Mac (ChatGPT)" }),
      ],
      undefined
    );
    expect(state.status).toBe('connected');
    expect(state.paired).toEqual([
      "Eric's Mac (Claude Code)",
      "Eric's Mac (ChatGPT)",
    ]);
  });

  it('is Connected when the session bridge reports a paired helper', () => {
    expect(
      localAgentsState([], [{ harnessId: 'x', runs: 'claudeCode' }]).status
    ).toBe('connected');
  });

  it('reads Offline when paired but nothing is online', () => {
    expect(localAgentsState([harness()], undefined)).toMatchObject({
      status: 'disconnected',
      statusLabel: 'Offline',
    });
  });

  it('is not connected with no pairing, and ignores machines that are not mine', () => {
    expect(localAgentsState(undefined, undefined).status).toBe('available');
    expect(
      localAgentsState(
        [
          harness({ access: 'user', connected: true }),
          harness({
            connected: true,
            computer_id: 'c',
          }),
        ],
        []
      ).status
    ).toBe('available');
  });
});
