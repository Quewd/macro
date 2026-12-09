import { openChatWithAgent } from '@app/features/chat/ChatWithAgentButton';
import { openBulkEditModal } from '@app/features/entity/bulk-edit/BulkEditEntityModal';
import {
  makeCopyLinkAction,
  makeFavoriteAction,
} from '@app/features/next-soup/actions';
import {
  TaskTimerButton,
  TaskTimerMenuItem,
} from '@app/features/time-tracking/task-timer-button';
import { t } from '@app/lib/i18n';
import { SidePanelContext } from '@components/app/side-panel/context';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import {
  canOpenInNewTab,
  openInNewTab,
} from '@components/app/tab-layout/open-in-new-tab';
import { EntityIcon } from '@core/component/EntityIcon';
import {
  getReferenceCreatedAt,
  ReferenceList,
} from '@core/component/References';
import { toast } from '@core/component/Toast/Toast';
import { getTeamShareScope } from '@core/component/TopBar/linkShare';
import { createShareTriggerControls } from '@core/component/TopBar/ShareButton';
import { useDocumentShareModal } from '@core/component/TopBar/shareModal';
import { USE_MACRO_PR_SUMMARY_BLOCK } from '@core/constant/featureFlags';
import { compareDateDesc } from '@core/util/date';
import { fireAndForget } from '@core/util/fireAndForget';
import { buildSimpleEntityUrl, openExternalUrl } from '@core/util/url';
import { buildEntityData, type EntityData } from '@entity';
import IconShare from '@icon/share.svg';
import ArrowSquareOutIcon from '@icon/system/regular/arrow-square-out.svg';
import CopyIcon from '@icon/system/regular/copy.svg';
import DotsThreeIcon from '@icon/system/regular/dots-three.svg';
import LinkIcon from '@icon/system/regular/link.svg';
import ListIcon from '@icon/system/regular/list-bullets.svg';
import LockIcon from '@icon/system/regular/lock-simple.svg';
import PencilIcon from '@icon/system/regular/pencil-simple.svg';
import PinIcon from '@icon/system/regular/push-pin.svg';
import UnpinIcon from '@icon/system/regular/push-pin-slash.svg';
import SidebarIcon from '@icon/system/regular/sidebar-simple.svg';
import SparkleIcon from '@icon/system/regular/sparkle.svg';
import UsersIcon from '@icon/system/regular/users.svg';
import { Popover } from '@kobalte/core/popover';
import { queryReadyGate } from '@queries/gate';
import { sharePermissionsQueryOptions } from '@queries/share/share-permissions';
import { useAttachmentReferencesQuery } from '@queries/storage/attachment-references';
import {
  type GithubPullRequestWithDetails,
  useDocumentGithubPullRequestsQuery,
} from '@queries/storage/github-pull-requests';
import { useQuery } from '@tanstack/solid-query';
import { Button, CopyButton, cn, Dropdown } from '@ui';
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  type JSX,
  onCleanup,
  Show,
  useContext,
} from 'solid-js';
import { match } from 'ts-pattern';
import { DispatchAgentMenuItems } from '../component/DispatchAgentMenu';
import { useMarkdownName } from '../component/MarkdownNameProvider';
import { useMarkdownDocument } from '../context/markdown-document-context';
import {
  dismissTaskHeaderPopover,
  groupTaskLinks,
  interactOutsideTaskHeader,
  keepTaskHeaderPopoverOpen,
  popoverOpenChange,
  pressTaskHeaderItem,
  TASK_MENU_SHORTCUTS,
  type TaskHeaderPopover,
  type TaskHeaderRowItem,
  type TaskHeaderRowState,
  type TaskLinkRef,
  taskMenuRowForKey,
} from './task-header-row-state';

const ICON_CLASS = 'size-4 shrink-0';

/** A window keydown listener that runs before the app's hotkeys. */
function captureKeys(handler: (event: KeyboardEvent) => void) {
  window.addEventListener('keydown', handler, true);
  onCleanup(() => window.removeEventListener('keydown', handler, true));
}

function Shortcut(props: { letter: string }) {
  return (
    <kbd
      data-task-menu-shortcut={props.letter}
      class="ml-auto pl-4 font-sans text-xs text-ink-muted"
    >
      {props.letter}
    </kbd>
  );
}

