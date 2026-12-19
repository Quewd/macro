import { useAddInboxFlow } from '@core/email-link';
import { fireAndForget } from '@core/util/fireAndForget';
import Caution from '@icon/system/regular/warning.svg';
import { useGmailAvailable } from '@queries/auth/outlook-link';
import { Button } from '@ui';
import { Show } from 'solid-js';

export function EmailPermissionsBanner() {
  const startAddInbox = useAddInboxFlow();
  const gmailOffered = useGmailAvailable();

  return (
    <div class="w-full bg-alert-bg border-y border-alert/20 text-alert-ink p-2">
      <div class="flex items-center gap-4">
        <Caution class="size-8 shrink-0" />
        <div class="flex flex-wrap flex-1 min-w-0 gap-2">
          <div class="text-sm shrink-0">No email account connected.</div>
          <span class="grow" />
          <Show when={gmailOffered()}>
            <Button
              variant="primary"
              size="sm"
              class="px-4"
              onClick={() => fireAndForget(startAddInbox(), 'add-inbox')}
            >
              Connect Gmail
            </Button>
          </Show>
        </div>
      </div>
    </div>
  );
}
