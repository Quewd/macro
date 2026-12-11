import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STEP_HANDOFF_LIMIT_MS,
  transitionOnboardingStep,
} from './step-transition';

type FakeAnimation = {
  onfinish: (() => void) | null;
  oncancel: (() => void) | null;
  cancel: () => void;
};

function stalledElement() {
  const animations: FakeAnimation[] = [];
  const element = document.createElement('div');
  element.animate = (() => {
    const animation: FakeAnimation = {
      onfinish: null,
      oncancel: null,
      cancel: vi.fn(),
    };
    animations.push(animation);
    return animation;
  }) as unknown as HTMLElement['animate'];
  return { element, animations };
}

describe('a step handoff', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('swaps the step even when the fade never reports finishing', () => {
    // A paused or throttled timeline left the page inert and Continue dead.
    const { element } = stalledElement();
    const commit = vi.fn();
    transitionOnboardingStep(element, commit);
    expect(element.inert).toBe(true);
    vi.advanceTimersByTime(STEP_HANDOFF_LIMIT_MS);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(element.inert).toBe(false);
  });

  it('swaps the step when something else cancels the fade', () => {
    const { element, animations } = stalledElement();
    const commit = vi.fn();
    transitionOnboardingStep(element, commit);
    animations[0]?.oncancel?.();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(element.inert).toBe(false);
  });

  it('commits once when the fade finishes on time', () => {
    const { element, animations } = stalledElement();
    const commit = vi.fn();
    transitionOnboardingStep(element, commit);
    animations[0]?.onfinish?.();
    vi.advanceTimersByTime(STEP_HANDOFF_LIMIT_MS);
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
