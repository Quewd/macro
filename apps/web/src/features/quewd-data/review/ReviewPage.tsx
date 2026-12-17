import { DesktopDragStrip } from '@app/components/app/DesktopDragStrip';
import { t } from '@app/lib/i18n';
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
import { quewdFileUrl } from '../api';
import {
  desktopReviewLink,
  pickVersion,
  reviewKind,
  shouldOfferDesktop,
  signInPath,
  type Version,
  versions,
  wantedVersion,
} from './model';

/** A file that is not here yet is asked for again: new uploads arrive shortly. */
const RETRY_MS = 15_000;
const RETRIES = 20;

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
  const openDesktop = () => {
    window.location.href = desktopReviewLink(props.id, shown()?.number);
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  let gone = false;
  let fileId = props.id;
  let linkedName = '';
  let resumeAt = 0;
  let renewed = false;

  const stop = (codes: { code: string }[]) => {
    const has = (code: string) => codes.some((error) => error.code === code);
    if (has('UNAUTHORIZED')) return setState('signed-out');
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
  };

  const readRow = (id: string) =>
    storageServiceClient.getForeignEntityBySource({
      source: 'quewd',
      foreignEntityId: `file:${id}`,
    });

  const nameOf = (metadata: unknown) => {
    const value = (metadata as { name?: unknown } | null)?.name;
    return typeof value === 'string' ? value : '';
  };

  const show = async (draft?: Version) => {
    setShown(draft);
    fileId = draft?.fileId ?? props.id;
    resumeAt = 0;
    renewed = false;
    // The title is the shown draft's, which may not be the one linked.
    if (fileId !== props.id) {
      const row = await readRow(fileId);
      if (gone) return;
      if (row.isOk()) setName(nameOf(row.value.metadata));
    } else setName(linkedName);
    await sign();
  };

  const load = async () => {
    const row = await readRow(props.id);
    if (gone) return;
    if (row.isErr()) return stop(row.error);
    linkedName = nameOf(row.value.metadata);
    const metadata = (row.value.metadata ?? {}) as Record<string, unknown>;
    const stack = versions(metadata.stack);
    setDrafts(stack);
    await show(pickVersion(stack, wanted));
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
                data-testid="review-player"
                onLoadedMetadata={(event) => {
                  if (resumeAt) event.currentTarget.currentTime = resumeAt;
                }}
                onError={(event) => void onVideoError(event.currentTarget)}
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
                onClick={() => void show(draft)}
              >
                v{draft.number}
              </Button>
            )}
          </For>
        </div>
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
