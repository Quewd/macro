import { clock } from '@app/features/quewd-data/review/model';
import { t } from '@app/lib/i18n';
import { hasLoginCookie } from '@core/util/cookies';
import { fireAndForget } from '@core/util/fireAndForget';
import ReviseIcon from '@phosphor/arrow-counter-clockwise.svg';
import CheckIcon from '@phosphor/check.svg';
import DownloadIcon from '@phosphor/download-simple.svg';
import { A } from '@solidjs/router';
import { ActionDialogShell, Button, buttonClasses, Dialog } from '@ui';
import { cn } from '@ui/utils/classname';
import { createSignal, For, Match, onMount, Show, Switch } from 'solid-js';
import {
  afterDecision,
  decisionsOpen,
  type GuestStatus,
  guestStatus,
  type ShareAccess,
  type ShareComment,
  type ShareGuest,
} from '../core/share-model';
import {
  addShareComment,
  approveShare,
  readShareAccess,
  readShareComments,
  readShareDownload,
  requestShareRevisions,
} from '../queries/share';

const NAME_KEY = 'quewd:share-guest-name';

type Decision = 'approve' | 'revise';

/** The decision pair from the old review page: green Approve, orange Revise. */
function DecisionPill(props: {
  disabled: boolean;
  onApprove: () => void;
  onRevise: () => void;
}) {
  return (
    <div
      role="group"
      aria-label={t('publicSite.share_decisionGroup')}
      class="inline-flex overflow-hidden rounded-full shadow-button"
    >
      <button
        type="button"
        class={cn(
          'inline-flex h-10 items-center gap-2 px-4 font-medium text-sm text-white transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:brightness-100',
          'bg-success'
        )}
        disabled={props.disabled}
        onClick={props.onApprove}
        data-testid="share-approve"
      >
        <CheckIcon class="size-4" aria-hidden="true" />
        {t('publicSite.share_approve')}
      </button>
      <button
        type="button"
        class={cn(
          'inline-flex h-10 items-center gap-2 px-4 font-medium text-sm text-white transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:brightness-100',
          'border-white/30 border-l bg-warning'
        )}
        disabled={props.disabled}
        onClick={props.onRevise}
        data-testid="share-revise"
      >
        <ReviseIcon class="size-4" aria-hidden="true" />
        {t('publicSite.share_revise')}
      </button>
    </div>
  );
}

