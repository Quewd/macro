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
            class="size-16 touch:size-22"
          />
          <span
            data-iq-label
            class="-mt-1 rounded-full bg-panel/90 px-2 py-0.5 text-[13px] font-semibold leading-4 text-ink shadow-sm touch:-mt-4 touch:bg-ink/15 touch:backdrop-blur-md touch:px-4 touch:py-1 touch:text-[17px] touch:leading-6"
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