/**
 * A desktop task's header actions as one Codex-style icon row: ⋯ (task
 * actions), share, list (linked items) and the side panel. Each popover and
 * the panel stays open until its own icon is clicked again or Escape.
 */
export function TaskHeaderRow() {
  const { documentId, permissions } = useMarkdownDocument();
  const { displayName } = useMarkdownName();
  const sidePanel = useContext(SidePanelContext);
  const splitPanel = useSplitPanelOrThrow();
  const { openWithSplit } = useSplitLayout();

  const [popover, setPopover] = createSignal<TaskHeaderPopover>();
  const rowState = (): TaskHeaderRowState => ({
    popover: popover(),
    panelOpen: sidePanel?.isOpen() ?? false,
  });
  const apply = (next: TaskHeaderRowState) => {
    setPopover(next.popover);
    if (sidePanel && next.panelOpen !== sidePanel.isOpen()) {
      sidePanel.setIsOpen(next.panelOpen);
    }
  };
  const press = (item: TaskHeaderRowItem) =>
    apply(pressTaskHeaderItem(rowState(), item));
  const dismiss = () => apply(dismissTaskHeaderPopover(rowState()));
  const outside = (event: Event) => {
    keepTaskHeaderPopoverOpen(event);
    apply(interactOutsideTaskHeader(rowState()));
  };
  // This row and its popovers (portalled) carry one owner id.
  const owner = createUniqueId();
  const ownsTarget = (node: EventTarget | Element | null) =>
    node instanceof Element &&
    node.closest(`[data-task-header-owner="${owner}"]`) !== null;
  // Escape from inside this row or its open popover closes that popover
  // before app hotkeys (Back to list) see it. Escape anywhere else (a dialog
  // on top, the editor) is left alone.
  captureKeys((event) => {
    if (event.key !== 'Escape' || !popover()) return;
    if (!ownsTarget(event.target) && !ownsTarget(document.activeElement))
      return;
    // An open Copy submenu takes its own Escape first.
    if (
      document.querySelector(
        `[data-task-header-popover][data-task-header-owner="${owner}"] [data-expanded]`
      )
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  });
  const openChange = (item: TaskHeaderPopover) => (open: boolean) =>
    apply(popoverOpenChange(rowState(), item, open));

  const taskName = () => displayName() || t('taskHeader.untitledTask');
  const entity = (): EntityData | undefined =>
    buildEntityData({ id: documentId(), name: taskName(), blockName: 'task' });

  return (
    <div
      class="flex shrink-0 items-center gap-0.5"
      data-task-header-row
      data-task-header-owner={owner}
    >
      <Show when={permissions.canEdit()}>
        <TaskTimerButton taskId={documentId()} onlyWhileTiming />
      </Show>
      <TaskMenu
        open={popover() === 'menu'}
        onOpenChange={openChange('menu')}
        onOutside={outside}
        onDone={dismiss}
        owner={owner}
        entity={entity()}
        taskName={taskName()}
        canRename={permissions.isOwner()}
        canTime={permissions.canEdit()}
        openInNewWindow={() => {
          // This task on its own, not the view (list, board) around it.
          const task = { type: 'task' as const, id: documentId() };
          if (canOpenInNewTab()) {
            openInNewTab(() =>
              openWithSplit(task, { allowDuplicate: true, activate: true })
            );
            return;
          }
          window.open(buildSimpleEntityUrl(task), '_blank', 'noopener');
        }}
      />
      <SharePopover
        open={popover() === 'share'}
        onOpenChange={openChange('share')}
        onOutside={outside}
        onDone={dismiss}
        owner={owner}
        taskName={taskName()}
        hotkeyScope={splitPanel.splitHotkeyScope}
      />
      <ListPopover
        open={popover() === 'list'}
        onOpenChange={openChange('list')}
        onOutside={outside}
        owner={owner}
        onOpened={dismiss}
        onViewAll={() => {
          dismiss();
          if (!sidePanel?.isOpen()) press('panel');
        }}
      />
      <Show when={sidePanel?.hasSections()}>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={
            sidePanel?.isOpen()
              ? t('taskHeader.hideDetails')
              : t('taskHeader.showDetails')
          }
          aria-expanded={sidePanel?.isOpen() ?? false}
          data-task-header-item="panel"
          tooltip={
            sidePanel?.isOpen()
              ? t('taskHeader.hideSidePanel')
              : t('taskHeader.showSidePanel')
          }
          onClick={() => press('panel')}
        >
          <SidebarIcon
            class={cn(
              ICON_CLASS,
              'rotate-180',
              sidePanel?.isOpen() && 'text-accent'
            )}
          />
        </Button>
      </Show>
    </div>
  );
}

type RowPopoverProps = {
  /** The row's owner id, so its keys and Escape stay with this row. */
  owner: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOutside: (event: Event) => void;
};

function TaskMenu(
  props: RowPopoverProps & {
    onDone: () => void;
    entity: EntityData | undefined;
    taskName: string;
    canRename: boolean;
    canTime: boolean;
    openInNewWindow: () => void;
  }
) {
  const { documentId } = useMarkdownDocument();
  const favorite = makeFavoriteAction();
  const copyLinkAction = makeCopyLinkAction({ silent: true });
  const pinned = () => {
    const entity = props.entity;
    return entity ? favorite.isFavorited(entity) : false;
  };
  let content: HTMLElement | undefined;

  /**
   * While the menu is open a plain letter picks its row, as the row's own
   * Enter would. Captured first: app hotkeys (c, t, …) would take it.
   */
  captureKeys((event) => {
    if (!props.open || !content) return;
    // Only while focus is in the open menu or on its ⋯ trigger: never while
    // typing in the task, a dialog or any other field.
    const focused = document.activeElement;
    const onTrigger =
      focused instanceof Element &&
      focused.closest(
        `[data-task-header-owner="${props.owner}"] [data-task-header-item="menu"]`
      ) !== null;
    if (!content.contains(focused) && !onTrigger) return;
    const row = taskMenuRowForKey(event);
    if (!row) return;
    const hint = content.querySelector(
      `[data-task-menu-shortcut="${TASK_MENU_SHORTCUTS[row]}"]`
    );
    const item = hint?.closest<HTMLElement>('[role="menuitem"]');
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    item.focus();
    item.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    );
  });

  return (
    <Dropdown
      open={props.open}
      onOpenChange={props.onOpenChange}
      modal={false}
      placement="bottom-end"
    >
      <Dropdown.Trigger
        variant="ghost"
        size="icon-sm"
        aria-label={t('taskHeader.taskActions')}
        tooltip={props.open ? undefined : t('taskHeader.taskActions')}
        data-task-header-item="menu"
      >
        <DotsThreeIcon class={ICON_CLASS} />
      </Dropdown.Trigger>
      <Dropdown.Content
        ref={(el: HTMLElement) => {
          content = el;
        }}
        class="min-w-60"
        data-task-header-popover="menu"
        data-task-header-owner={props.owner}
        onInteractOutside={props.onOutside}
      >
        <Dropdown.Group>
          <Show when={props.canRename && props.entity}>
            {(entity) => (
              <Dropdown.Item
                onSelect={() => {
                  props.onDone();
                  openBulkEditModal({
                    view: 'rename',
                    entities: [entity()],
                    onError: () => toast.failure(t('taskHeader.renameFailed')),
                  });
                }}
              >
                <PencilIcon class={ICON_CLASS} />
                <span class="flex-1 truncate">{t('taskHeader.rename')}</span>
                <Shortcut letter={TASK_MENU_SHORTCUTS.rename} />
              </Dropdown.Item>
            )}
          </Show>
          <Show
            when={
              props.entity && favorite.canExecute(props.entity)
                ? props.entity
                : undefined
            }
          >
            {(entity) => (
              <Dropdown.Item
                onSelect={() => {
                  fireAndForget(favorite.execute([entity()]), 'task-header');
                  props.onDone();
                }}
              >
                <Show when={pinned()} fallback={<PinIcon class={ICON_CLASS} />}>
                  <UnpinIcon class={ICON_CLASS} />
                </Show>
                <span class="flex-1 truncate">
                  {pinned()
                    ? t('taskHeader.unpinTask')
                    : t('taskHeader.pinTask')}
                </span>
                <Shortcut letter={TASK_MENU_SHORTCUTS.pin} />
              </Dropdown.Item>
            )}
          </Show>
          <Dropdown.Item
            onSelect={() => {
              props.onDone();
              props.openInNewWindow();
            }}
          >
            <ArrowSquareOutIcon class={ICON_CLASS} />
            <span class="flex-1 truncate">
              {t('taskHeader.openInNewWindow')}
            </span>
            <Shortcut letter={TASK_MENU_SHORTCUTS.openInNewWindow} />
          </Dropdown.Item>
          <Dropdown.Sub>
            <Dropdown.SubTrigger>
              <CopyIcon class={ICON_CLASS} />
              <span class="flex-1 truncate">{t('taskHeader.copy')}</span>
              <Shortcut letter={TASK_MENU_SHORTCUTS.copy} />
            </Dropdown.SubTrigger>
            <Dropdown.SubContent
              class="min-w-56"
              data-task-header-owner={props.owner}
            >
              <DispatchAgentMenuItems onDone={props.onDone} />
              <Dropdown.Group>
                <Dropdown.CopyItem
                  icon={<LinkIcon class={ICON_CLASS} />}
                  onCopy={async () => {
                    const entity = props.entity;
                    if (!entity) return false;
                    return copyLinkAction.execute([entity]);
                  }}
                >
                  <span class="flex-1 truncate">
                    {t('taskHeader.copyLink')}
                  </span>
                </Dropdown.CopyItem>
              </Dropdown.Group>
            </Dropdown.SubContent>
          </Dropdown.Sub>
        </Dropdown.Group>
        <Dropdown.Group>
          <Show when={props.canTime}>
            <TaskTimerMenuItem
              taskId={documentId()}
              hint={<Shortcut letter={TASK_MENU_SHORTCUTS.timer} />}
            />
          </Show>
          <Dropdown.Item
            onSelect={() => {
              props.onDone();
              fireAndForget(
                openChatWithAgent({
                  type: 'document',
                  id: documentId(),
                  name: props.taskName,
                  fileType: 'md',
                }),
                'task-header'
              );
            }}
          >
            <SparkleIcon class={ICON_CLASS} />
            <span class="flex-1 truncate">{t('taskHeader.askQuewd')}</span>
            <Shortcut letter={TASK_MENU_SHORTCUTS.askQuewd} />
          </Dropdown.Item>
        </Dropdown.Group>
      </Dropdown.Content>
    </Dropdown>
  );
}

