import { clock } from '@app/features/quewd-data/review/model';
import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import FileIcon from '@phosphor/file.svg';
import { useNavigate } from '@solidjs/router';
import { Button, EmptyStatePanel } from '@ui';
import { cn } from '@ui/utils/classname';
import {
  createResource,
  createSignal,
  For,
  Match,
  onMount,
  Show,
  Suspense,
  Switch,
} from 'solid-js';
import {
  type ShareComment,
  type SharedFileView,
  type ShareGuest,
  type ShareView,
  shareView,
} from '../core/share-model';
import { usePageTitle } from '../page-title';
import { PublicSitePage } from '../public-site-page';
import {
  addShareComment,
  approveShare,
  readShare,
  readShareComments,
} from '../queries/share';

/** What a link V2 does not have shows: it moved, ask the sender for a new one. */
function MovedPanel() {
  const navigate = useNavigate();
  return (
    <div class="px-4 py-20" data-testid="share-moved">
      <EmptyStatePanel
        centered
        title={t('publicSite.share_movedTitle')}
        description={t('publicSite.share_movedBody')}
        primaryAction={{
          label: t('publicSite.share_movedAction'),
          onClick: () => navigate('/explore'),
        }}
      />
    </div>
  );
}

function MainFile(props: {
  file: SharedFileView;
  onVideo?: (video: HTMLVideoElement) => void;
}) {
  return (
    <div class="flex justify-center overflow-hidden rounded-lg bg-page">
      <Switch>
        <Match when={props.file.kind === 'video'}>
          <video
            class="block max-h-[70dvh] w-full bg-page"
            src={props.file.url}
            controls
            playsinline
            ref={(element) => props.onVideo?.(element)}
            data-testid="share-player"
          />
        </Match>
        <Match when={props.file.kind === 'image'}>
          <img
            class="block max-h-[70dvh] object-contain"
            src={props.file.url}
            alt={props.file.name}
            data-testid="share-image"
          />
        </Match>
        <Match when={props.file.kind === 'audio'}>
          <audio
            class="w-full p-4"
            src={props.file.url}
            controls
            data-testid="share-audio"
          />
        </Match>
      </Switch>
    </div>
  );
}

const NAME_KEY = 'quewd:share-guest-name';

