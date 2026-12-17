import { z } from 'zod';
import { ACTIONS } from './controls';

/** The channel between the teleprompter page and its prompter window. */
export const CHANNEL = 'quewd:teleprompter';

/** Everything the prompter window draws. */
const ScreenState = z.object({
  text: z.string(),
  fontSize: z.number(),
  speed: z.number(),
  mirrorX: z.boolean(),
  mirrorY: z.boolean(),
  readingLine: z.number(),
  margin: z.number(),
  highlight: z.boolean(),
  marker: z.boolean(),
  markerHeight: z.number(),
  /** The app theme's accent, a CSS color: the window has no theme. */
  accent: z.string(),
  playback: z.object({
    position: z.number(),
    playing: z.boolean(),
    at: z.number(),
  }),
});
export type ScreenState = z.infer<typeof ScreenState>;

const Message = z.discriminatedUnion('type', [
  z.object({ type: z.literal('state'), state: ScreenState }),
  /** The window opened and needs the state. */
  z.object({ type: z.literal('opened') }),
  z.object({ type: z.literal('closed') }),
  /** Escape was pressed on the window, which could not close itself. */
  z.object({ type: z.literal('exit') }),
  /** The page asks whether a window is open (after a reload). */
  z.object({ type: z.literal('ask') }),
  /** The page asks the window to close itself. */
  z.object({ type: z.literal('close') }),
  /** A key pressed while the window has the keyboard. */
  z.object({ type: z.literal('action'), action: z.enum(ACTIONS) }),
]);
export type SyncMessage = z.infer<typeof Message>;

export function parseSyncMessage(value: unknown): SyncMessage | undefined {
  const parsed = Message.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}
