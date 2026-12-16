import {
  FREE_DEFAULT_MODEL,
  FREE_MODELS,
} from '@core/component/AI/constant/model';
import { modelLabel } from '@core/component/AI/constant/model-label';
import { expect, it } from 'vitest';
import { PLAN_COMPARISON } from '../onboarding/core/plan-comparison';
import { planBenefits, planFeatures } from './plans';

it('names the model the free plan really gives, everywhere it is named', () => {
  const name = modelLabel(FREE_DEFAULT_MODEL);
  expect(FREE_MODELS).toHaveLength(1);
  expect(planBenefits('free', true)).toContain(`Access to ${name}`);
  expect(
    planFeatures(true).find((row) => row.label === 'AI Agent')?.values.free
  ).toBe(name);
  expect(
    PLAN_COMPARISON.find((row) => row.feature === 'AI models')?.values.free
  ).toBe(name);
});
