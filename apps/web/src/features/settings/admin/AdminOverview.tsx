import { usePosthog } from '@app/lib/analytics/posthog';
import * as featureFlags from '@core/constant/featureFlags';
import { getShownEmailFor } from '@core/user/displayName';
import { debouncedDependent } from '@core/util/debounce';
import { thrownResultErrorHasCode } from '@core/util/result';
import {
  useAdminAiUsageQuery,
  useAdminPaypalSubscriptionsQuery,
  useAdminUsersQuery,
} from '@queries/staff-admin/staff-admin';
import { Button, cn, Input } from '@ui';
import {
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  Show,
  Switch,
} from 'solid-js';
import { SettingsSection } from '../primitives';
import {
  formatCount,
  formatUsd,
  listFlags,
  quotaLabel,
  quotaReached,
  signInStatus,
} from './format';

const USAGE_WINDOWS = [7, 30, 90] as const;
/** Rows per load; matches the server's default page. */
const PAGE = 50;
/** The server never returns more rows than this. */
const MAX_ROWS = 1000;

const TONE_CLASS = {
  active: 'bg-success/15 text-success',
  idle: 'bg-ink/5 text-ink-muted',
  off: 'bg-ink/5 text-ink-disabled',
} as const;

function shownEmail(id: string, email: string | null): string {
  return getShownEmailFor(id, email) ?? email ?? id;
}

function shortDate(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(iso));
}

function flagStateLabel(enabled: boolean | undefined): string {
  if (enabled === undefined) return 'Loading';
  return enabled ? 'On' : 'Off';
}

/**
 * Count of what a list shows against everything that matches, with a button
 * to load the next page while more remain.
 */
function ShownOf(props: {
  shown: number;
  total: number;
  noun: string;
  loading: boolean;
  onMore: () => void;
}) {
  const canLoad = () => props.shown < props.total && props.shown < MAX_ROWS;
  return (
    <div class="flex items-center justify-between gap-2 text-xs text-ink-muted">
      <span>
        Showing {formatCount(props.shown)} of {formatCount(props.total)}{' '}
        {props.noun}
      </span>
      <Show when={canLoad()}>
        <Button
          size="sm"
          variant="ghost"
          disabled={props.loading}
          onClick={() => props.onMore()}
        >
          {props.loading ? 'Loading…' : `Load ${PAGE} more`}
        </Button>
      </Show>
    </div>
  );
}

/** A table that scrolls sideways on narrow screens instead of squashing. */
function AdminTable(props: { head: string[]; children: JSX.Element }) {
  return (
    <div class="-mx-1 overflow-x-auto">
      <table class="w-full min-w-[560px] text-left text-sm">
        <thead>
          <tr class="text-xs text-ink-muted">
            <For each={props.head}>
              {(label) => <th class="px-1 pb-2 font-medium">{label}</th>}
            </For>
          </tr>
        </thead>
        <tbody class="[&>tr]:border-t [&>tr]:border-edge-muted">
          {props.children}
        </tbody>
      </table>
    </div>
  );
}

/** Says why a section failed: a refusal reads differently from an outage. */
function errorText(error: unknown): string {
  const refused = ['UNAUTHORIZED', 'FORBIDDEN'].some((code) =>
    thrownResultErrorHasCode(error, code)
  );
  if (refused) {
    return 'Only Quewd staff signed in on this device can see this.';
  }
  return 'Could not load this section. Try again in a moment.';
}

function QueryState(props: {
  pending: boolean;
  error: unknown;
  empty: boolean;
  emptyText: string;
  children: JSX.Element;
}) {
  const message = () => errorText(props.error);
  return (
    <Switch fallback={props.children}>
      <Match when={props.pending}>
        <p class="text-sm text-ink-muted">Loading…</p>
      </Match>
      <Match when={props.error}>
        <p class="text-sm text-failure">{message()}</p>
      </Match>
      <Match when={props.empty}>
        <p class="text-sm text-ink-muted">{props.emptyText}</p>
      </Match>
    </Switch>
  );
}

