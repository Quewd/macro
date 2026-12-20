import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { Button, cn } from '@ui';
import { YapIcon } from '@ui/icons';

/**
 * The round audio-wave button an empty composer shows in Send's place, as in
 * Codex: tap, talk, and the Yap of what you said lands in the box. Typing
 * swaps it back for Send (`composerSendSlot`).
 */
export function YapButton(props: {
  startYap: () => Promise<void>;
  disabled?: boolean;
  class?: string;
}) {
  return (
    <Button
      variant="primary"
      finish="flat"
      size="icon-md"
      data-yap-voice=""
      aria-label={t('dictation.yapVoice')}
      tooltip={t('dictation.yapVoiceHint')}
      disabled={props.disabled}
      class={cn(
        'quewd-send-blue border-0 rounded-full',
        'transition-transform ease-in-out duration-150 active:not-disabled:scale-95',
        'data-disabled:opacity-80 data-disabled:text-on-accent!',
        props.class
      )}
      // Keep the editor focused so the draft and caret stay put.
      onMouseDown={(event: MouseEvent) => {
        if (event.button === 0) event.preventDefault();
      }}
      onClick={() => fireAndForget(props.startYap(), 'dictation')}
    >
      <YapIcon class="size-5 shrink-0 touch:size-6 pointer-events-none" />
    </Button>
  );
}
