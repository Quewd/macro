import { describe, expect, it } from 'vitest';
import { titleFromBrief } from './title-from-brief';

describe('titleFromBrief (legacy create rule)', () => {
  it('drops the greeting and request words', () => {
    expect(
      titleFromBrief('Hi Sam, can you edit the launch video for Friday?')
    ).toBe('Edit the launch video for Friday');
  });
  it('prefers the sentence that asks for work', () => {
    expect(
      titleFromBrief('Thanks for last week. Cut a 30s version of the ad.')
    ).toBe('Cut a 30s version of the ad');
  });
  it('reads markdown as text', () => {
    expect(
      titleFromBrief(
        '- **Fix** the [logo](https://x.test) colour\n![img](a.png)'
      )
    ).toBe('Fix the logo colour');
  });
  it('is empty for an empty brief', () => {
    expect(titleFromBrief('')).toBe('');
    expect(titleFromBrief('  \n ')).toBe('');
  });
  it('cuts long briefs at a word, with an ellipsis', () => {
    const title = titleFromBrief(
      'Make a long video about many different things that keeps going well past the limit of a title'
    );
    expect(Array.from(title).length).toBeLessThanOrEqual(72);
    expect(title.endsWith('\u2026')).toBe(true);
    expect(title).not.toMatch(/\s\u2026$/);
  });
});
