import { ToolIcon } from '@app/features/composer-tools/components/ToolIcon';
import { toolName } from '@app/features/composer-tools/core/tools';
import {
  translateToolName,
  useComposerTools,
  useToolPicker,
} from '@app/features/composer-tools/primitives/composer-tools';
import { t } from '@app/lib/i18n';
import {
  ComposerAddDrawer,
  ComposerAddMenu,
  type ComposerAddMenuGroup,
  type ComposerAddMenuItem,
} from '@channel/Input/ComposerAddMenu';
import type { ComposerToolsConfig } from '@core/component/LexicalMarkdown/builder/types';
import { ConnectedAppIcon } from '@core/connectors/ConnectedAppIcon';
import { useSettingsState } from '@core/constant/SettingsState';
import { useSettingsTabAvailable } from '@core/constant/settingsTabsConfig';
import { isMobile } from '@core/mobile/isMobile';
import { createControlFocusScopes } from '@core/util/create-control-focus-scopes';
import { lazy } from '@core/util/lazy';
import LightningIcon from '@icon/system/regular/lightning.svg';
import PlugsIcon from '@icon/system/regular/plugs.svg';
import BooksIcon from '@phosphor/books.svg';
import { Button, Dialog } from '@ui';
import { NewIcon as PlusIcon } from '@ui/icons';
import type { LexicalEditor } from 'lexical';
import { createSignal, Show, Suspense } from 'solid-js';
import { match } from 'ts-pattern';
import { AddCustomMcpDialog } from '../../settings/connections/add-custom-mcp-dialog';
import { ADD_PLUGIN_DESCRIPTION } from '../../settings/connections/add-plugin';
import type {
  CapabilityStatus,
  ProviderId,
} from '../../settings/connections/model';
import { providerIcon } from '../../settings/connections/provider-meta';
import { useConnectionsModel } from '../../settings/connections/use-connections-model';
import { agentAttachmentItems } from './attachment-menu';

const IntegrationsView = lazy(async () => ({
  default: (await import('../../settings/connections/integrations-view'))
    .IntegrationsView,
}));
const LeftoverRow = lazy(async () => ({
  default: (await import('../../settings/connections/leftover-row'))
    .LeftoverRow,
}));

type Target =
  | { kind: 'overview' }
  | { kind: 'plugin' }
  | { kind: 'provider'; provider: ProviderId; title: string }
  | { kind: 'other'; connectionId: string; title: string };

function connectionDescription(
  status: CapabilityStatus,
  account?: string
): string {
  return match(status)
    .with('connected', () => account || 'Open connection settings')
    .with('off', () => 'Disabled · Open settings')
    .with(
      'action-required',
      'not-connected',
      () => 'Needs attention · Open settings'
    )
    .exhaustive();
}

