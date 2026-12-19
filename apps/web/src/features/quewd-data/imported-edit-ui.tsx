import { t } from '@app/lib/i18n';
import { IQOutlineIcon } from '@components/app/sidebar-next/quewd-icons';
import {
  ContextMenuContent,
  ContextMenuTrigger,
  MenuItem,
} from '@core/component/ContextMenu';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { thrownResultErrorHasCode } from '@core/util/result';
import StarFillIcon from '@icon/system/fill/star-fill.svg';
import ArrowCounterClockwiseIcon from '@icon/system/regular/arrow-counter-clockwise.svg';
import MoveIcon from '@icon/system/regular/arrows-out-cardinal.svg';
import FolderIcon from '@icon/system/regular/folder.svg';
import InfoIcon from '@icon/system/regular/info.svg';
import PencilIcon from '@icon/system/regular/pencil-simple.svg';
import StarIcon from '@icon/system/regular/star.svg';
import TrashIcon from '@icon/system/regular/trash-simple.svg';
import ShareIcon from '@icon/system/regular/user-plus.svg';
import { ContextMenu } from '@kobalte/core/context-menu';
import { type QueryClient, useQueryClient } from '@tanstack/solid-query';
import { ActionDialogShell, Button, Dialog, Input } from '@ui';
import {
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  Show,
  Switch,
} from 'solid-js';
import { FOLDER_TAKEN, type QuewdChange } from './drive-api';
import {
  askIq,
  ImportedActionDialogs,
  type ItemSource,
  startInfo,
  startShare,
} from './imported-actions';
import {
  applyChanges,
  type EditPlan,
  type EditTarget,
  type MoveTarget,
  makeFolder,
  movePlan,
  renamePlan,
} from './imported-edits';
import {
  isImportedStarred,
  setImportedStar,
  setImportedTrashed,
} from './imported-shelf';
import type { QuewdItem } from './model';

type Editing =
  | { kind: 'rename'; target: EditTarget }
  | { kind: 'move'; target: EditTarget }
  | { kind: 'new-folder'; parentId?: string };

const [editing, setEditing] = createSignal<Editing>();

const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** The loaded folders, read when an action runs, not on every row. */
const foldersIn = (client: QueryClient) =>
  client.getQueryData<QuewdItem[]>(['quewd', 'items', 'folder']) ?? [];

/** A folder of the library as an edit target, from the loaded list. */
export function folderTarget(
  client: QueryClient,
  id: string,
  name: string
): EditTarget {
  const row = foldersIn(client).find((folder) => folder.quewdId === id);
  return {
    quewdId: id,
    kind: 'folder',
    name: str(row?.metadata.name) ?? name,
    path: str(row?.metadata.path),
  };
}

/** Opens the New folder dialog for this folder (the top when none). */
export const startNewFolder = (parentId?: string) =>
  setEditing({ kind: 'new-folder', parentId });

/** Opens Rename for this file or folder. */
export const startRename = (target: EditTarget) =>
  setEditing({ kind: 'rename', target });

/** Opens Move for this file or folder. */
export const startMove = (target: EditTarget) =>
  setEditing({ kind: 'move', target });

/**
 * Right-click (long press on a phone) on an imported file or folder:
 * Rename and Move. Nothing here deletes or shares.
 */
