import { describe, expect, it } from 'vitest';
import { continueAgentFor, continueRequest } from './continue';

const mac = { id: 'mac', connected: true };
const macCodex = { id: 'mac-codex', connected: true };
const away = { id: 'away', connected: false };
const here = [
  { harnessId: 'mac', runs: 'claudeCode' as const },
  { harnessId: 'mac-codex', runs: 'codex' as const },
];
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
  harness_id: 'mac-codex',
  default_model: 'gpt-6.2-sol',
  is_coding: false,
};

describe('continueAgentFor', () => {
  it('picks a connected agent running the same tool, coding first', () => {
    const agents = [claudeChat, claudeCoder, codex];
    expect(
      continueAgentFor('claudeCode', agents, [mac, macCodex], here)?.bot.id
    ).toBe('claude-coder');
    expect(
      continueAgentFor('codex', agents, [mac, macCodex], here)?.bot.id
    ).toBe('codex');
  });

  it('finds nothing when the computer is not connected or not paired', () => {
    const offline = { ...claudeCoder, harness_id: 'away' };
    expect(
      continueAgentFor('claudeCode', [offline], [mac, away], here)
    ).toBeUndefined();
    const cloud = { ...claudeCoder, harness: 'claude-code', harness_id: null };
    expect(
      continueAgentFor('claudeCode', [cloud], [mac], here)
    ).toBeUndefined();
  });

  it('never hands a Codex session to Claude Code, whatever the model name', () => {
    const misnamed = { ...claudeCoder, default_model: 'gpt-6.2-sol' };
    expect(
      continueAgentFor('codex', [claudeCoder, misnamed], [mac], here)
    ).toBeUndefined();
  });

  it('never picks a helper paired on another Mac', () => {
    const elsewhere = { ...claudeCoder, harness_id: 'other-mac' };
    const otherMac = { id: 'other-mac', connected: true };
    expect(
      continueAgentFor('claudeCode', [elsewhere], [otherMac], here)
    ).toBeUndefined();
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
