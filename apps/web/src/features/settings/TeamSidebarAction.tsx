import { ViewSidebar } from '@app/components/view-shell';
import { agentCreatorContent } from '@app/features/agent-creator/agent-creator-content';
import { t } from '@app/lib/i18n';
import { useSplitLayout } from '@components/app/split-layout/layout';
import type { SettingsTab } from '@core/constant/SettingsState';
import {
  isTeamSettingsGroup,
  type SettingsTabGroup,
  type SettingsTabItem,
} from '@core/constant/settingsTabsConfig';
import { useUserId } from '@core/context/user';
import RobotIcon from '@icon/system/regular/robot.svg';
import UserPlusIcon from '@icon/system/regular/user-plus.svg';
import UsersThreeIcon from '@icon/system/regular/users-three.svg';
import { useTeamQuery, useUserTeamsQuery } from '@queries/team/teams';
import { pressHandlers } from '@ui';
import {
  type Component,
  type ComponentProps,
  createSignal,
  createUniqueId,
  type JSX,
  Show,
} from 'solid-js';
import { useCanInviteAgents } from './primitives/can-invite-agents';
import { CreateTeamDialog, InviteToTeamDialog } from './Team';
import { canInviteToTeam, isTeamAdminOrOwner } from './teamMemberPermissions';

/**
 * The settings sidebar's top action: invite people (and agents) to your team.
 * Without a team there is nothing above the groups; "Create a team" is the
 * last row of the Team group instead (see {@link CREATE_TEAM_NAV_ITEM}).
 */
export function TeamSidebarAction() {
  const userTeamsQuery = useUserTeamsQuery();
  const team = () =>
    userTeamsQuery.isSuccess ? userTeamsQuery.data[0] : undefined;

  return (
    <Show when={team()} keyed>
      {(loaded) => <InviteToTeamAction teamId={loaded.id} />}
    </Show>
  );
}

/**
 * Stands in for a settings tab on the "Create a team" row: selecting it opens
 * the create-team dialog instead of a page. Never routed or stored.
 */
export const CREATE_TEAM_NAV_TAB = '__create-team__' as SettingsTab;

/** The Team group's last row when the viewer has no team yet. */
export const CREATE_TEAM_NAV_ITEM: SettingsTabItem = {
  tab: CREATE_TEAM_NAV_TAB,
  icon: UsersThreeIcon,
  keywords: [],
  get label() {
    return t('settingsNav.createTeam');
  },
  englishLabel: 'Create a team',
};

/**
 * Appends "Create a team" to the end of the Team group once the teams have
 * loaded and the viewer has none.
 */
export function withCreateTeamItem(
  groups: SettingsTabGroup[],
  hasNoTeam: boolean
): SettingsTabGroup[] {
  if (!hasNoTeam) return groups;
  return groups.map((group) =>
    isTeamSettingsGroup(group)
      ? {
          id: group.id,
          get label() {
            return group.label;
          },
          items: [...group.items, CREATE_TEAM_NAV_ITEM],
        }
      : group
  );
}

/** Whether the teams have loaded and the viewer belongs to none. */
export function useHasNoTeam() {
  const userTeamsQuery = useUserTeamsQuery();
  return () => userTeamsQuery.isSuccess && userTeamsQuery.data.length === 0;
}

/** The create-team dialog the "Create a team" row opens. */
export function CreateTeamNavDialog(props: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Show when={props.open}>
      <CreateTeamDialog open onClose={props.onClose} />
    </Show>
  );
}

function InviteToTeamAction(props: { teamId: string }) {
  const userId = useUserId();
  const teamQuery = useTeamQuery(() => props.teamId);
  const [open, setOpen] = createSignal(false);
  const layout = useSplitLayout();
  const role = () => {
    const team = teamQuery.isSuccess ? teamQuery.data : undefined;
    return team?.members.find((member) => member.user_id === userId())?.role;
  };
  const canInvite = () => {
    const team = teamQuery.isSuccess ? teamQuery.data : undefined;
    if (!team) return false;
    return canInviteToTeam(role(), team.team.allow_non_admin_invites);
  };
  const canInviteAgents = useCanInviteAgents(() => isTeamAdminOrOwner(role()));

  return (
    <Show when={canInvite()}>
      <ActionItem
        icon={UserPlusIcon}
        label={t('settingsNav.inviteTeam')}
        gradient
        onPress={() => setOpen(true)}
      />
      <Show when={canInviteAgents()}>
        <ActionItem
          icon={RobotIcon}
          label={t('settingsNav.inviteAgents')}
          gradient
          onPress={() => layout.replaceOrInsertSplit(agentCreatorContent())}
        />
      </Show>
      <InviteToTeamDialog
        teamId={props.teamId}
        canManageLink={isTeamAdminOrOwner(role())}
        open={open()}
        onClose={() => setOpen(false)}
      />
    </Show>
  );
}

type SvgIcon = Component<ComponentProps<'svg'>>;

export function ActionItem(props: {
  icon: SvgIcon;
  label: string;
  /** Paint the icon and label in a soft gradient to draw the eye. */
  gradient?: boolean;
  onPress: () => void;
}) {
  const gradientId = createUniqueId();
  return (
    <ViewSidebar.Item {...pressHandlers(() => props.onPress())}>
      <ViewSidebar.Icon>
        <Show when={props.gradient} fallback={<props.icon class="size-4" />}>
          {/* Inline size: ViewSidebar.Icon sizes every child svg. */}
          <svg
            aria-hidden="true"
            style={{ position: 'absolute', width: '0', height: '0' }}
          >
            <defs>
              {/* Icons use a 24×24 viewBox; userSpaceOnUse keeps one sweep
                  across every path instead of one per path. Stops go in
                  style because presentation attributes can't resolve var(). */}
              <linearGradient
                id={gradientId}
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="0"
                x2="24"
                y2="0"
              >
                <stop offset="0" style={{ 'stop-color': GRADIENT_STOPS[0] }} />
                <stop offset="1" style={{ 'stop-color': GRADIENT_STOPS[1] }} />
              </linearGradient>
            </defs>
          </svg>
          <props.icon
            class="size-4"
            style={{ stroke: `url(#${gradientId})` }}
          />
        </Show>
      </ViewSidebar.Icon>
      <span
        class="truncate font-medium"
        style={props.gradient ? GRADIENT_TEXT_STYLE : undefined}
      >
        {props.label}
      </span>
    </ViewSidebar.Item>
  );
}

/**
 * A restrained sweep along the Quewd blue ramp (cyan → azure → deep). The icon carries the first leg
 * and the label picks up from there, so the two read as one gradient. Each hue
 * is pulled 40% toward the ink color, which mutes it and keeps the small label
 * at 4.5:1 or better on both the light and dark sidebars. Mixed in oklab: in
 * oklch the ink's 0deg hue drags the blue round the wheel to violet.
 */
const GRADIENT_STOPS = [
  'var(--quewd-brand-cyan)',
  'var(--quewd-brand-azure)',
  'var(--quewd-brand-deep)',
].map((hue) => `color-mix(in oklab, ${hue} 60%, var(--color-ink))`);

const GRADIENT_TEXT_STYLE: JSX.CSSProperties = {
  'background-image': `linear-gradient(90deg, ${GRADIENT_STOPS.slice(1).join(', ')})`,
  'background-clip': 'text',
  '-webkit-background-clip': 'text',
  color: 'transparent',
};
