import { expect, it } from 'vitest';
import {
  deleteAccountRoute,
  privacyRoute,
  supportRoute,
  termsRoute,
} from './routes';

// quewd.com's legal and help addresses are V2 pages now (v2-pages, 12-12):
// the App Store, Google Play and Google OAuth review open them signed out.
it('serves the legal and help pages at their quewd.com addresses', () => {
  expect(
    [privacyRoute, termsRoute, deleteAccountRoute, supportRoute].map(
      (route) => route.path
    )
  ).toEqual(['privacy', 'terms', 'delete-account', 'support']);
});

// The rest of quewd.com's public pages (v2-pages, 12-12); the edge sends
// /portfolio, /@<handle>, /services/... and the old auth email links here.
it('serves portfolio, creator, listing and old auth-link addresses', async () => {
  const routes = await import('./routes');
  expect(
    [
      routes.portfolioRoute,
      routes.profileRoute,
      routes.listingRoute,
      routes.authVerifyRoute,
      routes.authResetPasswordRoute,
    ].map((route) => route.path)
  ).toEqual([
    'portfolio',
    'p/:handle',
    'services/:store/:listing',
    'auth/verify',
    'auth/reset-password',
  ]);
});

// Old quewd.com review links (v2-pages, 12-12): /share/<token> and the named
// form, which carries the token last.
it('serves old review links at their quewd.com addresses', async () => {
  const routes = await import('./routes');
  expect(
    [routes.shareRoute, routes.shareNamedRoute].map((route) => route.path)
  ).toEqual(['share/:token', 'share/:token/:title/:shareId']);
});

// A client's portal (#77): the owner sends quewd.com/portal/<token>; the edge
// forwards it here like /share, and the client opens it signed out.
it('serves client portal links at their quewd.com address', async () => {
  const routes = await import('./routes');
  expect(routes.portalRoute.path).toBe('portal/:token');
});