function StatusPill(props: { status: GuestStatus }) {
  const approved = () => {
    const s = props.status;
    return s.kind === 'approved' ? s : undefined;
  };
  const revisions = () => {
    const s = props.status;
    return s.kind === 'revisions' ? s : undefined;
  };
  return (
    <Switch>
      <Match when={approved()}>
        {(s) => (
          <span
            class="inline-flex items-center gap-1.5 rounded-full bg-success-bg px-3 py-1 font-medium text-sm text-success"
            data-testid="share-approved"
          >
            <CheckIcon class="size-3.5" aria-hidden="true" />
            {t('publicSite.share_approvedBy', { name: s().by })}
          </span>
        )}
      </Match>
      <Match when={revisions()}>
        {(s) => (
          <span
            class="inline-flex items-center gap-1.5 rounded-full bg-warning/15 px-3 py-1 font-medium text-sm text-warning-ink"
            data-testid="share-revisions"
          >
            <ReviseIcon class="size-3.5" aria-hidden="true" />
            {t('publicSite.share_revisionsBy', {
              name: s().by,
              count: s().round,
            })}
          </span>
        )}
      </Match>
    </Switch>
  );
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
  const [asking, setAsking] = createSignal<Decision | null>(null);
  const [note, setNote] = createSignal('');
  const [deciding, setDeciding] = createSignal(false);
  const [decisionFailed, setDecisionFailed] = createSignal(false);
  const [downloading, setDownloading] = createSignal(false);
  const [downloadFailed, setDownloadFailed] = createSignal(false);
  const signedIn = hasLoginCookie();

  const loadComments = async () => {
    const result = await readShareComments(props.token);
    if (result.isOk()) setComments(result.value);
  };
  const loadAccess = async () => {
    const result = await readShareAccess(props.token);
    if (result.isOk()) setAccess(result.value);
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

  const ask = (decision: Decision) => {
    setNote('');
    setDecisionFailed(false);
    setAsking(decision);
  };

  const canConfirm = () =>
    !deciding() &&
    name().trim().length > 0 &&
    (asking() !== 'revise' || note().trim().length > 0);

  const confirm = async () => {
    const decision = asking();
    if (!decision || !canConfirm()) return;
    setDeciding(true);
    setDecisionFailed(false);
    remember();
    const who = name().trim();
    const said = note().trim();
    const result =
      decision === 'approve'
        ? await approveShare(props.token, who, said)
        : await requestShareRevisions(props.token, who, said);
    setDeciding(false);
    if (result.isErr()) return setDecisionFailed(true);
    setAsking(null);
    setStatus((now) =>
      afterDecision(
        now,
        decision === 'approve'
          ? { kind: 'approved', name: who }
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
    setDownloading(false);
    if (result.isErr()) return setDownloadFailed(true);
    window.location.assign(result.value.url);
  };

  const revisionNote = () => {
    const s = status();
    return s.kind === 'revisions' ? s.note : undefined;
  };

  const notePlaceholder = () =>
    asking() === 'approve'
      ? t('publicSite.share_approveNote')
      : t('publicSite.share_reviseNote');

  return (
    <section class="flex flex-col gap-4" data-testid="share-guest">
      <div class="flex flex-wrap items-center gap-3">
        <Show when={decisionsOpen(status())}>
          <DecisionPill
            disabled={deciding()}
            onApprove={() => ask('approve')}
            onRevise={() => ask('revise')}
          />
        </Show>
        <StatusPill status={status()} />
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
      <Show when={revisionNote()}>
        {(said) => (
          <p
            class="whitespace-pre-wrap break-words rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-ink text-sm"
            data-testid="share-revision-note"
          >
            {said()}
          </p>
        )}
      </Show>
      <Show when={downloadFailed()}>
        <p role="alert" class="text-ink-muted text-sm">
          {t('publicSite.share_downloadFailed')}
        </p>
      </Show>
      <div class="flex flex-col gap-2 rounded-xl border border-edge-muted bg-surface p-3">
        <input
          class="w-full rounded-md border border-edge bg-page px-3 py-2 text-ink text-sm @lg:w-56"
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
          <input
            class="min-w-0 flex-1 rounded-md border border-edge bg-page px-3 py-2 text-ink text-sm"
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
              <button
                type="button"
                class="shrink-0 rounded bg-accent/10 px-1.5 py-0.5 font-mono text-accent text-xs hover:bg-accent/20 disabled:bg-transparent disabled:text-ink-muted"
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
              </button>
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
      <Show when={!signedIn && !access().member}>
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
        open={asking() !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setAsking(null);
        }}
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
                  {asking() === 'approve'
                    ? t('publicSite.share_approveTitle')
                    : t('publicSite.share_reviseTitle')}
                </ActionDialogShell.Title>
                <ActionDialogShell.Description>
                  {asking() === 'approve'
                    ? t('publicSite.share_approveBody')
                    : t('publicSite.share_reviseBody')}
                </ActionDialogShell.Description>
              </ActionDialogShell.Header>
              <input
                class="w-full rounded-md border border-edge bg-page px-3 py-2 text-ink text-sm"
                type="text"
                maxLength={60}
                value={name()}
                placeholder={t('publicSite.share_yourName')}
                aria-label={t('publicSite.share_yourName')}
                data-testid="share-decision-name"
                onInput={(event) => setName(event.currentTarget.value)}
              />
              <textarea
                class="min-h-24 w-full rounded-md border border-edge bg-page px-3 py-2 text-ink text-sm"
                maxLength={2000}
                value={note()}
                placeholder={notePlaceholder()}
                aria-label={notePlaceholder()}
                data-testid="share-decision-note"
                onInput={(event) => setNote(event.currentTarget.value)}
              />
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
                onClick={() => setAsking(null)}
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
                {asking() === 'approve'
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
