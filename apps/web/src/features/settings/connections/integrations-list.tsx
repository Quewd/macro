import { COMING_SOON } from '@core/connectors/quewd-apps';
import CaretRightIcon from '@icon/system/regular/caret-right.svg';
import { Button, cn, ToggleSwitch } from '@ui';
import { type Component, type JSX, Show, useContext } from 'solid-js';
import { match } from 'ts-pattern';
import { settingsTarget } from '../core/settings-target';
import {
  AddButtonStyleContext,
  type ConnectionState,
  StatusDot,
} from '../integration-ui';
import { LogoTile } from './logo-tile';

/** Whether an integration is in use; connected rows sort to the top. */
export type IntegrationStatus = ConnectionState | 'available';

/**
 * How an integration reaches Quewd: built into Quewd (`native`), or as tools
 * agents call through an MCP server (`mcp`).
 */
export type IntegrationKind = 'native' | 'mcp';

/** One row of the Integrations list. */
export type IntegrationItem = {
  id: string;
  name: string;
  /** Shown right after the name, e.g. a Beta badge. */
  badge?: JSX.Element;
  kind: IntegrationKind;
  icon: JSX.Element;
  /** What it does in Quewd, or which accounts are connected. */
  description: string;
  categories: string[];
  status: IntegrationStatus;
  /** Overrides the status word, e.g. "Reconnect required". */
  statusLabel?: string;
  /** Cannot connect here yet: no buttons, softened, "Coming soon". */
  comingSoon?: boolean;
  /** An on/off switch for a connected item that can pause without losing its link. */
  toggle?: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean;
  };
  /** Opens the item's own settings; shows a chevron on the row. */
  onOpen?: () => void;
  /** Rendered in the row's trailing cell; reads its own reactive state. */
  Actions: Component;
};

function statusWord(
  status: IntegrationStatus,
  label: string | undefined
): string | undefined {
  if (label) return label;
  return match(status)
    .with('connected', () => 'Connected')
    .with('attention', () => 'Needs attention')
    .with('disconnected', () => 'Off')
    .with('available', () => undefined)
    .exhaustive();
}

/** Matches the name, description and categories, ignoring case. */
export function matchesIntegration(
  item: Pick<IntegrationItem, 'name' | 'description' | 'categories'>,
  query: string
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [item.name, item.description, ...item.categories]
    .join(' ')
    .toLowerCase()
    .includes(needle);
}

/**
 * The list: one narrow centered column of rows with hairline dividers. The
 * header row stays for assistive tech only.
 */
export function IntegrationsTable(props: {
  children: JSX.Element;
  after?: JSX.Element;
  /** Two columns of rows (the directory) instead of one. */
  grid?: boolean;
}) {
  return (
    <div
      role="table"
      aria-label="Integrations"
      class="@container/integrations flex min-w-0 flex-col"
    >
      <div role="row" class="sr-only">
        <span role="columnheader">Name</span>
        <span role="columnheader">Status</span>
        <span role="columnheader">Actions</span>
      </div>
      <div
        role="rowgroup"
        class={cn(
          'flex flex-col',
          props.grid
            ? '[&>[role=row]]:border-b [&>[role=row]]:border-ink/6 @[640px]/integrations:grid @[640px]/integrations:grid-cols-2 @[640px]/integrations:gap-x-8'
            : '[&>[role=row]:not(:first-child)]:border-t [&>[role=row]:not(:first-child)]:border-ink/6'
        )}
      >
        {props.children}
      </div>
      {props.after}
    </div>
  );
}

