import { describe, expect, it } from 'vitest';
import { continueAgentFor, continueRequest } from './continue';

const mac = { id: 'mac', connected: true };
const away = { id: 'away', connected: false };
const claudeChat = {
  bot: { id: 'claude-chat' },
  harness: 'macrod',
  harness_id: 'mac',
  default_model: 'sonnet',
  is_coding: false,
};
const claudeCoder = {
  ...claudeChat,
  bot: { id: 'claude-coder' },
  is_coding: true,
};
const codex = {
  bot: { id: 'codex' },
  harness: 'macrod',
  harness_id: 'mac',
  default_model: 'gpt-6.2-sol',
  is_coding: false,
};

describe('continueAgentFor', () => {
  it('picks a connected agent running the same tool, coding first', () => {
    const agents = [claudeChat, claudeCoder, codex];
    expect(continueAgentFor('claudeCode', agents, [mac])?.bot.id).toBe(
      'claude-coder'
    );
    expect(continueAgentFor('codex', agents, [mac])?.bot.id).toBe('codex');
  });

  it('finds nothing when the computer is not connected or not paired', () => {
    const offline = { ...claudeCoder, harness_id: 'away' };
    expect(
      continueAgentFor('claudeCode', [offline], [mac, away])
    ).toBeUndefined();
    const cloud = { ...claudeCoder, harness: 'claude-code', harness_id: null };
    expect(continueAgentFor('claudeCode', [cloud], [mac])).toBeUndefined();
  });

  it('never hands a Codex session to Claude Code', () => {
    expect(continueAgentFor('codex', [claudeCoder], [mac])).toBeUndefined();
  });
});

describe('continueRequest', () => {
  it('resumes the terminal session in its own folder', () => {
    expect(
      continueRequest({ id: 'abc-1', cwd: '/Users/me/app' }, 'bot', 'new')
    ).toEqual({
      id: 'new',
      botId: 'bot',
      workspace: '/Users/me/app',
      resumeSessionId: 'abc-1',
    });
  });
});
