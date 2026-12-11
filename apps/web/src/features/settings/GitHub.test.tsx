/** @vitest-environment jsdom */
import { createRoot, createSignal } from 'solid-js';
import { expect, it, vi } from 'vitest';

const seen = vi.hoisted(() => ({ enabled: [] as boolean[] }));
vi.mock('@queries/auth', () => ({
  useGithubLinkStatusQuery: (options?: { enabled?: () => boolean }) => {
    seen.enabled.push(options?.enabled?.() ?? true);
    return { isSuccess: false, data: undefined, refetch: vi.fn() };
  },
}));
vi.mock('@core/constant/servers', () => ({ SERVER_HOSTS: {} }));

import { useGithubAccountLink } from './GitHub';

// The link status answers 404 for anyone without GitHub: the Integrations
// page asked on every visit. Only a held GitHub connection has a link to read.
it('reads the GitHub link only while GitHub is connected', () => {
  createRoot((dispose) => {
    const [held] = createSignal(false);
    useGithubAccountLink(held);
    expect(seen.enabled).toEqual([false]);
    dispose();
  });
});
