import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import FileIcon from '@phosphor/file.svg';
import { useNavigate } from '@solidjs/router';
import { EmptyStatePanel } from '@ui';
import { cn } from '@ui/utils/classname';
import {
  createResource,
  createSignal,
  For,
  Match,
  onCleanup,
  onMount,
  Show,
  Suspense,
  Switch,
} from 'solid-js';
import {
  type SharedFileView,
  type ShareView,
  shareView,
} from '../core/share-model';
import { usePageTitle } from '../page-title';
import { PublicSitePage } from '../public-site-page';
import { readShare } from '../queries/share';
import { GuestPanel } from './share-guest-panel';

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
            controlslist="nodownload noplaybackrate"
            disablepictureinpicture
            onContextMenu={(event) => event.preventDefault()}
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
            controlslist="nodownload noplaybackrate"
            onContextMenu={(event) => event.preventDefault()}
            data-testid="share-audio"
          />
        </Match>
      </Switch>
    </div>
  );
}

/** The playback link lives 15 minutes; it is renewed before it ends. */
const RENEW_MS = 12 * 60 * 1000;

function ShareContent(props: { view: ShareView; token: string }) {
  const [video, setVideo] = createSignal<HTMLVideoElement>();
  /** A fresh playback link, swapped in where the viewer is, still playing. */
  const renew = async () => {
    const result = await readShare(props.token);
    const player = video();
    if (result.isErr() || !player) return;
    const next = shareView(result.value).main;
    if (!next || next.name !== props.view.main?.name) return;
    const at = player.currentTime;
    const playing = !player.paused;
    player.addEventListener(
      'loadedmetadata',
      () => {
        player.currentTime = at;
        if (playing) fireAndForget(player.play(), 'share-page');
      },
      { once: true }
    );
    player.src = next.url;
  };
  onMount(() => {
    const timer = setInterval(
      () => fireAndForget(renew(), 'share-page'),
      RENEW_MS
    );
    onCleanup(() => clearInterval(timer));
  });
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
          <GuestPanel token={props.token} guest={guest()} video={video} />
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
