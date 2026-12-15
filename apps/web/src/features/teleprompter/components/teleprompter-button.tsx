import { t } from '@app/lib/i18n';
import { useSplitLayout } from '@components/app/split-layout/layout';
import ProjectorScreenIcon from '@icon/system/regular/projector-screen.svg';
import { Button } from '@ui';
import { Show } from 'solid-js';
import { useOrderScripts } from '../queries/scripts';

/**
 * Opens the teleprompter. Only its owner sees it: the button shows once the
 * server has answered this account, and everyone else is refused.
 */
export function TeleprompterButton() {
  const layout = useSplitLayout();
  const orders = useOrderScripts();
  return (
    <Show when={orders.scripts()}>
      <Button
        variant="ghost"
        size="icon-md"
        aria-label={t('teleprompter.title')}
        tooltip={t('teleprompter.title')}
        onClick={() =>
          layout.openWithSplit({ type: 'component', id: 'teleprompter' })
        }
        data-testid="teleprompter-button"
      >
        <ProjectorScreenIcon class="size-5" />
      </Button>
    </Show>
  );
}