export function ImportedItemMenu(props: {
  target: () => EditTarget;
  /** Ask iQ, Share and Information work on this; none leaves them out. */
  source?: () => ItemSource;
  children: JSX.Element;
}) {
  const client = useQueryClient();
  return (
    <ContextMenu>
      <ContextMenuTrigger class="contents">{props.children}</ContextMenuTrigger>
      <ContextMenu.Portal>
        <ContextMenuContent class="min-w-48">
          <MenuItem
            icon={PencilIcon}
            text={t('drive.rename')}
            onClick={() =>
              setEditing({ kind: 'rename', target: props.target() })
            }
          />
          <MenuItem
            icon={MoveIcon}
            text={t('entityActions.moveToFolder')}
            onClick={() => setEditing({ kind: 'move', target: props.target() })}
          />
          <Show when={props.source}>
            {(source) => (
              <>
                <MenuItem
                  icon={IQOutlineIcon}
                  text={t('drive.itemAskIq')}
                  onClick={() =>
                    fireAndForget(askIq(source()()), 'quewd-ask-iq')
                  }
                />
                <MenuItem
                  icon={ShareIcon}
                  text={t('drive.itemShare')}
                  onClick={() => startShare(source()())}
                />
                <MenuItem
                  icon={
                    isImportedStarred(props.target().quewdId)
                      ? StarFillIcon
                      : StarIcon
                  }
                  text={
                    isImportedStarred(props.target().quewdId)
                      ? t('drive.unstar')
                      : t('drive.star')
                  }
                  onClick={() =>
                    fireAndForget(
                      setImportedStar(
                        client,
                        props.target().quewdId,
                        !isImportedStarred(props.target().quewdId)
                      ),
                      'quewd-star'
                    )
                  }
                />
                <MenuItem
                  icon={InfoIcon}
                  text={
                    source()().kind === 'file'
                      ? t('drive.itemInfo')
                      : t('drive.folderInfo')
                  }
                  onClick={() => startInfo(source()())}
                />
                <MenuItem
                  icon={TrashIcon}
                  text={t('drive.moveToTrash')}
                  onClick={() =>
                    fireAndForget(
                      setImportedTrashed(
                        client,
                        props.target().quewdId,
                        props.target().name,
                        true
                      ),
                      'quewd-trash'
                    )
                  }
                />
              </>
            )}
          </Show>
        </ContextMenuContent>
      </ContextMenu.Portal>
    </ContextMenu>
  );
}

/** Why a change did not save, in words: a taken name says so. */
export const failedMessage = (error: unknown) =>
  thrownResultErrorHasCode(error, FOLDER_TAKEN)
    ? t('drive.importedFolderTaken')
    : t('drive.importedEditFailed');

/** Runs a plan; the toast offers Undo, which runs it back. */
async function run(client: QueryClient, plan: EditPlan, message: string) {
  try {
    await applyChanges(client, plan.forward);
  } catch (error) {
    toast.failure(failedMessage(error));
    return;
  }
  offerUndo(client, message, plan.back);
}

/** A toast saying what was done, with Undo running `back`. */
function offerUndo(client: QueryClient, message: string, back: QuewdChange[]) {
  const id = toast.success(message, {
    dismissStyle: 'icon',
    actionLayout: 'inline',
    duration: 10_000,
    actions: [
      {
        label: t('entityActions.undo'),
        icon: ArrowCounterClockwiseIcon,
        onClick: () => {
          if (id != null) toast.dismiss(id);
          fireAndForget(
            applyChanges(client, back).then(
              () => toast.success(t('drive.importedEditUndone')),
              (error) => toast.failure(failedMessage(error))
            ),
            'quewd-edit-undo'
          );
        },
      },
    ],
  });
}

/** The dialogs for Rename, Move and New folder; one place shows them. */
export function ImportedEditDialogs() {
  const client = useQueryClient();
  const close = () => setEditing(undefined);
  return (
    <>
      <ImportedActionDialogs />
      <Dialog
        open={Boolean(editing())}
        onOpenChange={(open) => !open && close()}
        position="center"
        class="w-120"
        visibleScrim
      >
        <Switch>
          <Match
            when={(() => {
              const e = editing();
              return e?.kind === 'rename' ? e : undefined;
            })()}
          >
            {(e) => (
              <NameDialog
                title={t('drive.rename')}
                initial={e().target.name}
                onSave={(name) => {
                  const plan = renamePlan(e().target, name);
                  close();
                  if (plan)
                    fireAndForget(
                      run(
                        client,
                        plan,
                        t('drive.importedRenamed', { name: name.trim() })
                      ),
                      'quewd-rename'
                    );
                }}
              />
            )}
          </Match>
          <Match
            when={(() => {
              const e = editing();
              return e?.kind === 'new-folder' ? e : undefined;
            })()}
          >
            {(e) => (
              <NameDialog
                title={t('drive.newFolderInline')}
                initial=""
                onSave={(name) => {
                  const parentId = e().parentId;
                  close();
                  fireAndForget(
                    makeFolder(client, name, parentId).then(
                      (made) =>
                        made &&
                        // Undo hides the new, empty folder; nothing is deleted.
                        offerUndo(
                          client,
                          t('drive.importedFolderMade', { name: name.trim() }),
                          [{ quewdId: made.quewdId, hidden: true }]
                        ),
                      (error) => toast.failure(failedMessage(error))
                    ),
                    'quewd-new-folder'
                  );
                }}
              />
            )}
          </Match>
          <Match
            when={(() => {
              const e = editing();
              return e?.kind === 'move' ? e : undefined;
            })()}
          >
            {(e) => (
              <MoveDialog
                target={e().target}
                folders={foldersIn(client)}
                onPick={(to, label) => {
                  const plan = movePlan([e().target], to);
                  close();
                  if (plan)
                    fireAndForget(
                      run(
                        client,
                        plan,
                        t('drive.importedMoved', { name: label })
                      ),
                      'quewd-move'
                    );
                }}
              />
            )}
          </Match>
        </Switch>
      </Dialog>
    </>
  );
}

