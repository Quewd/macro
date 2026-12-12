import { SUPPORT_EMAIL } from '../site';
import pages from './legal-pages.json';

/**
 * quewd.com's legal and help pages, word for word as they were live
 * (quewd.com release c722533, apps/saas/modules/legal). The App Store,
 * Google Play and Google OAuth review read these addresses. One change:
 * /delete-account's steps describe V2's own Settings flow.
 */
export type LegalSlug = 'privacy' | 'terms' | 'delete-account' | 'support';

export const LEGAL_SLUGS: readonly LegalSlug[] = [
  'privacy',
  'terms',
  'delete-account',
  'support',
];

export interface LegalPage {
  title: string;
  /** Markdown: paragraphs, `## ` headings and `- ` lists with **bold**. */
  body: string;
  description?: string;
}

/** A page, with the support inbox filled in where the text names it. */
export function legalPage(slug: string): LegalPage | null {
  const page = (pages as Record<string, LegalPage>)[slug];
  if (!page) return null;
  return {
    ...page,
    body: page.body.replaceAll('{{supportEmail}}', SUPPORT_EMAIL),
  };
}
