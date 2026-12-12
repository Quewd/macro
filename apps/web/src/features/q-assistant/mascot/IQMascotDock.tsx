import { useAgentSession } from '@app/features/block-agent/context/AgentSessionContext';
import { t } from '@app/lib/i18n';
import { useUserId } from '@core/context/user';
import XIcon from '@icon/system/regular/x.svg';
import { Button, Dialog, Panel } from '@ui';
import { composerDraftFor, pickerOpen, setPickerOpen } from './composer-draft';
import { IQMascot } from './IQMascot';
import { IQMascotPicker } from './IQMascotPicker';
import { createMascotChoice } from './mascot-store';
import { createIQMood } from './mood';

/**
 * iQ in its own thread, just above the composer: the person's character,
 * reacting to what they type and to what iQ says. Clicking it opens Eric's
 * Customize panel; each pick is saved for this person.
 */
export function IQMascotDock() {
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

  return (
    <>
      <button
        type="button"
        data-iq-mascot-dock
        aria-label={t('qAssistant.customize')}
        title={t('qAssistant.customize')}
        onClick={() => setPickerOpen(true)}
        class="flex h-20 w-16 shrink-0 cursor-pointer items-end justify-center self-start rounded-xl hover:bg-hover"
      >
        <IQMascot mascot={choice.mascot()} face={face()} class="h-20 w-16" />
      </button>
      <Dialog
        open={pickerOpen()}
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