function NameDialog(props: {
  title: string;
  initial: string;
  onSave: (name: string) => void;
}) {
  const [name, setName] = createSignal(props.initial);
  return (
    <ActionDialogShell>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (name().trim()) props.onSave(name());
        }}
      >
        <ActionDialogShell.Body>
          <ActionDialogShell.Header>
            <ActionDialogShell.Title>{props.title}</ActionDialogShell.Title>
          </ActionDialogShell.Header>
          <Input
            aria-label={props.title}
            value={name()}
            onInput={(event) => setName(event.currentTarget.value)}
            ref={(input) =>
              requestAnimationFrame(() => {
                input.focus();
                // The name, not the extension, is picked for typing over.
                const dot = input.value.lastIndexOf('.');
                input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
              })
            }
          />
        </ActionDialogShell.Body>
        <ActionDialogShell.Footer>
          <Button type="submit" disabled={!name().trim()}>
            {t('drive.importedSave')}
          </Button>
        </ActionDialogShell.Footer>
      </form>
    </ActionDialogShell>
  );
}

/** Pick where to move: type to find any folder; empty shows the top ones. */
function MoveDialog(props: {
  target: EditTarget;
  folders: QuewdItem[];
  onPick: (to: MoveTarget, label: string) => void;
}) {
  const [find, setFind] = createSignal('');
  const shown = createMemo(() => {
    const words = find().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = props.folders
      .map((folder) => ({
        id: folder.quewdId,
        name: str(folder.metadata.name) ?? folder.quewdId,
        path: str(folder.metadata.path) ?? '',
      }))
      .filter((folder) => folder.path && folder.id !== props.target.quewdId);
    const picked = words.length
      ? rows.filter((folder) => {
          const hay = folder.path.toLowerCase();
          return words.every((word) => hay.includes(word));
        })
      : rows.filter((folder) => !folder.path.includes('/'));
    return picked
      .sort(
        (a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path)
      )
      .slice(0, 50);
  });
  return (
    <ActionDialogShell>
      <ActionDialogShell.Body class="space-y-3">
        <ActionDialogShell.Header>
          <ActionDialogShell.Title>
            {t('drive.importedMoveTitle', { name: props.target.name })}
          </ActionDialogShell.Title>
        </ActionDialogShell.Header>
        <Input
          aria-label={t('drive.importedFindFolder')}
          placeholder={t('drive.importedFindFolder')}
          value={find()}
          onInput={(event) => setFind(event.currentTarget.value)}
          ref={(input) => requestAnimationFrame(() => input.focus())}
        />
        <ul class="flex max-h-80 flex-col overflow-y-auto" data-move-folders="">
          <Show when={props.target.kind === 'folder'}>
            <li>
              <button
                type="button"
                class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-ink not-touch:hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
                onClick={() => props.onPick(null, t('drive.importedTop'))}
              >
                <FolderIcon class="size-4 shrink-0" aria-hidden="true" />
                {t('drive.importedTop')}
              </button>
            </li>
          </Show>
          <For each={shown()}>
            {(folder) => (
              <li>
                <button
                  type="button"
                  title={folder.path}
                  class="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-ink not-touch:hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
                  onClick={() =>
                    props.onPick(
                      { id: folder.id, path: folder.path },
                      folder.name
                    )
                  }
                >
                  <FolderIcon class="size-4 shrink-0" aria-hidden="true" />
                  <span class="truncate">{folder.name}</span>
                  <span class="ml-auto truncate text-xs text-ink-muted">
                    {folder.path.split('/').slice(0, -1).join(' / ')}
                  </span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </ActionDialogShell.Body>
    </ActionDialogShell>
  );
}
