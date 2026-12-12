import { useAgentSession } from '@app/features/block-agent/context/AgentSessionContext';
import { t } from '@app/lib/i18n';
import { useUserId } from '@core/context/user';
import { cn, Dialog, Panel } from '@ui';
import { createSignal, onCleanup, type ParentProps } from 'solid-js';
import { composerDraftFor, pickerOpen, setPickerOpen } from './composer-draft';
import { IQMascot } from './IQMascot';
import { IQMascotPicker } from './IQMascotPicker';
import { FORM_FRAMES, type Mascot } from './mascot';
import { createMascotChoice } from './mascot-store';
import { createIQMood } from './mood';

/** Every iQ thread mounted, oldest first; the oldest owns the panel. */
const [owners, setOwners] = createSignal<symbol[]>([]);

/** On screen, per form: the head about Atlas's size, the full body bigger. */
const FORM_HEIGHT: Record<Mascot['form'], string> = {
  head: 'h-14',
  tuck: 'h-20',
  full: 'h-40',
  float: 'h-28',
};

/**
 * iQ at the top center of its thread, floating over the conversation like
 * ChatGPT's Atlas, its name under it and `children` (its word bubble) beside. It is always alive (blinks, bobs, looks
 * around) and reacts to what the person types and what iQ says. A click (or
 * "Customize iQ" in iQ's menu) opens its panel: body, face, accessories,
 * animal and character, saved for this person.
 */
export function IQMascotTop(props: ParentProps) {
  const { messages, turn, sessionId } = useAgentSession();
  const userId = useUserId();
  const choice = createMascotChoice(() => userId() ?? undefined);
  const reply = () => {
    const last = messages().findLast((m) => m.author.kind === 'agent');
    return last?.parts
      .map((part) => (part.kind === 'text' ? part.text : ''))
      .join(' ')
      .trim();
  };
  const running = () => {
    const state = turn();
    return state === 'starting' || state === 'running' || state === 'blocked';
  };
  const face = createIQMood({
    draft: composerDraftFor(sessionId),
    reply,
    running,
    rest: () => choice.mascot().face,
  });
  const form = () => choice.mascot().form;
  // One Customize panel for the app: a kept-alive iQ thread off screen must
  // not open a second one under the first.
  const me = Symbol('iq-picker');
  setOwners((list) => [...list, me]);
  onCleanup(() => setOwners((list) => list.filter((o) => o !== me)));
  const ownsPicker = () => owners()[0] === me;

  return (
    <>
      {/* Only iQ and its word bubble take clicks; the rest of the strip lets
          them through to the title bar and the messages. */}
      <div data-iq-mascot-top class="relative flex flex-col items-center">
        <button
          type="button"
          data-iq-mascot-button
          aria-label={t('qAssistant.customize')}
          aria-haspopup="dialog"
          onClick={() => setPickerOpen(true)}
          class="pointer-events-auto flex cursor-pointer flex-col items-center rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <IQMascot
            mascot={choice.mascot()}
            face={face()}
            alive
            viewBox={FORM_FRAMES[form()]}
            class={cn('w-auto', FORM_HEIGHT[form()])}
          />
          <span
            data-iq-mascot-label
            class="-mt-1 rounded-full bg-panel/90 px-2 py-0.5 text-[13px] font-semibold leading-4 text-ink shadow-sm"
          >
            iQ
          </span>
        </button>
        {props.children}
      </div>
      <Dialog
        open={pickerOpen() && ownsPicker()}
        onOpenChange={setPickerOpen}
        aria-label={t('qAssistant.customize')}
        class="w-[min(520px,calc(100vw-16px))]"
      >
        <Panel depth={2} class="rounded-3xl text-ink">
          <IQMascotPicker
            mascot={choice.mascot()}
            onChange={choice.update}
            onClose={() => setPickerOpen(false)}
          />
        </Panel>
      </Dialog>
    </>
  );
}
