import { isTouchDevice } from '@core/mobile/isTouchDevice';
import type { JSX } from 'solid-js';
import { Show } from 'solid-js';
import { useAppUpdate } from './app-update';
import { ProfileMenuButton } from './profile-menu';
import { UpdateButton } from './update-button';

/**
 * The panel's bottom line: the person's photo and name, which
 * open the account menu, then a ready app update and their usage at the right.
 */
export const FooterActions = (props: { usage?: JSX.Element }) => {
  const update = useAppUpdate();

  return (
    <div
      class="flex w-full shrink-0 items-center gap-1 px-(--sidebar-gutter) py-2"
      data-side-panel-footer=""
    >
      <div class="min-w-0 flex-1">
        <ProfileMenuButton />
      </div>
      {/* Keyed by id: a new update remounts the button, so its popover opens again. */}
      <Show when={!isTouchDevice() && update()?.id} keyed>
        {(_id) => (
          <Show when={update()}>
            {(current) => <UpdateButton update={current} />}
          </Show>
        )}
      </Show>
      {props.usage}
    </div>
  );
};
