import { t } from '@app/lib/i18n';
import { IQOutlineIcon } from '@components/app/sidebar-next/quewd-icons';
import { useUserId } from '@core/context/user';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { fireAndForget } from '@core/util/fireAndForget';
import { EntityRowIcon, formatRelativeTimestamp, OwnerLabel } from '@entity';
import FolderFillIcon from '@icon/system/fill/folder-simple-fill.svg';
import StarFillIcon from '@icon/system/fill/star-fill.svg';
import ChatIcon from '@icon/system/regular/chat-circle.svg';
import TaskIcon from '@icon/system/regular/check-square.svg';
import DotsIcon from '@icon/system/regular/dots-three-vertical.svg';
import DownloadIcon from '@icon/system/regular/download-simple.svg';
import MailIcon from '@icon/system/regular/envelope-simple.svg';
import FolderIcon from '@icon/system/regular/folder-simple.svg';
import InfoIcon from '@icon/system/regular/info.svg';
import LinkIcon from '@icon/system/regular/link.svg';
import PencilIcon from '@icon/system/regular/pencil-simple.svg';
import SortIcon from '@icon/system/regular/sort-ascending.svg';
import StarIcon from '@icon/system/regular/star.svg';
import TrashIcon from '@icon/system/regular/trash-simple.svg';
import ShareIcon from '@icon/system/regular/user-plus.svg';
import CloseIcon from '@icon/system/regular/x.svg';
import { useQueryClient } from '@tanstack/solid-query';
import { Button, cn, Dropdown } from '@ui';
import { For, type JSX, Show } from 'solid-js';
import {
  askIq,
  copyReviewLink,
  type ItemSource,
  mailtoLink,
  makeReviewLink,
  startInfo,
  startShare,
} from './imported-actions';
import { startMove, startRename } from './imported-edit-ui';
import type { EditTarget } from './imported-edits';
import {
  clearImportedSelection,
  importedSelected,
  isImportedSelected,
  selectAllImported,
  selectImported,
} from './imported-selection';
import {
  isImportedStarred,
  setImportedStar,
  setImportedTrashed,
} from './imported-shelf';
import { type ImportedSort, importedSort, sortBy } from './imported-sort';

/**
 * How a row or card answers the person: a click selects it (Cmd or Ctrl adds,
 * Shift takes a range), a double click or Enter opens it, Space previews a
 * file. A phone has no selecting: a tap opens.
 */
export function rowActions(id: string, open: () => void, preview?: () => void) {
  return {
    onClick: (event: MouseEvent) => {
      if (isTouchDevice()) open();
      else
        selectImported(id, {
          shift: event.shiftKey,
          meta: event.metaKey || event.ctrlKey,
        });
    },
    onDblClick: () => open(),
    onKeyDown: (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (event.key === 'Enter') {
        event.preventDefault();
        open();
      } else if (event.key === ' ') {
        event.preventDefault();
        if (!isImportedSelected(id)) selectImported(id);
        preview?.();
      } else if (event.key === 'Escape') clearImportedSelection();
      else if ((event.metaKey || event.ctrlKey) && key === 'a') {
        event.preventDefault();
        selectAllImported();
      }
    },
    // A space on a button would also click it when released.
    onKeyUp: (event: KeyboardEvent) => {
      if (event.key === ' ') event.preventDefault();
    },
  };
}

/**
 * Drive's selected look: a blue wash and a bright 2px outline all round the
 * row or card. The press motion (a quick scale down, easing back on release)
 * is dropped for people who ask for less motion.
 */
export const SELECTED_LOOK =
  'bg-accent/20 outline-2 -outline-offset-2 outline-accent';
/** Selected wins over hover: a hover wash on a selected row would hide the blue. */
export const selectedLook = (id: string) =>
  isImportedSelected(id) ? SELECTED_LOOK : 'not-touch:hover:bg-hover';

export const PRESS_MOTION =
  'not-touch:active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100';
/** A full-width row dips less than a card, or its edges would lurch. */
const ROW_PRESS_MOTION =
  'not-touch:active:scale-[0.992] motion-reduce:transition-none motion-reduce:active:scale-100';

/** Where each column sits: on its own page, or under an owned folder's list. */
export type ImportedLayout = 'drive' | 'owned';

