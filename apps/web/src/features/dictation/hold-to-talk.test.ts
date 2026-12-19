import { describe, expect, it, vi } from 'vitest';
import type { DictationController, DictationPhase } from './core/types';
import {
  clearHoldToTalkTarget,
  handleHold,
  setHoldToTalkTarget,
} from './hold-to-talk';

vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: vi.fn(),
}));

function controller(initial: DictationPhase) {
  let phase = initial;
  const start = vi.fn(async () => {
    phase = 'listening';
  });
  const confirm = vi.fn(async () => {
    phase = 'idle';
  });
  return {
    c: { phase: () => phase, start, confirm } as unknown as DictationController,
    start,
    confirm,
  };
}

describe('hold to talk', () => {
  it('records while the key is held and commits when it is let go', () => {
    const { c, start, confirm } = controller('idle');
    setHoldToTalkTarget(c);
    expect(handleHold({ pressed: true })).toBe(true);
    expect(start).toHaveBeenCalledOnce();
    expect(handleHold({ pressed: false })).toBe(true);
    expect(confirm).toHaveBeenCalledOnce();
    clearHoldToTalkTarget(c);
  });

  it('does nothing with no composer, a busy composer or a bad payload', () => {
    expect(handleHold({ pressed: true })).toBe(false);
    const busy = controller('finishing');
    setHoldToTalkTarget(busy.c);
    expect(handleHold({ pressed: true })).toBe(false);
    expect(handleHold({ pressed: false })).toBe(false);
    expect(handleHold({ pressed: 'yes' })).toBe(false);
    expect(handleHold(null)).toBe(false);
    expect(busy.start).not.toHaveBeenCalled();
    clearHoldToTalkTarget(busy.c);
  });

  it('forgets a composer that went away', () => {
    const { c } = controller('idle');
    setHoldToTalkTarget(c);
    clearHoldToTalkTarget(c);
    expect(handleHold({ pressed: true })).toBe(false);
  });
});