/** A guest's side of a link the owner sent: comment by name, approve, download once approved. */
function GuestPanel(props: {
  token: string;
  guest: ShareGuest;
  file: SharedFileView | null;
  video: () => HTMLVideoElement | undefined;
}) {
  const [name, setName] = createSignal('');
  const [body, setBody] = createSignal('');
  const [comments, setComments] = createSignal<ShareComment[]>([]);
  const [failed, setFailed] = createSignal(false);
  const [approvalFailed, setApprovalFailed] = createSignal(false);
  const [approved, setApproved] = createSignal(props.guest);
  onMount(() => {
    try {
      setName(localStorage.getItem(NAME_KEY) ?? '');
    } catch {}
    void readShareComments(props.token).then((result) => {
      if (result.isOk()) setComments(result.value);
    });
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
  const approve = async () => {
    if (!name().trim()) return setApprovalFailed(true);
    setApprovalFailed(false);
    remember();
    const result = await approveShare(props.token, name().trim());
    if (result.isErr()) return setApprovalFailed(true);
    setApproved({ approved: true, approvedBy: name().trim() });
  };
  return (
    <section class="flex flex-col gap-3" data-testid="share-guest">
      <div class="flex flex-wrap items-center gap-2">
        <input
          class="w-48 rounded-md border border-edge bg-surface px-3 py-2 text-ink text-sm"
          type="text"
          maxLength={60}
          value={name()}
          placeholder={t('publicSite.share_yourName')}
          aria-label={t('publicSite.share_yourName')}
          data-testid="share-guest-name"
          onInput={(event) => setName(event.currentTarget.value)}
        />
        <Show
          when={approved().approved}
          fallback={
            <Button
              variant="secondary"
              size="md"
              onClick={() => fireAndForget(approve(), 'share-page')}
              data-testid="share-approve"
            >
              {t('publicSite.share_approve')}
            </Button>
          }
        >
          <span class="text-sm text-ink" data-testid="share-approved">
            {t('publicSite.share_approvedBy', {
              name: approved().approvedBy ?? '',
            })}
          </span>
          <Show when={props.file}>
            {(file) => (
              <a
                class="text-accent text-sm underline underline-offset-2"
                href={file().url}
                download={file().name}
                data-testid="share-download"
              >
                {t('publicSite.share_download')}
              </a>
            )}
          </Show>
        </Show>
      </div>
      <Show when={approvalFailed()}>
        <p role="alert" class="text-ink-muted text-sm">
          {t('publicSite.share_approveFailed')}
        </p>
      </Show>
      <form
        class="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          class="min-w-0 flex-1 rounded-md border border-edge bg-surface px-3 py-2 text-ink text-sm"
          type="text"
          maxLength={2000}
          value={body()}
          placeholder={t('publicSite.share_commentPlaceholder')}
          aria-label={t('publicSite.share_commentPlaceholder')}
          data-testid="share-comment-input"
          onInput={(event) => setBody(event.currentTarget.value)}
        />
        <Button
          variant="secondary"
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
      <ul class="flex flex-col gap-1">
        <For each={comments()}>
          {(comment) => (
            <li
              class="flex items-start gap-2 text-sm"
              data-testid="share-comment"
            >
              <button
                type="button"
                class="shrink-0 rounded px-1.5 py-0.5 font-mono text-accent hover:bg-hover disabled:text-ink-muted"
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
                  <strong>{comment.authorName}: </strong>
                </Show>
                {comment.body}
              </span>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}

function ShareContent(props: { view: ShareView; token: string }) {
  const [video, setVideo] = createSignal<HTMLVideoElement>();
  usePageTitle(() => props.view.title || t('publicSite.share_title'));
  return (
    <div class="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pt-6 pb-16 touch:px-(--mobile-chrome-gutter) @4xl:px-8 @4xl:pt-10">
      <div class="flex flex-col gap-1">
        <span class="text-ink-muted text-sm">
          {t('publicSite.share_title')}
        </span>
        <h1 class="font-semibold text-2xl text-ink" data-testid="share-heading">
          {props.view.title}
        </h1>
      </div>
      <Show when={props.view.main}>
        {(main) => <MainFile file={main()} onVideo={setVideo} />}
      </Show>
      <Show when={props.view.guest}>
        {(guest) => (
          <GuestPanel
            token={props.token}
            guest={guest()}
            file={props.view.main}
            video={video}
          />
        )}
      </Show>
      <Show when={props.view.files.length > 1 || !props.view.main}>
        <section class="flex flex-col gap-2">
          <h2 class="font-semibold text-ink text-lg">
            {t('publicSite.share_files')}
          </h2>
          <ul class="flex flex-col divide-y divide-edge-muted rounded-lg border border-edge-muted">
            <For each={props.view.files}>
              {(file) => (
                <li
                  class="flex items-center gap-3 px-3 py-2"
                  data-testid="share-file"
                >
                  <FileIcon class="size-4 shrink-0 text-ink-muted" />
                  <span
                    class={cn(
                      'min-w-0 flex-1 truncate text-sm',
                      file === props.view.main ? 'text-accent' : 'text-ink'
                    )}
                  >
                    {file.name}
                  </span>
                  <a
                    href={file.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-accent text-sm underline-offset-2 hover:underline"
                  >
                    {t('publicSite.share_open')}
                  </a>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>
    </div>
  );
}

/**
 * quewd.com/share/<token> in V2: an old review link plays its files from the
 * imported Library. Any link V2 cannot open says it has moved.
 */
export function SharePage(props: { token: string }) {
  const [share] = createResource(
    () => props.token,
    async (token) => {
      const result = await readShare(token);
      return result.isOk() ? shareView(result.value) : null;
    }
  );
  return (
    <PublicSitePage testId="public-share">
      <Suspense
        fallback={
          <div class="px-4 py-20 text-center text-ink-muted text-sm">
            {t('publicSite.loading')}
          </div>
        }
      >
        <Show
          when={share()}
          fallback={
            <Show when={!share.loading}>
              <MovedPanel />
            </Show>
          }
        >
          {(view) => <ShareContent view={view()} token={props.token} />}
        </Show>
      </Suspense>
    </PublicSitePage>
  );
}
