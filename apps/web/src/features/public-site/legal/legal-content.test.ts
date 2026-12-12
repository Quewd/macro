import { describe, expect, it } from 'vitest';
import { SUPPORT_EMAIL } from '../site';
import { legalBlocks, legalInline } from './legal-blocks';
import { LEGAL_SLUGS, legalPage } from './legal-content';

describe('legal pages', () => {
  it('has every page the stores and Google OAuth review read', () => {
    for (const slug of LEGAL_SLUGS) {
      const page = legalPage(slug);
      expect(page?.title, slug).toMatch(/QUEWD/);
      expect(page?.body.length, slug).toBeGreaterThan(1000);
    }
    expect(legalPage('nope')).toBeNull();
  });

  it('names the real support inbox, never a leftover placeholder', () => {
    for (const slug of LEGAL_SLUGS) {
      const body = legalPage(slug)?.body ?? '';
      expect(body, slug).not.toContain('{{');
      expect(body, slug).toContain(`(mailto:${SUPPORT_EMAIL})`);
    }
  });

  it('keeps the live text (headings and dates as on quewd.com)', () => {
    expect(legalPage('terms')?.body).toMatch(
      /^Last updated: November 17, 2026/
    );
    const headings = (slug: string) =>
      legalBlocks(legalPage(slug)?.body ?? '')
        .filter((block) => block.kind === 'heading')
        .map((block) => (block.kind === 'heading' ? block.text : ''));
    expect(headings('terms')).toEqual([
      'Your account',
      'Accounts, files, and sharing',
      'Marketplace orders and custom offers',
      'Payments, cancellations, and refunds',
      'Creative tools and integrations',
      'Acceptable use',
      'Availability and ending use',
      'Governing law',
      'Updates and contact',
    ]);
    expect(headings('delete-account')).toEqual([
      'How to delete your account',
      'Before you can delete',
      'What is deleted',
      'What is kept',
      'Questions',
    ]);
  });

  it("describes V2's own delete flow, which is what a reviewer will find", () => {
    const body = legalPage('delete-account')?.body ?? '';
    expect(body).toContain('Open Settings, then Account, then Delete account.');
    expect(body).toContain('press and hold the button for 5 seconds');
    expect(body).not.toContain('Type DELETE');
  });

  it('links only to pages V2 serves, mail, or https', () => {
    const served = new Set(LEGAL_SLUGS.map((slug) => `/${slug}`));
    for (const slug of LEGAL_SLUGS) {
      for (const block of legalBlocks(legalPage(slug)?.body ?? '')) {
        const texts = block.kind === 'list' ? block.items : [block.text];
        for (const piece of texts.flatMap(legalInline)) {
          if (piece.kind !== 'link') continue;
          if (piece.internal)
            expect(served.has(piece.href), piece.href).toBe(true);
          else expect(piece.href).toMatch(/^(mailto:|https:\/\/)/);
        }
      }
    }
  });
});

describe('legalBlocks', () => {
  it('splits headings, lists and paragraphs', () => {
    expect(legalBlocks('Intro\nline two\n\n## Title\n\n- a\n- b')).toEqual([
      { kind: 'paragraph', text: 'Intro line two' },
      { kind: 'heading', text: 'Title' },
      { kind: 'list', items: ['a', 'b'] },
    ]);
  });

  it('splits links and bold, and marks same-site links internal', () => {
    expect(
      legalInline(
        '**Open:** see [Privacy](/privacy) or [mail](mailto:a@example.com).'
      )
    ).toEqual([
      { kind: 'text', text: 'Open:', bold: true },
      { kind: 'text', text: ' see ', bold: false },
      { kind: 'link', text: 'Privacy', href: '/privacy', internal: true },
      { kind: 'text', text: ' or ', bold: false },
      {
        kind: 'link',
        text: 'mail',
        href: 'mailto:a@example.com',
        internal: false,
      },
      { kind: 'text', text: '.', bold: false },
    ]);
  });

  it('never makes a link of an unsafe address', () => {
    expect(legalInline('[x](javascript:alert(1))')).toEqual([
      { kind: 'text', text: '[x](javascript:alert(1))', bold: false },
    ]);
  });
});
