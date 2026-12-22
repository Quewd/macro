import { createRoot, createSignal } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_CONSENT_VERSION, parseAiConsent } from '../core/ai-consent';
import { createAiConsentGate } from './create-ai-consent-gate';

const makeGate = (user = 'user-1') =>
  createRoot((dispose) => ({ gate: createAiConsentGate(() => user), dispose }));

/** A gate whose account answer the test sets, recording what it saves. */
const makeAccountGate = (user = 'user-1') =>
  createRoot((dispose) => {
    const [agreed, setAgreed] = createSignal<boolean | undefined>(undefined);
    const [settled, setSettled] = createSignal(false);
    const record = vi.fn((_version: number) => setAgreed(true));
    const gate = createAiConsentGate(() => user, {
      agreed,
      settled,
      record,
    });
    return { gate, setAgreed, setSettled, record, dispose };
  });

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

  it('nothing runs before agreeing, whatever the account is doing', () => {
    const { gate, setAgreed, setSettled, dispose } = makeAccountGate();
    const run = vi.fn();
    // Loading, then unreachable, then "not agreed": the action stays held.
    gate.guard(run);
    setSettled(true);
    setAgreed(false);
    expect(run).not.toHaveBeenCalled();
    expect(gate.open()).toBe(true);
    gate.decline();
    expect(run).not.toHaveBeenCalled();
    gate.guard(run);
    gate.accept();
    expect(run).toHaveBeenCalledTimes(1);
    dispose();
  });

  it('agreeing once saves it on the account, so other devices stop asking', () => {
    const { gate, record, dispose } = makeAccountGate();
    gate.guard(() => {});
    gate.accept();
    expect(record).toHaveBeenCalledWith(AI_CONSENT_VERSION);
    dispose();
  });

  it('a new device trusts the account and never asks', () => {
    const { gate, setAgreed, setSettled, dispose } = makeAccountGate();
    setSettled(true);
    setAgreed(true);
    const run = vi.fn();
    gate.guard(run);
    gate.prompt();
    expect(run).toHaveBeenCalledTimes(1);
    expect(gate.open()).toBe(false);
    dispose();
  });

  it('hands an agreement made on this device up to the account', () => {
    makeGate().gate.accept();
    const { record, setAgreed, setSettled, dispose } = makeAccountGate();
    setSettled(true);
    setAgreed(false);
    expect(record).toHaveBeenCalledWith(AI_CONSENT_VERSION);
    dispose();
  });

  it('asks unprompted once, and a later tap still asks and then runs', () => {
    const { gate, setAgreed, setSettled, dispose } = makeAccountGate();
    gate.prompt();
    // Not while the account is still answering.
    expect(gate.open()).toBe(false);
    setSettled(true);
    setAgreed(false);
    gate.prompt();
    expect(gate.open()).toBe(true);
    gate.decline();
    gate.prompt();
    expect(gate.open()).toBe(false);
    // A later tap still asks, and runs the tapped action after Agree.
    const run = vi.fn();
    gate.guard(run);
    expect(gate.open()).toBe(true);
    gate.accept();
    expect(run).toHaveBeenCalledTimes(1);
    dispose();
  });
});