export function IntegrationListRow(props: {
  icon: JSX.Element;
  name: string;
  /** Shown right after the name, e.g. a Beta badge. */
  badge?: JSX.Element;
  kind?: IntegrationKind;
  description: string;
  categories?: string[];
  status: IntegrationStatus;
  statusLabel?: string;
  /** Soften the row when the integration is paused. */
  muted?: boolean;
  /** An on/off switch (Quewd blue) before the row's other controls. */
  toggle?: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean;
  };
  /** A chevron that opens the row's own page. */
  onOpen?: () => void;
  children?: JSX.Element;
}) {
  const word = () => statusWord(props.status, props.statusLabel);
  const dotState = () =>
    props.status === 'available' ? undefined : props.status;
  return (
    <div
      role="row"
      data-settings-target={settingsTarget(props.name)}
      class="flex min-h-[60px] items-center gap-3 py-3 text-sm not-touch:hover:bg-list-hover/40 focus-within:bg-list-hover/40"
    >
      <div role="cell" class="flex min-w-0 flex-1 items-center gap-3">
        <LogoTile name={props.name} muted={props.muted}>
          {props.icon}
        </LogoTile>
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span
              data-integration-name
              class={cn(
                'min-w-0 max-w-full truncate text-[15px] font-semibold',
                props.muted ? 'text-ink-muted' : 'text-ink'
              )}
            >
              {props.name}
            </span>
            {props.badge}
            <Show when={dotState()}>
              {(state) => (
                <span class="flex shrink-0 items-center gap-1.5 text-xs text-ink-muted">
                  <StatusDot state={state()} />
                  <span>{word()}</span>
                </span>
              )}
            </Show>
          </div>
          <span
            class="ph-no-capture min-w-0 truncate text-[13px] text-ink-extra-muted"
            title={props.description}
          >
            {props.description}
          </span>
        </div>
      </div>
      <div role="cell" class="flex shrink-0 items-center justify-end gap-2">
        {props.children}
        <Show when={props.toggle}>
          {(toggle) => (
            <ToggleSwitch
              size="md"
              label={`${props.name} on`}
              labelClass="sr-only"
              checked={toggle().checked}
              disabled={toggle().disabled}
              onChange={toggle().onChange}
            />
          )}
        </Show>
        <Show when={props.onOpen}>
          {(open) => (
            <Button
              variant="ghost"
              size="icon-md"
              aria-label={`Open ${props.name}`}
              class="text-ink-muted touch:min-h-11 touch:min-w-11"
              onClick={open()}
            >
              <CaretRightIcon class="size-4" />
            </Button>
          )}
        </Show>
      </div>
    </div>
  );
}

/** Renders an item from the integration sources. */
export function IntegrationItemRow(props: { item: IntegrationItem }) {
  // The round "+" is only for rows that are not added yet; Resume, Reconnect
  // and Add account on an added row keep their words.
  const plusStyle = useContext(AddButtonStyleContext);
  return (
    <AddButtonStyleContext.Provider
      value={plusStyle && props.item.status === 'available'}
    >
      <IntegrationListRow
        icon={props.item.icon}
        name={props.item.name}
        badge={props.item.badge}
        kind={props.item.kind}
        description={props.item.description}
        categories={props.item.categories}
        status={props.item.status}
        statusLabel={props.item.statusLabel}
        muted={props.item.status === 'disconnected' || props.item.comingSoon}
        toggle={props.item.toggle}
        onOpen={props.item.onOpen}
      >
        <Show
          when={!props.item.comingSoon}
          fallback={
            <span class="px-2 text-xs text-ink-muted">{COMING_SOON}</span>
          }
        >
          <props.item.Actions />
        </Show>
      </IntegrationListRow>
    </AddButtonStyleContext.Provider>
  );
}

/**
 * `item` as "Coming soon" when it cannot connect here (`ready` false) and
 * is not already in use; a row someone connected keeps its actions.
 */
export function gateIntegration(
  item: IntegrationItem,
  ready: boolean
): IntegrationItem {
  if (ready) return item;
  const gated = () => item.status === 'available';
  return {
    get id() {
      return item.id;
    },
    get name() {
      return item.name;
    },
    get badge() {
      return item.badge;
    },
    get kind() {
      return item.kind;
    },
    get icon() {
      return item.icon;
    },
    get description() {
      return item.description;
    },
    get categories() {
      return item.categories;
    },
    get status() {
      return item.status;
    },
    get statusLabel() {
      return gated() ? COMING_SOON : item.statusLabel;
    },
    get comingSoon() {
      return gated();
    },
    get Actions() {
      return item.Actions;
    },
  };
}
