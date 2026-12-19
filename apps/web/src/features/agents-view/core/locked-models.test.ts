import { Model, PAID_MODELS } from '@core/component/AI/constant/model';
import { describe, expect, it } from 'vitest';
import { withLockedModels } from './locked-models';

const free = [{ id: Model.gemini4Hydrogen, label: 'Gemini 4 Hydrogen' }];

describe('withLockedModels', () => {
  it('lists the models a free plan lacks as locked rows, after the open ones', () => {
    const out = withLockedModels(free, false);
    expect(out[0]).toEqual(free[0]);
    const locked = out.filter((option) => option.locked);
    expect(locked.map((option) => option.id)).toEqual(
      PAID_MODELS.filter((id) => id !== Model.gemini4Hydrogen)
    );
    expect(locked.map((option) => option.id)).toContain(Model.grok47);
    expect(locked[0].label).toBe('Sonnet 5.5');
    expect(
      out.find((o) => o.id === Model.gemini4Hydrogen)?.locked
    ).toBeUndefined();
  });

  it('adds nothing on a paid plan, or when the server already lists the model', () => {
    expect(withLockedModels(free, true)).toEqual(free);
    const all = Object.values(Model).map((id) => ({ id, label: id }));
    expect(withLockedModels(all, false)).toEqual(all);
  });

  it('adds nothing for a free-plan account the server gave paid models (listed by the operator)', () => {
    const listed = [
      { id: Model.sonnet55, label: 'Sonnet 5.5' },
      { id: Model.gemini4Hydrogen, label: 'Gemini 4 Hydrogen' },
    ];
    expect(withLockedModels(listed, false)).toEqual(listed);
  });

  it('adds nothing while the catalog is empty (still loading or unsupported)', () => {
    expect(withLockedModels([], false)).toEqual([]);
  });
});
