import { expect, it } from 'vitest';
import { chatBody, mailtoLink, sizeWords } from './imported-actions';

it('writes the chat message as note, name, then link', () => {
  expect(chatBody(' hi ', 'Clip.mp4', 'https://x/y')).toBe(
    'hi\n\nClip.mp4\nhttps://x/y'
  );
  expect(chatBody('  ', 'Clip.mp4', 'https://x/y')).toBe(
    'Clip.mp4\nhttps://x/y'
  );
});

it('puts the name and link in a mail message', () => {
  expect(mailtoLink('A & B', 'https://x/y?z=1')).toBe(
    'mailto:?subject=A%20%26%20B&body=https%3A%2F%2Fx%2Fy%3Fz%3D1'
  );
});

it('says a size in words for the information panel', () => {
  expect(sizeWords(0)).toBe('—');
  expect(sizeWords(512 * 1024)).toBe('512 KB');
  expect(sizeWords(3.4 * 1024 * 1024)).toBe('3.4 MB');
});
