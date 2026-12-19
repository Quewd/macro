import { beforeEach, describe, expect, it, vi } from 'vitest';

const structuredCompletion = vi.hoisted(() => vi.fn());
vi.mock('@service-cognition/client', () => ({
  cognitionApiServiceClient: { structuredCompletion },
}));
vi.mock('@core/util/result', () => ({
  throwOnErr: async (run: () => Promise<unknown>) => run(),
}));

import { YAP_FALLBACK_MODEL, YAP_PRIMARY_MODEL, yapModelCalls } from './models';

beforeEach(() => structuredCompletion.mockReset());

describe('yapModelCalls', () => {
  it('sends the primary tier to Haiku and the fallback tier to Sonnet, tool-free', async () => {
    structuredCompletion.mockResolvedValue({
      outcome: { status: 'completed', result: { text: 'ok' } },
    });
    const params = { system: 's', prompt: 'p', maxOutputTokens: 10 };
    await yapModelCalls.generate({ ...params, model: 'primary' });
    await yapModelCalls.generate({ ...params, model: 'fallback' });
    const [primary, fallback] = structuredCompletion.mock.calls.map(
      ([request]) => request
    );
    expect(primary.model).toBe(YAP_PRIMARY_MODEL);
    expect(fallback.model).toBe(YAP_FALLBACK_MODEL);
    expect(YAP_PRIMARY_MODEL).not.toBe(YAP_FALLBACK_MODEL);
    expect(primary.additional_instructions).toBe('s');
    expect(primary.tools).toBeUndefined();
  });

  it('rejects an incomplete or empty answer so the caller falls back', async () => {
    structuredCompletion.mockResolvedValue({ outcome: { status: 'failed' } });
    await expect(
      yapModelCalls.generate({
        model: 'primary',
        system: '',
        prompt: '',
        maxOutputTokens: 1,
      })
    ).rejects.toThrow();
    structuredCompletion.mockResolvedValue({
      outcome: { status: 'completed', result: { text: '  ' } },
    });
    await expect(
      yapModelCalls.generate({
        model: 'primary',
        system: '',
        prompt: '',
        maxOutputTokens: 1,
      })
    ).rejects.toThrow();
  });
});
