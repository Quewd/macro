import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@app/lib/analytics', () => ({
  analytics: { posthog: { isFeatureEnabled: () => undefined } },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

type OffReason = { reason: string; owner: string };

/**
 * Every flag that is off in the app people use, with why and who decides to
 * turn it on. Quewd's app (quewd.com, the desktop app, the phone app) is a
 * development-mode bundle against the Quewd stack with no PostHog, so a remote
 * flag without a default is off for everyone, forever. A flag that is off
 * without an entry here fails this test; so does an entry for a flag that is
 * now on.
 */
const OFF_IN_APP: Record<string, OffReason> = {
  // Off by design: switches whose "on" removes or breaks something.
  disableCrmContactSearch: {
    reason: 'Emergency stop; on would hide contacts from @ and search.',
    owner: 'lead',
  },
  disableBrowserTursoCache: {
    reason: 'Emergency stop for the browser cache; on makes every list slower.',
    owner: 'lead',
  },
  disableAutoUpdateUi: {
    reason: 'Inverted key; off keeps the update card working.',
    owner: 'lead',
  },
  ENABLE_SCRIPTING: {
    reason: 'PDF scripting leaks event listeners (known pdf.js bug).',
    owner: 'lead',
  },
  ENABLE_BEARER_TOKEN_AUTH: {
    reason:
      'Auth mode for API clients, not the app; on changes how drafts and passwords authenticate.',
    owner: 'lead',
  },
  ENABLE_TEAMMATE_PEOPLE: {
    reason: 'Mock pane over invented people; Vite dev server only.',
    owner: 'lead',
  },
  ENABLE_TTFT: {
    reason: 'Developer readout of time to first token; Vite dev server only.',
    owner: 'lead',
  },
  showDatabaseSql: {
    reason: 'Developer view of the SQL behind answers.',
    owner: 'lead',
  },
  LIST_PULL_REQUESTS: {
    reason: 'Pull requests is a developer tool; its address still opens it.',
    owner: 'Eric',
  },
  syncViaGateway: {
    reason:
      'Swaps the live document sync transport; no visible gain and risk to editing.',
    owner: 'lead',
  },
  enableNavigationUnreadCounts: {
    reason:
      'Unread numbers are wrong while counts are investigated; dots still show.',
    owner: 'lead',
  },

  // Team features (Eric: no teams or workspace features).
  enableAgentTeammates: {
    reason: 'Agent teammates are invited from Settings > Team: a team feature.',
    owner: 'Eric',
  },
  enablePasswords: {
    reason:
      'Passwords needs a team (rail and dock entries require one); server key off too.',
    owner: 'Eric',
  },
  enableCrmMemberAccessChanges: {
    reason: 'Changes team members\u2019 CRM access: a team feature.',
    owner: 'Eric',
  },
  enableCrmThreadExclusions: {
    reason: 'Excludes threads from the Team email reader: a team feature.',
    owner: 'Eric',
  },
  enableCrmSelectiveEmailContribution: {
    reason: 'Chooses which email feeds the team CRM: a team feature.',
    owner: 'Eric',
  },
  enableChannelTags: {
    reason:
      'Label editor offers a personal/team scope ("Team channels"); needs the team option removed first.',
    owner: 'lead',
  },

  // Not finished.
  enableCrmLists: {
    reason: 'Company collections paused upstream until ready.',
    owner: 'lead',
  },
  enableRoutineSharing: {
    reason: 'Shared routine templates "not ready for general use".',
    owner: 'lead',
  },
  enableInAppTours: {
    reason:
      'Tours play Macro\u2019s old demo videos and say "Bring your team into the room".',
    owner: 'lead',
  },
  ENABLE_STATIC_DOCUMENT_CARDS: {
    reason:
      'Alternate card rendering for document links in read-only text; unproven.',
    owner: 'lead',
  },
  ENABLE_MARKDOWN_AI_GENERATE: {
    reason:
      'Older "space for AI writing" in documents; iQ covers it, unproven.',
    owner: 'lead',
  },
  ENABLE_PR_DISCUSSION_INPUT: {
    reason: 'Reply box on pull requests, a developer tool.',
    owner: 'lead',
  },
  ENABLE_CLIENT_EMAIL_SIGNAL_FILTER: {
    reason: 'Client-side email signal filter replaced by the server\u2019s.',
    owner: 'lead',
  },
  ENABLE_INBOX_RESYNC: {
    reason: 'Force sync button for an inbox; a support tool.',
    owner: 'lead',
  },

  // Look choices (Eric: change only what he names).
  enableCodexAgents: {
    reason:
      "The Codex sign-in is sealed with a KMS key that lives only in the LocalStack emulator's memory on live; a restart loses every linked account. On once a lasting key exists.",
    owner: 'lead',
  },
  enableRoutineSuggestionSidebarCards: {
    reason:
      "Adds a suggestions card to every view's sidebar, changing the look of every page; suggestions show on the Routines page and For you instead.",
    owner: 'Eric',
  },
  enableWhatsappLinked: {
    reason:
      "Its service seals each linked WhatsApp session with a KMS key that lives only in the LocalStack emulator's memory on live; a restart loses every linked session. On once a lasting key exists.",
    owner: 'Eric',
  },
  enableCarouselCreateMenu: {
    reason:
      'Alternate look for the create menu; the current detailed menu stays.',
    owner: 'Eric',
  },
  enableChatSidebarSectionResize: {
    reason: 'Drag-to-resize Chat sections; natural heights kept on purpose.',
    owner: 'Eric',
  },
  UNIFIED_CHANNEL_INPUT: {
    reason: 'Desktop chat input layout; phones already use it.',
    owner: 'Eric',
  },
  enableIosAppReviewPrompt: {
    reason: 'App Store rating ask, three a year; wait for launch.',
    owner: 'Eric',
  },

  // Importers: off upstream until each is proven on a real account.
  enableCrmMerge: {
    reason: 'Merging is for team admins only (useIsTeamAdmin): a team feature.',
    owner: 'Eric',
  },
  enableGoogleDriveImport: {
    reason:
      'Reviewed Google Drive importer not yet proven on a real account; with it off the agent-led import handles Google Drive.',
    owner: 'lead',
  },
  enableAttioImport: {
    reason:
      'Reviewed Attio importer not yet proven on a real account; with it off the agent-led import handles Attio.',
    owner: 'lead',
  },
  enableAsanaImport: {
    reason:
      'Reviewed Asana importer not yet proven on a real account; with it off the agent-led import handles Asana.',
    owner: 'lead',
  },
  enableClickupImport: {
    reason:
      'Reviewed ClickUp importer not yet proven on a real account; with it off the agent-led import handles ClickUp.',
    owner: 'lead',
  },
};

