import { afterEach, describe, expect, it, vi } from 'vitest';

async function actionIds() {
  vi.resetModules();
  const { ACTIONS } = await import('./actions');
  return ACTIONS.map((action) => action.id);
}

// The first import of the actions module loads the whole editor.
describe('GIF action', { timeout: 30_000 }, () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is hidden from / and + when the build has no Klipy key', async () => {
    vi.stubEnv('VITE_KLIPY_API_KEY', '');
    const ids = await actionIds();
    expect(ids).not.toContain('gif');
    expect(ids).toContain('image');
  });

  it('is offered when the build has a key', async () => {
    vi.stubEnv('VITE_KLIPY_API_KEY', 'k-test');
    expect(await actionIds()).toContain('gif');
  });
});
