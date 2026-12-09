import { t } from '@app/lib/i18n';
import { Button } from '@ui';
import { Show } from 'solid-js';

/** Continue a terminal session as a Quewd chat, once it has stopped. */
export function ContinueHereButton(props: {
  working: boolean;
  pending: boolean;
  failed: boolean;
  onContinue: () => void;
}) {
  return (
    <div class="flex items-center gap-2">
      <Show when={props.failed}>
        <span class="text-xs text-failure">
          {t('agentWork.continueHereFailed')}
        </span>
      </Show>
      <Button
        variant="primary"
        size="sm"
        disabled={props.working || props.pending}
        onClick={() => props.onContinue()}
        data-continue-here
      >
        {props.working
          ? t('agentWork.continueHereWorking')
          : t('agentWork.continueHere')}
      </Button>
    </div>
  );
}