const LAYOUT = {
  drive: {
    kind: undefined,
    owner: 'w-36 shrink-0 items-center max-md:hidden',
    date: 'w-32 shrink-0 max-sm:hidden',
    actions: 'w-36',
    location: 'w-44 shrink-0 max-md:w-28',
  },
  owned: {
    kind: 'hidden w-24 shrink-0 truncate @min-[640px]/drive-list:block',
    owner: 'hidden w-28 shrink-0 items-center @min-[880px]/drive-list:flex',
    date: 'hidden w-24 shrink-0 @min-[520px]/drive-list:block',
    actions: 'w-32',
    location: 'hidden w-36 shrink-0 @min-[760px]/drive-list:block',
  },
} as const;

const EM_DASH = '—';

/** The owner cell: the signed-in person's avatar and "me". */
function OwnerCell() {
  const userId = useUserId();
  return (
    <OwnerLabel
      ownerId={userId()}
      viewerLabel={t('drive.ownerYou')}
      iconClass="size-6"
      suppressClick
    />
  );
}

/**
 * One row of a folder's list, as in Drive: icon and name, owner, date
 * created, with a hairline under it. Hover lightens the row and
 * shows its quick actions; a click turns it blue with a bright outline and
 * fills the folder icon.
 */
export function ImportedRow(props: {
  id: string;
  name: string;
  folder?: boolean;
  /** A file's own icon; a folder draws the folder. */
  icon?: JSX.Element;
  created?: string;
  typeLabel?: string;
  layout?: ImportedLayout;
  target: () => EditTarget;
  open: () => void;
  preview?: () => void;
  /** Saves the file to the device; folders have none. */
  download?: () => void;
  /** What Share, Ask iQ and Information work on. */
  source?: () => ItemSource;
  /** Search results: the folder the item sits in, a click on it opens that folder. */
  location?: { label: string; open: () => void };
  /** Marks the row for tests and for the code that finds it. */
  mark: string;
}) {
  const columns = () => LAYOUT[props.layout ?? 'drive'];
  const selected = () => isImportedSelected(props.id);
  const client = useQueryClient();
  const starred = () => isImportedStarred(props.id);
  const toggleStar = () =>
    fireAndForget(setImportedStar(client, props.id, !starred()), 'quewd-star');
  const trash = () =>
    fireAndForget(
      setImportedTrashed(client, props.id, props.name, true),
      'quewd-trash'
    );
  return (
    <div
      role="row"
      tabIndex={0}
      {...{ [props.mark]: props.id }}
      data-selected={selected() ? '' : undefined}
      aria-selected={selected()}
      title={props.name}
      class={cn(
        'group/row relative flex h-12 w-full min-w-0 cursor-pointer items-center gap-3 border-b border-edge-muted/60 px-4 text-left text-sm select-none',
        'transition-[background-color,transform] duration-100 ease-out',
        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
        ROW_PRESS_MOTION,
        selectedLook(props.id)
      )}
      {...rowActions(props.id, props.open, props.preview)}
    >
      <span
        class={cn(
          'flex size-6 shrink-0 items-center justify-center transition-transform duration-150 motion-reduce:transition-none',
          props.folder && 'not-touch:group-hover/row:scale-110'
        )}
      >
        <Show
          when={props.folder}
          fallback={props.icon ?? <EntityRowIcon entity={undefined as never} />}
        >
          <Show
            when={selected()}
            fallback={
              <FolderIcon class="size-6 text-ink-muted" aria-hidden="true" />
            }
          >
            <FolderFillIcon class="size-6 text-accent" aria-hidden="true" />
          </Show>
        </Show>
      </span>
      <span
        class={cn(
          'min-w-0 flex-1 truncate',
          props.folder ? 'font-medium text-ink' : 'text-ink'
        )}
      >
        {props.name}
      </span>
      <Show when={columns().kind}>
        {(kind) => (
          <span class={cn(kind(), 'text-xs text-ink-muted')}>
            {props.typeLabel}
          </span>
        )}
      </Show>
      <span class={cn('flex text-xs text-ink-muted', columns().owner)}>
        <OwnerCell />
      </span>
      <span
        class={cn('text-xs tabular-nums text-ink-muted', columns().date)}
        data-column="date"
      >
        <Show when={props.created} fallback={EM_DASH}>
          {(date) => formatRelativeTimestamp(new Date(date()))}
        </Show>
      </span>
      <Show when={props.location}>
        {(place) => (
          <span class={cn('flex min-w-0', columns().location)}>
            <button
              type="button"
              data-quewd-search-path=""
              class="max-w-full truncate rounded-sm text-xs text-ink-muted not-touch:hover:text-ink not-touch:hover:underline focus-visible:outline-2 focus-visible:outline-accent"
              title={place().label}
              onClick={(event) => {
                event.stopPropagation();
                place().open();
              }}
              onDblClick={(event) => event.stopPropagation()}
            >
              {place().label || EM_DASH}
            </button>
          </span>
        )}
      </Show>
      <div
        class={cn(
          'flex shrink-0 items-center justify-end gap-0.5',
          columns().actions
        )}
        onClick={(event) => event.stopPropagation()}
        onDblClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <span class="flex items-center gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100 touch:hidden">
          <Show when={props.source}>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('drive.itemShare')}
              data-quick="share"
              onClick={() => startShare(props.source!())}
            >
              <ShareIcon class="size-3.5" aria-hidden="true" />
            </Button>
          </Show>
          <Show when={props.download}>
            {(download) => (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('drive.importedDownload')}
                data-quick="download"
                onClick={download()}
              >
                <DownloadIcon class="size-3.5" aria-hidden="true" />
              </Button>
            )}
          </Show>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('drive.rename')}
            data-quick="rename"
            onClick={() => startRename(props.target())}
          >
            <PencilIcon class="size-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={starred() ? t('drive.unstar') : t('drive.star')}
            data-quick="star"
            onClick={toggleStar}
          >
            <Show
              when={starred()}
              fallback={<StarIcon class="size-3.5" aria-hidden="true" />}
            >
              <StarFillIcon class="size-3.5 text-accent" aria-hidden="true" />
            </Show>
          </Button>
        </span>
        <Dropdown placement="bottom-end">
          <Dropdown.Trigger
            as={Button}
            variant="ghost"
            size="icon-xs"
            aria-label={t('drive.importedMoreActions')}
            data-imported-more=""
          >
            <DotsIcon class="size-3.5" aria-hidden="true" />
          </Dropdown.Trigger>
          <Dropdown.Content class="min-w-52" data-imported-menu="">
            <Dropdown.Item onSelect={props.open}>
              <span>{t('drive.importedOpen')}</span>
            </Dropdown.Item>
            <Show when={props.download}>
              {(download) => (
                <Dropdown.Item onSelect={download()}>
                  <DownloadIcon class="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('drive.importedDownload')}</span>
                </Dropdown.Item>
              )}
            </Show>
            <Dropdown.Item onSelect={() => startRename(props.target())}>
              <PencilIcon class="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t('drive.rename')}</span>
            </Dropdown.Item>
            <Show when={props.source}>
              {(source) => (
                <>
                  <Dropdown.Item
                    onSelect={() =>
                      fireAndForget(askIq(source()()), 'quewd-ask-iq')
                    }
                  >
                    <IQOutlineIcon class="size-3.5 shrink-0" />
                    <span>{t('drive.itemAskIq')}</span>
                  </Dropdown.Item>
                  <Dropdown.Sub gutter={4}>
                    <Dropdown.SubTrigger class="gap-2">
                      <ShareIcon class="size-3.5 shrink-0" aria-hidden="true" />
                      <span class="flex-1">{t('drive.itemShare')}</span>
                    </Dropdown.SubTrigger>
                    <Dropdown.SubContent class="min-w-48">
                      <Dropdown.Item
                        onSelect={() =>
                          fireAndForget(
                            copyReviewLink(source()()),
                            'quewd-copy-link'
                          )
                        }
                      >
                        <LinkIcon
                          class="size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{t('drive.shareCopyLink')}</span>
                      </Dropdown.Item>
                      <Dropdown.Item
                        onSelect={() => startShare(source()(), 'chat')}
                      >
                        <ChatIcon
                          class="size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{t('drive.shareChatSend')}</span>
                      </Dropdown.Item>
                      <Dropdown.Item
                        onSelect={() => startShare(source()(), 'task')}
                      >
                        <TaskIcon
                          class="size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{t('drive.shareTaskCreate')}</span>
                      </Dropdown.Item>
                      <Dropdown.Item
                        onSelect={() =>
                          fireAndForget(
                            makeReviewLink(source()()).then((link) => {
                              window.location.href = mailtoLink(
                                source()().name,
                                link
                              );
                            }),
                            'quewd-email-link'
                          )
                        }
                      >
                        <MailIcon
                          class="size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{t('drive.shareEmailLink')}</span>
                      </Dropdown.Item>
                    </Dropdown.SubContent>
                  </Dropdown.Sub>
                </>
              )}
            </Show>
            <Dropdown.Sub gutter={4}>
              <Dropdown.SubTrigger class="gap-2">
                <FolderIcon class="size-3.5 shrink-0" aria-hidden="true" />
                <span class="flex-1">{t('drive.itemOrganize')}</span>
              </Dropdown.SubTrigger>
              <Dropdown.SubContent class="min-w-44">
                <Dropdown.Item onSelect={() => startMove(props.target())}>
                  <FolderIcon class="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('drive.move')}</span>
                </Dropdown.Item>
              </Dropdown.SubContent>
            </Dropdown.Sub>
            <Dropdown.Item onSelect={toggleStar}>
              <Show
                when={starred()}
                fallback={
                  <StarIcon class="size-3.5 shrink-0" aria-hidden="true" />
                }
              >
                <StarFillIcon
                  class="size-3.5 shrink-0 text-accent"
                  aria-hidden="true"
                />
              </Show>
              <span>{starred() ? t('drive.unstar') : t('drive.star')}</span>
            </Dropdown.Item>
            <Show when={props.source}>
              {(source) => (
                <Dropdown.Item onSelect={() => startInfo(source()())}>
                  <InfoIcon class="size-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {props.folder ? t('drive.folderInfo') : t('drive.itemInfo')}
                  </span>
                </Dropdown.Item>
              )}
            </Show>
            <Dropdown.Item onSelect={trash}>
              <TrashIcon class="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t('drive.moveToTrash')}</span>
            </Dropdown.Item>
          </Dropdown.Content>
        </Dropdown>
      </div>
    </div>
  );
}

