import { t } from '@app/lib/i18n';
import ProjectorScreenIcon from '@icon/system/regular/projector-screen.svg';
import { Button } from '@ui';
import { Show } from 'solid-js';
import { useTeleprompterEntry } from '../primitives/use-teleprompter-entry';

/** Opens the teleprompter; only its owner sees it. */
export function TeleprompterButton() {
  const entry = useTeleprompterEntry();
  return (
    <Show when={entry.available()}>
      <Button
        variant="ghost"
        size="icon-md"
        aria-label={t('teleprompter.title')}
        tooltip={t('teleprompter.title')}
        onClick={entry.open}
        data-testid="teleprompter-button"
      >
        <ProjectorScreenIcon class="size-5" />
      </Button>
    </Show>
  );
}
