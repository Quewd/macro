import type { Harness } from '@service-storage/client';
import { describe, expect, it } from 'vitest';
import { localAgentsState, pairedLabel } from './readiness';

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

describe('localAgentsState', () => {
  it('is Connected when one of my paired computers is online, and names them', () => {
    const state = localAgentsState([
      harness({ id: 'a', connected: true }),
      harness({ id: 'b', name: "Eric's Mac (ChatGPT)" }),
    ]);
    expect(state.status).toBe('connected');
    expect(state.paired).toEqual([
      "Eric's Mac (Claude Code)",
      "Eric's Mac (Codex)",
    ]);
  });

  it('reads Offline when paired but nothing is online', () => {
    expect(localAgentsState([harness()])).toMatchObject({
      status: 'disconnected',
      statusLabel: 'Offline',
    });
  });

  it('is not connected with no pairing, and ignores machines that are not mine', () => {
    expect(localAgentsState(undefined).status).toBe('available');
    expect(
      localAgentsState([
        harness({ access: 'user', connected: true }),
        harness({
          connected: true,
          computer_id: 'c',
        }),
      ]).status
    ).toBe('available');
  });
});

describe('pairedLabel', () => {
  it('names the agent a pairing runs, Codex for a ChatGPT sign-in', () => {
    expect(pairedLabel("Eric's Mac (ChatGPT)")).toBe("Eric's Mac (Codex)");
    expect(pairedLabel("Eric's Mac (Claude Code)")).toBe(
      "Eric's Mac (Claude Code)"
    );
    expect(pairedLabel('Studio box (Hermes agent)')).toBe(
      'Studio box (Hermes)'
    );
  });

  it('keeps a name with no agent, or an agent it does not know, as it is', () => {
    expect(pairedLabel('Office Mac')).toBe('Office Mac');
    expect(pairedLabel('Office Mac (Aider)')).toBe('Office Mac (Aider)');
  });
});
