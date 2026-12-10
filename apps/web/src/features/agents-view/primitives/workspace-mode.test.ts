import { createRoot } from 'solid-js';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  composerMode,
  createWorkspaceMode,
  setComposerMode,
} from './workspace-mode';

beforeEach(() => setComposerMode('chat'));

describe('workspace mode', () => {
  it('opens in Chat and offers no Auto', () => {
    createRoot((dispose) => {
      const workspace = createWorkspaceMode();
      expect(workspace.mode()).toBe('chat');
      expect(workspace.autoAvailable()).toBe(false);
      dispose();
    });
  });

  it('shares one choice between the view menu and every composer', () => {
    createRoot((dispose) => {
      const home = createWorkspaceMode();
      const agents = createWorkspaceMode();
      setComposerMode('code');
      expect(home.mode()).toBe('code');
      expect(agents.mode()).toBe('code');
      agents.setMode('chat');
      expect(composerMode()).toBe('chat');
      dispose();
    });
  });

  it('reads a stale Auto request as Chat', () => {
    setComposerMode('code');
    setComposerMode('auto');
    expect(composerMode()).toBe('chat');
  });
});