function UsersSection() {
  const [search, setSearch] = createSignal('');
  const query = debouncedDependent(() => search().trim(), 300);
  const [limit, setLimit] = createSignal(PAGE);
  const users = useAdminUsersQuery(query, limit);
  const now = Date.now();

  return (
    <SettingsSection
      title="Users"
      description="Newest first. Roles, team, free-plan quota and when a signed-in app was last open."
    >
      <Input
        size="sm"
        placeholder="Search email or name"
        value={search()}
        onInput={(event) => {
          setSearch(event.currentTarget.value);
          setLimit(PAGE);
        }}
      />
      <QueryState
        pending={users.isPending}
        error={users.error}
        empty={(users.data?.users.length ?? 0) === 0}
        emptyText="No one matches."
      >
        <ShownOf
          shown={users.data?.users.length ?? 0}
          total={users.data?.total ?? 0}
          noun="people"
          loading={users.isFetching}
          onMore={() => setLimit((n) => n + PAGE)}
        />
        <AdminTable
          head={['Person', 'Roles', 'Team', 'Quota', 'Sign-in', 'Joined']}
        >
          <For each={users.data?.users}>
            {(user) => {
              const status = signInStatus(user, now);
              return (
                <tr>
                  <td class="px-1 py-2">
                    <Show when={user.name}>
                      <div class="font-medium text-ink">{user.name}</div>
                    </Show>
                    <div
                      class={cn(
                        'text-xs',
                        user.name ? 'text-ink-muted' : 'text-ink'
                      )}
                    >
                      {shownEmail(user.id, user.email)}
                    </div>
                  </td>
                  <td class="px-1 py-2 text-xs text-ink-muted">
                    {user.roles.join(', ') || '—'}
                  </td>
                  <td class="px-1 py-2 text-xs">
                    {user.team
                      ? `${user.team}${user.teamRole ? ` (${user.teamRole})` : ''}`
                      : '—'}
                  </td>
                  <td
                    class={cn(
                      'px-1 py-2 text-xs',
                      quotaReached(user) ? 'text-failure' : 'text-ink'
                    )}
                  >
                    {quotaLabel(user)}
                  </td>
                  <td class="px-1 py-2">
                    <span
                      class={cn(
                        'rounded-full px-2 py-0.5 text-xs whitespace-nowrap',
                        TONE_CLASS[status.tone]
                      )}
                    >
                      {status.label}
                    </span>
                  </td>
                  <td class="px-1 py-2 text-xs whitespace-nowrap text-ink-muted">
                    {shortDate(user.createdAt)}
                  </td>
                </tr>
              );
            }}
          </For>
        </AdminTable>
      </QueryState>
    </SettingsSection>
  );
}

function AiUsageSection() {
  const [days, setDays] = createSignal<number>(30);
  const [limit, setLimit] = createSignal(PAGE);
  const usage = useAdminAiUsageQuery(days, limit);

  return (
    <SettingsSection
      title="AI usage and cost"
      description="Per person, costliest first."
      actions={
        <div class="flex gap-1">
          <For each={USAGE_WINDOWS}>
            {(window) => (
              <Button
                size="sm"
                variant={days() === window ? 'secondary' : 'ghost'}
                onClick={() => {
                  setDays(window);
                  setLimit(PAGE);
                }}
              >
                {window}d
              </Button>
            )}
          </For>
        </div>
      }
    >
      <QueryState
        pending={usage.isPending}
        error={usage.error}
        empty={(usage.data?.usage.length ?? 0) === 0}
        emptyText="No AI usage in this window."
      >
        <p class="text-sm text-ink">
          {formatUsd(usage.data?.costUsd ?? 0)} across{' '}
          {formatCount(usage.data?.people ?? 0)} people in the last {days()}{' '}
          days
        </p>
        <Show when={(usage.data?.unpriced ?? 0) > 0}>
          <p class="text-xs text-ink-muted">
            {formatCount(usage.data?.unpriced ?? 0)} calls had no price and are
            not in the cost.
          </p>
        </Show>
        <ShownOf
          shown={usage.data?.usage.length ?? 0}
          total={usage.data?.people ?? 0}
          noun="people"
          loading={usage.isFetching}
          onMore={() => setLimit((n) => n + PAGE)}
        />
        <AdminTable
          head={[
            'Person',
            'Cost',
            'Completions',
            'Tokens in / out',
            'Last used',
          ]}
        >
          <For each={usage.data?.usage}>
            {(row) => (
              <tr>
                <td class="px-1 py-2 text-xs">
                  {shownEmail(row.userId, row.email)}
                </td>
                <td class="px-1 py-2 font-medium tabular-nums">
                  {formatUsd(row.costUsd)}
                  <Show when={row.unpriced > 0}>
                    <span class="ml-1 text-xs font-normal text-ink-muted">
                      +{formatCount(row.unpriced)} unpriced
                    </span>
                  </Show>
                </td>
                <td class="px-1 py-2 tabular-nums">
                  {formatCount(row.completions)}
                </td>
                <td class="px-1 py-2 text-xs tabular-nums text-ink-muted">
                  {formatCount(row.inputTokens)} /{' '}
                  {formatCount(row.outputTokens)}
                </td>
                <td class="px-1 py-2 text-xs whitespace-nowrap text-ink-muted">
                  {shortDate(row.lastUsedAt)}
                </td>
              </tr>
            )}
          </For>
        </AdminTable>
      </QueryState>
    </SettingsSection>
  );
}

