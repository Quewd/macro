import { inboxIconProps } from '@core/component/inboxIcon';
import { UserIcon } from '@core/component/UserIcon';

/**
 * A linked inbox's avatar: the Quewd user's picture for its address, else the
 * inbox's own account photo, else initials. `photoUrl` is the link's
 * `photo_url`, required because the address often has no Quewd picture.
 */
export function InboxAvatar(props: {
  address: string;
  photoUrl: string | null | undefined;
  class?: string;
}) {
  return (
    <UserIcon
      {...inboxIconProps(props.address)}
      photoUrl={props.photoUrl ?? undefined}
      size="sm"
      class={props.class}
      suppressClick
      showTooltip={false}
    />
  );
}
