import { isTouchDevice } from '@core/mobile/isTouchDevice';
import type { JSX } from 'solid-js';
import { Show } from 'solid-js';
import { useAppUpdate } from './app-update';
import { ProfileMenuButton } from './profile-menu';
import { UpdateButton } from './update-button';

/**
 * The rail's bottom-left corner (ChatGPT's): a ready app update, More (with
 * Qapture and Downloads), then the person's photo, which opens the account
 * menu with Profile, Settings, Help and Log out.
 */
export const FooterActions = (props: { more?: JSX.Element }) => {
  const update = useAppUpdate();

  return (
    <div class="flex w-full shrink-0 flex-col items-center gap-1">
      {/* Keyed by id: a new update remounts the button, so its popover opens again. */}
      <Show when={!isTouchDevice() && update()?.id} keyed>
        {(_id) => (
          <Show when={update()}>
            {(current) => <UpdateButton update={current} />}
          </Show>
        )}
      </Show>
      {props.more}
      <ProfileMenuButton />
    </div>
  );
};
