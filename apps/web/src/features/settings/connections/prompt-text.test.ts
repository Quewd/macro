import { describe, expect, it } from 'vitest';
import { promptText } from './prompt-text';

describe('promptText', () => {
  it('joins paragraphs, headings and list items one per line', () => {
    expect(
      promptText({
        root: {
          children: [
            { type: 'heading', children: [{ type: 'text', text: 'Brief' }] },
            {
              type: 'paragraph',
              children: [
                { type: 'text', text: 'Write a ' },
                { type: 'text', text: 'launch post' },
                { type: 'linebreak' },
                { type: 'text', text: 'in two lines.' },
              ],
            },
            {
              type: 'list',
              children: [
                { type: 'listitem', children: [{ type: 'text', text: 'one' }] },
                { type: 'listitem', children: [{ type: 'text', text: 'two' }] },
              ],
            },
          ],
        },
      })
    ).toBe('Brief\nWrite a launch post\nin two lines.\none\ntwo');
  });

  it('is empty for an empty or missing document', () => {
    expect(promptText(undefined)).toBe('');
    expect(promptText({ root: { children: [] } })).toBe('');
  });
});