const SORTS: { by: ImportedSort['by']; label: () => string }[] = [
  { by: 'name', label: () => t('drive.columnName') },
  { by: 'owner', label: () => t('drive.columnOwner') },
  { by: 'created', label: () => t('drive.columnDateCreated') },
  { by: 'date', label: () => t('drive.columnDateModified') },
  { by: 'type', label: () => t('drive.columnType') },
];

/**
 * The column titles every folder's list opens with: Name, Owner, Date
 * created, and Sort at the right. A click on a title sorts by it;
 * a second click turns the order round.
 */
export function ImportedColumns(props: {
  layout?: ImportedLayout;
  /** False where the rows have a fixed order (the Assets top level): titles only. */
  sortable?: boolean;
  /** Search results: a Location column after Date created. */
  location?: boolean;
}) {
  const sortable = () => props.sortable !== false;
  const columns = () => LAYOUT[props.layout ?? 'drive'];
  const column = (
    by: ImportedSort['by'],
    label: string,
    class_: string,
    extra?: string
  ) => {
    const sorted = () => sortable() && importedSort().by === by;
    return (
      <div class={cn('flex items-center', class_)} role="columnheader">
        <Show
          when={sortable()}
          fallback={
            <span class="py-1 text-xs font-medium text-ink-muted">{label}</span>
          }
        >
          <button
            type="button"
            data-imported-sort-header={by}
            class={cn(
              'flex items-center gap-1.5 rounded-full py-1 text-xs font-medium text-ink-muted not-touch:hover:text-ink focus-visible:outline-2 focus-visible:outline-accent',
              extra
            )}
            aria-label={t('drive.sortedBy', { column: label })}
            aria-sort={
              sorted()
                ? importedSort().dir === 'asc'
                  ? 'ascending'
                  : 'descending'
                : 'none'
            }
            onClick={() => sortBy(by)}
          >
            {label}
            <Show when={sorted()}>
              <span
                aria-hidden="true"
                class="text-[11px] leading-none text-ink-muted"
              >
                {importedSort().dir === 'asc' ? '↑' : '↓'}
              </span>
            </Show>
          </button>
        </Show>
      </div>
    );
  };
  return (
    <div
      role="row"
      data-imported-columns=""
      class="sticky top-0 z-[2] flex h-10 min-w-0 items-center gap-3 border-b border-ink/30 bg-panel px-4"
    >
      <span class="size-6 shrink-0" />
      {column('name', t('drive.columnName'), 'min-w-0 flex-1')}
      <Show when={columns().kind}>
        {(kind) => column('type', t('drive.columnKind'), cn('text-xs', kind()))}
      </Show>
      {column('owner', t('drive.columnOwner'), cn('flex', columns().owner))}
      {column(
        'created',
        t('drive.columnDateCreated'),
        cn('flex', columns().date)
      )}
      <Show when={props.location}>
        <div
          role="columnheader"
          class={cn('flex items-center', columns().location)}
        >
          <span class="py-1 text-xs font-medium text-ink-muted">
            {t('drive.columnLocation')}
          </span>
        </div>
      </Show>
      <div class={cn('flex shrink-0 justify-end', columns().actions)}>
        <Show when={sortable()}>
          <Dropdown placement="bottom-end">
            <Dropdown.Trigger
              as={Button}
              variant="ghost"
              size="xs"
              aria-label={t('drive.sortMenu')}
              data-imported-sort-menu=""
            >
              <SortIcon class="size-3.5" aria-hidden="true" />
              <span class="max-md:hidden">{t('drive.sortMenu')}</span>
            </Dropdown.Trigger>
            <Dropdown.Content class="min-w-44">
              <For each={SORTS}>
                {(sort) => (
                  <Dropdown.Item onSelect={() => sortBy(sort.by)}>
                    <span class="flex-1">{sort.label()}</span>
                    <Show when={importedSort().by === sort.by}>
                      <span aria-hidden="true" class="text-accent">
                        {importedSort().dir === 'asc' ? '↑' : '↓'}
                      </span>
                    </Show>
                  </Dropdown.Item>
                )}
              </For>
            </Dropdown.Content>
          </Dropdown>
        </Show>
      </div>
    </div>
  );
}

