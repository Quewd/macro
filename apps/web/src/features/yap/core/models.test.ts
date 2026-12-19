import { beforeEach, describe, expect, it, vi } from 'vitest';

const structuredCompletion = vi.hoisted(() => vi.fn());
vi.mock('@service-cognition/client', () => ({
  cognitionApiServiceClient: { structuredCompletion },
}));
vi.mock('@core/util/result', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@core/util/result')>()),
  throwOnErr: async (run: () => Promise<unknown>) => run(),
}));

import { ThrownResultError } from '@core/util/result';
import {
  resetDeniedYapModels,
  YAP_FALLBACK_MODEL,
  YAP_FREE_MODEL,
  YAP_PRIMARY_MODEL,
  yapModelCalls,
} from './models';

beforeEach(() => {
  structuredCompletion.mockReset();
  resetDeniedYapModels();
});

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

describe('a plan without the Haiku/Sonnet models', () => {
  const params = { system: 's', prompt: 'p', maxOutputTokens: 10 };
  const ok = { outcome: { status: 'completed', result: { text: 'ok' } } };

  it('falls to the free model on a 403 and remembers not to ask again', async () => {
    structuredCompletion.mockImplementation(async (request) => {
      if (request.model === YAP_FREE_MODEL) return ok;
      throw new ThrownResultError([
        { code: 'FORBIDDEN', message: `No access to model ${request.model}` },
      ]);
    });
    expect(await yapModelCalls.generate({ ...params, model: 'primary' })).toBe(
      'ok'
    );
    expect(structuredCompletion.mock.calls.map(([r]) => r.model)).toEqual([
      YAP_PRIMARY_MODEL,
      YAP_FREE_MODEL,
    ]);
    structuredCompletion.mockClear();
    await yapModelCalls.generate({ ...params, model: 'primary' });
    expect(structuredCompletion.mock.calls.map(([r]) => r.model)).toEqual([
      YAP_FREE_MODEL,
    ]);
  });

  it('other failures are not hidden by the free model', async () => {
    structuredCompletion.mockRejectedValue(
      new ThrownResultError([{ code: 'INTERNAL', message: 'boom' }])
    );
    await expect(
      yapModelCalls.generate({ ...params, model: 'primary' })
    ).rejects.toThrow('boom');
    expect(structuredCompletion).toHaveBeenCalledTimes(1);
  });
});
