import User from '@icon/system/regular/user.svg';
import Users from '@icon/system/regular/users.svg';
import { Badge } from '@ui';
import { Show } from 'solid-js';
import { useScheduling } from '../context/scheduling-context';
import { showsOwnerPicker } from '../core/scheduling-scopes';
import type { SchedulingScope } from '../core/types';

/**
 * Whose calendar a page shows. Drawn only when the person has more than one
 * to choose from; with just their own it would name the obvious.
 */
export function OwnerBadge(props: { scope: SchedulingScope }) {
  const scheduling = useScheduling();
  return (
    <Show when={showsOwnerPicker(scheduling.scopes(), props.scope.id)}>
      <Badge
        variant="outline"
        size="sm"
        class="max-w-full font-normal"
        title={props.scope.teamId ? `Shared · ${props.scope.name}` : 'Personal'}
      >
        <Show
          when={props.scope.teamId}
          fallback={<User class="size-3 shrink-0" />}
        >
          <Users class="size-3 shrink-0" />
        </Show>
        <span class="truncate">
          {props.scope.teamId ? `Shared · ${props.scope.name}` : 'Personal'}
        </span>
      </Badge>
    </Show>
  );
}
