import { appRoutesManifest } from '@app/features/agent-navigation/tests/app-routes';
import { decodePanes, type Entry } from '@app/lib/split-router';
import { createAppSplitRouterMiddleware } from '@components/app/split-layout/split-router/app-middleware';
import { describe, expect, it, vi } from 'vitest';
import { LEGACY_STUDIO_PATH_NAMES, LEGACY_STUDIO_PATHS } from './core/tools';

vi.mock('@components/app/split-layout/componentRegistry', () => ({
  resolveComponent: vi.fn(() => ({ type: 'mock-component' })),
}));

const routes = appRoutesManifest();

const routeOf = (path: string) =>
  decodePanes(routes, { path, search: '', hash: '' }).panes[0]?.entry.location
    .route;

/** Where the app's own middleware sends a first visit to `path`. */
function landing(path: string) {
  const route = routeOf(path);
  if (!route) throw new Error(`${path} does not decode`);
  const to: Entry = { id: 'entry', location: { route } };
  for (const handler of createAppSplitRouterMiddleware({
    isTouchDevice: () => false,
  })) {
    const result = handler({
      routes,
      from: undefined,
      to,
      path,
      cause: 'initial',
      signal: new AbortController().signal,
      redirect: (destination) => ({ type: 'redirect', to: destination }),
      cancel: () => ({ type: 'cancel' }),
    });
    if (result instanceof Promise) throw new Error('Unexpected async');
    if (result) return result;
  }
  return undefined;
}

describe('Studio addresses in the real route table', () => {
  it('opens the hub and each tool page', () => {
    expect(routeOf('/studio')?.matches.at(-1)?.id).toBe('view-studio');
    const tool = routeOf('/studio/video')?.matches.at(-1);
    expect(tool).toEqual({ id: 'view-studio-tool', params: { tool: 'video' } });
  });

  it.each(LEGACY_STUDIO_PATH_NAMES)(
    'sends the old /%s address to its Studio tool',
    (legacy) => {
      expect(landing(`/${legacy}`)).toEqual({
        type: 'redirect',
        to: `/studio/${LEGACY_STUDIO_PATHS[legacy]}`,
      });
    }
  );

  it('leaves other one-word pages and unknown tools alone', () => {
    expect(routeOf('/orders')?.matches.at(-1)?.id).toBe('view-orders');
    expect(landing('/orders')).toBeUndefined();
    expect(routeOf('/studio/not-a-tool')?.matches.at(-1)?.id).not.toBe(
      'view-studio-tool'
    );
  });
});
