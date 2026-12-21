import { DecisionStatusView } from '@app/features/quewd-data/review/DecisionStatusView';
import { clock } from '@app/features/quewd-data/review/model';
import { t } from '@app/lib/i18n';
import { hasLoginCookie } from '@core/util/cookies';
import { fireAndForget } from '@core/util/fireAndForget';
import { catchToResult } from '@core/util/result';
import ReviseIcon from '@phosphor/arrow-counter-clockwise.svg';
import CheckIcon from '@phosphor/check.svg';
import DownloadIcon from '@phosphor/download-simple.svg';
import { A } from '@solidjs/router';
import {
  ActionDialogShell,
  Button,
  buttonClasses,
  Dialog,
  Input,
  TextField,
} from '@ui';
import { createSignal, For, onMount, Show } from 'solid-js';
import {
  afterDecision,
  decisionsOpen,
  type GuestStatus,
  guestStatus,
  type ShareAccess,
  type ShareComment,
  type ShareDownload,
  type ShareGuest,
} from '../core/share-model';
import {
  addShareComment,
  approveShare,
  readShare,
  readShareAccess,
  readShareComments,
  readShareDownload,
  requestShareRevisions,
} from '../queries/share';

const NAME_KEY = 'quewd:share-guest-name';

type Decision = 'approve' | 'revise';

/**
 * Saves a link that only plays (no R2 attachment): fetched here and handed to
 * the browser as a named file.
 */
async function saveAs(file: ShareDownload) {
  const fetched = await catchToResult(async () => {
    const response = await fetch(file.url);
    if (!response.ok) throw new Error(`download ${response.status}`);
    return response.blob();
  });
  if (fetched.isErr()) return fetched;
  const href = URL.createObjectURL(fetched.value);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = file.name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
  return fetched;
}

/**
 * A guest's side of a link the owner sent: comment by name, then approve or
 * request revisions. Download opens only once approved, or for the owner.
 */
