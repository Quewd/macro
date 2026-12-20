import { describe, expect, it } from 'vitest';
import {
  addressBarDestination,
  parseAddressInput,
  safeWebUrl,
} from './address';

describe('parseAddressInput', () => {
  it.each([
    ['example.com', 'https://example.com/'],
    [
      'news.ycombinator.com/item?id=1',
      'https://news.ycombinator.com/item?id=1',
    ],
    ['https://quewd.com/app', 'https://quewd.com/app'],
    ['http://example.org', 'http://example.org/'],
    ['localhost:3000', 'http://localhost:3000/'],
    ['127.0.0.1:8080/x', 'http://127.0.0.1:8080/x'],
    [
      '  the-internet.herokuapp.com/login  ',
      'https://the-internet.herokuapp.com/login',
    ],
  ])('reads %s as the address %s', (text, url) => {
    expect(parseAddressInput(text)).toEqual({ kind: 'url', url });
  });

  it.each([
    'quarterly plan',
    'invoice',
    'what is example.com',
    'README.md notes',
  ])('reads %s as a search', (text) => {
    expect(parseAddressInput(text).kind).toBe('search');
  });

  it.each([
    'javascript:alert(1)',
    'file:///etc/passwd',
    'tauri://localhost/app',
    'quewd://app/settings',
    'macro://app/settings',
    'data:text/html,<script>1</script>',
  ])('never treats %s as an address', (text) => {
    expect(parseAddressInput(text).kind).not.toBe('url');
    expect(safeWebUrl(text)).toBeUndefined();
  });

  it('reads blank text as nothing', () => {
    expect(parseAddressInput('   ')).toEqual({ kind: 'empty' });
    expect(addressBarDestination('')).toBeUndefined();
  });

  it('sends a non-address from the address bar to a web search', () => {
    expect(addressBarDestination('best tacos')).toBe(
      'https://duckduckgo.com/?q=best%20tacos'
    );
    expect(addressBarDestination('javascript:alert(1)')).toMatch(
      /^https:\/\/duckduckgo\.com\/\?q=/
    );
  });
});
