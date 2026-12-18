import { fireEvent, render, screen } from '@solidjs/testing-library';
import { createRoot } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_PROVIDERS } from '../core/ai-consent';
import { createAiConsentGate } from '../primitives/create-ai-consent-gate';
import { AiConsentDialog } from './ai-consent-dialog';

describe('AiConsentDialog', () => {
  beforeEach(() => localStorage.clear());

  it('names every provider and runs the held action on Agree', async () => {
    const gate = createRoot(() => createAiConsentGate(() => 'user-1'));
    const run = vi.fn();
    render(() => <AiConsentDialog gate={gate} />);
    gate.guard(run);
    expect(await screen.findByText('Before you use AI in Quewd')).toBeTruthy();
    const text = document.body.textContent ?? '';
    for (const provider of AI_PROVIDERS) expect(text).toContain(provider);
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Agree and continue'));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('drops the held action on Not now', async () => {
    const gate = createRoot(() => createAiConsentGate(() => 'user-1'));
    const run = vi.fn();
    const cancel = vi.fn();
    render(() => <AiConsentDialog gate={gate} />);
    gate.guard(run, cancel);
    fireEvent.click(await screen.findByText('Not now'));
    expect(run).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
