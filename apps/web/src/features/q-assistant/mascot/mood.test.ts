import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FACE_NAMES, faceIndex } from './mascot';
import { createIQMood, moodFace, REACTION_MS, TYPING_MS } from './mood';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const name = (index: number) => FACE_NAMES[index];

it('rests on the chosen face, thinks while iQ works, watches you type', () => {
  const rest = faceIndex('Cool');
  expect(name(moodFace({ rest, running: false, now: 0 }))).toBe('Cool');
  expect(name(moodFace({ rest, running: true, now: 0 }))).toBe('Thinking');
  expect(
    name(moodFace({ rest, running: false, typingUntil: 10, now: 5 }))
  ).toBe('Side-eye');
  expect(
    name(moodFace({ rest, running: false, typingUntil: 10, now: 11 }))
  ).toBe('Cool');
  // A reaction outranks everything while it lasts.
  expect(
    name(
      moodFace({
        rest,
        running: true,
        typingUntil: 10,
        reaction: { face: faceIndex('LOL'), until: 10 },
        now: 5,
      })
    )
  ).toBe('LOL');
});

it('reacts to what you type and to what iQ says, then settles back', () => {
  const [draft, setDraft] = createSignal('');
  const [reply, setReply] = createSignal<string | undefined>();
  const [running, setRunning] = createSignal(false);
  const { face, dispose } = createRoot((dispose) => ({
    dispose,
    face: createIQMood({
      draft,
      reply,
      running,
      rest: () => faceIndex('Smirk'),
    }),
  }));
  expect(name(face())).toBe('Smirk');

  setDraft('h');
  expect(name(face())).toBe('Side-eye');
  vi.advanceTimersByTime(TYPING_MS + 1);
  expect(name(face())).toBe('Smirk');

  setDraft('haha this is great');
  expect(name(face())).toBe('LOL');
  vi.advanceTimersByTime(REACTION_MS + 1);
  expect(name(face())).toBe('Smirk');

  setRunning(true);
  expect(name(face())).toBe('Thinking');
  setReply('Sorry, the upload failed.');
  setRunning(false);
  expect(name(face())).toBe('Shook');
  vi.advanceTimersByTime(REACTION_MS + 1);
  expect(name(face())).toBe('Smirk');
  dispose();
});

it('does not react to the reply that was already there on open', () => {
  const { face, dispose } = createRoot((dispose) => ({
    dispose,
    face: createIQMood({
      draft: () => '',
      reply: () => 'Done, delivered.',
      running: () => false,
      rest: () => 0,
    }),
  }));
  expect(name(face())).toBe('Smirk');
  dispose();
});
