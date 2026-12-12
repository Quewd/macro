import {
  type Accessor,
  createEffect,
  createSignal,
  on,
  onCleanup,
} from 'solid-js';
import { faceIndex, reactTo } from './mascot';

/** How long a reaction holds before iQ settles back. */
export const REACTION_MS = 3500;
/** How long after the last keystroke iQ keeps watching you type. */
export const TYPING_MS = 1500;

const THINKING = faceIndex('Thinking');
const WATCHING = faceIndex('Side-eye');

export type MoodState = {
  /** The face the person picked: iQ at rest. */
  rest: number;
  running: boolean;
  typingUntil?: number;
  reaction?: { face: number; until: number };
  now: number;
};

/** The face iQ wears now: a reaction, then working, then watching, then rest. */
export function moodFace(state: MoodState): number {
  if (state.reaction && state.now < state.reaction.until)
    return state.reaction.face;
  if (state.running) return THINKING;
  if (state.typingUntil !== undefined && state.now < state.typingUntil)
    return WATCHING;
  return state.rest;
}

/**
 * iQ's live face in its thread: it reacts to what the person types (`draft`)
 * and to what iQ says (`reply`, its newest reply's text), thinks while a turn
 * runs, and settles back on the face the person picked.
 */
export function createIQMood(props: {
  draft: Accessor<string>;
  reply: Accessor<string | undefined>;
  running: Accessor<boolean>;
  rest: Accessor<number>;
}): Accessor<number> {
  const [now, setNow] = createSignal(Date.now());
  const [typingUntil, setTypingUntil] = createSignal<number>();
  const [reaction, setReaction] = createSignal<{
    face: number;
    until: number;
  }>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const wakeAt = (at: number) => {
    const timer = setTimeout(
      () => {
        timers.delete(timer);
        setNow(Date.now());
      },
      at - Date.now() + 1
    );
    timers.add(timer);
  };
  onCleanup(() => {
    for (const timer of timers) clearTimeout(timer);
  });

  const react = (text: string, who: 'iq' | 'you') => {
    const face = reactTo(text, who);
    const at = Date.now();
    setNow(at);
    if (face === undefined) return false;
    setReaction({ face, until: at + REACTION_MS });
    wakeAt(at + REACTION_MS);
    return true;
  };

  createEffect(
    on(
      props.draft,
      (draft) => {
        if (!draft.trim()) return;
        const at = Date.now();
        setTypingUntil(at + TYPING_MS);
        wakeAt(at + TYPING_MS);
        react(draft, 'you');
      },
      { defer: true }
    )
  );

  // iQ reacts to its own words once a reply has them; the reply already on
  // screen when the thread opens is not news.
  createEffect(
    on(
      props.reply,
      (reply, previous) => {
        if (reply && reply !== previous) react(reply, 'iq');
      },
      { defer: true }
    )
  );

  return () =>
    moodFace({
      rest: props.rest(),
      running: props.running(),
      typingUntil: typingUntil(),
      reaction: reaction(),
      now: now(),
    });
}
