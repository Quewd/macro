import { isTauri } from '@core/util/platform';
import { throwOnErr } from '@core/util/result';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { err, ok, type Result, ResultAsync } from 'neverthrow';
import { z } from 'zod';
import type { PromptDisplay } from '../core/displays';
import { teleprompterKeys } from './keys';

/**
 * What only the macOS desktop app can do: fill a chosen display with the
 * prompter, and read the Stream Deck Pedal. In a browser these are absent and
 * the prompter opens as a normal window.
 */

const Display: z.ZodType<PromptDisplay> = z.object({
  id: z.string(),
  name: z.string(),
  width: z.number(),
  height: z.number(),
  current: z.boolean(),
});

/**
 * - `missing`: no pedal is plugged in.
 * - `busy`: it is plugged in, but another app (Elgato's) holds it.
 * - `denied`: it is plugged in, but macOS doesn't let Quewd read it.
 */
const PedalStatus = z.enum(['missing', 'busy', 'denied', 'connected']);
export type PedalStatus = z.infer<typeof PedalStatus>;

const DesktopEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status'), status: PedalStatus }),
  /** Key 0 is the left one. */
  z.object({ type: z.literal('press'), key: z.number() }),
  /** The prompter window is gone, also when its display was unplugged. */
  z.object({ type: z.literal('screenClosed') }),
]);
export type DesktopEvent = z.infer<typeof DesktopEvent>;

const EVENT = 'quewd-teleprompter://event';

const call = <T>(
  command: string,
  args: Record<string, unknown>,
  answer: z.ZodType<T>
): ResultAsync<T, string> =>
  ResultAsync.fromPromise(
    invoke(command, args).then((value) => answer.parse(value)),
    (error) => (error instanceof Error ? error.message : String(error))
  );

/** An app from before the teleprompter, or for another system. */
const isUnknownCommand = (message: string) =>
  /\bcommand\b.*\bnot found\b/i.test(message);

const readDisplays = () =>
  throwOnErr(() =>
    call<PromptDisplay[] | null>(
      'quewd_teleprompter_displays',
      {},
      z.array(Display)
    )
      .orElse((message) =>
        isUnknownCommand(message) ? ok(null) : err(message)
      )
      .mapErr((message) => [{ code: 'UNKNOWN_ERROR' as const, message }])
  );

/**
 * The displays to choose from; `null` where only a normal window can open.
 * Any other failure says nothing about the app: it is tried again, and the
 * list that was there stays.
 */
export const displaysQueryOptions = () => ({
  queryKey: teleprompterKeys.displays.queryKey,
  queryFn: readDisplays,
  throwOnError: false,
  retry: false,
  // A prompter plugged in while the page is open shows up by itself.
  refetchInterval: (query: { state: { data?: PromptDisplay[] | null } }) =>
    query.state.data === null ? (false as const) : 3000,
  enabled: isTauri(),
});

const Nothing = z.null().optional();

const openOnDisplay = (displayId: string) =>
  call('quewd_teleprompter_open', { displayId }, Nothing);

/** Also for the prompter window itself. */
export const closeOnDisplay = () =>
  call('quewd_teleprompter_close', {}, Nothing);

/**
 * Follows the pedal and the prompter window until the returned function is
 * called, which also lets other apps have the pedal again.
 */
async function watchDesktop(
  onEvent: (event: DesktopEvent) => void
): Promise<Result<() => void, string>> {
  const listening = await ResultAsync.fromPromise(
    listen(EVENT, ({ payload }) => {
      const event = DesktopEvent.safeParse(payload);
      if (event.success) onEvent(event.data);
    }),
    String
  );
  return listening.asyncAndThen((unlisten) =>
    call('quewd_teleprompter_pedal_watch', {}, z.number())
      .map((watchId) => () => {
        unlisten();
        // Nobody waits for it: the app also lets go when the page reloads.
        call('quewd_teleprompter_pedal_release', { watchId }, Nothing).orTee(
          console.warn
        );
      })
      .orTee(unlisten)
  );
}

/** What the desktop app does for the teleprompter page. */
export interface DesktopPrompter {
  displays: () => PromptDisplay[];
  open: typeof openOnDisplay;
  close: typeof closeOnDisplay;
  watch: typeof watchDesktop;
}

export const desktopPrompter = (
  displays: () => PromptDisplay[]
): DesktopPrompter => ({
  displays,
  open: openOnDisplay,
  close: closeOnDisplay,
  watch: watchDesktop,
});