function PaypalSection() {
  const [limit, setLimit] = createSignal(PAGE);
  const subscriptions = useAdminPaypalSubscriptionsQuery(limit);

  return (
    <SettingsSection
      title="PayPal subscriptions"
      description="Newest first, as PayPal last reported them."
    >
      <QueryState
        pending={subscriptions.isPending}
        error={subscriptions.error}
        empty={(subscriptions.data?.subscriptions.length ?? 0) === 0}
        emptyText="No PayPal subscriptions yet."
      >
        <ShownOf
          shown={subscriptions.data?.subscriptions.length ?? 0}
          total={subscriptions.data?.total ?? 0}
          noun="subscriptions"
          loading={subscriptions.isFetching}
          onMore={() => setLimit((n) => n + PAGE)}
        />
        <AdminTable
          head={[
            'Subscriber',
            'Status',
            'Plan',
            'Seats',
            'Next bill',
            'Access until',
          ]}
        >
          <For each={subscriptions.data?.subscriptions}>
            {(sub) => (
              <tr>
                <td class="px-1 py-2">
                  <div class="text-xs">{shownEmail(sub.userId, sub.email)}</div>
                  <div class="text-xs text-ink-muted">
                    {sub.id}
                    <Show when={sub.team}> · {sub.team}</Show>
                  </div>
                </td>
                <td class="px-1 py-2">
                  <span
                    class={cn(
                      'rounded-full px-2 py-0.5 text-xs',
                      sub.status === 'ACTIVE'
                        ? TONE_CLASS.active
                        : TONE_CLASS.idle
                    )}
                  >
                    {sub.status}
                  </span>
                </td>
                <td class="px-1 py-2 text-xs text-ink" title={sub.planId}>
                  {sub.planName ?? sub.planId}
                </td>
                <td class="px-1 py-2 tabular-nums">{sub.quantity}</td>
                <td class="px-1 py-2 text-xs whitespace-nowrap">
                  {shortDate(sub.nextBillingTime)}
                </td>
                <td class="px-1 py-2 text-xs whitespace-nowrap">
                  {shortDate(sub.accessUntil)}
                </td>
              </tr>
            )}
          </For>
        </AdminTable>
      </QueryState>
    </SettingsSection>
  );
}

function FeatureFlagsSection() {
  const [filter, setFilter] = createSignal('');
  const posthog = usePosthog();
  // The PostHog SDK is not reactive: re-read every flag when its answer lands
  // or refreshes, and show "Loading" until then.
  const flags = createMemo(() => {
    const loaded = posthog.flagsLoaded();
    posthog.featureFlags();
    return listFlags(featureFlags, (key) =>
      loaded ? (posthog.instance.isFeatureEnabled(key) ?? false) : undefined
    );
  });
  const shown = createMemo(() => {
    const needle = filter().trim().toLowerCase();
    if (!needle) return flags();
    return flags().filter(
      (flag) =>
        flag.name.toLowerCase().includes(needle) ||
        (flag.key ?? '').toLowerCase().includes(needle)
    );
  });

  return (
    <SettingsSection
      title="Feature flags"
      description={`${flags().length} flags, as this app sees them now. Read-only: change PostHog flags in PostHog; overrides and env flags come from the build.`}
    >
      <Input
        size="sm"
        placeholder="Filter flags"
        value={filter()}
        onInput={(event) => setFilter(event.currentTarget.value)}
      />
      <AdminTable head={['Flag', 'Source', 'Key', 'State']}>
        <For each={shown()}>
          {(flag) => (
            <tr>
              <td class="px-1 py-2 text-xs font-medium text-ink">
                {flag.name}
              </td>
              <td class="px-1 py-2 text-xs text-ink-muted">{flag.source}</td>
              <td class="px-1 py-2 text-xs text-ink-muted">
                {flag.key ?? '—'}
              </td>
              <td class="px-1 py-2">
                <span
                  class={cn(
                    'rounded-full px-2 py-0.5 text-xs',
                    flag.enabled ? TONE_CLASS.active : TONE_CLASS.off
                  )}
                >
                  {flagStateLabel(flag.enabled)}
                </span>
              </td>
            </tr>
          )}
        </For>
      </AdminTable>
    </SettingsSection>
  );
}

/** Read-only staff overview: users, AI cost, PayPal, feature flags. */
export function AdminOverview() {
  return (
    <>
      <UsersSection />
      <AiUsageSection />
      <PaypalSection />
      <FeatureFlagsSection />
    </>
  );
}
