import { openChatWithMessageAndContext } from '@app/features/chat/ChatWithAgentButton';
import { SharePanel } from '@app/features/sharing/share-panel/SharePanel';
import { t } from '@app/lib/i18n';
import { RecipientSelector } from '@core/component/RecipientSelector';
import { toast } from '@core/component/Toast/Toast';
import type { WithCustomUserInput } from '@core/user';
import { useSendMessageToPeople } from '@core/util/channels';
import { createTask } from '@core/util/create';
import { formatFullDateTime } from '@core/util/date';
import { getDestinationFromOptions } from '@core/util/destination';
import { fireAndForget } from '@core/util/fireAndForget';
import { useCombinedRecipientSource } from '@queries/contacts/recipient-source';
import { ActionDialogShell, Button, Dialog, Input } from '@ui';
import { createSignal, For, Show } from 'solid-js';
import { createReviewShare, type ShareTarget } from './api';
import { useStarMarks } from './imported-shelf';
import type { QuewdFile } from './model';

/** What a row's actions work on: one library file or folder. */
export type ItemSource = {
  kind: 'file' | 'folder';
  id: string;
  name: string;
  /** A folder's own path, or the path of the folder a file is in. */
  path?: string;
  /** The file's details, for the information panel. */
  file?: QuewdFile;
  /** What kind of file, in words (Video, PDF). */
  typeLabel?: string;
};

type ShareTab = 'link' | 'chat' | 'task';
type Open = { kind: 'share' | 'info'; source: ItemSource; tab?: ShareTab };
const [open, setOpen] = createSignal<Open>();

export const startShare = (source: ItemSource, tab: ShareTab = 'link') =>
  setOpen({ kind: 'share', source, tab });
export const startInfo = (source: ItemSource) =>
  setOpen({ kind: 'info', source });

/**
 * Opens a new iQ thread about this file or folder. The thread is told, out
 * of sight, which library item it came from and to look inside it; the first
 * message asks for a short overview and three questions worth asking.
 */
export async function askIq(source: ItemSource) {
  const kind = source.kind === 'file' ? 'file' : 'folder';
  const instructions = [
    `The user opened this iQ thread from Quewd Assets on a ${kind}.`,
    `Quewd library id: ${source.id}.`,
    `Use your Quewd library tools to look inside it (list its files, check types and dates, read documents) before you answer.`,
    `Reply with a short overview (three to five sentences) of what is in it, then exactly three suggested follow-up questions as a bulleted list. If you cannot read it, say so plainly and say what you can do instead.`,
  ].join('\n');
  const where = source.path ? t('drive.askIqWhere', { path: source.path }) : '';
  try {
    const opened = await openChatWithMessageAndContext(
      t('drive.askIqMessage', { kind, name: source.name, where }),
      instructions
    );
    if (opened === false) toast.failure(t('drive.askIqFailed'));
  } catch {
    toast.failure(t('drive.askIqFailed'));
  }
}

/** A link a guest opens for one file: they comment by name and approve. */
export async function makeReviewLink(
  source: Pick<ItemSource, 'kind' | 'id'>
): Promise<string> {
  const target: ShareTarget =
    source.kind === 'folder' ? { folderId: source.id } : { fileId: source.id };
  const result = await createReviewShare(target);
  if (result.isErr()) throw new Error('link');
  if (result.value.truncated) toast.success(t('drive.shareFolderTruncated'));
  return `${window.location.origin}/app/share/${result.value.token}`;
}

/** Copies a fresh link for the file or folder. */
export async function copyReviewLink(source: Pick<ItemSource, 'kind' | 'id'>) {
  try {
    const link = await makeReviewLink(source);
    await navigator.clipboard.writeText(link);
    toast.success(t('drive.shareLinkCopied'));
  } catch {
    toast.failure(t('drive.shareLinkFailed'));
  }
}

/** The mail app, with the link in a new message. */
export const mailtoLink = (name: string, link: string) =>
  `mailto:?subject=${encodeURIComponent(name)}&body=${encodeURIComponent(link)}`;

/** The message Send in chat posts: the person's note, then the name and link. */
export const chatBody = (note: string, name: string, link: string) =>
  `${note.trim() ? `${note.trim()}\n\n` : ''}${name}\n${link}`;