export function GuestPanel(props: {
  token: string;
  guest: ShareGuest;
  video: () => HTMLVideoElement | undefined;
}) {
  const [name, setName] = createSignal('');
  const [body, setBody] = createSignal('');
  const [comments, setComments] = createSignal<ShareComment[]>([]);
  const [failed, setFailed] = createSignal(false);
  const [status, setStatus] = createSignal<GuestStatus>(
    guestStatus(props.guest)
  );
  const [access, setAccess] = createSignal<ShareAccess>({
    member: false,
    canDownload: false,
  });
  const [open, setOpen] = createSignal(false);
  // What the dialog is about; kept while it closes so its words don't flip.
  const [decision, setDecision] = createSignal<Decision>('approve');
  const [note, setNote] = createSignal('');
  const [deciding, setDeciding] = createSignal(false);
  const [decisionFailed, setDecisionFailed] = createSignal(false);
  const [downloading, setDownloading] = createSignal(false);
  const [downloadFailed, setDownloadFailed] = createSignal(false);

  const loadComments = async () => {
    const result = await readShareComments(props.token);
    if (result.isOk()) setComments(result.value);
  };
  const loadAccess = async () => {
    const result = await readShareAccess(props.token);
    if (result.isOk()) setAccess(result.value);
  };
  /** Where the link stands now, e.g. after someone else approved it. */
  const loadStatus = async () => {
    const result = await readShare(props.token);
    if (result.isOk() && result.value.guest)
      setStatus(guestStatus(result.value.guest));
  };

  onMount(() => {
    try {
      setName(localStorage.getItem(NAME_KEY) ?? '');
    } catch {}
    fireAndForget(loadComments(), 'share-guest-panel');
    fireAndForget(loadAccess(), 'share-guest-panel');
  });

  const remember = () => {
    try {
      localStorage.setItem(NAME_KEY, name().trim());
    } catch {}
  };

  const send = async () => {
    if (!body().trim() || !name().trim()) return setFailed(true);
    setFailed(false);
    remember();
    const time = props.video()?.currentTime;
    const result = await addShareComment(props.token, {
      name: name().trim(),
      body: body().trim(),
      atSeconds: time !== undefined && Number.isFinite(time) ? time : null,
    });
    if (result.isErr()) return setFailed(true);
    setBody('');
    setComments((all) =>
      [...all, result.value].sort(
        (a, b) =>
          (a.atSeconds ?? Number.POSITIVE_INFINITY) -
          (b.atSeconds ?? Number.POSITIVE_INFINITY)
      )
    );
  };

  const ask = (next: Decision) => {
    setNote('');
    setDecisionFailed(false);
    setDecision(next);
    setOpen(true);
  };

  const canConfirm = () =>
    !deciding() &&
    name().trim().length > 0 &&
    (decision() !== 'revise' || note().trim().length > 0);

  const confirm = async () => {
    if (!open() || !canConfirm()) return;
    const chosen = decision();
    setDeciding(true);
    setDecisionFailed(false);
    remember();
    const who = name().trim();
    const said = note().trim();
    const result =
      chosen === 'approve'
        ? await approveShare(props.token, who, said)
        : await requestShareRevisions(props.token, who, said);
    setDeciding(false);
    if (result.isErr()) {
      // Someone may have approved meanwhile: show where the link stands.
      await loadStatus();
      if (!decisionsOpen(status())) setOpen(false);
      else setDecisionFailed(true);
      await loadAccess();
      return;
    }
    setOpen(false);
    setStatus((now) =>
      afterDecision(
        now,
        chosen === 'approve'
          ? { kind: 'approved', name: who, note: said }
          : { kind: 'revisions', name: who, note: said }
      )
    );
    // The server decides who may download; ask it again.
    await loadAccess();
  };

  const download = async () => {
    setDownloading(true);
    setDownloadFailed(false);
    const result = await readShareDownload(props.token);
    if (result.isErr()) {
      setDownloading(false);
      return setDownloadFailed(true);
    }
    if (result.value.attachment) {
      setDownloading(false);
      window.location.assign(result.value.url);
      return;
    }
    const saved = await saveAs(result.value);
    setDownloading(false);
    if (saved.isErr()) setDownloadFailed(true);
  };

  const notePlaceholder = () =>
    decision() === 'approve'
      ? t('publicSite.share_approveNote')
      : t('publicSite.share_reviseNote');

  return (
    <section class="flex flex-col gap-4" data-testid="share-guest">
      <div class="flex flex-wrap items-center gap-3">
        <Show when={decisionsOpen(status())}>
          <div
            role="group"
            aria-label={t('publicSite.share_decisionGroup')}
            class="flex items-center gap-2"
          >
            <Button
              variant="success"
              size="md"
              disabled={deciding()}
              onClick={() => ask('approve')}
              data-testid="share-approve"
            >
              <CheckIcon class="size-4" aria-hidden="true" />
              {t('publicSite.share_approve')}
            </Button>
            <Button
              variant="secondary"
              size="md"
              disabled={deciding()}
              onClick={() => ask('revise')}
              data-testid="share-revise"
            >
              <ReviseIcon class="size-4" aria-hidden="true" />
              {t('publicSite.share_revise')}
            </Button>
          </div>
        </Show>
        <Show
          when={access().canDownload}
          fallback={
            <span
              class="text-ink-muted text-sm"
              data-testid="share-download-locked"
            >
              {t('publicSite.share_downloadAfterApproval')}
            </span>
          }
        >
          <Button
            variant="secondary"
            size="md"
            disabled={downloading()}
            onClick={() => fireAndForget(download(), 'share-guest-panel')}
            data-testid="share-download"
          >
            <DownloadIcon class="size-4" aria-hidden="true" />
            {t('publicSite.share_download')}
          </Button>
        </Show>
      </div>
      <DecisionStatusView status={status()} testId="share" />
      <Show when={downloadFailed()}>
        <p role="alert" class="text-ink-muted text-sm">
          {t('publicSite.share_downloadFailed')}
        </p>
      </Show>
      <div class="flex flex-col gap-2 rounded-xl border border-edge-muted bg-surface p-3">
        <Input
          class="w-full @lg:w-56"
          type="text"
          maxLength={60}
          value={name()}
          placeholder={t('publicSite.share_yourName')}
          aria-label={t('publicSite.share_yourName')}
          data-testid="share-guest-name"
          onInput={(event) => setName(event.currentTarget.value)}
        />
        <form
          class="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            fireAndForget(send(), 'share-guest-panel');
          }}
        >
          <Input
            class="min-w-0 flex-1"
            type="text"
            maxLength={2000}
            value={body()}
            placeholder={t('publicSite.share_commentPlaceholder')}
            aria-label={t('publicSite.share_commentPlaceholder')}
            data-testid="share-comment-input"
            onInput={(event) => setBody(event.currentTarget.value)}
          />
          <Button
            variant="primary"
            size="md"
            type="submit"
            data-testid="share-comment-send"
          >
            {t('publicSite.share_commentSend')}
          </Button>
        </form>
        <Show when={failed()}>
          <p role="alert" class="text-ink-muted text-sm">
            {t('publicSite.share_commentFailed')}
          </p>
        </Show>
      </div>
      <ul class="flex flex-col divide-y divide-edge-muted">
        <For each={comments()}>
          {(comment) => (
            <li
              class="flex items-start gap-3 py-2 text-sm"
              data-testid="share-comment"
            >
              <Button
                variant="ghost"
                size="xs"
                class="shrink-0"
                disabled={comment.atSeconds === null}
                onClick={() => {
                  const video = props.video();
                  if (video && comment.atSeconds !== null)
                    video.currentTime = comment.atSeconds;
                }}
              >
                {comment.atSeconds === null
                  ? t('publicSite.share_commentGeneral')
                  : clock(comment.atSeconds)}
              </Button>
              <span class="min-w-0 flex-1 whitespace-pre-wrap break-words">
                <Show when={comment.authorName}>
                  <strong class="mr-1">{comment.authorName}</strong>
                </Show>
                {comment.body}
              </span>
            </li>
          )}
        </For>
      </ul>
      <Show when={!hasLoginCookie() && !access().member}>
        <aside
          class="flex flex-col items-start gap-3 rounded-xl border border-edge-muted bg-surface p-4 @lg:flex-row @lg:items-center @lg:justify-between"
          data-testid="share-signup"
        >
          <div class="flex flex-col gap-0.5">
            <span class="font-semibold text-ink text-sm">
              {t('publicSite.share_signupTitle')}
            </span>
            <span class="text-ink-muted text-sm">
              {t('publicSite.share_signupBody')}
            </span>
          </div>
          <A
            href="/signup"
            class={buttonClasses({ variant: 'secondary', size: 'md' })}
          >
            {t('publicSite.share_signupAction')}
          </A>
        </aside>
      </Show>
      <Dialog
        open={open()}
        onOpenChange={setOpen}
        position="center"
        class="w-[min(28rem,calc(100vw-2rem))]"
        visibleScrim
      >
        <ActionDialogShell>
          <form
            class="flex min-h-0 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              fireAndForget(confirm(), 'share-guest-panel');
            }}
          >
            <ActionDialogShell.Body class="space-y-4">
              <ActionDialogShell.Header>
                <ActionDialogShell.Title>
                  {decision() === 'approve'
                    ? t('publicSite.share_approveTitle')
                    : t('publicSite.share_reviseTitle')}
                </ActionDialogShell.Title>
                <ActionDialogShell.Description>
                  {decision() === 'approve'
                    ? t('publicSite.share_approveBody')
                    : t('publicSite.share_reviseBody')}
                </ActionDialogShell.Description>
              </ActionDialogShell.Header>
              <Input
                class="w-full"
                type="text"
                maxLength={60}
                value={name()}
                placeholder={t('publicSite.share_yourName')}
                aria-label={t('publicSite.share_yourName')}
                data-testid="share-decision-name"
                onInput={(event) => setName(event.currentTarget.value)}
              />
              <TextField value={note()} onChange={setNote}>
                <TextField.TextArea
                  rows={4}
                  maxLength={2000}
                  placeholder={notePlaceholder()}
                  aria-label={notePlaceholder()}
                  data-testid="share-decision-note"
                />
              </TextField>
              <Show when={decisionFailed()}>
                <p role="alert" class="text-ink-muted text-sm">
                  {t('publicSite.share_decisionFailed')}
                </p>
              </Show>
            </ActionDialogShell.Body>
            <ActionDialogShell.Footer>
              <Button
                variant="ghost"
                size="md"
                type="button"
                onClick={() => setOpen(false)}
              >
                {t('publicSite.share_cancel')}
              </Button>
              <Button
                variant="primary"
                size="md"
                type="submit"
                disabled={!canConfirm()}
                data-testid="share-decision-confirm"
              >
                {decision() === 'approve'
                  ? t('publicSite.share_approve')
                  : t('publicSite.share_reviseSend')}
              </Button>
            </ActionDialogShell.Footer>
          </form>
        </ActionDialogShell>
      </Dialog>
    </section>
  );
}