const MODE_CONSTANTS = new Set(['LOCAL_ONLY', 'DEV_MODE_ENV', 'PROD_MODE_ENV']);

/** Flags exported by featureFlags.ts and whether the live build has each on. */
async function liveFlags() {
  vi.stubEnv('MODE', 'development');
  vi.stubEnv('VITE_MODEL_BUILT_BUNDLE', 'true');
  vi.stubEnv('VITE_LOCAL_SERVERS', 'ALL');
  vi.stubEnv('VITE_LOCAL_BACKEND_ORIGIN', 'same-origin');
  vi.stubEnv('VITE_LOCAL_STACK', 'true');
  vi.stubGlobal('location', new URL('https://quewd.com/app'));
  vi.resetModules();
  const flags: Record<string, unknown> = await import('./featureFlags');
  const state = new Map<string, boolean>();
  for (const [name, value] of Object.entries(flags)) {
    if (MODE_CONSTANTS.has(name) || typeof value === 'function') continue;
    if (typeof value === 'boolean') state.set(name, value);
    else if (value && typeof value === 'object') {
      if ('override' in value) state.set(name, value.override === true);
      else if ('enabled' in value) state.set(name, value.enabled === true);
    }
  }
  return state;
}

it('gives every flag that is off in the app a reason and an owner', async () => {
  const state = await liveFlags();
  const off = [...state].filter(([, on]) => !on).map(([name]) => name);
  const missing = off.filter((name) => {
    const entry = OFF_IN_APP[name];
    return !entry?.reason.trim() || !entry.owner.trim();
  });
  expect(missing, 'off in the app with no reason and owner').toEqual([]);
});

it('lists no flag that is on or no longer exists', async () => {
  const state = await liveFlags();
  const stale = Object.keys(OFF_IN_APP).filter(
    (name) => state.get(name) !== false
  );
  expect(stale, 'listed as off but on or gone').toEqual([]);
});
