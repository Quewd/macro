import { describe, expect, it } from 'vitest';
import { nextSelection } from './imported-selection';

const order = ['a', 'b', 'c', 'd', 'e'];
const none = { selected: new Set<string>() };
const ids = (s: { selected: ReadonlySet<string> }) => [...s.selected].sort();

describe('nextSelection', () => {
  it('a plain click selects that row alone', () => {
    const one = nextSelection(none, 'b', order, {});
    expect(ids(one)).toEqual(['b']);
    expect(ids(nextSelection(one, 'd', order, {}))).toEqual(['d']);
  });
  it('Cmd or Ctrl adds and removes rows', () => {
    let s = nextSelection(none, 'a', order, {});
    s = nextSelection(s, 'c', order, { meta: true });
    expect(ids(s)).toEqual(['a', 'c']);
    s = nextSelection(s, 'a', order, { meta: true });
    expect(ids(s)).toEqual(['c']);
  });
  it('Shift selects the range from the anchor, either way round', () => {
    const s = nextSelection(none, 'b', order, {});
    expect(ids(nextSelection(s, 'd', order, { shift: true }))).toEqual([
      'b',
      'c',
      'd',
    ]);
    expect(ids(nextSelection(s, 'a', order, { shift: true }))).toEqual([
      'a',
      'b',
    ]);
  });
  it('Shift with no anchor selects the one row', () => {
    expect(ids(nextSelection(none, 'c', order, { shift: true }))).toEqual([
      'c',
    ]);
  });
  it('Cmd+Shift adds the range to what is selected', () => {
    let s = nextSelection(none, 'a', order, {});
    s = nextSelection(s, 'c', order, { meta: true });
    s = nextSelection(s, 'e', order, { meta: true, shift: true });
    expect(ids(s)).toEqual(['a', 'c', 'd', 'e']);
  });
});
