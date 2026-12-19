import { PLAN_BY_TIER, type PlanTier } from '@app/features/paywall/plans';
import { resolvePlanTier } from '@app/features/settings/core/billing-state';
import {
  createChatUsage,
  ProfileUsageRing,
} from '@app/features/usage/chat-usage';
import { chatUsageLabel } from '@app/features/usage/components/chat-usage-meter';
import { UsageRing } from '@app/features/usage/components/usage-ring';
import { createSupportLink } from '@app/features/video-tutorials/primitives/create-support-link';
import { useAnalytics } from '@app/lib/analytics/analytics-context';
import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import { MobileDrawer } from '@components/app/mobile/MobileDrawer';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useHasPaidAccess } from '@core/auth';
import { useLogout } from '@core/auth/logout';
import { UserIcon } from '@core/component/UserIcon';
import { useSettingsState } from '@core/constant/SettingsState';
import { useEmail, useUserId } from '@core/context/user';
import { TOKENS } from '@core/hotkey/tokens';
import { isNativeStore } from '@core/mobile/isNativeStore';
import { openExternalUrl } from '@core/util/url';
import ChatIcon from '@icon/system/regular/chat-circle.svg';
import EmailIcon from '@icon/system/regular/envelope-simple.svg';
import GaugeIcon from '@icon/system/regular/gauge.svg';
import GearIcon from '@icon/system/regular/gear.svg';
import QuestionIcon from '@icon/system/regular/question.svg';
import SignOutIcon from '@icon/system/regular/sign-out.svg';
import SlidersIcon from '@icon/system/regular/sliders-horizontal.svg';
import SparkleIcon from '@icon/system/regular/sparkle.svg';
import TagIcon from '@icon/system/regular/tag.svg';
import UserCircleIcon from '@icon/system/regular/user-circle.svg';
import { useAiBillingSummaryQuery } from '@queries/auth';
import { isRealNamePart, useOwnUserName } from '@queries/auth/user-name-self';
import { cn, Dropdown, Hotkey } from '@ui';
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { CustomizeSidebarModal } from './customize-sidebar-modal';
import { useNavItemGates } from './use-nav-item-gates';

const SUPPORT_EMAIL = 'support@quewd.com';
const DEMO_URL = `mailto:${SUPPORT_EMAIL}?subject=Book%20a%20call`;

const isSettingsActive = () => {
  const content = globalSplitManager()?.activeSplit()?.content();
  return content?.type === 'component' && content.id === 'settings';
};

/** The signed-in person's name (real first/last), else their email. */
function useAccount() {
  const userId = useUserId();
  const email = useEmail();
  const userName = useOwnUserName();
  const name = createMemo(() => {
    const own = userName();
    const parts = [own?.first_name, own?.last_name]
      .map((part) => part?.trim())
      .filter((part): part is string => isRealNamePart(part));
    return parts.length > 0 ? parts.join(' ') : (email() ?? '');
  });
  // The menu's header: the real name, else the email's local part.
  const shortName = createMemo(() => {
    const full = name();
    return full === email() ? (full.split('@')[0] ?? full) : full;
  });
  return { userId, email, name, shortName };
}

/**
 * The person's plan, as Settings > Account shows it. Undefined while the
 * billing summary loads, so a paid plan doesn't flash as Free.
 */
function usePlanTier() {
  const hasPaid = useHasPaidAccess();
  const summary = useAiBillingSummaryQuery();
  return (): PlanTier | undefined =>
    summary.isFetching && !summary.isSuccess
      ? undefined
      : resolvePlanTier(
          summary.isSuccess ? summary.data.tier : undefined,
          hasPaid()
        );
}

function Avatar(props: { class?: string }) {
  const { userId } = useAccount();
  return (
    <div
      class={cn(
        'pointer-events-none shrink-0 overflow-hidden rounded-full',
        props.class
      )}
    >
      <Show
        when={userId()}
        fallback={<div class="size-full rounded-full bg-ink/10" />}
      >
        {(id) => (
          <UserIcon id={id()} size="fill" suppressClick showTooltip={false} />
        )}
      </Show>
    </div>
  );
}

type SupportAction = {
  id: string;
  icon: (props: { class?: string }) => JSX.Element;
  label: () => string;
  run: () => void;
};

/** Ways to reach the Quewd team: the old rail question mark, now under Help. */
function useSupportActions() {
  const support = createSupportLink();
  return (): SupportAction[] => {
    const channelId = support.channelId();
    return [
      ...(channelId
        ? [
            {
              id: 'message',
              icon: ChatIcon,
              label: () => t('nav.helpMessage'),
              run: () => support.open(channelId),
            },
          ]
        : []),
      {
        id: 'email',
        icon: EmailIcon,
        label: () => t('nav.helpEmail', { email: SUPPORT_EMAIL }),
        run: () => openExternalUrl(`mailto:${SUPPORT_EMAIL}`),
      },
    ];
  };
}

