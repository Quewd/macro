import { Model } from '@core/component/AI/constant/model';
import { beforeEach, expect, it } from 'vitest';
import { Q_DEFAULT_MODEL, qModelToApply, qPoweredByModel } from './q-model';

beforeEach(() => localStorage.clear());

it('runs Q. on Claude Sonnet 5.5 by default', () => {
  expect(Q_DEFAULT_MODEL).toBe('anthropic/claude-sonnet-5-5');
});

it('moves a paid Q. thread off Gemini 4 Hydrogen to Sonnet 5.5, once', () => {
  expect(qModelToApply('s1', Model.gemini4Hydrogen, true)).toBe(Model.sonnet55);
  // Chosen again later (the person picked Gemini back): left alone.
  expect(qModelToApply('s1', Model.gemini4Hydrogen, true)).toBeUndefined();
});

it('leaves a free thread on Gemini (Sonnet is paid-only), and moves it after an upgrade', () => {
  expect(qModelToApply('s2', Model.gemini4Hydrogen, false)).toBeUndefined();
  expect(qModelToApply('s2', Model.gemini4Hydrogen, true)).toBe(Model.sonnet55);
});

it('leaves a model the person picked', () => {
  expect(qModelToApply('s3', Model.opus55, true)).toBeUndefined();
  expect(qModelToApply('s4', undefined, true)).toBeUndefined();
});

it('names no model while iQ runs on its own pick for the plan', () => {
  expect(qPoweredByModel(Model.sonnet55, true)).toBeUndefined();
  expect(qPoweredByModel(Model.gemini4Hydrogen, false)).toBeUndefined();
  expect(qPoweredByModel(undefined, true)).toBeUndefined();
  expect(qPoweredByModel('claude-sonnet-5-5', true)).toBeUndefined();
});

it('keeps a saved choice: a picked or own-provider model stays and is named "Powered by"', () => {
  // The thread opens on the model the person saved; iQ does not move it...
  expect(qModelToApply('s5', Model.opus55, true)).toBeUndefined();
  expect(qModelToApply('s5', Model.opus55, true)).toBeUndefined();
  // ...and the menu names it.
  expect(qPoweredByModel(Model.opus55, true)).toBe(Model.opus55);
  // A paid person who chose Gemini back keeps it, named too.
  expect(qPoweredByModel(Model.gemini4Hydrogen, true)).toBe(
    Model.gemini4Hydrogen
  );
  expect(qPoweredByModel('openai/gpt-5.6', false)).toBe('openai/gpt-5.6');
});