/** Who can open the task: its link scope, its team, or explicit shares. */
type TaskAccess = 'public' | 'team' | 'shared' | 'private';

/** The task's access, from its share permissions, while `enabled`. */
function useTaskAccess(enabled: () => boolean) {
  const { documentId } = useMarkdownDocument();
  const query = useQuery(() => ({
    ...sharePermissionsQueryOptions(documentId(), 'document'),
    enabled: enabled(),
  }));
  return (): TaskAccess | undefined => {
    if (!queryReadyGate(query) || !query.data) return;
    const data = query.data;
    const linkShare = 'linkShare' in data ? data.linkShare : null;
    if (linkShare === 'PUBLIC') return 'public';
    if (linkShare === 'TEAM') return 'team';
    const team =
      'teamShareAccessLevel' in data ? data.teamShareAccessLevel : null;
    if (getTeamShareScope(team) !== 'NONE') return 'team';
    const channels =
      'channelSharePermissions' in data
        ? (data.channelSharePermissions?.length ?? 0)
        : 0;
    return channels > 0 ? 'shared' : 'private';
  };
}

function accessLabel(access: TaskAccess): string {
  return match(access)
    .with('public', () => t('taskHeader.accessPublic'))
    .with('team', () => t('taskHeader.accessTeam'))
    .with('shared', () => t('taskHeader.accessShared'))
    .with('private', () => t('taskHeader.accessPrivate'))
    .exhaustive();
}