function useProfileActions() {
  const analytics = useAnalytics();
  const { openSettings } = useSettingsState();
  const logout = useLogout();
  const layout = useSplitLayout();
  return {
    orders: () => {
      analytics.track('sidebar_click', { view: 'orders' });
      layout.openWithSplit({ type: 'component', id: 'orders' });
    },
    billing: () => {
      analytics.track('sidebar_click', { view: 'billing' });
      openSettings('Billing');
    },
    profile: () => {
      analytics.track('sidebar_click', { view: 'profile' });
      openSettings('Account');
    },
    settings: () => {
      analytics.track('sidebar_click', { view: 'settings' });
      openSettings();
    },
    logout: () => void logout(),
  };
}

/**
 * The panel's bottom-left account button: the person's photo and name. It opens the
 * account menu above it (ChatGPT's): who is signed in and their plan (opens
 * Billing), Upgrade plan on Free, Settings, Help with the ways to reach
 * support, and Log out.
 */
export function ProfileMenuButton() {
  const account = useAccount();
  const actions = useProfileActions();
  const supportActions = useSupportActions();
  const tier = usePlanTier();
  const gates = useNavItemGates();
  const [customizeOpen, setCustomizeOpen] = createSignal(false);
  const ai = createChatUsage();

  return (
    <>
      <Dropdown placement="top-start" gutter={6}>
        <Dropdown.Trigger
          aria-label={t('nav.profile')}
          aria-description={
            account.name()
              ? t('nav.signedInAs', { name: account.name() })
              : undefined
          }
          variant="ghost"
          size="md"
          class={cn(
            'h-10 max-w-full min-w-0 cursor-default justify-start gap-2.5 rounded-[var(--radius-control,10px)] px-(--sidebar-item-inset) text-sm',
            isSettingsActive() && 'text-ink'
          )}
          draggable={false}
          data-sidebar-next-item="profile"
        >
          <UsageRing usage={ai.usage()}>
            <Avatar class="size-7" />
          </UsageRing>
          <span class="truncate text-ink" data-profile-name="">
            {account.shortName()}
          </span>
        </Dropdown.Trigger>
        <Dropdown.Content class="min-w-64" data-profile-menu="">
          <Dropdown.Group>
            <Dropdown.Item
              class="gap-2.5"
              onSelect={actions.billing}
              data-profile-header=""
            >
              <Avatar class="size-6" />
              <span class="flex min-w-0 flex-col">
                <span class="truncate text-sm text-ink">
                  {account.shortName()}
                </span>
                <span class="truncate text-xs text-ink-muted">
                  <Show
                    when={tier()}
                    fallback={t('settingsNav.profilePlanLoading')}
                  >
                    {(plan) =>
                      t('settingsNav.profilePlan', {
                        plan: PLAN_BY_TIER[plan()].name,
                      })
                    }
                  </Show>
                </span>
              </span>
            </Dropdown.Item>
          </Dropdown.Group>
          <Dropdown.Separator />
          <Dropdown.Group>
            <Show when={ai.usage()}>
              {(usage) => (
                <Dropdown.Item
                  class="gap-2"
                  onSelect={ai.open}
                  data-profile-usage=""
                >
                  <GaugeIcon class="size-4 shrink-0 text-ink-muted" />
                  <span class="flex-1">{chatUsageLabel(usage())}</span>
                </Dropdown.Item>
              )}
            </Show>
            <Show when={tier() === 'free' && !isNativeStore()}>
              <Dropdown.Item
                class="gap-2"
                onSelect={actions.billing}
                data-profile-upgrade=""
              >
                <SparkleIcon class="size-4 shrink-0 text-ink-muted" />
                <span class="flex-1">{t('settingsNav.upgradePlan')}</span>
              </Dropdown.Item>
            </Show>
            <Show when={!isNativeStore()}>
              <Dropdown.Item
                class="gap-2"
                onSelect={actions.orders}
                data-profile-orders=""
              >
                <TagIcon class="size-4 shrink-0 text-ink-muted" />
                <span class="flex-1">{t('orders.title')}</span>
              </Dropdown.Item>
            </Show>
            <Dropdown.Item class="gap-2" onSelect={actions.settings}>
              <GearIcon class="size-4 shrink-0 text-ink-muted" />
              <span class="flex-1">{t('nav.settings')}</span>
              <Hotkey token={TOKENS.global.toggleSettings} theme="subtle" />
            </Dropdown.Item>
            <Dropdown.Item
              class="gap-2"
              data-profile-customize=""
              onSelect={() => setCustomizeOpen(true)}
            >
              <SlidersIcon class="size-4 shrink-0 text-ink-muted" />
              <span class="flex-1">{t('nav.customizeSidebar')}</span>
            </Dropdown.Item>
            <Dropdown.Sub gutter={4}>
              <Dropdown.SubTrigger class="gap-2" data-profile-help="">
                <QuestionIcon class="size-4 shrink-0 text-ink-muted" />
                <span class="flex-1">{t('nav.help')}</span>
              </Dropdown.SubTrigger>
              <Dropdown.SubContent class="min-w-56">
                <For each={supportActions()}>
                  {(action) => (
                    <Dropdown.Item class="gap-2" onSelect={action.run}>
                      <Dynamic
                        component={action.icon}
                        class="size-4 shrink-0 text-ink-muted"
                      />
                      {action.label()}
                    </Dropdown.Item>
                  )}
                </For>
              </Dropdown.SubContent>
            </Dropdown.Sub>
          </Dropdown.Group>
          <Dropdown.Separator />
          <Dropdown.Group>
            <Dropdown.Item class="gap-2" onSelect={actions.logout}>
              <SignOutIcon class="size-4 shrink-0 text-ink-muted" />
              <span class="flex-1">{t('nav.logOut')}</span>
            </Dropdown.Item>
          </Dropdown.Group>
        </Dropdown.Content>
      </Dropdown>
      <CustomizeSidebarModal
        gates={gates()}
        open={customizeOpen()}
        onOpenChange={setCustomizeOpen}
      />
    </>
  );
}

