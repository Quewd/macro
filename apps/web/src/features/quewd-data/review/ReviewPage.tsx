import { t } from '@app/lib/i18n';
import { isTauri } from '@core/util/platform';
import { useNavigate } from '@solidjs/router';
import { Button, Spinner } from '@ui';
import {
  createSignal,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';
import { quewdFileUrl } from '../api';
import {
  desktopReviewLink,
  reviewKind,
  shouldOfferDesktop,
  signInPath,
} from './model';

/** A file that is not here yet is asked for again: new uploads arrive shortly. */
const RETRY_MS = 15_000;
const RETRIES = 20;

type State = 'loading' | 'ready' | 'signed-out' | 'missing';

/** One video, opened by its review link. */
export function ReviewPage(props: { id: string }) {
  const navigate = useNavigate();
  const [state, setState] = createSignal<State>('loading');
  const [url, setUrl] = createSignal('');
  const desktop = shouldOfferDesktop({
    inApp: isTauri(),
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
  });
  const openDesktop = () => {
    window.location.href = desktopReviewLink(props.id);
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  let gone = false;
  const load = async () => {
    const result = await quewdFileUrl(props.id);
    if (gone) return;
    if (result.isOk()) {
      setUrl(result.value.url);
      setState('ready');
      return;
    }
    if (result.error.some((error) => error.code === 'UNAUTHORIZED')) {
      setState('signed-out');
      return;
    }
    setState('missing');
    if (++tries <= RETRIES) timer = setTimeout(load, RETRY_MS);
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
      <Switch>
        <Match when={state() === 'loading'}>
          <Spinner size="sm" />
        </Match>
        <Match when={state() === 'ready'}>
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
      </Switch>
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