/**
 * The bar that takes the place of the page's buttons while rows are selected,
 * as in Drive: a way to let go, the count, then Share, Download, Rename,
 * Move, Star, Move to trash and Copy link. Share, Download, Rename, Move and
 * Copy link act on one row; Star and Move to trash act on every selected row.
 */
export function ImportedSelectionBar(props: {
  /** The row for an id, as the edit dialogs see it. */
  targetOf?: (id: string) => EditTarget | undefined;
  /** Saves a file to the device; undefined for a folder. */
  downloadOf?: (id: string) => (() => void) | undefined;
  /** The row for an id, as Share and Copy link see it. */
  sourceOf?: (id: string) => ItemSource | undefined;
}) {
  const client = useQueryClient();
  const count = () => importedSelected().size;
  const targets = () =>
    [...importedSelected()]
      .map((id) => props.targetOf?.(id))
      .filter((target): target is EditTarget => Boolean(target));
  const sourceOnly = () => {
    if (count() !== 1) return undefined;
    const [id] = [...importedSelected()];
    return id ? props.sourceOf?.(id) : undefined;
  };
  const allStarred = () =>
    targets().length > 0 &&
    targets().every((target) => isImportedStarred(target.quewdId));
  const starAll = () => {
    const on = !allStarred();
    for (const target of targets())
      fireAndForget(
        setImportedStar(client, target.quewdId, on),
        'quewd-star-selected'
      );
  };
  const trashAll = () => {
    for (const target of targets())
      fireAndForget(
        setImportedTrashed(client, target.quewdId, target.name, true),
        'quewd-trash-selected'
      );
    clearImportedSelection();
  };
  const only = () => {
    if (count() !== 1) return undefined;
    const [id] = [...importedSelected()];
    return id ? props.targetOf?.(id) : undefined;
  };
  const downloadOnly = () => {
    if (count() !== 1) return undefined;
    const [id] = [...importedSelected()];
    return id ? props.downloadOf?.(id) : undefined;
  };
  return (
    <Show when={count() > 0}>
      <div
        data-imported-selection-bar=""
        role="toolbar"
        aria-label={t('drive.importedSelectedBar')}
        class="flex h-12 min-w-0 flex-1 items-center gap-1 rounded-full bg-inset/70 px-3 text-sm text-ink"
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('drive.importedClearSelection')}
          onClick={clearImportedSelection}
        >
          <CloseIcon class="size-4" aria-hidden="true" />
        </Button>
        <span class="mr-2 tabular-nums">
          {t('drive.importedSelected', { count: count() })}
        </span>
        <Show when={sourceOnly()}>
          {(source) => (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('drive.itemShare')}
              onClick={() => startShare(source())}
            >
              <ShareIcon class="size-4" aria-hidden="true" />
            </Button>
          )}
        </Show>
        <Show when={only()}>
          {(target) => (
            <>
              <Show when={downloadOnly()}>
                {(download) => (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('drive.importedDownload')}
                    onClick={download()}
                  >
                    <DownloadIcon class="size-4" aria-hidden="true" />
                  </Button>
                )}
              </Show>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('drive.importedRenameSelected')}
                onClick={() => startRename(target())}
              >
                <PencilIcon class="size-4" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('drive.importedMoveSelected')}
                onClick={() => startMove(target())}
              >
                <FolderIcon class="size-4" aria-hidden="true" />
              </Button>
            </>
          )}
        </Show>
        <Show when={targets().length > 0}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={allStarred() ? t('drive.unstar') : t('drive.star')}
            onClick={starAll}
          >
            <Show
              when={allStarred()}
              fallback={<StarIcon class="size-4" aria-hidden="true" />}
            >
              <StarFillIcon class="size-4" aria-hidden="true" />
            </Show>
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('drive.moveToTrash')}
            onClick={trashAll}
          >
            <TrashIcon class="size-4" aria-hidden="true" />
          </Button>
        </Show>
        <Show when={sourceOnly()}>
          {(source) => (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('drive.shareCopyLink')}
              onClick={() =>
                fireAndForget(copyReviewLink(source()), 'quewd-copy-link')
              }
            >
              <LinkIcon class="size-4" aria-hidden="true" />
            </Button>
          )}
        </Show>
      </div>
    </Show>
  );
}

