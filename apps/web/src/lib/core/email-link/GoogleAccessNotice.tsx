import { openExternalUrl } from '@core/util/url';
import type { ConsentScopes } from '@service-auth/client';
import {
  Button,
  Dialog,
  type ManagedDialogProps,
  openDialog,
  Panel,
} from '@ui';
import { type Owner, Show } from 'solid-js';

const PRIVACY_URL = 'https://quewd.com/app/privacy';

/**
 * What Quewd takes from a Google account and what it does with it, shown
 * before Google's own screen. Google requires this inside the app, right
 * before its consent request. Every line has to stay true of the code.
 */
function GoogleAccessNotice(
  props: ManagedDialogProps & {
    scopes: ConsentScopes;
    onContinue: () => void;
  }
) {
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      position="center"
      class="w-120 max-w-[calc(100vw-2rem)]"
    >
      <Panel depth={2} class="rounded-xl">
        <Panel.Header class="px-6">
          <Dialog.Title class="text-ink text-sm font-semibold">
            Before you go to Google
          </Dialog.Title>
        </Panel.Header>
        <Panel.Body class="p-6 font-sans flex flex-col gap-4 text-sm/5 text-ink-muted">
          <Dialog.Description>
            Google will ask you to give Quewd access to this account. Quewd
            copies what it reads to its servers, so it can work here:
          </Dialog.Description>
          <ul class="flex flex-col gap-2">
            <Show when={props.scopes !== 'calendar'}>
              <li>
                <span class="font-medium text-ink">Your mail and contacts</span>
                , to show, search, send and organize mail and to suggest who to
                write to.
              </li>
            </Show>
            <Show when={props.scopes !== 'gmail'}>
              <li>
                <span class="font-medium text-ink">
                  Your calendars and events
                </span>
                , to show them and to make the changes you ask for. Teammates
                see when you are busy, unless you change that in Settings.
              </li>
            </Show>
          </ul>
          <p>
            AI features, such as sorting new mail, suggesting work and drafting
            replies, send the content they need to an AI provider.
          </p>
          <p>
            Remove the account in Settings to delete Quewd's copy. More in the{' '}
            <a
              href={PRIVACY_URL}
              class="text-ink underline underline-offset-2"
              onClick={(event) => {
                event.preventDefault();
                openExternalUrl(PRIVACY_URL);
              }}
            >
              Privacy Policy
            </a>
            .
          </p>
          <div class="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => props.onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => props.onContinue()}>
              Continue to Google
            </Button>
          </div>
        </Panel.Body>
      </Panel>
    </Dialog>
  );
}

/** Shows the notice; `true` only when the person chose to go on to Google. */
export async function confirmGoogleAccess(
  owner: Owner | null,
  scopes: ConsentScopes
): Promise<boolean> {
  let confirmed = false;
  const handle = openDialog(
    GoogleAccessNotice,
    {
      scopes,
      onContinue: () => {
        confirmed = true;
        handle.close();
      },
    },
    { owner }
  );
  await handle.closed;
  return confirmed;
}
