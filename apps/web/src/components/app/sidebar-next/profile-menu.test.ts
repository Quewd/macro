import { describe, expect, it } from 'vitest';
import source from './profile-menu.tsx?raw';

describe('profile menu', () => {
  it('links to no Macro page', () => {
    expect(source).not.toMatch(/macro\.com/i);
    expect(source).not.toContain("t('nav.helpCall')");
  });

  it('has no separate Profile row: the header opens Billing', () => {
    expect(source).not.toMatch(
      /<Dropdown\.Item[^>]*onSelect=\{actions\.profile\}/
    );
    expect(source).toMatch(
      /onSelect=\{actions\.billing\}\s+data-profile-header/
    );
  });
});