/**
 * A top-level Assets entry (Clients, Projects, Media...) as a list row: the
 * same look as a folder row. Opening one is a click, so it has no selected
 * state; the press shows the filled blue folder instead.
 */
export function ImportedCategoryRow(props: {
  testId: string;
  name: string;
  icon?: JSX.Element;
  count?: number;
  /** Folder's created_at (ISO); the dash shows when none is known. */
  created?: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={props.testId}
      onClick={props.onOpen}
      class={cn(
        'group/row relative flex h-12 w-full min-w-0 cursor-pointer items-center gap-3 border-b border-edge-muted/60 px-4 text-left text-sm select-none',
        'transition-[background-color,transform] duration-100 ease-out not-touch:hover:bg-hover',
        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
        'active:bg-accent/20',
        ROW_PRESS_MOTION
      )}
    >
      <span class="flex size-6 shrink-0 items-center justify-center transition-transform duration-150 not-touch:group-hover/row:scale-110 motion-reduce:transition-none">
        <FolderIcon
          class="size-6 text-ink-muted group-active/row:hidden"
          aria-hidden="true"
        />
        <FolderFillIcon
          class="hidden size-6 text-accent group-active/row:block"
          aria-hidden="true"
        />
      </span>
      <span class="min-w-0 flex-1 truncate font-medium text-ink">
        {props.name}
      </span>
      <span class={cn('flex text-xs text-ink-muted', LAYOUT.drive.owner)}>
        <OwnerCell />
      </span>
      <span
        class={cn('text-xs tabular-nums text-ink-muted', LAYOUT.drive.date)}
        data-column="date"
      >
        <Show when={props.created} fallback={EM_DASH}>
          {(date) => formatRelativeTimestamp(new Date(date()))}
        </Show>
      </span>
      <span class={cn('flex shrink-0 justify-end', LAYOUT.drive.actions)}>
        <Show when={(props.count ?? 0) > 0}>
          <span class="rounded-full bg-inset px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-ink-muted">
            {props.count}
          </span>
        </Show>
      </span>
    </button>
  );
}
