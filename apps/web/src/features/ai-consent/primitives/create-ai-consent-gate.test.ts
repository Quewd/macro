import { createRoot } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_CONSENT_VERSION, parseAiConsent } from '../core/ai-consent';
import { createAiConsentGate } from './create-ai-consent-gate';

const makeGate = (user = 'user-1') =>
  createRoot((dispose) => ({ gate: createAiConsentGate(() => user), dispose }));

describe('ai consent gate', () => {
  beforeEach(() => localStorage.clear());

  it('holds the action and shows the notice until the account agrees', () => {
    const { gate, dispose } = makeGate();
    const run = vi.fn();
    gate.guard(run);
    expect(run).not.toHaveBeenCalled();
    expect(gate.open()).toBe(true);
    gate.accept();
    expect(run).toHaveBeenCalledTimes(1);
    expect(gate.open()).toBe(false);
    dispose();
  });

  it('runs straight away once agreed, in every gate, for that account only', () => {
    const first = makeGate();
    first.gate.guard(() => {});
    first.gate.accept();
    const second = makeGate();
    const run = vi.fn();
    second.gate.guard(run);
    expect(run).toHaveBeenCalledTimes(1);
    const other = makeGate('user-2');
    const otherRun = vi.fn();
    other.gate.guard(otherRun);
    expect(otherRun).not.toHaveBeenCalled();
    expect(other.gate.open()).toBe(true);
    [first, second, other].forEach((x) => x.dispose());
  });

  it('drops the action when the account says not now', () => {
    const { gate, dispose } = makeGate();
    const run = vi.fn();
    gate.guard(run);
    gate.decline();
    expect(run).not.toHaveBeenCalled();
    expect(gate.granted()).toBe(false);
    dispose();
  });

  it('asks again when the notice version changes or storage is damaged', () => {
    expect(parseAiConsent(null)).toBe(false);
    expect(parseAiConsent('not json')).toBe(false);
    expect(
      parseAiConsent(JSON.stringify({ version: AI_CONSENT_VERSION + 1 }))
    ).toBe(false);
    expect(
      parseAiConsent(JSON.stringify({ version: AI_CONSENT_VERSION }))
    ).toBe(true);
  });
});
