import { DesktopDragStrip } from '@app/components/app/DesktopDragStrip';
import { t } from '@app/lib/i18n';
import { hasLoginCookie } from '@core/util/cookies';
import { fireAndForget } from '@core/util/fireAndForget';
import { isTauri } from '@core/util/platform';
import { storageServiceClient } from '@service-storage/client';
import { useNavigate } from '@solidjs/router';
import { Button, Spinner } from '@ui';
import {
  createSignal,
  For,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';
import {
  addReviewComment,
  createReviewShare,
  deleteReviewComment,
  listReviewComments,
  listReviewDecisions,
  quewdFileUrl,
  type ReviewComment,
  type ReviewDecision,
} from '../api';
import {
  byMoment,
  clientStatus,
  clock,
  desktopReviewLink,
  pickVersion,
  reviewKind,
  shouldOfferDesktop,
  signedOutRedirect,
  signInPath,
  type Version,
  versions,
  wantedVersion,
} from './model';

/** A file that is not here yet is asked for once more: a new upload arrives within seconds. */
const RETRY_MS = 5_000;
const RETRIES = 1;

type State = 'loading' | 'ready' | 'signed-out' | 'missing' | 'failed';

/** One video, opened by its review link. */
export function ReviewPage(props: { id: string }) {
  const navigate = useNavigate();
  const [state, setState] = createSignal<State>('loading');
  const [url, setUrl] = createSignal('');
  const [name, setName] = createSignal('');
  const [drafts, setDrafts] = createSignal<Version[]>([]);
  const [shown, setShown] = createSignal<Version>();
  const wanted = wantedVersion(window.location.search);
  const desktop = shouldOfferDesktop({
    inApp: isTauri(),
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
  });
  /**
   * Asks the app to open this video from a hidden frame, so with no app the
   * web player stays where it is.
   */
  const openDesktop = () => {
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.src = desktopReviewLink(props.id, shown()?.number);
    document.body.append(frame);
    setTimeout(() => frame.remove(), 3000);
  };

  const [comments, setComments] = createSignal<ReviewComment[]>([]);
  const [draft, setDraft] = createSignal('');
  const [saving, setSaving] = createSignal(false);
  const [commentError, setCommentError] = createSignal(false);
  let video: HTMLVideoElement | undefined;

  const [decisions, setDecisions] = createSignal<ReviewDecision[]>([]);
  const status = () => clientStatus(decisions());

  const loadComments = async () => {
    const result = await listReviewComments(fileId);
    if (gone || result.isErr()) return;
    setComments(byMoment(result.value));
  };

  /** What clients decided through the links sent for this file. */
  const loadDecisions = async () => {
    const result = await listReviewDecisions(fileId);
    if (gone || result.isErr()) return;
    setDecisions(result.value);
  };

  /** The comment is pinned to where the video is now. */
  const send = async () => {
    const body = draft().trim();
    if (!body || saving()) return;
    setSaving(true);
    setCommentError(false);
    const at =
      video && Number.isFinite(video.currentTime) ? video.currentTime : null;
    const result = await addReviewComment(fileId, body, at);
    setSaving(false);
    if (gone) return;
    if (result.isErr()) return setCommentError(true);
    setDraft('');
    setComments((all) => byMoment([...all, result.value]));
  };

  const remove = async (id: string) => {
    const result = await deleteReviewComment(id);
    if (gone || result.isErr()) return;
    setComments((all) => all.filter((c) => c.id !== id));
  };

  const seek = (seconds: number | null) => {
    if (!video || seconds === null) return;
    video.currentTime = seconds;
    void video.play().catch(() => undefined);
  };

  const [shareNote, setShareNote] = createSignal('');
  /** A link for one video: whoever has it comments by name and approves, with no account. */
  const share = async () => {
    const result = await createReviewShare({ fileId });
    if (gone) return;
    if (result.isErr()) return setShareNote(t('drive.reviewShareFailed'));
    const link = `${window.location.origin}/app/share/${result.value.token}`;
    try {
      await navigator.clipboard.writeText(link);
      setShareNote(t('drive.reviewShareCopied'));
    } catch {
      setShareNote(link);
    }
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  let gone = false;
  let fileId = props.id;
  let linkedName = '';
  let linkedFile = props.id;
  let resumeAt = 0;
  let renewed = false;

  const stop = (codes: { code: string }[]) => {
    const has = (code: string) => codes.some((error) => error.code === code);
    if (has('UNAUTHORIZED')) {
      setState('signed-out');
      // The link opens sign-in by itself and comes back to this video.
      navigate(signInPath(props.id, wanted));
      return;
    }
    if (!has('NOT_FOUND')) return setState('failed');
    setState('missing');
    if (++tries <= RETRIES) timer = setTimeout(load, RETRY_MS);
  };

  /** The address is signed for an hour, so it is asked for again when it stops. */
  const sign = async () => {
    const result = await quewdFileUrl(fileId);
    if (gone) return;
    if (result.isErr()) return stop(result.error);
    setUrl(result.value.url);
    setState('ready');
    fireAndForget(loadComments(), 'ReviewPage');
    fireAndForget(loadDecisions(), 'ReviewPage');
  };

  const readEntity = (foreignEntityId: string) =>
    storageServiceClient.getForeignEntityBySource({
      source: 'quewd',
      foreignEntityId,
    });

  const readRow = (id: string) => readEntity(`file:${id}`);

  /**
   * The link may carry the old upload tool's version id or asset id instead of
   * the file's: an alias row names the file (a version id opens that version,
   * an asset id the newest).
   */
  const resolve = async (id: string) => {
    const direct = await readRow(id);
    if (direct.isOk()) return { id, row: direct, version: undefined };
    if (!direct.error.some((error) => error.code === 'NOT_FOUND'))
      return { id, row: direct, version: undefined };
    const alias = await readEntity(`alias:${id}`);
    const meta = alias.isOk()
      ? (alias.value.metadata as { fileId?: unknown; kind?: unknown } | null)
      : null;
    const target = meta?.fileId;
    if (typeof target !== 'string')
      return { id, row: direct, version: undefined };
    return {
      id: target,
      row: await readRow(target),
      version: meta?.kind === 'version' ? target : undefined,
    };
  };

  const nameOf = (metadata: unknown) => {
    const value = (metadata as { name?: unknown } | null)?.name;
    return typeof value === 'string' ? value : '';
  };

  const show = async (draft?: Version) => {
    setShown(draft);
    fileId = draft?.fileId ?? linkedFile;
    resumeAt = 0;
    renewed = false;
    // The title is the shown draft's, which may not be the one linked.
    if (fileId !== linkedFile) {
      const row = await readRow(fileId);
      if (gone) return;
      if (row.isOk()) setName(nameOf(row.value.metadata));
    } else setName(linkedName);
    await sign();
  };

  const load = async () => {
    const found = await resolve(props.id);
    if (gone) return;
    const row = found.row;
    if (row.isErr()) return stop(row.error);
    linkedFile = found.id;
    linkedName = nameOf(row.value.metadata);
    const metadata = (row.value.metadata ?? {}) as Record<string, unknown>;
    const stack = versions(metadata.stack);
    setDrafts(stack);
    // A version id opens that version; anything else, the newest or `?v=`.
    const exact = found.version
      ? stack.find((draft) => draft.fileId === found.version)
      : undefined;
    await show(exact ?? pickVersion(stack, wanted));
  };

  const retry = () => {
    tries = 0;
    clearTimeout(timer);
    setState('loading');
    void load();
  };

  const onVideoError = async (video: HTMLVideoElement) => {
    // Once: an expired address renews, an unplayable file does not loop.
    if (renewed) return setState('failed');
    renewed = true;
    resumeAt = video.currentTime;
    await sign();
  };

  onMount(() => {
    if (desktop) openDesktop();
    // A browser that never signed in goes straight to sign-in: asking the
    // server first only earns a 401 and a failed token refresh.
    const signIn = signedOutRedirect(hasLoginCookie(), props.id, wanted);
    if (signIn) {
      setState('signed-out');
      navigate(signIn);
      return;
    }
    void load();
  });
  onCleanup(() => {
    gone = true;
    clearTimeout(timer);
  });

  return (
    <main class="flex min-h-dvh w-full flex-col items-center justify-center gap-4 bg-page p-4 text-ink">
      <DesktopDragStrip />
      <Switch>
        <Match when={state() === 'loading'}>
          <Spinner size="sm" />
        </Match>
        <Match when={state() === 'ready'}>
          <h1 class="max-w-full truncate text-sm font-medium">{name()}</h1>
          <div class="flex items-center gap-2">
            <Button
              variant="ghost"
              size="md"
              onClick={() => fireAndForget(share(), 'ReviewPage')}
              data-testid="review-share"
            >
              {t('drive.reviewShare')}
            </Button>
            <Show when={shareNote()}>
              <span class="text-ink-muted text-sm" role="status">
                {shareNote()}
              </span>
            </Show>
          </div>
          <Switch>
            <Match
              when={(() => {
                const s = status();
                return s.kind === 'approved' ? s : undefined;
              })()}
            >
              {(s) => (
                <span
                  class="inline-flex items-center gap-1.5 rounded-full bg-success-bg px-3 py-1 font-medium text-sm text-success"
                  data-testid="review-client-approved"
                >
                  {t('drive.reviewApprovedBy', { name: s().by })}
                </span>
              )}
            </Match>
            <Match
              when={(() => {
                const s = status();
                return s.kind === 'revisions' ? s : undefined;
              })()}
            >
              {(s) => (
                <div
                  class="flex max-w-6xl flex-col items-center gap-1"
                  data-testid="review-client-revisions"
                >
                  <span class="inline-flex items-center gap-1.5 rounded-full bg-warning/15 px-3 py-1 font-medium text-sm text-warning-ink">
                    {t('drive.reviewRevisionsBy', { name: s().by })}
                  </span>
                  <p class="whitespace-pre-wrap break-words text-center text-ink text-sm">
                    {s().note}
                  </p>
                </div>
              )}
            </Match>
          </Switch>
          <Switch
            fallback={
              <a
                class="text-accent underline underline-offset-2"
                href={url()}
                data-testid="review-file"
              >
                {t('drive.openInBrowser')}
              </a>
            }
          >
            <Match when={reviewKind(url()) === 'video'}>
              <video
                class="max-h-[80dvh] w-full max-w-6xl"
                src={url()}
                controls
                playsinline
                preload="metadata"
                ref={(element) => {
                  video = element;
                }}
                data-testid="review-player"
                onLoadedMetadata={(event) => {
                  if (resumeAt) event.currentTarget.currentTime = resumeAt;
                }}
                onError={(event) =>
                  fireAndForget(onVideoError(event.currentTarget), 'ReviewPage')
                }
              />
            </Match>
            <Match when={reviewKind(url()) === 'image'}>
              <img
                class="max-h-[80dvh] max-w-full object-contain"
                src={url()}
                alt=""
              />
            </Match>
            <Match when={reviewKind(url()) === 'audio'}>
              <audio class="w-full max-w-xl" src={url()} controls />
            </Match>
          </Switch>
        </Match>
        <Match when={state() === 'signed-out'}>
          <Button
            variant="secondary"
            size="md"
            onClick={() => navigate(signInPath(props.id))}
          >
            {t('drive.reviewSignIn')}
          </Button>
        </Match>
        <Match when={state() === 'missing'}>
          <p role="status">{t('drive.reviewNotHereYet')}</p>
        </Match>
        <Match when={state() === 'failed'}>
          <p role="alert">{t('drive.fileNotOpened')}</p>
          <Button variant="secondary" size="md" onClick={retry}>
            {t('drive.tryAgain')}
          </Button>
        </Match>
      </Switch>
      <Show when={state() === 'ready' && drafts().length > 1}>
        <div class="flex flex-wrap justify-center gap-1">
          <For each={drafts()}>
            {(draft) => (
              <Button
                variant={
                  draft.number === shown()?.number ? 'secondary' : 'ghost'
                }
                size="md"
                aria-pressed={draft.number === shown()?.number}
                onClick={() => fireAndForget(show(draft), 'ReviewPage')}
              >
                v{draft.number}
              </Button>
            )}
          </For>
        </div>
      </Show>
      <Show when={state() === 'ready'}>
        <section
          class="flex w-full max-w-6xl flex-col gap-2"
          data-testid="review-comments"
        >
          <form
            class="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <input
              class="min-w-0 flex-1 rounded-md border border-edge bg-surface px-3 py-2 text-sm text-ink"
              type="text"
              maxLength={2000}
              value={draft()}
              placeholder={t('drive.reviewCommentPlaceholder')}
              aria-label={t('drive.reviewCommentPlaceholder')}
              data-testid="review-comment-input"
              onInput={(event) => setDraft(event.currentTarget.value)}
            />
            <Button
              variant="secondary"
              size="md"
              type="submit"
              disabled={saving() || !draft().trim()}
              data-testid="review-comment-send"
            >
              {t('drive.reviewCommentSend')}
            </Button>
          </form>
          <Show when={commentError()}>
            <p role="alert" class="text-sm text-ink-muted">
              {t('drive.reviewCommentFailed')}
            </p>
          </Show>
          <ul class="flex flex-col gap-1">
            <For each={comments()}>
              {(comment) => (
                <li
                  class="flex items-start gap-2 text-sm"
                  data-testid="review-comment"
                >
                  <button
                    type="button"
                    class="shrink-0 rounded px-1.5 py-0.5 font-mono text-accent hover:bg-hover disabled:text-ink-muted"
                    disabled={comment.atSeconds === null}
                    onClick={() => seek(comment.atSeconds)}
                  >
                    {comment.atSeconds === null
                      ? t('drive.reviewCommentGeneral')
                      : clock(comment.atSeconds)}
                  </button>
                  <span class="min-w-0 flex-1 whitespace-pre-wrap break-words">
                    <Show when={comment.authorName}>
                      <strong>{comment.authorName}: </strong>
                    </Show>
                    {comment.body}
                  </span>
                  <button
                    type="button"
                    class="shrink-0 text-ink-muted hover:text-ink"
                    aria-label={t('drive.reviewCommentDelete')}
                    onClick={() =>
                      fireAndForget(remove(comment.id), 'ReviewPage')
                    }
                  >
                    ×
                  </button>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>
      <div class="flex gap-2">
        <Show when={desktop}>
          <Button variant="secondary" size="md" onClick={openDesktop}>
            {t('drive.reviewOpenInApp')}
          </Button>
        </Show>
        <Button variant="ghost" size="md" onClick={() => navigate('/assets')}>
          {t('drive.reviewAllAssets')}
        </Button>
      </div>
    </main>
  );
}
