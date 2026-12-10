import { describe, expect, it } from 'vitest';
import { requestedComposerMode } from './mode';

describe('the mode a requested agent opens the composer in', () => {
  it('is Chat for a chat agent and Code otherwise', () => {
    expect(requestedComposerMode('chat')).toBe('chat');
    expect(requestedComposerMode('code')).toBe('code');
    // Requests made before the mode was sent were always coding agents.
    expect(requestedComposerMode(undefined)).toBe('code');
    expect(requestedComposerMode('auto')).toBe('code');
  });
});
