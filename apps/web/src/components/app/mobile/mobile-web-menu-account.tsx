import { ProfileUsageRing } from '@app/features/usage/chat-usage';
import { UserIcon } from '@core/component/UserIcon';
import CaretRightIcon from '@icon/system/regular/caret-right.svg';
import { Show } from 'solid-js';

/**
 * The menu's account row, as ChatGPT's and Claude's phone drawers end: the
 * avatar, the name over a muted email, and a caret for the account sheet it
 * opens. 44px or taller. Without a real name the email is the one line.
 */
export function MenuAccountRow(props: {
  userId?: string;
  name?: string;
  email?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-mobile-web-menu-profile=""
      data-press-surface=""
      aria-haspopup="dialog"
      class="flex min-h-11 w-full items-center gap-3 rounded-[var(--radius-control,10px)] px-3 py-1.5 text-left text-ink outline-none focus-visible:ring-2 focus-visible:ring-ink/50"
      onClick={() => props.onClick()}
    >
      <ProfileUsageRing>
        <div class="pointer-events-none size-8 shrink-0 overflow-hidden rounded-full">
          <Show
            when={props.userId}
            fallback={<div class="size-full rounded-full bg-ink/10" />}
          >
            {(id) => (
              <UserIcon
                id={id()}
                size="fill"
                suppressClick
                showTooltip={false}
              />
            )}
          </Show>
        </div>
      </ProfileUsageRing>
      <span class="flex min-w-0 flex-1 flex-col">
        <span
          data-mobile-web-menu-profile-name=""
          class="truncate text-[15px] leading-5 font-medium text-ink"
        >
          {props.name ?? props.email ?? ''}
        </span>
        <Show when={props.name && props.email}>
          <span
            data-mobile-web-menu-profile-email=""
            class="truncate text-xs leading-4 text-ink-muted"
          >
            {props.email}
          </span>
        </Show>
      </span>
      <CaretRightIcon class="size-4 shrink-0 text-ink-muted" />
    </button>
  );
}