function SheetAction(props: {
  icon: (props: { class?: string }) => JSX.Element;
  label: string;
  onSelect: () => void;
}) {
  return (
    <MobileDrawer.Close
      as={MobileDrawer.Item}
      // The close primitive names itself "close"; name the row for what it does.
      aria-label={props.label}
      onClick={props.onSelect}
    >
      <Dynamic component={props.icon} class="size-4 shrink-0" />
      <span>{props.label}</span>
    </MobileDrawer.Close>
  );
}

/**
 * The same account menu on a phone, as a full bottom sheet (the phone's
 * standard for menus). Help lists the support actions in place.
 */
export function ProfileSheet(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const account = useAccount();
  const actions = useProfileActions();
  const supportActions = useSupportActions();

  return (
    <MobileDrawer
      side="bottom"
      open={props.open}
      onOpenChange={props.onOpenChange}
      restoreFocus
    >
      <MobileDrawer.Portal>
        <MobileDrawer.Overlay />
        <MobileDrawer.Content
          aria-label={t('nav.profile')}
          data-profile-sheet=""
        >
          <MobileDrawer.Handle />
          <MobileDrawer.ScrollBody>
            <div class="mx-3 flex flex-col gap-1 px-1 pb-2">
              <div class="flex items-center gap-3 px-3 py-2">
                <Avatar class="size-10" />
                <div class="flex min-w-0 flex-col">
                  <span class="truncate text-base text-ink">
                    {account.name()}
                  </span>
                  <Show when={account.email() !== account.name()}>
                    <span class="truncate text-sm text-ink-muted">
                      {account.email()}
                    </span>
                  </Show>
                </div>
              </div>
              <div class="-mx-1 h-px shrink-0 bg-edge" />
              <SheetAction
                icon={UserCircleIcon}
                label={t('nav.profile')}
                onSelect={actions.profile}
              />
              <SheetAction
                icon={TagIcon}
                label={t('orders.title')}
                onSelect={actions.orders}
              />
              <SheetAction
                icon={GearIcon}
                label={t('nav.settings')}
                onSelect={actions.settings}
              />
              <div class="-mx-1 h-px shrink-0 bg-edge" />
              <span class="px-3 pt-1 text-xs font-medium text-ink-muted">
                {t('nav.help')}
              </span>
              <For each={supportActions()}>
                {(action) => (
                  <SheetAction
                    icon={action.icon}
                    label={action.label()}
                    onSelect={action.run}
                  />
                )}
              </For>
              <div class="-mx-1 h-px shrink-0 bg-edge" />
              <SheetAction
                icon={SignOutIcon}
                label={t('nav.logOut')}
                onSelect={actions.logout}
              />
            </div>
          </MobileDrawer.ScrollBody>
        </MobileDrawer.Content>
      </MobileDrawer.Portal>
    </MobileDrawer>
  );
}

/** The phone's account row content: photo and name. */
export function ProfileRowContent() {
  const account = useAccount();
  return (
    <>
      <ProfileUsageRing>
        <Avatar class="size-6" />
      </ProfileUsageRing>
      <span class="truncate">{account.name()}</span>
    </>
  );
}