/** The one dialog for Share and File information; mounted once per page. */
export function ImportedActionDialogs() {
  useStarMarks();
  const close = () => setOpen(undefined);
  return (
    <Dialog
      open={Boolean(open())}
      onOpenChange={(next) => !next && close()}
      position="center"
      class="w-120"
      visibleScrim
    >
      <Show when={open()}>
        {(current) => (
          <Show
            when={current().kind === 'share'}
            fallback={<InfoBody source={current().source} close={close} />}
          >
            <ShareBody
              source={current().source}
              tab={current().tab}
              close={close}
            />
          </Show>
        )}
      </Show>
    </Dialog>
  );
}

function InfoBody(props: { source: ItemSource; close: () => void }) {
  const shown = (iso?: string) => {
    if (!iso) return '—';
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '—' : formatFullDateTime(date);
  };
  const rows = () => {
    const file = props.source.file;
    const all: [string, string][] = [
      [t('drive.infoName'), props.source.name],
      [
        t('drive.infoKind'),
        props.source.typeLabel ?? t('drive.importedFolderKind'),
      ],
      [t('drive.infoWhere'), props.source.path || t('drive.importedTop')],
    ];
    if (file) {
      all.push([t('drive.infoSize'), sizeWords(file.size)]);
      all.push([t('drive.infoCreated'), shown(file.created)]);
      all.push([t('drive.infoModified'), shown(file.modified)]);
    }
    return all;
  };
  return (
    <ActionDialogShell>
      <ActionDialogShell.Body>
        <ActionDialogShell.Header>
          <ActionDialogShell.Title>
            {props.source.kind === 'file'
              ? t('drive.itemInfo')
              : t('drive.folderInfo')}
          </ActionDialogShell.Title>
        </ActionDialogShell.Header>
        <dl
          data-quewd-info=""
          class="grid grid-cols-[7rem_1fr] gap-y-2 text-sm"
        >
          <For each={rows()}>
            {([label, value]) => (
              <>
                <dt class="text-ink-muted">{label}</dt>
                <dd class="min-w-0 break-words text-ink">{value}</dd>
              </>
            )}
          </For>
        </dl>
      </ActionDialogShell.Body>
      <ActionDialogShell.Footer>
        <Button onClick={props.close}>{t('drive.infoClose')}</Button>
      </ActionDialogShell.Footer>
    </ActionDialogShell>
  );
}

/** A size in words for the information panel (never a column). */
export function sizeWords(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const shown = value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value);
  return `${Math.max(1, Number(shown))} ${units[unit]}`;
}

/**
 * Share, laid out like quewd.com's share panel: Link, Chat and Task. One link
 * is made when the panel needs it and reused by all three tabs.
 */