/** Shared composer actions plus the owner's existing connection settings. */
export function AgentComposerAddMenu(props: {
  openFiles: () => void;
  openImages: () => void;
  imageUnsupportedReason?: string;
  openLibrary: () => void;
  openSkills: () => void;
  getEditor: () => HTMLElement | null | undefined;
  /** The box's editor, which a picked tool's chip goes into. */
  lexical?: () => LexicalEditor;
  /** The AI's tools this box offers. */
  tools?: ComposerToolsConfig;
  session?: boolean;
  disabled?: boolean;
  onOpenChange?: (open: boolean) => void;
  onFocusScopeChange?: (active: boolean) => void;
}) {
  const setFocusScope = createControlFocusScopes<'menu' | 'drawer' | 'target'>(
    (active) => props.onFocusScopeChange?.(active)
  );
  const connections = useConnectionsModel();
  const settings = useSettingsState();
  const isTabAvailable = useSettingsTabAvailable();
  const [drawerOpen, updateDrawerOpen] = createSignal(false);
  const [target, updateTarget] = createSignal<Target>();
  const setDrawerOpen = (open: boolean) => {
    if (open) setFocusScope('drawer', true);
    updateDrawerOpen(open);
    props.onOpenChange?.(open || !!target());
  };
  const setTarget = (next: Target | undefined) => {
    if (next) {
      setFocusScope('target', true);
      // The new dialog takes focus ownership; a superseded drawer can skip
      // its final-focus callback when another trap opens during its exit.
      if (!drawerOpen()) setFocusScope('drawer', false);
      setFocusScope('menu', false);
    }
    updateTarget(next);
    props.onOpenChange?.(drawerOpen() || !!next);
  };
  const openTarget = (next: Target) => {
    // Release the mobile add sheet before opening the next focus trap.
    if (isMobile()) queueMicrotask(() => setTarget(next));
    else setTarget(next);
  };
  // Built-in tools, then the person's own apps, as in `/`. Apps still to
  // connect stay in Connections below.
  const composerTools = useComposerTools(
    () => (props.lexical ? props.tools : undefined),
    () => '',
    () => !!props.tools && !!props.lexical
  );
  const pickTool = useToolPicker(
    () => props.lexical?.() as LexicalEditor,
    () => props.tools
  );
  const toolItems = (): ComposerAddMenuItem[] =>
    composerTools
      .tools()
      .filter((tool) => tool.kind !== 'connect')
      .map((tool) => {
        const name = toolName(tool, translateToolName);
        return {
          id: `tool:${tool.kind}:${tool.id}`,
          label: name,
          icon: (
            <ToolIcon
              icon={tool.kind === 'builtin' ? tool.icon : undefined}
              appSlug={tool.kind === 'builtin' ? null : tool.appSlug}
              name={name}
              class="size-4"
            />
          ),
          onSelect: () => pickTool(tool, () => {}),
          focusesEditor: true,
        };
      });
  const groups = (): ComposerAddMenuGroup[] => [
    {
      items: [
        ...agentAttachmentItems(
          props.openFiles,
          props.openImages,
          props.imageUnsupportedReason
        ),
        {
          id: 'library',
          label: 'Add from library',
          description: 'Reference docs, people, or channels',
          icon: <BooksIcon />,
          hint: '@',
          onSelect: props.openLibrary,
          focusesEditor: true,
        },
        {
          id: 'skills',
          label: props.session ? 'Skills & commands' : 'Use a skill',
          description: 'Browse available skills',
          icon: <LightningIcon />,
          hint: '/',
          onSelect: props.openSkills,
          focusesEditor: true,
        },
      ],
    },
    // After attaching, so the rows people reach for most keep their place.
    { label: t('composerTools.group'), items: toolItems() },
    {
      label: 'Connections',
      items: [
        ...connections.model().capabilities.map((connection) => ({
          id: connection.id,
          label: connection.title,
          description: connectionDescription(
            connection.status,
            connection.account !== connection.title
              ? connection.account
              : undefined
          ),
          icon: providerIcon(connection.provider),
          onSelect: () =>
            openTarget({
              kind: 'provider',
              provider: connection.provider,
              title: connection.title,
            }),
        })),
        ...connections.model().leftovers.map((connection) => ({
          id: connection.id,
          label: connection.title,
          description: connectionDescription(connection.status),
          icon:
            connection.kind === 'app' ? (
              <ConnectedAppIcon appSlug={connection.appSlug} />
            ) : (
              <PlugsIcon />
            ),
          onSelect: () =>
            openTarget({
              kind: 'other',
              connectionId: connection.id,
              title: connection.title,
            }),
        })),
        ...(!connections.ready()
          ? [
              {
                id: 'loading',
                label: 'Loading connections…',
                icon: <PlugsIcon />,
                disabled: true,
                onSelect: () => {},
              },
            ]
          : []),
        ...(connections.error()
          ? [
              {
                id: 'retry',
                label: 'Retry connections',
                description: 'Connections couldn’t be loaded',
                icon: <PlugsIcon />,
                onSelect: connections.retry,
              },
            ]
          : []),
        {
          id: 'plugin',
          label: ADD_PLUGIN_DESCRIPTION,
          description: 'Any MCP server, like plugins in Claude or ChatGPT',
          icon: <PlugsIcon />,
          onSelect: () => openTarget({ kind: 'plugin' }),
        },
        {
          id: 'connect',
          label: 'Add connections',
          description: 'Connect more apps to Quewd',
          icon: <PlusIcon />,
          onSelect: () => openTarget({ kind: 'overview' }),
        },
        {
          id: 'manage',
          label: 'Manage connections',
          description: 'Accounts, permissions, and settings',
          icon: <PlugsIcon />,
          onSelect: () => openTarget({ kind: 'overview' }),
        },
      ],
    },
  ];
  return (
    <>
      <ComposerAddMenu
        groups={groups()}
        disabled={props.disabled}
        onOpenDrawer={() => setDrawerOpen(true)}
        onFocusScopeChange={(active) => setFocusScope('menu', active)}
        placement="bottom-start"
        contentClass="w-[min(42rem,calc(100vw-2rem))] max-h-[min(32rem,var(--kb-popper-content-available-height))] overflow-y-auto"
      />
      <ComposerAddDrawer
        groups={groups()}
        getEditor={props.getEditor}
        open={drawerOpen()}
        onOpenChange={setDrawerOpen}
        onCloseFocus={() => {
          if (!drawerOpen()) setFocusScope('drawer', false);
        }}
      />
      <AddCustomMcpDialog
        open={target()?.kind === 'plugin'}
        onOpenChange={(open) => {
          if (open) return;
          setTarget(undefined);
          queueMicrotask(() => setFocusScope('target', false));
        }}
      />
      <Show
        when={(() => {
          const selected = target();
          return selected?.kind === 'plugin' ? undefined : selected;
        })()}
        keyed
      >
        {(selected) => (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) setTarget(undefined);
            }}
            onCloseAutoFocus={() =>
              queueMicrotask(() => {
                if (!target()) setFocusScope('target', false);
              })
            }
            position="center"
            visibleScrim
            class="w-[min(46rem,calc(100vw-2rem))] max-h-[85dvh] overflow-y-auto rounded-2xl bg-panel"
          >
            <div class="flex items-center justify-between gap-3 border-b border-edge-muted px-5 py-3">
              <Dialog.Title class="text-base font-medium">
                {selected.kind === 'overview' ? 'Connections' : selected.title}
              </Dialog.Title>
              <Dialog.CloseButton as={Button} variant="ghost" size="sm">
                Done
              </Dialog.CloseButton>
            </div>
            <Suspense
              fallback={
                <p role="status" class="p-5 text-sm text-ink-muted">
                  Loading connection settings…
                </p>
              }
            >
              <Show
                when={selected.kind === 'other' ? selected : undefined}
                fallback={
                  <IntegrationsView
                    initialProvider={
                      selected.kind === 'provider'
                        ? selected.provider
                        : undefined
                    }
                    onOpenLocalAgents={
                      isTabAvailable('Harness')
                        ? () => {
                            setTarget(undefined);
                            settings.openSettings('Harness');
                          }
                        : undefined
                    }
                    onOpenQuewdMcp={
                      isTabAvailable('Agent')
                        ? () => {
                            setTarget(undefined);
                            settings.openSettings('Agent');
                          }
                        : undefined
                    }
                    onOpenEmailSettings={() => {
                      setTarget(undefined);
                      settings.openSettings('Email');
                    }}
                  />
                }
              >
                {(other) => (
                  <div class="p-5">
                    <Show
                      when={connections
                        .model()
                        .leftovers.find(
                          (connection) => connection.id === other().connectionId
                        )}
                      fallback={
                        <p class="text-sm text-ink-muted">
                          This connection is no longer available.
                        </p>
                      }
                    >
                      {(connection) => <LeftoverRow leftover={connection()} />}
                    </Show>
                  </div>
                )}
              </Show>
            </Suspense>
          </Dialog>
        )}
      </Show>
    </>
  );
}
