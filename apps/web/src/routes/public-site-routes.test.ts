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
