import { Permissions } from '@core/component/SharePermissions';
import { useIsAdminOfTeammate } from '@queries/team/teams';
import type { Accessor } from 'solid-js';

/**
 * Whether the viewer may rename or delete a call: its Owner (the creator),
 * or an owner or admin of the team the creator belongs to. Channel members
 * only view and comment, so the server refuses them and the menu hides both.
 */
export function createCanManageCall(args: {
  permissions: Accessor<Permissions | undefined>;
  createdBy: Accessor<string | undefined>;
}): Accessor<boolean> {
  const isAdminOfTeammate = useIsAdminOfTeammate();
  return () => {
    if (args.permissions() === Permissions.OWNER) return true;
    const createdBy = args.createdBy();
    return !!createdBy && isAdminOfTeammate(createdBy);
  };
}
