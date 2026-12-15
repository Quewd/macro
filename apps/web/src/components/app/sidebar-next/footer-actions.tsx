import { TeleprompterButton } from '@app/features/teleprompter/components/teleprompter-button';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { Show } from 'solid-js';
import { useAppUpdate } from './app-update';
import { ProfileMenuButton } from './profile-menu';
import { UpdateButton } from './update-button';

/**
 * The panel's bottom line: the person's photo, ringed by their AI usage, and
 * name, which open the account menu, then a ready app update and, for its
 * owner only, the teleprompter at the far right.
 */
export const FooterActions = () => {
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
      <TeleprompterButton />
    </div>
  );
};