function accessDetail(access: TaskAccess): string {
  return match(access)
    .with('public', () => t('taskHeader.accessPublicDetail'))
    .with('team', () => t('taskHeader.accessTeamDetail'))
    .with('shared', () => t('taskHeader.accessSharedDetail'))
    .with('private', () => t('taskHeader.accessPrivateDetail'))
    .exhaustive();
}

function SharePopover(
  props: RowPopoverProps & {
    onDone: () => void;
    taskName: string;
    hotkeyScope: string;
  }
) {
  const { documentId } = useMarkdownDocument();
  const openShareModal = useDocumentShareModal(() => ({
    documentId: documentId(),
    blockAlias: 'task',
  }));
  // The Share hotkey and share requests keep opening the full Share dialog.
  const controls = createShareTriggerControls({
    onClick: openShareModal,
    id: documentId(),
    blockType: 'task',
    hotkeyScope: props.hotkeyScope,
  });
  const access = useTaskAccess(() => props.open);
  const restricted = () => {
    const current = access();
    return current === undefined || current === 'private';
  };

  return (
    <Popover
      open={props.open}
      onOpenChange={props.onOpenChange}
      placement="bottom-end"
      gutter={4}
    >
      <div
        ref={controls.requests.ref}
        class="relative flex"
        onPointerEnter={controls.warmShareDialog}
        onFocusIn={controls.warmShareDialog}
      >
        <Popover.Trigger
          as={Button}
          variant="ghost"
          size="icon-sm"
          aria-label={t('taskHeader.share')}
          tooltip={props.open ? undefined : controls.tooltip()}
          data-task-header-item="share"
        >
          <IconShare class={ICON_CLASS} />
        </Popover.Trigger>
        <Show when={controls.requests.count() > 0}>
          <span class="pointer-events-none absolute -top-0.5 -right-0.5 rounded-full bg-accent px-1 text-[10px] leading-4 text-surface">
            {controls.requests.count()}
          </span>
        </Show>
      </div>
      <Popover.Portal>
        <Popover.Content
          as={Dropdown.ContentFrame}
          class="flex w-80 flex-col gap-3 p-3"
          data-task-header-popover="share"
          data-task-header-owner={props.owner}
          onInteractOutside={props.onOutside}
        >
          <Popover.Title class="text-sm font-medium">
            {t('taskHeader.shareTask', { name: props.taskName })}
          </Popover.Title>
          <div class="flex items-center gap-2 rounded-lg border border-edge-muted p-2.5">
            <EntityIcon targetType="task" size="xs" class="shrink-0" />
            <div class="flex min-w-0 flex-col">
              <span class="truncate text-sm">{props.taskName}</span>
              <span class="truncate text-xs text-ink-muted">
                {t('taskHeader.task')}
              </span>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <Show
              when={restricted()}
              fallback={<UsersIcon class={ICON_CLASS} />}
            >
              <LockIcon class={ICON_CLASS} />
            </Show>
            <div class="flex min-w-0 flex-col">
              <Show
                when={access()}
                fallback={
                  <span class="text-sm">{t('taskHeader.loadingAccess')}</span>
                }
              >
                {(current) => (
                  <>
                    <span class="text-sm">{accessLabel(current())}</span>
                    <span class="text-xs text-ink-muted">
                      {accessDetail(current())}
                    </span>
                  </>
                )}
              </Show>
            </div>
          </div>
          <div class="flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                props.onDone();
                controls.openShare();
              }}
            >
              {t('taskHeader.manageAccess')}
            </Button>
            <CopyButton
              variant="secondary"
              size="sm"
              icon={<LinkIcon class="size-3.5" />}
              onClick={(event: MouseEvent) => {
                event.stopPropagation();
                return controls.copyLink();
              }}
            >
              {t('taskHeader.copyLink')}
            </CopyButton>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover>
  );
}

