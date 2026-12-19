import { expect, it } from 'vitest';
import { withoutRetiredAccent } from './retired-accents';

it('turns a theme saved with the retired gold or violet accent blue', () => {
  expect(withoutRetiredAccent({ accent: '#f4c65c', ink: '#fff' })).toEqual({
    accent: '#089DEF',
    ink: '#fff',
  });
  expect(withoutRetiredAccent({ accent: '#B8A1ED' }).accent).toBe('#089DEF');
});

it('leaves every other accent alone', () => {
  const tokens = { accent: '#f77d67' };
  expect(withoutRetiredAccent(tokens)).toBe(tokens);
  expect(withoutRetiredAccent({ ink: '#fff' })).toEqual({ ink: '#fff' });
});
