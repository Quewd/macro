import { describe, expect, it } from 'vitest';
import { opensOnModelList } from './model-selection';

describe('opensOnModelList', () => {
  const free = {
    customAgent: false,
    effortOptions: 0,
    speeds: [] as string[],
    lockedModels: true,
  };

  it("opens a free plan's Gemini 4 Hydrogen on the list, where the other models are", () => {
    expect(
      opensOnModelList({ ...free, model: 'google/gemini-4-hydrogen' })
    ).toBe(true);
  });

  it('opens Auto on the list on any plan', () => {
    expect(
      opensOnModelList({ ...free, lockedModels: false, model: 'auto' })
    ).toBe(true);
  });

  it('keeps the card when there are thinking levels to set', () => {
    expect(opensOnModelList({ ...free, model: 'x', effortOptions: 3 })).toBe(
      false
    );
  });

  it("keeps the card for a custom agent's model", () => {
    expect(opensOnModelList({ ...free, model: 'x', customAgent: true })).toBe(
      false
    );
  });

  it('keeps the card on a plan with every model', () => {
    expect(opensOnModelList({ ...free, model: 'x', lockedModels: false })).toBe(
      false
    );
  });
});