/** The list popover's view of a reference: Agents or Sources. */
function linkOf(ref: {
  reference_type?: string;
  channel_name?: string | null;
  parent_entity_type?: string;
  source_entity_type?: string;
}): TaskLinkRef {
  if (ref.reference_type === 'channel') {
    return { kind: 'channel', channelName: ref.channel_name };
  }
  if (ref.reference_type === 'comment') {
    return { kind: 'comment', parentType: ref.parent_entity_type ?? '' };
  }
  return { kind: 'generic', sourceType: ref.source_entity_type ?? '' };
}

function ListSection(props: {
  title: string;
  count: number;
  children: JSX.Element;
}) {
  return (
    <section class="flex flex-col gap-0.5" data-task-list-section={props.title}>
      <h3 class="flex items-center justify-between px-1.5 pb-0.5 text-xs text-ink-muted">
        <span>{props.title}</span>
        <Show when={props.count > 0}>
          <span>{props.count}</span>
        </Show>
      </h3>
      <Show
        when={props.count > 0}
        fallback={
          <span class="px-1.5 py-1 text-sm text-ink-muted">
            {t('taskHeader.noneYet')}
          </span>
        }
      >
        {props.children}
      </Show>
    </section>
  );
}

function ListPopover(
  props: RowPopoverProps & { onOpened: () => void; onViewAll: () => void }
) {
  const { documentId } = useMarkdownDocument();
  const { openWithSplit } = useSplitLayout();
  // Loaded only while the popover is open.
  const pullRequestsQuery = useDocumentGithubPullRequestsQuery(
    () => documentId(),
    () => props.open
  );
  const references = useAttachmentReferencesQuery(
    () => (props.open ? documentId() : undefined),
    () => 'document'
  );
  const pullRequests = createMemo((): GithubPullRequestWithDetails[] =>
    queryReadyGate(pullRequestsQuery) ? pullRequestsQuery.data.pullRequests : []
  );
  const groups = createMemo(() => {
    const refs = queryReadyGate(references) ? references.data : [];
    const newestFirst = [...refs].sort((a, b) =>
      compareDateDesc(getReferenceCreatedAt(a), getReferenceCreatedAt(b))
    );
    const grouped = groupTaskLinks(
      newestFirst.map((ref) => ({ ref, link: linkOf(ref) }))
    );
    return {
      agents: grouped.agents.map((item) => item.ref),
      sources: grouped.sources.map((item) => item.ref),
    };
  });
  const openPullRequest = (pr: GithubPullRequestWithDetails) => {
    props.onOpened();
    if (USE_MACRO_PR_SUMMARY_BLOCK && pr.foreignEntityId) {
      openWithSplit({ type: 'pr', id: pr.foreignEntityId });
      return;
    }
    openExternalUrl(pr.url);
  };

  return (
    <Popover
      open={props.open}
      onOpenChange={props.onOpenChange}
      placement="bottom-end"
      gutter={4}
    >
      <Popover.Trigger
        as={Button}
        variant="ghost"
        size="icon-sm"
        aria-label={t('taskHeader.linkedItems')}
        tooltip={props.open ? undefined : t('taskHeader.linkedItems')}
        data-task-header-item="list"
      >
        <ListIcon class={ICON_CLASS} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          as={Dropdown.ContentFrame}
          class="flex max-h-[min(32rem,70vh)] w-80 flex-col gap-3 overflow-y-auto p-2"
          data-task-header-popover="list"
          data-task-header-owner={props.owner}
          onInteractOutside={props.onOutside}
        >
          <ListSection
            title={t('taskHeader.outputs')}
            count={pullRequests().length}
          >
            <For each={pullRequests()}>
              {(pr) => (
                <button
                  type="button"
                  class="flex items-center justify-between gap-3 rounded-md px-1.5 py-1 text-left text-sm hover:bg-ink/3"
                  data-task-list-row
                  onClick={() => openPullRequest(pr)}
                >
                  <span class="truncate">
                    {pr.name?.trim() || pr.displayName}
                  </span>
                  <span class="shrink-0 text-xs text-ink-muted">
                    {t('taskHeader.pullRequest')}
                  </span>
                </button>
              )}
            </For>
          </ListSection>
          <ListSection
            title={t('taskHeader.agents')}
            count={groups().agents.length}
          >
            <ReferenceList
              references={groups().agents}
              onOpen={props.onOpened}
            />
          </ListSection>
          <ListSection
            title={t('taskHeader.sources')}
            count={groups().sources.length}
          >
            <ReferenceList
              references={groups().sources}
              onOpen={props.onOpened}
            />
          </ListSection>
          <Button
            variant="ghost"
            size="sm"
            class="self-start"
            onClick={props.onViewAll}
          >
            {t('taskHeader.viewAll')}
          </Button>
        </Popover.Content>
      </Popover.Portal>
    </Popover>
  );
}
