import { useAgentSession } from '@app/features/block-agent/context/AgentSessionContext';
import { t } from '@app/lib/i18n';
import { useUserId } from '@core/context/user';
import XIcon from '@icon/system/regular/x.svg';
import { Button, cn, Dialog, Panel } from '@ui';
import { createSignal, onCleanup, type ParentProps } from 'solid-js';
import { composerDraftFor, pickerOpen, setPickerOpen } from './composer-draft';
import { IQMascot } from './IQMascot';
import { IQMascotPicker } from './IQMascotPicker';
import { FORM_FRAMES, type Mascot, nextForm } from './mascot';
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
 * around), reacts to what the person types and what iQ says, and each click
 * grows it: head, arms and legs, full body, then head again. "Customize iQ"
 * in iQ's menu opens Eric's panel; every choice is saved for this person.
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
          aria-label="iQ"
          onClick={() => choice.update({ form: nextForm(form()) })}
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
        class="w-[min(920px,calc(100vw-16px))]"
      >
        <Panel depth={2} class="rounded-xl text-ink">
          <Panel.Header class="gap-1 px-2">
            <Dialog.CloseButton as={Button} variant="ghost" size="icon-sm">
              <XIcon class="size-3.5 touch:size-6 shrink-0 pointer-events-none" />
            </Dialog.CloseButton>
            <Dialog.Title as="span" class="m-0 p-0 text-sm font-medium">
              {t('qAssistant.customize')}
            </Dialog.Title>
          </Panel.Header>
          <Panel.Body class="p-0">
            <IQMascotPicker mascot={choice.mascot()} onChange={choice.update} />
          </Panel.Body>
        </Panel>
      </Dialog>
    </>
  );
}
