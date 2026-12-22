import { useAgentSession } from '@app/features/block-agent/context/AgentSessionContext';
import { t } from '@app/lib/i18n';
import { useUserId } from '@core/context/user';
import { Dialog, Panel } from '@ui';
import { createSignal, onCleanup, type ParentProps } from 'solid-js';
import {
  composerListeningFor,
  iqSpeaking,
  pickerOpen,
  setPickerOpen,
} from './composer-activity';
import { IQCharacter } from './IQCharacter';
import { IQPicker } from './IQPicker';
import { iqActivity } from './look';
import { createIQLookChoice } from './look-store';

/** Every iQ thread mounted, oldest first; the oldest owns the panel. */
const [owners, setOwners] = createSignal<symbol[]>([]);

/**
 * iQ at the top center of its thread, floating over the conversation, its
 * name under it and `children` (its word bubble) beside. It listens while the
 * mic is open, types while a reply is being written, talks while a reply is
 * spoken. A click (or "Customize iQ" in iQ's menu) opens its panel: pick a
 * character, then a style, saved for this person.
 */
export function IQTop(props: ParentProps) {
  const { turn, sessionId } = useAgentSession();
  const userId = useUserId();
  const choice = createIQLookChoice(() => userId() ?? undefined);
  const listening = composerListeningFor(sessionId);
  const writing = () => {
    const state = turn();
    return state === 'starting' || state === 'running';
  };
  const activity = () =>
    iqActivity({
      listening: listening(),
      speaking: iqSpeaking(),
      writing: writing(),
    });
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
      <div data-iq-top class="relative flex flex-col items-center">
        <button
          type="button"
          data-iq-button
          data-iq-state={activity()}
          aria-label={t('qAssistant.customize')}
          aria-haspopup="dialog"
          onClick={() => setPickerOpen(true)}
          class="pointer-events-auto flex cursor-pointer flex-col items-center rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <IQCharacter
            kind={choice.look().style}
            state={activity()}
            class="size-22 touch:size-21"
          />
          <span
            data-iq-label
            class="-mt-4 rounded-full bg-ink/20 px-4 py-1 text-[17px] font-semibold leading-6 text-ink touch:-mt-[15px] touch:flex touch:h-[37px] touch:min-w-[68px] touch:items-center touch:justify-center touch:py-0 shadow-[0_1px_3px_rgb(0_0_0/0.35)] ring-1 ring-ink/10 ring-inset backdrop-blur-md"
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
        class="w-[min(440px,calc(100vw-16px))]"
      >
        <Panel depth={2} class="rounded-3xl text-ink">
          <IQPicker
            look={choice.look()}
            onChange={choice.update}
            onClose={() => setPickerOpen(false)}
          />
        </Panel>
      </Dialog>
    </>
  );
}