function ShareBody(props: {
  source: ItemSource;
  tab?: ShareTab;
  close: () => void;
}) {
  const [tab, setTab] = createSignal<string>(props.tab ?? 'link');
  let pending: Promise<string> | undefined;
  const link = () => {
    pending ??= makeReviewLink(props.source).catch((error) => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
  return (
    <SharePanel
      title={t('drive.shareTitle', { name: props.source.name })}
      value={tab()}
      onChange={setTab}
      tabs={[
        {
          value: 'link',
          label: t('drive.shareTabLink'),
          content: () => <LinkTab source={props.source} link={link} />,
        },
        {
          value: 'chat',
          label: t('drive.shareTabChat'),
          content: () => (
            <ChatTab source={props.source} link={link} done={props.close} />
          ),
        },
        {
          value: 'task',
          label: t('drive.shareTabTask'),
          content: () => (
            <TaskTab source={props.source} link={link} done={props.close} />
          ),
        },
      ]}
    />
  );
}

function LinkTab(props: { source: ItemSource; link: () => Promise<string> }) {
  const [busy, setBusy] = createSignal(false);
  const canShare = typeof navigator !== 'undefined' && !!navigator.share;
  const run = async (use: (link: string) => void | Promise<void>) => {
    if (busy()) return;
    setBusy(true);
    try {
      await use(await props.link());
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError'))
        toast.failure(t('drive.shareLinkFailed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="flex flex-col gap-3 p-4" data-share-tab="link">
      <p class="text-sm text-ink-muted">{t('drive.shareLinkNote')}</p>
      <div class="flex flex-wrap gap-2">
        <Button
          disabled={busy()}
          onClick={() =>
            fireAndForget(
              run(async (link) => {
                await navigator.clipboard.writeText(link);
                toast.success(t('drive.shareLinkCopied'));
              }),
              'quewd-share-copy'
            )
          }
        >
          {t('drive.shareCopyLink')}
        </Button>
        <Button
          variant="outline"
          disabled={busy()}
          onClick={() =>
            fireAndForget(
              run((link) => {
                window.location.href = mailtoLink(props.source.name, link);
              }),
              'quewd-share-email'
            )
          }
        >
          {t('drive.shareEmailLink')}
        </Button>
        <Show when={canShare}>
          <Button
            variant="outline"
            disabled={busy()}
            onClick={() =>
              fireAndForget(
                run((link) =>
                  navigator.share({ title: props.source.name, url: link })
                ),
                'quewd-share-apps'
              )
            }
          >
            {t('drive.shareToApps')}
          </Button>
        </Show>
      </div>
    </div>
  );
}

function ChatTab(props: {
  source: ItemSource;
  link: () => Promise<string>;
  done: () => void;
}) {
  const [selected, setSelected] = createSignal<
    WithCustomUserInput<'user' | 'contact' | 'channel'>[]
  >([]);
  const [note, setNote] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const { sendToUsers, sendToChannel } = useSendMessageToPeople();
  const send = async () => {
    const options = selected();
    if (busy() || options.length === 0) return;
    setBusy(true);
    try {
      const content = chatBody(note(), props.source.name, await props.link());
      const to = getDestinationFromOptions(options);
      const sent =
        to.type === 'channel'
          ? await sendToChannel({ channelId: to.id, content, mentions: [] })
          : await sendToUsers({ users: to.users, content, mentions: [] });
      if (!sent) throw new Error('send');
      toast.success(t('drive.shareChatSent'));
      props.done();
    } catch {
      toast.failure(t('drive.shareChatFailed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="flex flex-col gap-3 p-4" data-share-tab="chat">
      <RecipientSelector<'user' | 'contact' | 'channel'>
        placeholder={t('drive.shareChatPlaceholder')}
        setSelectedOptions={setSelected}
        selectedOptions={selected()}
        triedToSubmit={() => false}
        createSource={useCombinedRecipientSource}
        triggerMode="input"
        class="border border-edge-muted p-1"
      />
      <Input
        aria-label={t('drive.shareChatMessage')}
        placeholder={t('drive.shareChatMessage')}
        value={note()}
        onInput={(event) => setNote(event.currentTarget.value)}
      />
      <div class="flex justify-end">
        <Button
          disabled={busy() || selected().length === 0}
          onClick={() => fireAndForget(send(), 'quewd-share-chat')}
        >
          {t('drive.shareChatSend')}
        </Button>
      </div>
    </div>
  );
}

function TaskTab(props: {
  source: ItemSource;
  link: () => Promise<string>;
  done: () => void;
}) {
  const [title, setTitle] = createSignal(
    t('drive.shareTaskPrefix', { name: props.source.name })
  );
  const [busy, setBusy] = createSignal(false);
  const create = async () => {
    if (busy() || !title().trim()) return;
    setBusy(true);
    try {
      const link = await props.link();
      const id = await createTask({
        title: title().trim(),
        content: `${props.source.name}\n\n${link}`,
        source: 'quewd-assets-share',
      });
      if (!id) throw new Error('task');
      toast.success(t('drive.shareTaskCreated'));
      props.done();
    } catch {
      toast.failure(t('drive.shareTaskFailed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="flex flex-col gap-3 p-4" data-share-tab="task">
      <Input
        aria-label={t('drive.shareTaskTitle')}
        value={title()}
        onInput={(event) => setTitle(event.currentTarget.value)}
      />
      <div class="flex justify-end">
        <Button
          disabled={busy() || !title().trim()}
          onClick={() => fireAndForget(create(), 'quewd-share-task')}
        >
          {t('drive.shareTaskCreate')}
        </Button>
      </div>
    </div>
  );
}
